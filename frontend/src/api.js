const BASE_URL = import.meta.env.VITE_API_URL || import.meta.env.VITE_APPS_SCRIPT_URL;
const API_KEY = import.meta.env.VITE_API_KEY;

async function request(action, { method = 'GET', body, params } = {}) {
  if (!BASE_URL) {
    throw new Error('VITE_APPS_SCRIPT_URL is not set');
  }
  const url = new URL(BASE_URL);
  url.searchParams.set('action', action);
  if (params) {
    Object.entries(params).forEach(([key, value]) => {
      if (value !== null && value !== undefined && String(value).trim() !== '') {
        url.searchParams.set(key, String(value));
      }
    });
  }

  const headers = {};
  if (method !== 'GET') {
    headers['Content-Type'] = 'text/plain';
  }
  if (API_KEY) {
    url.searchParams.set('apiKey', API_KEY);
  }
  if (method === 'GET') {
    url.searchParams.set('_ts', Date.now().toString());
  }

  const response = await fetch(url.toString(), {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
    mode: 'cors',
    cache: 'no-store'
  });

  const payload = await response.json().catch(() => ({}));
  if (!payload.success) {
    const message = payload.error || 'Request failed';
    throw new Error(message);
  }
  return payload.data;
}

export function apiList(params = {}) {
  return request('list', { method: 'GET', params });
}

export function apiMeta() {
  return request('meta', { method: 'GET' });
}

export function apiGet(id) {
  return request('get', { method: 'GET', params: { id } });
}

export function apiCreate(data) {
  return request('create', { method: 'POST', body: data });
}

export function apiUpdate(data) {
  return request('update', { method: 'POST', body: data });
}

export function apiDelete(id) {
  return request('delete', { method: 'POST', body: { id } });
}

export function apiNotifyNow() {
  return request('notifynow', { method: 'GET' });
}
