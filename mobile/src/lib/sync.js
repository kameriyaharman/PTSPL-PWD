/* Sync queue processor — pushes offline work to the server in order, idempotently. */
import NetInfo from '@react-native-community/netinfo';
import * as Application from 'expo-application';
import { api, ApiError } from './api';
import * as S from './store';

let running = false;
let again = false;
let lastSync = null;
let lastError = null;
export const syncState = () => ({ running, lastSync, lastError });

function photoForm(p, extra) {
  const fd = new FormData();
  fd.append('file', { uri: p.uri, name: (p.clientId || 'photo') + (p.uri.endsWith('.png') ? '.png' : '.jpg'), type: p.uri.endsWith('.png') ? 'image/png' : 'image/jpeg' });
  const meta = { clientId: p.clientId, kind: p.kind || 'ACTIVITY', activityCode: p.code, workArea: p.area, photoKey: p.key, stage: p.stage, label: p.label, lat: p.lat, lng: p.lng, accuracy: p.accuracy, address: p.address, takenAt: p.takenAt, ...extra };
  Object.entries(meta).forEach(([k, v]) => { if (v !== undefined && v !== null && v !== '') fd.append(k, String(v)); });
  return fd;
}

async function handle(item) {
  const p = item.payload;
  const rep = p.localId ? await S.getReport(p.localId) : null;
  const needServer = () => { if (!rep || !rep.serverId) throw new ApiError('waiting for report to be created', -1); return rep.serverId; };
  switch (item.type) {
    case 'CREATE_REPORT': {
      if (rep && rep.serverId) return;
      const r = await api('/reports', { method: 'POST', body: { branchId: rep.branchId, workArea: rep.workArea, clientId: rep.localId } });
      await S.patchReport(rep.localId, { serverId: r.id, reportNo: r.reportNo, status: r.status });
      return;
    }
    case 'SAVE_ACTIVITY': {
      const id = needServer();
      const e = rep.activities[p.code + '|' + p.area];
      if (!e) return;
      const r = await api(`/reports/${id}/activities/${p.code}/${p.area}`, { method: 'PUT', body: { applicable: e.applicable, status: e.status, values: e.values, reason: e.reason, remarks: e.remarks, actualQty: e.actualQty } });
      await S.patchReport(rep.localId, (cur) => ({ activities: { ...cur.activities, [p.code + '|' + p.area]: { ...cur.activities[p.code + '|' + p.area], flags: r.activity.flags, actualQty: r.activity.actualQty, serverIssues: r.issues } } }));
      return;
    }
    case 'UPLOAD_PHOTO': {
      const photo = rep ? rep.photos.find((x) => x.clientId === p.clientId) : p.photo;
      if (!photo || photo.serverId) return;
      const extra = rep ? { reportId: needServer(), ...(photo.append ? { append: 'true' } : {}) } : {};
      const saved = await api('/photos', { method: 'POST', form: photoForm(photo, extra), timeout: 120000 });
      if (rep) {
        await S.patchReport(rep.localId, (cur) => ({ photos: cur.photos.map((x) => (x.clientId === p.clientId ? { ...x, serverId: saved.id } : x)) }));
        S.deleteLocalFile(photo.uri);
      }
      return saved;
    }
    case 'DELETE_PHOTO':
      try { await api(`/photos/${p.serverId}`, { method: 'DELETE' }); } catch (x) { if (x.status !== 404) throw x; }
      return;
    case 'UPDATE_REPORT':
      await api(`/reports/${needServer()}`, { method: 'PUT', body: p.body });
      return;
    case 'EXCEPTION': {
      const x = await api(`/reports/${needServer()}/exceptions`, { method: 'POST', body: p.body });
      await S.patchReport(rep.localId, (cur) => ({ exceptions: [...(cur.exceptions || []).filter((y) => y.clientId !== p.body.clientId), { ...x, clientId: p.body.clientId }] }));
      return;
    }
    case 'CHECKIN': {
      const r = await api('/attendance/checkin', { method: 'POST', body: p.body });
      await S.cacheSet('att:' + p.body.clientId, r.id);
      return;
    }
    case 'CHECKOUT': {
      const attId = await S.cacheGet('att:' + p.checkinClientId);
      if (!attId) throw new ApiError('waiting for check-in to sync', -1);
      await api(`/attendance/${attId}/checkout`, { method: 'POST', body: p.body });
      return;
    }
    case 'EXPENSE': {
      let photoId = p.photoServerId;
      if (p.photo && !photoId) {
        const saved = await api('/photos', { method: 'POST', form: photoForm({ ...p.photo, kind: 'EXPENSE' }, {}), timeout: 120000 });
        photoId = saved.id;
        item.payload.photoServerId = photoId;
      }
      await api('/expenses', { method: 'POST', body: { ...p.body, photoId } });
      return;
    }
    case 'TICKET': {
      let photoIds = p.photoIds || [];
      if (p.photo && !photoIds.length) { const saved = await api('/photos', { method: 'POST', form: photoForm({ ...p.photo, kind: 'TICKET' }, {}), timeout: 120000 }); photoIds = [saved.id]; item.payload.photoIds = photoIds; }
      await api('/tickets', { method: 'POST', body: { ...p.body, photoIds } });
      return;
    }
    case 'SITE_DETAILS': await api(`/branches/${p.branchId}/site-details`, { method: 'PUT', body: p.body }); return;
    case 'STOCK': await api('/stock', { method: 'POST', body: p.body }); return;
    case 'PROGRESS': await api('/progress', { method: 'POST', body: p.body }); return;
    default: return;
  }
}

