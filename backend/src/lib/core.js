const jwt = require('jsonwebtoken');
const db = require('../db');

const JWT_SECRET = process.env.JWT_SECRET || 'dev-secret-change-me';
const ROLES = ['ADMIN', 'SUPERVISOR', 'CENTRAL', 'FINANCE', 'ENGINEER', 'CLIENT']; // FINANCE = Accounts Team; CLIENT = bank (client, 11 Dec)
const COMPLETED = ['VERIFIED_LOCKED', 'BILLED']; // what Finance may see

// Role permission matrix (design page 22) — enforced on the server.
const PERMS = {
  'report.edit': ['ADMIN', 'ENGINEER'],
  'report.approve': ['ADMIN', 'SUPERVISOR'],
  'report.verify': ['ADMIN', 'CENTRAL'],
  'report.revise': ['ADMIN', 'SUPERVISOR'],
  'billing': ['ADMIN'],
  'billing.view': ['ADMIN', 'FINANCE'], // Accounts Team: billing sheets + PO of final reports // client 6 Dec: billing, inventory, expenses — Admin only
  'money': ['ADMIN'],
  'masters': ['ADMIN'],
  'export': ['ADMIN', 'SUPERVISOR', 'CENTRAL', 'FINANCE'],
  'audit': ['ADMIN'],
  'users': ['ADMIN'],
  'ops': ['ADMIN', 'SUPERVISOR', 'CENTRAL', 'FINANCE'],
};

class HttpError extends Error {
  constructor(status, message, extra) { super(message); this.status = status; this.extra = extra; }
}
const fail = (status, message, extra) => { throw new HttpError(status, message, extra); };

const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

function sign(user, sid, ch) {
  return jwt.sign({ id: user.id, role: user.role, sid, ch }, JWT_SECRET, { expiresIn: '30d' });
}

async function auth(req, res, next) {
  try {
    const h = req.headers.authorization || '';
    const token = h.startsWith('Bearer ') ? h.slice(7) : req.query.token;
    if (!token) return res.status(401).json({ error: 'Login required' });
    const p = jwt.verify(token, JWT_SECRET);
    const user = await db('users').where({ id: p.id, active: true }).first();
    if (!user) return res.status(401).json({ error: 'User disabled or not found' });
    // one device per ID: only the latest login of each channel (app / web) stays valid
    const ch = p.ch === 'web' ? 'web' : 'app';
    if (!p.sid || user[ch + 'SessionId'] !== p.sid) {
      return res.status(401).json({ error: 'This ID was logged in on another device — please login again', code: 'SESSION_REPLACED' });
    }
    delete user.passwordHash;
    req.user = user;
    // client 11 Dec: Accounts Team (FINANCE) and Client see only final reports, each through a short allow-list
    if (user.role === 'FINANCE' || user.role === 'CLIENT') {
      const u = String(req.originalUrl || '').split('?')[0].replace(/^\/api/, '');
      const files = user.role === 'FINANCE' ? /^\/reports\/\d+\/(pdf|billing\.pdf|billing\.xlsx|po-doc)$/ : /^\/reports\/\d+\/(pdf|ppt)$/;
      const lists = user.role === 'FINANCE' ? ['/auth/me', '/states', '/accounts/reports', '/accounts/reports.xlsx'] : ['/auth/me', '/states', '/client/reports'];
      const ok = (req.method === 'GET' && (lists.includes(u) || files.test(u))) || (req.method === 'POST' && u === '/auth/change-password');
      if (!ok) return res.status(403).json({ error: user.role === 'CLIENT' ? 'Client access: final reports only' : 'Accounts access: final reports, billing sheets and PO only' });
    }
    next();
  } catch (e) {
    res.status(401).json({ error: 'Session expired — login again' });
  }
}

const can = (user, perm) => PERMS[perm].includes(user.role);
// PO / commercial fields stay with Admin (and Accounts via their own endpoints) — engineers, supervisors, client never see them
const PO_FIELDS = ['poNo', 'poDate', 'billTo', 'shipTo', 'poFile', 'poMime', 'poName', 'poAt'];
const hidePo = (obj, user) => { if (!obj || can(user, 'billing')) return obj; const o = { ...obj }; PO_FIELDS.forEach((k) => delete o[k]); return o; };
const need = (perm) => (req, res, next) => (can(req.user, perm) ? next() : res.status(403).json({ error: 'Not permitted for your role' }));

/** Apply server-side data scope to a query that has a `branches` alias `b`. */
/** State match that ignores case and spaces ("Tamil Nadu", "TAMILNADU", "tamil nadu " all match). */
const normState = (s) => String(s || '').toLowerCase().replace(/[^a-z]/g, '');
function whereState(q, col, state) {
  return q.whereRaw(`regexp_replace(lower(coalesce(${col.split('.').map((x) => '"' + x + '"').join('.')}, '')), '[^a-z]', '', 'g') = ?`, [normState(state)]);
}

function scopeBranches(q, user, alias = 'b') {
  if (user.role === 'ENGINEER') q.where(alias + '.engineerId', user.id);
  else if (user.role === 'SUPERVISOR' && user.state) whereState(q, alias + '.state', user.state);
  return q;
}

async function canSeeBranch(user, branchId) {
  const q = db('branches as b').where('b.id', branchId);
  scopeBranches(q, user);
  return !!(await q.first('b.id'));
}

async function audit(req, action, entity, recordId, before, after) {
  try {
    await db('audit_log').insert({
      userId: req && req.user ? req.user.id : null,
      userName: req && req.user ? req.user.name : 'system',
      action, entity, recordId: recordId === undefined || recordId === null ? null : String(recordId),
      before: before === undefined ? null : JSON.stringify(before),
      after: after === undefined ? null : JSON.stringify(after),
    });
  } catch (e) { console.error('audit failed', e.message); }
}

/** Return only changed keys between two objects, for compact audit rows. */
function diff(a, b) {
  const before = {}; const after = {};
  for (const k of new Set([...Object.keys(a || {}), ...Object.keys(b || {})])) {
    if (['updatedAt', 'createdAt'].includes(k)) continue;
    if (JSON.stringify(a && a[k]) !== JSON.stringify(b && b[k])) { before[k] = a ? a[k] : undefined; after[k] = b ? b[k] : undefined; }
  }
  return [before, after];
}

const pick = (obj, keys) => { const o = {}; keys.forEach((k) => { if (obj[k] !== undefined) o[k] = obj[k]; }); return o; };
const today = () => new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10); // IST date

function haversine(lat1, lng1, lat2, lng2) {
  if ([lat1, lng1, lat2, lng2].some((v) => v === null || v === undefined)) return null;
  const R = 6371000; const r = (d) => (d * Math.PI) / 180;
  const dLat = r(lat2 - lat1); const dLng = r(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(r(lat1)) * Math.cos(r(lat2)) * Math.sin(dLng / 2) ** 2;
  return Math.round(2 * R * Math.asin(Math.sqrt(a)));
}

module.exports = { PO_FIELDS, hidePo, COMPLETED, normState, whereState, ROLES, PERMS, HttpError, fail, wrap, sign, auth, can, need, scopeBranches, canSeeBranch, audit, diff, pick, today, haversine, JWT_SECRET };
