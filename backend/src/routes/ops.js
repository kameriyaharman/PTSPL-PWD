const router = require('express').Router();
const db = require('../db');
const { wrap, auth, need, audit, pick, fail, scopeBranches, canSeeBranch, today, haversine } = require('../lib/core');
const M = require('../services/masters');

router.use(auth);

// ---------- Attendance & GPS check-in ----------
router.post('/attendance/checkin', wrap(async (req, res) => {
  const b = req.body || {};
  if (b.clientId) { const dup = await db('attendance').where({ clientId: b.clientId }).first(); if (dup) return res.json(dup); }
  if (!b.branchId) fail(400, 'Select the branch you are checking in at');
  if (!(await canSeeBranch(req.user, b.branchId))) fail(403, 'Branch is not assigned to you');
  const branch = await db('branches').where({ id: b.branchId }).first();
  const limits = await M.getLimits();
  const distanceM = haversine(Number(b.lat), Number(b.lng), branch.lat, branch.lng);
  const at = b.at ? new Date(b.at) : new Date();
  const [row] = await db('attendance').insert({
    clientId: b.clientId || null, userId: req.user.id, branchId: branch.id,
    date: new Date(at.getTime() + 5.5 * 3600e3).toISOString().slice(0, 10), checkinAt: at,
    lat: b.lat, lng: b.lng, accuracy: b.accuracy, distanceM,
    visitStatus: b.visitStatus || 'On site — work in progress', photoId: b.photoId || null,
  }).returning('*');
  // first GPS check-in at a branch without coordinates sets them
  if ((branch.lat === null || branch.lat === undefined) && b.lat) await db('branches').where({ id: branch.id }).update({ lat: b.lat, lng: b.lng });
  await db('schedules').where({ branchId: branch.id, engineerId: req.user.id, date: row.date }).whereIn('status', ['Planned', 'Auto-scheduled']).update({ status: 'Checked-in' });
  await audit(req, 'GPS check-in', 'attendance', row.id, null, { branch: branch.solId, distanceM });
  res.json({ ...row, withinRange: distanceM === null ? null : distanceM <= limits.gps_distance });
}));

router.post('/attendance/:id/checkout', wrap(async (req, res) => {
  const a = await db('attendance').where({ id: req.params.id, userId: req.user.id }).first();
  if (!a) fail(404, 'Check-in not found');
  const b = req.body || {};
  const [row] = await db('attendance').where({ id: a.id }).update({ checkoutAt: b.at ? new Date(b.at) : new Date(), outLat: b.lat, outLng: b.lng, visitStatus: b.visitStatus || 'Visit closed', updatedAt: new Date() }).returning('*');
  await audit(req, 'GPS check-out', 'attendance', a.id);
  res.json(row);
}));

router.get('/attendance', wrap(async (req, res) => {
  const q = db('attendance as a').join('users as u', 'u.id', 'a.userId').leftJoin('branches as b', 'b.id', 'a.branchId')
    .select('a.*', 'u.name as userName', 'u.empId', 'u.state as userState', 'b.solId', 'b.name as branchName').orderBy('a.checkinAt', 'desc');
  if (req.user.role === 'ENGINEER') q.where('a.userId', req.user.id);
  else if (req.user.role === 'SUPERVISOR' && req.user.state) q.where('u.state', req.user.state);
  if (req.query.date) q.where('a.date', req.query.date);
  if (req.query.from) q.where('a.date', '>=', req.query.from);
  if (req.query.to) q.where('a.date', '<=', req.query.to);
  if (req.query.userId) q.where('a.userId', req.query.userId);
  res.json(await q.limit(1000));
}));

// Live engineer map — today's check-ins + engineers without one
router.get('/attendance/live', need('ops'), wrap(async (req, res) => {
  const d = req.query.date || today();
  const eq = db('users').where({ role: 'ENGINEER', active: true }).select('id', 'name', 'empId', 'mobile', 'state');
  if (req.query.state) eq.where('state', req.query.state);
  if (req.user.role === 'SUPERVISOR' && req.user.state) eq.where('state', req.user.state);
  const engineers = await eq;
  const att = await db('attendance as a').leftJoin('branches as b', 'b.id', 'a.branchId').where('a.date', d).whereIn('a.userId', engineers.map((e) => e.id))
    .orderBy('a.checkinAt', 'desc').select('a.*', 'b.solId', 'b.name as branchName');
  res.json(engineers.map((e) => {
    const a = att.find((x) => x.userId === e.id);
    return { ...e, checkin: a || null, status: a ? (a.checkoutAt ? 'Visit closed' : 'At site') : 'No check-in today' };
  }));
}));

// ---------- Complaints & tickets ----------
router.get('/tickets', wrap(async (req, res) => {
  const q = db('tickets as t').join('branches as b', 'b.id', 't.branchId').leftJoin('users as u', 'u.id', 't.assigneeId')
    .select('t.*', 'b.solId', 'b.name as branchName', 'u.name as assigneeName').orderBy('t.id', 'desc');
  scopeBranches(q, req.user);
  if (req.query.status) q.where('t.status', req.query.status);
  res.json(await q);
}));

