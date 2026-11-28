/* Module 22 — Consolidated PDF (approved page order), PowerPoint and Excel exports. */
const fs = require('fs');
const path = require('path');
const PDFDocument = require('pdfkit');
const { PDFDocument: PdfLib } = require('pdf-lib');
const PptxGenJS = require('pptxgenjs');
const ExcelJS = require('exceljs');
const sharp = require('sharp');
const E = require('../engine/activity');
const R = require('./reports');
const M = require('./masters');

const UPLOAD_DIR = path.resolve(process.env.UPLOAD_DIR || './uploads');
const FONT = '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf';
const FONT_B = '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf';
const HAS_FONT = fs.existsSync(FONT);
const NAVY = '#0f2a4a'; const GREY = '#64748b';
const COMPANY = 'PREMIUM TECH SOLUTIONS PVT. LTD.';

const ist = (d, time = true) => {
  if (!d) return '—';
  const x = new Date(new Date(d).getTime() + 5.5 * 3600e3);
  const p = (n) => String(n).padStart(2, '0');
  return `${p(x.getUTCDate())}/${p(x.getUTCMonth() + 1)}/${x.getUTCFullYear()}` + (time ? ` ${p(x.getUTCHours())}:${p(x.getUTCMinutes())}` : '');
};
const fileOf = (p) => path.join(UPLOAD_DIR, p.filePath);
async function thumb(p, w = 700) {
  try { return await sharp(fileOf(p)).resize({ width: w, withoutEnlargement: true }).jpeg({ quality: 72 }).toBuffer(); } catch (e) { return null; }
}
function fmtVal(f, v, computed) {
  if (f.type === 'formula') { const c = computed[f.key]; return f.display === 'ratio' ? E.gradientLabel(c) : c === undefined ? '—' : String(c) + (f.unit ? ' ' + f.unit : ''); }
  if (v === undefined || v === null || v === '') return '—';
  if (f.type === 'yesno') return v === true || v === 'yes' ? 'Yes' : 'No';
  if (f.type === 'rows') return `${v.length} row(s)`;
  if (f.type === 'checklist') return `${v.filter((i) => i && i.installed).length}/${(f.items || []).length} installed`;
  return String(v) + (f.unit ? ' ' + f.unit : '');
}

async function gather(reportId) {
  const full = await R.loadFull(reportId);
  const cons = await R.consolidate(full);
  const { byCode, byVersion } = await R.configsFor(full.activities);
  const limits = await M.getLimits();
  const acts = full.activities.map((a) => {
    const conf = byVersion[a.activityCode + '@' + a.activityVersion] || byCode[a.activityCode];
    const entry = R.entryFrom(a, full.photos);
    return { a, conf, res: E.compute(conf, entry, limits) };
  }).filter((x) => x.conf);
  return { full, cons, acts, byCode };
}