/** Process the queue once. Stops at the first network error; skips items blocked on a parent. */
export async function syncNow() {
  if (running) { again = true; return; }
  const net = await NetInfo.fetch();
  if (!net.isConnected) return;
  running = true; lastError = null;
  try {
    let q = await S.queue();
    const remaining = [];
    let offline = false;
    for (const item of q) {
      if (offline || item.failed) { remaining.push(item); continue; }
      try {
        await handle(item);
      } catch (e) {
        if (e.status === 0) { offline = true; remaining.push(item); continue; }
        if (e.status === -1) { remaining.push(item); continue; }
        if (e.status === 401) { offline = true; lastError = 'Login expired — logout and login again'; remaining.push(item); continue; }
        const tries = (item.tries || 0) + 1;
        remaining.push({ ...item, tries, error: e.message, failed: e.status >= 400 && e.status < 500 && tries >= 3 });
        lastError = e.message;
      }
    }
    // items enqueued while we were syncing
    const now = await S.queue();
    const seen = new Set(q.map((x) => x.id));
    await S.setQueue([...remaining, ...now.filter((x) => !seen.has(x.id))]);
    if (!offline) { lastSync = new Date(); await refreshCaches(); }
    await heartbeat();
  } finally {
    running = false;
    if (again) { again = false; setTimeout(syncNow, 500); }
  }
}

export async function refreshCaches() {
  try {
    const [branches, acts, home] = await Promise.all([api('/branches?withBoq=1'), api('/activities'), api('/me/home').catch(() => null)]);
    await S.cacheSet('branches', branches);
    await S.cacheSet('activities', acts);
    if (home) await S.cacheSet('home', home);
    try { await S.cacheSet('materials', await api('/materials')); await S.cacheSet('van', (await api('/stock/balance')).van); } catch (e) { /* ignore */ }
    // pull server state of reports that changed status (returned / approved / locked)
    const all = await S.listReports();
    for (const r of Object.values(all)) {
      if (!r.serverId) continue;
      const q = await S.queue();
      if (q.some((x) => x.payload.localId === r.localId)) continue; // local edits pending — don't overwrite
      try { const full = await api('/reports/' + r.serverId); await S.saveReport(S.fromServer(full, r)); } catch (e) { /* keep local */ }
    }
  } catch (e) { /* offline */ }
}

async function heartbeat() {
  try {
    const q = await S.queue();
    await api('/sync/heartbeat', { method: 'POST', body: { deviceId: Application.getAndroidId ? Application.getAndroidId() : 'app', appVersion: Application.nativeApplicationVersion, pending: q.length, pendingPhotos: q.filter((x) => x.type === 'UPLOAD_PHOTO').length, failed: q.filter((x) => x.failed).map((x) => ({ label: x.type, error: x.error })) } });
  } catch (e) { /* ignore */ }
}

export async function retryFailed() {
  const q = await S.queue();
  await S.setQueue(q.map((x) => ({ ...x, failed: false, tries: 0 })));
  return syncNow();
}

let started = false;
export function startAutoSync() {
  if (started) return; started = true;
  NetInfo.addEventListener((s) => { if (s.isConnected) syncNow(); });
  setInterval(() => syncNow(), 60000);
  S.setOnEnqueue(() => syncNow());
}
