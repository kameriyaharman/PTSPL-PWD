const router = require('express').Router();
const multer = require('multer');
const ExcelJS = require('exceljs');
const db = require('../db');
const { parseFile } = require('../lib/importer');
const M = require('../services/masters');
const fs = require('fs');
const path = require('path');
const { wrap, auth, need, audit, diff, pick, fail, scopeBranches, canSeeBranch, whereState, hidePo, can } = require('../lib/core');

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 20 * 1024 * 1024 } });
const FIELDS = ['solId', 'name', 'client', 'address', 'city', 'district', 'state', 'pin', 'vertical', 'atmCount', 'atmIds', 'lat', 'lng', 'contacts', 'engineerId', 'targetDate'];

router.use(auth);

router.get('/branches', wrap(async (req, res) => {
  const q = db('branches as b').leftJoin('users as u', 'u.id', 'b.engineerId')
    .select('b.*', 'u.name as engineerName')
    .select(db.raw('(select count(*) from boq_plans p where p."branchId" = b.id)::int as "boqLines"'))
    .select(db.raw(`(select r.status from reports r where r."branchId" = b.id and r.status <> 'SUPERSEDED' order by r.revision desc limit 1) as "reportStatus"`))
    .select(db.raw(`(select r.id from reports r where r."branchId" = b.id and r.status <> 'SUPERSEDED' order by r.revision desc limit 1) as "reportId"`))
    .select(db.raw(`(select s.date from schedules s where s."branchId" = b.id and s.date >= current_date order by s.date limit 1) as "nextVisit"`))
    .orderBy('b.solId');
  scopeBranches(q, req.user);
  const { state, district, engineerId, search, unassigned, po } = req.query;
  if (po === 'missing') q.whereNull('b.poFile'); else if (po === 'yes') q.whereNotNull('b.poFile');
  if (state) whereState(q, 'b.state', state);
  if (district) q.where('b.district', district);
  if (engineerId) q.where('b.engineerId', engineerId);
  if (unassigned === '1') q.whereNull('b.engineerId');
  if (req.query.forEngineer) q.where((w) => w.where('b.engineerId', req.query.forEngineer).orWhereNull('b.engineerId')); // assign screen: this engineer's + free sites
  if (search) q.where((w) => w.whereILike('b.solId', `%${search}%`).orWhereILike('b.name', `%${search}%`).orWhereILike('b.city', `%${search}%`));
  const rows = await q;
  if (req.query.withBoq === '1' && rows.length) {
    const boq = await db('boq_plans').whereIn('branchId', rows.map((r) => r.id)).select('branchId', 'activityCode', 'workArea', 'plannedQty', 'source');
    rows.forEach((r) => { r.boq = boq.filter((x) => x.branchId === r.id); });
  }
  res.json(rows.map((r) => hidePo(r, req.user)));
}));

// ---------- Engineer self-service (app) ----------
// Search any branch by SOL / name / city — engineers see branches outside their list here and can take unassigned ones.
router.get('/branches/lookup', wrap(async (req, res) => {
  const s = String(req.query.search || '').trim();
  if (s.length < 2) return res.json([]);
  const rows = await db('branches as b').leftJoin('users as u', 'u.id', 'b.engineerId')
    .where((w) => w.whereILike('b.solId', `%${s}%`).orWhereILike('b.name', `%${s}%`).orWhereILike('b.city', `%${s}%`))
    .select('b.id', 'b.solId', 'b.name', 'b.city', 'b.district', 'b.state', 'b.address', 'b.pin', 'b.vertical', 'b.atmCount', 'b.engineerId', 'u.name as engineerName')
    .orderBy('b.solId').limit(30);
  res.json(rows.map((r) => ({ ...r, mine: r.engineerId === req.user.id })));
}));

