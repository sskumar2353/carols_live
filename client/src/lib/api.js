const TOKEN_KEY = 'carols_auth_token';
const LAST_SNAPSHOT_KEY = 'carols_last_snapshot';

let refreshPromise = null;

export function getStoredToken() {
  return localStorage.getItem(TOKEN_KEY) || '';
}

export function setStoredToken(token) {
  if (token) localStorage.setItem(TOKEN_KEY, token);
  else localStorage.removeItem(TOKEN_KEY);
}

export function clearStoredAuth() {
  localStorage.removeItem(TOKEN_KEY);
}

export function getCachedSnapshot() {
  try {
    const raw = localStorage.getItem(LAST_SNAPSHOT_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function cacheSnapshot(snapshot) {
  if (!snapshot) return;
  try {
    localStorage.setItem(LAST_SNAPSHOT_KEY, JSON.stringify(snapshot));
  } catch {
    // Ignore storage quota errors
  }
}

export function makeIdempotencyKey() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `idem_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

async function tryRefreshTokens() {
  if (refreshPromise) return refreshPromise;

  refreshPromise = (async () => {
    try {
      const res = await fetch('/api/auth/refresh', {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'home-carols-web'
        }
      });
      if (!res.ok) {
        clearStoredAuth();
        return false;
      }
      const data = await res.json();
      if (data.token) {
        setStoredToken(data.token);
        return true;
      }
      return false;
    } catch {
      return false;
    } finally {
      refreshPromise = null;
    }
  })();

  return refreshPromise;
}

export async function apiFetch(path, options = {}, { allowRefreshRetry = true } = {}) {
  const token = getStoredToken();
  const headers = {
    'Content-Type': 'application/json',
    'X-Requested-With': 'home-carols-web',
    ...(options.headers || {})
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const res = await fetch(path, {
    ...options,
    credentials: 'include',
    headers
  });
  const data = await res.json().catch(() => ({}));

  if (res.status === 401 && allowRefreshRetry && !path.startsWith('/api/auth/')) {
    const refreshed = await tryRefreshTokens();
    if (refreshed) {
      return apiFetch(path, options, { allowRefreshRetry: false });
    }
  }

  if (!res.ok) {
    const err = new Error(data.message || data.error || 'Request failed');
    err.status = res.status;
    err.code = data.code || 'REQUEST_FAILED';
    err.data = data;
    throw err;
  }
  return data;
}

/**
 * Production realtime client with:
 * - Connecting / Connected / Reconnecting / Offline status transitions
 * - Exponential backoff retry
 * - Automatic SSE fallback when WebSocket cannot connect
 * - Re-sync from MySQL-backed GET /api/carols/state on reconnect
 */
export function connectRealtime(onSnapshot, onStatusChange) {
  let ws = null;
  let sse = null;
  let closed = false;
  let retryTimer = null;
  let retryAttempt = 0;
  let lastBroadcastVersion = '';

  const emitStatus = (state) => {
    onStatusChange?.(state);
  };

  function handleIncomingSnapshot(snapshot) {
    if (!snapshot) return;
    // Duplicate broadcast protection when server timestamp + current house match identical payload
    const versionKey = `${snapshot.serverTime || ''}:${snapshot.currentLocation?.updated_at || ''}:${snapshot.activeEvent?.status || ''}`;
    if (versionKey && versionKey === lastBroadcastVersion && snapshot.serverTime) {
      return;
    }
    lastBroadcastVersion = versionKey;
    cacheSnapshot(snapshot);
    onSnapshot?.(snapshot);
  }

  async function syncLatestFromApi() {
    try {
      const snapshot = await apiFetch('/api/carols/state');
      handleIncomingSnapshot(snapshot);
    } catch {
      // Non-fatal
    }
  }

  function scheduleReconnect() {
    if (closed) return;
    if (!navigator.onLine) {
      emitStatus('offline');
      return;
    }
    emitStatus('reconnecting');
    const delay = Math.min(30000, 2000 * Math.pow(1.6, retryAttempt));
    retryAttempt += 1;
    clearTimeout(retryTimer);
    retryTimer = setTimeout(() => {
      openWebSocket();
    }, delay);
  }

  function openSseFallback() {
    if (closed || typeof EventSource === 'undefined') {
      scheduleReconnect();
      return;
    }
    try {
      sse?.close();
      sse = new EventSource('/api/stream');
      sse.addEventListener('state', (evt) => {
        try {
          const snapshot = JSON.parse(evt.data);
          handleIncomingSnapshot(snapshot);
          retryAttempt = 0;
          emitStatus('connected');
        } catch {
          // Ignore malformed SSE frame
        }
      });
      sse.onerror = () => {
        sse?.close();
        sse = null;
        scheduleReconnect();
      };
    } catch {
      scheduleReconnect();
    }
  }

  function openWebSocket() {
    if (closed) return;
    if (!navigator.onLine) {
      emitStatus('offline');
      return;
    }
    emitStatus(retryAttempt === 0 ? 'connecting' : 'reconnecting');
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${proto}//${window.location.host}/ws`;

    let opened = false;
    try {
      ws = new WebSocket(wsUrl);
      ws.onopen = () => {
        opened = true;
        retryAttempt = 0;
        emitStatus('connected');
        syncLatestFromApi();
      };
      ws.onmessage = (evt) => {
        try {
          const msg = JSON.parse(evt.data);
          if (msg.type === 'STATE_UPDATED' && msg.snapshot) {
            handleIncomingSnapshot(msg.snapshot);
          }
        } catch {
          // Ignore malformed WS message
        }
      };
      ws.onclose = () => {
        if (closed) return;
        if (!opened) {
          openSseFallback();
        } else {
          scheduleReconnect();
        }
      };
      ws.onerror = () => {
        ws?.close();
      };
    } catch {
      openSseFallback();
    }
  }

  const handleOnline = () => {
    retryAttempt = 0;
    syncLatestFromApi();
    openWebSocket();
  };
  const handleOffline = () => {
    emitStatus('offline');
  };

  window.addEventListener('online', handleOnline);
  window.addEventListener('offline', handleOffline);

  openWebSocket();

  return () => {
    closed = true;
    clearTimeout(retryTimer);
    window.removeEventListener('online', handleOnline);
    window.removeEventListener('offline', handleOffline);
    ws?.close();
    sse?.close();
  };
}
