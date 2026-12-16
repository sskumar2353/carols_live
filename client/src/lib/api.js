const TOKEN_KEY = 'carols_auth_token';

export function getStoredToken() {
  return localStorage.getItem(TOKEN_KEY) || '';
}

export function setStoredToken(token) {
  if (token) localStorage.setItem(TOKEN_KEY, token);
  else localStorage.removeItem(TOKEN_KEY);
}

export async function apiFetch(path, options = {}) {
  const token = getStoredToken();
  const headers = {
    'Content-Type': 'application/json',
    ...(options.headers || {})
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const res = await fetch(path, { ...options, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || 'Request failed');
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data;
}

export function connectRealtime(onSnapshot, onConnectionChange) {
  let ws = null;
  let closed = false;
  let pollTimer = null;
  let wsOpenedOnce = false;

  function startPolling() {
    if (closed || pollTimer) return;
    onConnectionChange?.(true);
    pollTimer = setInterval(async () => {
      if (closed || document.hidden) return;
      try {
        const snapshot = await apiFetch('/api/carols/state');
        onSnapshot?.(snapshot);
        onConnectionChange?.(true);
      } catch {
        onConnectionChange?.(false);
      }
    }, 4000);
  }

  function openWebSocket() {
    if (closed) return;
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${proto}//${window.location.host}/ws`;

    try {
      ws = new WebSocket(wsUrl);
      ws.onopen = () => {
        wsOpenedOnce = true;
        if (pollTimer) {
          clearInterval(pollTimer);
          pollTimer = null;
        }
        onConnectionChange?.(true);
      };
      ws.onmessage = (evt) => {
        try {
          const msg = JSON.parse(evt.data);
          if (msg.type === 'STATE_UPDATED' && msg.snapshot) {
            onSnapshot?.(msg.snapshot);
          }
        } catch {
          // Ignore malformed WS message
        }
      };
      ws.onclose = () => {
        if (!closed) {
          if (!wsOpenedOnce) {
            // Serverless hosts (like Vercel) don't support persistent WS — switch to fast polling
            startPolling();
          } else {
            onConnectionChange?.(false);
            setTimeout(openWebSocket, 3000);
          }
        }
      };
      ws.onerror = () => {
        ws?.close();
      };
    } catch {
      startPolling();
    }
  }

  openWebSocket();

  return () => {
    closed = true;
    if (pollTimer) clearInterval(pollTimer);
    ws?.close();
  };
}
