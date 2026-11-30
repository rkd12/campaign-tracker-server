require('dotenv').config();
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const express = require('express');
const multer = require('multer');
const { init, q, one, DB_NAME, cfg } = require('./db');

const PORT = process.env.PORT || 3000;
const UPLOAD_DIR = process.env.UPLOAD_DIR || path.join(__dirname, 'uploads');
const APP_PASSWORD = process.env.APP_PASSWORD || '';   // optional shared team password
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const app = express();
app.use(express.json({ limit: '200kb' }));

/* ---------- optional password (HTTP Basic auth, any username) ---------- */
if (APP_PASSWORD) {
  app.use((req, res, next) => {
    const [type, b64] = (req.headers.authorization || '').split(' ');
    if (type === 'Basic' && b64) {
      const pass = Buffer.from(b64, 'base64').toString().split(':').slice(1).join(':');
      const a = Buffer.from(pass), b = Buffer.from(APP_PASSWORD);
      if (a.length === b.length && crypto.timingSafeEqual(a, b)) return next();
    }
    res.set('WWW-Authenticate', 'Basic realm="Campaign Tracker"').status(401).send('Password required');
  });
}

/* ---------- static ---------- */
app.use(express.static(path.join(__dirname, 'public')));
app.use('/uploads', express.static(UPLOAD_DIR, { maxAge: '30d', immutable: true }));
app.get('/vendor/pptxgen.bundle.js', (req, res) =>
  res.sendFile(require.resolve('pptxgenjs/dist/pptxgen.bundle.js')));

/* ---------- helpers ---------- */
const isoDate = s => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(Date.parse(s + 'T00:00:00Z'));
const str = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const bad = (res, msg, code = 400) => res.status(code).json({ error: msg });
const removeFile = name => { if (name) fs.unlink(path.join(UPLOAD_DIR, path.basename(name)), () => {}); };
const wrap = fn => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
const siteRow = id => one('SELECT * FROM sites WHERE id = ?', [id]);

/* ---------- full state (the page polls this) ---------- */
app.get('/api/state', wrap(async (req, res) => {
  const employees = await q('SELECT id, name, sort_order AS `order` FROM employees ORDER BY sort_order, name');
  const campaigns = await q('SELECT id, employee_id AS employeeId, name, client, created_at AS createdAt FROM campaigns ORDER BY created_at');
  const sites = await q(`
    SELECT s.id, s.campaign_id AS campaignId, c.employee_id AS employeeId, s.name, s.location,
           s.start_date AS startDate, s.end_date AS endDate, s.exec_photo AS execPhoto, s.exec_at AS execAt
    FROM sites s JOIN campaigns c ON c.id = s.campaign_id`);
  const mon = await q('SELECT site_id, visit_date, photo, uploaded_at FROM monitoring_photos');
  const byId = new Map(sites.map(s => [s.id, Object.assign(s, { execAt: s.execAt == null ? null : Number(s.execAt), monitoring: {} })]));
  for (const m of mon) { const s = byId.get(m.site_id); if (s) s.monitoring[m.visit_date] = { photo: m.photo, at: Number(m.uploaded_at) }; }
  campaigns.forEach(c => { c.createdAt = Number(c.createdAt); });
  res.json({ employees, campaigns, sites, serverTime: Date.now() });
}));

/* ---------- employees ---------- */
app.post('/api/employees', wrap(async (req, res) => {
  const name = str(req.body.name, 60);
  if (!name) return bad(res, 'Enter a name.');
  const { m } = await one('SELECT COALESCE(MAX(sort_order),0) AS m FROM employees');
  const r = await q('INSERT INTO employees (name, sort_order) VALUES (?, ?)', [name, m + 1]);
  res.status(201).json({ id: r.insertId });
}));
app.patch('/api/employees/:id', wrap(async (req, res) => {
  const name = str(req.body.name, 60);
  if (!name) return bad(res, 'Enter a name.');
  const r = await q('UPDATE employees SET name = ? WHERE id = ?', [name, req.params.id]);
  if (!r.affectedRows) return bad(res, 'Employee not found.', 404);
  res.json({ ok: true });
}));
app.delete('/api/employees/:id', wrap(async (req, res) => {
  const { n } = await one('SELECT COUNT(*) AS n FROM campaigns WHERE employee_id = ?', [req.params.id]);
  if (n) return bad(res, 'Move or delete this employee\'s campaigns first.', 409);
  await q('DELETE FROM employees WHERE id = ?', [req.params.id]);
  res.json({ ok: true });
}));

