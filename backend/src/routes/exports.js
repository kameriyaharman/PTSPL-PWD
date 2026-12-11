const router = require('express').Router();
const archiver = require('archiver');
const db = require('../db');
const X = require('../services/exports');
const BS = require('../services/billingSheet');
const { wrap, auth, need, fail, canSeeBranch, scopeBranches, audit, today, pick, COMPLETED } = require('../lib/core');
const multer = require('multer');
const fs = require('fs');
const path = require('path');
const poUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 25 * 1024 * 1024 } });

router.use(auth);

async function scoped(req) {
  const r = await db('reports as r').join('branches as b', 'b.id', 'r.branchId').where('r.id', req.params.id).first('r.*', 'b.solId', 'b.name as branchName');
  if (!r || !(await canSeeBranch(req.user, r.branchId))) fail(404, 'Report not found');
  if (['FINANCE', 'CLIENT'].includes(req.user.role) && !COMPLETED.includes(r.status)) fail(403, 'Only final reports are available');
  return r;
}
const send = (res, buf, type, name) => { res.setHeader('Content-Type', type); res.setHeader('Content-Disposition', `${res.req && res.req.query.inline ? 'inline' : 'attachment'}; filename="${name}"`); res.send(Buffer.from(buf)); };

// Big reports take 10–30 s to build. Repeat taps / several viewers share one build, and an unchanged report is served from cache.
const built = new Map(); // key -> { fp, at, p }
async function fingerprint(r) {
  const [a, p] = await Promise.all([
    db('report_activities').where({ reportId: r.id }).max('updatedAt as m').count('* as c').first(),
    db('photos').where({ reportId: r.id }).max('id as m').count('* as c').first(),
  ]);
  return [r.updatedAt && new Date(r.updatedAt).getTime(), r.status, a && a.m && new Date(a.m).getTime(), a && a.c, p && p.m, p && p.c].join('|');
}
async function cached(kind, r, make) {
  const key = kind + ':' + r.id; const fp = await fingerprint(r); const hit = built.get(key);
  if (hit && hit.fp === fp && Date.now() - hit.at < 10 * 60e3) return hit.p;
  const p = make(r.id); built.set(key, { fp, at: Date.now(), p });
  p.catch(() => built.delete(key));
  if (built.size > 60) built.delete(built.keys().next().value);
  return p;
}

