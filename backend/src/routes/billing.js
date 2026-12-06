const router = require('express').Router();
const ExcelJS = require('exceljs');
const db = require('../db');
const R = require('../services/reports');
const { wrap, auth, need, audit, pick, fail } = require('../lib/core');
const { round } = require('../engine/activity');

const B = [auth, need('billing')];

router.get('/rates', ...B, wrap(async (req, res) => res.json(await db('rate_master').orderBy(['boqCode', { column: 'effectiveFrom', order: 'desc' }]))));

router.post('/rates', ...B, wrap(async (req, res) => {
  const b = pick(req.body || {}, ['boqCode', 'item', 'activityCode', 'uom', 'poNo', 'rate', 'effectiveFrom']);
  if (!b.boqCode || !b.activityCode || !b.poNo || !(Number(b.rate) > 0) || !b.effectiveFrom) fail(400, 'BOQ code, activity, PO, rate and effective date required');
  const [row] = await db('rate_master').insert({ ...b, rate: Number(b.rate) }).returning('*');
  await audit(req, 'PO rate added', 'rate', row.id, null, row);
  res.json(row);
}));

router.put('/rates/:id', ...B, wrap(async (req, res) => {
  const before = await db('rate_master').where({ id: req.params.id }).first();
  const [row] = await db('rate_master').where({ id: req.params.id }).update(pick(req.body || {}, ['active', 'item', 'uom'])).returning('*');
  await audit(req, 'PO rate updated', 'rate', row.id, before, row);
  res.json(row);
}));

/**
 * Billing worksheet: only verified & locked quantities × approved PO rate.
 * - each source line (reportNo|code|area) bills once (unique sourceKey)
 * - a revision bills only the delta over quantities already billed for that branch/item/area
 */
async function buildWorksheet({ state, from, to }) {
  const q = db('reports as r').join('branches as b', 'b.id', 'r.branchId').where('r.status', 'VERIFIED_LOCKED')
    .select('r.id', 'r.reportNo', 'r.verifiedAt', 'r.branchId', 'b.solId', 'b.name as branchName', 'b.state');
  if (state) q.where('b.state', state);
  if (from) q.where('r.verifiedAt', '>=', from);
  if (to) q.where('r.verifiedAt', '<', db.raw(`?::date + 1`, [to]));
  const reports = await q;
  const unlocked = await db('reports as r').join('branches as b', 'b.id', 'r.branchId').whereIn('r.status', ['DRAFT', 'SUBMITTED', 'RETURNED', 'APPROVED'])
    .modify((qq) => { if (state) qq.where('b.state', state); }).count('* as n').first();
  const rates = await db('rate_master').where({ active: true }).orderBy('effectiveFrom', 'desc');
  const billedKeys = new Set((await db('billing_lines').select('sourceKey')).map((x) => x.sourceKey));
  const lines = []; const skipped = []; const missingRate = [];
  for (const rep of reports) {
    const full = await R.loadFull(rep.id);
    const cons = await R.consolidate(full);
    for (const l of require('../services/billingSheet').billItems(cons.lines)) { // client sets (07+08, 09+10, 13+14, 12 in pairs)
      const sourceKey = l.key;
      if (billedKeys.has(sourceKey)) { skipped.push(sourceKey); continue; }
      const rate = rates.find((x) => x.activityCode === l.activityCode && new Date(x.effectiveFrom) <= new Date(rep.verifiedAt));
      if (!rate) { missingRate.push({ reportNo: rep.reportNo, item: l.item }); continue; }
      const prev = await db('billing_lines').where({ branchId: rep.branchId, activityCode: l.activityCode, workArea: l.workArea }).sum('qty as q').first();
      const qty = round(l.qty - (Number(prev.q) || 0), 2);
      if (qty <= 0) { skipped.push(sourceKey); continue; }
      lines.push({
        reportId: rep.id, reportNo: rep.reportNo, branchId: rep.branchId, solId: rep.solId, branchName: rep.branchName,
        activityCode: l.activityCode, workArea: l.workArea, item: l.item, uom: l.uom, qty, rate: rate.rate,
        amount: round(qty * rate.rate, 2), boqCode: rate.boqCode, poNo: rate.poNo, sourceKey,
      });
    }
  }
  // fixed Contingency & Installation charge (Rate Master code CONT) — once per branch
  const cont = rates.find((x) => x.activityCode === 'CONT');
  if (cont) {
    const seen = new Set();
    for (const l of [...lines]) {
      if (seen.has(l.branchId)) continue; seen.add(l.branchId);
      const already = await db('billing_lines').where({ branchId: l.branchId, activityCode: 'CONT' }).first();
      if (already) continue;
      lines.push({ reportId: l.reportId, reportNo: l.reportNo, branchId: l.branchId, solId: l.solId, branchName: l.branchName, activityCode: 'CONT', workArea: 'ALL',
        item: cont.item, uom: cont.uom, qty: 1, rate: cont.rate, amount: round(cont.rate, 2), boqCode: cont.boqCode, poNo: cont.poNo, sourceKey: l.reportNo + '|CONT|ALL' });
    }
  }
  const keys = lines.map((l) => l.sourceKey);
  return {
    lines, total: round(lines.reduce((s, l) => s + l.amount, 0), 2), reports: reports.length,
    checks: { lockedOnly: true, duplicateKeys: keys.length - new Set(keys).size, alreadyBilled: skipped.length, unlockedExcluded: Number(unlocked.n), missingRate },
    rateSnapshot: rates.map((r) => pick(r, ['id', 'boqCode', 'item', 'activityCode', 'uom', 'poNo', 'rate', 'effectiveFrom'])),
  };
}

