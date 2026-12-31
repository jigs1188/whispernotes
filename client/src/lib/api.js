import { io } from 'socket.io-client';

const BAKED_SERVER_URL = String(import.meta.env.VITE_PUBLIC_SERVER_URL || '')
  .trim()
  .replace(/\/+$/, '');

export function getBakedServerUrl() {
  return BAKED_SERVER_URL;
}

export function isCapacitorNative() {
  if (typeof window === 'undefined' || !window.location) return false;
  if (window.Capacitor?.isNativePlatform?.()) return true;
  const { protocol, hostname, port } = window.location;
  return (
    protocol === 'capacitor:' ||
    protocol === 'file:' ||
    (protocol === 'https:' && hostname === 'localhost' && !port)
  );
}

export function resolveServerBase(customUrl) {
  let candidate = String(customUrl || '').trim().replace(/\/+$/, '');
  if (
    candidate === 'https://localhost' ||
    candidate === 'http://localhost' ||
    candidate.startsWith('capacitor://')
  ) {
    if (isCapacitorNative()) {
      candidate = '';
    }
  }
  const cleaned = candidate || BAKED_SERVER_URL;
  if (cleaned) return cleaned;
  if (typeof window !== 'undefined' && window.location) {
    if (isCapacitorNative()) {
      return '';
    }
    return window.location.origin;
  }
  return '';
}

async function requestJson(baseUrl, endpoint, options = {}) {
  const base = resolveServerBase(baseUrl);
  if (isCapacitorNative() && !base) {
    throw new Error('Server URL is not configured. Open Preferences and enter the server URL.');
  }
  const url = `${base}${endpoint}`;
  const res = await fetch(url, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    },
  });
  const rawText = await res.text();
  let data = {};
  if (rawText) {
    try {
      data = JSON.parse(rawText);
    } catch {
      const msg = `Unexpected non-JSON response (${res.status}) from ${url}. Check Server URL.`;
      console.error('[WhisperNotes API]', msg);
      throw new Error(msg);
    }
  }
  if (!res.ok) {
    const msg = data?.error || `Request failed (${res.status})`;
    console.error(`[WhisperNotes API] ${options.method || 'GET'} ${url} -> ${res.status}: ${msg}`);
    throw new Error(msg);
  }
  return data;
}

export function apiGetSystemStatus(serverUrl) {
  return requestJson(serverUrl, '/api/system/status');
}

export function apiOwnerSetup({ serverUrl, setupKey, username, displayName, salt, authVerifier }) {
  return requestJson(serverUrl, '/api/owner/setup', {
    method: 'POST',
    body: JSON.stringify({ setupKey, username, displayName, salt, authVerifier }),
  });
}

export function apiGetSalt({ serverUrl, username }) {
  return requestJson(serverUrl, `/api/auth/salt?username=${encodeURIComponent(username)}`);
}

export function apiLogin({ serverUrl, username, authVerifier }) {
  return requestJson(serverUrl, '/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ username, authVerifier }),
  });
}

export function apiFetchThreadMessages({ serverUrl, contactUsername, token, since = 0 }) {
  return requestJson(
    serverUrl,
    `/api/threads/${encodeURIComponent(contactUsername)}/messages?since=${since}`,
    {
      headers: { Authorization: `Bearer ${token}` },
    }
  );
}

// Developer / Owner Admin APIs
export function apiAdminOverview({ serverUrl, token }) {
  return requestJson(serverUrl, '/api/admin/overview', {
    headers: { Authorization: `Bearer ${token}` },
  });
}

export function apiAdminCreateContact({ serverUrl, token, payload }) {
  return requestJson(serverUrl, '/api/admin/contacts', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    body: JSON.stringify(payload),
  });
}

export function apiAdminResetPassword({ serverUrl, token, username, payload }) {
  return requestJson(
    serverUrl,
    `/api/admin/contacts/${encodeURIComponent(username)}/reset-password`,
    {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: JSON.stringify(payload),
    }
  );
}

export function apiAdminUpdateContact({ serverUrl, token, username, patch }) {
  return requestJson(serverUrl, `/api/admin/contacts/${encodeURIComponent(username)}`, {
    method: 'PATCH',
    headers: { Authorization: `Bearer ${token}` },
    body: JSON.stringify(patch),
  });
}

export function apiAdminClearMessages({ serverUrl, token, username }) {
  return requestJson(
    serverUrl,
    `/api/admin/contacts/${encodeURIComponent(username)}/messages`,
    {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
    }
  );
}

export function apiAdminDeleteContact({ serverUrl, token, username }) {
  return requestJson(serverUrl, `/api/admin/contacts/${encodeURIComponent(username)}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${token}` },
  });
}

export function createSyncSocket({ serverUrl, token }) {
  const base = resolveServerBase(serverUrl);
  const autoConnect = Boolean(base || !isCapacitorNative());
  return io(base || undefined, {
    autoConnect,
    auth: { token },
    transports: ['websocket', 'polling'],
    reconnection: autoConnect,
    reconnectionDelay: 800,
    reconnectionDelayMax: 5000,
  });
}
