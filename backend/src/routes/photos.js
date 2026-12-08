const router = require('express').Router();
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const sharp = require('sharp');
const db = require('../db');
const { wrap, auth, fail, audit, scopeBranches } = require('../lib/core');
const R = require('../services/reports');

const UPLOAD_DIR = path.resolve(process.env.UPLOAD_DIR || './uploads');
fs.mkdirSync(UPLOAD_DIR, { recursive: true });
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 25 * 1024 * 1024 } });

const esc = (s) => String(s || '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const istStamp = (d) => {
  const x = new Date(new Date(d).getTime() + 5.5 * 3600e3);
  const p = (n) => String(n).padStart(2, '0');
  return `${p(x.getUTCDate())}/${p(x.getUTCMonth() + 1)}/${x.getUTCFullYear()} ${p(x.getUTCHours())}:${p(x.getUTCMinutes())}:${p(x.getUTCSeconds())}`;
};

/** Burn the GPS camera overlay (address, lat/long, accuracy, time, SOL, stage) into the photo. */
async function stamp(buffer, meta) {
  const img = sharp(buffer, { failOn: 'none' }).rotate().resize({ width: 1600, height: 1600, fit: 'inside', withoutEnlargement: true });
  const { data, info } = await img.jpeg({ quality: 82 }).toBuffer({ resolveWithObject: true });
  if (meta.lat === undefined || meta.lat === null || meta.lat === '') return data;
  const W = info.width; const H = info.height;
  const fs1 = Math.max(16, Math.round(W / 45));
  const boxH = fs1 * 4.6;
  const lines = [
    meta.address || '',
    `Lat ${Number(meta.lat).toFixed(4)}°  Long ${Number(meta.lng).toFixed(4)}°${meta.accuracy ? ' · ' + Math.round(meta.accuracy) + 'm' : ''}`,
    `${istStamp(meta.takenAt || Date.now())}${meta.solId ? ' · SOL ' + meta.solId : ''}`,
  ];
  const stageColor = { PRE: '#2563eb', WIP: '#d97706', POST: '#16a34a' }[meta.stage] || '#475569';
  const svg = `<svg width="${W}" height="${H}" xmlns="http://www.w3.org/2000/svg">
    <rect x="0" y="${H - boxH}" width="${W}" height="${boxH}" fill="black" fill-opacity="0.55"/>
    ${lines.map((l, i) => `<text x="${fs1 * 0.8}" y="${H - boxH + fs1 * (1.3 + i * 1.25)}" font-family="DejaVu Sans, Arial, sans-serif" font-size="${i === 0 ? fs1 * 1.05 : fs1}" font-weight="${i === 0 ? 700 : 400}" fill="white">${esc(l)}</text>`).join('')}
    ${meta.stage ? `<rect x="${W - fs1 * 5}" y="${fs1 * 0.6}" rx="${fs1 * 0.3}" width="${fs1 * 4.4}" height="${fs1 * 1.6}" fill="${stageColor}"/>
    <text x="${W - fs1 * 2.8}" y="${fs1 * 1.75}" text-anchor="middle" font-family="DejaVu Sans, Arial, sans-serif" font-size="${fs1}" font-weight="700" fill="white">${esc(meta.stage)}</text>` : ''}
  </svg>`;
  return sharp(data).composite([{ input: Buffer.from(svg), top: 0, left: 0 }]).jpeg({ quality: 82 }).toBuffer();
}

