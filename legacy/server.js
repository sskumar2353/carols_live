require('dotenv').config();
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const express = require('express');

const app = express();
const PORT = Number(process.env.PORT) || 3001;
const COORDINATOR_PIN = String(process.env.COORDINATOR_PIN || '1234').trim();
const DEFAULT_CHURCH_NAME = String(process.env.CHURCH_NAME || 'Church Home Carols').trim();
const DEFAULT_GROUP_NAME = String(process.env.CAROL_GROUP_NAME || 'Live Carol Tracker').trim();

const DATA_DIR = path.join(__dirname, 'data');
const STATE_FILE = path.join(DATA_DIR, 'carol-state.json');

const VALID_STATUSES = new Set(['singing', 'moving', 'break', 'standby', 'finished']);
const MAX_HISTORY = 30;
const MAX_STOPS = 100;

app.use(express.json({ limit: '256kb' }));
app.use(express.static(path.join(__dirname, 'public')));

// Connected SSE clients for instant live updates
const sseClients = new Set();

function createDefaultState() {
  return {
    churchName: DEFAULT_CHURCH_NAME,
    groupName: DEFAULT_GROUP_NAME,
    current: {
      houseName: 'Starting Soon',
      address: '',
      lat: null,
      lng: null,
      mapsUrl: '',
      status: 'standby',
      note: 'The coordinator will share our first carol home location shortly.',
      updatedBy: '',
      updatedAt: new Date().toISOString(),
      activeStopId: null
    },
    stops: [],
    history: []
  };
}

function ensureDataDir() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

function loadState() {
  ensureDataDir();
  if (!fs.existsSync(STATE_FILE)) {
    const initial = createDefaultState();
    saveState(initial);
    return initial;
  }
  try {
    const raw = fs.readFileSync(STATE_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    const defaults = createDefaultState();
    return {
      churchName: parsed.churchName || defaults.churchName,
      groupName: parsed.groupName || defaults.groupName,
      current: { ...defaults.current, ...(parsed.current || {}) },
      stops: Array.isArray(parsed.stops) ? parsed.stops : [],
      history: Array.isArray(parsed.history) ? parsed.history : []
    };
  } catch (err) {
    console.error('Failed to read carol-state.json, initializing fresh state:', err.message);
    return createDefaultState();
  }
}

function saveState(nextState) {
  ensureDataDir();
  const tempFile = `${STATE_FILE}.tmp`;
  fs.writeFileSync(tempFile, JSON.stringify(nextState, null, 2), 'utf8');
  fs.renameSync(tempFile, STATE_FILE);
}

let state = loadState();

function sanitizeText(value, maxLen = 200) {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLen);
}

function sanitizeHttpUrl(value) {
  const raw = sanitizeText(value, 1000);
  if (!raw) return '';
  try {
    const parsed = new URL(raw);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString();
    }
    return '';
  } catch {
    return '';
  }
}

function parseCoordinate(value, min, max) {
  if (value === null || value === undefined || value === '') return null;
  const num = Number(value);
  if (!Number.isFinite(num) || num < min || num > max) return null;
  return Math.round(num * 1e6) / 1e6;
}

/**
 * Extracts latitude and longitude from common Google Maps / Apple Maps URLs
 * when explicit coordinates weren't entered manually.
 */