// Engineer takes an unassigned branch ("Assign to me").
router.post('/branches/:id/claim', wrap(async (req, res) => {
  if (req.user.role !== 'ENGINEER') fail(403, 'Only engineers can take a branch from the app');
  const b = await db('branches').where({ id: req.params.id }).first();
  if (!b) fail(404, 'Branch not found');
  if (b.engineerId && b.engineerId !== req.user.id) {
    const u = await db('users').where({ id: b.engineerId }).first('name');
    fail(409, `Already assigned to ${u ? u.name : 'another engineer'} — ask admin to reassign`);
  }
  if (!b.engineerId) {
    await db('branches').where({ id: b.id }).update({ engineerId: req.user.id, updatedAt: new Date() });
    await audit(req, 'Branch taken by engineer (app)', 'branch', b.id, { engineerId: null }, { engineerId: req.user.id, solId: b.solId });
  }
  res.json({ ok: true, id: b.id });
}));

// Engineer fills site details found at the site: ATM IDs and branch GPS location.
router.put('/branches/:id/site-details', wrap(async (req, res) => {
  if (!(await canSeeBranch(req.user, req.params.id))) fail(404, 'Branch not found');
  const before = await db('branches').where({ id: req.params.id }).first();
  const body = req.body || {};
  const up = {};
  if (body.atmIds !== undefined) {
    const ids = (Array.isArray(body.atmIds) ? body.atmIds : String(body.atmIds || '').split(/[,;]/)).map((x) => String(x).trim()).filter(Boolean);
    up.atmIds = [...new Set(ids)]; up.atmCount = up.atmIds.length;
  }
  if (body.lat !== undefined && body.lng !== undefined && body.lat !== null && body.lat !== '') {
    const lat = Number(body.lat); const lng = Number(body.lng);
    if (!(lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180)) fail(400, 'Invalid GPS location');
    up.lat = lat; up.lng = lng;
  }
  if (!Object.keys(up).length) return res.json(before);
  const [after] = await db('branches').where({ id: before.id }).update({ ...up, updatedAt: new Date() }).returning('*');
  const [x, y] = diff(pick(before, ['atmIds', 'atmCount', 'lat', 'lng']), pick(after, ['atmIds', 'atmCount', 'lat', 'lng']));
  if (Object.keys(y).length) await audit(req, 'Site details from app', 'branch', after.solId, x, y);
  res.json(after);
}));

router.get('/branches/:id', wrap(async (req, res) => {
  if (!(await canSeeBranch(req.user, req.params.id))) fail(404, 'Branch not found');
  const b = await db('branches as b').leftJoin('users as u', 'u.id', 'b.engineerId').where('b.id', req.params.id).first('b.*', 'u.name as engineerName');
  const boq = await db('boq_plans').where({ branchId: b.id }).orderBy(['activityCode', 'workArea']);
  const reports = await db('reports').where({ branchId: b.id }).orderBy('revision', 'desc').select('id', 'reportNo', 'revision', 'status', 'submittedAt', 'lockedAt');
  res.json({ ...hidePo(b, req.user), boq, reports });
}));

router.post('/branches', need('masters'), wrap(async (req, res) => {
  const b = pick(req.body || {}, FIELDS);
  if (!b.solId || !b.name) fail(400, 'SOL ID and branch name required');
  if (await db('branches').where({ solId: String(b.solId) }).first()) fail(409, 'Duplicate SOL ID ' + b.solId);
  const [row] = await db('branches').insert(b).returning('*');
  await audit(req, 'Branch created', 'branch', row.id, null, row);
  res.json(row);
}));

router.put('/branches/:id', need('masters'), wrap(async (req, res) => {
  const before = await db('branches').where({ id: req.params.id }).first();
  if (!before) fail(404, 'Branch not found');
  const [after] = await db('branches').where({ id: before.id }).update({ ...pick(req.body || {}, FIELDS), updatedAt: new Date() }).returning('*');
  const [x, y] = diff(before, after);
  await audit(req, 'Branch updated', 'branch', after.id, x, y);
  res.json(after);
}));

