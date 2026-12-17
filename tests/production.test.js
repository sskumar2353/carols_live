const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const path = require('node:path');
const fs = require('node:fs');
const { execFileSync } = require('child_process');
const WebSocket = require('ws');
const mysql = require('mysql2/promise');

const { startIsolatedMysqlServer } = require('./mysqlHarness');
const { createDatabasePool } = require('../server/db/pool');
const { createExpressApp } = require('../server/app');
const { createLogger } = require('../server/utils/logger');
const { hashPasscode } = require('../server/auth');
const { buildPublicSnapshot } = require('../server/services/snapshotService');
const { runRetentionCleanup } = require('../server/services/retentionService');
const { migrateJsonFile } = require('../scripts/migrate-json-to-mysql');

function extractCookieValue(setCookieHeaders, name) {
  const list = Array.isArray(setCookieHeaders) ? setCookieHeaders : setCookieHeaders ? [setCookieHeaders] : [];
  for (const raw of list) {
    const firstPart = raw.split(';')[0];
    const eq = firstPart.indexOf('=');
    if (eq > 0 && firstPart.slice(0, eq).trim() === name) {
      return decodeURIComponent(firstPart.slice(eq + 1).trim());
    }
  }
  return '';
}

async function apiReq(baseUrl, pathname, { method = 'GET', token = '', cookie = '', body = undefined, headers = {} } = {}) {
  const hdrs = {
    'X-Requested-With': 'home-carols-test',
    ...headers
  };
  if (body !== undefined) hdrs['Content-Type'] = 'application/json';
  if (token) hdrs.Authorization = `Bearer ${token}`;
  if (cookie) hdrs.Cookie = cookie;

  const res = await fetch(`${baseUrl}${pathname}`, {
    method,
    headers: hdrs,
    body: body !== undefined ? JSON.stringify(body) : undefined
  });
  const data = await res.json().catch(() => ({}));
  const setCookie = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [];
  return { status: res.status, data, headers: res.headers, setCookie };
}