// ---------------- PDF ----------------
async function reportPdf(reportId) {
  const { full, cons, acts } = await gather(reportId);
  const { report, branch, engineer, photos, exceptions } = full;
  const doc = new PDFDocument({ size: 'A4', margin: 40, bufferPages: true, info: { Title: report.reportNo } });
  if (HAS_FONT) { doc.registerFont('R', FONT); doc.registerFont('B', FONT_B); } else { doc.registerFont('R', 'Helvetica'); doc.registerFont('B', 'Helvetica-Bold'); }
  const chunks = []; doc.on('data', (c) => chunks.push(c));
  const done = new Promise((r) => doc.on('end', r));
  const W = doc.page.width - 80;
  const toc = [];

  const h1 = (t) => { doc.addPage(); toc.push([t, doc.bufferedPageRange().count]); doc.font('B').fontSize(15).fillColor(NAVY).text(t); doc.moveDown(0.4); doc.moveTo(40, doc.y).lineTo(40 + W, doc.y).strokeColor('#cbd5e1').stroke(); doc.moveDown(0.6); };
  const h2 = (t) => { ensure(40); doc.moveDown(0.4); doc.font('B').fontSize(11.5).fillColor(NAVY).text(t); doc.moveDown(0.25); };
  const ensure = (h) => { if (doc.y + h > doc.page.height - 50) doc.addPage(); };
  function table(cols, rows, opts = {}) {
    const widths = cols.map((c) => c.w * W);
    const fs1 = opts.size || 8.5;
    const rowH = (r) => Math.max(...r.map((c, i) => doc.font('R').fontSize(fs1).heightOfString(String(c === undefined || c === null ? '' : c), { width: widths[i] - 6 }))) + 6;
    const head = () => { ensure(20); let x = 40; const y = doc.y; doc.rect(40, y, W, 16).fill('#e2e8f0'); doc.fillColor('#0f172a').font('B').fontSize(fs1); cols.forEach((c, i) => { doc.text(c.t, x + 3, y + 4, { width: widths[i] - 6 }); x += widths[i]; }); doc.y = y + 16; };
    head();
    rows.forEach((r, ri) => {
      const h = rowH(r);
      if (doc.y + h > doc.page.height - 50) { doc.addPage(); head(); }
      const y = doc.y; let x = 40;
      if (ri % 2) doc.rect(40, y, W, h).fill('#f8fafc');
      doc.fillColor('#0f172a').font('R').fontSize(fs1);
      r.forEach((c, i) => { doc.text(String(c === undefined || c === null ? '' : c), x + 3, y + 3, { width: widths[i] - 6 }); x += widths[i]; });
      doc.y = y + h;
    });
    doc.x = 40; doc.moveDown(0.5);
  }
  const kv = (pairs) => table([{ t: 'Field', w: 0.38 }, { t: 'Value', w: 0.62 }], pairs);

  async function photoGrid(list) {
    const per = 3; const gw = (W - 16) / per; const gh = gw * 0.75;
    for (let i = 0; i < list.length; i += per) {
      ensure(gh + 26);
      const y = doc.y;
      for (let j = 0; j < per && i + j < list.length; j++) {
        const p = list[i + j]; const x = 40 + j * (gw + 8);
        const buf = p.mime && p.mime.startsWith('image/') ? await thumb(p) : null;
        if (buf) { try { doc.image(buf, x, y, { fit: [gw, gh], align: 'center', valign: 'center' }); } catch (e) { /* skip */ } }
        else doc.rect(x, y, gw, gh).strokeColor('#cbd5e1').stroke();
        doc.font('R').fontSize(7.5).fillColor(GREY).text(`${p.stage || ''} · ${p.label || p.photoKey || ''}`, x, y + gh + 3, { width: gw });
      }
      doc.y = y + gh + 22; doc.x = 40;
    }
  }

  // Cover + contents
  doc.font('B').fontSize(16).fillColor(NAVY).text(COMPANY, { align: 'center' });
  doc.moveDown(0.3).font('B').fontSize(13).text('CONSOLIDATED BRANCH & ATM REPORT', { align: 'center' });
  doc.moveDown(0.3).font('R').fontSize(11).fillColor('#0f172a').text(`SOL ${branch.solId} · ${branch.name} · Rev ${report.revision} · ${report.status.replace('_', ' ')}`, { align: 'center' });
  doc.moveDown(0.2).fontSize(9).fillColor(GREY).text(`Report ${report.reportNo} · Client ${branch.client || ''} · Generated ${ist(new Date())}`, { align: 'center' });
  doc.moveDown(1.2);
  const tocY = doc.y;

  // 1. Branch & ATM information
  h1('1. Branch & ATM information');
  kv([
    ['SOL ID', branch.solId], ['Branch', branch.name], ['Address', [branch.address, branch.city, branch.pin].filter(Boolean).join(', ')],
    ['State / District', `${branch.state || ''} / ${branch.district || ''}`], ['Vertical', branch.vertical || ''], ['ATM', branch.atmCount ? `${branch.atmCount} · ${(branch.atmIds || []).join(', ')}` : 'None'],
    ['Work area reported', report.workArea], ['Site engineer', `${engineer.name} (${engineer.empId})`], ['Inspection date', ist(report.inspectionDate)],
    ['Overall site status', report.siteStatus || '—'], ['Remarks', report.remarks || '—'],
  ]);

  // 2. Activity-wise completion status
  h1('2. Activity-wise completion status');
  table([{ t: '#', w: 0.06 }, { t: 'Activity', w: 0.32 }, { t: 'Area', w: 0.09 }, { t: 'Status', w: 0.15 }, { t: 'Planned', w: 0.1 }, { t: 'Actual', w: 0.1 }, { t: 'UOM', w: 0.08 }, { t: 'Flags', w: 0.1 }],
    acts.map(({ a, conf, res }) => [a.activityCode, conf.name, a.workArea === 'ATM' ? 'ATM' : 'Branch', E.STATUS_LABEL[res.status], a.plannedQty === null ? '—' : a.plannedQty, conf.billable === false ? '—' : res.qty, conf.uom, (a.flags || []).length || '']));

  async function actDetail(list) {
    for (const { a, conf, res } of list) {
      h2(`${a.activityCode} · ${conf.name} — ${a.workArea === 'ATM' ? 'ATM' : 'Branch'} · ${E.STATUS_LABEL[res.status]}`);
      const pairs = [];
      E.allFields(conf).forEach((f) => { if (f.type !== 'rows') pairs.push([f.label, fmtVal(f, (a.values || {})[f.key], res.computed)]); });
      if (conf.billable !== false) pairs.push(['Installed quantity', `${res.qty} ${conf.uom}` + (a.plannedQty !== null ? ` (planned ${a.plannedQty})` : '')]);
      if (a.reason) pairs.push(['Reason', a.reason]);
      if (a.remarks) pairs.push(['Remarks', a.remarks]);
      res.checks.filter((c) => c.relevant).forEach((c) => pairs.push(['Check: ' + c.label, c.pass ? 'Pass' : 'FLAG — ' + c.message]));
      kv(pairs);
      E.allFields(conf).filter((f) => f.type === 'rows' && Array.isArray((a.values || {})[f.key]) && a.values[f.key].length).forEach((f) => {
        const rows = a.values[f.key];
        const cols = (f.rowFields || []).map((rf) => ({ t: rf.label, w: 0.8 / f.rowFields.length }));
        cols.push({ t: f.rowResult ? 'Result' : 'Value', w: 0.2 });
        table(cols, rows.map((r, i) => [...f.rowFields.map((rf) => (rf.type === 'yesno' ? (r[rf.key] ? 'Yes' : 'No') : r[rf.key] === undefined ? '' : r[rf.key])), f.rowResult ? f.rowResult[res.rowResults[f.key][i]] : E.round(res.rowResults[f.key][i] || 0, 2)]));
      });
      const ph = photos.filter((p) => p.kind === 'ACTIVITY' && p.activityCode === a.activityCode && p.workArea === a.workArea);
      if (ph.length) await photoGrid(ph);
    }
  }
  h1('3. Ramp & handrail measurements'); await actDetail(acts.filter((x) => ['01', '02'].includes(x.a.activityCode)));
  h1('4. Tactile & signage quantities'); await actDetail(acts.filter((x) => Number(x.a.activityCode) >= 3 && Number(x.a.activityCode) <= 14));
  h1('5. Hearing loop · Lux · Wheelchair'); await actDetail(acts.filter((x) => Number(x.a.activityCode) >= 15));

  // 6. Material consumption
  h1('6. Material consumption');
  table([{ t: 'Material', w: 0.4 }, { t: 'UOM', w: 0.12 }, { t: 'Branch', w: 0.16 }, { t: 'ATM', w: 0.16 }, { t: 'Total', w: 0.16 }], cons.materials.map((m) => [m.material, m.uom, m.BRANCH, m.ATM || '—', m.total]));

  // 7. Material utilisation sheet — immediately before BM sign-off (MU-08)
  h1('7. Material Utilisation & Actual Measurement Sheet');
  doc.font('R').fontSize(9).fillColor(GREY).text(`SOL ${branch.solId} · ${branch.name} · ${report.reportNo}`); doc.moveDown(0.4);
  utilTable(doc, table, cons);
  ackBlock(doc, 'I acknowledge the above measurements & completion.');

  // 8. BM Work Completion & Sign-off
  h1('8. BM Work Completion & Sign-off');
  const bm = report.bm || {};
  kv([['BM name', bm.name || '—'], ['Employee no.', bm.empNo || '—'], ['Mobile', bm.mobile || '—'], ['Completion date', ist(report.bmSignedAt, false)], ['BM remarks', bm.remarks || '—'], ['Digital acknowledgement', report.bmSignedAt ? `Acknowledged ${ist(report.bmSignedAt)}` : 'Pending'],
    ['Pending work', acts.filter((x) => ['NOT_STARTED', 'WIP'].includes(x.res.status)).map((x) => x.conf.short || x.conf.name).join(', ') || 'None']]);
  const sig = photos.find((p) => p.kind === 'BM_SIGN');
  if (sig) { const buf = await thumb(sig, 400); if (buf) { ensure(90); doc.font('R').fontSize(8).fillColor(GREY).text('Digital signature:'); doc.image(buf, { fit: [200, 70] }); doc.moveDown(0.5); } }
  ackBlock(doc, 'Work completed as above. Signed & stamped by Branch Manager.');

  // 9. Signed sheet uploads (images embedded here; PDFs appended at the end)
  h1('9. Signed sheet uploads');
  const sheets = photos.filter((p) => p.kind === 'SIGNED_SHEET');
  if (!sheets.length) doc.font('R').fontSize(10).fillColor(GREY).text('No signed sheet uploaded yet.');
  for (const s of sheets.filter((x) => x.mime.startsWith('image/'))) {
    const buf = await thumb(s, 1400);
    if (buf) { ensure(300); doc.font('R').fontSize(8).fillColor(GREY).text(s.label || 'Signed sheet'); doc.image(buf, { fit: [W, doc.page.height - doc.y - 60], align: 'center' }); doc.addPage(); }
  }
  sheets.filter((x) => x.mime === 'application/pdf').forEach((s) => doc.font('R').fontSize(9).text(`• ${s.label || 'Signed sheet'} (PDF — appended at end of report)`));

  // 10. Supervisor approval & central verification
  h1('10. Supervisor approval');
  kv([['Submitted', ist(report.submittedAt)], ['Supervisor decision', report.approvedAt ? 'Approved ' + ist(report.approvedAt) : report.status === 'RETURNED' ? 'Returned' : 'Pending'], ['Supervisor remark', report.supervisorRemark || '—'],
    ['Exceptions', exceptions.map((x) => `${x.activityCode} ${x.workArea}: ${x.decision} — ${x.remark || x.reason}`).join('\n') || 'None'],
    ['Central verification', report.verifiedAt && report.lockedAt ? 'Verified & locked ' + ist(report.lockedAt) : 'Pending'], ['Verifier remark', report.verifierRemark || '—']]);

  // contents on cover
  const range = doc.bufferedPageRange();
  doc.switchToPage(0); doc.y = tocY;
  doc.font('B').fontSize(12).fillColor(NAVY).text('Contents'); doc.moveDown(0.3);
  toc.forEach(([t, p]) => { doc.font('R').fontSize(10).fillColor('#0f172a').text(t, 60, doc.y, { continued: true, width: W - 60 }).text(String(p), { align: 'right' }); });
  for (let i = 0; i < range.count; i++) {
    doc.switchToPage(i);
    doc.font('R').fontSize(7.5).fillColor(GREY).text(`${COMPANY} · ${report.reportNo} · Page ${i + 1} of ${range.count}`, 40, doc.page.height - 30, { width: W, align: 'center', lineBreak: false });
  }
  doc.end(); await done;
  let out = Buffer.concat(chunks);

  const pdfSheets = sheets.filter((x) => x.mime === 'application/pdf' && fs.existsSync(fileOf(x)));
  if (pdfSheets.length) {
    const base = await PdfLib.load(out);
    for (const s of pdfSheets) {
      try { const src = await PdfLib.load(fs.readFileSync(fileOf(s))); const pages = await base.copyPages(src, src.getPageIndices()); pages.forEach((p) => base.addPage(p)); } catch (e) { /* unreadable pdf */ }
    }
    out = Buffer.from(await base.save());
  }
  return out;
}

