# The Potter's Church — Christmas Carols Live

A production-ready, mobile-first house-to-house Christmas Carols coordination web application built with **React 19 + Tailwind CSS v4**, **Node.js / Express**, **MySQL 8.0+**, and **WebSocket + Server-Sent Events (SSE)** realtime synchronization.

Designed around the single question every late joiner asks: **“Where are the carols now?”** — with instant one-tap Google Maps navigation, role-based access control (`PUBLIC`, `USER`, `COORDINATOR`, `ADMIN`), transaction-safe carol route progression, public community coordination, pickup management, announcements, PWA installability, and full audit logging.

---

## Architecture

```text
React 19 + Vite PWA Frontend (client/)
        │  REST JSON (HTTPS) + WebSocket (/ws) + SSE (/api/stream)
        ▼
Persistent Express / Node.js API Server (server/index.js)
        │  Helmet, Strict CORS, Zod Validation, Rate Limiting, JWT + HttpOnly Refresh Cookies
        ▼
MySQL 8.0+ Relational Database (database/home_carols.sql)
        │  InnoDB Transactions, Row Locking (FOR UPDATE), Generated Single-CURRENT Guard
```

### Technology Stack
- **Frontend**: React 19, Vite 6, Tailwind CSS v4, Lucide Icons, Leaflet Maps (`OpenStreetMap`), Service Worker PWA (`client/public/sw.js`).
- **Backend**: Node.js 22+, Express 4, `ws` WebSockets + SSE fallback, `mysql2/promise`, `jsonwebtoken`, `bcryptjs`, `helmet`, `cors`, `express-rate-limit`, `zod`.
- **Database**: MySQL 8.0+ (all timestamps stored in UTC `DATETIME(3)`, converted to `TIMEZONE=Asia/Kolkata` in the presentation layer).

---

## Local Setup & MySQL Installation

### 1. Prerequisites
- **Node.js** `20+` (verified on `v22.14.0`)
- **MySQL Server** `8.0+` (`mysql` and `mysqldump` CLI tools)

### 2. Install Dependencies
```bash
npm install
```

### 3. Configure Environment Variables
Copy `.env.example` to `.env` and fill in your local/production secrets (never commit `.env`):
```bash
cp .env.example .env
```

Required variables:
| Variable | Description | Default |
|---|---|---|
| `NODE_ENV` | `development`, `test`, or `production` | `development` |
| `PORT` | HTTP/WebSocket server port | `3001` |
| `FRONTEND_URL` | Exact allowed CORS origin (comma-separated if multiple) | `http://localhost:5173` |
| `TIMEZONE` | Display timezone for schedule dates/clocks | `Asia/Kolkata` |
| `DB_HOST` | MySQL host | `127.0.0.1` |
| `DB_PORT` | MySQL TCP port | `3306` |
| `DB_NAME` | MySQL database name | `home_carols` |
| `DB_USER` | Dedicated MySQL user (least-privilege in prod) | `root` / `home_carols_app` |
| `DB_PASSWORD` | MySQL password | — |
| `DATABASE_URL` | Optional connection URI overriding discrete `DB_*` | — |
| `JWT_SECRET` | Minimum 32-char random hex secret for access tokens | — |
| `JWT_EXPIRES_IN` | Short-lived JWT TTL (e.g. `15m`) | `15m` |
| `REFRESH_TOKEN_SECRET` | Separate 32-char HMAC secret for HttpOnly refresh tokens | — |
| `REFRESH_TOKEN_EXPIRES_DAYS` | Refresh session lifetime in days | `14` |
| `ADMIN_NAME`, `ADMIN_MOBILE`, `ADMIN_PASSCODE` | Used **only** by `npm run db:bootstrap-admin` | — |
| `OTP_PROVIDER_URL`, `OTP_PROVIDER_API_KEY` | Optional SMS gateway for OTP (endpoints fail closed with `501` if unset) | — |

### 4. Bootstrap MySQL Database
Run the complete executable SQL script on a fresh MySQL instance:
```bash
mysql -u root -p < database/home_carols.sql
```
Or run tracked migrations + reference seed programmatically:
```bash
npm run db:migrate
npm run db:seed
```

### 5. Create Super Admin & Coordinators Safely
Never hardcode passcodes in SQL or code. Configure `ADMIN_NAME`, `ADMIN_MOBILE`, `ADMIN_PASSCODE` (and optionally `COORDINATORS_BOOTSTRAP_JSON`) in `.env`, then run:
```bash
npm run db:bootstrap-admin
```
Coordinators can also be assigned cleanly by the Super Admin inside the **Admin Console → Users & 5 Coordinators** (strictly capped at 5 authorized active coordinators).

### 6. Optional: Migrate Existing JSON Data (`data/db.json`)
If upgrading from an older `data/db.json` file:
```bash
npm run db:migrate-json
```
This runs inside a MySQL transaction, preserves legacy IDs, converts schedule strings to `TIME`, skips duplicates safely, never deletes the source JSON file automatically, and prints a full verification report.

---

## Running in Development & Production

### Development Mode
Run backend + Vite frontend dev server concurrently in two terminals:
```bash
npm run dev:server
npm run dev:client
```
Open `http://localhost:5173`.

