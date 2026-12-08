import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import Constants from 'expo-constants';

let session = { token: null, user: null, server: null };

export const DEFAULT_SERVER = (Constants.expoConfig && Constants.expoConfig.extra && Constants.expoConfig.extra.apiUrl) || 'http://10.0.2.2:4000';

export async function loadSession() {
  const token = await SecureStore.getItemAsync('ptspl_token');
  const user = JSON.parse((await AsyncStorage.getItem('ptspl_user')) || 'null');
  const server = (await AsyncStorage.getItem('ptspl_server')) || DEFAULT_SERVER;
  session = { token, user, server };
  return session;
}
export const getSession = () => session;
export const base = () => (session.server || DEFAULT_SERVER).replace(/\/$/, '') + '/api';

export async function setServer(server) {
  session = { ...session, server: server || DEFAULT_SERVER };
  await AsyncStorage.setItem('ptspl_server', session.server);
}

export async function saveSession(token, user, server) {
  session = { token, user, server: server || session.server || DEFAULT_SERVER };
  if (token) await SecureStore.setItemAsync('ptspl_token', String(token));
  else await SecureStore.deleteItemAsync('ptspl_token');
  await AsyncStorage.setItem('ptspl_user', JSON.stringify(user || null));
  await AsyncStorage.setItem('ptspl_server', session.server);
}
export async function clearSession() {
  session = { ...session, token: null, user: null };
  await SecureStore.deleteItemAsync('ptspl_token');
  await AsyncStorage.removeItem('ptspl_user');
}

// same ID logged in on another phone → this phone is logged out (its unsynced data stays and syncs after login again)
let kickedHandler = null;
export const setKickedHandler = (fn) => { kickedHandler = fn; };
async function onKicked(msg) {
  if (!session.token) return;
  await clearSession();
  if (kickedHandler) kickedHandler(msg);
}

export class ApiError extends Error {
  constructor(msg, status, data) { super(msg); this.status = status; this.data = data; }
}

export async function api(path, { method = 'GET', body, form, timeout = 30000 } = {}) {
  const headers = {};
  if (session.token) headers.Authorization = 'Bearer ' + session.token;
  if (body && !form) headers['Content-Type'] = 'application/json';
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeout);
  let r;
  try {
    r = await fetch(base() + path, { method, headers, body: form || (body ? JSON.stringify(body) : undefined), signal: ctrl.signal });
  } catch (e) {
    throw new ApiError('No network — saved on phone, will sync', 0);
  } finally { clearTimeout(t); }
  const j = await r.json().catch(() => ({}));
  if (r.status === 401 && j.code === 'SESSION_REPLACED' && session.token && !path.startsWith('/auth/login')) onKicked(j.error);
  if (!r.ok) throw new ApiError(j.error || 'Server error ' + r.status, r.status, j);
  return j;
}

export const photoUrl = (id) => `${base()}/photos/${id}/file?token=${encodeURIComponent(session.token || '')}&w=600`;
export const fileUrl = (path) => `${base()}${path}${path.includes('?') ? '&' : '?'}token=${encodeURIComponent(session.token || '')}`;
