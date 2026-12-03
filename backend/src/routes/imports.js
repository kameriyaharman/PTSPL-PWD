/*
 * Bulk CSV / Excel import for admin masters, with preview → commit and a sample CSV for each.
 *   GET  /api/import/:kind/sample     sample CSV with the exact headers
 *   POST /api/import/:kind/preview    { total, validCount, rejected[], sample[] }
 *   POST /api/import/:kind/commit     imports valid rows only
 * Kinds: users, rates, materials, stock, vendors, schedules (branches has its own endpoints; its sample CSV is here too).
 */
const router = require('express').Router();
const multer = require('multer');
const bcrypt = require('bcryptjs');
const db = require('../db');
const M = require('../services/masters');
const { parseFile, mapRow, toCsv, isDate } = require('../lib/importer');
const { wrap, auth, need, fail, audit, ROLES } = require('../lib/core');

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 20 * 1024 * 1024 } });
const lc = (s) => String(s || '').trim().toLowerCase();
const num = (s) => (s === '' || s === undefined || s === null || isNaN(Number(s)) ? null : Number(s));

const KINDS = {
  users: {
    perm: 'users', label: 'Users',
    headers: ['Employee ID', 'Name', 'Email', 'Mobile', 'Role', 'State', 'Districts', 'Password'],
    sample: [
      ['ENG001', 'Harman Kameriya', 'harman@ptspl.in', '9800000001', 'ENGINEER', 'Rajasthan', 'Bundi;Kota', 'Test@1234'],
      ['ENG002', 'Ravi Meena', 'ravi@ptspl.in', '9800000002', 'ENGINEER', 'Rajasthan', 'Jaipur', 'Test@1234'],
      ['ENG003', 'Suresh Kumar', 'suresh@ptspl.in', '9800000003', 'ENGINEER', 'Tamil Nadu', 'Chennai', 'Test@1234'],
      ['SUP001', 'Rajasthan Supervisor', 'supervisor@ptspl.in', '9800000004', 'SUPERVISOR', 'Rajasthan', '', 'Test@1234'],
      ['CEN001', 'Central Team', 'central@ptspl.in', '9800000005', 'CENTRAL', '', '', 'Test@1234'],
      ['FIN001', 'Finance', 'finance@ptspl.in', '9800000006', 'FINANCE', '', '', 'Test@1234'],
    ],
    map: { 'employee id': 'empId', 'emp id': 'empId', name: 'name', 'full name': 'name', email: 'email', mobile: 'mobile', role: 'role', state: 'state', districts: 'districts', password: 'password' },
    async ctx() { const u = await db('users').select('empId', 'email'); return { emp: new Set(u.map((x) => lc(x.empId))), mail: new Set(u.map((x) => lc(x.email))) }; },
    check(o, c, seen) {
      const e = [];
      if (!o.empId) e.push('Missing Employee ID'); if (!o.name) e.push('Missing name');
      if (!o.email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(o.email)) e.push('Missing / invalid email');
      const role = (o.role || 'ENGINEER').toUpperCase();
      if (!ROLES.includes(role)) e.push('Role must be one of ' + ROLES.join(', '));
      if (o.empId && (c.emp.has(lc(o.empId)) || seen.has('e' + lc(o.empId)))) e.push('Duplicate Employee ID');
      if (o.email && (c.mail.has(lc(o.email)) || seen.has('m' + lc(o.email)))) e.push('Duplicate email');
      if (o.password && o.password.length < 8) e.push('Password must be at least 8 characters');
      if (role === 'SUPERVISOR' && !o.state) e.push('Supervisor needs a state');
      seen.add('e' + lc(o.empId)); seen.add('m' + lc(o.email));
      return e;
    },
    async commit(trx, rows) {
      const creds = [];
      for (const o of rows) {
        const pw = o.password || Math.random().toString(36).slice(2, 10) + 'A1';
        await trx('users').insert({ empId: o.empId, name: o.name, email: o.email, mobile: o.mobile || null, role: (o.role || 'ENGINEER').toUpperCase(), state: o.state ? o.state.trim().replace(/\s+/g, ' ') : null, districts: (o.districts || '').split(/[;|]/).map((s) => s.trim()).filter(Boolean), passwordHash: await bcrypt.hash(pw, 10) });
        creds.push({ empId: o.empId, email: o.email, password: o.password ? '(as in file)' : pw });
      }
      return { credentials: creds };
    },
  },

  rates: {
    perm: 'billing', label: 'PO / BOQ rates',
    headers: ['BOQ Code', 'Item', 'Activity Code', 'UOM', 'PO No', 'Rate', 'Effective From'],
    sample: [
      ['B-01', 'RCC Ramp', '01', 'Sq Ft', 'PO-EQ-2026-114', '1450', '2026-10-01'], ['B-02', 'SS 304 Handrail Ø50', '02', 'Rft', 'PO-EQ-2026-114', '2100', '2026-10-01'],
      ['B-03', 'PU Tactile Strip', '03', 'Sq Ft', 'PO-EQ-2026-114', '390', '2026-10-01'], ['B-04', 'PU Tactile Warning Studs', '04', 'Sq Ft', 'PO-EQ-2026-114', '420', '2026-10-01'],
      ['B-05', 'Accessibility Signage', '05', 'Nos', 'PO-EQ-2026-114', '650', '2026-10-01'], ['B-06', 'Floor Directional Sticker', '06', 'Nos', 'PO-EQ-2026-114', '180', '2026-10-01'],
      ['B-07', 'Priority Counter Sticker', '07', 'Nos', 'PO-EQ-2026-114', '180', '2026-10-01'], ['B-08', 'Teller Counter Sticker', '08', 'Nos', 'PO-EQ-2026-114', '180', '2026-10-01'],
      ['B-09', 'May I Help You Board', '09', 'Nos', 'PO-EQ-2026-114', '1200', '2026-10-01'], ['B-10', 'Priority Counter Board', '10', 'Nos', 'PO-EQ-2026-114', '1200', '2026-10-01'],
      ['B-11', 'Braille Set of 7', '11', 'Set', 'PO-EQ-2026-114', '6800', '2026-10-01'], ['B-12', 'SS Braille Handrail Sign', '12', 'Nos', 'PO-EQ-2026-114', '950', '2026-10-01'],
      ['B-13', 'Stair Start Braille', '13', 'Nos', 'PO-EQ-2026-114', '900', '2026-10-01'], ['B-14', 'Stair End Braille', '14', 'Nos', 'PO-EQ-2026-114', '900', '2026-10-01'],
      ['B-15', 'Induction Hearing Loop', '15', 'Nos', 'PO-EQ-2026-114', '18500', '2026-10-01'],
    ],
    map: { 'boq code': 'boqCode', item: 'item', 'activity code': 'activityCode', activity: 'activityCode', uom: 'uom', 'po no': 'poNo', 'po no.': 'poNo', po: 'poNo', rate: 'rate', 'effective from': 'effectiveFrom' },
    async ctx() { const acts = await M.latestActivities(); const r = await db('rate_master').select('boqCode', 'poNo', 'effectiveFrom'); return { acts: new Set(acts.filter((a) => a.billable !== false).map((a) => a.code)), keys: new Set(r.map((x) => `${x.boqCode}|${x.poNo}|${x.effectiveFrom}`)) }; },
    check(o, c, seen) {
      const e = [];
      if (o.activityCode && /^\d$/.test(o.activityCode)) o.activityCode = '0' + o.activityCode;
      if (!o.boqCode) e.push('Missing BOQ code'); if (!o.poNo) e.push('Missing PO no');
      if (!c.acts.has(o.activityCode)) e.push('Activity code must be a billable activity 01–15');
      if (!(num(o.rate) > 0)) e.push('Rate must be > 0');
      if (!isDate(o.effectiveFrom)) e.push('Effective From must be YYYY-MM-DD');
      const k = `${o.boqCode}|${o.poNo}|${o.effectiveFrom}`;
      if (c.keys.has(k) || seen.has(k)) e.push('Same BOQ code + PO + date already exists');
      seen.add(k);
      return e;
    },
    async commit(trx, rows) { for (const o of rows) await trx('rate_master').insert({ boqCode: o.boqCode, item: o.item || o.boqCode, activityCode: o.activityCode, uom: o.uom || '', poNo: o.poNo, rate: num(o.rate), effectiveFrom: o.effectiveFrom }); },
  },

  materials: {
    perm: 'ops', label: 'Materials',
    headers: ['Name', 'Code', 'UOM', 'Group'],
    sample: [['SS 304 pipe Ø50', 'MAT-001', 'm', ''], ['PU tactile strip 300x35', 'MAT-002', 'Nos', ''], ['PU tactile stud tile 300x300', 'MAT-003', 'Nos', ''], ['Braille set of 7', 'MAT-004', 'Sets', ''], ['Hearing loop IL-PL20', 'MAT-005', 'Nos', ''], ['Acrylic board', 'MAT-006', 'Nos', ''], ['Anti-skid tile', 'MAT-007', 'Sq Ft', '']],
    map: { name: 'name', material: 'name', code: 'code', uom: 'uom', group: 'group' },
    async ctx() { return { names: new Set((await db('materials').select('name')).map((m) => lc(m.name))) }; },
    check(o, c, seen) {
      const e = [];
      if (!o.name) e.push('Missing name'); if (!o.uom) e.push('Missing UOM');
      if (o.name && (c.names.has(lc(o.name)) || seen.has(lc(o.name)))) e.push('Material already exists');
      seen.add(lc(o.name));
      return e;
    },
    async commit(trx, rows) { for (const o of rows) await trx('materials').insert({ name: o.name, code: o.code || null, uom: o.uom, group: o.group || null }); },
  },

  stock: {
    perm: 'ops', label: 'Opening stock / inward',
    headers: ['Date', 'Material', 'Type', 'Qty', 'Store', 'Issued To Emp ID', 'Ref'],
    sample: [
      ['2026-11-26', 'SS 304 pipe Ø50', 'INWARD', '350', 'Jaipur store', '', 'PO-8841'], ['2026-11-26', 'PU tactile strip 300x35', 'INWARD', '1300', 'Jaipur store', '', 'PO-8841'],
      ['2026-11-26', 'Braille set of 7', 'INWARD', '60', 'Jaipur store', '', 'PO-8841'], ['2026-11-26', 'Hearing loop IL-PL20', 'INWARD', '10', 'Jaipur store', '', 'PO-8842'],
      ['2026-11-27', 'SS 304 pipe Ø50', 'ISSUE', '40', 'Jaipur store', 'ENG001', 'IS-221'], ['2026-11-27', 'PU tactile strip 300x35', 'ISSUE', '60', 'Jaipur store', 'ENG001', 'IS-221'],
    ],
    map: { date: 'date', material: 'material', type: 'type', qty: 'qty', quantity: 'qty', store: 'store', 'issued to emp id': 'issuedTo', 'issued to': 'issuedTo', ref: 'ref', reference: 'ref' },
    async ctx() { return { mats: Object.fromEntries((await db('materials').select('id', 'name')).map((m) => [lc(m.name), m.id])), users: Object.fromEntries((await db('users').select('id', 'empId')).map((u) => [lc(u.empId), u.id])) }; },
    check(o, c) {
      const e = [];
      o.type = (o.type || 'INWARD').toUpperCase();
      if (!['INWARD', 'ISSUE', 'RETURN'].includes(o.type)) e.push('Type must be INWARD, ISSUE or RETURN');
      if (!c.mats[lc(o.material)]) e.push('Unknown material — import Materials first');
      if (!(num(o.qty) > 0)) e.push('Qty must be > 0');
      if (o.date && !isDate(o.date)) e.push('Date must be YYYY-MM-DD');
      if (!o.store) e.push('Missing store');
      if (o.type !== 'INWARD' && !c.users[lc(o.issuedTo)]) e.push('Issue / return needs a valid Issued To Emp ID');
      return e;
    },
    async commit(trx, rows, req, c) {
      for (const o of rows) await trx('stock_txns').insert({ date: o.date || new Date().toISOString().slice(0, 10), materialId: c.mats[lc(o.material)], type: o.type, qty: num(o.qty), store: o.store, issuedToId: o.issuedTo ? c.users[lc(o.issuedTo)] : null, ref: o.ref || null, createdById: req.user.id });
    },
  },

  vendors: {
    perm: 'ops', label: 'Vendors',
    headers: ['Name', 'Service', 'Mobile', 'Email', 'GSTIN', 'Address', 'Status'],
    sample: [['Shree Civil Works', 'Ramp civil · Rajasthan', '9800000101', 'shree@example.com', '08AAAAA0000A1Z5', 'Jaipur', 'Active'], ['Accessa Signs', 'Braille & acrylic', '9800000102', 'accessa@example.com', '27AAAAA0000A1Z2', 'Mumbai', 'Active'], ['SteelLine Fabricators', 'SS 304 handrail', '9800000103', '', '24AAAAA0000A1Z9', 'Ahmedabad', 'Active']],
    map: { name: 'name', vendor: 'name', service: 'service', mobile: 'mobile', email: 'email', gstin: 'gstin', address: 'address', status: 'status' },
    async ctx() { return { names: new Set((await db('vendors').select('name')).map((v) => lc(v.name))) }; },
    check(o, c, seen) {
      const e = [];
      if (!o.name) e.push('Missing vendor name');
      if (o.name && (c.names.has(lc(o.name)) || seen.has(lc(o.name)))) e.push('Vendor already exists');
      if (o.gstin && !/^[0-9A-Z]{15}$/i.test(o.gstin)) e.push('GSTIN must be 15 characters');
      seen.add(lc(o.name));
      return e;
    },
    async commit(trx, rows) { for (const o of rows) await trx('vendors').insert({ name: o.name, service: o.service || null, mobile: o.mobile || null, email: o.email || null, gstin: o.gstin ? o.gstin.toUpperCase() : null, address: o.address || null, status: o.status || 'Active' }); },
  },

  schedules: {
    perm: 'ops', label: 'Inspection schedule',
    headers: ['Date', 'SOL ID', 'Engineer Emp ID', 'Priority', 'Objective'],
    sample: [['2026-12-01', '16025', 'ENG001', 'High', 'Ramp + tactile completion'], ['2026-12-02', '16008', 'ENG001', 'Medium', 'Full installation'], ['2026-12-02', '7006', 'ENG002', 'Medium', 'Handrail install'], ['2026-12-03', '1004', 'ENG003', 'Low', 'Survey + measurement']],
    map: { date: 'date', 'visit date': 'date', 'sol id': 'solId', sol: 'solId', 'engineer emp id': 'engineer', engineer: 'engineer', priority: 'priority', objective: 'objective' },
    async ctx() { return { br: Object.fromEntries((await db('branches').select('id', 'solId', 'engineerId')).map((b) => [lc(b.solId), b])), users: Object.fromEntries((await db('users').where({ role: 'ENGINEER' }).select('id', 'empId')).map((u) => [lc(u.empId), u.id])) }; },
    check(o, c) {
      const e = [];
      if (!isDate(o.date)) e.push('Date must be YYYY-MM-DD');
      if (!c.br[lc(o.solId)]) e.push('Unknown SOL ID — import branches first');
      if (o.engineer && !c.users[lc(o.engineer)]) e.push('Unknown engineer Emp ID');
      if (o.priority && !['High', 'Medium', 'Low'].includes(o.priority)) e.push('Priority must be High, Medium or Low');
      return e;
    },
    async commit(trx, rows, req, c) {
      for (const o of rows) { const b = c.br[lc(o.solId)]; await trx('schedules').insert({ branchId: b.id, date: o.date, engineerId: o.engineer ? c.users[lc(o.engineer)] : b.engineerId, priority: o.priority || 'Medium', objective: o.objective || null }); }
    },
  },
};