function utilTable(doc, table, cons) {
  table([{ t: 'Item', w: 0.22 }, { t: 'B/ATM', w: 0.09 }, { t: 'UOM', w: 0.07 }, { t: 'Measurement', w: 0.22 }, { t: 'Qty', w: 0.08 }, { t: 'Status', w: 0.13 }, { t: 'Reason / remarks', w: 0.19 }],
    cons.lines.filter((l) => l.billable).map((l) => [l.item, l.workArea === 'ATM' ? 'ATM' : 'B', l.uom, l.measure, l.qty, l.exec, [l.reason, l.remarks].filter(Boolean).join(' · ')]), { size: 8 });
}
function ackBlock(doc, text) {
  if (doc.y + 90 > doc.page.height - 50) doc.addPage();
  doc.moveDown(1).font('R').fontSize(9.5).fillColor('#0f172a').text(text);
  doc.moveDown(2.2);
  const y = doc.y;
  doc.text('BM Signature ____________________', 40, y);
  doc.text('Date __________', 280, y);
  doc.rect(420, y - 30, 130, 60).strokeColor('#94a3b8').stroke();
  doc.fontSize(8).fillColor('#94a3b8').text('Branch stamp', 450, y + 32);
  doc.x = 40; doc.y = y + 50;
}

/** Print-ready Material Utilisation sheet + BM sign-off sheet (to sign & stamp physically). */
async function utilisationPdf(reportId) {
  const { full, cons, acts } = await gather(reportId);
  const { report, branch } = full;
  const doc = new PDFDocument({ size: 'A4', margin: 40 });
  if (HAS_FONT) { doc.registerFont('R', FONT); doc.registerFont('B', FONT_B); } else { doc.registerFont('R', 'Helvetica'); doc.registerFont('B', 'Helvetica-Bold'); }
  const chunks = []; doc.on('data', (c) => chunks.push(c)); const done = new Promise((r) => doc.on('end', r));
  const W = doc.page.width - 80;
  const table = (cols, rows, opts = {}) => {
    const widths = cols.map((c) => c.w * W); const fs1 = opts.size || 8.5;
    let y = doc.y; doc.rect(40, y, W, 16).fill('#e2e8f0'); let x = 40; doc.fillColor('#0f172a').font('B').fontSize(fs1);
    cols.forEach((c, i) => { doc.text(c.t, x + 3, y + 4, { width: widths[i] - 6 }); x += widths[i]; }); doc.y = y + 16;
    rows.forEach((r) => { const h = Math.max(...r.map((c, i) => doc.font('R').fontSize(fs1).heightOfString(String(c), { width: widths[i] - 6 }))) + 6; y = doc.y; x = 40;
      doc.rect(40, y, W, h).strokeColor('#e2e8f0').stroke(); doc.fillColor('#0f172a').font('R').fontSize(fs1);
      r.forEach((c, i) => { doc.text(String(c), x + 3, y + 3, { width: widths[i] - 6 }); x += widths[i]; }); doc.y = y + h; });
    doc.x = 40; doc.moveDown(0.5);
  };
  doc.font('B').fontSize(12).fillColor(NAVY).text('MATERIAL UTILISATION & ACTUAL MEASUREMENT SHEET', { align: 'center' });
  doc.font('R').fontSize(9).fillColor('#0f172a').text(`SOL ${branch.solId} · ${branch.name} · ${(branch.atmIds || []).join(', ') || 'No ATM'} · ${report.reportNo} · Rev ${report.revision}`, { align: 'center' });
  doc.moveDown(0.8);
  utilTable(doc, table, cons);
  ackBlock(doc, 'I acknowledge the above measurements & completion.');
  doc.addPage();
  doc.font('B').fontSize(12).fillColor(NAVY).text('BRANCH MANAGER WORK COMPLETION & SIGN-OFF', { align: 'center' });
  doc.font('R').fontSize(9).fillColor('#0f172a').text(`SOL ${branch.solId} · ${branch.name} · ${report.reportNo}`, { align: 'center' }); doc.moveDown(0.8);
  const bm = report.bm || {};
  table([{ t: 'Field', w: 0.35 }, { t: 'Value', w: 0.65 }], [['BM name', bm.name || ''], ['Employee no.', bm.empNo || ''], ['Mobile', bm.mobile || ''], ['Completion date', ist(new Date(), false)],
    ['Activity-wise quantities', cons.materials.map((m) => `${m.material}: ${m.total} ${m.uom}`).join('\n')],
    ['Pending work', acts.filter((x) => ['NOT_STARTED', 'WIP'].includes(x.res.status)).map((x) => x.conf.short || x.conf.name).join(', ') || 'None'], ['BM remarks', bm.remarks || '']]);
  ackBlock(doc, 'Work completed as above. Signed & stamped by Branch Manager.');
  doc.end(); await done;
  return Buffer.concat(chunks);
}

