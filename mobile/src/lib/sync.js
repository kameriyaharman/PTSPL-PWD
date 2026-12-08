/* Sync queue processor — pushes offline work to the server in order, idempotently. */
import NetInfo from '@react-native-community/netinfo';
import * as Application from 'expo-application';
import * as FS from 'expo-file-system/legacy';
import { api, ApiError, base, getSession } from './api';
import * as S from './store';

let running = false;
let again = false;
let lastSync = null;
let lastError = null;
export const syncState = () => ({ running, lastSync, lastError });

/* Photo upload goes through the native uploader (multipart) — fetch + FormData file uploads are not reliable on newer Expo/Android. */
async function uploadPhoto(p, extra) {
  const meta = { clientId: p.clientId, kind: p.kind || 'ACTIVITY', activityCode: p.code, workArea: p.area, photoKey: p.key, stage: p.stage, label: p.label, lat: p.lat, lng: p.lng, accuracy: p.accuracy, address: p.address, takenAt: p.takenAt, ...extra };
  const parameters = {};
  Object.entries(meta).forEach(([k, v]) => { if (v !== undefined && v !== null && v !== '') parameters[k] = String(v); });
  const info = await FS.getInfoAsync(p.uri);
  if (!info.exists) throw new ApiError('Photo file missing on phone — retake this photo', 410);
  let r;
  try {
    r = await FS.uploadAsync(base() + '/photos', p.uri, {
      httpMethod: 'POST', uploadType: FS.FileSystemUploadType.MULTIPART, fieldName: 'file',
      mimeType: p.uri.endsWith('.png') ? 'image/png' : 'image/jpeg', parameters,
      headers: { Authorization: 'Bearer ' + (getSession().token || '') },
    });
  } catch (e) {
    throw new ApiError('No network — photo will upload later', 0);
  }
  let j = {}; try { j = JSON.parse(r.body || '{}'); } catch (e) { /* not json */ }
  if (r.status < 200 || r.status >= 300) throw new ApiError(j.error || 'Photo upload failed (' + r.status + ')', r.status, j);
  return j;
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
      const r = await api(`/reports/${id}/activities/${p.code}/${p.area}`, { method: 'PUT', body: { applicable: e.applicable, status: e.status, values: e.values, reason: e.reason, remarks: e.remarks, actualQty: e.actualQty, editedAt: e.editedAt } });
      if (r.stale) { // a newer edit (from another phone) is already on the server — take it instead of ours
        const a = r.activity;
        await S.patchReport(rep.localId, (cur) => ({ activities: { ...cur.activities, [p.code + '|' + p.area]: { applicable: a.applicable, status: a.status, values: a.values || {}, reason: a.reason || '', remarks: a.remarks || '', actualQty: a.actualQty, flags: a.flags || [], editedAt: a.editedAt } } }));
        return;
      }
      await S.patchReport(rep.localId, (cur) => ({ activities: { ...cur.activities, [p.code + '|' + p.area]: { ...cur.activities[p.code + '|' + p.area], flags: r.activity.flags, actualQty: r.activity.actualQty, serverIssues: r.issues } } }));
      return;
    }
    case 'UPLOAD_PHOTO': {
      const photo = rep ? rep.photos.find((x) => x.clientId === p.clientId) : p.photo;
      if (!photo || photo.serverId) return;
      const extra = rep ? { reportId: needServer(), ...(photo.append ? { append: 'true' } : {}) } : {};
      const saved = await uploadPhoto(photo, extra);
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
        const saved = await uploadPhoto({ ...p.photo, kind: 'EXPENSE' }, {});
        photoId = saved.id;
        item.payload.photoServerId = photoId;
      }
      await api('/expenses', { method: 'POST', body: { ...p.body, photoId } });
      return;
    }
    case 'TICKET': {
      let photoIds = p.photoIds || [];
      if (p.photo && !photoIds.length) { const saved = await uploadPhoto({ ...p.photo, kind: 'TICKET' }, {}); photoIds = [saved.id]; item.payload.photoIds = photoIds; }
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
let lastFull = 0; let wantFull = false;
export async function syncNow(opts = {}) {
  if (opts.full) wantFull = true;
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
        if (e.status === 0) {
          // is the server really unreachable, or did just this item fail? keep going with the rest if the server answers
          const up = await api('/sync/ping', { timeout: 8000 }).then(() => true).catch((x) => x.status > 0);
          if (!up) { offline = true; remaining.push(item); continue; }
          const tries = (item.tries || 0) + 1;
          remaining.push({ ...item, tries, error: e.message });
          lastError = e.message;
          continue;
        }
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
    if (!offline) {
      lastSync = new Date();
      // 8 Dec: sending comes first and is quick; the big download (branch list, masters, every report) only on start,
      // on "Sync now" / pull-down, or every 10 minutes — otherwise only reports that changed on the server
      const full = wantFull || Date.now() - lastFull > 10 * 60e3;
      wantFull = false;
      await refreshCaches({ full });
      if (full) lastFull = Date.now();
    }
    await heartbeat();
  } finally {
    running = false;
    if (again) { again = false; setTimeout(syncNow, 500); }
  }
}