router.put('/branches/:id/boq', need('masters'), wrap(async (req, res) => {
  const lines = (req.body && req.body.lines) || [];
  const before = await db('boq_plans').where({ branchId: req.params.id });
  await db.transaction(async (trx) => {
    for (const l of lines) {
      if (l.plannedQty === '' || l.plannedQty === null || l.plannedQty === undefined) {
        await trx('boq_plans').where({ branchId: req.params.id, activityCode: l.activityCode, workArea: l.workArea }).del();
      } else {
        await trx('boq_plans').insert({ branchId: req.params.id, activityCode: l.activityCode, workArea: l.workArea, plannedQty: l.activityCode === '15' ? Math.min(Number(l.plannedQty), 1) : Number(l.plannedQty) })
          .onConflict(['branchId', 'activityCode', 'workArea']).merge();
      }
    }
  });
  await audit(req, 'BOQ updated', 'branch', req.params.id, before, lines);
  res.json(await db('boq_plans').where({ branchId: req.params.id }));
}));

// Bulk delete (wrong imports). Branches that already have a report or ticket are kept.
router.post('/branches/bulk-delete', need('masters'), wrap(async (req, res) => {
  const ids = ((req.body || {}).ids || []).map(Number).filter(Boolean);
  if (!ids.length) fail(400, 'Select branches to delete');
  if ((req.body || {}).confirm !== 'DELETE') fail(400, 'Type DELETE to confirm');
  const used = new Set([
    ...(await db('reports').whereIn('branchId', ids).distinct('branchId')).map((r) => r.branchId),
    ...(await db('tickets').whereIn('branchId', ids).distinct('branchId')).map((r) => r.branchId),
    ...(await db('attendance').whereIn('branchId', ids).distinct('branchId')).map((r) => r.branchId),
  ]);
  const del = ids.filter((i) => !used.has(i));
  const sols = del.length ? (await db('branches').whereIn('id', del).select('solId')).map((b) => b.solId) : [];
  for (let i = 0; i < del.length; i += 500) await db('branches').whereIn('id', del.slice(i, i + 500)).del();
  await audit(req, 'Branches bulk deleted', 'branch', `${del.length} branches`, { solIds: sols.slice(0, 2000) }, null);
  res.json({ deleted: del.length, kept: ids.length - del.length });
}));

// Assign / transfer sites (design page 12)
router.post('/branches/assign', need('ops'), wrap(async (req, res) => {
  const { engineerId, branchIds, targetDate } = req.body || {};
  if (!engineerId || !Array.isArray(branchIds) || !branchIds.length) fail(400, 'Engineer and branches required');
  const eng = await db('users').where({ id: engineerId, role: 'ENGINEER' }).first();
  if (!eng) fail(400, 'Engineer not found');
  const before = await db('branches').whereIn('id', branchIds).select('id', 'solId', 'engineerId');
  await db('branches').whereIn('id', branchIds).update({ engineerId, targetDate: targetDate || null, updatedAt: new Date() });
  // open (non-locked) reports move with the branch
  await db('reports').whereIn('branchId', branchIds).whereIn('status', ['DRAFT', 'RETURNED']).update({ engineerId });
  await audit(req, 'Sites assigned', 'branch', branchIds.join(','), before, { engineerId, targetDate });
  res.json({ ok: true, assigned: branchIds.length });
}));

// Withdraw sites from an engineer (engineer on leave etc.) — branches go back to "unassigned"; open drafts stay saved on the server
// and move to whichever engineer is assigned next (client 11 Dec).
router.post('/branches/unassign', need('ops'), wrap(async (req, res) => {
  const { branchIds } = req.body || {};
  if (!Array.isArray(branchIds) || !branchIds.length) fail(400, 'Select the sites to withdraw');
  const before = await db('branches').whereIn('id', branchIds).select('id', 'solId', 'engineerId');
  await db('branches').whereIn('id', branchIds).update({ engineerId: null, targetDate: null, updatedAt: new Date() });
  await audit(req, 'Sites withdrawn from engineer', 'branch', branchIds.join(','), before, { engineerId: null });
  res.json({ ok: true, withdrawn: branchIds.length });
}));