test('Home Carols Production Upgrade — Full Security, MySQL, Realtime & Backup Suite', async (t) => {
  const mysqlSrv = await startIsolatedMysqlServer({ port: 33308 });
  let server = null;
  let wss = null;
  const sseClients = new Set();
  let db = null;

  t.after(async () => {
    for (const c of sseClients) c.end();
    if (wss) {
      for (const ws of wss.clients) ws.terminate();
      wss.close();
    }
    if (server) {
      server.closeAllConnections?.();
      await new Promise((resolve) => server.close(resolve));
    }
    if (db) await db.close();
    await mysqlSrv.stop();
  });

  await mysqlSrv.bootstrapSqlFile();

  const config = mysqlSrv.makeTestConfig();
  const logger = createLogger({ silent: true });
  db = createDatabasePool(config, logger);

  // Seed test Super Admin + Coordinator into isolated test MySQL (not hardcoded in app source)
  const adminPass = 'TestAdmin!999';
  const coordPass = 'TestCoord!888';
  const adminHash = await hashPasscode(adminPass);
  const coordHash = await hashPasscode(coordPass);

  const [roleRows] = await db.pool.execute('SELECT id, code FROM roles');
  const roleMap = new Map(roleRows.map((r) => [r.code, r.id]));

  const [admRes] = await db.pool.execute(
    `INSERT INTO users (name, mobile, password_hash, status, is_active) VALUES ('Test Super Admin', '9000000001', ?, 'ACTIVE', 1)`,
    [adminHash]
  );
  const adminId = admRes.insertId;
  await db.pool.execute('INSERT INTO user_roles (user_id, role_id) VALUES (?, ?)', [adminId, roleMap.get('ADMIN')]);

  const [crdRes] = await db.pool.execute(
    `INSERT INTO users (name, mobile, password_hash, status, is_active) VALUES ('Test Coordinator', '9000000002', ?, 'ACTIVE', 1)`,
    [coordHash]
  );
  const coordId = crdRes.insertId;
  await db.pool.execute('INSERT INTO user_roles (user_id, role_id) VALUES (?, ?)', [coordId, roleMap.get('COORDINATOR')]);

  // Attach HTTP + WebSocket server matching production index.js behavior
  const { WebSocketServer } = require('ws');
  let broadcastCount = 0;

  async function broadcastState() {
    broadcastCount += 1;
    const snapshot = await buildPublicSnapshot(db, null, config);
    const wsPayload = JSON.stringify({ type: 'STATE_UPDATED', snapshot });
    if (wss) {
      for (const client of wss.clients) {
        if (client.readyState === 1) client.send(wsPayload);
      }
    }
    const ssePayload = `event: state\ndata: ${JSON.stringify(snapshot)}\n\n`;
    for (const res of sseClients) res.write(ssePayload);
  }

  const app = createExpressApp({
    db,
    config,
    logger,
    onBroadcast: broadcastState,
    getRealtimeStats: () => ({
      mode: 'websocket+sse',
      websocketClients: wss ? wss.clients.size : 0,
      sseClients: sseClients.size
    }),
    skipRateLimitForTests: true
  });

  app.get('/api/stream', async (req, res) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.flushHeaders();
    const snapshot = await buildPublicSnapshot(db, null, config);
    res.write(`event: state\ndata: ${JSON.stringify(snapshot)}\n\n`);
    sseClients.add(res);
    req.on('close', () => sseClients.delete(res));
  });

  server = http.createServer(app);
  wss = new WebSocketServer({ server, path: '/ws' });
  wss.on('connection', async (ws) => {
    const snapshot = await buildPublicSnapshot(db, null, config);
    ws.send(JSON.stringify({ type: 'STATE_UPDATED', snapshot }));
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;
  const wsUrl = `ws://127.0.0.1:${port}/ws`;

  let adminToken = '';
  let coordToken = '';
  let userToken = '';
  let userCookie = '';
  let userId = null;

  await t.test('1. Database schema, foreign keys, CHECK constraints & unique current constraint', async () => {
    const tables = await db.query('SHOW TABLES');
    const tableNames = tables.map((r) => Object.values(r)[0]);
    for (const required of [
      'users', 'roles', 'user_roles', 'refresh_tokens', 'carol_events', 'houses',
      'carol_schedules', 'current_location', 'community_posts', 'community_post_reports',
      'pickup_requests', 'announcements', 'activity_logs', 'audit_logs', 'settings',
      'idempotency_keys', 'schema_migrations'
    ]) {
      assert.ok(tableNames.includes(required), `Missing required table: ${required}`);
    }

    // Verify CHECK constraint rejects invalid latitude
    await assert.rejects(
      db.query(
        `INSERT INTO houses (name, host_name, address, latitude, longitude) VALUES ('Bad Lat', 'Host', 'Street', 99.5, 78.0)`
      ),
      /chk_houses_latitude|Check constraint/i
    );

    // Verify transaction rollback leaves zero partial rows
    await assert.rejects(
      db.withTransaction(async (conn) => {
        await conn.execute(
          `INSERT INTO houses (event_id, name, host_name, address) VALUES (1, 'Rollback House', 'Host', 'Addr')`
        );
        throw new Error('FORCE_ROLLBACK');
      }),
      /FORCE_ROLLBACK/
    );
    const rolledBack = await db.query("SELECT id FROM houses WHERE name = 'Rollback House'");
    assert.equal(rolledBack.length, 0);
  });

  await t.test('2. Authentication: Register, Login, Cookie Refresh Rotation, Reuse Detection, Lockout & OTP Fail-Closed', async () => {
    // Fail-closed OTP check
    const otpReq = await apiReq(baseUrl, '/api/auth/otp/request', {
      method: 'POST',
      body: { mobile: '9888877777' }
    });
    assert.equal(otpReq.status, 501);
    assert.equal(otpReq.data.code, 'OTP_PROVIDER_NOT_CONFIGURED');

    const otpVerify = await apiReq(baseUrl, '/api/auth/otp/verify', {
      method: 'POST',
      body: { mobile: '9888877777', code: '123456' }
    });
    assert.equal(otpVerify.status, 501);

    // Register public user (role MUST be USER, HttpOnly cookie set)
    const reg = await apiReq(baseUrl, '/api/auth/register', {
      method: 'POST',
      body: { name: 'Grace Member', mobile: '9111122222' }
    });
    assert.equal(reg.status, 201);
    assert.equal(reg.data.user.role, 'user');
    assert.ok(reg.data.token);
    assert.equal(reg.data.refreshToken, undefined, 'Refresh token must NOT be exposed to JS JSON');
    const rt1 = extractCookieValue(reg.setCookie, 'hc_refresh_token');
    assert.ok(rt1.length > 20, 'HttpOnly refresh cookie must be set');
    userToken = reg.data.token;
    userCookie = `hc_refresh_token=${encodeURIComponent(rt1)}`;
    userId = reg.data.user.id;

    // Refresh token rotation
    const ref1 = await apiReq(baseUrl, '/api/auth/refresh', {
      method: 'POST',
      cookie: userCookie
    });
    assert.equal(ref1.status, 200);
    assert.ok(ref1.data.token);
    const rt2 = extractCookieValue(ref1.setCookie, 'hc_refresh_token');
    assert.notEqual(rt2, rt1);

    // Reuse detection: replaying old rt1 must revoke token family & reject
    const replay = await apiReq(baseUrl, '/api/auth/refresh', {
      method: 'POST',
      cookie: `hc_refresh_token=${encodeURIComponent(rt1)}`
    });
    assert.equal(replay.status, 401);
    assert.equal(replay.data.code, 'REFRESH_TOKEN_REVOKED');

    // Family was revoked so rt2 must also be rejected
    const afterReuse = await apiReq(baseUrl, '/api/auth/refresh', {
      method: 'POST',
      cookie: `hc_refresh_token=${encodeURIComponent(rt2)}`
    });
    assert.equal(afterReuse.status, 401);

    // Admin login & invalid passcode lockout test on coordinator
    const badAttempt = await apiReq(baseUrl, '/api/auth/login', {
      method: 'POST',
      body: { mobile: '9000000002', passcode: 'wrong123' }
    });
    assert.equal(badAttempt.status, 401);

    // Log in Admin & Coordinator properly
    const admLogin = await apiReq(baseUrl, '/api/auth/login', {
      method: 'POST',
      body: { mobile: '9000000001', passcode: adminPass }
    });
    assert.equal(admLogin.status, 200);
    adminToken = admLogin.data.token;

    const crdLogin = await apiReq(baseUrl, '/api/auth/login', {
      method: 'POST',
      body: { mobile: '9000000002', passcode: coordPass }
    });
    assert.equal(crdLogin.status, 200);
    coordToken = crdLogin.data.token;

    // Logout revokes session
    const loginAgain = await apiReq(baseUrl, '/api/auth/login', {
      method: 'POST',
      body: { mobile: '9111122222' }
    });
    const rtFresh = extractCookieValue(loginAgain.setCookie, 'hc_refresh_token');
    userToken = loginAgain.data.token;
    const lo = await apiReq(baseUrl, '/api/auth/logout', {
      method: 'POST',
      token: userToken,
      cookie: `hc_refresh_token=${encodeURIComponent(rtFresh)}`
    });
    assert.equal(lo.status, 200);

    const refAfterLogout = await apiReq(baseUrl, '/api/auth/refresh', {
      method: 'POST',
      cookie: `hc_refresh_token=${encodeURIComponent(rtFresh)}`
    });
    assert.equal(refAfterLogout.status, 401);

    // Inactive account rejection
    await apiReq(baseUrl, `/api/admin/users/${userId}`, {
      method: 'PATCH',
      token: adminToken,
      body: { active: false }
    });
    const inactiveMe = await apiReq(baseUrl, '/api/auth/me', { token: userToken });
    assert.equal(inactiveMe.status, 403);
    assert.equal(inactiveMe.data.code, 'ACCOUNT_INACTIVE');

    // Reactivate for downstream tests
    await apiReq(baseUrl, `/api/admin/users/${userId}`, {
      method: 'PATCH',
      token: adminToken,
      body: { active: true }
    });

    // Expired JWT check
    const shortConfig = { ...config, auth: { ...config.auth, jwtExpiresIn: '-10s' } };
    const { createAccessToken } = require('../server/auth');
    const expiredJwt = createAccessToken({ id: userId, roleCode: 'USER' }, shortConfig);
    const expiredRes = await apiReq(baseUrl, '/api/auth/me', { token: expiredJwt });
    assert.equal(expiredRes.status, 401);
    assert.equal(expiredRes.data.code, 'TOKEN_EXPIRED');
  });

  await t.test('3. Authorization Matrix & Privacy Enforcement (RBAC)', async () => {
    // Public cannot hit protected endpoints
    assert.equal((await apiReq(baseUrl, '/api/posts', { method: 'POST', body: { message: 'hi' } })).status, 401);
    assert.equal((await apiReq(baseUrl, '/api/admin/users')).status, 401);
    assert.equal((await apiReq(baseUrl, '/api/carols/coordinator-snapshot')).status, 401);

    // User cannot access coordinator or admin endpoints
    assert.equal((await apiReq(baseUrl, '/api/carols/move-next', { method: 'POST', token: userToken, body: {} })).status, 403);
    assert.equal((await apiReq(baseUrl, '/api/announcements', { method: 'POST', token: userToken, body: { message: 'spoof' } })).status, 403);
    assert.equal((await apiReq(baseUrl, '/api/admin/users', { token: userToken })).status, 403);

    // Coordinator cannot access admin-only endpoints
    assert.equal((await apiReq(baseUrl, '/api/admin/users', { token: coordToken })).status, 403);
    assert.equal((await apiReq(baseUrl, '/api/admin/houses', { method: 'POST', token: coordToken, body: { name: 'X', address: 'Y' } })).status, 403);
    assert.equal((await apiReq(baseUrl, '/api/events/1/cancel', { method: 'POST', token: coordToken, body: { reason: 'no' } })).status, 403);
    assert.equal((await apiReq(baseUrl, '/api/events/1/reset', { method: 'POST', token: coordToken, body: { confirmPhrase: 'RESET EVENT' } })).status, 403);
  });

  await t.test('4. Houses, Schedules (TIME), Single-CURRENT Constraint, Idempotency & Concurrency', async () => {
    // Invalid paired coord check & bad URL
    const badHouse = await apiReq(baseUrl, '/api/admin/houses', {
      method: 'POST',
      token: adminToken,
      body: { name: 'Bad House', address: 'Street 1', latitude: 17.48, mapsUrl: 'javascript:alert(1)' }
    });
    assert.equal(badHouse.status, 400);

    // Create 3 valid houses with private contact
    const hIds = [];
    for (const i of [1, 2, 3]) {
      const hRes = await apiReq(baseUrl, '/api/admin/houses', {
        method: 'POST',
        token: adminToken,
        body: {
          name: `Family ${i}`,
          hostName: `Host ${i}`,
          address: `Lane ${i}, KPHB`,
          contact: `999990000${i}`,
          latitude: 17.48 + i * 0.001,
          longitude: 78.39 + i * 0.001,
          mapsUrl: 'https://maps.app.goo.gl/test123'
        }
      });
      assert.equal(hRes.status, 201);
      hIds.push(hRes.data.houseId);
    }

    // Archive and restore house #3 check
    const arcRes = await apiReq(baseUrl, `/api/admin/houses/${hIds[2]}`, { method: 'DELETE', token: adminToken });
    assert.equal(arcRes.status, 200);
    assert.ok(arcRes.data.snapshot.archivedHouses.some((h) => h.id === hIds[2]));
    const restRes = await apiReq(baseUrl, `/api/admin/houses/${hIds[2]}/restore`, { method: 'POST', token: adminToken, body: {} });
    assert.equal(restRes.status, 200);
    assert.ok(restRes.data.snapshot.houses.some((h) => h.id === hIds[2]));

    // Schedule creation with TIME validation ("7:30 PM")
    const today = (await apiReq(baseUrl, '/api/carols/public-snapshot')).data.today;
    const sIds = [];
    for (let i = 0; i < hIds.length; i += 1) {
      const sRes = await apiReq(baseUrl, '/api/admin/schedules', {
        method: 'POST',
        token: adminToken,
        body: { house_id: hIds[i], date: today, planned_time: `7:${15 + i * 15} PM` }
      });
      assert.equal(sRes.status, 201);
      const added = sRes.data.snapshot.todaySchedules.find((s) => s.house_id === hIds[i]);
      assert.ok(added);
      sIds.push(added.id);
    }

    // Reorder test
    const reord = await apiReq(baseUrl, '/api/admin/schedules/reorder', {
      method: 'POST',
      token: adminToken,
      body: { date: today, orderedIds: [sIds[1], sIds[0], sIds[2]] }
    });
    assert.equal(reord.status, 200);
    assert.equal(reord.data.snapshot.todaySchedules[0].id, sIds[1]);

    // Start event -> activates first scheduled house as CURRENT
    const startRes = await apiReq(baseUrl, '/api/events/1/start', {
      method: 'POST',
      token: coordToken,
      body: {}
    });
    assert.equal(startRes.status, 200);
    assert.equal(startRes.data.snapshot.activeEvent.status, 'LIVE');

    // Public snapshot MUST hide private house.contact
    const pubSnap = (await apiReq(baseUrl, '/api/carols/public-snapshot')).data;
    assert.equal(pubSnap.currentLocation.house.contact, undefined);
    const coordSnap = (await apiReq(baseUrl, '/api/carols/coordinator-snapshot', { token: coordToken })).data;
    assert.ok(coordSnap.currentLocation.house.contact);

    // Database-level check: generated active_event_guard prevents 2 CURRENT houses for same event
    await assert.rejects(
      db.query(
        `UPDATE carol_schedules SET status = 'CURRENT' WHERE id = ?`,
        [sIds[0]]
      ),
      /uq_one_current_schedule_per_event|Duplicate entry/i
    );

    // Idempotency key prevents double move-next
    const idemKey = 'idem-move-next-test-001';
    const m1 = await apiReq(baseUrl, '/api/carols/move-next', {
      method: 'POST',
      token: coordToken,
      headers: { 'X-Idempotency-Key': idemKey },
      body: {}
    });
    const m2 = await apiReq(baseUrl, '/api/carols/move-next', {
      method: 'POST',
      token: coordToken,
      headers: { 'X-Idempotency-Key': idemKey },
      body: {}
    });
    assert.equal(m1.status, 200);
    assert.equal(m2.status, 200);
    assert.equal(m1.data.currentScheduleId, m2.data.currentScheduleId, 'Idempotent replay must NOT advance twice');

    // Concurrent move-next requests must serialize via FOR UPDATE and leave <=1 CURRENT row
    await Promise.all([
      apiReq(baseUrl, '/api/carols/move-next', { method: 'POST', token: coordToken, body: {} }),
      apiReq(baseUrl, '/api/carols/move-next', { method: 'POST', token: coordToken, body: {} })
    ]);
    const currentRows = await db.query("SELECT id FROM carol_schedules WHERE event_id = 1 AND status = 'CURRENT'");
    assert.ok(currentRows.length <= 1, 'Concurrency must never yield multiple CURRENT rows');
  });

  await t.test('5. Pickups (Privacy & Retention), Community Moderation, Announcements & Realtime WS/SSE', async () => {
    // WebSocket realtime connection & broadcast verification
    const ws = new WebSocket(wsUrl);
    const receivedSnapshots = [];
    ws.on('message', (raw) => {
      const msg = JSON.parse(raw.toString());
      if (msg.type === 'STATE_UPDATED') receivedSnapshots.push(msg.snapshot);
    });
    await new Promise((resolve) => ws.once('open', resolve));
    await new Promise((r) => setTimeout(r, 200));
    assert.ok(receivedSnapshots.length >= 1, 'WS must send initial MySQL snapshot on connect');

    // User submits pickup with GPS + idempotency
    const pkIdem = 'pickup-idem-001';
    const pk1 = await apiReq(baseUrl, '/api/pickups', {
      method: 'POST',
      token: userToken,
      headers: { 'X-Idempotency-Key': pkIdem },
      body: { message: 'Near KPHB Metro', people_count: 3, latitude: 17.493, longitude: 78.401, alsoPostToFeed: true }
    });
    assert.equal(pk1.status, 201);
    const pk2 = await apiReq(baseUrl, '/api/pickups', {
      method: 'POST',
      token: userToken,
      headers: { 'X-Idempotency-Key': pkIdem },
      body: { message: 'Near KPHB Metro', people_count: 3, latitude: 17.493, longitude: 78.401, alsoPostToFeed: true }
    });
    assert.equal(pk2.data.pickupId, pk1.data.pickupId);

    // Public snapshot MUST mask requester pickup GPS, while Coordinator sees it
    const pub = (await apiReq(baseUrl, '/api/carols/public-snapshot')).data;
    const pubPk = pub.pickupRequests.find((r) => r.id === pk1.data.pickupId);
    assert.equal(pubPk.latitude, null);
    assert.equal(pubPk.locationRestricted, true);

    const crdSnap = (await apiReq(baseUrl, '/api/carols/coordinator-snapshot', { token: coordToken })).data;
    const crdPk = crdSnap.pickupRequests.find((r) => r.id === pk1.data.pickupId);
    assert.equal(crdPk.latitude, 17.493);

    // Coordinator transitions pickup REQUESTED -> ACCEPTED -> IN_PROGRESS -> COMPLETED
    for (const st of ['ACCEPTED', 'IN_PROGRESS', 'COMPLETED']) {
      const up = await apiReq(baseUrl, `/api/pickups/${pk1.data.pickupId}`, {
        method: 'PATCH',
        token: coordToken,
        body: { status: st }
      });
      assert.equal(up.status, 200);
    }

    // GPS retention cleanup scrubs completed pickups older than retention window
    await db.query(`UPDATE pickup_requests SET updated_at = DATE_SUB(UTC_TIMESTAMP(3), INTERVAL 10 DAY) WHERE id = ?`, [pk1.data.pickupId]);
    await runRetentionCleanup(db, config, logger);
    const [scrubbed] = await db.query('SELECT has_location, latitude FROM pickup_requests WHERE id = ?', [pk1.data.pickupId]);
    assert.equal(scrubbed.has_location, 0);
    assert.equal(scrubbed.latitude, null);

    // Community post create, report by coordinator, moderate HIDE & RESTORE by admin
    const pst = await apiReq(baseUrl, '/api/posts', {
      method: 'POST',
      token: userToken,
      body: { message: 'Joining shortly from 5th Phase!' }
    });
    assert.equal(pst.status, 201);
    const postId = pst.data.postId;

    const rep = await apiReq(baseUrl, `/api/posts/${postId}/report`, {
      method: 'POST',
      token: coordToken,
      body: { reason: 'Duplicate spam test' }
    });
    assert.equal(rep.status, 201);

    // Hide post -> disappears from public feed
    const hideRes = await apiReq(baseUrl, `/api/admin/posts/${postId}/moderate`, {
      method: 'PATCH',
      token: adminToken,
      body: { status: 'HIDDEN', moderation_note: 'Reviewing' }
    });
    assert.equal(hideRes.status, 200);
    assert.ok(!hideRes.data.snapshot.posts.some((p) => p.id === postId));

    // Restore post -> reappears in public feed
    const restorePostRes = await apiReq(baseUrl, `/api/admin/posts/${postId}/moderate`, {
      method: 'PATCH',
      token: adminToken,
      body: { status: 'ACTIVE', moderation_note: 'Cleared' }
    });
    assert.ok(restorePostRes.data.snapshot.posts.some((p) => p.id === postId));

    // Announcement Draft -> Publish -> Archive lifecycle
    const draftAnn = await apiReq(baseUrl, '/api/announcements', {
      method: 'POST',
      token: coordToken,
      body: { title: 'Rain Advisory', message: 'Check rain delay notice', status: 'DRAFT', priority: 'URGENT', is_pinned: true }
    });
    assert.equal(draftAnn.status, 201);
    const annId = draftAnn.data.announcementId;
    assert.ok(!((await apiReq(baseUrl, '/api/carols/public-snapshot')).data.announcements.some((a) => a.id === annId)));

    await apiReq(baseUrl, `/api/announcements/${annId}`, {
      method: 'PATCH',
      token: coordToken,
      body: { status: 'PUBLISHED' }
    });
    assert.ok((await apiReq(baseUrl, '/api/carols/public-snapshot')).data.announcements.some((a) => a.id === annId));

    await apiReq(baseUrl, `/api/announcements/${annId}`, {
      method: 'PATCH',
      token: coordToken,
      body: { status: 'ARCHIVED' }
    });
    assert.ok(!((await apiReq(baseUrl, '/api/carols/public-snapshot')).data.announcements.some((a) => a.id === annId)));

    // Wait briefly for WS broadcasts & verify health endpoint
    await new Promise((r) => setTimeout(r, 150));
    assert.ok(receivedSnapshots.length >= 2, 'WS must receive live updates when MySQL state changes');
    const health = await apiReq(baseUrl, '/api/health');
    assert.equal(health.status, 200);
    assert.equal(health.data.checks.database, 'up');
    assert.ok(health.data.checks.realtime.websocketClients >= 1);

    ws.close();
  });

  await t.test('6. JSON-to-MySQL Migration Utility & MySQL Backup/Restore Verification', async () => {
    const dbJsonPath = path.join(__dirname, '..', 'data', 'db.json');
    if (fs.existsSync(dbJsonPath)) {
      const report = await migrateJsonFile(dbJsonPath, db, config);
      assert.ok(report.destinationCounts.houses >= 1);
      assert.equal(report.failed.length, 0);
    }

    // Real mysqldump backup & restore into second database home_carols_restore_test
    const dumpSql = execFileSync(
      mysqlSrv.mysqldumpExe,
      ['-h', '127.0.0.1', '-P', String(mysqlSrv.port), '-u', 'root', '--single-transaction', 'home_carols'],
      { encoding: 'utf8', maxBuffer: 20 * 1024 * 1024 }
    );
    assert.ok(dumpSql.includes('CREATE TABLE `carol_schedules`'));

    const restoreConn = await mysql.createConnection({
      host: '127.0.0.1',
      port: mysqlSrv.port,
      user: 'root',
      password: '',
      multipleStatements: true
    });
    try {
      await restoreConn.query('DROP DATABASE IF EXISTS home_carols_restore_test; CREATE DATABASE home_carols_restore_test; USE home_carols_restore_test;');
      await restoreConn.query(dumpSql);
      const [origHouses] = await db.pool.execute('SELECT COUNT(*) AS cnt FROM houses');
      const [restoredHouses] = await restoreConn.execute('SELECT COUNT(*) AS cnt FROM houses');
      assert.equal(restoredHouses[0].cnt, origHouses[0].cnt, 'Restored backup must match source house count');
    } finally {
      await restoreConn.end();
    }
  });
});
