/* End-to-end workflow test against a running API with SEED_DEMO data.
   Usage: API=http://localhost:4000/api node test/e2e.js */
const sharp = require('sharp');
const assert = require('assert');
const API = process.env.API || 'http://localhost:4000/api';

async function call(token, method, path, body, raw) {
  const r = await fetch(API + path, { method, headers: { ...(token ? { Authorization: 'Bearer ' + token } : {}), ...(body && !(body instanceof FormData) ? { 'Content-Type': 'application/json' } : {}) }, body: body ? (body instanceof FormData ? body : JSON.stringify(body)) : undefined });
  if (raw) return r;
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { const e = new Error(`${method} ${path} → ${r.status} ${j.error}`); e.status = r.status; e.body = j; throw e; }
  return j;
}
const login = async (l) => (await call(null, 'POST', '/auth/login', { login: l, password: l === 'admin@ptspl.in' ? 'Admin@123' : 'Demo@123' })).token;

(async () => {
  const img = await sharp({ create: { width: 800, height: 600, channels: 3, background: '#88a' } }).jpeg().toBuffer();
  const eng = await login('ENG014');
  const branches = await call(eng, 'GET', '/branches');
  assert(branches.every((b) => b.engineerName === 'Harman Kameriya'), 'engineer scope');
  const bundi = branches.find((b) => b.solId === '16025');
  const ci = await call(eng, 'POST', '/attendance/checkin', { branchId: bundi.id, lat: 25.4383, lng: 75.6494, accuracy: 8, clientId: 'ci-1' });
  console.log('check-in distance', ci.distanceM, 'm, in range', ci.withinRange);

  const rep = await call(eng, 'POST', '/reports', { branchId: bundi.id, workArea: 'BOTH', clientId: 'rep-1' });
  const again = await call(eng, 'POST', '/reports', { branchId: bundi.id, clientId: 'rep-1' });
  assert.equal(rep.id, again.id, 'idempotent report create');
  const acts = (await call(eng, 'GET', '/activities')).activities;

  const up = async (code, area, key, stage, rid = rep.id) => {
    const fd = new FormData();
    fd.append('file', new Blob([img], { type: 'image/jpeg' }), 'p.jpg');
    Object.entries({ reportId: rid, activityCode: code, workArea: area, photoKey: key, stage, lat: 25.4382, lng: 75.6493, accuracy: 6, address: 'Bundi, Rajasthan 323001', clientId: `${rid}-${code}-${area}-${key}` }).forEach(([k, v]) => fd.append(k, v));
    return call(eng, 'POST', '/photos', fd);
  };

  // Fill every applicable activity
  const sample = {
    '01': { ramp_required: true, existing_ramp: false, ramp_feasible: true, ramp_type: 'RCC', landlord: 'Available', client_approval: 'Approved', run_ft: 10, width_ft: 4, rise_in: 10, landing: true, antiskid: true },
    '02': { hr_required: true, hr_existing: false, location: 'Both', left_ft: 10, right_ft: 10, add_ft: 3.5, dia_mm: 50, height_mm: 850, ss304_ok: true, fixing_ok: true, finish_ok: true },
    '03': { location: ['Branch'], strip_len_mm: 300, strip_wid_mm: 300, full_strips: 60 },
    '05': { signs: [{ type: 'Accessible entrance', qty: 2 }, { type: 'Accessible toilet', qty: 1 }, { type: 'Wheelchair route', qty: 3 }], language: 'English', artwork: true },
    '06': { direction: 'Entrance → priority counter', installed: 8 }, '07': { installed: 2, placement: true }, '08': { installed: 2, placement: true },
    '10': { identified: true, installed: 1, placement: true },
    '11': { braille: Array(7).fill({ required: true, installed: true }) },
    '12': { ramp: true, installed: 4, placement: true },
    '15': { make: 'Contacta', model: 'IL-PL20', serial: 'CTPL20884102', counter: 'Teller', installed: 1, power: true, tested: true, result: 'Pass' },
    '16': { identified: true, meter: 'Lutron LX-101', reading: 372 }, '17': { identified: true, meter: 'Lutron LX-101', reading: 318 },
    '18': { accessible: true, width_mm: 1500, length_mm: 1500 },
    '19': { handed: true, receivedBy: 'Branch Manager' },
    '21': { location: 'Main door', installed: 1 },
  };
  const areas = ['BRANCH', 'ATM'];
  for (const a of acts) {
    for (const area of areas) {
      if (!a.appliesTo.includes(area)) continue;
      let body;
      if (a.code === '04') body = { status: 'NOT_STARTED' };
      else if (a.code === '09') body = { status: 'EXISTING', reason: 'Existing board in good condition' };
      else if (a.code === '13' || a.code === '14') body = { applicable: false, status: 'NOT_APPLICABLE', reason: 'No staircase at this branch' };
      else if (area === 'ATM' && !['01', '02', '03', '12', '18'].includes(a.code)) body = { applicable: false, status: 'NOT_APPLICABLE', reason: 'Not required at this site' };
      else body = { status: 'COMPLETED', values: sample[a.code] || {} };
      if (a.code === '17') body.remarks = 'Tube light faulty — reported to branch';
      if (body.status === 'COMPLETED') for (const p of a.photos) await up(a.code, area, p.key, p.stage);
      else if (body.status !== 'NOT_STARTED') await up(a.code, area, 'support', 'PRE');
      const r = await call(eng, 'PUT', `/reports/${rep.id}/activities/${a.code}/${area}`, body);
      if (r.issues.some((i) => i.level === 'error')) console.log('  ', a.code, area, r.issues.map((i) => i.msg));
    }
  }
  const full = await call(eng, 'GET', `/reports/${rep.id}`);
  const ramp = full.activities.find((x) => x.activityCode === '01' && x.workArea === 'BRANCH');
  assert.equal(ramp.actualQty, 40); assert.equal(ramp.computed.gradient, 12);
  const deviation = full.activities.find((x) => x.activityCode === '02' && x.workArea === 'BRANCH');
  console.log('handrail', deviation.actualQty, 'Rft (planned 22) — remarks issue expected');
  console.log('validation issues:', full.validation.issues.map((i) => `${i.activityCode} ${i.workArea}: ${i.msg}`));

  // submit must fail
  await assert.rejects(call(eng, 'POST', `/reports/${rep.id}/submit`), (e) => e.status === 422);
  // fix deviations with remarks
  for (const x of full.activities.filter((y) => y.status === 'COMPLETED' && y.plannedQty && Math.abs(y.actualQty - y.plannedQty) > 0.001)) {
    await call(eng, 'PUT', `/reports/${rep.id}/activities/${x.activityCode}/${x.workArea}`, { status: x.status, values: x.values, remarks: `Actual ${x.actualQty} vs planned ${x.plannedQty} — site dimension` });
  }
  await call(eng, 'POST', `/reports/${rep.id}/exceptions`, { activityCode: '04', workArea: 'BRANCH', reason: 'Material delay, install by 05 Dec', installBy: '2026-12-05' });
  await call(eng, 'POST', `/reports/${rep.id}/exceptions`, { activityCode: '04', workArea: 'ATM', reason: 'Material delay', installBy: '2026-12-05' });
  await call(eng, 'PUT', `/reports/${rep.id}`, { bm: { name: 'S. Gupta', empNo: 'EQ77812', mobile: '9800000000', remarks: 'Work done satisfactorily. Studs pending.' }, bmAcknowledge: true, siteStatus: 'Completed with exceptions' });
  const sig = new FormData(); sig.append('file', new Blob([img], { type: 'image/jpeg' }), 's.jpg'); sig.append('reportId', rep.id); sig.append('kind', 'BM_SIGN');
  await call(eng, 'POST', '/photos', sig);
  const sheet = new FormData(); sheet.append('file', new Blob([img], { type: 'image/jpeg' }), 'sheet.jpg'); sheet.append('reportId', rep.id); sheet.append('kind', 'SIGNED_SHEET'); sheet.append('label', 'Material Utilisation sheet signed + stamped'); sheet.append('stamped', 'true');
  await call(eng, 'POST', '/photos', sheet);
  const v = await call(eng, 'POST', `/reports/${rep.id}/validate`);
  console.log('after fixes:', v.ok, v.issues.map((i) => `${i.activityCode} ${i.workArea}: ${i.msg}`), 'flags', v.flags.length);
  const sub = await call(eng, 'POST', `/reports/${rep.id}/submit`);
  assert.equal(sub.status, 'SUBMITTED');
  await assert.rejects(call(eng, 'PUT', `/reports/${rep.id}/activities/01/BRANCH`, { status: 'WIP' }), (e) => e.status === 409);

  const sup = await login('supervisor@ptspl.in');
  await assert.rejects(call(sup, 'POST', `/reports/${rep.id}/approve`), (e) => e.status === 409); // pending exceptions
  const fr = await call(sup, 'GET', `/reports/${rep.id}`);
  for (const x of fr.exceptions) await call(sup, 'POST', `/exceptions/${x.id}/decide`, { decision: 'ALLOWED', remark: 'Allowed — bill only executed qty, revisit 05 Dec', followUpDate: '2026-12-05' });
  await call(sup, 'POST', `/reports/${rep.id}/approve`, { remark: 'OK' });

  // billing is Admin-only (client, 6 Dec) — finance is refused
  const fin0 = await login('finance@ptspl.in');
  await assert.rejects(call(fin0, 'POST', '/billing/preview', {}), (e) => e.status === 403);
  let fin = await login('admin@ptspl.in');
  const pre0 = await call(fin, 'POST', '/billing/preview', {});
  assert.equal(pre0.lines.length, 0, 'unlocked not billable');

  const cen = await login('central@ptspl.in');
  await assert.rejects(call(eng, 'POST', `/reports/${rep.id}/verify`, {}), (e) => e.status === 403);
  await call(cen, 'POST', `/reports/${rep.id}/verify`, { qtyMatch: true, signPresent: true, idMatch: true, remark: 'Verified OK' });

  const pre = await call(fin, 'POST', '/billing/preview', { state: 'Rajasthan' });
  console.log('billing lines', pre.lines.length, 'total ₹', pre.total, pre.checks);
  const run = await call(fin, 'POST', '/billing/runs', { state: 'Rajasthan' });
  const pre2 = await call(fin, 'POST', '/billing/preview', { state: 'Rajasthan' });
  assert.equal(pre2.lines.length, 0, 'no duplicate billing');

  // authorised revision: studs installed later → only delta billed
  // one device per ID: a second login logs the first one out
  const admin = await login('admin@ptspl.in');
  await assert.rejects(call(fin, 'GET', '/auth/me'), (e) => e.status === 401 && e.body && e.body.code === 'SESSION_REPLACED');
  const admin2 = await call(null, 'POST', '/auth/login', { login: 'admin@ptspl.in', password: 'Admin@123', client: 'web' });
  await call(admin, 'GET', '/auth/me'); // web login does not log out the app login
  void admin2; fin = admin;
  const r1 = await call(sup, 'POST', `/reports/${rep.id}/revise`, { reason: 'Exception closed — studs installed' });
  console.log('revision', r1.reportNo, r1.status);
  for (const k of ['p1','p2','p3','p4']) await up('04', 'BRANCH', k, 'POST', r1.id);
  const studs = await call(eng, 'PUT', `/reports/${r1.id}/activities/04/BRANCH`, { status: 'COMPLETED', values: { location: ['Branch'], tile_len_mm: 300, tile_wid_mm: 300, tiles: 6, studs_per_tile: 36, q_location: true, q_fixed: true, q_surface: true }, remarks: 'Installed after exception' }).catch((e) => e.body);
  console.log('studs qty on R1', studs.qty, studs.issues);
  await call(eng, 'PUT', `/reports/${r1.id}`, { bmAcknowledge: true });
  const s2 = new FormData(); s2.append('file', new Blob([img], { type: 'image/jpeg' }), 'sheet.jpg'); s2.append('reportId', r1.id); s2.append('kind', 'SIGNED_SHEET'); s2.append('stamped', 'true');
  await call(eng, 'POST', '/photos', s2);
  const ex = (await call(eng, 'GET', `/reports/${r1.id}`));
  await call(eng, 'POST', `/reports/${r1.id}/exceptions`, { activityCode: '04', workArea: 'ATM', reason: 'ATM studs pending' });
  await call(eng, 'POST', `/reports/${r1.id}/submit`);
  const fr1 = await call(sup, 'GET', `/reports/${r1.id}`);
  for (const x of fr1.exceptions.filter((y) => y.decision === 'PENDING')) await call(sup, 'POST', `/exceptions/${x.id}/decide`, { decision: 'ALLOWED', remark: 'ok' });
  await call(sup, 'POST', `/reports/${r1.id}/approve`, {});
  await call(cen, 'POST', `/reports/${r1.id}/verify`, { qtyMatch: true, signPresent: true, idMatch: true, remark: 'R1 verified' });
  const pre3 = await call(fin, 'POST', '/billing/preview', { state: 'Rajasthan' });
  console.log('R1 delta lines', pre3.lines.map((l) => `${l.item} ${l.workArea} ${l.qty}`));
  assert.equal(pre3.lines.length, 1);

  const pdf = await call(admin, 'GET', `/reports/${rep.id}/pdf`, null, true);
  const ppt = await call(admin, 'GET', `/reports/${rep.id}/ppt`, null, true);
  const xl = await call(admin, 'GET', `/billing/runs/${run.id}/excel`, null, true);
  require('fs').writeFileSync('/tmp/test_report.pdf', Buffer.from(await pdf.arrayBuffer()));
  require('fs').writeFileSync('/tmp/test_report.pptx', Buffer.from(await ppt.arrayBuffer()));
  console.log('exports', pdf.status, ppt.status, xl.status);
  const dash = await call(admin, 'GET', '/dashboard');
  console.log('dashboard', { branches: dash.branches, completed: dash.completed, locked: dash.verifiedLocked, onSite: dash.engineersOnSite });
  const auditRows = await call(admin, 'GET', '/audit?limit=5');
  console.log('audit last', auditRows.map((a) => a.action));
  console.log('ALL OK');
})().catch((e) => { console.error('FAIL', e.message, e.body || ''); process.exit(1); });