const solMap = async () => Object.fromEntries((await db('branches').select('id', 'solId', 'engineerId')).map((b) => [lc(b.solId), b]));

KINDS.boq = {
  perm: 'masters', label: 'BOQ planned quantity',
  // headers like "01 Ramp (Branch)" / "01 Ramp (ATM)" — same as the branch import
  mapRowFn(row) {
    const o = { lines: [] };
    Object.entries(row).forEach(([h, v]) => {
      const s = lc(h);
      if (s === 'sol id' || s === 'sol') { o.solId = String(v ?? '').trim(); return; }
      const m = s.match(/^(\d{2})\b.*\((branch|atm)\)$/) || s.match(/^(b|a)(\d{2})$/);
      if (!m || v === '' || v === null || v === undefined) return;
      const code = /^(b|a)\d{2}$/.test(s) ? s.slice(1) : m[1];
      const area = /^(b|a)\d{2}$/.test(s) ? (s[0] === 'a' ? 'ATM' : 'BRANCH') : (m[2] === 'atm' ? 'ATM' : 'BRANCH');
      o.lines.push({ activityCode: code, workArea: area, raw: String(v).trim() });
    });
    return o;
  },
  async ctx() { const acts = await M.latestActivities(); return { br: await solMap(), acts: Object.fromEntries(acts.map((a) => [a.code, a])) }; },
  check(o, c) {
    const e = [];
    if (!c.br[lc(o.solId)]) e.push('Unknown SOL ID');
    if (!o.lines.length) e.push('No quantities in this row');
    o.lines.forEach((l) => {
      const a = c.acts[l.activityCode];
      if (!a) e.push(`Unknown activity ${l.activityCode}`);
      else if (!(a.appliesTo || ['BRANCH']).includes(l.workArea)) e.push(`${a.short || a.name} does not apply to ${l.workArea}`);
      if (num(l.raw) === null || num(l.raw) < 0) e.push(`${l.activityCode} ${l.workArea}: quantity must be a number ≥ 0`);
    });
    return e;
  },
  async commit(trx, rows, req, c) {
    for (const o of rows) {
      const b = c.br[lc(o.solId)];
      for (const l of o.lines) {
        await trx('boq_plans').insert({ branchId: b.id, activityCode: l.activityCode, workArea: l.workArea, plannedQty: l.activityCode === '15' ? Math.min(num(l.raw), 1) : num(l.raw), source: 'ADMIN' }).onConflict(['branchId', 'activityCode', 'workArea']).merge();
      }
    }
  },
};

