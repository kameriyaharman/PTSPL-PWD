const db = require('../db');
const E = require('../engine/activity');
const M = require('./masters');
const { fail } = require('../lib/core');

const EDITABLE = ['DRAFT', 'RETURNED'];

/** Work areas this report covers, given branch ATMs and chosen work area. */
function areasFor(report, branch) {
  const wa = report.workArea || 'BOTH';
  const out = [];
  if (wa === 'BRANCH' || wa === 'BOTH') out.push('BRANCH');
  if (wa === 'ATM' || wa === 'BOTH') out.push('ATM'); // engineer chose ATM — ATM IDs may still be blank
  if (!out.length) out.push('BRANCH');
  return out;
}

/** Load config for each activity in the report (by stored version, else latest). */
async function configsFor(activities) {
  const latest = await M.latestActivities();
  const byCode = {};
  latest.forEach((c) => { byCode[c.code] = c; });
  const out = {};
  for (const a of activities || []) {
    const key = a.activityCode + '@' + a.activityVersion;
    if (!out[key]) out[key] = (await M.activityVersion(a.activityCode, a.activityVersion)) || byCode[a.activityCode];
  }
  return { byCode, byVersion: out };
}

function entryFrom(act, photos) {
  return {
    applicable: act.applicable, status: act.status, values: act.values || {}, workArea: act.workArea,
    plannedQty: act.plannedQty, actualQty: act.actualQty, reason: act.reason, remarks: act.remarks,
    photos: (photos || []).filter((p) => p.activityCode === act.activityCode && p.workArea === act.workArea).map((p) => ({ key: p.photoKey, id: p.id, stage: p.stage })),
  };
}

async function loadFull(id) {
  const report = await db('reports').where({ id }).first();
  if (!report) fail(404, 'Report not found');
  const branch = await db('branches').where({ id: report.branchId }).first();
  const engineer = await db('users').where({ id: report.engineerId }).first('id', 'name', 'empId', 'mobile');
  const activities = await db('report_activities').where({ reportId: id }).orderBy([{ column: 'activityCode' }, { column: 'workArea', order: 'desc' }]);
  const photos = await db('photos').where({ reportId: id }).orderBy('id');
  const boq = await db('boq_plans').where({ branchId: report.branchId });
  const exceptions = await db('exception_requests').where({ reportId: id }).orderBy('id');
  return { report, branch, engineer, activities, photos, boq, exceptions };
}

/**
 * Module 21 — Final validation. Names exactly which activity needs correction.
 * Activities with a pending/allowed exception are exempt (supervisor decides).
 */
async function validateReport(full) {
  const { report, branch, activities, photos, boq, exceptions } = full;
  const limits = await M.getLimits();
  const { byCode, byVersion } = await configsFor(activities);
  const areas = areasFor(report, branch);
  const issues = [];
  const flags = [];
  const exempt = new Set(exceptions.filter((x) => x.decision !== 'REJECTED').map((x) => x.activityCode + '|' + x.workArea));

  for (const cfg of Object.values(byCode)) {
    if (cfg.active === false) continue;
    for (const area of areas) {
      if (!(cfg.appliesTo || ['BRANCH']).includes(area)) continue;
      const act = activities.find((a) => a.activityCode === cfg.code && a.workArea === area);
      const conf = act ? byVersion[act.activityCode + '@' + act.activityVersion] || cfg : cfg;
      const planned = boq.find((b) => b.activityCode === cfg.code && b.workArea === area);
      const entry = act ? entryFrom(act, photos) : { status: 'NOT_STARTED', plannedQty: planned ? planned.plannedQty : null };
      const r = E.validate(conf, entry, { final: true, limits });
      const tag = { activityCode: cfg.code, name: cfg.name, workArea: area };
      r.issues.forEach((i) => {
        if (i.level === 'flag') flags.push({ ...tag, msg: i.msg });
        else if (i.level === 'error') {
          if (exempt.has(cfg.code + '|' + area)) return;
          issues.push({ ...tag, msg: i.msg });
        }
      });
    }
  }
  const bm = report.bm || {};
  if (!bm.name || !bm.empNo || !bm.mobile) issues.push({ activityCode: '20', name: 'BM Verification', workArea: 'ALL', msg: 'BM name, employee no. and mobile required' });
  if (!report.bmSignedAt) issues.push({ activityCode: '20', name: 'BM Verification', workArea: 'ALL', msg: 'BM digital signature / acknowledgement pending' });
  if (!photos.some((p) => p.kind === 'SIGNED_SHEET')) issues.push({ activityCode: '20', name: 'Signed sheets', workArea: 'ALL', msg: 'Upload physically signed Material Utilisation & BM sign-off sheets' });
  return { ok: issues.length === 0, issues, flags, checkedAt: new Date().toISOString() };
}

/**
 * Module 19 / MU sheet — read-only consolidation built from activity records.
 * Each source line is keyed reportNo|code|area so it's counted once (MU-04).
 */