### Production Mode (Single Persistent Node.js Server)
Build the React PWA bundle and serve it directly from Express with WebSockets (`/ws`) + SSE (`/api/stream`):
```bash
npm run build
NODE_ENV=production npm start
```
Verify server health:
```bash
curl http://localhost:3001/api/health
```

---

## Authentication & Security Model
- **Public Visitors (`PUBLIC`)**: View live house location, navigation links, schedules, completed/upcoming homes, published announcements, and public feed. Private host phone numbers and pickup GPS coordinates are stripped on the backend.
- **Regular Members (`USER`)**: Simple registration (`Name` + `Mobile Number`), join carols counter, post to public community feed, report posts, and request pickups.
- **Carol Coordinators (`COORDINATOR`, max 5 active)**: Require mobile + passcode (bcrypt hashed, brute-force lockout after 5 failures). Can start/pause/resume/complete events, update current house (`PUT /api/carols/current`), atomically complete & advance (`POST /api/carols/move-next`), skip/reschedule stops, handle pickups, and manage announcements.
- **Super Admin (`ADMIN`)**: Full control over users, coordinator assignments, houses (create/edit/archive/restore), events (create/edit/cancel/reset with `RESET EVENT` confirmation), schedules & reordering, community moderation, reports, system settings, and full audit logs.
- **Token Security**: Short-lived Bearer JWT access token in memory/session + rotating HttpOnly `SameSite=Lax` (`Secure` in production) `hc_refresh_token` cookie with reuse-detection family revocation.
- **OTP Fail-Closed**: `POST /api/auth/otp/request` and `/api/auth/otp/verify` fail cleanly with `501 OTP_PROVIDER_NOT_CONFIGURED` until a real SMS provider webhook is configured.

---

## Realtime Architecture
`server/index.js` runs an HTTP server hosting:
1. **Primary**: Native WebSocket server on `/ws` with 25-second ping/pong heartbeat & dead-socket termination.
2. **Fallback**: Server-Sent Events on `/api/stream` with 25-second keepalive comments.
3. **Client Reconnection**: Exponential backoff reconnect + online/offline network listeners + MySQL state hydration on connect/reconnect + duplicate event filtering.
4. **Server Restart Recovery**: Zero reliance on in-memory state — all snapshots are queried directly from MySQL (`publicSnapshot`, `coordinatorSnapshot`, `adminSnapshot`).

> **Deployment Note**: Persistent WebSockets/SSE require a persistent Node.js host (VPS with systemd/PM2/Nginx, Railway, Render, Fly.io, DigitalOcean App Platform, etc.) — **not** stateless serverless functions.

---

## Automated Testing
The test suite automatically boots an **isolated temporary MySQL 8.0 instance** (never touching production data), runs `database/home_carols.sql`, tests auth/RBAC/transactions/concurrency/realtime/migration/backup-restore, and runs a 27-step full Carol Night end-to-end simulation:
```bash
npm test
```

---

## Database Backup & Disaster Recovery

### Daily Logical Backup (`mysqldump`)
```bash
mysqldump -u home_carols_app -p --single-transaction --routines --triggers home_carols > backup_$(date +%F).sql
```
Compress & encrypt off-site (recommended via cron / Windows Task Scheduler nightly before and after carol nights).

### Pre-Migration Snapshot
Always take a full dump before running any `database/migrations/*.sql`:
```bash
mysqldump -u root -p --single-transaction home_carols > pre_migration_backup.sql
```

### Restoration Procedure
```bash
mysql -u root -p -e "CREATE DATABASE IF NOT EXISTS home_carols CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;"
mysql -u root -p home_carols < backup_2026-12-21.sql
```

---

## Production Deployment Checklist (Persistent Node.js + HTTPS)
1. Provision MySQL 8.0+ with a dedicated least-privilege `home_carols_app` user (`SELECT, INSERT, UPDATE, DELETE` on `home_carols.*`).
2. Terminate TLS/HTTPS via Nginx / Caddy / Load Balancer forwarding HTTP, `Upgrade: websocket`, and `/api/stream` (disable proxy buffering for SSE: `proxy_buffering off;`).
3. Set `NODE_ENV=production`, `TRUST_PROXY=1`, exact `FRONTEND_URL=https://carols.yourchurch.org`, strong `JWT_SECRET`, `REFRESH_TOKEN_SECRET`, and `DB_*`.
4. Run `mysql ... < database/home_carols.sql`, `npm run db:bootstrap-admin`, `npm run build`, and launch `node server/index.js` under PM2 or systemd.

---

## Troubleshooting
- **503 on `/api/health`**: Check MySQL connectivity (`DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, firewall).
- **WebSockets stuck on `Reconnecting...`**: Verify your reverse proxy passes `Upgrade` and `Connection: upgrade` headers for `/ws`.
- **OTP returns `501`**: Configure `OTP_PROVIDER_URL` and `OTP_PROVIDER_API_KEY` in `.env` if enabling SMS OTP.
- **CORS 403 Error**: Ensure `FRONTEND_URL` matches the exact browser scheme + domain + port (`https://...`).

## Legacy Archive Notice
The original v1 static-JSON prototype has been quarantined in `legacy/` (`legacy/README.md`) and is never loaded or executed by the production server.
