const mysql = require('mysql2/promise');

const host = process.env.DB_HOST || 'localhost';
const isLocal = ['localhost', '127.0.0.1', '::1'].includes(host);
const flag = v => /^(1|true|yes)$/i.test(v || '');

const cfg = {
  host,
  port: Number(process.env.DB_PORT || 3306),
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASSWORD || '',
  // MySQL 8 logs in with caching_sha2_password, which needs the server's public key.
  // For a MySQL server on this same computer it's safe to fetch it; for a remote server use DB_SSL=true.
  allowPublicKeyRetrieval: process.env.DB_ALLOW_PUBLIC_KEY_RETRIEVAL ? flag(process.env.DB_ALLOW_PUBLIC_KEY_RETRIEVAL) : isLocal,
  ...(flag(process.env.DB_SSL) ? { ssl: { rejectUnauthorized: !flag(process.env.DB_SSL_ALLOW_SELF_SIGNED) } } : {}),
};
const DB_NAME = process.env.DB_NAME || 'campaign_tracker';
if (!/^\w+$/.test(DB_NAME)) throw new Error('DB_NAME may only contain letters, digits and _');

let pool;

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS employees (
     id          INT AUTO_INCREMENT PRIMARY KEY,
     name        VARCHAR(60)  NOT NULL,
     sort_order  INT          NOT NULL DEFAULT 0
   ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  `CREATE TABLE IF NOT EXISTS campaigns (
     id          INT AUTO_INCREMENT PRIMARY KEY,
     employee_id INT          NOT NULL,
     name        VARCHAR(100) NOT NULL,
     client      VARCHAR(80)  NOT NULL DEFAULT '',
     created_at  BIGINT       NOT NULL,
     INDEX idx_campaigns_emp (employee_id),
     CONSTRAINT fk_campaign_employee FOREIGN KEY (employee_id) REFERENCES employees(id) ON DELETE RESTRICT
   ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  `CREATE TABLE IF NOT EXISTS sites (
     id          INT AUTO_INCREMENT PRIMARY KEY,
     campaign_id INT          NOT NULL,
     name        VARCHAR(100) NOT NULL,
     location    VARCHAR(140) NOT NULL DEFAULT '',
     start_date  DATE         NOT NULL,
     end_date    DATE         NOT NULL,
     exec_photo  VARCHAR(80)  NULL,
     exec_at     BIGINT       NULL,
     created_at  BIGINT       NOT NULL,
     INDEX idx_sites_campaign (campaign_id),
     CONSTRAINT fk_site_campaign FOREIGN KEY (campaign_id) REFERENCES campaigns(id) ON DELETE CASCADE
   ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  `CREATE TABLE IF NOT EXISTS monitoring_photos (
     site_id     INT          NOT NULL,
     visit_date  DATE         NOT NULL,
     photo       VARCHAR(80)  NOT NULL,
     uploaded_at BIGINT       NOT NULL,
     PRIMARY KEY (site_id, visit_date),
     CONSTRAINT fk_mon_site FOREIGN KEY (site_id) REFERENCES sites(id) ON DELETE CASCADE
   ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
];

/** Creates the database and tables if they don't exist, then opens a connection pool. */
async function init() {
  const conn = await mysql.createConnection(cfg);
  await conn.query(`CREATE DATABASE IF NOT EXISTS \`${DB_NAME}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
  await conn.end();

  pool = mysql.createPool({ ...cfg, database: DB_NAME, connectionLimit: 10, dateStrings: true, supportBigNumbers: true });
  for (const sql of SCHEMA) {
    const table = sql.match(/EXISTS (\w+)/)[1];
    try { await pool.query(sql); }
    catch (e) { e.message = `while creating table "${table}": ${e.message}`; throw e; }
    const [[found]] = await pool.query(
      'SELECT COUNT(*) AS n FROM information_schema.tables WHERE table_schema = ? AND table_name = ?', [DB_NAME, table]);
    if (!found.n) {
      const e = new Error(`MySQL did not create table "${table}" in database "${DB_NAME}".`);
      e.code = 'TABLE_NOT_CREATED'; throw e;
    }
  }

  const [[{ n }]] = await pool.query('SELECT COUNT(*) AS n FROM employees');
  if (!n) {
    for (let i = 1; i <= 5; i++) await pool.query('INSERT INTO employees (name, sort_order) VALUES (?, ?)', [`Employee ${i}`, i]);
  }
  return pool;
}

/** Run a query and return rows (SELECT) or the result header (INSERT/UPDATE/DELETE). */
async function q(sql, params = []) {
  const [rows] = await pool.query(sql, params);
  return rows;
}
async function one(sql, params = []) {
  const rows = await q(sql, params);
  return rows[0];
}

module.exports = { init, q, one, DB_NAME, cfg };