export async function refreshCaches({ full = true } = {}) {
  try {
    let home = null;
    if (full) {
      const [branches, acts, h] = await Promise.all([api('/branches?withBoq=1'), api('/activities'), api('/me/home').catch(() => null)]);
      await S.cacheSet('branches', branches);
      await S.cacheSet('activities', acts);
      home = h;
      try { await S.cacheSet('materials', await api('/materials')); await S.cacheSet('van', (await api('/stock/balance')).van); } catch (e) { /* ignore */ }
    } else {
      home = await api('/me/home').catch(() => null);
    }
    if (home) await S.cacheSet('home', home);
    const srvAt = {}; ((home && home.open) || []).forEach((o) => { srvAt[o.id] = o.updatedAt; });
    // reports that exist on the server but not (or not linked) on this phone — pull them in so nothing looks "lost"
    if (home && Array.isArray(home.open)) await adoptServerReports(home.open);
    await dedupeLocalReports();
    // refresh every report from the server. Only copies with nothing left to send are refreshed, and then the server
    // is the truth (8 Dec: an old "dirty" copy used to keep its stale Not-Started entries over newer server data).
    const all = await S.listReports();
    for (const r of Object.values(all)) {
      if (!r.serverId) continue;
      const q = await S.queue();
      if (q.some((x) => x.payload && x.payload.localId === r.localId)) continue; // local edits pending — don't overwrite
      // light sync: only reports the server says changed since this phone last pulled them
      if (!full && (!(r.serverId in srvAt) || (r.serverUpdatedAt && new Date(srvAt[r.serverId]).getTime() === new Date(r.serverUpdatedAt).getTime()))) continue;
      try {
        const rep = await api('/reports/' + r.serverId);
        const now = await S.getReport(r.localId);
        const q2 = await S.queue();
        if (!now || now.localUpdatedAt !== r.localUpdatedAt || q2.some((x) => x.payload && x.payload.localId === r.localId)) continue; // edited meanwhile
        await S.saveReport(S.fromServer(rep, { ...now, dirty: false }));
      } catch (e) { /* keep local */ }
    }
  } catch (e) { /* offline */ }
}

const filled = (e) => !!e && (e.status && e.status !== 'NOT_STARTED' || e.applicable === false || Object.values(e.values || {}).some((v) => v !== '' && v != null && !(Array.isArray(v) && !v.length)));

/**
 * 6 Dec: an engineer's phone showed a branch as all "Not Started" while the server had her data (report created
 * from another install / cleared app data, local copy never linked). For every server report of this engineer:
 *  - no local copy → download it;
 *  - local copy for the same branch but never linked (no serverId) → link it, keep server data, and keep (and push)
 *    only what was really filled in on this phone.
 */
async function adoptServerReports(open) {
  const all = await S.listReports();
  const locals = Object.values(all);
  for (const o of open) {
    if (o.status === 'SUPERSEDED') continue;
    if (locals.some((r) => String(r.serverId) === String(o.id))) continue;
    const local = locals.find((r) => !r.serverId && String(r.branchId) === String(o.branchId) && r.status !== 'SUPERSEDED');
    let full; try { full = await api('/reports/' + o.id); } catch (e) { continue; }
    if (!local) { await S.saveReport(S.fromServer(full, null)); continue; }
    const base = S.fromServer(full, { ...local, dirty: false });
    const mine = Object.entries(local.activities || {}).filter(([, e]) => filled(e));
    const merged = { ...base, activities: { ...base.activities, ...Object.fromEntries(mine) }, dirty: mine.length > 0 };
    await S.saveReport(merged);
    // drop the pending "create report" for it and re-send what was filled here
    const q = await S.queue();
    await S.setQueue(q.filter((x) => !(x.type === 'CREATE_REPORT' && x.payload.localId === local.localId)));
    for (const [k] of mine) { const [code, area] = k.split('|'); await S.enqueue('SAVE_ACTIVITY', { localId: local.localId, code, area }); }
  }
  // a local report that was never created on the server and has nothing queued → queue its creation again
  const q2 = await S.queue(); const now = await S.listReports();
  for (const r of Object.values(now)) {
    if (r.serverId || r.status === 'SUPERSEDED') continue;
    if (!q2.some((x) => x.type === 'CREATE_REPORT' && x.payload.localId === r.localId)) await S.enqueue('CREATE_REPORT', { localId: r.localId });
  }
}

/** Two phone copies of the same server report → keep one (the one with unsent work, else the newest), move its queue over. */
async function dedupeLocalReports() {
  const all = await S.listReports();
  const q = await S.queue();
  const groups = {};
  Object.values(all).forEach((r) => { if (r.serverId) (groups[r.serverId] = groups[r.serverId] || []).push(r); });
  let changed = false; let queue = q;
  for (const list of Object.values(groups)) {
    if (list.length < 2) continue;
    const pend = (r) => queue.filter((x) => x.payload && x.payload.localId === r.localId).length;
    list.sort((a, b) => pend(b) - pend(a) || String(b.localUpdatedAt || '').localeCompare(String(a.localUpdatedAt || '')));
    const keep = list[0];
    const photos = [...(keep.photos || [])];
    for (const other of list.slice(1)) {
      (other.photos || []).forEach((p) => { if (!photos.some((x) => x.clientId === p.clientId)) photos.push(p); });
      queue = queue.map((x) => (x.payload && x.payload.localId === other.localId ? { ...x, payload: { ...x.payload, localId: keep.localId } } : x));
      await S.removeReport(other.localId);
    }
    await S.saveReport({ ...keep, photos });
    changed = true;
  }
  if (changed) await S.setQueue(queue);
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
let retriedOnStart = false;
export function startAutoSync() {
  if (started) return; started = true;
  // edits that the server refused earlier get one fresh try each time the app starts (server rules may have been fixed since)
  if (!retriedOnStart) { retriedOnStart = true; S.queue().then((q) => (q.some((x) => x.failed) ? S.setQueue(q.map((x) => (x.failed ? { ...x, failed: false, tries: 0 } : x))) : null)).catch(() => {}); }
  NetInfo.addEventListener((s) => { if (s.isConnected) syncNow(); });
  setInterval(() => syncNow(), 60000);
  S.setOnEnqueue(() => syncNow());
}
