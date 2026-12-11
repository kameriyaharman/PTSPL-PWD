const router = require('express').Router();
const db = require('../db');
const R = require('../services/reports');
const M = require('../services/masters');
const { wrap, auth, need, can, audit, diff, pick, fail, scopeBranches, canSeeBranch, today, hidePo } = require('../lib/core');

router.use(auth);

async function getScoped(req, id) {
  const report = await db('reports').where({ id }).first();
  if (!report || !(await canSeeBranch(req.user, report.branchId))) fail(404, 'Report not found');
  return R.adoptReport(report, req.user);
}

// List (scoped) — filters: status, state, engineerId, branchId, from, to, flagged
router.get('/reports', wrap(async (req, res) => {
  const q = db('reports as r').join('branches as b', 'b.id', 'r.branchId').join('users as u', 'u.id', 'r.engineerId')
    .select('r.id', 'r.reportNo', 'r.revision', 'r.status', 'r.workArea', 'r.inspectionDate', 'r.submittedAt', 'r.approvedAt', 'r.verifiedAt', 'r.lockedAt', 'r.updatedAt', 'r.validation', 'r.supervisorRemark', 'r.verifierRemark',
      'b.id as branchId', 'b.solId', 'b.name as branchName', 'b.state', 'b.district', 'b.atmCount', 'u.name as engineerName', 'u.id as engineerId')
    .select(db.raw(`(select count(*) from report_activities a where a."reportId"=r.id and jsonb_array_length(coalesce(a.flags,'[]'::jsonb))>0)::int as "flagCount"`))
    .select(db.raw(`(select count(*) from exception_requests x where x."reportId"=r.id and x.decision='PENDING')::int as "pendingExceptions"`))
    .select(db.raw(`(select count(*) from photos p where p."reportId"=r.id and p.kind='SIGNED_SHEET')::int as "signedSheets"`))
    .select(db.raw(`(select count(*) from report_activities a where a."reportId"=r.id and a.status in ('COMPLETED','EXISTING','NOT_FEASIBLE','NOT_APPLICABLE'))::int as "doneCount"`))
    .orderBy('r.updatedAt', 'desc');
  scopeBranches(q, req.user);
  if (['FINANCE', 'CLIENT'].includes(req.user.role)) q.whereIn('r.status', ['VERIFIED_LOCKED', 'BILLED']); // Accounts / Client: final reports only
  const { status, state, engineerId, branchId, from, to } = req.query;
  if (status) q.whereIn('r.status', String(status).split(','));
  else q.whereNot('r.status', 'SUPERSEDED');
  if (state) q.where('b.state', state);
  if (engineerId) q.where('r.engineerId', engineerId);
  if (branchId) q.where('r.branchId', branchId);
  if (from) q.where('r.updatedAt', '>=', from);
  if (to) q.where('r.updatedAt', '<', db.raw(`?::date + 1`, [to]));
  res.json(await q.limit(Math.min(Number(req.query.limit) || 500, 2000)));
}));

// Create (or return the open report) for a branch — idempotent with clientId
router.post('/reports', need('report.edit'), wrap(async (req, res) => {
  const { branchId, workArea, clientId, inspectionDate } = req.body || {};
  if (clientId) { const dup = await db('reports').where({ clientId }).first(); if (dup) return res.json(dup); }
  if (!(await canSeeBranch(req.user, branchId))) fail(403, 'Branch is not assigned to you');
  const branch = await db('branches').where({ id: branchId }).first();
  const open = await db('reports').where({ branchId }).whereNot('status', 'SUPERSEDED').orderBy('revision', 'desc').first();
  if (open && R.EDITABLE.includes(open.status)) return res.json(hidePo(open, req.user));
  if (open) fail(409, `Report ${open.reportNo} is ${open.status}. A new revision must be authorised by a supervisor.`);
  const [row] = await db('reports').insert({
    clientId: clientId || null, reportNo: `DRAFT-${branch.solId}-R0`, /* real serial PTSPL-1502-R0 … is given at first submission */ branchId, revision: 0,
    engineerId: req.user.role === 'ENGINEER' ? req.user.id : branch.engineerId || req.user.id,
    workArea: workArea || 'BOTH', inspectionDate: inspectionDate || new Date(),
  }).returning('*');
  await audit(req, 'Report created', 'report', row.reportNo, null, { branch: branch.solId });
  res.json(row);
}));