// ---------- Purchase Order per branch (Admin) — set at assignment or any time later; flows to billing & Accounts ----------
const poUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 25 * 1024 * 1024 } });
router.post('/branches/po', need('billing'), poUpload.single('file'), wrap(async (req, res) => {
  const b = req.body || {};
  let ids = b.branchIds; try { if (typeof ids === 'string') ids = JSON.parse(ids); } catch (e) { ids = String(ids).split(','); }
  ids = (Array.isArray(ids) ? ids : []).map(Number).filter(Boolean);
  if (!ids.length) fail(400, 'Select the branches this PO covers');
  const upd = {};
  for (const k of ['poNo', 'billTo', 'shipTo']) if (b[k] !== undefined) upd[k] = String(b[k]).trim() || null;
  if (b.poDate !== undefined) upd.poDate = b.poDate || null;
  if (req.file) {
    const mime = req.file.mimetype || 'application/octet-stream';
    if (!/^(application\/pdf|image\/)/.test(mime)) fail(400, 'PO must be a PDF or an image');
    const ext = mime === 'application/pdf' ? 'pdf' : (mime.split('/')[1] || 'jpg').replace('jpeg', 'jpg');
    const rel = `po/branch-${Date.now()}-${Math.random().toString(36).slice(2, 7)}.${ext}`;
    const dir = require('./photos').UPLOAD_DIR;
    fs.mkdirSync(path.join(dir, 'po'), { recursive: true });
    fs.writeFileSync(path.join(dir, rel), req.file.buffer);
    Object.assign(upd, { poFile: rel, poMime: mime, poName: req.file.originalname || 'Purchase Order' });
  }
  if (!Object.keys(upd).length) fail(400, 'Enter the PO number / date or choose the PO file');
  upd.poAt = new Date();
  const before = await db('branches').whereIn('id', ids).select('id', 'solId', 'poNo', 'poName');
  await db('branches').whereIn('id', ids).update(upd);
  await audit(req, 'PO attached to branches', 'branch', ids.join(','), before, pick(upd, ['poNo', 'poDate', 'poName']));
  res.json({ ok: true, branches: ids.length });
}));
router.get('/branches/:id/po-doc', need('billing.view'), wrap(async (req, res) => {
  const b = await db('branches').where({ id: req.params.id }).first();
  if (!b || !b.poFile) fail(404, 'No PO attached to this branch');
  const file = path.join(require('./photos').UPLOAD_DIR, b.poFile);
  if (!fs.existsSync(file)) fail(404, 'PO file missing');
  res.setHeader('Content-Type', b.poMime || 'application/octet-stream');
  res.setHeader('Content-Disposition', `${req.query.inline !== undefined ? 'inline' : 'attachment'}; filename="${b.solId}_PO${path.extname(b.poFile)}"`);
  res.end(fs.readFileSync(file));
}));

// ---------- Excel / CSV import with preview ----------
function headerKey(h) {
  const s = String(h || '').trim().toLowerCase();
  const map = {
    'sol id': 'solId', sol: 'solId', solid: 'solId', 'branch': 'name', 'branch name': 'name', client: 'client', address: 'address',
    city: 'city', district: 'district', state: 'state', pin: 'pin', pincode: 'pin', 'pin code': 'pin', vertical: 'vertical',
    'atm count': 'atmCount', atm: 'atmCount', atms: 'atmCount', 'atm ids': 'atmIds', 'atm id': 'atmIds', lat: 'lat', latitude: 'lat',
    lng: 'lng', long: 'lng', longitude: 'lng', contacts: 'contacts', contact: 'contacts', engineer: 'engineer', 'engineer emp id': 'engineer', 'target date': 'targetDate',
  };
  if (map[s]) return map[s];
  const m = s.match(/^(\d{2})\s*[-_ ]?\s*.*?\b(branch|atm|b|a)\)?$/i) || s.match(/^(b|a)(\d{2})$/i);
  if (m) {
    if (/^(b|a)\d{2}$/i.test(s)) return 'boq:' + s.slice(1) + ':' + (s[0] === 'a' ? 'ATM' : 'BRANCH');
    return 'boq:' + m[1] + ':' + (/^a/i.test(m[2]) ? 'ATM' : 'BRANCH');
  }
  return null;
}

