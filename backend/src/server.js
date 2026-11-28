require('dotenv').config();
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const morgan = require('morgan');
const { HttpError } = require('./lib/core');

const app = express();
app.set('trust proxy', 1);
app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));
const origins = (process.env.CORS_ORIGINS || '*').split(',').map((s) => s.trim());
app.use(cors({ origin: origins.includes('*') ? true : origins }));
app.use(express.json({ limit: '5mb' }));
app.use(morgan(process.env.NODE_ENV === 'production' ? 'tiny' : 'dev'));

app.get('/', (req, res) => res.json({ app: 'PTSPL PWD Accessibility ERP API', ok: true }));
app.get('/health', async (req, res) => {
  try { await require('./db').raw('select 1'); res.json({ ok: true }); } catch (e) { res.status(500).json({ ok: false }); }
});

const api = express.Router();
api.use(require('./routes/users'));
api.use(require('./routes/branches'));
api.use(require('./routes/imports'));
api.use(require('./routes/photos'));
api.use(require('./routes/exports'));
api.use(require('./routes/reports'));
api.use(require('./routes/ops'));
api.use(require('./routes/billing'));
api.use(require('./routes/admin'));
app.use('/api', api);

app.use((req, res) => res.status(404).json({ error: 'Not found' }));
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  if (err instanceof HttpError) return res.status(err.status).json({ error: err.message, ...(err.extra || {}) });
  if (err.code === '23505') return res.status(409).json({ error: 'Duplicate record — ' + (err.detail || 'already exists') });
  if (err.type === 'entity.too.large' || err.code === 'LIMIT_FILE_SIZE') return res.status(413).json({ error: 'File too large' });
  console.error(err);
  res.status(500).json({ error: 'Server error — ' + err.message });
});

const PORT = process.env.PORT || 4000;
if (require.main === module) app.listen(PORT, () => console.log('PTSPL API on :' + PORT));
module.exports = app;
