/*
 * Report-wise billing sheet (client, 6 Dec): as soon as a report's quantities are in, show
 * "quantity used × PO rate = amount" so the central office can raise the invoice.
 * Rates come from the Rate Master (one row per activity, latest effective rate on/before the report date).
 * The fixed "Contingency & Installation" charge is a Rate Master row with activityCode 'CONT', once per report.
 */
const fs = require('fs');
const path = require('path');
const PDFDocument = require('pdfkit');
const ExcelJS = require('exceljs');
const db = require('../db');
const R = require('./reports');
const { round } = require('../engine/activity');

const FONT = '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf';
const FONT_B = '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf';
const HAS_FONT = fs.existsSync(FONT);
const LOGO = path.join(__dirname, '../../assets/ptspl-logo.png');
const NAVY = '#0f2a4a';
const inr = (n) => (HAS_FONT ? '₹' : 'Rs. ') + Number(n || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const ist = (d) => (d ? new Date(d).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: '2-digit', year: 'numeric' }) : '—');

function pickRate(rates, code, when) {
  const at = new Date(when || Date.now());
  return rates.filter((r) => r.activityCode === code && r.active !== false && new Date(r.effectiveFrom) <= at)
    .sort((a, b) => new Date(b.effectiveFrom) - new Date(a.effectiveFrom))[0]
    || rates.filter((r) => r.activityCode === code && r.active !== false).sort((a, b) => new Date(b.effectiveFrom) - new Date(a.effectiveFrom))[0] || null;
}

/* Client set definitions (6 Dec): some rate items are billed per SET made of two app activities.
   'max' — one set = one of each (e.g. May I Help You + Priority board); sets = the larger of the two counts.
   'pair' — one set = 2 pieces of the same activity (Ramp start + Ramp end braille); sets = pieces ÷ 2, rounded up. */
const SETS = [
  { code: '07+08', of: ['07', '08'], how: 'max', item: 'Vinyl Floor Marking Stickers (set: May I Help You + Teller counter)' },
  { code: '09+10', of: ['09', '10'], how: 'max', item: 'Acrylic L-Shape Counter Signages (set: May I Help You + Priority / Senior Citizen)' },
  { code: '13+14', of: ['13', '14'], how: 'max', item: 'Acrylic Embossed Braille Signage (set: Stair Start + Stair End)' },
  { code: '12', of: ['12'], how: 'pair', item: 'SS 304 Braille Signage for Handrails (set: Ramp Start + Ramp End)' },
];
/** consolidated report lines → billable items (activity or set) per work area, with a stable source key */
function billItems(consLines) {
  const out = []; const used = new Set();
  const live = consLines.filter((l) => l.billable && l.qty > 0);
  const prefix = (l) => String(l.key || '').split('|')[0];
  for (const st of SETS) {
    for (const area of [...new Set(live.filter((l) => st.of.includes(l.activityCode)).map((l) => l.workArea))]) {
      const ls = live.filter((l) => st.of.includes(l.activityCode) && l.workArea === area);
      ls.forEach((l) => used.add(l.key));
      const qty = st.how === 'pair' ? Math.ceil(ls.reduce((a, l) => a + l.qty, 0) / 2) : Math.max(...ls.map((l) => l.qty));
      if (qty > 0) out.push({ activityCode: st.code, workArea: area, item: st.item, uom: 'Set', qty, key: `${prefix(ls[0])}|${st.code}|${area}` });
    }
  }
  for (const l of live) if (!used.has(l.key)) out.push({ activityCode: l.activityCode, workArea: l.workArea, item: l.item, uom: l.uom, qty: l.qty, key: l.key });
  return out;
}