async function buildImport(file) {
  const raw = await parseFile(file);
  const existing = new Set((await db('branches').select('solId')).map((b) => b.solId));
  const engineers = Object.fromEntries((await db('users').where({ role: 'ENGINEER' }).select('id', 'empId')).map((u) => [u.empId.toLowerCase(), u.id]));
  const seen = new Set();
  const valid = []; const rejected = [];
  let boqCols = new Set();
  raw.forEach((r, idx) => {
    const o = { boq: [] };
    Object.entries(r).forEach(([h, v]) => {
      const k = headerKey(h);
      if (!k) return;
      if (k.startsWith('boq:')) { const [, code, area] = k.split(':'); boqCols.add(code + area); if (v !== '' && v !== null && v !== undefined && !isNaN(Number(v))) o.boq.push({ activityCode: code, workArea: area, plannedQty: Number(v) }); }
      else o[k] = v === undefined || v === null ? '' : String(v).trim();
    });
    const errs = [];
    if (!o.solId) errs.push('Missing SOL ID');
    if (!o.name) errs.push('Missing branch name');
    if (!o.state) errs.push('Missing state');
    if (!o.pin) errs.push('Missing PIN');
    if (o.solId && (existing.has(o.solId) || seen.has(o.solId))) errs.push('Duplicate SOL ID');
    if (o.engineer && !engineers[o.engineer.toLowerCase()]) errs.push('Unknown engineer ' + o.engineer);
    if (errs.length) { rejected.push({ row: idx + 2, solId: o.solId, name: o.name, errors: errs }); return; }
    seen.add(o.solId);
    valid.push({
      solId: o.solId, name: o.name, client: o.client || 'Equitas SFB', address: o.address, city: o.city, district: o.district, state: o.state, pin: o.pin,
      vertical: o.vertical, atmCount: Number(o.atmCount) || (o.atmIds ? o.atmIds.split(/[,;]/).filter(Boolean).length : 0),
      atmIds: o.atmIds ? o.atmIds.split(/[,;]/).map((s) => s.trim()).filter(Boolean) : [],
      lat: o.lat ? Number(o.lat) : null, lng: o.lng ? Number(o.lng) : null, contacts: o.contacts,
      engineerId: o.engineer ? engineers[o.engineer.toLowerCase()] : null, targetDate: o.targetDate || null, boq: o.boq,
    });
  });
  return { total: raw.length, valid, rejected, boqColumns: boqCols.size };
}

router.post('/branches/import/preview', need('masters'), upload.single('file'), wrap(async (req, res) => {
  if (!req.file) fail(400, 'Upload an Excel or CSV file');
  const r = await buildImport(req.file);
  res.json({ total: r.total, validCount: r.valid.length, rejected: r.rejected, boqColumns: r.boqColumns, sample: r.valid.slice(0, 20) });
}));

router.post('/branches/import/commit', need('masters'), upload.single('file'), wrap(async (req, res) => {
  if (!req.file) fail(400, 'Upload an Excel or CSV file');
  const r = await buildImport(req.file);
  await db.transaction(async (trx) => {
    for (const v of r.valid) {
      const { boq, ...b } = v;
      const [row] = await trx('branches').insert(b).returning('id');
      if (boq.length) await trx('boq_plans').insert(boq.map((l) => ({ ...l, branchId: row.id })));
    }
  });
  await audit(req, 'Branch import', 'branch', req.file.originalname, null, { imported: r.valid.length, rejected: r.rejected.length });
  res.json({ imported: r.valid.length, rejected: r.rejected });
}));