/* ---------- campaigns ---------- */
async function campaignBody(b) {
  const name = str(b.name, 100), client = str(b.client, 80), employeeId = Number(b.employeeId);
  if (!name) return { error: 'Enter a campaign name.' };
  if (!(await one('SELECT 1 AS ok FROM employees WHERE id = ?', [employeeId]))) return { error: 'Choose an employee.' };
  return { name, client, employeeId };
}
app.post('/api/campaigns', wrap(async (req, res) => {
  const c = await campaignBody(req.body); if (c.error) return bad(res, c.error);
  const r = await q('INSERT INTO campaigns (employee_id, name, client, created_at) VALUES (?, ?, ?, ?)', [c.employeeId, c.name, c.client, Date.now()]);
  res.status(201).json({ id: r.insertId });
}));
app.patch('/api/campaigns/:id', wrap(async (req, res) => {
  const c = await campaignBody(req.body); if (c.error) return bad(res, c.error);
  const r = await q('UPDATE campaigns SET employee_id = ?, name = ?, client = ? WHERE id = ?', [c.employeeId, c.name, c.client, req.params.id]);
  if (!r.affectedRows) return bad(res, 'Campaign not found.', 404);
  res.json({ ok: true });
}));
app.delete('/api/campaigns/:id', wrap(async (req, res) => {
  const files = [
    ...(await q('SELECT exec_photo AS f FROM sites WHERE campaign_id = ?', [req.params.id])),
    ...(await q('SELECT m.photo AS f FROM monitoring_photos m JOIN sites s ON s.id = m.site_id WHERE s.campaign_id = ?', [req.params.id])),
  ];
  await q('DELETE FROM campaigns WHERE id = ?', [req.params.id]);
  files.forEach(x => removeFile(x.f));
  res.json({ ok: true });
}));