router.get('/reports/:id', wrap(async (req, res) => {
  await getScoped(req, req.params.id);
  const full = await R.loadFull(req.params.id);
  const cons = await R.consolidate(full);
  const validation = await R.validateReport(full);
  const names = await db('users').whereIn('id', [full.report.approvedById, full.report.verifiedById].filter(Boolean)).select('id', 'name');
  const nm = Object.fromEntries(names.map((n) => [n.id, n.name]));
  const isBill = can(req.user, 'billing');
  res.json({
    ...full, report: hidePo(full.report, req.user), branch: hidePo(full.branch, req.user), consolidation: cons, validation,
    approvedByName: nm[full.report.approvedById], verifiedByName: nm[full.report.verifiedById],
    photos: full.photos.filter((p) => isBill || p.kind !== 'PO_DOC').map((p) => pick(p, ['id', 'kind', 'activityCode', 'workArea', 'photoKey', 'stage', 'label', 'lat', 'lng', 'accuracy', 'address', 'takenAt', 'mime'])),
  });
}));

// Header / BM details / site status
router.put('/reports/:id', wrap(async (req, res) => {
  const report = await getScoped(req, req.params.id);
  R.assertEditable(report, req.user);
  const b = req.body || {};
  const upd = pick(b, ['workArea', 'siteStatus', 'remarks', 'inspectionDate']);
  if (b.bm) upd.bm = JSON.stringify({ ...(report.bm || {}), ...pick(b.bm, ['name', 'empNo', 'mobile', 'remarks', 'gpsDistance']) });
  if (b.bmAcknowledge) upd.bmSignedAt = new Date(); // BM digital acknowledgement, time-stamped
  if (b.bmAcknowledge === false) upd.bmSignedAt = null;
  upd.updatedAt = new Date();
  const [after] = await db('reports').where({ id: report.id }).update(upd).returning('*');
  const [x, y] = diff(report, after);
  await audit(req, b.bmAcknowledge ? 'BM digital sign' : 'Report updated', 'report', report.reportNo, x, y);
  res.json(after);
}));