router.get('/branches-import-template', need('masters'), wrap(async (req, res) => {
  const acts = await M.latestActivities();
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Branches');
  const head = ['SOL ID', 'Branch', 'Client', 'Address', 'City', 'District', 'State', 'PIN', 'Vertical', 'ATM IDs', 'Lat', 'Lng', 'Engineer Emp ID'];
  acts.filter((a) => a.billable !== false).forEach((a) => (a.appliesTo || ['BRANCH']).forEach((ar) => head.push(`${a.code} ${a.short || a.name} (${ar === 'ATM' ? 'ATM' : 'Branch'})`)));
  ws.addRow(head).font = { bold: true };
  ws.addRow(['16025', 'BUNDI', 'Equitas SFB', 'Vinayak Complex, New Dhan Mandi Road, Lanka Gate', 'Bundi', 'Bundi', 'Rajasthan', '323001', 'Liability', 'ATM16025A', 25.4382, 75.6493, 'ENG014']);
  ws.columns.forEach((c) => { c.width = 16; });
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', 'attachment; filename="branch_import_template.xlsx"');
  await wb.xlsx.write(res); res.end();
}));

// States / districts summary (admin app pages 11)
router.get('/states', wrap(async (req, res) => {
  const q = db('branches as b').groupBy('b.state').select('b.state')
    .count('* as branches').sum('b.atmCount as atms')
    .select(db.raw('count(distinct b."engineerId")::int as engineers'))
    .select(db.raw(`sum(case when exists(select 1 from reports r where r."branchId"=b.id and r.status in ('APPROVED','VERIFIED_LOCKED','BILLED')) then 1 else 0 end)::int as completed`))
    .orderBy('branches', 'desc');
  scopeBranches(q, req.user);
  res.json((await q).map((r) => ({ ...r, branches: Number(r.branches), atms: Number(r.atms) || 0 })));
}));

router.get('/states/:state', wrap(async (req, res) => {
  const q = db('branches as b').leftJoin('users as u', 'u.id', 'b.engineerId').where('b.state', req.params.state)
    .select('b.id', 'b.solId', 'b.name', 'b.district', 'b.atmCount', 'b.engineerId', 'u.name as engineerName')
    .select(db.raw(`(select r.status from reports r where r."branchId"=b.id and r.status<>'SUPERSEDED' order by r.revision desc limit 1) as "reportStatus"`));
  scopeBranches(q, req.user);
  const rows = await q;
  const done = (s) => ['APPROVED', 'VERIFIED_LOCKED', 'BILLED'].includes(s);
  const districts = {};
  rows.forEach((r) => {
    const d = districts[r.district || '—'] || (districts[r.district || '—'] = { district: r.district || '—', branches: 0, done: 0, engineers: new Set() });
    d.branches++; if (done(r.reportStatus)) d.done++; if (r.engineerName) d.engineers.add(r.engineerName);
  });
  res.json({
    state: req.params.state, branches: rows.length, atms: rows.reduce((s, r) => s + (r.atmCount || 0), 0),
    engineers: new Set(rows.map((r) => r.engineerId).filter(Boolean)).size,
    completed: rows.filter((r) => done(r.reportStatus)).length,
    inProgress: rows.filter((r) => ['DRAFT', 'SUBMITTED', 'RETURNED'].includes(r.reportStatus)).length,
    notStarted: rows.filter((r) => !r.reportStatus && r.engineerId).length,
    unassigned: rows.filter((r) => !r.engineerId).length,
    districts: Object.values(districts).map((d) => ({ ...d, engineers: [...d.engineers] })),
  });
}));

module.exports = router;
module.exports.buildImport = buildImport;
