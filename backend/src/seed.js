/* Runs on every start: migrations, activity master v1, first admin. Demo data only with SEED_DEMO=true. */
require('dotenv').config();
const bcrypt = require('bcryptjs');
const db = require('./db');
const ACTS = require('./engine/activities.seed');
const { DEFAULT_LIMITS } = require('./engine/activity');

async function run() {
  await db.migrate.latest();

  for (const a of ACTS) {
    const exists = await db('activity_master').where({ code: a.code }).first();
    if (!exists) {
      const { code, name, inactive, ...config } = a;
      await db('activity_master').insert({ code, version: 1, name, config: JSON.stringify({ name, ...config }), active: !inactive });
    }
  }
  await db('settings').insert({ key: 'limits', value: JSON.stringify(DEFAULT_LIMITS) }).onConflict('key').ignore();

  const email = process.env.ADMIN_EMAIL || 'admin@ptspl.in';
  if (!(await db('users').where({ role: 'ADMIN' }).first())) {
    await db('users').insert({ empId: 'ADM001', name: 'PTSPL Admin', email, role: 'ADMIN', passwordHash: await bcrypt.hash(process.env.ADMIN_PASSWORD || 'Admin@123', 10) });
    console.log('Admin created:', email);
  }

  for (const [name, uom, group] of [['Ramp', 'Sq Ft', 'Ramp'], ['SS 304 Handrail', 'Rft', 'SS 304 Handrail'], ['PU Tactile Strips', 'Sq Ft', 'PU Tactile Strips'], ['PU Tactile Studs', 'Sq Ft', 'PU Tactile Studs'], ['Accessibility Signages', 'Nos', 'Accessibility Signages'], ['Floor Stickers', 'Nos', 'Floor Stickers'], ['Acrylic Boards', 'Nos', 'Acrylic Boards'], ['Braille Set', 'Sets', 'Braille Set'], ['SS Braille Sign', 'Nos', 'SS Braille Sign'], ['Stair Braille', 'Nos', 'Stair Braille'], ['Hearing Loop', 'Nos', 'Hearing Loop']]) {
    await db('materials').insert({ name, uom, group }).onConflict('name').ignore();
  }

  if (process.env.SEED_DEMO === 'true' && !(await db('branches').first())) await demo();
  await oneTimeBranchImports();
  await oneTimeBranchFixes();
  await oneTimeActivityFixes();
  await oneTimeDataFixes();
  await oneTimeChennaiFix();
  await oneTimeFix20251203b();
  await oneTimeReportSerials();
  await oneTimeRenumberSubmitted();
  await oneTimeDropDigitalSignatures();
  await oneTimeClientRates();
  await oneTimeClientRateSets();
  await oneTimeHarmanAdmin();
  await oneTimeAccountsClientLogins();
  await diagMissing();
  await db.destroy();
}

/* One-time branch master loads shipped in backend/data. Each file runs once (flag in settings);
   SOL IDs already in the system are skipped, so nothing is duplicated. */
async function oneTimeBranchImports() {
  const fs = require('fs'); const path = require('path');
  const dir = path.join(__dirname, '..', 'data');
  if (!fs.existsSync(dir)) return;
  const { buildImport } = require('./routes/branches');
  for (const name of fs.readdirSync(dir).filter((f) => /\.csv$/i.test(f)).sort()) {
    const key = 'import:' + name;
    if (await db('settings').where({ key }).first()) continue;
    const r = await buildImport({ originalname: name, mimetype: 'text/csv', buffer: fs.readFileSync(path.join(dir, name)) });
    await db.transaction(async (trx) => {
      for (const v of r.valid) {
        const { boq, ...b } = v;
        const [row] = await trx('branches').insert(b).returning('id');
        if (boq.length) await trx('boq_plans').insert(boq.map((l) => ({ ...l, branchId: row.id })));
      }
      await trx('settings').insert({ key, value: JSON.stringify({ at: new Date().toISOString(), imported: r.valid.length, skipped: r.rejected.length }) });
      await trx('audit_log').insert({ userName: 'system', action: 'Branch import', entity: 'branch', recordId: name, after: JSON.stringify({ imported: r.valid.length, skipped: r.rejected.length }) });
    });
    console.log(`Branch file ${name}: imported ${r.valid.length}, skipped ${r.rejected.length}`, r.rejected.slice(0, 5).map((x) => `${x.solId}: ${x.errors.join(', ')}`));
  }
}