// Save one activity entry (engine recomputes; server is the source of truth)
router.put('/reports/:id/activities/:code/:area', wrap(async (req, res) => {
  const report = await getScoped(req, req.params.id);
  R.assertEditable(report, req.user);
  const branch = await db('branches').where({ id: report.branchId }).first();
  const area = req.params.area.toUpperCase();
  const body = { ...(req.body || {}) };
  // older apps send "Auto-set: same as Module 13" for Stair End — show Stair Start's own reason & remarks instead
  if (req.params.code === '14' && /^Auto-set/.test(body.remarks || '')) {
    const s13 = await db('report_activities').where({ reportId: report.id, activityCode: '13', workArea: area }).first();
    body.reason = s13 ? s13.reason : body.reason; body.remarks = s13 ? s13.remarks || '' : '';
  }
  // 8 Dec: the same engineer login was on several phones — an older phone coming online overwrote newer entries.
  // Keep the newest edit (by the time it was made on the phone); older or undated edits from the app are ignored.
  if (req.user.role === 'ENGINEER') {
    const cur = await db('report_activities').where({ reportId: report.id, activityCode: req.params.code, workArea: area }).first();
    const t = body.editedAt ? new Date(body.editedAt) : null;
    if (cur && cur.editedAt && (!t || Number.isNaN(t.getTime()) || t < new Date(cur.editedAt))) {
      return res.json({ activity: cur, issues: [], stale: true });
    }
  }
  const { saved, existing, result } = await R.saveActivity(report, branch, req.params.code, area, body, req.user);
  await db('reports').where({ id: report.id }).update({ updatedAt: new Date() });
  if (existing) {
    const [x, y] = diff(pick(existing, ['status', 'values', 'actualQty', 'reason', 'remarks', 'applicable']), pick(saved, ['status', 'values', 'actualQty', 'reason', 'remarks', 'applicable']));
    if (Object.keys(y).length) await audit(req, 'Edited ' + req.params.code + ' ' + area, 'report', report.reportNo, x, y);
  } else await audit(req, 'Activity started ' + req.params.code + ' ' + area, 'report', report.reportNo, null, { status: saved.status });
  // Module 14 auto-link: no staircase in 13 → 14 Not Applicable too
  if (req.params.code === '13' && saved.status === 'NOT_APPLICABLE') {
    const s14 = await db('report_activities').where({ reportId: report.id, activityCode: '14', workArea: area }).first();
    if (!s14 || s14.status === 'NOT_STARTED' || (s14.status === 'NOT_APPLICABLE' && /^Auto-set/.test(s14.remarks || '')) || (s14.status === 'NOT_APPLICABLE' && s14.reason === (existing && existing.reason))) {
      await R.saveActivity(report, branch, '14', area, { applicable: false, status: 'NOT_APPLICABLE', reason: saved.reason, remarks: saved.remarks || '' }, req.user);
    }
  }
  res.json({ activity: saved, issues: result.issues, computed: result.computed, checks: result.checks, qty: result.qty });
}));

router.post('/reports/:id/validate', wrap(async (req, res) => {
  await getScoped(req, req.params.id);
  res.json(await R.validateReport(await R.loadFull(req.params.id)));
}));

// Engineer requests an exception (Module 21) for an activity that can't be completed
router.post('/reports/:id/exceptions', wrap(async (req, res) => {
  const report = await getScoped(req, req.params.id);
  R.assertEditable(report, req.user);
  const { activityCode, workArea, reason, installBy } = req.body || {};
  if (!activityCode || !reason) fail(400, 'Activity and reason required');
  const [x] = await db('exception_requests').insert({ reportId: report.id, activityCode, workArea: workArea || 'BRANCH', reason, installBy: installBy || null, requestedById: req.user.id }).returning('*');
  await audit(req, 'Exception requested', 'report', report.reportNo, null, x);
  res.json(x);
}));

/** Running report serial: PTSPL-1502-R0, PTSPL-1503-R0, … (client, 3 Dec). Revisions keep the serial and bump -R. */
async function nextSerial(trx) {
  await trx('settings').insert({ key: 'report_serial_next', value: JSON.stringify(1502) }).onConflict('key').ignore();
  const row = await trx('settings').where({ key: 'report_serial_next' }).forUpdate().first();
  let n = Number(typeof row.value === 'string' ? JSON.parse(row.value) : row.value) || 1502;
  while (await trx('reports').where('reportNo', 'like', `PTSPL-${n}-R%`).first()) n++;
  await trx('settings').where({ key: 'report_serial_next' }).update({ value: JSON.stringify(n + 1) });
  return `PTSPL-${n}-R0`;
}

router.post('/reports/:id/submit', wrap(async (req, res) => {
  const report = await getScoped(req, req.params.id);
  R.assertEditable(report, req.user);
  const full = await R.loadFull(report.id);
  const v = await R.validateReport(full);
  if (!v.ok) fail(422, 'Incomplete report cannot be submitted', { validation: v });
  const after = await db.transaction(async (trx) => {
    const upd = { status: 'SUBMITTED', submittedAt: new Date(), validation: JSON.stringify(v), updatedAt: new Date() };
    if (String(report.reportNo).startsWith('DRAFT-')) upd.reportNo = await nextSerial(trx);
    const [row] = await trx('reports').where({ id: report.id }).update(upd).returning('*');
    return row;
  });
  if (after.reportNo !== report.reportNo) await audit(req, 'Report number assigned', 'report', after.reportNo, { reportNo: report.reportNo }, { reportNo: after.reportNo });
  await audit(req, 'Submitted', 'report', report.reportNo, { status: report.status }, { status: 'SUBMITTED' });
  res.json(after);
}));

