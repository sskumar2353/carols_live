require('dotenv').config();
const bcrypt = require('bcryptjs');
const { loadConfig } = require('../server/config/env');
const { createDatabasePool } = require('../server/db/pool');
const { normalizeMobile } = require('../server/auth');

async function upsertStaffAccount(conn, { name, mobile, passcode, roleCode }) {
  const cleanName = String(name || '').trim().slice(0, 100);
  const cleanMobile = normalizeMobile(mobile);
  const rawPasscode = String(passcode || '').trim();

  if (!cleanName || cleanName.length < 2) {
    throw new Error(`Invalid name for ${roleCode}`);
  }
  if (!cleanMobile || cleanMobile.length < 7 || cleanMobile.length > 20) {
    throw new Error(`Invalid mobile number for ${roleCode} (${cleanName})`);
  }
  if (!rawPasscode || rawPasscode.length < 6) {
    throw new Error(`Passcode for ${cleanName} (${roleCode}) must be at least 6 characters.`);
  }

  const passwordHash = await bcrypt.hash(rawPasscode, 12);

  const [roleRows] = await conn.execute('SELECT id FROM roles WHERE code = ?', [roleCode]);
  if (!roleRows.length) {
    throw new Error(`Role ${roleCode} missing in roles table. Run database/home_carols.sql or db:migrate first.`);
  }
  const roleId = roleRows[0].id;

  const [existing] = await conn.execute('SELECT id FROM users WHERE mobile = ?', [cleanMobile]);
  let userId;
  if (existing.length) {
    userId = existing[0].id;
    await conn.execute(
      `UPDATE users
       SET name = ?, password_hash = ?, status = 'ACTIVE', is_active = 1,
           failed_login_attempts = 0, locked_until = NULL, deleted_at = NULL
       WHERE id = ?`,
      [cleanName, passwordHash, userId]
    );
  } else {
    const [res] = await conn.execute(
      `INSERT INTO users (name, mobile, password_hash, status, is_active)
       VALUES (?, ?, ?, 'ACTIVE', 1)`,
      [cleanName, cleanMobile, passwordHash]
    );
    userId = res.insertId;
  }

  await conn.execute('DELETE FROM user_roles WHERE user_id = ?', [userId]);
  await conn.execute('INSERT INTO user_roles (user_id, role_id) VALUES (?, ?)', [userId, roleId]);
  await conn.execute(
    `INSERT INTO audit_logs (actor_id, action, entity_type, entity_id, metadata_json)
     VALUES (?, 'BOOTSTRAP_STAFF_ACCOUNT', 'USER', ?, ?)`,
    [userId, String(userId), JSON.stringify({ role: roleCode, mobile: cleanMobile })]
  );

  return { userId, name: cleanName, roleCode };
}

async function main() {
  const config = loadConfig(process.env);
  const adminName = process.env.ADMIN_NAME;
  const adminMobile = process.env.ADMIN_MOBILE;
  const adminPasscode = process.env.ADMIN_PASSCODE;

  if (!adminName || !adminMobile || !adminPasscode || adminPasscode === 'SET_SECURE_ADMIN_PASSCODE') {
    throw new Error(
      'Set ADMIN_NAME, ADMIN_MOBILE, and a strong ADMIN_PASSCODE in .env before running db:bootstrap-admin.'
    );
  }

  let coordinators = [];
  if (process.env.COORDINATORS_BOOTSTRAP_JSON) {
    coordinators = JSON.parse(process.env.COORDINATORS_BOOTSTRAP_JSON);
    if (!Array.isArray(coordinators) || coordinators.length > 5) {
      throw new Error('COORDINATORS_BOOTSTRAP_JSON must be a JSON array with at most 5 entries.');
    }
  }

  const db = createDatabasePool(config);
  try {
    const results = await db.withTransaction(async (conn) => {
      const out = [];
      out.push(
        await upsertStaffAccount(conn, {
          name: adminName,
          mobile: adminMobile,
          passcode: adminPasscode,
          roleCode: 'ADMIN'
        })
      );
      for (const coord of coordinators) {
        out.push(
          await upsertStaffAccount(conn, {
            name: coord.name,
            mobile: coord.mobile,
            passcode: coord.passcode,
            roleCode: 'COORDINATOR'
          })
        );
      }
      return out;
    });

    for (const r of results) {
      console.log(`Configured ${r.roleCode}: ${r.name} (user_id=${r.userId})`);
    }
  } finally {
    await db.close();
  }
}

main().catch((err) => {
  console.error('Bootstrap failed:', err.message);
  process.exit(1);
});