router.post('/billing/preview', ...B, wrap(async (req, res) => res.json(await buildWorksheet(req.body || {}))));

router.post('/billing/runs', ...B, wrap(async (req, res) => {
  const b = req.body || {};
  const ws = await buildWorksheet(b);
  if (!ws.lines.length) fail(400, 'No billable verified quantities for this selection');
  const run = await db.transaction(async (trx) => {
    const [r] = await trx('billing_runs').insert({
      name: b.name || `Billing ${new Date().toISOString().slice(0, 7)}${b.state ? ' · ' + b.state : ''}`, state: b.state || null,
      periodFrom: b.from || null, periodTo: b.to || null, rateSnapshot: JSON.stringify(ws.rateSnapshot), total: ws.total, createdById: req.user.id,
    }).returning('*');
    await trx('billing_lines').insert(ws.lines.map((l) => ({ runId: r.id, ...pick(l, ['reportId', 'branchId', 'activityCode', 'workArea', 'item', 'uom', 'qty', 'rate', 'amount', 'boqCode', 'poNo', 'sourceKey']) })));
    const ids = [...new Set(ws.lines.map((l) => l.reportId))];
    await trx('reports').whereIn('id', ids).update({ status: 'BILLED', updatedAt: new Date() });
    return r;
  });
  await audit(req, 'Billing run', 'billing', run.id, null, { total: ws.total, lines: ws.lines.length });
  res.json(run);
}));

router.get('/billing/runs', ...B, wrap(async (req, res) => {
  res.json(await db('billing_runs as r').leftJoin('users as u', 'u.id', 'r.createdById').select('r.id', 'r.name', 'r.state', 'r.total', 'r.createdAt', 'u.name as createdBy')
    .select(db.raw('(select count(*) from billing_lines l where l."runId"=r.id)::int as lines')).orderBy('r.id', 'desc'));
}));

router.get('/billing/runs/:id', ...B, wrap(async (req, res) => {
  const run = await db('billing_runs').where({ id: req.params.id }).first();
  if (!run) fail(404, 'Billing run not found');
  const lines = await db('billing_lines as l').join('branches as b', 'b.id', 'l.branchId').where('l.runId', run.id).select('l.*', 'b.solId', 'b.name as branchName').orderBy(['b.solId', 'l.activityCode']);
  res.json({ ...run, lines });
}));

router.get('/billing/runs/:id/excel', ...B, wrap(async (req, res) => {
  const run = await db('billing_runs').where({ id: req.params.id }).first();
  if (!run) fail(404, 'Billing run not found');
  const lines = await db('billing_lines as l').join('branches as b', 'b.id', 'l.branchId').join('reports as r', 'r.id', 'l.reportId').where('l.runId', run.id)
    .select('l.*', 'b.solId', 'b.name as branchName', 'b.state', 'r.reportNo').orderBy(['b.solId', 'l.activityCode']);
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Billing');
  ws.addRow(['PREMIUM TECH SOLUTIONS PVT. LTD. — ' + run.name]).font = { bold: true, size: 13 };
  ws.addRow(['Verified qty × approved PO rate · amounts before tax']);
  ws.addRow([]);
  const h = ws.addRow(['SOL', 'Branch', 'State', 'Report', 'Item', 'B/ATM', 'UOM', 'Verified qty', 'Rate (₹)', 'Amount (₹)', 'BOQ code', 'PO no.', 'Source key']);
  h.font = { bold: true }; h.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE2E8F0' } };
  lines.forEach((l) => ws.addRow([l.solId, l.branchName, l.state, l.reportNo, l.item, l.workArea === 'ATM' ? 'ATM' : 'B', l.uom, l.qty, l.rate, l.amount, l.boqCode, l.poNo, l.sourceKey]));
  const t = ws.addRow(['', '', '', '', '', '', '', '', 'Total', { formula: `SUM(J5:J${4 + lines.length})`, result: run.total }]);
  t.font = { bold: true };
  ws.getColumn(9).numFmt = '#,##0.00'; ws.getColumn(10).numFmt = '#,##0.00';
  ws.columns.forEach((c) => { c.width = 14; }); ws.getColumn(2).width = 22; ws.getColumn(5).width = 26; ws.getColumn(13).width = 26;
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="billing_run_${run.id}.xlsx"`);
  await wb.xlsx.write(res); res.end();
}));

module.exports = router;
