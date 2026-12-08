/*
 * Offline-first store. Everything the engineer enters is written to the phone first
 * (AsyncStorage + photos copied into the app's document folder), then pushed by the
 * sync queue when the network returns. Server writes are idempotent (clientId / PUT).
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { File, Directory, Paths } from 'expo-file-system';
import * as Crypto from 'expo-crypto';

const listeners = new Set();
export const subscribe = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };
const emit = () => listeners.forEach((fn) => { try { fn(); } catch (e) { /* ignore */ } });

export const uid = () => Crypto.randomUUID();
let onEnqueue = null;
export const setOnEnqueue = (fn) => { onEnqueue = fn; };

async function getJSON(key, def) { try { const v = await AsyncStorage.getItem(key); return v ? JSON.parse(v) : def; } catch (e) { return def; } }
async function setJSON(key, v) { await AsyncStorage.setItem(key, JSON.stringify(v)); }

// ---------- cache of server lists (works offline) ----------
export const cacheGet = (k, def = null) => getJSON('cache:' + k, def);
export const cacheSet = (k, v) => setJSON('cache:' + k, v);

// ---------- local reports ----------
// report = { localId, serverId, branchId, branch, workArea, status, reportNo, activities: { 'code|AREA': entry }, bm, bmSignedAt, siteStatus, remarks, photos: [] , exceptions: [] }
export async function listReports() { return getJSON('reports', {}); }
export async function getReport(localId) { const all = await listReports(); return all[localId] || null; }
// the phone's working copy for a branch: never a superseded one; the newest server report first, then the most recently edited
export async function getReportByBranch(branchId) {
  const all = await listReports();
  const mine = Object.values(all).filter((r) => String(r.branchId) === String(branchId) && !['SUPERSEDED'].includes(r.status));
  mine.sort((a, b) => (Number(b.serverId) || 0) - (Number(a.serverId) || 0) || String(b.localUpdatedAt || '').localeCompare(String(a.localUpdatedAt || '')));
  return mine[0] || null;
}
export async function saveReport(r) { const all = await listReports(); all[r.localId] = { ...r, localUpdatedAt: new Date().toISOString() }; await setJSON('reports', all); emit(); return all[r.localId]; }
export async function patchReport(localId, patch) { const r = await getReport(localId); return saveReport({ ...r, ...(typeof patch === 'function' ? patch(r) : patch) }); }
export async function removeReport(localId) { const all = await listReports(); delete all[localId]; await setJSON('reports', all); emit(); }

/** Build/refresh a local report from the server's full report. Keeps unsynced local photos. */
export function fromServer(full, existing) {
  const acts = {};
  full.activities.forEach((a) => {
    acts[a.activityCode + '|' + a.workArea] = { applicable: a.applicable, status: a.status, values: a.values || {}, reason: a.reason || '', remarks: a.remarks || '', plannedQty: a.plannedQty, actualQty: a.actualQty, flags: a.flags || [], editedAt: a.editedAt };
  });
  const serverPhotos = full.photos.map((p) => ({ clientId: 'srv-' + p.id, serverId: p.id, kind: p.kind, code: p.activityCode, area: p.workArea, key: p.photoKey, stage: p.stage, label: p.label, mime: p.mime }));
  const localOnly = existing ? (existing.photos || []).filter((p) => !p.serverId) : [];
  const bm = full.report.bm || {};
  return {
    localId: existing ? existing.localId : uid(), serverId: full.report.id, branchId: full.branch.id, branch: full.branch,
    workArea: full.report.workArea, status: full.report.status, reportNo: full.report.reportNo, revision: full.report.revision, serverUpdatedAt: full.report.updatedAt,
    supervisorRemark: full.report.supervisorRemark, verifierRemark: full.report.verifierRemark,
    activities: existing && existing.status === full.report.status && existing.dirty ? { ...acts, ...existing.activities } : acts,
    bm, bmSignedAt: full.report.bmSignedAt, siteStatus: full.report.siteStatus || '', remarks: full.report.remarks || '',
    photos: [...serverPhotos, ...localOnly], exceptions: full.exceptions || [], boq: full.boq || [],
    // keep 'edited on this phone' so a later refresh never replaces local entries with older server data
    dirty: !!(existing && existing.dirty && existing.status === full.report.status),
  };
}

// ---------- photos on device ----------
function photoDir() {
  const d = new Directory(Paths.document, 'ptspl-photos');
  if (!d.exists) d.create({ intermediates: true });
  return d;
}
/** Copy a camera/cache image into permanent app storage so it survives until synced. */
export async function keepPhoto(uri) {
  const src = new File(uri);
  const dest = new File(photoDir(), uid() + '.jpg');
  await src.copy(dest);
  return dest.uri;
}
export async function writeBase64Png(b64) {
  const f = new File(photoDir(), uid() + '.png');
  f.create();
  await f.write(b64, { encoding: 'base64' });
  return f.uri;
}
export function deleteLocalFile(uri) { try { const f = new File(uri); if (f.exists) f.delete(); } catch (e) { /* ignore */ } }

// ---------- sync queue ----------
export async function queue() { return getJSON('queue', []); }
export async function enqueue(type, payload) {
  const q = await queue();
  // collapse repeated activity saves for the same activity — only the latest matters
  if (type === 'SAVE_ACTIVITY') {
    const i = q.findIndex((x) => x.type === type && x.payload.localId === payload.localId && x.payload.code === payload.code && x.payload.area === payload.area);
    if (i >= 0) q.splice(i, 1);
  }
  if (type === 'UPDATE_REPORT') {
    const i = q.findIndex((x) => x.type === type && x.payload.localId === payload.localId);
    if (i >= 0) { payload = { ...payload, body: { ...q[i].payload.body, ...payload.body } }; q.splice(i, 1); }
  }
  q.push({ id: uid(), type, payload, tries: 0, at: new Date().toISOString() });
  await setJSON('queue', q); emit();
  if (onEnqueue) setTimeout(onEnqueue, 1200);
}
export async function setQueue(q) { await setJSON('queue', q); emit(); }

export async function clearAll() {
  const keys = await AsyncStorage.getAllKeys();
  await AsyncStorage.multiRemove(keys.filter((k) => k.startsWith('cache:') || k === 'reports' || k === 'queue'));
  emit();
}