function extractCoordsFromUrl(urlString) {
  if (!urlString) return null;
  const patterns = [
    /@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/,
    /[?&](?:q|query|destination|ll|daddr)=(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/,
    /!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/
  ];
  for (const regex of patterns) {
    const match = urlString.match(regex);
    if (match) {
      const lat = parseCoordinate(match[1], -90, 90);
      const lng = parseCoordinate(match[2], -180, 180);
      if (lat !== null && lng !== null) {
        return { lat, lng };
      }
    }
  }
  return null;
}

function verifyPin(providedPin) {
  const candidate = String(providedPin || '').trim();
  if (!candidate || candidate.length !== COORDINATOR_PIN.length) return false;
  return crypto.timingSafeEqual(
    Buffer.from(candidate, 'utf8'),
    Buffer.from(COORDINATOR_PIN, 'utf8')
  );
}

function requireCoordinator(req, res, next) {
  const pin = req.get('x-coordinator-pin') || (req.body && req.body.pin);
  if (!verifyPin(pin)) {
    return res.status(401).json({ error: 'Invalid coordinator PIN.' });
  }
  next();
}

function broadcastState() {
  const payload = `event: state\ndata: ${JSON.stringify(state)}\n\n`;
  for (const res of sseClients) {
    res.write(payload);
  }
}

function updateCurrentAndPersist({
  houseName,
  address,
  lat,
  lng,
  mapsUrl,
  status,
  note,
  updatedBy,
  activeStopId
}) {
  const cleanUrl = sanitizeHttpUrl(mapsUrl);
  let finalLat = parseCoordinate(lat, -90, 90);
  let finalLng = parseCoordinate(lng, -180, 180);

  if ((finalLat === null || finalLng === null) && cleanUrl) {
    const extracted = extractCoordsFromUrl(cleanUrl);
    if (extracted) {
      finalLat = extracted.lat;
      finalLng = extracted.lng;
    }
  }

  const now = new Date().toISOString();
  const nextCurrent = {
    houseName: sanitizeText(houseName, 120) || 'Carol House',
    address: sanitizeText(address, 280),
    lat: finalLat,
    lng: finalLng,
    mapsUrl: cleanUrl,
    status: VALID_STATUSES.has(status) ? status : 'singing',
    note: sanitizeText(note, 300),
    updatedBy: sanitizeText(updatedBy, 60),
    updatedAt: now,
    activeStopId: activeStopId || null
  };

  // Mark stop visited/active if it matches a planned stop
  if (activeStopId) {
    state.stops = state.stops.map((stop) => {
      if (stop.id === activeStopId) {
        return { ...stop, visited: true, visitedAt: now };
      }
      return stop;
    });
  }

  // Record in tonight's history if houseName changed or it's an active stop update
  if (nextCurrent.status !== 'standby') {
    const lastEntry = state.history[0];
    const isSameHouse =
      lastEntry &&
      lastEntry.houseName.toLowerCase() === nextCurrent.houseName.toLowerCase() &&
      lastEntry.address.toLowerCase() === nextCurrent.address.toLowerCase();

    if (isSameHouse) {
      state.history[0] = {
        ...lastEntry,
        status: nextCurrent.status,
        note: nextCurrent.note,
        updatedAt: now
      };
    } else {
      state.history.unshift({
        id: crypto.randomUUID(),
        houseName: nextCurrent.houseName,
        address: nextCurrent.address,
        status: nextCurrent.status,
        updatedAt: now
      });
      state.history = state.history.slice(0, MAX_HISTORY);
    }
  }

  state.current = nextCurrent;
  saveState(state);
  broadcastState();
}

// Public state
app.get('/api/state', (_req, res) => {
  res.json(state);
});

// Real-time Server-Sent Events stream
app.get('/api/stream', (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders();

  res.write(`event: state\ndata: ${JSON.stringify(state)}\n\n`);
  sseClients.add(res);

  const heartbeat = setInterval(() => {
    res.write(': heartbeat\n\n');
  }, 25000);

  req.on('close', () => {
    clearInterval(heartbeat);
    sseClients.delete(res);
  });
});

// Verify coordinator PIN
app.post('/api/auth/verify', (req, res) => {
  const pin = req.get('x-coordinator-pin') || (req.body && req.body.pin);
  if (!verifyPin(pin)) {
    return res.status(401).json({ ok: false, error: 'Incorrect PIN. Please try again.' });
  }
  res.json({ ok: true });
});

// Update current carol house location
app.put('/api/location', requireCoordinator, (req, res) => {
  const body = req.body || {};
  const houseName = sanitizeText(body.houseName, 120);
  const status = VALID_STATUSES.has(body.status) ? body.status : 'singing';

  if (!houseName && status !== 'finished' && status !== 'break' && status !== 'standby') {
    return res.status(400).json({ error: 'Please enter the family or home name.' });
  }

  const fallbackHouseName =
    houseName ||
    state.current.houseName ||
    (status === 'finished' ? 'Carols Completed' : 'Carol House');

  updateCurrentAndPersist({
    houseName: fallbackHouseName,
    address: body.address ?? '',
    lat: body.lat,
    lng: body.lng,
    mapsUrl: body.mapsUrl ?? '',
    status,
    note: body.note ?? '',
    updatedBy: body.updatedBy ?? state.current.updatedBy,
    activeStopId: body.activeStopId || null
  });

  res.json({ ok: true, state });
});

// Update group/church display titles
app.put('/api/settings', requireCoordinator, (req, res) => {
  const body = req.body || {};
  const churchName = sanitizeText(body.churchName, 80);
  const groupName = sanitizeText(body.groupName, 80);

  if (churchName) state.churchName = churchName;
  if (groupName) state.groupName = groupName;

  saveState(state);
  broadcastState();
  res.json({ ok: true, state });
});

// Add a planned stop to tonight's route
app.post('/api/stops', requireCoordinator, (req, res) => {
  if (state.stops.length >= MAX_STOPS) {
    return res.status(400).json({ error: `Maximum of ${MAX_STOPS} stops reached.` });
  }
  const body = req.body || {};
  const houseName = sanitizeText(body.houseName, 120);
  if (!houseName) {
    return res.status(400).json({ error: 'Home / family name is required.' });
  }

  const mapsUrl = sanitizeHttpUrl(body.mapsUrl);
  let lat = parseCoordinate(body.lat, -90, 90);
  let lng = parseCoordinate(body.lng, -180, 180);
  if ((lat === null || lng === null) && mapsUrl) {
    const extracted = extractCoordsFromUrl(mapsUrl);
    if (extracted) {
      lat = extracted.lat;
      lng = extracted.lng;
    }
  }

  const stop = {
    id: crypto.randomUUID(),
    houseName,
    address: sanitizeText(body.address, 280),
    lat,
    lng,
    mapsUrl,
    note: sanitizeText(body.note, 200),
    visited: false,
    visitedAt: null
  };

  state.stops.push(stop);
  saveState(state);
  broadcastState();
  res.status(201).json({ ok: true, stop, state });
});

// Activate a planned stop with 1 tap
app.post('/api/stops/:id/activate', requireCoordinator, (req, res) => {
  const stop = state.stops.find((s) => s.id === req.params.id);
  if (!stop) {
    return res.status(404).json({ error: 'Stop not found.' });
  }

  const body = req.body || {};
  const status = VALID_STATUSES.has(body.status) ? body.status : 'singing';

  updateCurrentAndPersist({
    houseName: stop.houseName,
    address: stop.address,
    lat: stop.lat,
    lng: stop.lng,
    mapsUrl: stop.mapsUrl,
    status,
    note: body.note !== undefined ? body.note : stop.note,
    updatedBy: body.updatedBy ?? state.current.updatedBy,
    activeStopId: stop.id
  });

  res.json({ ok: true, state });
});

// Delete a planned stop
app.delete('/api/stops/:id', requireCoordinator, (req, res) => {
  const before = state.stops.length;
  state.stops = state.stops.filter((s) => s.id !== req.params.id);
  if (state.stops.length === before) {
    return res.status(404).json({ error: 'Stop not found.' });
  }
  if (state.current.activeStopId === req.params.id) {
    state.current.activeStopId = null;
  }
  saveState(state);
  broadcastState();
  res.json({ ok: true, state });
});

// Reset tonight's session (keep stops if requested)
app.post('/api/reset', requireCoordinator, (req, res) => {
  const keepStops = Boolean(req.body && req.body.keepStops);
  const fresh = createDefaultState();
  fresh.churchName = state.churchName;
  fresh.groupName = state.groupName;
  if (keepStops) {
    fresh.stops = state.stops.map((s) => ({ ...s, visited: false, visitedAt: null }));
  }
  state = fresh;
  saveState(state);
  broadcastState();
  res.json({ ok: true, state });
});

// Fallback for SPA routing
app.get('*', (_req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.listen(PORT, () => {
  console.log(`Home Carols Live Tracker running at http://localhost:${PORT}`);
});