async function consolidate(full) {
  const { report, branch, activities, photos } = full;
  const { byCode, byVersion } = await configsFor(activities);
  const limits = await M.getLimits();
  const lines = [];
  for (const act of activities) {
    const conf = byVersion[act.activityCode + '@' + act.activityVersion] || byCode[act.activityCode];
    if (!conf) continue;
    const entry = entryFrom(act, photos);
    const res = E.compute(conf, entry, limits);
    lines.push({
      key: report.reportNo + '|' + act.activityCode + '|' + act.workArea,
      activityCode: act.activityCode, item: conf.name, group: conf.group, workArea: act.workArea,
      areaLabel: act.workArea === 'ATM' ? (branch.atmIds && branch.atmIds[0]) || 'ATM' : 'B',
      uom: conf.uom, measure: E.measureSummary(conf, entry, res), qty: res.qty,
      planned: act.plannedQty, status: E.STATUS_LABEL[res.status], exec: E.executionStatus(res.status, res.qty),
      reason: act.reason || '', remarks: act.remarks || '', billable: conf.billable !== false, boqCode: conf.boqCode,
      flags: (act.flags || []).length,
    });
  }
  // material consumption summary — Branch / ATM / Total per group
  const groups = {};
  lines.forEach((l) => {
    if (!l.group) return;
    const g = groups[l.group] || (groups[l.group] = { material: l.group, uom: l.uom, BRANCH: 0, ATM: 0, total: 0 });
    g[l.workArea] = E.round(g[l.workArea] + l.qty, 2);
    g.total = E.round(g.total + l.qty, 2);
  });
  return { lines, materials: Object.values(groups) };
}

/** Branch now assigned to this engineer → open (Draft/Returned) reports of that branch move to them, so their edits are accepted. */
async function adoptReport(report, user) {
  if (!report || !user || user.role !== 'ENGINEER' || report.engineerId === user.id || !EDITABLE.includes(report.status)) return report;
  const b = await db('branches').where({ id: report.branchId }).first('engineerId');
  if (!b || b.engineerId !== user.id) return report;
  await db('reports').where({ id: report.id }).update({ engineerId: user.id, updatedAt: new Date() });
  return { ...report, engineerId: user.id };
}

function assertEditable(report, user) {
  if (['VERIFIED_LOCKED', 'BILLED', 'SUPERSEDED'].includes(report.status)) fail(423, 'Report is locked — an authorised revision is required to change it');
  if (!EDITABLE.includes(report.status)) fail(409, 'Report is ' + report.status + ' — it can be edited only when Draft or Returned');
  if (user.role === 'ENGINEER' && report.engineerId !== user.id) fail(403, 'Only the assigned engineer can edit this report');
  if (!['ADMIN', 'ENGINEER'].includes(user.role)) fail(403, 'Not permitted for your role');
}

/** Compute and persist one activity entry (server is source of truth for qty). */
async function saveActivity(report, branch, code, area, body, user) {
  const latest = await M.latestActivities();
  const existing = await db('report_activities').where({ reportId: report.id, activityCode: code, workArea: area }).first();
  // draft / returned reports always follow the latest activity master (what the app shows); locked ones keep their version
  const latestV = (latest.find((c) => c.code === code) || {}).version;
  const version = existing && !['DRAFT', 'RETURNED'].includes(report.status) ? existing.activityVersion : (latestV || (existing && existing.activityVersion));
  const conf = await M.activityVersion(code, version);
  if (!conf) fail(400, 'Unknown activity ' + code);
  if (!(conf.appliesTo || ['BRANCH']).includes(area)) fail(400, conf.name + ' does not apply to ' + area);
  const boq = await db('boq_plans').where({ branchId: branch.id, activityCode: code, workArea: area }).first();
  const photos = await db('photos').where({ reportId: report.id, activityCode: code, workArea: area });
  const entry = {
    applicable: body.applicable !== false, status: body.status || 'NOT_STARTED', values: body.values || {}, workArea: area,
    plannedQty: boq && boq.source !== 'ENGINEER' ? boq.plannedQty : (body.plannedQty ?? (boq ? boq.plannedQty : undefined)), actualQty: body.actualQty,
    reason: body.reason, remarks: body.remarks,
    photos: photos.map((p) => ({ key: p.photoKey, id: p.id })),
  };
  // Planned qty not given by admin → the engineer's figure becomes the BOQ line (admin import later overrides it)
  const pq = body.plannedQty === '' || body.plannedQty === null || body.plannedQty === undefined ? null : Number(body.plannedQty);
  if (pq !== null && !Number.isNaN(pq) && pq >= 0 && (!boq || boq.source === 'ENGINEER') && conf.billable !== false) {
    if (boq) { if (boq.plannedQty !== pq) await db('boq_plans').where({ id: boq.id }).update({ plannedQty: pq }); }
    else await db('boq_plans').insert({ branchId: branch.id, activityCode: code, workArea: area, plannedQty: pq, source: 'ENGINEER' });
    entry.plannedQty = pq;
  }
  const r = E.validate(conf, entry, { limits: await M.getLimits() });
  const row = {
    reportId: report.id, activityCode: code, activityVersion: version, workArea: area,
    applicable: entry.applicable, status: r.status, values: JSON.stringify(entry.values), computed: JSON.stringify(r.computed),
    plannedQty: entry.plannedQty === undefined ? null : entry.plannedQty, actualQty: r.qty, uom: conf.uom,
    reason: entry.reason || null, remarks: entry.remarks || null,
    flags: JSON.stringify(r.issues.filter((i) => i.level === 'flag')),
    completedAt: r.status === 'COMPLETED' ? (existing && existing.completedAt) || new Date() : null,
    updatedAt: new Date(),
  };
  let saved;
  if (existing) [saved] = await db('report_activities').where({ id: existing.id }).update(row).returning('*');
  else [saved] = await db('report_activities').insert(row).returning('*');
  return { saved, existing, result: r };
}

module.exports = { adoptReport, EDITABLE, areasFor, configsFor, entryFrom, loadFull, validateReport, consolidate, assertEditable, saveActivity };