// ---------------- PowerPoint ----------------
async function reportPpt(reportId) {
  const { full, cons, acts } = await gather(reportId);
  const { report, branch, photos } = full;
  const pptx = new PptxGenJS(); pptx.layout = 'LAYOUT_WIDE';
  const title = (s, t, sub) => { s.addShape(pptx.ShapeType.rect, { x: 0, y: 0, w: 13.33, h: 0.8, fill: { color: '0F2A4A' } }); s.addText(t, { x: 0.4, y: 0.12, w: 10, h: 0.56, fontSize: 20, bold: true, color: 'FFFFFF' }); s.addText(sub || `SOL ${branch.solId} · ${branch.name}`, { x: 8.5, y: 0.12, w: 4.5, h: 0.56, fontSize: 11, color: 'CBD5E1', align: 'right' }); };
  let s = pptx.addSlide();
  s.background = { color: '0F2A4A' };
  s.addText(COMPANY, { x: 0.5, y: 1.6, w: 12.3, h: 0.6, fontSize: 22, bold: true, color: 'FFFFFF', align: 'center' });
  s.addText('PWD Accessibility — Consolidated Branch & ATM Report', { x: 0.5, y: 2.3, w: 12.3, h: 0.5, fontSize: 18, color: 'CBD5E1', align: 'center' });
  s.addText(`SOL ${branch.solId} · ${branch.name} · ${branch.state || ''}\n${report.reportNo} · Rev ${report.revision} · ${report.status.replace('_', ' ')}`, { x: 0.5, y: 3.3, w: 12.3, h: 1, fontSize: 16, color: 'FFFFFF', align: 'center' });

  for (const { a, conf, res } of acts) {
    const ph = photos.filter((p) => p.kind === 'ACTIVITY' && p.activityCode === a.activityCode && p.workArea === a.workArea && p.mime.startsWith('image/'));
    s = pptx.addSlide();
    title(s, `${a.activityCode} · ${conf.name} — ${a.workArea === 'ATM' ? 'ATM' : 'Branch'}`);
    const stages = ['PRE', 'WIP', 'POST'];
    const pick3 = stages.map((st) => ph.find((p) => p.stage === st)).filter(Boolean);
    const shown = pick3.length ? pick3 : ph.slice(0, 3);
    for (let i = 0; i < shown.length; i++) {
      const buf = await thumb(shown[i], 900);
      if (buf) s.addImage({ data: 'data:image/jpeg;base64,' + buf.toString('base64'), x: 0.4 + i * 4.2, y: 1.0, w: 4.0, h: 3.0, sizing: { type: 'contain', w: 4.0, h: 3.0 } });
      s.addText(`${shown[i].stage || ''} · ${shown[i].label || ''}`, { x: 0.4 + i * 4.2, y: 4.05, w: 4.0, h: 0.35, fontSize: 10, color: '475569' });
    }
    const lines = [`Status: ${E.STATUS_LABEL[res.status]}`];
    if (conf.billable !== false) lines.push(`Installed: ${res.qty} ${conf.uom}${a.plannedQty !== null ? ` (planned ${a.plannedQty})` : ''}`);
    Object.entries(res.computed).forEach(([k, v]) => { const f = E.allFields(conf).find((x) => x.key === k); if (f) lines.push(`${f.label}: ${f.display === 'ratio' ? E.gradientLabel(v) : v}${f.unit ? ' ' + f.unit : ''}`); });
    res.checks.filter((c) => c.relevant && !c.pass).forEach((c) => lines.push('⚑ ' + c.message));
    if (a.reason) lines.push('Reason: ' + a.reason);
    if (a.remarks) lines.push('Observation: ' + a.remarks);
    s.addText(lines.join('\n'), { x: 0.4, y: 4.6, w: 12.5, h: 2.6, fontSize: 13, color: '0F172A', valign: 'top' });
  }
  s = pptx.addSlide(); title(s, 'Material quantities');
  s.addTable([[{ text: 'Material', options: { bold: true, fill: { color: 'E2E8F0' } } }, { text: 'UOM', options: { bold: true, fill: { color: 'E2E8F0' } } }, { text: 'Branch', options: { bold: true, fill: { color: 'E2E8F0' } } }, { text: 'ATM', options: { bold: true, fill: { color: 'E2E8F0' } } }, { text: 'Total', options: { bold: true, fill: { color: 'E2E8F0' } } }],
    ...cons.materials.map((m) => [m.material, m.uom, String(m.BRANCH), String(m.ATM || '—'), String(m.total)])], { x: 0.5, y: 1.1, w: 12.3, fontSize: 12, border: { type: 'solid', color: 'CBD5E1', pt: 0.5 } });
  s = pptx.addSlide(); title(s, 'Completion summary');
  const cnt = (st) => acts.filter((x) => x.res.status === st).length;
  s.addText([`Activities reported: ${acts.length}`, `Completed: ${cnt('COMPLETED')} · WIP: ${cnt('WIP')} · Not started: ${cnt('NOT_STARTED')}`, `Existing: ${cnt('EXISTING')} · Not feasible: ${cnt('NOT_FEASIBLE')} · N/A: ${cnt('NOT_APPLICABLE')}`,
    `Compliance flags: ${acts.reduce((n, x) => n + x.res.checks.filter((c) => c.relevant && !c.pass).length, 0)}`, `BM acknowledgement: ${report.bmSignedAt ? ist(report.bmSignedAt) : 'Pending'}`, `Supervisor: ${report.approvedAt ? 'Approved ' + ist(report.approvedAt) : 'Pending'}`, `Central verification: ${report.lockedAt ? 'Locked ' + ist(report.lockedAt) : 'Pending'}`].join('\n'),
  { x: 0.6, y: 1.2, w: 12, h: 5, fontSize: 18, color: '0F172A', valign: 'top' });
  return pptx.write({ outputType: 'nodebuffer' });
}