/* One-time corrections to branch rows (each runs once, keyed in settings). */
async function oneTimeBranchFixes() {
  const FIXES = [
    // SOL 1001 was created by hand before the Equitas import, so the import skipped it — align it with the CISBI sheet
    { key: 'fix:branch-1001-cisbi', solId: '1001', set: { name: 'T NAGAR', client: 'Equitas SFB', address: 'Bhaggyam Galleria, Old No.80/ New.No.18 T NAGAR, BAZULLA ROAD', city: 'Thygarayanagar', district: 'Chennai', state: 'Tamil Nadu', pin: '600017', vertical: 'Liability', contacts: 'IFM: Anandha Karthi · ZM: Justin Kumar' } },
  ];
  for (const f of FIXES) {
    if (await db('settings').where({ key: f.key }).first()) continue;
    const before = await db('branches').where({ solId: f.solId }).first();
    if (before) {
      await db('branches').where({ id: before.id }).update({ ...f.set, updatedAt: new Date() });
      await db('audit_log').insert({ userName: 'system', action: 'Branch updated from sheet', entity: 'branch', recordId: String(before.id), before: JSON.stringify(before), after: JSON.stringify(f.set) });
    }
    await db('settings').insert({ key: f.key, value: JSON.stringify({ at: new Date().toISOString(), applied: !!before }) });
    console.log(`Branch fix ${f.key}: ${before ? 'applied to SOL ' + f.solId : 'SOL not found'}`);
  }
}

async function demo() {
  const pw = await bcrypt.hash('Demo@123', 10);
  const users = [
    ['ENG014', 'Harman Kameriya', 'harman@ptspl.in', 'ENGINEER', 'Rajasthan', ['Bundi', 'Kota']],
    ['ENG021', 'Ravi Meena', 'ravi@ptspl.in', 'ENGINEER', 'Rajasthan', ['Jaipur']],
    ['ENG031', 'Suresh Kumar', 'suresh@ptspl.in', 'ENGINEER', 'Tamil Nadu', ['Chennai']],
    ['SUP001', 'Rajasthan Supervisor', 'supervisor@ptspl.in', 'SUPERVISOR', 'Rajasthan', []],
    ['CEN001', 'Central Team', 'central@ptspl.in', 'CENTRAL', null, []],
    ['FIN001', 'Finance', 'finance@ptspl.in', 'FINANCE', null, []],
  ];
  const ids = {};
  for (const [empId, name, email, role, state, districts] of users) {
    const [u] = await db('users').insert({ empId, name, email, role, state, districts, mobile: '98' + String(Math.random()).slice(2, 10), passwordHash: pw }).returning('id');
    ids[empId] = u.id;
  }
  const br = [
    ['16025', 'BUNDI', 'Vinayak Complex, New Dhan Mandi Road, Lanka Gate', 'Bundi', 'Bundi', 'Rajasthan', '323001', 'Liability', ['ATM16025A'], 25.4382, 75.6493, 'ENG014'],
    ['16031', 'KOTA MAIN', 'Gumanpura', 'Kota', 'Kota', 'Rajasthan', '324007', 'Asset', ['ATM16031A', 'ATM16031B'], 25.18, 75.83, 'ENG014'],
    ['16047', 'BUNDI ROAD', 'Bundi Road', 'Kota', 'Bundi', 'Rajasthan', '324001', 'Liability', [], null, null, 'ENG014'],
    ['16044', 'AJMER ROAD', 'Ajmer Road', 'Jaipur', 'Jaipur', 'Rajasthan', '302006', 'Liability', ['ATM16044A'], 26.9, 75.75, 'ENG021'],
    ['16063', 'SAWAI MADHOPUR', 'Main Market', 'Sawai Madhopur', 'S. Madhopur', 'Rajasthan', '322001', 'Liability', ['ATM16063A'], null, null, null],
    ['11208', 'VELACHERY', 'Velachery Main Rd', 'Chennai', 'Chennai', 'Tamil Nadu', '600042', 'Asset', ['ATM11208A'], 12.98, 80.22, 'ENG031'],
  ];
  const boq = { '01': [40, 40], '02': [22, 12], '03': [60, 8], '04': [10, 6], '05': [6, 2], '06': [8], '07': [2], '08': [2], '09': [1], '10': [1], '11': [1], '12': [2, 2], '13': [1], '14': [1], '15': [1] };
  for (const [solId, name, address, city, district, state, pin, vertical, atmIds, lat, lng, eng] of br) {
    const [b] = await db('branches').insert({ solId, name, address, city, district, state, pin, vertical, atmIds, atmCount: atmIds.length, lat, lng, engineerId: eng ? ids[eng] : null }).returning('id');
    for (const [code, [bq, aq]] of Object.entries(boq)) {
      await db('boq_plans').insert({ branchId: b.id, activityCode: code, workArea: 'BRANCH', plannedQty: bq });
      if (aq !== undefined && atmIds.length) await db('boq_plans').insert({ branchId: b.id, activityCode: code, workArea: 'ATM', plannedQty: aq });
    }
    if (eng) await db('schedules').insert({ branchId: b.id, date: new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10), engineerId: ids[eng], priority: 'High', objective: 'Ramp + tactile completion' });
  }
  const rates = [['B-01', 'RCC Ramp', '01', 'Sq Ft', 1450], ['B-02', 'SS 304 Handrail Ø50', '02', 'Rft', 2100], ['B-03', 'PU Tactile Strip', '03', 'Sq Ft', 390], ['B-04', 'PU Tactile Warning Studs', '04', 'Sq Ft', 420], ['B-05', 'Accessibility Signage', '05', 'Nos', 650], ['B-06', 'Floor Directional Sticker', '06', 'Nos', 180], ['B-07', 'Priority Counter Sticker', '07', 'Nos', 180], ['B-08', 'Teller Counter Sticker', '08', 'Nos', 180], ['B-09', 'May I Help You Board', '09', 'Nos', 1200], ['B-10', 'Priority Counter Board', '10', 'Nos', 1200], ['B-11', 'Braille Set of 7', '11', 'Set', 6800], ['B-12', 'SS Braille Handrail Sign', '12', 'Nos', 950], ['B-13', 'Stair Start Braille', '13', 'Nos', 900], ['B-14', 'Stair End Braille', '14', 'Nos', 900], ['B-15', 'Induction Hearing Loop', '15', 'Nos', 18500]];
  for (const [boqCode, item, activityCode, uom, rate] of rates) await db('rate_master').insert({ boqCode, item, activityCode, uom, poNo: 'PO-EQ-2026-114', rate, effectiveFrom: '2026-10-01' });
  await db('vendors').insert([{ name: 'Shree Civil Works', service: 'Ramp civil · Rajasthan', status: 'Active' }, { name: 'Accessa Signs', service: 'Braille & acrylic', status: 'Active' }, { name: 'SteelLine Fabricators', service: 'SS 304 handrail', status: 'Active' }]);
  console.log('Demo data seeded (password Demo@123)');
}

