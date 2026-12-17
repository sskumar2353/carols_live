# Home Carols — Production Readiness Checklist

**Project:** The Potter's Church — Christmas Carols Live  
**Assessment Basis:** Verified against the local repository (`d:\Service Kits\home-carols`), Vite production build (`npm run build`), isolated MySQL 8.0.36 integration & 27-step E2E test suite (`npm test`), CLI migration/bootstrap scripts, and local `NODE_ENV=production` server execution.  
**Rule:** Items requiring live external infrastructure, SMS vendor keys, or physical mobile handsets are honestly marked **NOT VERIFIED**.

---

## 1. DATABASE
- [x] **MySQL schema & constraints defined and tested** (`database/home_carols.sql`, `database/migrations/001_initial_schema.sql`, `database/seeds/seed.sql` executed cleanly on isolated MySQL 8.0.36).
- [x] **SQL bootstrap tested** (`mysql` fresh schema creation + `scripts/migrate.js --seed` verified).
- [x] **Migrations tested** (`scripts/migrate.js` tracks `schema_migrations` cleanly).
- [x] **Foreign keys & CHECK constraints verified** (`chk_houses_latitude`, `uq_one_current_schedule_per_event`, FK restrictions tested).
- [x] **Data migration verified** (`scripts/migrate-json-to-mysql.js` tested with transaction safety, duplicate skipping, `TIME` conversion, and count validation).
- [x] **Backup and restore tested** (`mysqldump --single-transaction` + full restore into fresh `home_carols_restore_test` database verified with matching row counts).
- [ ] **NOT VERIFIED — Production MySQL host configuration**: Connecting to the target production MySQL server (`127.0.0.1:3306` / managed DB) requires environment-specific DB credentials configured in `.env`.

## 2. AUTHENTICATION
- [x] **Password/passcode hashing** (`bcryptjs` cost 12 in `server/auth.js`; timing-safe legacy scrypt verification preserved only for migrated JSON hashes).
- [x] **OTP verification fail-closed** (Removed `mvp-skip` bypass; `/api/auth/otp/request` and `/api/auth/otp/verify` fail closed with `501 OTP_PROVIDER_NOT_CONFIGURED` when unset).
- [ ] **NOT VERIFIED — Live SMS OTP delivery**: No external `OTP_PROVIDER_URL` / `OTP_PROVIDER_API_KEY` vendor account is configured in this workspace.
- [x] **JWT expiry & claims validation** (`jsonwebtoken` with `issuer`, `audience`, and expiration returning `401 TOKEN_EXPIRED` tested).
- [x] **Refresh rotation & reuse detection** (`hc_refresh_token` rotation + full token-family revocation verified outside rolled-back transaction).
- [x] **Logout revocation** (`POST /api/auth/logout` revokes refresh token in MySQL and clears cookie).
- [x] **Secure HttpOnly cookies** (`hc_refresh_token` uses `httpOnly: true`, `sameSite: 'lax'`, `path: '/api/auth'`, `secure: isProd`, with origin/CSRF header enforcement; refresh tokens are never returned to JS JSON or stored in `localStorage`).
- [x] **Account activation & brute-force lockout** (Deactivated accounts blocked `403 ACCOUNT_INACTIVE`; staff accounts lock out after 5 failed attempts).

## 3. AUTHORIZATION
- [x] **Server-side RBAC enforced** (`requireRoles` middleware backed by MySQL `roles` + `user_roles`).
- [x] **Admin permissions** (Users, 5-coordinator cap, houses create/edit/archive/restore, schedules, events create/edit/cancel/reset, moderation, settings, audit logs).
- [x] **Coordinator permissions** (Blocked `403` from admin-only endpoints; allowed live house updates, `move-next`, `mark-completed`, skip, reschedule, start/pause/resume/complete event, pickups, operational announcements).
- [x] **User permissions** (Blocked `403` from coordinator and admin APIs; allowed public feed posts, post reports, pickup requests, own post/pickup management).
- [x] **Public API protection** (Unauthenticated visitors cannot mutate state; private `house.contact` and public pickup requester GPS stripped from `publicSnapshot`).

