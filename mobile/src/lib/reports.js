import { api } from './api';
import * as S from './store';
import { compute, validate } from '../engine/activity';

/** Open (or create offline) the working report for a branch. Returns localId. */
export async function openReport(branch) {
  let local = await S.getReportByBranch(branch.id);
  if (branch.reportId && (!local || String(local.serverId) !== String(branch.reportId))) {
    try {
      const full = await api('/reports/' + branch.reportId);
      const q = await S.queue();
      const pending = local && q.some((x) => x.payload && x.payload.localId === local.localId);
      // 8 Dec: never start a second copy of the same branch on the phone — reuse this one (a second copy was what
      // made engineers see "Not Started" again). A copy with unsent edits keeps them; the next sync merges.
      // a copy with unsent edits is kept as is — the next sync sends them and links / refreshes it
      if (!(local && pending)) local = await S.saveReport(S.fromServer(full, local ? { ...local, dirty: false } : null));
    } catch (e) { /* offline — fall back to local */ }
  }
  if (local) return local.localId;
  if (branch.reportStatus && !['DRAFT', 'RETURNED'].includes(branch.reportStatus)) throw new Error(`Report is ${branch.reportStatus} — open it when online`);
  const r = {
    localId: S.uid(), serverId: null, branchId: branch.id, branch, workArea: branch.atmCount ? 'BOTH' : 'BRANCH', status: 'DRAFT',
    reportNo: `DRAFT-${branch.solId}-R0`, activities: {}, bm: {}, photos: [], exceptions: [], boq: branch.boq || null, inspectionDate: new Date().toISOString(), dirty: true,
  };
  await S.saveReport(r);
  await S.enqueue('CREATE_REPORT', { localId: r.localId });
  return r.localId;
}

export const editable = (r) => ['DRAFT', 'RETURNED'].includes(r.status || 'DRAFT');

export function areasOf(r) {
  const out = [];
  if (r.workArea === 'BRANCH' || r.workArea === 'BOTH') out.push('BRANCH');
  if (r.workArea === 'ATM' || r.workArea === 'BOTH') out.push('ATM'); // ATM list even before ATM IDs are entered
  return out.length ? out : ['BRANCH'];
}

/** Planned qty for an activity. fixed = set by admin (read-only in the app); otherwise the engineer may enter it. */
export function plannedFor(r, code, area, branches) {
  const boq = r.boq || ((branches || []).find((b) => b.id === r.branchId) || {}).boq || [];
  const l = boq.find((x) => x.activityCode === code && x.workArea === area);
  return l ? { qty: l.plannedQty, fixed: l.source !== 'ENGINEER' } : { qty: null, fixed: false };
}

/** Engineer fills ATM IDs / branch GPS at the site. Works offline — synced via the queue. */
export async function updateSiteDetails(branchId, body) {
  const patch = {};
  if (body.atmIds !== undefined) { patch.atmIds = body.atmIds; patch.atmCount = body.atmIds.length; }
  if (body.lat !== undefined) { patch.lat = body.lat; patch.lng = body.lng; }
  const all = await S.listReports();
  for (const r of Object.values(all)) {
    if (String(r.branchId) !== String(branchId)) continue;
    const wa = patch.atmCount > 0 && r.workArea === 'BRANCH' && !(r.branch.atmCount > 0) ? 'BOTH' : r.workArea;
    await S.patchReport(r.localId, { branch: { ...r.branch, ...patch }, workArea: wa });
    if (wa !== r.workArea && ['DRAFT', 'RETURNED'].includes(r.status || 'DRAFT')) await S.enqueue('UPDATE_REPORT', { localId: r.localId, body: { workArea: wa } });
  }
  const branches = (await S.cacheGet('branches')) || [];
  await S.cacheSet('branches', branches.map((b) => (String(b.id) === String(branchId) ? { ...b, ...patch } : b)));
  await S.enqueue('SITE_DETAILS', { branchId, body });
}

export function entryOf(r, code, area) {
  const e = r.activities[code + '|' + area] || { status: 'NOT_STARTED', values: {}, applicable: true };
  return { ...e, workArea: area, photos: (r.photos || []).filter((p) => p.kind !== 'SIGNED_SHEET' && p.kind !== 'BM_SIGN' && p.code === code && p.area === area).map((p) => ({ key: p.key, id: p.serverId, uri: p.uri, stage: p.stage })) };
}

/** Module 21 — same rules as the server, computed on the phone (works offline). */
export function finalValidation(r, configs, limits) {
  const issues = []; const flags = [];
  const exempt = new Set((r.exceptions || []).filter((x) => x.decision !== 'REJECTED').map((x) => x.activityCode + '|' + x.workArea));
  for (const cfg of configs) {
    if (cfg.active === false) continue;
    for (const area of areasOf(r)) {
      if (!(cfg.appliesTo || ['BRANCH']).includes(area)) continue;
      const e = entryOf(r, cfg.code, area);
      const res = validate(cfg, e, { final: true, limits });
      res.issues.forEach((i) => {
        const tag = { code: cfg.code, name: cfg.short || cfg.name, area, msg: i.msg };
        if (i.level === 'flag') flags.push(tag);
        else if (i.level === 'error' && !exempt.has(cfg.code + '|' + area)) issues.push(tag);
      });
    }
  }
  const bm = r.bm || {};
  if (!bm.name || !bm.empNo || !bm.mobile) issues.push({ code: '20', name: 'BM details', area: 'ALL', msg: 'BM name, employee no. and mobile required' });
  if (!(r.photos || []).some((p) => p.kind === 'SIGNED_SHEET')) issues.push({ code: '20', name: 'Signed sheets', area: 'ALL', msg: 'Upload physically signed sheets' });
  return { ok: !issues.length, issues, flags };
}

/** Module 19 — consolidated material, read-only from activity entries. */
export function consolidate(r, configs, limits) {
  const groups = {};
  const lines = [];
  for (const cfg of configs) {
    for (const area of areasOf(r)) {
      if (!(cfg.appliesTo || []).includes(area)) continue;
      const e = r.activities[cfg.code + '|' + area];
      if (!e) continue;
      const res = compute(cfg, entryOf(r, cfg.code, area), limits);
      lines.push({ cfg, area, res, e });
      if (!cfg.group || cfg.billable === false) continue;
      const g = groups[cfg.group] || (groups[cfg.group] = { material: cfg.group, uom: cfg.uom, BRANCH: 0, ATM: 0 });
      g[area] = Math.round((g[area] + res.qty) * 100) / 100;
    }
  }
  return { lines, materials: Object.values(groups).map((g) => ({ ...g, total: Math.round((g.BRANCH + g.ATM) * 100) / 100 })) };
}