if (require.main === module) run().catch((e) => { console.error(e); process.exit(1); });
module.exports = run;

/* One-time activity master changes asked by the client — each publishes a new version (old reports keep theirs). */
async function oneTimeActivityFixes() {
  const swapOptions = (from, to) => (cfg) => {
    let hit = false;
    const walk = (o) => { if (Array.isArray(o)) o.forEach(walk); else if (o && typeof o === 'object') { if (Array.isArray(o.options) && JSON.stringify(o.options) === JSON.stringify(from)) { o.options = to; hit = true; } Object.values(o).forEach(walk); } };
    walk(cfg); return hit;
  };
  const FIXES = [
    // 03 Tactile strips: counter area is inside the branch — locations are Entrance / Branch / Lift / ATM
    { key: 'fix:act-03-location', code: '03', change: swapOptions(['Entrance', 'Counter', 'ATM'], ['Entrance', 'Branch', 'Lift', 'ATM']), note: 'Installation location: Entrance / Branch / Lift / ATM' },
  ];
  // Client field feedback 1 Dec 2026 — republish these modules from the shipped master (each gets a new version)
  const SYNCS = [
    { key: 'fix:act-feedback-2026-12-01', codes: ['03', '04', '05', '06', '07', '08', '09', '10'],
      note: 'Tactile locations + 3 photo stages; language multi-select; artwork/counter/location fields removed; 06 Floor Stickers retired (07 Priority + 08 Teller cover it)' },
    { key: 'fix:act-feedback-2026-12-02', codes: ['03', '04', '09', '10'],
      note: 'Tactile: Branch work area = Branch and/or Lift with separate quantities, ATM work area = ATM only; boards: dimensions and close-up photo removed' },
    { key: 'fix:act-hearing-lux-2026-12-02', codes: ['15', '16', '17'],
      note: 'Hearing loop: only serial number (make/model same everywhere), always priority counter, 3 photos; Lux: meter make/model optional, measurement location removed' },
    { key: 'fix:act-wheelchair-atm-only-2026-12-02', codes: ['18'], note: 'Wheelchair manoeuvring space: ATM only (removed from branch checklist)' },
    { key: 'fix:act-wheelchair-simple-2026-12-02', codes: ['18'], note: 'Wheelchair space inside ATM: available Yes/No (No needs remarks), width/length optional, one photo' },
    { key: 'fix:act-signages-hearing-2026-12-02', codes: ['05', '15'], note: '05 Signages retired (boards covered by their own modules); hearing loop make/model fixed: Contacta IL-PL20' },
    { key: 'fix:act-braille-lux-2026-12-02b', codes: ['12', '13', '14', '16', '17'], note: '12 now Ramp Braille Signage (SS, 3 or 4 Nos); 12/13/14: material & verification fields removed; lux: remarks only below 350, one photo' },
    { key: 'fix:act-ramp-braille-photos-2026-12-02', codes: ['12'], note: 'Ramp Braille Signage: one "Supporting photos" slot (multiple photos) for Branch and ATM' },
    { key: 'fix:act-ramp-braille-qty-2026-12-03', codes: ['12'], note: 'Ramp Braille Signage: installed quantity typed by engineer (e.g. 3 or 4), same as Stair Start' },
    { key: 'fix:act-optional-braille-hearing-2026-12-03', codes: ['12', '13', '14', '15'], note: 'Ramp/Stair braille: no compulsory fields; hearing loop: installed quantity auto 1 (one machine)' },
    { key: 'fix:act-tactile-legacy-2026-12-03', codes: ['03', '04'], note: 'Tactile entries saved with the old location (Entrance/Counter) count as Branch so their quantities show again' },
    { key: 'fix:act-magnifier-door-braille-2026-12-06', codes: ['19', '21'], note: 'New: 19 Reading Magnifying Glass (1 handed over per branch), 21 Braille Signage for Door Operation (Push / Pull, 1 set = Push + Pull)' },
    { key: 'fix:act-braille-headings-2026-12-02', codes: ['11'],
      note: 'Braille set of 7: Branch Manager, May I Help You?, Cashier, Drinking Water, ATM, Male Toilet, Female Toilet' },
  ];
  for (const SYNC of SYNCS) {
  if (!(await db('settings').where({ key: SYNC.key }).first())) {
    let n = 0;
    for (const a of ACTS.filter((x) => SYNC.codes.includes(x.code))) {
      const cur = await db('activity_master').where({ code: a.code }).orderBy('version', 'desc').first();
      const { code, name, inactive, ...config } = a;
      if (!cur) { // a brand-new activity
        await db('activity_master').insert({ code, version: 1, name, config: JSON.stringify({ name, ...config }), active: !inactive });
        await db('audit_log').insert({ userName: 'system', action: 'Activity added', entity: 'activity', recordId: `${code} v1`, after: JSON.stringify({ note: SYNC.note }) });
        n++; continue;
      }
      await db('activity_master').insert({ code, version: cur.version + 1, name, config: JSON.stringify({ name, ...config }), active: !inactive });
      await db('audit_log').insert({ userName: 'system', action: 'Activity master updated', entity: 'activity', recordId: `${code} v${cur.version + 1}`, after: JSON.stringify({ note: SYNC.note }) });
      n++;
    }
    await db('settings').insert({ key: SYNC.key, value: JSON.stringify({ at: new Date().toISOString(), versions: n }) });
    console.log(`Activity fix ${SYNC.key}: ${n} new versions`);
  }
  }
  for (const f of FIXES) {
    if (await db('settings').where({ key: f.key }).first()) continue;
    const cur = await db('activity_master').where({ code: f.code }).orderBy('version', 'desc').first();
    let applied = false;
    if (cur) {
      const cfg = typeof cur.config === 'string' ? JSON.parse(cur.config) : cur.config;
      if (f.change(cfg)) {
        await db('activity_master').insert({ code: cur.code, version: cur.version + 1, name: cur.name, config: JSON.stringify(cfg), active: cur.active });
        await db('audit_log').insert({ userName: 'system', action: 'Activity master updated', entity: 'activity', recordId: `${cur.code} v${cur.version + 1}`, after: JSON.stringify({ note: f.note }) });
        applied = true;
      }
    }
    await db('settings').insert({ key: f.key, value: JSON.stringify({ at: new Date().toISOString(), applied }) });
    console.log(`Activity fix ${f.key}: ${applied ? 'new version published' : 'nothing to change'}`);
  }
}

