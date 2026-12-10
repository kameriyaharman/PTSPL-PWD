const router = require('express').Router();
const archiver = require('archiver');
const db = require('../db');
const X = require('../services/exports');
const BS = require('../services/billingSheet');
const { wrap, auth, need, fail, canSeeBranch, scopeBranches, audit, today, pick } = require('../lib/core');

router.use(auth);

async function scoped(req) {
  const r = await db('reports as r').join('branches as b', 'b.id', 'r.branchId').where('r.id', req.params.id).first('r.*', 'b.solId', 'b.name as branchName');
  if (!r || !(await canSeeBranch(req.user, r.branchId))) fail(404, 'Report not found');
  if (req.user.role === 'FINANCE' && !['VERIFIED_LOCKED', 'BILLED'].includes(r.status)) fail(403, 'Finance can only view completed reports');
  return r;
}
const send = (res, buf, type, name) => { res.setHeader('Content-Type', type); res.setHeader('Content-Disposition', `attachment; filename="${name}"`); res.send(Buffer.from(buf)); };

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
router.get('/reports/:id/billing.pdf', need('billing'), wrap(async (req, res) => { const r = await scoped(req); send(res, await BS.pdf(r.id), 'application/pdf', `${r.reportNo}_billing.pdf`); }));
router.get('/reports/:id/billing.xlsx', need('billing'), wrap(async (req, res) => { const r = await scoped(req); send(res, await BS.excel([r.id]), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', `${r.reportNo}_billing.xlsx`); }));
router.put('/reports/:id/billing-info', need('billing'), wrap(async (req, res) => {
  const r = await scoped(req); const b = req.body || {};
  const upd = { poNo: (b.poNo || '').trim() || null, poDate: b.poDate || null, billTo: (b.billTo || '').trim() || null, shipTo: (b.shipTo || '').trim() || null };
  await db('reports').where({ id: r.id }).update(upd);
  await audit(req, 'Billing details updated', 'report', r.reportNo, pick(r, ['poNo', 'poDate', 'billTo', 'shipTo']), upd);
  res.json(await BS.build(r.id));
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
