/* Module 22 — Consolidated PDF (approved page order), PowerPoint and Excel exports. */
const fs = require('fs');
const path = require('path');
const PDFDocument = require('pdfkit');
const { PDFDocument: PdfLib } = require('pdf-lib');
const PptxGenJS = require('pptxgenjs');
const ExcelJS = require('exceljs');
const sharp = require('sharp');
const E = require('../engine/activity');
const X = require('../engine/expr');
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
  try { return await sharp(fileOf(p)).resize({ width: w, withoutEnlargement: true }).flatten({ background: '#ffffff' }).jpeg({ quality: 72 }).toBuffer(); } catch (e) { return null; }
}
function fmtVal(f, v, computed) {
  if (f.type === 'formula') { const c = computed[f.key]; return f.display === 'ratio' ? E.gradientLabel(c) : c === undefined ? '—' : String(c) + (f.unit ? ' ' + f.unit : ''); }
  if (v === undefined || v === null || v === '') return '—';
  if (f.type === 'yesno') return v === true || v === 'yes' ? 'Yes' : 'No';
  if (Array.isArray(v) && f.type === 'multiselect') return v.join(', ') || '—';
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

// ---------------- PDF — Site-wise Execution & Completion Report (PTSPL house format) ----------------
const LOGO = path.join(__dirname, '../../assets/ptspl-logo.png');
const ADDRESS = '1502, Kamdhenu 23 West, Plot No. A10/2 & A/11, MIDC, Khairane, Navi Mumbai – 400709';
const EMAIL = 'Email: info@ptspl.net';
const ORANGE = '#e8912d'; const LINE = '#d6dde6'; const LABEL_BG = '#eef2f7'; const INK = '#0f172a'; const BLUE = '#1d5fa8';
const STATUS_PILL = { COMPLETED: ['#dcfce7', '#166534'], WIP: ['#fef3c7', '#92400e'], NOT_STARTED: ['#f1f5f9', '#475569'], EXISTING: ['#dbeafe', '#1e40af'], NOT_FEASIBLE: ['#fee2e2', '#991b1b'], NOT_APPLICABLE: ['#f1f5f9', '#475569'] };
const REPORT_STATUS = { DRAFT: 'Draft', SUBMITTED: 'Submitted', RETURNED: 'Returned', APPROVED: 'Approved', VERIFIED_LOCKED: 'Verified & Locked', BILLED: 'Billed', SUPERSEDED: 'Superseded' };

async function reportPdf(reportId) {
  const { full, cons } = await gather(reportId);
  const { report, branch, engineer, photos, exceptions } = full;
  const latest = await M.latestActivities();
  const limits = await M.getLimits();
  const { byVersion } = await R.configsFor(full.activities);

  // every active activity for the reported work areas — saved ones with their data, the rest shown as pending
  const items = [];
  for (const area of R.areasFor(report, branch)) {
    for (const c of latest.filter((x) => (x.active !== false || full.activities.some((y) => y.activityCode === x.code && y.workArea === area)) && (x.appliesTo || ['BRANCH']).includes(area))) {
      const a = full.activities.find((x) => x.activityCode === c.code && x.workArea === area);
      const conf = a ? byVersion[a.activityCode + '@' + a.activityVersion] || c : c;
      const entry = a ? R.entryFrom(a, photos) : { status: 'NOT_STARTED', values: {}, photos: [] };
      let res; try { res = E.compute(conf, entry, limits); } catch (e) { res = { status: entry.status, qty: 0, computed: {}, checks: [], rowResults: {} }; }
      items.push({ a: a || { activityCode: c.code, workArea: area, values: {}, plannedQty: null, status: 'NOT_STARTED' }, conf, res, area });
    }
  }

  const doc = new PDFDocument({ size: 'A4', margins: { top: 36, bottom: 46, left: 36, right: 36 }, bufferPages: true, info: { Title: 'PTSPL | Site Execution & Completion Report ' + report.reportNo } });
  if (HAS_FONT) { doc.registerFont('R', FONT); doc.registerFont('B', FONT_B); } else { doc.registerFont('R', 'Helvetica'); doc.registerFont('B', 'Helvetica-Bold'); }
  const chunks = []; doc.on('data', (c) => chunks.push(c));
  const done = new Promise((r) => doc.on('end', r));
  const L = 36; const W = doc.page.width - 72; const BOTTOM = doc.page.height - 50;
  const ensure = (h) => { if (doc.y + h > BOTTOM) { doc.addPage(); doc.y = 36; } };
  const txt = (v) => (v === undefined || v === null || v === '' ? '—' : String(v));

  // ---- header (logo + company) and title band
  const top = 30;
  if (fs.existsSync(LOGO)) { try { doc.image(LOGO, L, top, { fit: [230, 66] }); } catch (e) { /* ignore */ } }
  else doc.font('B').fontSize(17).fillColor(NAVY).text(COMPANY, L, top + 14, { width: 300 });
  doc.font('B').fontSize(8).fillColor(NAVY).text(COMPANY, L + W - 220, top + 14, { width: 220, align: 'right' });
  doc.font('R').fontSize(7.2).fillColor(GREY).text(ADDRESS, L + W - 220, doc.y + 2, { width: 220, align: 'right' });
  doc.text(EMAIL, L + W - 220, doc.y + 1, { width: 220, align: 'right' });
  let y = Math.max(doc.y, top + 66) + 8;
  doc.moveTo(L, y).lineTo(L + W, y).lineWidth(1.5).strokeColor(BLUE).stroke(); doc.lineWidth(1);
  y += 12;
  doc.rect(L, y, W, 56).fill(NAVY); doc.rect(L, y, 5, 56).fill(ORANGE);
  doc.font('B').fontSize(12.5).fillColor('#fff').text('SITE-WISE EXECUTION & COMPLETION REPORT', L + 18, y + 14, { width: W - 150 });
  doc.font('R').fontSize(7.5).fillColor('#c7d2e0').text(`${String(branch.client || 'Equitas Small Finance Bank').toUpperCase()} · ACCESSIBILITY INFRASTRUCTURE PROJECT`, L + 18, y + 35, { width: W - 190, characterSpacing: 0.3 });
  doc.font('B').fontSize(7).fillColor(ORANGE).text('REPORT ID', L + W - 170, y + 10, { width: 158, align: 'right', characterSpacing: 0.5 });
  doc.font('B').fontSize(9).fillColor('#fff').text(report.reportNo, L + W - 170, y + 21, { width: 158, align: 'right' });
  doc.font('R').fontSize(7.5).fillColor('#c7d2e0').text(ist(report.inspectionDate || report.createdAt), L + W - 170, y + 35, { width: 158, align: 'right' });
  doc.y = y + 74; doc.x = L;

  // ---- building blocks
  const section = (t) => {
    ensure(40);
    doc.font('B').fontSize(10.5).fillColor(INK).text(t.toUpperCase(), L, doc.y, { characterSpacing: 0.4 });
    const yy = doc.y + 3; doc.moveTo(L, yy).lineTo(L + W, yy).lineWidth(1.5).strokeColor(ORANGE).stroke(); doc.lineWidth(1);
    doc.y = yy + 8;
  };
  // label | value table like the reference (shaded label column, light borders)
  const kv = (pairs, x0 = L, w = W, lw = 0.36) => {
    const wl = w * lw; const wv = w - wl;
    pairs.forEach(([k, v]) => {
      doc.font('R').fontSize(8.5);
      const h = Math.max(doc.heightOfString(txt(v), { width: wv - 14 }), doc.font('B').heightOfString(String(k), { width: wl - 14 })) + 12;
      ensure(h);
      const yy = doc.y;
      doc.rect(x0, yy, wl, h).fill(LABEL_BG);
      doc.rect(x0, yy, w, h).lineWidth(0.6).strokeColor(LINE).stroke();
      doc.moveTo(x0 + wl, yy).lineTo(x0 + wl, yy + h).strokeColor(LINE).stroke();
      doc.font('B').fontSize(8.5).fillColor(INK).text(String(k), x0 + 7, yy + 6, { width: wl - 14 });
      doc.font('R').fontSize(8.5).fillColor(INK).text(txt(v), x0 + wl + 7, yy + 6, { width: wv - 14 });
      doc.y = yy + h;
    });
    doc.x = L; doc.y += 8; doc.lineWidth(1);
  };
  const grid = (cols, rows, size = 7.8) => {
    const ws = cols.map((c) => c.w * W);
    const head = () => { ensure(22); const yy = doc.y; doc.rect(L, yy, W, 17).fill(NAVY); let x = L; doc.font('B').fontSize(size).fillColor('#fff'); cols.forEach((c, i) => { doc.text(c.t, x + 4, yy + 5, { width: ws[i] - 8 }); x += ws[i]; }); doc.y = yy + 17; };
    head();
    rows.forEach((r, ri) => {
      doc.font('R').fontSize(size);
      const h = Math.max(...r.map((c, i) => doc.heightOfString(txt(c), { width: ws[i] - 8 }))) + 8;
      if (doc.y + h > BOTTOM) { doc.addPage(); doc.y = 36; head(); }
      const yy = doc.y; let x = L;
      if (ri % 2) doc.rect(L, yy, W, h).fill('#f8fafc');
      doc.rect(L, yy, W, h).lineWidth(0.5).strokeColor(LINE).stroke();
      doc.fillColor(INK).font('R').fontSize(size);
      r.forEach((c, i) => { doc.text(txt(c), x + 4, yy + 4, { width: ws[i] - 8 }); x += ws[i]; });
      doc.y = yy + h;
    });
    doc.x = L; doc.y += 10;
  };
  // photo card: image or "PHOTO NOT UPLOADED" placeholder, caption underneath (2 cards per row)
  const CW = (W - 14) / 2; const IH = 150;
  async function photoCards(slots) {
    for (let i = 0; i < slots.length; i += 2) {
      const pair = slots.slice(i, i + 2);
      ensure(IH + 62);
      const y0 = doc.y; let rowH = 0;
      for (let j = 0; j < pair.length; j++) {
        const s = pair[j]; const x = L + j * (CW + 14);
        doc.font('B').fontSize(8.5).fillColor(BLUE).text(s.label, x, y0, { width: CW });
        const iy = doc.y + 4;
        const buf = s.photo && s.photo.mime && s.photo.mime.startsWith('image/') ? await thumb(s.photo, 900) : null;
        doc.rect(x, iy, CW, IH).fill(buf ? '#fff' : '#f3f5f8');
        if (buf) { try { doc.image(buf, x + 4, iy + 4, { fit: [CW - 8, IH - 8], align: 'center', valign: 'center' }); } catch (e) { /* ignore */ } }
        else {
          doc.font('B').fontSize(9).fillColor('#b91c1c').text('PHOTO NOT UPLOADED', x, iy + IH / 2 - 14, { width: CW, align: 'center' });
          doc.font('R').fontSize(7.5).fillColor('#b91c1c').text('Evidence capture location reserved', x, iy + IH / 2 + 2, { width: CW, align: 'center' });
        }
        const cap = buf ? [s.photo.address, s.photo.takenAt ? ist(s.photo.takenAt) : null, s.photo.lat ? `${Number(s.photo.lat).toFixed(5)}, ${Number(s.photo.lng).toFixed(5)}` : null].filter(Boolean).join(' · ') || s.label : `${s.label} · Pending`;
        const capH = doc.font('R').fontSize(7).heightOfString(cap, { width: CW - 12 }) + 10;
        doc.rect(x, iy + IH, CW, capH).fill('#f8fafc');
        doc.rect(x, iy, CW, IH + capH).lineWidth(0.6).strokeColor(LINE).stroke();
        doc.font('R').fontSize(7).fillColor(GREY).text(cap, x + 6, iy + IH + 5, { width: CW - 12 });
        rowH = Math.max(rowH, iy + IH + capH - y0);
      }
      doc.y = y0 + rowH + 12; doc.x = L;
    }
  }

  // ---- 1. Site & inspection details
  section('Site & Inspection Details');
  const pending = items.filter((x) => ['NOT_STARTED', 'WIP'].includes(x.res.status));
  kv([
    ['Branch', branch.name], ['SOL ID', branch.solId], ['Branch Address', [branch.address, branch.pin].filter(Boolean).join(', ')],
    ['City / District / State', [branch.city, branch.district, branch.state].filter(Boolean).join(' / ')],
    ['ATM ID(s)', (branch.atmIds || []).join(', ') || (['ATM', 'BOTH'].includes(report.workArea) ? '—' : 'No ATM')], /* 8 Dec: ATM selected without an ID is not "No ATM" */ ['Work Area Reported', { BRANCH: 'Branch', ATM: 'ATM', BOTH: 'Branch + ATM' }[report.workArea] || report.workArea],
    ['Site Supervisor / Engineer', engineer ? `${engineer.name} (${engineer.empId})` : '—'], ['Vendor', report.vendor || 'Premium Tech Solutions Pvt. Ltd.'],
    ['Inspection Date', ist(report.inspectionDate || report.createdAt)], ['Report Status', REPORT_STATUS[report.status] || report.status],
  ]);

  // ---- 2. Activity summary
  section('Activity-wise Completion Summary');
  grid([{ t: '#', w: 0.06 }, { t: 'Activity', w: 0.34 }, { t: 'Area', w: 0.09 }, { t: 'Status', w: 0.15 }, { t: 'Planned', w: 0.1 }, { t: 'Actual', w: 0.1 }, { t: 'UOM', w: 0.16 }],
    items.map(({ a, conf, res, area }) => [a.activityCode, conf.name, area === 'ATM' ? 'ATM' : 'Branch', E.STATUS_LABEL[res.status], a.plannedQty ?? '—', conf.billable === false ? '—' : res.qty, conf.uom]));

  // ---- 3. Activity-wise execution with photographs
  for (const { a, conf, res, area } of items) {
    ensure(120);
    doc.y += 4;
    const yy = doc.y;
    doc.rect(L, yy, W, 26).fill('#f6f8fb'); doc.rect(L, yy, 4, 26).fill(ORANGE);
    doc.font('B').fontSize(9).fillColor(ORANGE).text(a.activityCode, L + 12, yy + 8, { width: 24 });
    doc.font('B').fontSize(11).fillColor(NAVY).text(`${area === 'ATM' ? 'ATM – ' : ''}${conf.name}`, L + 40, yy + 7, { width: W - 160 });
    const [bg, fg] = STATUS_PILL[res.status] || STATUS_PILL.NOT_STARTED;
    const label = E.STATUS_LABEL[res.status] || res.status;
    doc.roundedRect(L + W - 108, yy + 6, 100, 14, 7).fill(bg);
    doc.font('B').fontSize(7.5).fillColor(fg).text(label, L + W - 108, yy + 9.5, { width: 100, align: 'center' });
    doc.y = yy + 34; doc.x = L;

    const pairs = [];
    const nonExec = E.NON_EXEC.includes(res.status) || a.applicable === false;
    const shownF = (f) => { if (!f.showIf) return true; try { return !!X.evaluate(f.showIf, res.vars || {}); } catch (e) { return true; } };
    if (!nonExec) E.allFields(conf).filter(shownF).forEach((f) => { if (f.type !== 'rows' && !(f.type === 'formula' && res.status === 'NOT_STARTED')) { const v = fmtVal(f, (a.values || {})[f.key], res.computed || {}); if (v !== '—' || a.status !== 'NOT_STARTED') pairs.push([f.label, v]); } });
    if (conf.billable !== false && res.status !== 'NOT_STARTED') pairs.push(['Installed Quantity', `${res.qty} ${conf.uom}` + (a.plannedQty !== null && a.plannedQty !== undefined ? `  (planned ${a.plannedQty})` : '')]);
    if (a.reason) pairs.push(['Reason', a.reason]);
    if (a.remarks) pairs.push(['Remarks', a.remarks]);
    (res.status === 'NOT_STARTED' ? [] : res.checks || []).filter((c) => c.relevant && !c.pass).forEach((c) => pairs.push(['Flag: ' + c.label, c.message]));
    if (pairs.length) kv(pairs, L + 10, W - 20, 0.38);
    E.allFields(conf).filter((f) => !nonExec && shownF(f) && f.type === 'rows' && Array.isArray((a.values || {})[f.key]) && a.values[f.key].length).forEach((f) => {
      const rows = a.values[f.key]; const n = (f.rowFields || []).length || 1;
      grid([...(f.rowFields || []).map((rf) => ({ t: rf.label, w: 0.8 / n })), { t: f.rowResult ? 'Result' : 'Value', w: 0.2 }],
        rows.map((r, i) => [...f.rowFields.map((rf) => (rf.type === 'yesno' ? (r[rf.key] ? 'Yes' : 'No') : r[rf.key])), f.rowResult ? f.rowResult[(res.rowResults[f.key] || [])[i]] : E.round((res.rowResults[f.key] || [])[i] || 0, 2)]));
    });

    const mine = photos.filter((p) => p.kind === 'ACTIVITY' && p.activityCode === a.activityCode && p.workArea === area);
    let slots;
    if (nonExec) { const sp = mine.find((p) => p.photoKey === 'support') || mine[0]; slots = res.status === 'NOT_APPLICABLE' && !sp ? [] : [{ label: 'Supporting GPS photograph', photo: sp }]; }
    else {
      slots = [];
      (conf.photos || []).forEach((s) => { const lbl = s.label; /* client 3 Dec: no (Before)/(During)/(After) or – 1/2/3 in captions */ const got = mine.filter((p) => p.photoKey === s.key); if (got.length) got.forEach((p) => slots.push({ label: lbl, photo: p })); else if (s.required !== false) slots.push({ label: lbl, photo: null }); });
      mine.filter((p) => !(conf.photos || []).some((s) => s.key === p.photoKey)).forEach((p) => slots.push({ label: p.label || 'Additional photograph', photo: p }));
    }
    await photoCards(slots);
  }

  // ---- 4. Material utilisation (signed by BM)
  doc.addPage(); doc.y = 36;
  section('Material Utilisation & Actual Measurement Sheet');
  grid([{ t: 'Item', w: 0.24 }, { t: 'B/ATM', w: 0.08 }, { t: 'UOM', w: 0.08 }, { t: 'Measurement', w: 0.22 }, { t: 'Qty', w: 0.08 }, { t: 'Status', w: 0.12 }, { t: 'Reason / Remarks', w: 0.18 }],
    cons.lines.filter((l) => l.billable).map((l) => [l.item, l.workArea === 'ATM' ? 'ATM' : 'B', l.uom, l.measure, l.qty, l.exec, [l.reason, l.remarks].filter(Boolean).join(' · ')]));
  if (cons.materials.length) grid([{ t: 'Material', w: 0.4 }, { t: 'UOM', w: 0.12 }, { t: 'Branch', w: 0.16 }, { t: 'ATM', w: 0.16 }, { t: 'Total', w: 0.16 }], cons.materials.map((m) => [m.material, m.uom, m.BRANCH, m.ATM || '—', m.total]));

  // ---- 5. Branch Manager acknowledgement
  section('Branch Manager Acknowledgement');
  const bm = report.bm || {};
  kv([
    ['Branch Manager Name', bm.name], ['Employee ID', bm.empNo], ['Mobile Number', bm.mobile], ['SOL ID', branch.solId],
    ['Overall Site Status', report.siteStatus || (pending.length ? 'Work pending' : 'Completed')],
    ['Overall Remarks / Pending Work', [bm.remarks, report.remarks, pending.length ? 'Pending: ' + pending.map((x) => `${x.a.activityCode} ${x.conf.short || x.conf.name}${x.area === 'ATM' ? ' (ATM)' : ''}`).join(', ') : null].filter(Boolean).join('\n')],
  ]);
  // client 3 Dec: no digital signature; 6 Dec: hand sign-off block with every field compulsory
  ensure(200); signoffBlock(doc, L, W); 

  // ---- 6. Approval trail
  section('Approval & Verification');
  kv([['Submitted', ist(report.submittedAt)], ['Supervisor Decision', report.approvedAt ? 'Approved ' + ist(report.approvedAt) : report.status === 'RETURNED' ? 'Returned' : 'Pending'], ['Supervisor Remark', report.supervisorRemark],
    ['Exceptions', exceptions.map((x) => `${x.activityCode} ${x.workArea}: ${x.decision} — ${x.remark || x.reason}`).join('\n') || 'None'],
    ['Central Verification', report.lockedAt ? 'Verified & locked ' + ist(report.lockedAt) : 'Pending'], ['Verifier Remark', report.verifierRemark]]);

  // ---- 7. Signed sheets (images here, PDFs appended)
  const sheets = photos.filter((p) => p.kind === 'SIGNED_SHEET');
  for (const s of sheets.filter((x) => x.mime.startsWith('image/'))) {
    const buf = await thumb(s, 1400);
    if (buf) { doc.addPage(); doc.y = 36; section(s.label || 'Signed & stamped sheet'); doc.image(buf, L, doc.y, { fit: [W, BOTTOM - doc.y - 10], align: 'center' }); }
  }

  // footer on every page
  const range = doc.bufferedPageRange();
  for (let i = 0; i < range.count; i++) {
    doc.switchToPage(i);
    doc.page.margins.bottom = 0; // footer sits below the content area — don't let pdfkit add pages
    const fy = doc.page.height - 34;
    doc.moveTo(L, fy - 6).lineTo(L + W, fy - 6).lineWidth(0.6).strokeColor(LINE).stroke();
    doc.font('R').fontSize(6.8).fillColor(GREY).text(`${COMPANY} · CONFIDENTIAL PROJECT RECORD`, L, fy, { width: W / 2, lineBreak: false });
    doc.text(`${report.reportNo} · Page ${i + 1} of ${range.count} · ${branch.client || 'Equitas'} Accessibility Infrastructure`, L + W / 2, fy, { width: W / 2, align: 'right', lineBreak: false });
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

/* client 6 Dec: hand sign-off block — every field compulsory, report not considered if any is missing */
const SIGN_FIELDS = ['Signature', 'Name', 'Employee Number', 'Mobile Number', 'Date'];
function signoffBlock(doc, x, w, title = 'Branch Manager Sign-off (to be filled by hand)') {
  const rowH = 26; const h = 22 + SIGN_FIELDS.length * rowH + 26;
  if (doc.y + h > doc.page.height - 50) { doc.addPage(); doc.y = 40; }
  const y0 = doc.y; const sealW = Math.min(150, w * 0.3); const lw = w - sealW - 14;
  doc.rect(x, y0, w, h).lineWidth(0.8).strokeColor('#94a3b8').stroke();
  doc.font('B').fontSize(9).fillColor('#0f2a4a').text(title, x + 10, y0 + 8, { width: w - 20 });
  SIGN_FIELDS.forEach((f, i) => {
    const y = y0 + 24 + i * rowH;
    doc.font('B').fontSize(9).fillColor('#0f172a').text(f + ' :', x + 10, y + 8, { width: 105 });
    doc.moveTo(x + 118, y + 19).lineTo(x + lw, y + 19).lineWidth(0.6).strokeColor('#64748b').stroke();
  });
  const sx = x + w - sealW - 10; const sy = y0 + 26; const sh = SIGN_FIELDS.length * rowH - 6;
  doc.rect(sx, sy, sealW, sh).dash(3, { space: 3 }).strokeColor('#94a3b8').stroke().undash();
  doc.font('B').fontSize(9).fillColor('#64748b').text('Branch Seal :', sx, sy + sh / 2 - 5, { width: sealW, align: 'center' });
  doc.font('B').fontSize(8.5).fillColor('#b91c1c').text('Compulsory — if any of the above is missing, the report will not be considered.', x + 10, y0 + h - 18, { width: w - 20 });
  doc.x = x; doc.y = y0 + h + 10;
}
function ackBlock(doc, text) {
  if (doc.y + 90 > doc.page.height - 50) doc.addPage();
  doc.moveDown(1).font('R').fontSize(9.5).fillColor('#0f172a').text(text);
  doc.moveDown(0.8);
  signoffBlock(doc, 40, doc.page.width - 80);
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
  const brand = () => { if (fs.existsSync(LOGO)) { try { doc.image(LOGO, 40, 30, { fit: [170, 48] }); } catch (e) { /* ignore */ } } doc.moveTo(40, 84).lineTo(40 + W, 84).lineWidth(1).strokeColor('#1d5fa8').stroke(); doc.x = 40; doc.y = 94; };
  brand();
  doc.font('B').fontSize(12).fillColor(NAVY).text('MATERIAL UTILISATION & ACTUAL MEASUREMENT SHEET', { align: 'center' });
  doc.font('R').fontSize(9).fillColor('#0f172a').text(`SOL ${branch.solId} · ${branch.name} · ${{ BRANCH: 'Branch', ATM: 'ATM', BOTH: 'Branch + ATM' }[report.workArea] || report.workArea}${(branch.atmIds || []).length ? ' · ATM ID: ' + branch.atmIds.join(', ') : ''} · ${report.reportNo} · Rev ${report.revision}`, { align: 'center' });
  doc.moveDown(0.8);
  utilTable(doc, table, cons);
  ackBlock(doc, 'I acknowledge the above measurements & completion.');
  doc.addPage(); brand();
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
  const title = (s, t, sub) => { s.addShape(pptx.ShapeType.rect, { x: 0, y: 0, w: 13.33, h: 0.8, fill: { color: '0F2A4A' } }); s.addText(t, { x: 0.4, y: 0.12, w: 10, h: 0.56, fontSize: 20, bold: true, color: 'FFFFFF' }); s.addText(sub || `SOL ${branch.solId} · ${branch.name}`, { x: 7.0, y: 0.12, w: 4.2, h: 0.56, fontSize: 11, color: 'CBD5E1', align: 'right' }); if (fs.existsSync(LOGO)) { s.addShape(pptx.ShapeType.rect, { x: 11.35, y: 0.1, w: 1.85, h: 0.6, fill: { color: 'FFFFFF' } }); s.addImage({ path: LOGO, x: 11.4, y: 0.13, w: 1.75, h: 0.5 }); } };
  let s = pptx.addSlide();
  s.background = { color: '0F2A4A' };
  if (fs.existsSync(LOGO)) { s.addShape(pptx.ShapeType.roundRect, { x: 3.9, y: 0.55, w: 5.5, h: 1.75, fill: { color: 'FFFFFF' }, rectRadius: 0.12 }); s.addImage({ path: LOGO, x: 4.1, y: 0.68, w: 5.1, h: 1.45 }); }
  else s.addText(COMPANY, { x: 0.5, y: 1.6, w: 12.3, h: 0.6, fontSize: 22, bold: true, color: 'FFFFFF', align: 'center' });
  s.addText('PWD Accessibility — Consolidated Branch & ATM Report', { x: 0.5, y: 2.6, w: 12.3, h: 0.5, fontSize: 18, color: 'CBD5E1', align: 'center' });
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
      s.addText(`${shown[i].label || ''}`, { x: 0.4 + i * 4.2, y: 4.05, w: 4.0, h: 0.35, fontSize: 10, color: '475569' });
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
    `Compliance flags: ${acts.reduce((n, x) => n + x.res.checks.filter((c) => c.relevant && !c.pass).length, 0)}`, `Supervisor: ${report.approvedAt ? 'Approved ' + ist(report.approvedAt) : 'Pending'}`, `Central verification: ${report.lockedAt ? 'Locked ' + ist(report.lockedAt) : 'Pending'}`].join('\n'),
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

module.exports = { reportPdf, utilisationPdf, reportPpt, reportsExcel, misExcel, thumb, fileOf };