/* ---------- sites ---------- */
function siteBody(b) {
  const name = str(b.name, 100), location = str(b.location, 140);
  if (!name) return { error: 'Enter a site name.' };
  if (!isoDate(b.startDate) || !isoDate(b.endDate)) return { error: 'Enter both dates.' };
  if (b.endDate < b.startDate) return { error: 'End date must be on or after the start date.' };
  return { name, location, startDate: b.startDate, endDate: b.endDate };
}
app.post('/api/campaigns/:id/sites', wrap(async (req, res) => {
  if (!(await one('SELECT 1 AS ok FROM campaigns WHERE id = ?', [req.params.id]))) return bad(res, 'Campaign not found.', 404);
  const s = siteBody(req.body); if (s.error) return bad(res, s.error);
  const r = await q('INSERT INTO sites (campaign_id, name, location, start_date, end_date, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    [req.params.id, s.name, s.location, s.startDate, s.endDate, Date.now()]);
  res.status(201).json({ id: r.insertId });
}));
app.patch('/api/sites/:id', wrap(async (req, res) => {
  const s = siteBody(req.body); if (s.error) return bad(res, s.error);
  const r = await q('UPDATE sites SET name = ?, location = ?, start_date = ?, end_date = ? WHERE id = ?',
    [s.name, s.location, s.startDate, s.endDate, req.params.id]);
  if (!r.affectedRows) return bad(res, 'Site not found.', 404);
  res.json({ ok: true });
}));
app.delete('/api/sites/:id', wrap(async (req, res) => {
  const s = await siteRow(req.params.id);
  if (!s) return res.json({ ok: true });
  const mons = await q('SELECT photo FROM monitoring_photos WHERE site_id = ?', [s.id]);
  await q('DELETE FROM sites WHERE id = ?', [s.id]);
  removeFile(s.exec_photo); mons.forEach(m => removeFile(m.photo));
  res.json({ ok: true });
}));

/* ---------- photos ---------- */
const EXT = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp' };
const upload = multer({
  storage: multer.diskStorage({
    destination: UPLOAD_DIR,
    filename: (req, file, cb) => cb(null, `${Date.now()}-${crypto.randomBytes(6).toString('hex')}${EXT[file.mimetype]}`),
  }),
  limits: { fileSize: 20 * 1024 * 1024, files: 1 },
  fileFilter: (req, file, cb) => cb(null, !!EXT[file.mimetype]),
});
function withUpload(req, res, next) {
  upload.single('photo')(req, res, err => {
    if (err) return bad(res, err.code === 'LIMIT_FILE_SIZE' ? 'That photo is over 20 MB.' : 'Upload failed.');
    if (!req.file) return bad(res, 'Use a JPG, PNG or WebP photo.');
    next();
  });
}

app.post('/api/sites/:id/photos/exec', withUpload, wrap(async (req, res) => {
  const s = await siteRow(req.params.id);
  if (!s) { removeFile(req.file.filename); return bad(res, 'Site not found.', 404); }
  await q('UPDATE sites SET exec_photo = ?, exec_at = ? WHERE id = ?', [req.file.filename, Date.now(), s.id]);
  removeFile(s.exec_photo);
  res.json({ photo: req.file.filename });
}));
app.delete('/api/sites/:id/photos/exec', wrap(async (req, res) => {
  const s = await siteRow(req.params.id);
  if (!s) return bad(res, 'Site not found.', 404);
  await q('UPDATE sites SET exec_photo = NULL, exec_at = NULL WHERE id = ?', [s.id]);
  removeFile(s.exec_photo);
  res.json({ ok: true });
}));

app.post('/api/sites/:id/photos/monitoring/:date', withUpload, wrap(async (req, res) => {
  const s = await siteRow(req.params.id);
  if (!s || !isoDate(req.params.date)) { removeFile(req.file.filename); return bad(res, 'Site or visit date not found.', 404); }
  const old = await one('SELECT photo FROM monitoring_photos WHERE site_id = ? AND visit_date = ?', [s.id, req.params.date]);
  await q(`INSERT INTO monitoring_photos (site_id, visit_date, photo, uploaded_at) VALUES (?, ?, ?, ?)
           ON DUPLICATE KEY UPDATE photo = VALUES(photo), uploaded_at = VALUES(uploaded_at)`,
    [s.id, req.params.date, req.file.filename, Date.now()]);
  if (old) removeFile(old.photo);
  res.json({ photo: req.file.filename });
}));
app.delete('/api/sites/:id/photos/monitoring/:date', wrap(async (req, res) => {
  const old = await one('SELECT photo FROM monitoring_photos WHERE site_id = ? AND visit_date = ?', [req.params.id, req.params.date]);
  await q('DELETE FROM monitoring_photos WHERE site_id = ? AND visit_date = ?', [req.params.id, req.params.date]);
  if (old) removeFile(old.photo);
  res.json({ ok: true });
}));

app.use('/api', (req, res) => bad(res, 'Not found.', 404));
app.use((err, req, res, next) => {
  console.error(err);
  bad(res, 'Server error. Check the server window for details.', 500);
});

/* ---------- start ---------- */
init()
  .then(() => app.listen(PORT, () => {
    console.log(`Campaign Execution Tracker running on http://localhost:${PORT}`);
    console.log(`MySQL database: ${DB_NAME} on ${cfg.host}:${cfg.port}   Photos: ${UPLOAD_DIR}`);
    if (!APP_PASSWORD) console.log('Tip: set APP_PASSWORD in .env to require a team password.');
  }))
  .catch(err => {
    console.error('\nMySQL setup failed:', err.code || '', err.message);
    if (err.code === 'ER_ACCESS_DENIED_ERROR') console.error('-> Check DB_USER and DB_PASSWORD in your .env file (put the password in "quotes" if it has # in it).');
    if (err.code === 'ECONNREFUSED') console.error('-> Is the MySQL service running? Check DB_HOST and DB_PORT in .env.');
    if (['ER_NO_SUCH_TABLE', 'TABLE_NOT_CREATED', 'ER_TABLESPACE_EXISTS'].includes(err.code))
      console.error(`-> The "${DB_NAME}" database is in a broken state. In MySQL run:  DROP DATABASE ${DB_NAME};  then npm start again.`);
    process.exit(1);
  });