/* Stair End rows that were auto-set from Stair Start with the old "Auto-set: same as Module 13" remark: copy Stair Start's own reason + remarks. */
async function oneTimeDataFixes() {
  const key = 'fix:data-stair-end-remarks-2026-12-03';
  if (await db('settings').where({ key }).first()) return;
  const rows = await db('report_activities').where({ activityCode: '14' }).where('remarks', 'like', 'Auto-set%');
  let n = 0;
  for (const r of rows) {
    const s13 = await db('report_activities').where({ reportId: r.reportId, activityCode: '13', workArea: r.workArea }).first();
    await db('report_activities').where({ id: r.id }).update({ reason: s13 ? s13.reason : r.reason, remarks: s13 ? s13.remarks || '' : '' });
    n++;
  }
  await db('settings').insert({ key, value: JSON.stringify({ at: new Date().toISOString(), rows: n }) });
  console.log(`Data fix ${key}: ${n} rows`);
}

/* Equitas mail (3 Dec): Asset branches Mogappair = SOL 1207, Parrys = SOL 1315 (we had them as 1025-A / 1092-A).
   The 20 Chennai branches of that mail go to the engineer who already has most of them (only unassigned ones are filled). */
async function oneTimeChennaiFix() {
  const key = 'fix:data-chennai-20-2026-12-03';
  if (await db('settings').where({ key }).first()) return;
  const log = {};
  for (const [from, to] of [['1025-A', '1207'], ['1092-A', '1315']]) {
    const b = await db('branches').where({ solId: from }).first();
    const clash = await db('branches').where({ solId: to }).first();
    if (b && !clash) { await db('branches').where({ id: b.id }).update({ solId: to, updatedAt: new Date() }); log[from] = to; }
    else log[from] = b ? 'skipped (' + to + ' exists)' : 'not found';
  }
  const sols = ['1207', '1315', '1196', '1208', '1190', '1188', '1189', '1191', '1203', '1310', '1024', '1025', '1161', '1001', '1064', '1003', '1159', '1078', '1092', '1344'];
  const rows = await db('branches').whereIn('solId', sols).select('id', 'solId', 'engineerId');
  const count = {};
  rows.forEach((r) => { if (r.engineerId) count[r.engineerId] = (count[r.engineerId] || 0) + 1; });
  const top = Object.entries(count).sort((a, b) => b[1] - a[1])[0];
  if (top) {
    const free = rows.filter((r) => !r.engineerId).map((r) => r.id);
    if (free.length) await db('branches').whereIn('id', free).update({ engineerId: Number(top[0]), updatedAt: new Date() });
    log.assignedTo = top[0]; log.assigned = rows.filter((r) => !r.engineerId).map((r) => r.solId);
  }
  log.found = rows.length;
  await db('settings').insert({ key, value: JSON.stringify(log) });
  console.log('Data fix ' + key + ': ' + JSON.stringify(log));
}