// ---------- Supervisor ----------
router.post('/exceptions/:id/decide', need('report.approve'), wrap(async (req, res) => {
  const x = await db('exception_requests').where({ id: req.params.id }).first();
  if (!x) fail(404, 'Exception not found');
  const report = await getScoped(req, x.reportId);
  const { decision, remark, followUpDate } = req.body || {};
  if (!['ALLOWED', 'REJECTED'].includes(decision)) fail(400, 'Decision must be ALLOWED or REJECTED');
  if (!remark) fail(400, 'Supervisor remark required');
  const [after] = await db('exception_requests').where({ id: x.id }).update({ decision, remark, followUpDate: followUpDate || x.installBy || null, decidedById: req.user.id, decidedAt: new Date() }).returning('*');
  if (decision === 'ALLOWED' && (followUpDate || x.installBy)) {
    const acts = await M.latestActivities();
    const a = acts.find((c) => c.code === x.activityCode);
    await db('schedules').insert({ branchId: report.branchId, date: followUpDate || x.installBy, engineerId: report.engineerId, priority: 'High', objective: `Exception follow-up: ${a ? a.short || a.name : x.activityCode}`, status: 'Auto-scheduled', auto: true });
  }
  await audit(req, 'Exception ' + decision.toLowerCase(), 'report', report.reportNo, x, after);
  res.json(after);
}));

router.post('/reports/:id/approve', need('report.approve'), wrap(async (req, res) => {
  const report = await getScoped(req, req.params.id);
  if (report.status !== 'SUBMITTED') fail(409, 'Only submitted reports can be approved');
  const pending = await db('exception_requests').where({ reportId: report.id, decision: 'PENDING' }).first();
  if (pending) fail(409, 'Decide pending exception requests first');
  const [after] = await db('reports').where({ id: report.id }).update({ status: 'APPROVED', approvedById: req.user.id, approvedAt: new Date(), supervisorRemark: (req.body || {}).remark || null, updatedAt: new Date() }).returning('*');
  await audit(req, 'Supervisor approved', 'report', report.reportNo, { status: report.status }, { status: 'APPROVED', remark: after.supervisorRemark });
  res.json(after);
}));

router.post('/reports/:id/return', wrap(async (req, res) => {
  const report = await getScoped(req, req.params.id);
  const remark = (req.body || {}).remark;
  if (!remark) fail(400, 'Remark required when returning a report');
  const fromSup = report.status === 'SUBMITTED' && can(req.user, 'report.approve');
  const fromCentral = report.status === 'APPROVED' && can(req.user, 'report.verify'); // discrepancy
  if (!fromSup && !fromCentral) fail(403, 'Cannot return this report at its current stage');
  const upd = { status: 'RETURNED', updatedAt: new Date() };
  if (fromSup) upd.supervisorRemark = remark; else { upd.verifierRemark = remark; upd.verifiedById = req.user.id; }
  const [after] = await db('reports').where({ id: report.id }).update(upd).returning('*');
  await audit(req, fromCentral ? 'Central discrepancy — returned' : 'Supervisor returned', 'report', report.reportNo, { status: report.status }, { status: 'RETURNED', remark });
  res.json(after);
}));