async function build(reportId) {
  const full = await R.loadFull(reportId);
  const cons = await R.consolidate(full);
  const { report, branch } = full;
  const rates = await db('rate_master').where({ active: true });
  const when = report.verifiedAt || report.submittedAt || report.updatedAt;
  const lines = []; const missing = [];
  for (const l of billItems(cons.lines)) {
    const r = pickRate(rates, l.activityCode, when);
    if (!r) { missing.push(`${l.activityCode} ${l.item}`); continue; }
    lines.push({ code: l.activityCode, item: r.item || l.item, area: l.workArea === 'ATM' ? 'ATM' : 'Branch', uom: r.uom || l.uom, qty: round(l.qty, 2), rate: Number(r.rate), amount: round(l.qty * Number(r.rate), 2), boqCode: r.boqCode, poNo: r.poNo });
  }
  const ord = (c) => parseInt(String(c), 10) || 99;
  lines.sort((a, b) => ord(a.code) - ord(b.code) || (a.area === 'ATM') - (b.area === 'ATM'));
  const cont = pickRate(rates, 'CONT', when);
  if (cont && lines.length) lines.push({ code: 'CONT', item: cont.item || 'Contingency & Installation Charges', area: '—', uom: cont.uom || 'Fixed', qty: 1, rate: Number(cont.rate), amount: Number(cont.rate), boqCode: cont.boqCode, poNo: cont.poNo });
  const total = round(lines.reduce((s, x) => s + x.amount, 0), 2);
  const final = ['VERIFIED_LOCKED', 'BILLED'].includes(report.status);
  const shipDefault = [branch.name ? `${branch.client || 'Equitas Small Finance Bank'} — ${branch.name} (SOL ${branch.solId})` : '', branch.address, [branch.city, branch.state, branch.pin].filter(Boolean).join(', ')].filter(Boolean).join('\n');
  // PO comes from the report if set there, else from the branch (attached by Admin at assignment — client 11 Dec)
  const rDoc = _poDoc(full);
  const billing = { poNo: report.poNo || branch.poNo || '', poDate: report.poDate || branch.poDate || null, billTo: report.billTo || branch.billTo || '', shipTo: report.shipTo || branch.shipTo || '', shipDefault,
    poDoc: rDoc || (branch.poFile ? branch.poName || 'Purchase Order' : null), poFrom: rDoc ? 'report' : branch.poFile ? 'branch' : null,
    branchPo: { poNo: branch.poNo || '', poDate: branch.poDate || null, poName: branch.poFile ? branch.poName || 'Purchase Order' : null } };
  return { report: { id: report.id, reportNo: report.reportNo, status: report.status, revision: report.revision, submittedAt: report.submittedAt, verifiedAt: report.verifiedAt },
    branch: { solId: branch.solId, name: branch.name, city: branch.city, state: branch.state, atmIds: branch.atmIds || [] }, lines, total, missing, final, billing,
    signedSheets: (full.photos || []).filter((p) => p.kind === 'SIGNED_SHEET') };
}
function _poDoc(full) { const p = (full.photos || []).filter((x) => x.kind === 'PO_DOC').pop(); return p ? p.label || 'Purchase Order' : null;
}