/* 3 Dec (2): Kovilpatti 1334 is not one of the 20 Chennai branches — unassign it; hearing loop is always 1 machine per branch. */
async function oneTimeFix20251203b() {
  const key = 'fix:data-kovilpatti-hearing-2026-12-03';
  if (await db('settings').where({ key }).first()) return;
  const sols = ['1207', '1315', '1196', '1208', '1190', '1188', '1189', '1191', '1203', '1310', '1024', '1025', '1161', '1001', '1064', '1003', '1159', '1078', '1092', '1344'];
  const k = await db('branches').where({ solId: '1334' }).first();
  const owner = await db('branches').whereIn('solId', sols).whereNotNull('engineerId').groupBy('engineerId').select('engineerId').count('* as n').orderBy('n', 'desc').first();
  let unassigned = false;
  if (k && owner && k.engineerId === owner.engineerId) { await db('branches').where({ id: k.id }).update({ engineerId: null, updatedAt: new Date() }); unassigned = true; }
  const boq = await db('boq_plans').where({ activityCode: '15' }).where('plannedQty', '>', 1).update({ plannedQty: 1 });
  const acts = await db('report_activities').where({ activityCode: '15' }).where('plannedQty', '>', 1)
    .whereIn('reportId', db('reports').whereIn('status', ['DRAFT', 'RETURNED']).select('id')).update({ plannedQty: 1 });
  await db('settings').insert({ key, value: JSON.stringify({ unassigned, boq, acts }) });
  console.log('Data fix ' + key + ': ' + JSON.stringify({ unassigned, boq, acts }));
}

/* 3 Dec (3): report numbers become a running serial from PTSPL-1502-R0, given at first submission.
   Reports never submitted so far get a provisional DRAFT- number so a SOL-based number can't clash with a serial. */
async function oneTimeReportSerials() {
  const key = 'fix:report-serials-2026-12-03';
  if (await db('settings').where({ key }).first()) return;
  const drafts = await db('reports as r').join('branches as b', 'b.id', 'r.branchId').whereNull('r.submittedAt').where('r.revision', 0).where('r.reportNo', 'like', 'PTSPL-%').select('r.id', 'r.reportNo', 'b.solId');
  for (const d of drafts) await db('reports').where({ id: d.id }).update({ reportNo: `DRAFT-${d.solId}-R0` });
  await db('settings').insert({ key: 'report_serial_next', value: JSON.stringify(1502) }).onConflict('key').ignore();
  await db('settings').insert({ key, value: JSON.stringify({ renamedDrafts: drafts.map((d) => d.reportNo) }) });
  console.log('Data fix ' + key + ': ' + drafts.length + ' drafts renamed');
}

