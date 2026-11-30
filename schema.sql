-- Optional: the server creates this database and these tables automatically on first start.
-- Run this file yourself only if you prefer to create them by hand (e.g. in MySQL Workbench).

CREATE DATABASE IF NOT EXISTS campaign_tracker CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE campaign_tracker;

CREATE TABLE IF NOT EXISTS employees (
  id          INT AUTO_INCREMENT PRIMARY KEY,
  name        VARCHAR(60)  NOT NULL,
  sort_order  INT          NOT NULL DEFAULT 0
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS campaigns (
  id          INT AUTO_INCREMENT PRIMARY KEY,
  employee_id INT          NOT NULL,
  name        VARCHAR(100) NOT NULL,
  client      VARCHAR(80)  NOT NULL DEFAULT '',
  created_at  BIGINT       NOT NULL,
  INDEX idx_campaigns_emp (employee_id),
  CONSTRAINT fk_campaign_employee FOREIGN KEY (employee_id) REFERENCES employees(id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS sites (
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
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS monitoring_photos (
  site_id     INT          NOT NULL,
  visit_date  DATE         NOT NULL,
  photo       VARCHAR(80)  NOT NULL,
  uploaded_at BIGINT       NOT NULL,
  PRIMARY KEY (site_id, visit_date),
  CONSTRAINT fk_mon_site FOREIGN KEY (site_id) REFERENCES sites(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

INSERT INTO employees (name, sort_order)
SELECT * FROM (SELECT 'Employee 1', 1 UNION ALL SELECT 'Employee 2', 2 UNION ALL SELECT 'Employee 3', 3
               UNION ALL SELECT 'Employee 4', 4 UNION ALL SELECT 'Employee 5', 5) AS seed
WHERE NOT EXISTS (SELECT 1 FROM employees);
