const mysql = require('mysql2/promise');

function createDatabasePool(config, logger) {
  const baseOpts = {
    waitForConnections: true,
    connectionLimit: config.db.connectionLimit,
    maxIdle: Math.max(2, Math.floor(config.db.connectionLimit / 2)),
    idleTimeout: config.db.idleTimeoutMs,
    queueLimit: 0,
    enableKeepAlive: true,
    keepAliveInitialDelay: 10000,
    timezone: 'Z',
    dateStrings: ['DATE'],
    decimalNumbers: true
  };

  if (config.db.ssl) {
    baseOpts.ssl = { rejectUnauthorized: true };
  }

  const pool = config.db.url
    ? mysql.createPool({ uri: config.db.url, ...baseOpts })
    : mysql.createPool({
        host: config.db.host,
        port: config.db.port,
        database: config.db.database,
        user: config.db.user,
        password: config.db.password,
        ...baseOpts
      });

  pool.on('error', (err) => {
    logger?.error('MySQL pool error event', { code: err.code, message: err.message });
  });

  async function query(sql, params = []) {
    const [rows] = await pool.execute(sql, params);
    return rows;
  }

  async function withTransaction(workFn, maxRetries = 2) {
    let attempt = 0;
    while (true) {
      const conn = await pool.getConnection();
      try {
        await conn.beginTransaction();
        const result = await workFn(conn);
        await conn.commit();
        return result;
      } catch (err) {
        try {
          await conn.rollback();
        } catch {
          // Ignore rollback secondary error
        }
        const transient = err && (err.code === 'ER_LOCK_DEADLOCK' || err.errno === 1213);
        if (transient && attempt < maxRetries) {
          attempt += 1;
          await new Promise((r) => setTimeout(r, 40 * attempt));
          continue;
        }
        throw err;
      } finally {
        conn.release();
      }
    }
  }

  async function checkHealth() {
    const [rows] = await pool.query('SELECT 1 AS ok');
    return Boolean(rows && rows[0] && rows[0].ok === 1);
  }

  async function close() {
    await pool.end();
  }

  return {
    pool,
    query,
    withTransaction,
    checkHealth,
    close
  };
}

module.exports = { createDatabasePool };