/* 4 Dec: reports already submitted before the serial change also move to the running serial, from PTSPL-1502.
   Order = first submission time. A revision chain keeps one serial (…-R0, …-R1). Billing/stock keys follow the new number. */
async function oneTimeRenumberSubmitted() {
  const key = 'fix:renumber-submitted-2026-12-04';
  if (await db('settings').where({ key }).first()) return;
  const rows = await db('reports').where('reportNo', 'not like', 'DRAFT-%').select('id', 'reportNo', 'revision', 'parentReportId', 'submittedAt', 'createdAt');
  const byId = new Map(rows.map((r) => [r.id, r]));
  const root = (r) => { let x = r; const seen = new Set(); while (x.parentReportId && byId.has(x.parentReportId) && !seen.has(x.id)) { seen.add(x.id); x = byId.get(x.parentReportId); } return x; };
  const chains = new Map();
  for (const r of rows) { const k = root(r).id; if (!chains.has(k)) chains.set(k, []); chains.get(k).push(r); }
  const t = (r) => new Date(r.submittedAt || r.createdAt).getTime();
  const ordered = [...chains.values()].sort((a, b) => Math.min(...a.map(t)) - Math.min(...b.map(t)) || Math.min(...a.map((r) => r.id)) - Math.min(...b.map((r) => r.id)));
  const map = []; let n = 1502;
  for (const ch of ordered) { for (const r of ch) map.push({ id: r.id, from: r.reportNo, to: `PTSPL-${n}-R${r.revision}` }); n++; }
  await db.transaction(async (trx) => {
    for (const m of map) await trx('reports').where({ id: m.id }).update({ reportNo: `TMP-${m.id}` });
    for (const m of map) {
      await trx('reports').where({ id: m.id }).update({ reportNo: m.to });
      if (m.from === m.to) continue;
      for (const tb of ['billing_lines', 'stock_txns']) {
        await trx(tb).where('sourceKey', 'like', m.from + '|%').update({ sourceKey: trx.raw('? || substr("sourceKey", ?)', [m.to, m.from.length + 1]) });
      }
      await trx('stock_txns').where({ ref: m.from }).update({ ref: m.to });
    }
    await trx('settings').insert({ key: 'report_serial_next', value: JSON.stringify(n) }).onConflict('key').merge();
    await trx('settings').insert({ key, value: JSON.stringify({ next: n, map: map.map((m) => m.from + ' -> ' + m.to) }) });
  });
  console.log('Data fix ' + key + ': ' + map.map((m) => m.from + '->' + m.to).join(', ') + ' · next ' + n);
}

/* 4 Dec: client — BM digital signature removed permanently (signature is taken by hand on the sheets). Delete the stored ones. */
async function oneTimeDropDigitalSignatures() {
  const key = 'fix:drop-bm-digital-signatures-2026-12-04';
  if (await db('settings').where({ key }).first()) return;
  const fs = require('fs'); const path = require('path');
  const dir = path.resolve(process.env.UPLOAD_DIR || './uploads');
  const rows = await db('photos').where({ kind: 'BM_SIGN' }).select('id', 'filePath', 'reportId');
  for (const r of rows) { try { if (r.filePath) fs.unlinkSync(path.join(dir, r.filePath)); } catch (e) { /* already gone */ } }
  await db('photos').where({ kind: 'BM_SIGN' }).del();
  await db('reports').whereNotNull('bmSignPhotoId').update({ bmSignPhotoId: null });
  await db('settings').insert({ key, value: JSON.stringify({ deleted: rows.length }) });
  console.log('Data fix ' + key + ': ' + rows.length + ' signature images deleted');
}