// ---------------- Excel ----------------
async function reportsExcel(rows) {
  const wb = new ExcelJS.Workbook();
  const acts = await M.latestActivities();
  const ws = wb.addWorksheet('Reports');
  const head = ['Report', 'SOL', 'Branch', 'State', 'District', 'Engineer', 'Status', 'Submitted', 'Locked'];
  const qtyCols = [];
  acts.filter((a) => a.billable !== false).forEach((a) => (a.appliesTo || ['BRANCH']).forEach((ar) => { head.push(`${a.code} ${a.short || a.name} ${ar === 'ATM' ? 'ATM' : 'B'} (${a.uom})`); qtyCols.push(a.code + '|' + ar); }));
  const h = ws.addRow(head); h.font = { bold: true }; h.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE2E8F0' } };
  const db = require('../db');
  for (const r of rows) {
    const qa = await db('report_activities').where({ reportId: r.id }).select('activityCode', 'workArea', 'actualQty');
    const m = Object.fromEntries(qa.map((x) => [x.activityCode + '|' + x.workArea, x.actualQty]));
    ws.addRow([r.reportNo, r.solId, r.branchName, r.state, r.district, r.engineerName, r.status, r.submittedAt ? ist(r.submittedAt) : '', r.lockedAt ? ist(r.lockedAt) : '', ...qtyCols.map((k) => (m[k] === undefined ? '' : m[k]))]);
  }
  ws.columns.forEach((c) => { c.width = 14; });
  ws.views = [{ state: 'frozen', xSplit: 3, ySplit: 1 }];
  return wb.xlsx.writeBuffer();
}