KINDS.branchupdate = {
  perm: 'masters', label: 'Branch update (ATM / location / engineer)',
  headers: ['SOL ID', 'ATM IDs', 'Lat', 'Lng', 'Engineer Emp ID', 'Target Date'],
  sample: [['16025', 'ATM16025A', '25.4382', '75.6493', 'ENG001', '2026-12-10'], ['1004', 'ATM1004A;ATM1004B', '12.9790', '80.2180', 'ENG003', '2026-12-15'], ['7006', '', '', '', 'ENG002', ''], ['7006-A', '', '22.2400', '73.0050', '', '']],
  map: { 'sol id': 'solId', sol: 'solId', 'atm ids': 'atmIds', 'atm id': 'atmIds', lat: 'lat', latitude: 'lat', lng: 'lng', long: 'lng', longitude: 'lng', 'engineer emp id': 'engineer', engineer: 'engineer', 'target date': 'targetDate' },
  async ctx() { return { br: await solMap(), users: Object.fromEntries((await db('users').where({ role: 'ENGINEER' }).select('id', 'empId')).map((u) => [lc(u.empId), u.id])) }; },
  check(o, c) {
    const e = [];
    if (!c.br[lc(o.solId)]) e.push('Unknown SOL ID');
    if (o.engineer && !c.users[lc(o.engineer)]) e.push('Unknown engineer Emp ID');
    if (o.lat && (num(o.lat) === null || Math.abs(num(o.lat)) > 90)) e.push('Lat must be a number between -90 and 90');
    if (o.lng && (num(o.lng) === null || Math.abs(num(o.lng)) > 180)) e.push('Lng must be a number between -180 and 180');
    if (!!o.lat !== !!o.lng) e.push('Give both Lat and Lng');
    if (o.targetDate && !isDate(o.targetDate)) e.push('Target Date must be YYYY-MM-DD');
    if (!o.atmIds && !o.lat && !o.engineer && !o.targetDate) e.push('Nothing to update in this row');
    return e;
  },
  async commit(trx, rows, req, c) {
    for (const o of rows) {
      const b = c.br[lc(o.solId)];
      const upd = { updatedAt: new Date() };
      if (o.atmIds) { const ids = o.atmIds.split(/[,;]/).map((x) => x.trim()).filter(Boolean); upd.atmIds = ids; upd.atmCount = ids.length; }
      if (o.lat) { upd.lat = num(o.lat); upd.lng = num(o.lng); }
      if (o.targetDate) upd.targetDate = o.targetDate;
      if (o.engineer) {
        upd.engineerId = c.users[lc(o.engineer)];
        await trx('reports').where({ branchId: b.id }).whereIn('status', ['DRAFT', 'RETURNED']).update({ engineerId: upd.engineerId });
      }
      await trx('branches').where({ id: b.id }).update(upd);
    }
  },
};

