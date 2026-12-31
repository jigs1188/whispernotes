import { io } from 'socket.io-client';

const BAKED_SERVER_URL = import.meta.env.VITE_PUBLIC_SERVER_URL || '';

export function resolveServerBase(customUrl) {
  const cleaned = String(customUrl || BAKED_SERVER_URL || '').trim().replace(/\/+$/, '');
  if (cleaned) return cleaned;
  if (typeof window !== 'undefined' && window.location) {
    if (window.location.protocol === 'capacitor:' || window.location.protocol === 'file:') {
      return '';
    }
    return window.location.origin;
  }
  return '';
}

async function requestJson(baseUrl, endpoint, options = {}) {
  const url = `${resolveServerBase(baseUrl)}${endpoint}`;
  const res = await fetch(url, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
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
  return io(base || undefined, {
    auth: { token },
    transports: ['websocket', 'polling'],
    reconnection: true,
    reconnectionDelay: 800,
    reconnectionDelayMax: 5000,
  });
}