// report-wise billing sheet: installed qty × Rate Master rate (client, 6 Dec)
router.get('/reports/:id/billing', need('billing'), wrap(async (req, res) => { const r = await scoped(req); res.json(await BS.build(r.id)); }));
router.get('/reports/:id/billing.pdf', need('billing.view'), wrap(async (req, res) => { const r = await scoped(req); send(res, await BS.pdf(r.id), 'application/pdf', `${r.reportNo}_billing.pdf`); }));
router.get('/reports/:id/billing.xlsx', need('billing.view'), wrap(async (req, res) => { const r = await scoped(req); send(res, await BS.excel([r.id]), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', `${r.reportNo}_billing.xlsx`); }));
router.put('/reports/:id/billing-info', need('billing'), wrap(async (req, res) => {
  const r = await scoped(req); const b = req.body || {};
  const upd = { poNo: (b.poNo || '').trim() || null, poDate: b.poDate || null, billTo: (b.billTo || '').trim() || null, shipTo: (b.shipTo || '').trim() || null };
  await db('reports').where({ id: r.id }).update(upd);
  await audit(req, 'Billing details updated', 'report', r.reportNo, pick(r, ['poNo', 'poDate', 'billTo', 'shipTo']), upd);
  res.json(await BS.build(r.id));
}));
// ---- PO document per report (Admin uploads; Accounts views / downloads) — client 11 Dec
router.post('/reports/:id/po-doc', need('billing'), poUpload.single('file'), wrap(async (req, res) => {
  const r = await scoped(req);
  if (!req.file) fail(400, 'Choose the PO file (PDF or image)');
  const mime = req.file.mimetype || 'application/octet-stream';
  if (!/^(application\/pdf|image\/)/.test(mime)) fail(400, 'PO must be a PDF or an image');
  const ext = mime === 'application/pdf' ? 'pdf' : (mime.split('/')[1] || 'jpg').replace('jpeg', 'jpg');
  const rel = `po/${r.id}-${Date.now()}.${ext}`;
  const dir = require('./photos').UPLOAD_DIR;
  fs.mkdirSync(path.join(dir, 'po'), { recursive: true });
  fs.writeFileSync(path.join(dir, rel), req.file.buffer);
  await db('photos').where({ reportId: r.id, kind: 'PO_DOC' }).del();
  const [p] = await db('photos').insert({ kind: 'PO_DOC', reportId: r.id, filePath: rel, mime, size: req.file.size, label: req.file.originalname || 'Purchase Order', uploadedById: req.user.id }).returning('*');
  await audit(req, 'PO attached', 'report', r.reportNo, null, { file: p.label });
  res.json({ id: p.id, name: p.label, mime });
}));
router.get('/reports/:id/po-doc', need('billing.view'), wrap(async (req, res) => {
  const r = await scoped(req);
  let p = await db('photos').where({ reportId: r.id, kind: 'PO_DOC' }).orderBy('id', 'desc').first();
  if (!p) { const b = await db('branches').where({ id: r.branchId }).first(); if (b && b.poFile) p = { filePath: b.poFile, mime: b.poMime }; }
  if (!p) fail(404, 'No PO attached to this report');
  const file = path.join(require('./photos').UPLOAD_DIR, p.filePath);
  if (!fs.existsSync(file)) fail(404, 'PO file missing');
  send(res, fs.readFileSync(file), p.mime, `${r.reportNo}_PO${path.extname(p.filePath)}`);
}));

// ---- Accounts Team dashboard: final reports with PO and billing amount (filters: state, branch / SOL, PO no.)
async function accountsRows(q) {
  const rows = (await BS.summary({ state: q.state })).filter((r) => COMPLETED.includes(r.status));
  const po = await db('photos').where({ kind: 'PO_DOC' }).whereIn('reportId', rows.map((r) => r.id)).select('reportId');
  const hasPo = new Set(po.map((p) => p.reportId));
  const bp = await db('reports as r').join('branches as b', 'b.id', 'r.branchId').whereIn('r.id', rows.map((r) => r.id)).whereNotNull('b.poFile').select('r.id');
  bp.forEach((x) => hasPo.add(x.id));
  const t = (s) => String(s || '').toLowerCase();
  return rows.filter((r) => (!q.branch || t(r.branchName).includes(t(q.branch)))
    && (!q.sol || t(r.solId).includes(t(q.sol))) && (!q.poNo || t(r.poNo).includes(t(q.poNo))))
    .map((r) => ({ id: r.id, reportNo: r.reportNo, branchName: r.branchName, solId: r.solId, state: r.state, status: 'Final', submittedAt: r.submittedAt, total: r.total, poNo: r.poNo, poDate: r.poDate, hasPo: hasPo.has(r.id) }));
}
router.get('/accounts/reports', need('billing.view'), wrap(async (req, res) => res.json(await accountsRows(req.query))));
router.get('/accounts/reports.xlsx', need('billing.view'), wrap(async (req, res) => {
  const rows = await accountsRows(req.query);
  send(res, await BS.excel(rows.map((r) => r.id)), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', `PTSPL_billing_${today()}.xlsx`);
}));
// ---- Client: final reports only — no billing, PO or commercial data
router.get('/client/reports', wrap(async (req, res) => {
  if (!['CLIENT', 'ADMIN'].includes(req.user.role)) fail(403, 'Not permitted');
  const q = db('reports as r').join('branches as b', 'b.id', 'r.branchId').whereIn('r.status', COMPLETED)
    .select('r.id', 'r.reportNo', 'r.verifiedAt', 'r.lockedAt', 'b.name as branchName', 'b.solId', 'b.state', 'b.city').orderBy('r.verifiedAt', 'desc');
  const { state, branch, sol } = req.query;
  if (state) q.where('b.state', state);
  if (branch) q.whereILike('b.name', `%${branch}%`);
  if (sol) q.whereILike('b.solId', `%${sol}%`);
  res.json(await q);
}));
router.get('/billing-sheets', need('billing'), wrap(async (req, res) => res.json(await BS.summary({ state: req.query.state }))));
router.get('/billing-sheets.xlsx', need('billing'), wrap(async (req, res) => {
  const rows = await BS.summary({ state: req.query.state });
  send(res, await BS.excel(rows.map((r) => r.id)), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', `PTSPL_billing_sheets_${today()}.xlsx`);
}));
router.get('/reports/:id/pdf', wrap(async (req, res) => { const r = await scoped(req); send(res, await cached('pdf', r, X.reportPdf), 'application/pdf', `${r.reportNo}.pdf`); }));
router.get('/reports/:id/utilisation.pdf', wrap(async (req, res) => { const r = await scoped(req); send(res, await cached('util', r, X.utilisationPdf), 'application/pdf', `${r.reportNo}_utilisation_signoff.pdf`); }));
router.get('/reports/:id/ppt', wrap(async (req, res) => { const r = await scoped(req); send(res, await cached('ppt', r, X.reportPpt), 'application/vnd.openxmlformats-officedocument.presentationml.presentation', `${r.reportNo}.pptx`); }));

// Bulk export by state / engineer / status / date
async function bulkRows(req) {
  const q = db('reports as r').join('branches as b', 'b.id', 'r.branchId').join('users as u', 'u.id', 'r.engineerId')
    .select('r.*', 'b.solId', 'b.name as branchName', 'b.state', 'b.district', 'u.name as engineerName').orderBy('b.solId');
  scopeBranches(q, req.user);
  const { state, status, engineerId, from, to } = req.query;
  if (state) q.where('b.state', state);
  if (status) q.whereIn('r.status', String(status).split(',')); else q.whereNot('r.status', 'SUPERSEDED');
  if (engineerId) q.where('r.engineerId', engineerId);
  if (from) q.where('r.updatedAt', '>=', from);
  if (to) q.where('r.updatedAt', '<', db.raw(`?::date + 1`, [to]));
  return q.limit(2000);
}

router.get('/export/excel', need('export'), wrap(async (req, res) => {
  const rows = await bulkRows(req);
  await audit(req, 'Bulk Excel export', 'export', null, null, { count: rows.length, ...req.query });
  send(res, await X.reportsExcel(rows), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', `PTSPL_reports_${today()}.xlsx`);
}));

router.get('/export/:kind(pdf|ppt)', need('export'), wrap(async (req, res) => {
  const rows = await bulkRows(req);
  if (!rows.length) fail(404, 'No reports match these filters');
  if (rows.length > 300) fail(400, 'Too many reports in one ZIP (max 300) — narrow the filter');
  await audit(req, 'Bulk ' + req.params.kind.toUpperCase() + ' export', 'export', null, null, { count: rows.length, ...req.query });
  res.setHeader('Content-Type', 'application/zip');
  res.setHeader('Content-Disposition', `attachment; filename="PTSPL_${req.params.kind}_${today()}.zip"`);
  const zip = archiver('zip', { zlib: { level: 6 } });
  zip.pipe(res);
  for (const r of rows) {
    const buf = req.params.kind === 'pdf' ? await X.reportPdf(r.id) : await X.reportPpt(r.id);
    zip.append(Buffer.from(buf), { name: `${r.reportNo}.${req.params.kind === 'pdf' ? 'pdf' : 'pptx'}` });
  }
  await zip.finalize();
}));

router.get('/audit/excel', need('audit'), wrap(async (req, res) => {
  const ExcelJS = require('exceljs');
  const rows = await db('audit_log').orderBy('id', 'desc').limit(20000);
  const wb = new ExcelJS.Workbook(); const ws = wb.addWorksheet('Audit');
  ws.addRow(['Time', 'User', 'Action', 'Entity', 'Record', 'Before', 'After']).font = { bold: true };
  rows.forEach((r) => ws.addRow([new Date(r.at).toISOString(), r.userName, r.action, r.entity, r.recordId, r.before ? JSON.stringify(r.before) : '', r.after ? JSON.stringify(r.after) : '']));
  send(res, await wb.xlsx.writeBuffer(), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', `PTSPL_audit_${today()}.xlsx`);
}));

module.exports = router;