// ---------- PTSPL Central Team: verify signed sheets vs system → LOCK (MU-06/MU-10) ----------
router.post('/reports/:id/verify', need('report.verify'), wrap(async (req, res) => {
  const report = await getScoped(req, req.params.id);
  if (report.status !== 'APPROVED') fail(409, 'Only supervisor-approved reports can be verified');
  const { qtyMatch, signPresent, idMatch, remark } = req.body || {};
  if (!remark) fail(400, 'Verifier remark required');
  if (!(qtyMatch && signPresent && idMatch)) fail(400, 'All checks must pass to lock — use Discrepancy to return');
  const sheets = await db('photos').where({ reportId: report.id, kind: 'SIGNED_SHEET' }).count('* as n').first();
  if (Number(sheets.n) === 0) fail(409, 'No signed sheet uploaded');
  const now = new Date();
  const full = await R.loadFull(report.id);
  const cons = await R.consolidate(full);
  await db.transaction(async (trx) => {
    await trx('reports').where({ id: report.id }).update({ status: 'VERIFIED_LOCKED', verifiedById: req.user.id, verifiedAt: now, lockedAt: now, verifierRemark: remark, verifyChecks: JSON.stringify({ qtyMatch, signPresent, idMatch }), updatedAt: now });
    // site usage posted automatically to the material ledger from activity quantities (idempotent)
    for (const l of cons.lines) {
      if (!l.billable || !l.qty || !l.group) continue;
      let mat = await trx('materials').where({ name: l.group }).first();
      if (!mat) [mat] = await trx('materials').insert({ name: l.group, uom: l.uom, group: l.group }).returning('*');
      await trx('stock_txns').insert({ sourceKey: l.key, materialId: mat.id, type: 'USAGE', qty: l.qty, branchId: report.branchId, issuedToId: report.engineerId, ref: report.reportNo, createdById: req.user.id })
        .onConflict('sourceKey').ignore();
    }
  });
  await audit(req, 'Verified & locked', 'report', report.reportNo, { status: report.status }, { status: 'VERIFIED_LOCKED', remark });
  res.json(await db('reports').where({ id: report.id }).first());
}));

// ---------- Authorised revision (old version retained; fresh BM acknowledgement required) ----------
router.post('/reports/:id/revise', need('report.revise'), wrap(async (req, res) => {
  const report = await getScoped(req, req.params.id);
  if (!['VERIFIED_LOCKED', 'BILLED'].includes(report.status)) fail(409, 'Only locked reports need a revision');
  const reason = (req.body || {}).reason;
  if (!reason) fail(400, 'Revision reason required');
  const branch = await db('branches').where({ id: report.branchId }).first();
  const rev = report.revision + 1;
  const created = await db.transaction(async (trx) => {
    await trx('reports').where({ id: report.id }).update({ status: 'SUPERSEDED', updatedAt: new Date() });
    const [n] = await trx('reports').insert({
      reportNo: `${String(report.reportNo).replace(/-R\d+$/, '')}-R${rev}`, branchId: report.branchId, engineerId: report.engineerId, revision: rev,
      parentReportId: report.id, revisionReason: reason, workArea: report.workArea, status: 'DRAFT', inspectionDate: report.inspectionDate,
      bm: report.bm ? JSON.stringify({ ...report.bm }) : null, siteStatus: report.siteStatus, remarks: report.remarks,
    }).returning('*');
    const acts = await trx('report_activities').where({ reportId: report.id });
    for (const a of acts) {
      const { id, reportId, ...rest } = a;
      await trx('report_activities').insert({ ...rest, reportId: n.id, values: JSON.stringify(a.values || {}), computed: JSON.stringify(a.computed || {}), flags: JSON.stringify(a.flags || []) });
    }
    const photos = await trx('photos').where({ reportId: report.id, kind: 'ACTIVITY' });
    for (const p of photos) { const { id, reportId, clientId, ...rest } = p; await trx('photos').insert({ ...rest, reportId: n.id }); }
    return n;
  });
  await audit(req, 'Authorised revision', 'report', created.reportNo, { from: report.reportNo }, { reason, revision: rev });
  res.json(created);
}));

router.get('/reports/:id/history', wrap(async (req, res) => {
  const report = await getScoped(req, req.params.id);
  const all = await db('reports').where({ branchId: report.branchId }).orderBy('revision', 'desc').select('id', 'reportNo', 'revision', 'status', 'revisionReason', 'lockedAt', 'createdAt');
  const nos = all.map((r) => r.reportNo);
  const log = await db('audit_log').where('entity', 'report').whereIn('recordId', nos).orderBy('at', 'desc').limit(300);
  res.json({ revisions: all, log });
}));