async function boqSample() {
  const acts = (await M.latestActivities()).filter((a) => a.billable !== false);
  const cols = []; acts.forEach((a) => (a.appliesTo || ['BRANCH']).forEach((ar) => cols.push({ code: a.code, ar, h: `${a.code} ${a.short || a.name} (${ar === 'ATM' ? 'ATM' : 'Branch'})` })));
  const plan = { '01': [40, 40], '02': [22, 12], '03': [60, 8], '04': [10, 6], '05': [6, 2], '06': [8], '07': [2], '08': [2], '09': [1], '10': [1], '11': [1], '12': [2, 2], '13': [1, 1], '14': [1, 1], '15': [1] };
  const row = (sol, atm) => [sol, ...cols.map((x) => { const p = plan[x.code] || []; return x.ar === 'ATM' ? (atm && p[1] !== undefined ? p[1] : '') : (p[0] ?? ''); })];
  return [['SOL ID', ...cols.map((x) => x.h)], row('16025', true), row('1004', true), row('7006', false)];
}

async function branchSample() {
  const acts = (await M.latestActivities()).filter((a) => a.billable !== false);
  const boqHead = []; acts.forEach((a) => (a.appliesTo || ['BRANCH']).forEach((ar) => boqHead.push({ code: a.code, ar, h: `${a.code} ${a.short || a.name} (${ar === 'ATM' ? 'ATM' : 'Branch'})` })));
  const plan = { '01': [40, 40], '02': [22, 12], '03': [60, 8], '04': [10, 6], '05': [6, 2], '06': [8], '07': [2], '08': [2], '09': [1], '10': [1], '11': [1], '12': [2, 2], '13': [1, 1], '14': [1, 1], '15': [1] };
  const base = ['SOL ID', 'Branch', 'Client', 'Address', 'City', 'District', 'State', 'PIN', 'Vertical', 'ATM IDs', 'Lat', 'Lng', 'Engineer Emp ID'];
  const rows = [
    ['99001', 'NEW BRANCH ONE', 'Equitas SFB', 'Shop 1, Main Road', 'Kota', 'Kota', 'Rajasthan', '324007', 'Asset', 'ATM99001A;ATM99001B', '25.1800', '75.8300', 'ENG001'],
    ['99002', 'NEW BRANCH TWO', 'Equitas SFB', 'Plot 12, Station Road', 'Jaipur', 'Jaipur', 'Rajasthan', '302006', 'Liability', '', '', '', ''],
  ];
  return [[...base, ...boqHead.map((x) => x.h)], ...rows.map((r) => {
    const hasAtm = !!r[9];
    return [...r, ...boqHead.map((x) => { const p = plan[x.code] || []; return x.ar === 'ATM' ? (hasAtm && p[1] !== undefined ? p[1] : '') : (p[0] ?? ''); })];
  })];
}

