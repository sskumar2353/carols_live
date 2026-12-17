const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const WebSocket = require('ws');

const { startIsolatedMysqlServer } = require('./mysqlHarness');
const { createDatabasePool } = require('../server/db/pool');
const { createExpressApp } = require('../server/app');
const { createLogger } = require('../server/utils/logger');
const { hashPasscode } = require('../server/auth');
const { buildPublicSnapshot } = require('../server/services/snapshotService');

async function reqJson(baseUrl, pathname, { method = 'GET', token = '', body = undefined } = {}) {
  const headers = { 'X-Requested-With': 'home-carols-e2e' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = `Bearer ${token}`;

  const res = await fetch(`${baseUrl}${pathname}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

test('27-Step Full Christmas Carol Night End-to-End Simulation', async (t) => {
  const mysqlSrv = await startIsolatedMysqlServer({ port: 33309 });
  let db = null;
  let wss = null;
  let server = null;

  t.after(async () => {
    if (wss) {
      for (const ws of wss.clients) ws.terminate();
      wss.close();
    }
    if (server) {
      server.closeAllConnections?.();
      await new Promise((r) => server.close(r));
    }
    if (db) await db.close();
    await mysqlSrv.stop();
  });

  await mysqlSrv.bootstrapSqlFile();
  const config = mysqlSrv.makeTestConfig();
  const logger = createLogger({ silent: true });
  db = createDatabasePool(config, logger);

  const adminPass = 'E2EAdmin!2026';
  const coordPass = 'E2ECoord!2026';
  const [roles] = await db.pool.execute('SELECT id, code FROM roles');
  const roleMap = new Map(roles.map((r) => [r.code, r.id]));

  const [aRes] = await db.pool.execute(
    `INSERT INTO users (name, mobile, password_hash, status, is_active) VALUES ('Pastor Admin', '9500000001', ?, 'ACTIVE', 1)`,
    [await hashPasscode(adminPass)]
  );
  await db.pool.execute('INSERT INTO user_roles (user_id, role_id) VALUES (?, ?)', [aRes.insertId, roleMap.get('ADMIN')]);

  const [cRes] = await db.pool.execute(
    `INSERT INTO users (name, mobile, password_hash, status, is_active) VALUES ('Leader Coord', '9500000002', ?, 'ACTIVE', 1)`,
    [await hashPasscode(coordPass)]
  );
  await db.pool.execute('INSERT INTO user_roles (user_id, role_id) VALUES (?, ?)', [cRes.insertId, roleMap.get('COORDINATOR')]);

  const { WebSocketServer } = require('ws');
  async function broadcastState() {
    const snap = await buildPublicSnapshot(db, null, config);
    if (wss) {
      const msg = JSON.stringify({ type: 'STATE_UPDATED', snapshot: snap });
      for (const c of wss.clients) if (c.readyState === 1) c.send(msg);
    }
  }

  let app = createExpressApp({ db, config, logger, onBroadcast: broadcastState, skipRateLimitForTests: true });
  server = http.createServer(app);
  wss = new WebSocketServer({ server, path: '/ws' });
  wss.on('connection', async (ws) => {
    ws.send(JSON.stringify({ type: 'STATE_UPDATED', snapshot: await buildPublicSnapshot(db, null, config) }));
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  let { port } = server.address();
  let baseUrl = `http://127.0.0.1:${port}`;

  // Step 1: Admin logs in
  const admLogin = await reqJson(baseUrl, '/api/auth/login', {
    method: 'POST',
    body: { mobile: '9500000001', passcode: adminPass }
  });
  assert.equal(admLogin.status, 200);
  const adminToken = admLogin.data.token;

  // Step 2: Admin creates a carol event
  const today = (await reqJson(baseUrl, '/api/carols/public-snapshot')).data.today;
  const evCreate = await reqJson(baseUrl, '/api/events', {
    method: 'POST',
    token: adminToken,
    body: {
      name: 'KPHB Christmas Carols Night',
      description: 'Annual carol route',
      area_label: '5th Phase KPHB',
      event_date: today,
      start_time: '19:00'
    }
  });
  assert.equal(evCreate.status, 201);
  const eventId = evCreate.data.eventId;

  // Steps 3-4: Admin creates 4 houses with coordinates
  const houseIds = [];
  for (let i = 1; i <= 4; i += 1) {
    const hRes = await reqJson(baseUrl, '/api/admin/houses', {
      method: 'POST',
      token: adminToken,
      body: {
        event_id: eventId,
        name: `Carol Stop #${i}`,
        hostName: `Family #${i}`,
        address: `Road ${i}, KPHB Colony`,
        contact: `980000000${i}`,
        latitude: 17.485 + i * 0.002,
        longitude: 78.385 + i * 0.002
      }
    });
    assert.equal(hRes.status, 201);
    houseIds.push(hRes.data.houseId);
  }

  // Step 5: Admin creates schedule for all 4 houses
  const scheduleIds = [];
  for (let i = 0; i < houseIds.length; i += 1) {
    const sRes = await reqJson(baseUrl, '/api/admin/schedules', {
      method: 'POST',
      token: adminToken,
      body: { event_id: eventId, house_id: houseIds[i], date: today, planned_time: `7:${10 + i * 10} PM` }
    });
    assert.equal(sRes.status, 201);
    const added = sRes.data.snapshot.allSchedules.find((s) => s.event_id === eventId && s.house_id === houseIds[i]);
    scheduleIds.push(added.id);
  }

  // Step 6: Coordinator logs in & public client connects WebSocket
  const crdLogin = await reqJson(baseUrl, '/api/auth/login', {
    method: 'POST',
    body: { mobile: '9500000002', passcode: coordPass }
  });
  const coordToken = crdLogin.data.token;

  const clientEvents = [];
  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
  await new Promise((r) => ws.once('open', r));
  ws.on('message', (d) => clientEvents.push(JSON.parse(d.toString())));

  // Steps 7-8: Event starts -> current house selected (#1)
  const startRes = await reqJson(baseUrl, `/api/events/${eventId}/start`, {
    method: 'POST',
    token: coordToken,
    body: { house_id: houseIds[0], note: 'Singing Joy to the World!' }
  });
  assert.equal(startRes.status, 200);
  assert.equal(startRes.data.snapshot.currentLocation.house_id, houseIds[0]);

  // Steps 9-13: Public visitor sees live event, current house, map coordinates (no private contact)
  const pubLive = (await reqJson(baseUrl, '/api/carols/public-snapshot')).data;
  assert.equal(pubLive.currentLocation.status, 'AT HOUSE');
  assert.equal(pubLive.currentLocation.house.name, 'Carol Stop #1');
  assert.equal(pubLive.currentLocation.house.contact, undefined);
  assert.ok(typeof pubLive.currentLocation.latitude === 'number');

  // Steps 14-17: Coordinator completes #1 & moves to #2 atomically, all clients receive update
  const moveRes = await reqJson(baseUrl, '/api/carols/move-next', {
    method: 'POST',
    token: coordToken,
    body: { event_id: eventId }
  });
  assert.equal(moveRes.status, 200);
  assert.equal(moveRes.data.snapshot.currentLocation.house_id, houseIds[1]);
  await new Promise((r) => setTimeout(r, 120));
  assert.ok(clientEvents.some((e) => e.snapshot?.currentLocation?.house_id === houseIds[1]));

  // Steps 18-19: Public user registers, requests pickup, Coordinator handles it
  const regUser = await reqJson(baseUrl, '/api/auth/register', {
    method: 'POST',
    body: { name: 'Late Joiner', mobile: '9511122233' }
  });
  const userToken = regUser.data.token;
  const pkRes = await reqJson(baseUrl, '/api/pickups', {
    method: 'POST',
    token: userToken,
    body: { message: 'Waiting at Forum Mall gate', people_count: 2, latitude: 17.484, longitude: 78.389 }
  });
  assert.equal(pkRes.status, 201);
  await reqJson(baseUrl, `/api/pickups/${pkRes.data.pickupId}`, {
    method: 'PATCH',
    token: coordToken,
    body: { status: 'COMPLETED' }
  });

  // Steps 20-21: Skip Stop #3, Reschedule Stop #4
  const skipRes = await reqJson(baseUrl, `/api/carols/schedules/${scheduleIds[2]}/skip`, {
    method: 'POST',
    token: coordToken,
    body: { reason: 'Family travelling' }
  });
  assert.equal(skipRes.status, 200);

  const tomorrow = pubLive.tomorrow;
  const reschedRes = await reqJson(baseUrl, `/api/carols/schedules/${scheduleIds[3]}/reschedule`, {
    method: 'POST',
    token: coordToken,
    body: { newDate: tomorrow, newTime: '8:30 PM', reason: 'Requested tomorrow slot' }
  });
  assert.equal(reschedRes.status, 200);

  // Steps 22-23: Pause Event then Resume Event
  const pauseRes = await reqJson(baseUrl, `/api/events/${eventId}/pause`, {
    method: 'POST',
    token: coordToken,
    body: { reason: 'Hot chocolate & fellowship break' }
  });
  assert.equal(pauseRes.data.snapshot.activeEvent.status, 'PAUSED');

  const resumeRes = await reqJson(baseUrl, `/api/events/${eventId}/resume`, {
    method: 'POST',
    token: coordToken,
    body: {}
  });
  assert.equal(resumeRes.data.snapshot.activeEvent.status, 'LIVE');

  // Step 24-26: Complete final stop -> mark event completed -> public sees completed state
  const compEventRes = await reqJson(baseUrl, `/api/events/${eventId}/complete`, {
    method: 'POST',
    token: coordToken,
    body: {}
  });
  assert.equal(compEventRes.status, 200);
  assert.equal(compEventRes.data.snapshot.activeEvent.status, 'COMPLETED');
  assert.equal(compEventRes.data.snapshot.currentLocation.status, 'COMPLETED FOR TODAY');

  // Server Restart Recovery Simulation (close pool & HTTP server, recreate fresh from MySQL)
  ws.close();
  for (const client of wss.clients) client.terminate();
  wss.close();
  server.closeAllConnections?.();
  await new Promise((r) => server.close(r));
  await db.close();

  db = createDatabasePool(config, logger);
  app = createExpressApp({ db, config, logger, skipRateLimitForTests: true });
  server = http.createServer(app);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  port = server.address().port;
  baseUrl = `http://127.0.0.1:${port}`;

  const recoveredPub = (await reqJson(baseUrl, '/api/carols/public-snapshot')).data;
  assert.equal(recoveredPub.activeEvent.status, 'COMPLETED');
  assert.equal(recoveredPub.currentLocation.status, 'COMPLETED FOR TODAY');

  // Step 27: Verify audit logs recorded key operational actions
  const [auditRows] = await db.pool.execute('SELECT action FROM audit_logs ORDER BY id ASC');
  const actions = auditRows.map((a) => a.action);
  for (const expectedAction of [
    'USER_LOGIN',
    'EVENT_CREATED',
    'HOUSE_CREATED',
    'SCHEDULE_CREATED',
    'EVENT_STARTED',
    'MOVED_TO_NEXT_HOUSE',
    'PICKUP_REQUESTED',
    'PICKUP_STATUS_UPDATED',
    'HOUSE_SKIPPED',
    'HOUSE_RESCHEDULED',
    'EVENT_PAUSED',
    'EVENT_RESUMED',
    'EVENT_COMPLETED'
  ]) {
    assert.ok(actions.includes(expectedAction), `Expected audit log action missing: ${expectedAction}`);
  }
});