async function pdf(reportId) {
  const s = await build(reportId);
  const doc = new PDFDocument({ size: 'A4', margin: 40 });
  if (HAS_FONT) { doc.registerFont('R', FONT); doc.registerFont('B', FONT_B); } else { doc.registerFont('R', 'Helvetica'); doc.registerFont('B', 'Helvetica-Bold'); }
  const chunks = []; doc.on('data', (c) => chunks.push(c)); const done = new Promise((r) => doc.on('end', r));
  const W = doc.page.width - 80;
  if (fs.existsSync(LOGO)) { try { doc.image(LOGO, 40, 30, { fit: [170, 48] }); } catch (e) { /* no logo */ } }
  doc.font('B').fontSize(8).fillColor('#0f172a').text('PREMIUM TECH SOLUTIONS PVT. LTD.', 300, 34, { width: W - 260, align: 'right' });
  doc.font('R').fontSize(7.2).fillColor('#64748b').text('1502, Kamdhenu 23 West, Plot No. A10/2 & A/11, MIDC, Khairane, Navi Mumbai – 400709', 300, doc.y + 1, { width: W - 260, align: 'right' });
  doc.text('Email: info@ptspl.net', 300, doc.y + 1, { width: W - 260, align: 'right' });
  doc.moveTo(40, 86).lineTo(40 + W, 86).lineWidth(1).strokeColor('#1d5fa8').stroke();
  doc.x = 40; doc.y = 96;
  doc.font('B').fontSize(13).fillColor(NAVY).text('BILLING SHEET — QUANTITY × RATE', { align: 'center' });
  doc.font('R').fontSize(9).fillColor('#0f172a').text(`${s.report.reportNo} · Rev ${s.report.revision} · SOL ${s.branch.solId} · ${s.branch.name}${s.branch.city ? ', ' + s.branch.city : ''}`, { align: 'center' });
  doc.fontSize(8.5).fillColor(s.final ? '#15803d' : '#b45309').text(s.final ? `Final — verified & locked ${ist(s.report.verifiedAt)}` : `Provisional — report ${s.report.status.toLowerCase().replace('_', ' ')}; final after central verification`, { align: 'center' });
  // PO and parties (client, 8 Dec)
  doc.moveDown(0.6);
  {
    const b = s.billing; const half = (W - 12) / 2;
    doc.font('B').fontSize(9).fillColor('#0f172a').text(`PO No: ${b.poNo || '—'}          PO Date: ${b.poDate ? ist(b.poDate) : '—'}`, 40, doc.y, { width: W });
    const top = doc.y + 4;
    const party = (x, title, body) => { doc.font('B').fontSize(8.5).fillColor(NAVY).text(title, x + 6, top + 5, { width: half - 12 }); doc.font('R').fontSize(8.5).fillColor('#0f172a').text(body || '—', x + 6, doc.y + 2, { width: half - 12 }); return doc.y; };
    const bottom = Math.max(party(40, 'Bill To', b.billTo), party(40 + half + 12, 'Ship To', b.shipTo || b.shipDefault)) + 6;
    doc.rect(40, top, half, bottom - top).lineWidth(0.5).strokeColor('#cbd5e1').stroke();
    doc.rect(40 + half + 12, top, half, bottom - top).lineWidth(0.5).strokeColor('#cbd5e1').stroke();
    doc.x = 40; doc.y = bottom;
  }
  doc.moveDown(0.8);
  const cols = [{ t: '#', w: 0.05 }, { t: 'Item description', w: 0.37 }, { t: 'Area', w: 0.09 }, { t: 'UOM', w: 0.09 }, { t: 'Qty', w: 0.09, r: 1 }, { t: 'Rate', w: 0.14, r: 1 }, { t: 'Amount', w: 0.17, r: 1 }];
  const widths = cols.map((c) => c.w * W);
  const row = (cells, opts = {}) => {
    const fsz = 8.5; doc.font(opts.bold ? 'B' : 'R').fontSize(fsz);
    const h = Math.max(...cells.map((c, i) => doc.heightOfString(String(c), { width: widths[i] - 8 }))) + 8;
    if (doc.y + h > doc.page.height - 60) { doc.addPage(); doc.y = 40; }
    const y = doc.y; let x = 40;
    if (opts.fill) doc.rect(40, y, W, h).fill(opts.fill);
    doc.rect(40, y, W, h).lineWidth(0.5).strokeColor('#cbd5e1').stroke();
    doc.fillColor(opts.color || '#0f172a').font(opts.bold ? 'B' : 'R').fontSize(fsz);
    cells.forEach((c, i) => { doc.text(String(c), x + 4, y + 4, { width: widths[i] - 8, align: cols[i].r ? 'right' : 'left' }); x += widths[i]; });
    doc.y = y + h; doc.x = 40;
  };
  row(cols.map((c) => c.t), { bold: true, fill: NAVY, color: '#ffffff' });
  s.lines.forEach((l, i) => row([i + 1, l.item, l.area, l.uom, l.qty, inr(l.rate), inr(l.amount)], { fill: i % 2 ? '#f8fafc' : null }));
  if (!s.lines.length) row(['', 'No billable quantity recorded yet', '', '', '', '', '']);
  row(['', 'TOTAL (excluding taxes)', '', '', '', '', inr(s.total)], { bold: true, fill: '#e2e8f0' });
  doc.moveDown(0.6).font('R').fontSize(8).fillColor('#64748b');
  if (s.missing.length) doc.fillColor('#b91c1c').text('No rate in Rate Master for: ' + s.missing.join(', ') + ' — add the rate to bill these.').fillColor('#64748b');
  doc.text('Quantities are the installed quantities recorded in the site report. Rates as per Rate Master (PO). GST / taxes extra as applicable.');
  // client 8 Dec: the signed & stamped sheets from the branch go with the billing sheet
  const X = require('./exports');
  const imgs = s.signedSheets.filter((p) => String(p.mime || '').startsWith('image/'));
  for (const p of imgs) {
    const buf = await X.thumb(p, 1400);
    if (!buf) continue;
    doc.addPage(); doc.font('B').fontSize(11).fillColor(NAVY).text(`Annexure — ${p.label || 'Signed & stamped sheet'}`, 40, 36, { width: W });
    doc.image(buf, 40, doc.y + 6, { fit: [W, doc.page.height - doc.y - 60], align: 'center' });
  }
  doc.end(); await done;
  let out = Buffer.concat(chunks);
  const pdfs = s.signedSheets.filter((p) => p.mime === 'application/pdf' && fs.existsSync(X.fileOf(p)));
  if (pdfs.length) {
    const { PDFDocument: PdfLib } = require('pdf-lib');
    const base = await PdfLib.load(out);
    for (const p of pdfs) { try { const src = await PdfLib.load(fs.readFileSync(X.fileOf(p))); (await base.copyPages(src, src.getPageIndices())).forEach((pg) => base.addPage(pg)); } catch (e) { /* unreadable */ } }
    out = Buffer.from(await base.save());
  }
  return out;
}