const sendCsv = (res, name, rows) => { res.setHeader('Content-Type', 'text/csv; charset=utf-8'); res.setHeader('Content-Disposition', `attachment; filename="${name}"`); res.send(toCsv(rows)); };

router.get('/import/:kind/sample', auth, wrap(async (req, res) => {
  if (req.params.kind === 'branches') return sendCsv(res, 'sample_branches_boq.csv', await branchSample());
  if (req.params.kind === 'boq') return sendCsv(res, 'sample_boq.csv', await boqSample());
  const k = KINDS[req.params.kind];
  if (!k) fail(404, 'Unknown import type');
  sendCsv(res, `sample_${req.params.kind}.csv`, [k.headers, ...k.sample]);
}));

async function build(kind, file) {
  const k = KINDS[kind];
  const raw = await parseFile(file);
  const c = await k.ctx();
  const seen = new Set(); const valid = []; const rejected = [];
  raw.forEach((r, i) => {
    const o = k.mapRowFn ? k.mapRowFn(r) : mapRow(r, k.map);
    if (!Object.values(o).some((v) => (Array.isArray(v) ? v.length : v))) return; // blank line
    const errs = k.check(o, c, seen);
    if (errs.length) rejected.push({ row: i + 2, key: o.empId || o.name || o.boqCode || o.solId || o.material || '', errors: errs });
    else valid.push(o);
  });
  return { k, c, total: raw.length, valid, rejected };
}