// ---------- Inspection schedule ----------
router.get('/schedules', wrap(async (req, res) => {
  const q = db('schedules as s').join('branches as b', 'b.id', 's.branchId').leftJoin('users as u', 'u.id', 's.engineerId')
    .select('s.*', 'b.solId', 'b.name as branchName', 'u.name as engineerName')
    .select(db.raw(`(select to_char(a."checkinAt" at time zone 'Asia/Kolkata','HH24:MI') from attendance a where a."branchId"=s."branchId" and a."userId"=s."engineerId" and a.date=s.date order by a.id limit 1) as "checkinTime"`))
    .orderBy('s.date');
  scopeBranches(q, req.user);
  if (req.user.role === 'ENGINEER') q.where('s.engineerId', req.user.id);
  if (req.query.from) q.where('s.date', '>=', req.query.from);
  if (req.query.to) q.where('s.date', '<=', req.query.to);
  if (req.query.date) q.where('s.date', req.query.date);
  res.json(await q);
}));

router.post('/schedules', need('ops'), wrap(async (req, res) => {
  const b = pick(req.body || {}, ['branchId', 'date', 'engineerId', 'priority', 'objective']);
  if (!b.branchId || !b.date) fail(400, 'Branch and date required');
  if (!b.engineerId) { const br = await db('branches').where({ id: b.branchId }).first(); b.engineerId = br && br.engineerId; }
  const [row] = await db('schedules').insert(b).returning('*');
  await audit(req, 'Visit scheduled', 'schedule', row.id, null, row);
  res.json(row);
}));

router.put('/schedules/:id', need('ops'), wrap(async (req, res) => {
  const [row] = await db('schedules').where({ id: req.params.id }).update({ ...pick(req.body || {}, ['date', 'engineerId', 'priority', 'objective', 'status']), updatedAt: new Date() }).returning('*');
  res.json(row);
}));

router.delete('/schedules/:id', need('ops'), wrap(async (req, res) => {
  await db('schedules').where({ id: req.params.id }).del();
  await audit(req, 'Visit removed', 'schedule', req.params.id);
  res.json({ ok: true });
}));

// Engineer home: counts, today's schedule, returned reports
router.get('/me/home', wrap(async (req, res) => {
  const u = req.user;
  const sites = await db('branches').where({ engineerId: u.id }).count('* as n').first();
  const reports = await db('reports as r').join('branches as b', 'b.id', 'r.branchId').where('r.engineerId', u.id).whereNot('r.status', 'SUPERSEDED')
    .select('r.id', 'r.status', 'r.reportNo', 'r.supervisorRemark', 'r.verifierRemark', 'r.branchId', 'r.updatedAt', 'b.name as branchName', 'b.solId');
  const cnt = (s) => reports.filter((r) => s.includes(r.status)).length;
  const sched = await db('schedules as s').join('branches as b', 'b.id', 's.branchId').where('s.engineerId', u.id).where('s.date', today())
    .select('s.*', 'b.name as branchName', 'b.solId', 'b.id as branchId');
  const att = await db('attendance').where({ userId: u.id, date: today() }).orderBy('id', 'desc').first();
  res.json({
    assigned: Number(sites.n), completed: cnt(['APPROVED', 'VERIFIED_LOCKED', 'BILLED']), drafts: cnt(['DRAFT']), submitted: cnt(['SUBMITTED']),
    returned: reports.filter((r) => r.status === 'RETURNED'), schedule: sched, attendance: att || null,
    // every report of this engineer on the server — the app pulls any it doesn't have (reinstall, cleared data, older app)
    open: reports.map((r) => ({ id: r.id, branchId: r.branchId, status: r.status, updatedAt: r.updatedAt })),
  });
}));

module.exports = router;