/* 6 Dec: client's billing rates (Basic Unit Billing Rate). Older rates are switched off, not deleted. */
async function oneTimeClientRates() {
  const key = 'fix:client-rates-2026-12-06';
  if (await db('settings').where({ key }).first()) return;
  const PO = 'Equitas PWD';
  const rows = [
    ['01', 'Accessible MS/RCC Ramp', 'Sq Ft', 1000],
    ['02', 'SS-304 Grade Handrails – 50 mm Dia.', 'Rft', 1625],
    ['15', 'Portable Induction Hearing Loop', 'Unit', 42000],
    ['03', 'Tactile Guidance Tiles / Strips', 'Sq Ft', 234],
    ['04', 'Tactile Warning Indicators', 'Sq Ft', 234],
    ['11', 'Accessibility Braille Signages', 'Set', 1500],
    ['09', 'Acrylic L-Shape Counter Signage – May I Help You', 'Set', 1500],
    ['10', 'Acrylic L-Shape Counter Signage – Priority Counter', 'Set', 1500],
    ['07', 'Vinyl Floor Marking Stickers – Priority Counter', 'Set', 1500],
    ['08', 'Vinyl Floor Marking Stickers – Teller Counter', 'Set', 1500],
    ['12', 'SS 304 Grade Braille Signage for Handrails', 'Set', 1200],
    ['13', 'Acrylic Embossed Braille Signage – Stair Start', 'Set', 1200],
    ['14', 'Acrylic Embossed Braille Signage – Stair End', 'Set', 1200],
    ['CONT', 'Contingency & Installation Charges', 'Fixed', 17000],
  ];
  await db.transaction(async (trx) => {
    await trx('rate_master').where({ active: true }).update({ active: false });
    for (const [code, item, uom, rate] of rows) await trx('rate_master').insert({ boqCode: code === 'CONT' ? 'B-CONT' : 'B-' + code, item, activityCode: code, uom, poNo: PO, rate, effectiveFrom: '2026-11-01', active: true });
    await trx('settings').insert({ key, value: JSON.stringify({ rates: rows.length }) });
  });
  console.log('Data fix ' + key + ': ' + rows.length + ' rates loaded');
}

/* 6 Dec (2): client confirmed sets — L-shape boards (May I Help You + Priority/Senior Citizen) = 1 set, floor stickers
   (May I Help You + Teller) = 1 set, stair braille (start + end) = 1 set, ramp braille (start + end) = 1 set;
   + magnifying glass ₹1,100 per piece, door Push/Pull braille ₹1,200 per set. Contingency stays once per site. */
async function oneTimeClientRateSets() {
  const key = 'fix:client-rate-sets-2026-12-06';
  if (await db('settings').where({ key }).first()) return;
  const PO = 'Equitas PWD';
  const rows = [
    ['07+08', 'Vinyl Floor Marking Stickers (set: May I Help You + Teller counter)', 'Set', 1500],
    ['09+10', 'Acrylic L-Shape Counter Signages (set: May I Help You + Priority / Senior Citizen)', 'Set', 1500],
    ['13+14', 'Acrylic Embossed Braille Signage (set: Stair Start + Stair End)', 'Set', 1200],
    ['12', 'SS 304 Braille Signage for Handrails (set: Ramp Start + Ramp End)', 'Set', 1200],
    ['11', 'Accessibility Braille Signages (set of 7)', 'Set', 1500],
    ['19', 'Reading Magnifying Glass', 'Piece', 1100],
    ['21', 'Braille Signage for Door Operation (set: Push + Pull)', 'Set', 1200],
  ];
  await db.transaction(async (trx) => {
    await trx('rate_master').where({ active: true }).whereIn('activityCode', ['07', '08', '09', '10', '11', '12', '13', '14', '19', '21']).update({ active: false });
    for (const [code, item, uom, rate] of rows) await trx('rate_master').insert({ boqCode: 'S-' + code, item, activityCode: code, uom, poNo: PO, rate, effectiveFrom: '2026-11-01', active: true });
    await trx('settings').insert({ key, value: JSON.stringify({ rates: rows.length }) });
  });
  console.log('Data fix ' + key + ': ' + rows.length + ' set rates loaded');
}


/* 8 Dec: separate Admin login for Harman (so it never logs out the client's admin — one device per ID) */
async function oneTimeHarmanAdmin() {
  const key = 'fix:harman-admin-2026-12-08';
  if (await db('settings').where({ key }).first()) return;
  const exists = await db('users').whereRaw('lower(email) = ?', ['harman.admin@ptspl.in']).orWhere({ empId: 'ADM-HARMAN' }).first();
  if (!exists) await db('users').insert({ empId: 'ADM-HARMAN', name: 'Harman (Admin)', email: 'harman.admin@ptspl.in', role: 'ADMIN', passwordHash: '$2b$10$Zt4GzQtQeiSeTX7LVRDMaeUJv1x8koTiDkNk7uRimVtNsK02AEZKe' });
  await db('settings').insert({ key, value: JSON.stringify({ created: !exists }) });
  console.log('Data fix ' + key + ': ' + (exists ? 'already there' : 'admin user ADM-HARMAN created'));
}

