# Campaign Execution Tracker (Node.js + MySQL)

Tracks each employee's campaigns and sites. For each site it records the execution proof photo,
the start and end dates, and a monitoring photo every 15 days. Any photo not uploaded shows as **Not Received**.
It makes PowerPoint reports for each campaign (one execution report, and one per monitoring visit)
and exports a CSV. Everyone who opens the server sees the same data. Pages refresh every 10 seconds.

## Requirements
- Node.js 18 or newer
- MySQL 8 (or MariaDB 10.5+)

## Setup
1. Copy `.env.example` to `.env` and put your MySQL password in `DB_PASSWORD`.
2. Run:
   ```bash
   npm install
   npm start
   ```
3. Open http://localhost:3000

On first start the server creates the `campaign_tracker` database, its tables, and five employees
("Employee 1" to "Employee 5"). `schema.sql` holds the same tables if you'd rather create them yourself.

## Settings (.env)
| Variable       | Default            | What it does                                                    |
|----------------|--------------------|-----------------------------------------------------------------|
| `DB_HOST`      | `localhost`        | MySQL server                                                    |
| `DB_PORT`      | `3306`             | MySQL port                                                      |
| `DB_USER`      | `root`             | MySQL user                                                      |
| `DB_PASSWORD`  | *(empty)*          | MySQL password                                                  |
| `DB_NAME`      | `campaign_tracker` | Database name (created automatically)                           |
| `PORT`         | `3000`             | Web port                                                        |
| `APP_PASSWORD` | *(none)*           | If set, the browser asks for this password (any username)       |
| `UPLOAD_DIR`   | `./uploads`        | Where photos are saved                                          |

## Backups
Back up the MySQL database (`mysqldump -u root -p campaign_tracker > backup.sql`) **and** the `uploads/` folder.

## How monitoring dates work
Visit 1 is the start date + 15 days, visit 2 is + 30 days, and so on, up to the end date.
- **Received**: photo uploaded
- **Not Received**: the date has passed and there's no photo
- **Due soon**: within the next 7 days
- **Upcoming**: later than that

## Project layout
```
server.js         Express API, photo uploads, static files
db.js             MySQL connection + tables (employees, campaigns, sites, monitoring_photos)
schema.sql        Same tables as plain SQL (optional)
.env.example      Settings template, copy to .env
public/index.html Page shell
public/app.js     Tracker screen, PPT report builder (PptxGenJS), CSV export
public/styles.css Styles
```

## API (JSON)
| Method | Path                                         | Body / notes                          |
|--------|----------------------------------------------|---------------------------------------|
| GET    | `/api/state`                                 | All employees, campaigns, sites       |
| POST   | `/api/employees`                             | `{name}`                              |
| PATCH  | `/api/employees/:id`                         | `{name}`                              |
| DELETE | `/api/employees/:id`                         | Only if the employee has no campaigns |
| POST   | `/api/campaigns`                             | `{name, client, employeeId}`          |
| PATCH  | `/api/campaigns/:id`                         | same                                  |
| DELETE | `/api/campaigns/:id`                         | Also deletes its sites and photos     |
| POST   | `/api/campaigns/:id/sites`                   | `{name, location, startDate, endDate}`|
| PATCH  | `/api/sites/:id`                             | same                                  |
| DELETE | `/api/sites/:id`                             |                                       |
| POST   | `/api/sites/:id/photos/exec`                 | multipart, field `photo`              |
| DELETE | `/api/sites/:id/photos/exec`                 |                                       |
| POST   | `/api/sites/:id/photos/monitoring/:date`     | multipart, field `photo`; date `YYYY-MM-DD` |
| DELETE | `/api/sites/:id/photos/monitoring/:date`     |                                       |

Photos: JPG, PNG or WebP, up to 20 MB. Large photos are shrunk in the browser before upload.

## Moving photos to cloud storage later
Photos are saved by `multer.diskStorage` in `server.js`, and their file names are stored in the database.
To use S3, Cloudflare R2 or Google Cloud Storage, swap that storage for the provider's multer engine
(for example `multer-s3`). Then serve the photos from the bucket's URL instead of `/uploads`.