router.post('/tickets', wrap(async (req, res) => {
  const b = req.body || {};
  if (b.clientId) { const dup = await db('tickets').where({ clientId: b.clientId }).first(); if (dup) return res.json(dup); }
  if (!b.branchId || !b.title || !b.category) fail(400, 'Branch, category and issue are required');
  if (!(await canSeeBranch(req.user, b.branchId))) fail(403, 'Branch not in your scope');
  const n = await db('tickets').count('* as n').first();
  const branch = await db('branches').where({ id: b.branchId }).first();
  const [row] = await db('tickets').insert({
    clientId: b.clientId || null, ticketNo: 'TK-' + String(Number(n.n) + 1).padStart(4, '0'),
    ...pick(b, ['branchId', 'category', 'priority', 'title', 'due']),
    assigneeId: b.assigneeId || branch.engineerId || null, raisedById: req.user.id,
  }).returning('*');
  if (b.photoIds && b.photoIds.length) await db('photos').whereIn('id', b.photoIds).update({ refType: 'ticket', refId: row.id });
  await audit(req, 'Ticket raised', 'ticket', row.ticketNo, null, row);
  res.json(row);
}));

router.put('/tickets/:id', wrap(async (req, res) => {
  const before = await db('tickets').where({ id: req.params.id }).first();
  if (!before || !(await canSeeBranch(req.user, before.branchId))) fail(404, 'Ticket not found');
  const upd = pick(req.body || {}, ['status', 'priority', 'assigneeId', 'due', 'category', 'title']);
  if (upd.status === 'Closed' && before.status !== 'Closed') upd.closedAt = new Date();
  const [row] = await db('tickets').where({ id: before.id }).update({ ...upd, updatedAt: new Date() }).returning('*');
  await audit(req, 'Ticket updated', 'ticket', row.ticketNo, pick(before, Object.keys(upd)), upd);
  res.json(row);
}));

// ---------- Inventory & materials ----------
// client 6 Dec: inventory, expenses & vendors are Admin-only on the web; engineers keep their own van stock / expenses in the app
const adminOrEngineer = (req, res, next) => (['ADMIN', 'ENGINEER'].includes(req.user.role) ? next() : res.status(403).json({ error: 'Admin only' }));
router.get('/materials', wrap(async (req, res) => res.json(await db('materials').orderBy('name'))));
router.post('/materials', need('money'), wrap(async (req, res) => {
  const b = pick(req.body || {}, ['name', 'code', 'uom', 'group']);
  if (!b.name || !b.uom) fail(400, 'Material name and UOM required');
  const [row] = await db('materials').insert(b).returning('*');
  res.json(row);
}));

router.get('/stock', adminOrEngineer, wrap(async (req, res) => {
  const q = db('stock_txns as s').join('materials as m', 'm.id', 's.materialId').leftJoin('branches as b', 'b.id', 's.branchId').leftJoin('users as u', 'u.id', 's.issuedToId')
    .select('s.*', 'm.name as material', 'm.uom', 'b.solId', 'b.name as branchName', 'u.name as issuedTo').orderBy('s.id', 'desc').limit(1000);
  if (req.user.role === 'ENGINEER') q.where('s.issuedToId', req.user.id);
  if (req.query.type) q.where('s.type', req.query.type);
  res.json(await q);
}));

// store balance and engineer "van stock"
router.get('/stock/balance', adminOrEngineer, wrap(async (req, res) => {
  const store = await db('stock_txns as s').join('materials as m', 'm.id', 's.materialId').whereNotNull('s.store')
    .groupBy('s.store', 'm.name', 'm.uom').select('s.store', 'm.name as material', 'm.uom')
    .select(db.raw(`sum(case when s.type in ('INWARD','RETURN') then s.qty when s.type='ISSUE' then -s.qty else 0 end) as balance`));
  const userId = req.user.role === 'ENGINEER' ? req.user.id : req.query.userId;
  let van = [];
  if (userId) {
    van = await db('stock_txns as s').join('materials as m', 'm.id', 's.materialId').where('s.issuedToId', userId)
      .groupBy('m.name', 'm.uom').select('m.name as material', 'm.uom')
      .select(db.raw(`sum(case when s.type='ISSUE' then s.qty when s.type in ('USAGE','RETURN') then -s.qty else 0 end) as balance`));
  }
  res.json({ store: store.map((r) => ({ ...r, balance: Number(r.balance) })), van: van.map((r) => ({ ...r, balance: Number(r.balance) })) });
}));