/* 11 Dec: separate logins for the Accounts Team and the Client (bank) */
async function oneTimeAccountsClientLogins() {
  const key = 'fix:accounts-client-logins-2026-12-11';
  if (await db('settings').where({ key }).first()) return;
  const mk = [['ACC001', 'Accounts Team', 'accounts@ptspl.in', 'FINANCE', '$2b$10$7Y7HP3KRL4RaBN3mpwUu9enYsKNoz3vQMIXOVjVh/NTQBUBAjQ1mS'], ['CLIENT001', 'Equitas Client', 'client@ptspl.in', 'CLIENT', '$2b$10$UlNfZg4GSe6kOR5HlTz3g.i9R0BMVQdkrdisR7wVYXoIdGhutfh0q']];
  const made = [];
  for (const [empId, name, email, role, passwordHash] of mk) {
    const ex = await db('users').whereRaw('lower(email) = ?', [email]).orWhere({ empId }).first();
    if (!ex) { await db('users').insert({ empId, name, email, role, passwordHash }); made.push(empId); }
  }
  await db('settings').insert({ key, value: JSON.stringify({ made }) });
  console.log('Data fix ' + key + ': created ' + (made.join(', ') || 'none'));
}

/* TEMP read-only diagnostic (21 Dec): MINT (1196) & ASHOK NAGAR 2ND AVENUE (1190) reported missing */
async function diagMissing() {
  try {
    const L = (...a) => console.log('DIAG21', ...a.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))));
    const br = await db('branches').where((w) => w.whereIn('solId', ['1190', '1196']).orWhereRaw('"name" ilike ?', ['%mint%']).orWhereRaw('"name" ilike ?', ['%ashok nagar%']));
    L('branches', br.map((b) => ({ id: b.id, sol: b.solId, name: b.name, state: b.state, eng: b.engineerId, upd: b.updatedAt })));
    const rep = await db('reports as r').join('branches as b', 'b.id', 'r.branchId').whereIn('b.solId', ['1190', '1196', '1003']).select('r.id', 'b.solId', 'r.reportNo', 'r.status', 'r.engineerId', 'r.updatedAt');
    L('reports', rep);
    const engs = await db('users').whereIn('id', [...new Set(br.map((b) => b.engineerId).concat(rep.map((r) => r.engineerId)).filter(Boolean))]).select('id', 'name', 'empId', 'active');
    L('engineers', engs);
    const au = await db('audit_log').where((w) => w.whereRaw('"before"::text ~ ?', ['"(1190|1196)"']).orWhereRaw('"after"::text ~ ?', ['"(1190|1196)"']).orWhereRaw('"recordId" ~ ?', ['(^|,)(' + br.map((b) => b.id).join('|') + ')(,|$)'])).orderBy('id', 'desc').limit(30).select('id', 'at', 'userName', 'action', 'recordId', 'after');
    L('audit', au.map((a) => ({ ...a, after: a.after && String(a.after).slice(0, 200) })));
    const w = await db('audit_log').where({ action: 'Sites withdrawn from engineer' }).orderBy('id').select('id', 'at', 'userName', 'recordId', 'before');
    for (const a of w) {
      const ids = String(a.recordId).split(',').map(Number);
      const now = await db('branches as b').leftJoin('users as u', 'u.id', 'b.engineerId').whereIn('b.id', ids).select('b.id', 'b.solId', 'b.name', 'u.name as eng');
      const bef = (Array.isArray(a.before) ? a.before : []);
      const names = await db('users').whereIn('id', [...new Set(bef.map((x) => x.engineerId).filter(Boolean))]).select('id', 'name');
      L('withdraw', { id: a.id, at: a.at, by: a.userName, n: ids.length, before: bef.map((x) => (names.find((u) => u.id === x.engineerId) || {}).name || x.engineerId), now: now.map((b) => b.solId + ' ' + b.name + ' -> ' + (b.eng || 'UNASSIGNED')) });
    }
    const asg = await db('audit_log').where({ action: 'Sites assigned' }).where('at', '>', '2026-12-11').orderBy('id').select('id', 'at', 'userName', 'recordId', 'after');
    L('assigned-after-11dec', asg.map((a) => ({ id: a.id, at: a.at, by: a.userName, rec: a.recordId, after: a.after })));
    const del = await db('audit_log').whereIn('action', ['Branches bulk deleted', 'Branch deleted']).orderBy('id', 'desc').limit(10).select('id', 'at', 'userName', 'recordId', 'before');
    L('deletes', del.map((d) => ({ ...d, has: /\"(1190|1196)\"/.test(JSON.stringify(d.before)), before: undefined })));
  } catch (e) { console.log('DIAG21 error', e.message); }
}
