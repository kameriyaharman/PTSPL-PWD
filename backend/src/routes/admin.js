const router = require('express').Router();
const multer = require('multer');
const db = require('../db');
const M = require('../services/masters');
const { check } = require('../engine/expr');
const { allFields } = require('../engine/activity');
const { wrap, auth, need, audit, fail, scopeBranches, today } = require('../lib/core');

router.use(auth);
const DONE = ['APPROVED', 'VERIFIED_LOCKED', 'BILLED'];

// ---------- Dashboard & MIS ----------
async function dashboardData(req) {
  const { state, engineerId } = req.query;
  const bq = db('branches as b').select('b.id', 'b.state', 'b.engineerId', 'b.atmCount')
    .select(db.raw(`(select r.status from reports r where r."branchId"=b.id and r.status<>'SUPERSEDED' order by r.revision desc limit 1) as status`));
  scopeBranches(bq, req.user);
  if (state) bq.where('b.state', state);
  if (engineerId) bq.where('b.engineerId', engineerId);
  const branches = await bq;
  const ids = branches.map((b) => b.id);
  const statusMix = {}; branches.forEach((b) => { if (b.status) statusMix[b.status] = (statusMix[b.status] || 0) + 1; });
  const flagged = await db('reports as r').whereIn('r.branchId', ids).where('r.status', 'SUBMITTED')
    .whereExists(db('report_activities as a').whereRaw('a."reportId"=r.id').whereRaw(`jsonb_array_length(coalesce(a.flags,'[]'::jsonb))>0`)).count('* as n').first();
  const tickets = await db('tickets').whereIn('branchId', ids).whereNot('status', 'Closed').select(db.raw('count(*)::int as open'), db.raw(`sum(case when due < current_date then 1 else 0 end)::int as overdue`)).first();
  const engQ = db('users').where({ role: 'ENGINEER', active: true }); if (state) engQ.where('state', state);
  if (req.user.role === 'SUPERVISOR' && req.user.state) engQ.where('state', req.user.state);
  const engs = await engQ.select('id');
  const onSite = await db('attendance').where('date', today()).whereIn('userId', engs.map((e) => e.id)).countDistinct('userId as n').first();

  const states = {};
  branches.forEach((b) => { const s = states[b.state || '—'] || (states[b.state || '—'] = { state: b.state || '—', branches: 0, done: 0, engineers: new Set() }); s.branches++; if (DONE.includes(b.status)) s.done++; if (b.engineerId) s.engineers.add(b.engineerId); });

  // material executed vs BOQ (all branches in scope, current revisions only)
  const acts = await M.latestActivities();
  const groupOf = Object.fromEntries(acts.map((a) => [a.code, { group: a.group, uom: a.uom }]));
  const planned = await db('boq_plans').whereIn('branchId', ids).groupBy('activityCode').select('activityCode').sum('plannedQty as q');
  const executed = await db('report_activities as a').join('reports as r', 'r.id', 'a.reportId').whereIn('r.branchId', ids).whereNot('r.status', 'SUPERSEDED')
    .groupBy('a.activityCode').select('a.activityCode').sum('a.actualQty as q');
  const mat = {};
  const add = (rows, k) => rows.forEach((r) => { const g = groupOf[r.activityCode]; if (!g || !g.group) return; const m = mat[g.group] || (mat[g.group] = { material: g.group, uom: g.uom, planned: 0, executed: 0 }); m[k] += Number(r.q) || 0; });
  add(planned, 'planned'); add(executed, 'executed');

  // Ramps / handrails / granite / wheelchairs built — PAN India (client asks for these counts; 31 Dec)
  const WORKS = [['01', 'Ramps', 'Sq Ft'], ['02', 'SS 304 Handrails', 'Rft'], ['22', 'Granite on ramps', 'Rsft'], ['23', 'Wheelchairs', 'Nos']];
  const wq = await db('report_activities as a').join('reports as r', 'r.id', 'a.reportId').join('branches as b', 'b.id', 'r.branchId')
    .whereIn('r.branchId', ids).whereNot('r.status', 'SUPERSEDED').whereIn('a.activityCode', WORKS.map((w) => w[0])).where('a.actualQty', '>', 0)
    .select('a.activityCode', 'a.workArea', 'b.state', db.raw(`case when r.status in ('APPROVED','VERIFIED_LOCKED','BILLED') then 'done' else 'wip' end as st`))
    .count('* as n').sum('a.actualQty as q').groupBy('a.activityCode', 'a.workArea', 'b.state', 'st');
  const works = WORKS.map(([code, label, uom]) => {
    const rows = wq.filter((r) => r.activityCode === code);
    const t = (f) => rows.filter(f).reduce((x, r) => ({ n: x.n + Number(r.n), q: x.q + Number(r.q) }), { n: 0, q: 0 });
    const r2 = (o) => ({ n: o.n, q: Math.round(o.q * 100) / 100 });
    const byState = [...new Set(rows.map((r) => r.state || '—'))].sort().map((st) => ({ state: st, done: r2(t((r) => (r.state || '—') === st && r.st === 'done')), wip: r2(t((r) => (r.state || '—') === st && r.st === 'wip')) }));
    return { code, label, uom, done: r2(t((r) => r.st === 'done')), wip: r2(t((r) => r.st === 'wip')), branch: r2(t((r) => r.st === 'done' && r.workArea !== 'ATM')), atm: r2(t((r) => r.st === 'done' && r.workArea === 'ATM')), byState };
  });

  const monthStart = today().slice(0, 8) + '01';
  const top = await db('users as u').where('u.role', 'ENGINEER').whereIn('u.id', engs.map((e) => e.id))
    .select('u.id', 'u.name')
    .select(db.raw('(select count(*) from branches b where b."engineerId"=u.id)::int as sites'))
    .select(db.raw(`(select count(*) from reports r where r."engineerId"=u.id and r.status in ('APPROVED','VERIFIED_LOCKED','BILLED'))::int as done`))
    .select(db.raw(`(select round(avg(extract(epoch from (r."submittedAt" - r."createdAt"))/86400)::numeric,1) from reports r where r."engineerId"=u.id and r."submittedAt" >= ?) as "avgDays"`, [monthStart]))
    .orderBy('done', 'desc').limit(10);

  return ({
    branches: branches.length, atms: branches.reduce((s, b) => s + (b.atmCount || 0), 0),
    completed: branches.filter((b) => DONE.includes(b.status)).length,
    inProgress: branches.filter((b) => ['DRAFT', 'SUBMITTED', 'RETURNED'].includes(b.status)).length,
    notStarted: branches.filter((b) => !b.status).length,
    awaitingApproval: statusMix.SUBMITTED || 0, flagged: Number(flagged.n),
    verifiedLocked: (statusMix.VERIFIED_LOCKED || 0) + (statusMix.BILLED || 0),
    openTickets: tickets.open || 0, overdueTickets: tickets.overdue || 0,
    engineersOnSite: Number(onSite.n), engineersTotal: engs.length,
    works, statusMix, states: Object.values(states).map((s) => ({ ...s, engineers: s.engineers.size })).sort((a, b) => b.branches - a.branches),
    materials: Object.values(mat).map((m) => ({ ...m, planned: Math.round(m.planned * 100) / 100, executed: Math.round(m.executed * 100) / 100, pct: m.planned ? Math.round((m.executed / m.planned) * 100) : null })),
    topEngineers: top.map((t) => ({ ...t, avgDays: t.avgDays === null ? null : Number(t.avgDays) })),
  });
}
router.get('/dashboard', wrap(async (req, res) => res.json(await dashboardData(req))));
router.get('/dashboard/excel', need('export'), wrap(async (req, res) => {
  const buf = await require('../services/exports').misExcel(await dashboardData(req));
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="PTSPL_MIS_${today()}.xlsx"`);
  res.send(Buffer.from(buf));
}));

// ---------- Activity & Formula Master (versioned) ----------
router.get('/activities', wrap(async (req, res) => {
  res.json({ activities: await M.latestActivities(), limits: await M.getLimits() });
}));

router.get('/activities/:code/versions', need('masters'), wrap(async (req, res) => {
  res.json(await db('activity_master').where({ code: req.params.code }).orderBy('version', 'desc').select('id', 'version', 'name', 'createdAt', 'createdBy'));
}));

function validateConfig(cfg) {
  const errs = [];
  if (!cfg.name) errs.push('Activity name required');
  if (!cfg.uom) errs.push('UOM required');
  const exprs = [];
  allFields(cfg).forEach((f) => { if (!f.key) errs.push('Every field needs a key'); if (f.type === 'formula') exprs.push([f.label, f.expr]); if (f.rowExpr) exprs.push([f.label, f.rowExpr]); if (f.showIf) exprs.push([f.label, f.showIf]); });
  if (cfg.qtyExpr) exprs.push(['Quantity', cfg.qtyExpr]);
  (cfg.checks || []).forEach((c) => { exprs.push([c.label, c.expr]); if (c.when) exprs.push([c.label, c.when]); });
  exprs.forEach(([l, e]) => { const m = check(e); if (m) errs.push(`${l}: ${m}`); });
  const keys = allFields(cfg).map((f) => f.key); const dup = keys.filter((k, i) => keys.indexOf(k) !== i);
  if (dup.length) errs.push('Duplicate field keys: ' + [...new Set(dup)].join(', '));
  return errs;
}

router.put('/activities/:code', need('masters'), wrap(async (req, res) => {
  const cfg = req.body || {};
  const errs = validateConfig(cfg);
  if (errs.length) fail(400, errs.join('; '));
  const cur = await db('activity_master').where({ code: req.params.code }).max('version as v').first();
  const version = (cur.v || 0) + 1;
  const { code, version: _v, ...rest } = cfg;
  const [row] = await db('activity_master').insert({ code: req.params.code, version, name: cfg.name, config: JSON.stringify(rest), active: cfg.active !== false, createdBy: req.user.id }).returning('*');
  M.invalidate();
  await audit(req, 'Activity master v' + version, 'activity', req.params.code, { version: cur.v }, { version });
  res.json(row);
}));

router.put('/settings/limits', need('masters'), wrap(async (req, res) => {
  const before = await M.getLimits();
  const next = {}; Object.entries(req.body || {}).forEach(([k, v]) => { if (k in before) next[k] = Number(v); });
  const merged = { ...before, ...next };
  await db('settings').insert({ key: 'limits', value: JSON.stringify(merged) }).onConflict('key').merge();
  await audit(req, 'Compliance limits', 'settings', 'limits', before, merged);
  res.json(merged);
}));

// ---------- Audit log ----------
router.get('/audit', need('audit'), wrap(async (req, res) => {
  const q = db('audit_log').orderBy('id', 'desc').limit(Math.min(Number(req.query.limit) || 300, 5000));
  if (req.query.entity) q.where('entity', req.query.entity);
  if (req.query.recordId) q.where('recordId', req.query.recordId);
  if (req.query.user) q.whereILike('userName', `%${req.query.user}%`);
  if (req.query.search) q.where((w) => w.whereILike('action', `%${req.query.search}%`).orWhereILike('recordId', `%${req.query.search}%`));
  res.json(await q);
}));

// ---------- Backup & restore (JSON, all modules incl. users + audit; photos referenced by path) ----------
const TABLES = ['users', 'branches', 'boq_plans', 'activity_master', 'settings', 'schedules', 'attendance', 'reports', 'report_activities', 'photos', 'exception_requests', 'tickets', 'materials', 'stock_txns', 'expenses', 'vendors', 'daily_progress', 'rate_master', 'billing_runs', 'billing_lines', 'audit_log'];

async function snapshot() {
  const data = {};
  for (const t of TABLES) data[t] = await db(t).select('*');
  return { app: 'PTSPL-PWD', version: 1, createdAt: new Date().toISOString(), counts: Object.fromEntries(TABLES.map((t) => [t, data[t].length])), data };
}

router.get('/backup', need('masters'), wrap(async (req, res) => {
  const snap = await snapshot();
  await audit(req, 'Backup downloaded', 'system', 'backup', null, snap.counts);
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Content-Disposition', `attachment; filename="ptspl_backup_${today()}.json"`);
  res.send(JSON.stringify(snap));
}));

const up = multer({ storage: multer.memoryStorage(), limits: { fileSize: 500 * 1024 * 1024 } });
router.post('/restore/preview', need('masters'), up.single('file'), wrap(async (req, res) => {
  const snap = JSON.parse(req.file.buffer.toString('utf8'));
  if (snap.app !== 'PTSPL-PWD') fail(400, 'Not a PTSPL backup file');
  const current = {}; for (const t of TABLES) current[t] = Number((await db(t).count('* as n').first()).n);
  res.json({ createdAt: snap.createdAt, backup: snap.counts, current });
}));

router.post('/restore/commit', need('masters'), up.single('file'), wrap(async (req, res) => {
  if ((req.body || {}).confirm !== 'RESTORE') fail(400, 'Type RESTORE to confirm');
  const snap = JSON.parse(req.file.buffer.toString('utf8'));
  if (snap.app !== 'PTSPL-PWD') fail(400, 'Not a PTSPL backup file');
  const safety = await snapshot(); // keep current state in settings before overwrite
  await db.transaction(async (trx) => {
    await trx.raw(`TRUNCATE ${TABLES.map((t) => `"${t}"`).join(',')} RESTART IDENTITY CASCADE`);
    for (const t of TABLES) {
      const rows = (snap.data[t] || []).map((r) => { const o = { ...r }; Object.keys(o).forEach((k) => { if (o[k] && typeof o[k] === 'object' && !Array.isArray(o[k]) && !(o[k] instanceof Date)) o[k] = JSON.stringify(o[k]); }); return o; });
      for (let i = 0; i < rows.length; i += 500) await trx(t).insert(rows.slice(i, i + 500));
      await trx.raw(`SELECT setval(pg_get_serial_sequence('"${t}"','id'), COALESCE((SELECT MAX(id) FROM "${t}"),0)+1, false) WHERE pg_get_serial_sequence('"${t}"','id') IS NOT NULL`);
    }
    await trx('settings').insert({ key: 'pre_restore_counts', value: JSON.stringify(safety.counts) }).onConflict('key').merge();
  });
  M.invalidate();
  await audit(req, 'Restore', 'system', 'restore', safety.counts, snap.counts);
  res.json({ ok: true, restored: snap.counts });
}));

// ---------- Storage & sync status ----------
router.get('/sync/ping', (req, res) => res.json({ ok: true, at: new Date().toISOString() }));

router.post('/sync/heartbeat', wrap(async (req, res) => {
  const b = req.body || {};
  const key = 'device:' + req.user.id + ':' + (b.deviceId || 'app');
  await db('settings').insert({ key, value: JSON.stringify({ userId: req.user.id, name: req.user.name, deviceId: b.deviceId, pending: Number(b.pending) || 0, pendingPhotos: Number(b.pendingPhotos) || 0, failed: b.failed || [], appVersion: b.appVersion, at: new Date().toISOString() }) })
    .onConflict('key').merge();
  res.json({ ok: true, serverTime: new Date().toISOString() });
}));

router.get('/sync/status', need('ops'), wrap(async (req, res) => {
  const devices = (await db('settings').whereLike('key', 'device:%')).map((d) => d.value);
  const t = today();
  const storage = await db('photos').sum('size as s').count('* as n').first();
  const dbSize = await db.raw('select pg_database_size(current_database()) as s');
  res.json({
    devices, syncedToday: devices.filter((d) => d.at && d.at.slice(0, 10) >= t && !d.pending).length,
    pendingDevices: devices.filter((d) => d.pending > 0).length, pendingPhotos: devices.reduce((s, d) => s + (d.pendingPhotos || 0), 0),
    failed: devices.flatMap((d) => (d.failed || []).map((f) => ({ ...f, user: d.name }))),
    photoBytes: Number(storage.s) || 0, photoCount: Number(storage.n), dbBytes: Number(dbSize.rows[0].s),
    lastBackup: (await db('audit_log').where({ action: 'Backup downloaded' }).orderBy('id', 'desc').first()) || null,
  });
}));

module.exports = router;