async function excel(reportIds) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Billing');
  ws.columns = [{ width: 16 }, { width: 8 }, { width: 22 }, { width: 44 }, { width: 9 }, { width: 9 }, { width: 9 }, { width: 12 }, { width: 14 }, { width: 13 }, { width: 16 }, { width: 12 }, { width: 36 }, { width: 36 }];
  ws.addRow(['PREMIUM TECH SOLUTIONS PVT. LTD. — Billing sheet (quantity × rate)']).font = { bold: true, size: 13 };
  ws.addRow([]);
  const head = ws.addRow(['Report No', 'SOL', 'Branch', 'Item description', 'Area', 'UOM', 'Qty', 'Rate (₹)', 'Amount (₹)', 'Status', 'PO No', 'PO Date', 'Bill To', 'Ship To']);
  head.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  head.eachCell((c) => { c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F2A4A' } }; });
  let grand = 0;
  for (const id of reportIds) {
    const s = await build(id);
    const status = s.final ? 'Final' : 'Provisional';
    const po = [s.billing.poNo, s.billing.poDate ? ist(s.billing.poDate) : '', s.billing.billTo, s.billing.shipTo || s.billing.shipDefault];
    s.lines.forEach((l) => ws.addRow([s.report.reportNo, s.branch.solId, s.branch.name, l.item, l.area, l.uom, l.qty, l.rate, l.amount, status, ...po]));
    const t = ws.addRow([s.report.reportNo, s.branch.solId, s.branch.name, 'Report total', '', '', '', '', s.total, status, ...po]);
    t.font = { bold: true }; t.eachCell((c) => { c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE2E8F0' } }; });
    grand += s.total;
  }
  if (reportIds.length > 1) { const g = ws.addRow(['', '', '', 'GRAND TOTAL', '', '', '', '', round(grand, 2), '']); g.font = { bold: true, size: 12 }; }
  ws.getColumn(8).numFmt = '#,##0.00'; ws.getColumn(9).numFmt = '#,##0.00';
  return wb.xlsx.writeBuffer();
}

/** Every report that has quantities in (submitted onwards) with its amount — for the Billing page. */
async function summary({ state } = {}) {
  const q = db('reports as r').join('branches as b', 'b.id', 'r.branchId').whereIn('r.status', ['SUBMITTED', 'APPROVED', 'VERIFIED_LOCKED', 'BILLED'])
    .select('r.id', 'r.reportNo', 'r.status', 'r.submittedAt', 'b.solId', 'b.name as branchName', 'b.state').orderBy('r.submittedAt', 'desc');
  if (state) q.where('b.state', state);
  const out = [];
  for (const r of await q) { const s = await build(r.id); out.push({ ...r, total: s.total, items: s.lines.length, missing: s.missing, final: s.final, poNo: s.billing.poNo, poDate: s.billing.poDate, hasPo: !!s.billing.poDoc }); }
  return out;
}

module.exports = { build, pdf, excel, summary, billItems, SETS };
