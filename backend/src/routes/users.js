const router = require('express').Router();
const bcrypt = require('bcryptjs');
const db = require('../db');
const { wrap, sign, auth, need, audit, diff, pick, fail, ROLES, today, whereState } = require('../lib/core');

const PUBLIC = ['id', 'empId', 'name', 'email', 'mobile', 'role', 'state', 'districts', 'active', 'multiLogin', 'lastLoginAt', 'createdAt'];

router.post('/auth/login', wrap(async (req, res) => {
  const { login, password } = req.body || {};
  if (!login || !password) fail(400, 'Employee ID / email and password required');
  const user = await db('users').whereRaw('lower(email) = lower(?)', [login]).orWhereRaw('lower("empId") = lower(?)', [login]).first();
  if (!user || !user.active || !(await bcrypt.compare(password, user.passwordHash))) fail(401, 'Invalid login or password');
  const ch = (req.body || {}).client === 'web' ? 'web' : 'app';
  // one device per ID (older device of this channel is logged out) — unless "multiple devices" is allowed for this ID (Admin by default)
  const sid = (user.multiLogin && user[ch + 'SessionId']) || require('crypto').randomUUID();
  await db('users').where({ id: user.id }).update({ lastLoginAt: new Date(), [ch + 'SessionId']: sid });
  await audit({ user }, 'Login', 'user', user.id, null, { channel: ch, device: (req.body || {}).deviceId || null });
  res.json({ token: sign(user, sid, ch), user: pick(user, PUBLIC) });
}));

router.get('/auth/me', auth, (req, res) => res.json({ user: pick(req.user, PUBLIC) }));

router.post('/auth/change-password', auth, wrap(async (req, res) => {
  const { current, next } = req.body || {};
  if (!next || next.length < 8) fail(400, 'New password must be at least 8 characters');
  const u = await db('users').where({ id: req.user.id }).first();
  if (!(await bcrypt.compare(current || '', u.passwordHash))) fail(400, 'Current password is wrong');
  await db('users').where({ id: u.id }).update({ passwordHash: await bcrypt.hash(next, 10), updatedAt: new Date() });
  await audit(req, 'Password changed', 'user', u.id);
  res.json({ ok: true });
}));

// Engineers list with today's status and site counts (admin app / web)
router.get('/users', auth, need('ops'), wrap(async (req, res) => {
  const q = db('users').select(PUBLIC).orderBy('name');
  if (req.query.role) q.where('role', req.query.role);
  if (req.query.state) whereState(q, 'state', req.query.state);
  if (req.user.role === 'SUPERVISOR' && req.user.state) whereState(q, 'state', req.user.state);
  const users = await q;
  const ids = users.map((u) => u.id);
  const sites = await db('branches').whereIn('engineerId', ids).groupBy('engineerId').select('engineerId').count('* as n');
  const done = await db('reports').whereIn('engineerId', ids).whereIn('status', ['APPROVED', 'VERIFIED_LOCKED', 'BILLED']).groupBy('engineerId').select('engineerId').count('* as n');
  const att = await db('attendance').whereIn('userId', ids).where('date', today()).select('userId', 'checkinAt', 'checkoutAt', 'visitStatus');
  const m = (arr) => Object.fromEntries(arr.map((r) => [r.engineerId, Number(r.n)]));
  const S = m(sites); const D = m(done);
  res.json(users.map((u) => {
    const a = att.find((x) => x.userId === u.id);
    return { ...u, sites: S[u.id] || 0, done: D[u.id] || 0, today: a ? (a.checkoutAt ? 'Visit closed' : a.visitStatus || 'At site') : 'Absent' };
  }));
}));

router.get('/users/:id', auth, need('ops'), wrap(async (req, res) => {
  const u = await db('users').where({ id: req.params.id }).first(PUBLIC);
  if (!u) fail(404, 'User not found');
  const stats = await db('reports').where({ engineerId: u.id }).groupBy('status').select('status').count('* as n');
  const sites = await db('branches').where({ engineerId: u.id }).select('id', 'solId', 'name', 'district', 'state', 'targetDate');
  const checkins = await db('attendance as a').leftJoin('branches as b', 'b.id', 'a.branchId').where('a.userId', u.id)
    .orderBy('a.date', 'desc').limit(14).select('a.*', 'b.name as branchName', 'b.solId');
  res.json({ ...u, stats: Object.fromEntries(stats.map((s) => [s.status, Number(s.n)])), sites, checkins });
}));

router.post('/users', auth, need('users'), wrap(async (req, res) => {
  const b = req.body || {};
  if (!b.name || !b.email || !b.empId) fail(400, 'Name, employee ID and email are required');
  if (b.role && !ROLES.includes(b.role)) fail(400, 'Invalid role');
  const password = b.password || Math.random().toString(36).slice(2, 10) + 'A1';
  const [u] = await db('users').insert({
    ...pick(b, ['empId', 'name', 'email', 'mobile', 'role', 'state']), multiLogin: b.multiLogin !== undefined ? !!b.multiLogin : b.role === 'ADMIN',
    districts: b.districts || [], passwordHash: await bcrypt.hash(password, 10),
  }).returning(PUBLIC);
  await audit(req, 'User created', 'user', u.id, null, u);
  res.json({ user: u, tempPassword: b.password ? undefined : password });
}));

router.put('/users/:id', auth, need('users'), wrap(async (req, res) => {
  const before = await db('users').where({ id: req.params.id }).first(PUBLIC);
  if (!before) fail(404, 'User not found');
  const b = req.body || {};
  const upd = { ...pick(b, ['empId', 'name', 'email', 'mobile', 'role', 'state', 'districts', 'active', 'multiLogin']), updatedAt: new Date() };
  if (b.password) {
    if (String(b.password).length < 6) fail(400, 'Password must be at least 6 characters');
    upd.passwordHash = await bcrypt.hash(b.password, 10);
    if (String(before.id) !== String(req.user.id)) { upd.appSessionId = null; upd.webSessionId = null; } // user logs in again with the new password
  }
  const [after] = await db('users').where({ id: before.id }).update(upd).returning(PUBLIC);
  const [x, y] = diff(before, after);
  await audit(req, before.role !== after.role ? 'Role change' : 'User updated', 'user', after.id, x, y);
  res.json(after);
}));

router.post('/users/:id/reset-password', auth, need('users'), wrap(async (req, res) => {
  const password = Math.random().toString(36).slice(2, 10) + 'A1';
  await db('users').where({ id: req.params.id }).update({ passwordHash: await bcrypt.hash(password, 10), ...(String(req.params.id) !== String(req.user.id) ? { appSessionId: null, webSessionId: null } : {}) });
  await audit(req, 'Password reset', 'user', req.params.id);
  res.json({ tempPassword: password });
}));

module.exports = router;
