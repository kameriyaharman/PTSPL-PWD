import { api } from './api';
import * as S from './store';
import { compute, validate } from '../engine/activity';

/** Open (or create offline) the working report for a branch. Returns localId. */
export async function openReport(branch) {
  let local = await S.getReportByBranch(branch.id);
  if (branch.reportId && (!local || !local.serverId || local.serverId !== branch.reportId)) {
    try {
      const full = await api('/reports/' + branch.reportId);
      local = await S.saveReport(S.fromServer(full, local && local.serverId === branch.reportId ? local : null));
    } catch (e) { /* offline — fall back to local */ }
  }
  if (local) return local.localId;
  if (branch.reportStatus && !['DRAFT', 'RETURNED'].includes(branch.reportStatus)) throw new Error(`Report is ${branch.reportStatus} — open it when online`);
  const r = {
    localId: S.uid(), serverId: null, branchId: branch.id, branch, workArea: branch.atmCount ? 'BOTH' : 'BRANCH', status: 'DRAFT',
    reportNo: `PTSPL-${branch.solId}-R0`, activities: {}, bm: {}, photos: [], exceptions: [], boq: branch.boq || null, inspectionDate: new Date().toISOString(), dirty: true,
  };
  await S.saveReport(r);
  await S.enqueue('CREATE_REPORT', { localId: r.localId });
  return r.localId;
}

export const editable = (r) => ['DRAFT', 'RETURNED'].includes(r.status || 'DRAFT');

export function areasOf(r) {
  const out = [];
  if (r.workArea === 'BRANCH' || r.workArea === 'BOTH') out.push('BRANCH');
  if ((r.workArea === 'ATM' || r.workArea === 'BOTH') && (r.branch.atmCount || 0) > 0) out.push('ATM');
  return out.length ? out : ['BRANCH'];
}

export function plannedFor(r, code, area, branches) {
  const boq = r.boq || ((branches || []).find((b) => b.id === r.branchId) || {}).boq || [];
  const l = boq.find((x) => x.activityCode === code && x.workArea === area);
  return l ? l.plannedQty : null;
}

export function entryOf(r, code, area) {
  const e = r.activities[code + '|' + area] || { status: 'NOT_STARTED', values: {}, applicable: true };
  return { ...e, photos: (r.photos || []).filter((p) => p.kind !== 'SIGNED_SHEET' && p.kind !== 'BM_SIGN' && p.code === code && p.area === area).map((p) => ({ key: p.key, id: p.serverId, uri: p.uri, stage: p.stage })) };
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
  if (!r.bmSignedAt) issues.push({ code: '20', name: 'BM signature', area: 'ALL', msg: 'BM digital signature pending' });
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