## 4. SECURITY
- [x] **CORS** (`FRONTEND_URL` allowlist configured in `server/middleware/security.js`).
- [x] **Helmet security headers** (CSP configured for self, Leaflet CDN, OpenStreetMap tiles, Google Fonts; `frameAncestors: ['none']`, `objectSrc: ['none']`).
- [x] **SQL injection prevention** (100% parameterized `mysql2/promise` queries across all routes and services).
- [x] **XSS & URL validation** (Zod validation + `http://`/`https://` URL enforcement for `mapsUrl` rejecting `javascript:` links).
- [x] **CSRF protection on cookie endpoints** (Same-site `hc_refresh_token` cookie + `Origin`/`Sec-Fetch-Site`/`X-Requested-With` validation on `/api/auth/refresh` & `/logout`).
- [x] **Rate limiting** (`express-rate-limit` tiered limiters: API, Auth, Write, Admin returning `429`).
- [x] **Input validation & standardized error schema** (Zod validation middleware + consistent `{ success: false, message, code }` errors without stack trace leakage).
- [x] **Secret management** (Zero hardcoded secrets/passwords in source, SQL, or frontend).

## 5. REALTIME
- [x] **WebSocket + SSE unified persistent server** (`server/index.js` serves both `/ws` and `/api/stream`; removed conflicting serverless `api/index.js` + `vercel.json`).
- [x] **Reconnection, backoff & heartbeat** (Client exponential backoff + 25s server WS ping/pong stale socket termination).
- [x] **Initial state synchronization & duplicate filtering** (Client hydrates from MySQL on WS/SSE connect/reconnect; staff refresh role-enriched snapshots).
- [x] **Server restart recovery** (Verified via simulated server restart in `tests/e2e_carol_night.test.js`: fresh server recovers `COMPLETED` event state from MySQL).
- [x] **Concurrent update protection** (`SELECT ... FOR UPDATE` row locks + MySQL generated `active_event_guard` unique constraint + `idempotency_keys` verified under concurrent requests).

## 6. FRONTEND & PWA
- [x] **Public, Coordinator, and Admin workflows updated** (Event states, house archive/restore, skip/reschedule/pause/resume/reset, post reporting/moderation, announcement Draft/Publish/Archive/Priority, pickup lifecycle).
- [x] **GPS & Map error handling** (`InteractiveLeafletMap.jsx` handles missing Leaflet script, OSM `tileerror` banners, GPS permission/timeout errors, and low GPS accuracy warnings).
- [x] **PWA manifest, offline fallback & cache invalidation** (`manifest.webmanifest`, `offline.html`, `sw.js` bypassing `/api/*` and `/ws`, `SKIP_WAITING` update activation; all verified returning `200 OK` on production server).
- [x] **Offline UI guards & WhatsApp sharing + OG tags** (Unsafe write actions disabled when `connectionState === 'offline'`; public-safe WhatsApp sharing and Open Graph metadata verified in `client/index.html`).
- [ ] **NOT VERIFIED — Physical Mobile Browser Matrix**: Real-device interactive QA on physical Android Chrome and iPhone Safari handsets requires manual device testing.

## 7. TESTING
- [x] **Authentication tests** (`tests/production.test.js` Subtest 2 — PASSED).
- [x] **Authorization tests** (`tests/production.test.js` Subtest 3 — PASSED).
- [x] **Database & Transaction tests** (`tests/production.test.js` Subtests 1 & 4 — PASSED).
- [x] **Realtime & Restart Recovery tests** (`tests/production.test.js` Subtest 5 + E2E — PASSED).
- [x] **27-Step Carol Night End-to-End simulation** (`tests/e2e_carol_night.test.js` — PASSED).

## 8. DEPLOYMENT
- [x] **Production build & local production boot verified** (`npm run build` clean; `NODE_ENV=production node server/index.js` serves `dist/`, passes `/api/health`, returns `200 OK` on all PWA assets).
- [x] **Graceful shutdown implemented** (`SIGTERM` and `SIGINT` handlers in `server/index.js` close SSE, WS, HTTP server, and MySQL pool cleanly; Windows child signals terminate process directly in local test).
- [x] **Legacy implementation quarantined** (`server.js` + `public/` moved to `legacy/` with `legacy/README.md`, unreachable from `server/index.js`).
- [ ] **NOT VERIFIED — Live Production Cloud Deployment, HTTPS & Scheduled Host Backups**: Intentional per scope ("do all updates in local only — deployment later"); live domain, reverse proxy TLS/HTTPS, and OS-level cron backup jobs must be configured when deploying to the target server.