router.post('/stock', adminOrEngineer, wrap(async (req, res) => {
  const b = req.body || {};
  if (b.clientId) { const dup = await db('stock_txns').where({ clientId: b.clientId }).first(); if (dup) return res.json(dup); }
  if (!b.materialId || !(Number(b.qty) > 0) || !['INWARD', 'ISSUE', 'USAGE', 'RETURN'].includes(b.type)) fail(400, 'Material, type and quantity > 0 required');
  if (b.type === 'ISSUE' && !b.issuedToId) fail(400, 'Issued-to is required for an issue');
  if (req.user.role === 'ENGINEER' && !['USAGE', 'RETURN'].includes(b.type)) fail(403, 'Engineers can record usage and returns only');
  const [row] = await db('stock_txns').insert({
    clientId: b.clientId || null, ...pick(b, ['materialId', 'type', 'store', 'branchId', 'ref', 'remark', 'date']), qty: Number(b.qty),
    issuedToId: req.user.role === 'ENGINEER' ? req.user.id : b.issuedToId || null, createdById: req.user.id,
  }).returning('*');
  await audit(req, 'Stock ' + b.type.toLowerCase(), 'stock', row.id, null, row);
  res.json(row);
}));

// ---------- Expenses & vendors ----------
router.get('/expenses', adminOrEngineer, wrap(async (req, res) => {
  const q = db('expenses as e').leftJoin('branches as b', 'b.id', 'e.branchId').leftJoin('users as u', 'u.id', 'e.userId').leftJoin('vendors as v', 'v.id', 'e.vendorId')
    .select('e.*', 'b.solId', 'b.name as branchName', 'u.name as userName', 'v.name as vendorName').orderBy('e.date', 'desc').limit(1000);
  if (req.user.role === 'ENGINEER') q.where('e.userId', req.user.id);
  res.json(await q);
}));

router.post('/expenses', adminOrEngineer, wrap(async (req, res) => {
  const b = req.body || {};
  if (b.clientId) { const dup = await db('expenses').where({ clientId: b.clientId }).first(); if (dup) return res.json(dup); }
  if (!b.type || !(Number(b.amount) > 0)) fail(400, 'Expense type and amount > 0 required');
  const [row] = await db('expenses').insert({ clientId: b.clientId || null, ...pick(b, ['date', 'branchId', 'place', 'type', 'billNo', 'remark', 'vendorId', 'photoId']), amount: Number(b.amount), userId: req.user.id, paymentStatus: 'Pending' }).returning('*');
  await audit(req, 'Expense recorded', 'expense', row.id, null, row);
  res.json(row);
}));

router.put('/expenses/:id', need('money'), wrap(async (req, res) => {
  const before = await db('expenses').where({ id: req.params.id }).first();
  const upd = pick(req.body || {}, ['paymentStatus', 'remark', 'amount', 'billNo', 'vendorId', 'type']);
  const [row] = await db('expenses').where({ id: req.params.id }).update(upd).returning('*');
  await audit(req, 'Expense updated', 'expense', row.id, pick(before, Object.keys(upd)), upd);
  res.json(row);
}));

router.get('/vendors', need('money'), wrap(async (req, res) => res.json(await db('vendors').orderBy('name'))));
router.post('/vendors', need('money'), wrap(async (req, res) => {
  const b = pick(req.body || {}, ['name', 'service', 'mobile', 'email', 'gstin', 'address', 'status']);
  if (!b.name) fail(400, 'Vendor name required');
  const [row] = await db('vendors').insert(b).returning('*');
  await audit(req, 'Vendor created', 'vendor', row.id, null, row);
  res.json(row);
}));
router.put('/vendors/:id', need('money'), wrap(async (req, res) => {
  const [row] = await db('vendors').where({ id: req.params.id }).update(pick(req.body || {}, ['name', 'service', 'mobile', 'email', 'gstin', 'address', 'status'])).returning('*');
  res.json(row);
}));

// ---------- Daily work progress ----------
router.get('/progress', wrap(async (req, res) => {
  const q = db('daily_progress as d').join('users as u', 'u.id', 'd.userId').leftJoin('branches as b', 'b.id', 'd.branchId')
    .select('d.*', 'u.name as userName', 'b.solId', 'b.name as branchName').orderBy('d.date', 'desc').orderBy('d.id', 'desc').limit(1000);
  if (req.user.role === 'ENGINEER') q.where('d.userId', req.user.id);
  else if (req.user.role === 'SUPERVISOR' && req.user.state) q.where('u.state', req.user.state);
  if (req.query.date) q.where('d.date', req.query.date);
  res.json(await q);
}));

router.post('/progress', wrap(async (req, res) => {
  const b = req.body || {};
  if (b.clientId) { const dup = await db('daily_progress').where({ clientId: b.clientId }).first(); if (dup) return res.json(dup); }
  if (!b.workDone) fail(400, 'Work done today is required');
  const pct = Math.max(0, Math.min(100, Number(b.progressPct) || 0));
  const [row] = await db('daily_progress').insert({ clientId: b.clientId || null, ...pick(b, ['date', 'branchId', 'workDone', 'tomorrow', 'status']), progressPct: pct, userId: req.user.id }).returning('*');
  res.json(row);
}));

module.exports = router;