const guard = (req, res, next) => {
  const k = KINDS[req.params.kind];
  if (!k) return res.status(404).json({ error: 'Unknown import type' });
  return need(k.perm)(req, res, next);
};

router.post('/import/:kind/preview', auth, guard, upload.single('file'), wrap(async (req, res) => {
  if (!req.file) fail(400, 'Upload a CSV or Excel file');
  const r = await build(req.params.kind, req.file);
  res.json({ total: r.total, validCount: r.valid.length, rejected: r.rejected, sample: r.valid.slice(0, 20).map((o) => ({ ...o, password: o.password ? '••••' : undefined })) });
}));

router.post('/import/:kind/commit', auth, guard, upload.single('file'), wrap(async (req, res) => {
  if (!req.file) fail(400, 'Upload a CSV or Excel file');
  const r = await build(req.params.kind, req.file);
  if (!r.valid.length) fail(400, 'No valid rows to import');
  let extra = {};
  await db.transaction(async (trx) => { extra = (await r.k.commit(trx, r.valid, req, r.c)) || {}; });
  await audit(req, `${r.k.label} import`, 'import', req.file.originalname, null, { imported: r.valid.length, rejected: r.rejected.length });
  res.json({ imported: r.valid.length, rejected: r.rejected, ...extra });
}));

module.exports = router;