async function misExcel(dash) {
  const wb = new ExcelJS.Workbook();
  const s1 = wb.addWorksheet('KPIs');
  [['Branches allocated', dash.branches], ['Completed', dash.completed], ['In progress', dash.inProgress], ['Not started', dash.notStarted], ['Awaiting approval', dash.awaitingApproval], ['Flagged', dash.flagged], ['Verified & locked', dash.verifiedLocked], ['Open tickets', dash.openTickets], ['Overdue tickets', dash.overdueTickets], ['Engineers on site today', `${dash.engineersOnSite}/${dash.engineersTotal}`]].forEach((r) => s1.addRow(r));
  s1.getColumn(1).width = 28; s1.getColumn(2).width = 14;
  const s2 = wb.addWorksheet('State-wise'); s2.addRow(['State', 'Branches', 'Completed', '%', 'Engineers']).font = { bold: true };
  dash.states.forEach((s) => s2.addRow([s.state, s.branches, s.done, s.branches ? Math.round((s.done / s.branches) * 100) : 0, s.engineers]));
  const s3 = wb.addWorksheet('Material vs BOQ'); s3.addRow(['Material', 'UOM', 'Planned (BOQ)', 'Executed', '%']).font = { bold: true };
  dash.materials.forEach((m) => s3.addRow([m.material, m.uom, m.planned, m.executed, m.pct]));
  const s4 = wb.addWorksheet('Engineers'); s4.addRow(['Engineer', 'Sites', 'Done', 'Avg days']).font = { bold: true };
  dash.topEngineers.forEach((t) => s4.addRow([t.name, t.sites, t.done, t.avgDays]));
  [s2, s3, s4].forEach((s) => s.columns.forEach((c) => { c.width = 18; }));
  return wb.xlsx.writeBuffer();
}

module.exports = { reportPdf, utilisationPdf, reportPpt, reportsExcel, misExcel };
