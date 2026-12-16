const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const { hashPasscode, sanitizeUser } = require('./auth');

const IS_VERCEL = Boolean(process.env.VERCEL);
const DATA_DIR = IS_VERCEL
  ? path.join(os.tmpdir(), 'christmas-carols-tpc-v2')
  : path.join(__dirname, '..', 'data');
const DB_FILE = path.join(DATA_DIR, 'db.json');

const MAX_COORDINATORS = 5;
const CURRENT_STATUSES = [
  'STARTING SOON',
  'AT HOUSE',
  'MOVING',
  'BREAK',
  'COMPLETED FOR TODAY'
];
const SCHEDULE_STATUSES = ['Scheduled', 'Current', 'Completed', 'Skipped', 'Rescheduled'];

function localDateOffset(days = 0) {
  const d = new Date();
  d.setDate(d.getDate() + days);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function createSeedDatabase() {
  const nowIso = new Date().toISOString();
  const adminId = 'usr_admin_1';

  const users = [
    {
      id: adminId,
      name: 'Pas. Daniel Cephas',
      mobile: '8179792323',
      role: 'admin',
      passcodeHash: hashPasscode('Pass1code'),
      active: true,
      joinedCarols: false,
      created_at: nowIso
    },
    {
      id: 'usr_coord_1',
      name: 'Caleb Levi',
      mobile: '8886862680',
      role: 'coordinator',
      passcodeHash: hashPasscode('Caleb@888'),
      active: true,
      joinedCarols: false,
      created_at: nowIso
    },
    {
      id: 'usr_coord_2',
      name: 'Joshua Bezalel',
      mobile: '9121011804',
      role: 'coordinator',
      passcodeHash: hashPasscode('Josh@9121'),
      active: true,
      joinedCarols: false,
      created_at: nowIso
    },
    {
      id: 'usr_coord_3',
      name: 'Raj Kumar',
      mobile: '8074473237',
      role: 'coordinator',
      passcodeHash: hashPasscode('Raj@8074'),
      active: true,
      joinedCarols: false,
      created_at: nowIso
    },
    {
      id: 'usr_coord_4',
      name: 'Sam Kareti',
      mobile: '9032111221',
      role: 'coordinator',
      passcodeHash: hashPasscode('Sam@0809'),
      active: true,
      joinedCarols: false,
      created_at: nowIso
    },
    {
      id: 'usr_coord_5',
      name: 'Samson',
      mobile: '7815862707',
      role: 'coordinator',
      passcodeHash: hashPasscode('sskumar@23'),
      active: true,
      joinedCarols: false,
      created_at: nowIso
    }
  ];

  const houses = [
    {
      id: 'hs_1',
      name: 'Caleb Levi and Family',
      hostName: 'Caleb Levi',
      address: 'Flat no - 302, Buchi Reddy, MIG-2-234, 9th Phase KPHB, HYD',
      latitude: 17.485224,
      longitude: 78.385307,
      mapsUrl: 'https://maps.app.goo.gl/JXFeCaZ6LPCkjisY8',
      contact: '8886862680'
    }
  ];

  const currentLocation = {
    id: 'cur_1',
    house_id: null,
    coordinator_id: adminId,
    latitude: 17.4892,
    longitude: 78.3929,
    status: 'STARTING SOON',
    note: 'Carols schedule & live house updates will appear here once the team begins.',
    updated_at: nowIso
  };

  return {
    settings: {
      churchName: process.env.CHURCH_NAME || "The Potter's Church",
      groupName: process.env.CAROL_GROUP_NAME || 'Christmas Carols Live',
      area: 'Laxmi Arcade, ICICI Building, 5th Phase KPHB, Hyderabad',
      participantCount: 0
    },
    users,
    houses,
    schedules: [],
    currentLocation,
    posts: [],
    pickupRequests: [],
    announcements: [],
    activityLogs: []
  };
}

function ensureDataDir() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

function loadDb() {
  ensureDataDir();
  if (!fs.existsSync(DB_FILE)) {
    const seed = createSeedDatabase();
    saveDb(seed);
    return seed;
  }
  try {
    const raw = fs.readFileSync(DB_FILE, 'utf8');
    return JSON.parse(raw);
  } catch (err) {
    console.error('Failed to read db.json, recreating seed:', err.message);
    const seed = createSeedDatabase();
    saveDb(seed);
    return seed;
  }
}

function saveDb(db) {
  ensureDataDir();
  const tmp = `${DB_FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(db, null, 2), 'utf8');
  fs.renameSync(tmp, DB_FILE);
}

let dbState = loadDb();

function getDb() {
  return dbState;
}

function persistDb() {
  saveDb(dbState);
}

function sanitizeHouse(house, canViewContacts) {
  if (!house) return null;
  const base = {
    id: house.id,
    name: house.name,
    hostName: house.hostName,
    address: house.address,
    latitude: house.latitude,
    longitude: house.longitude,
    mapsUrl: house.mapsUrl || ''
  };
  if (canViewContacts && house.contact) {
    base.contact = house.contact;
  }
  return base;
}

function buildPublicSnapshot(currentUser = null) {
  const db = dbState;
  const today = localDateOffset(0);
  const tomorrow = localDateOffset(1);
  const canViewContacts = Boolean(
    currentUser && (currentUser.role === 'admin' || currentUser.role === 'coordinator')
  );

  const userMap = new Map(db.users.map((u) => [u.id, u]));
  const houseMap = new Map(db.houses.map((h) => [h.id, sanitizeHouse(h, canViewContacts)]));

  const cur = db.currentLocation;
  const curHouse = cur.house_id
    ? houseMap.get(cur.house_id) || null
    : {
        id: null,
        name: `${db.settings.churchName} — Carols Starting Soon`,
        hostName: '',
        address: db.settings.area || '5th Phase KPHB, Hyderabad',
        latitude: cur.latitude,
        longitude: cur.longitude,
        mapsUrl: ''
      };
  const curCoord = userMap.get(cur.coordinator_id) || null;

  const enrichedSchedules = db.schedules
    .map((s) => ({
      ...s,
      house: houseMap.get(s.house_id) || null
    }))
    .filter((s) => s.house)
    .sort((a, b) => {
      if (a.date !== b.date) return a.date.localeCompare(b.date);
      return Number(a.sequence) - Number(b.sequence);
    });

  const todaySchedules = enrichedSchedules.filter((s) => s.date === today);
  const tomorrowSchedules = enrichedSchedules.filter((s) => s.date === tomorrow);
  const futureSchedules = enrichedSchedules.filter((s) => s.date > tomorrow);

  const enrichedPosts = db.posts
    .map((p) => {
      const author = userMap.get(p.user_id);
      return {
        ...p,
        userName: author ? author.name : 'Community Member',
        userRole: author ? author.role : 'user'
      };
    })
    .sort((a, b) => b.created_at.localeCompare(a.created_at));

  const enrichedPickups = db.pickupRequests
    .map((r) => {
      const requester = userMap.get(r.user_id);
      const handler = r.handled_by ? userMap.get(r.handled_by) : null;
      return {
        ...r,
        userName: requester ? requester.name : 'Member',
        userMobile: canViewContacts && requester ? requester.mobile : '',
        handledByName: handler ? handler.name : null
      };
    })
    .sort((a, b) => {
      if (a.status !== b.status) return a.status === 'pending' ? -1 : 1;
      return b.created_at.localeCompare(a.created_at);
    });

  const enrichedAnnouncements = db.announcements
    .map((a) => {
      const author = userMap.get(a.created_by);
      return {
        ...a,
        createdByName: author ? author.name : 'Coordinator',
        createdByRole: author ? author.role : 'coordinator'
      };
    })
    .sort((a, b) => {
      if (a.is_pinned !== b.is_pinned) return a.is_pinned ? -1 : 1;
      return b.created_at.localeCompare(a.created_at);
    });

  const joinedUsersCount = db.users.filter((u) => u.active && u.joinedCarols).length;
  const activeParticipantCount = Math.max(db.settings.participantCount || 0, joinedUsersCount);

  return {
    today,
    tomorrow,
    settings: {
      ...db.settings,
      activeParticipantCount
    },
    currentLocation: {
      ...cur,
      house: curHouse,
      coordinatorName: curCoord ? curCoord.name : 'Coordinator'
    },
    houses: Array.from(houseMap.values()),
    schedules: enrichedSchedules,
    todaySchedules,
    tomorrowSchedules,
    futureSchedules,
    posts: enrichedPosts,
    pickupRequests: enrichedPickups,
    announcements: enrichedAnnouncements,
    activityLogs: db.activityLogs.slice(0, 40),
    coordinatorCount: db.users.filter((u) => u.role === 'coordinator' && u.active).length,
    maxCoordinators: MAX_COORDINATORS,
    me: currentUser ? sanitizeUser(currentUser) : null
  };
}

function addActivityLog({ userId, coordinatorName, action, houseId, houseName, locationLabel, status }) {
  dbState.activityLogs.unshift({
    id: `log_${crypto.randomUUID().slice(0, 8)}`,
    user_id: userId,
    coordinator_name: coordinatorName,
    action,
    house_id: houseId || null,
    house_name: houseName || '',
    location_label: locationLabel || '',
    status: status || '',
    created_at: new Date().toISOString()
  });
  dbState.activityLogs = dbState.activityLogs.slice(0, 120);
}

module.exports = {
  MAX_COORDINATORS,
  CURRENT_STATUSES,
  SCHEDULE_STATUSES,
  localDateOffset,
  getDb,
  persistDb,
  buildPublicSnapshot,
  addActivityLog
};