router.post('/photos', auth, upload.single('file'), wrap(async (req, res) => {
  if (!req.file) fail(400, 'No file uploaded');
  const b = req.body || {};
  if (b.clientId) {
    const dup = await db('photos').where({ clientId: b.clientId }).first();
    if (dup) return res.json(dup); // idempotent offline re-sync
  }
  const kind = b.kind || 'ACTIVITY';
  // client 4 Dec: BM digital signature removed for good (signature is taken manually on the sheet). Older apps may still send one — drop it.
  if (kind === 'BM_SIGN') return res.json({ id: -1, kind, discarded: true });
  let report = null; let branch = null;
  if (b.reportId) {
    report = await R.adoptReport(await db('reports').where({ id: b.reportId }).first(), req.user);
    if (!report) fail(404, 'Report not found');
    branch = await db('branches').where({ id: report.branchId }).first();
    if (['ACTIVITY', 'BM_SIGN', 'SIGNED_SHEET'].includes(kind)) R.assertEditable(report, req.user.role === 'ENGINEER' ? req.user : { ...req.user, role: 'ADMIN' });
  }
  const isPdf = /pdf/i.test(req.file.mimetype) || /\.pdf$/i.test(req.file.originalname);
  let buf = req.file.buffer; let mime = req.file.mimetype || 'image/jpeg'; let ext = '.jpg';
  if (isPdf) { mime = 'application/pdf'; ext = '.pdf'; }
  else if (kind === 'BM_SIGN') { buf = await sharp(buf).png().toBuffer(); mime = 'image/png'; ext = '.png'; }
  else {
    buf = b.stamped === 'true' ? await sharp(buf).rotate().jpeg({ quality: 82 }).toBuffer()
      : await stamp(buf, { lat: b.lat, lng: b.lng, accuracy: b.accuracy, address: b.address, takenAt: b.takenAt, stage: b.stage, solId: branch && branch.solId });
    mime = 'image/jpeg';
  }
  const d = new Date();
  const rel = path.join(String(d.getFullYear()), String(d.getMonth() + 1).padStart(2, '0'), `${Date.now()}-${Math.random().toString(36).slice(2, 8)}${ext}`);
  fs.mkdirSync(path.dirname(path.join(UPLOAD_DIR, rel)), { recursive: true });
  fs.writeFileSync(path.join(UPLOAD_DIR, rel), buf);

  const row = {
    clientId: b.clientId || null, kind, reportId: report ? report.id : null,
    activityCode: b.activityCode || null, workArea: b.workArea || null, photoKey: b.photoKey || null,
    stage: b.stage || null, label: b.label || null, filePath: rel, mime, size: buf.length,
    lat: b.lat ? Number(b.lat) : null, lng: b.lng ? Number(b.lng) : null, accuracy: b.accuracy ? Number(b.accuracy) : null,
    address: b.address || null, takenAt: b.takenAt ? new Date(b.takenAt) : new Date(), uploadedById: req.user.id,
    refType: b.refType || null, refId: b.refId ? Number(b.refId) : null,
  };
  // one photo per required slot: a retake replaces the previous one
  if (report && kind === 'ACTIVITY' && row.photoKey && String(b.append) !== 'true') {
    const old = await db('photos').where({ reportId: report.id, kind, activityCode: row.activityCode, workArea: row.workArea, photoKey: row.photoKey });
    if (old.length) await db('photos').whereIn('id', old.map((o) => o.id)).del();
  }
  if (report && kind === 'BM_SIGN') await db('photos').where({ reportId: report.id, kind }).del();
  const [saved] = await db('photos').insert(row).returning('*');
  if (report && kind === 'BM_SIGN') await db('reports').where({ id: report.id }).update({ bmSignPhotoId: saved.id });
  if (report) await db('reports').where({ id: report.id }).update({ updatedAt: new Date() }); // phones refresh reports whose updatedAt moved
  if (report) await audit(req, 'Photo uploaded', 'report', report.reportNo, null, { kind, activity: row.activityCode, area: row.workArea, key: row.photoKey });
  res.json(saved);
}));

router.delete('/photos/:id', auth, wrap(async (req, res) => {
  const p = await db('photos').where({ id: req.params.id }).first();
  if (!p) fail(404, 'Photo not found');
  if (p.reportId) R.assertEditable(await R.adoptReport(await db('reports').where({ id: p.reportId }).first(), req.user), req.user);
  await db('photos').where({ id: p.id }).del();
  if (p.reportId) await db('reports').where({ id: p.reportId }).update({ updatedAt: new Date() });
  await audit(req, 'Photo deleted', 'photo', p.id, p);
  res.json({ ok: true });
}));

router.get('/photos/:id/file', auth, wrap(async (req, res) => {
  const p = await db('photos').where({ id: req.params.id }).first();
  if (!p) fail(404, 'Photo not found');
  const file = path.join(UPLOAD_DIR, p.filePath);
  if (!fs.existsSync(file)) fail(404, 'File missing on server');
  res.setHeader('Content-Type', p.mime);
  res.setHeader('Cache-Control', 'private, max-age=86400');
  if (req.query.w && p.mime.startsWith('image/')) {
    return sharp(file).resize({ width: Math.min(800, Number(req.query.w) || 400) }).jpeg({ quality: 70 }).pipe(res);
  }
  fs.createReadStream(file).pipe(res);
}));

// Photo gallery — search SOL / activity / stage
router.get('/gallery', auth, wrap(async (req, res) => {
  const q = db('photos as p').join('reports as r', 'r.id', 'p.reportId').join('branches as b', 'b.id', 'r.branchId')
    .select('p.id', 'p.kind', 'p.activityCode', 'p.workArea', 'p.photoKey', 'p.stage', 'p.label', 'p.takenAt', 'p.lat', 'p.lng', 'p.mime', 'b.solId', 'b.name as branchName', 'r.reportNo')
    .orderBy('p.id', 'desc').limit(Math.min(Number(req.query.limit) || 120, 500));
  scopeBranches(q, req.user);
  if (req.query.sol) q.whereILike('b.solId', `%${req.query.sol}%`);
  if (req.query.activity) q.where('p.activityCode', req.query.activity);
  if (req.query.stage) q.where('p.stage', req.query.stage);
  if (req.query.kind) q.where('p.kind', req.query.kind);
  res.json(await q);
}));

module.exports = router;
module.exports.UPLOAD_DIR = UPLOAD_DIR;
module.exports.stamp = stamp;
