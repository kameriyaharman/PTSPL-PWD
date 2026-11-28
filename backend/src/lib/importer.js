/* Shared CSV / Excel reader for bulk imports. Header names are matched case-insensitively. */
const ExcelJS = require('exceljs');

function splitCsvLine(l) {
  const out = []; let cur = ''; let q = false;
  for (let i = 0; i < l.length; i++) {
    const c = l[i];
    if (c === '"') { if (q && l[i + 1] === '"') { cur += '"'; i++; } else q = !q; }
    else if (c === ',' && !q) { out.push(cur); cur = ''; }
    else cur += c;
  }
  out.push(cur);
  return out.map((s) => s.trim());
}

async function parseFile(file) {
  const rows = [];
  if (/\.csv$/i.test(file.originalname) || /csv|text\/plain/.test(file.mimetype || '')) {
    const text = file.buffer.toString('utf8').replace(/^﻿/, '');
    const lines = text.split(/\r?\n/).filter((l) => l.trim());
    if (!lines.length) return rows;
    const head = splitCsvLine(lines[0]);
    lines.slice(1).forEach((l) => { const v = splitCsvLine(l); const o = {}; head.forEach((h, i) => { o[h] = v[i] === undefined ? '' : v[i]; }); rows.push(o); });
  } else {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(file.buffer);
    const ws = wb.worksheets[0];
    const head = [];
    ws.getRow(1).eachCell({ includeEmpty: true }, (c, i) => { head[i] = c.text; });
    ws.eachRow((r, n) => {
      if (n === 1) return;
      const o = {};
      head.forEach((h, i) => { if (h) { const c = r.getCell(i); o[h] = c.text !== undefined ? String(c.text).trim() : c.value; } });
      rows.push(o);
    });
  }
  return rows;
}

/** Map a row's headers onto field keys using { 'header name': 'key' } (lower-case headers). */
function mapRow(row, map) {
  const o = {};
  Object.entries(row).forEach(([h, v]) => {
    const k = map[String(h || '').trim().toLowerCase()];
    if (k) o[k] = v === undefined || v === null ? '' : String(v).trim();
  });
  return o;
}

function toCsv(rows) {
  const esc = (v) => { const s = v === undefined || v === null ? '' : String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  return '﻿' + rows.map((r) => r.map(esc).join(',')).join('\r\n') + '\r\n';
}

const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s || '');

module.exports = { parseFile, mapRow, toCsv, isDate, splitCsvLine };
