const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { spawn, execFileSync } = require('child_process');
const mysql = require('mysql2/promise');

const MYSQL_BIN_DIR = process.env.MYSQL_BIN_DIR || 'C:\\Program Files\\MySQL\\MySQL Server 8.0\\bin';
const MYSQLD_EXE = path.join(MYSQL_BIN_DIR, 'mysqld.exe');
const MYSQL_EXE = path.join(MYSQL_BIN_DIR, 'mysql.exe');
const MYSQLDUMP_EXE = path.join(MYSQL_BIN_DIR, 'mysqldump.exe');

async function waitForMysql(port, timeoutMs = 30000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const conn = await mysql.createConnection({
        host: '127.0.0.1',
        port,
        user: 'root',
        password: ''
      });
      await conn.query('SELECT 1');
      await conn.end();
      return;
    } catch {
      await new Promise((r) => setTimeout(r, 400));
    }
  }
  throw new Error(`Isolated mysqld did not become ready on port ${port} within ${timeoutMs}ms`);
}

async function startIsolatedMysqlServer({ port = 33308 } = {}) {
  if (!fs.existsSync(MYSQLD_EXE)) {
    throw new Error(`mysqld.exe not found at ${MYSQLD_EXE}`);
  }

  const baseDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hc-mysql-test-'));
  const dataDir = path.join(baseDir, 'data');
  fs.mkdirSync(dataDir, { recursive: true });

  execFileSync(MYSQLD_EXE, ['--initialize-insecure', `--datadir=${dataDir}`], {
    stdio: 'pipe',
    timeout: 60000
  });

  const proc = spawn(
    MYSQLD_EXE,
    [
      `--datadir=${dataDir}`,
      `--port=${port}`,
      '--bind-address=127.0.0.1',
      '--mysqlx=0',
      '--console'
    ],
    {
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true
    }
  );

  try {
    await waitForMysql(port, 30000);
  } catch (err) {
    try {
      proc.kill('SIGKILL');
    } catch {
      // ignore
    }
    throw err;
  }

  async function bootstrapSqlFile(sqlPath = path.join(__dirname, '..', 'database', 'home_carols.sql')) {
    const sql = fs.readFileSync(sqlPath, 'utf8');
    const conn = await mysql.createConnection({
      host: '127.0.0.1',
      port,
      user: 'root',
      password: '',
      multipleStatements: true,
      timezone: 'Z'
    });
    try {
      await conn.query(sql);
    } finally {
      await conn.end();
    }
  }

  function makeTestConfig(overrides = {}) {
    const jwtSecret = crypto.randomBytes(32).toString('hex');
    const refreshSecret = crypto.randomBytes(32).toString('hex');
    return {
      nodeEnv: 'test',
      isProd: false,
      isTest: true,
      port: 0,
      trustProxy: 0,
      frontendUrl: 'http://localhost:5173',
      timezone: 'Asia/Kolkata',
      churchName: "The Potter's Church",
      carolGroupName: 'Christmas Carols Live',
      churchArea: 'Laxmi Arcade, ICICI Building, 5th Phase KPHB, Hyderabad',
      db: {
        url: '',
        host: '127.0.0.1',
        port,
        database: 'home_carols',
        user: 'root',
        password: '',
        connectionLimit: 10,
        idleTimeoutMs: 30000,
        ssl: false
      },
      auth: {
        jwtSecret,
        usingEphemeralJwt: false,
        jwtExpiresIn: '15m',
        refreshSecret,
        usingEphemeralRefresh: false,
        refreshTokenExpiresDays: 14,
        maxFailedAttempts: 5,
        lockoutMinutes: 15,
        ...(overrides.auth || {})
      },
      retention: {
        gpsDays: 7,
        pickupDays: 30,
        expiredAnnouncementDays: 14,
        refreshTokenDays: 30
      },
      otp: {
        providerUrl: '',
        apiKey: '',
        ...(overrides.otp || {})
      }
    };
  }

  async function stop() {
    try {
      const conn = await mysql.createConnection({
        host: '127.0.0.1',
        port,
        user: 'root',
        password: ''
      });
      await conn.query('SHUTDOWN');
      await conn.end();
    } catch {
      // Fallback to signal kill
    }

    if (!proc.killed) {
      await new Promise((resolve) => {
        const timer = setTimeout(() => {
          try {
            proc.kill('SIGKILL');
          } catch {
            // ignore
          }
          resolve();
        }, 3000);
        if (proc.exitCode !== null) {
          clearTimeout(timer);
          return resolve();
        }
        proc.once('exit', () => {
          clearTimeout(timer);
          resolve();
        });
      });
    }
    try {
      fs.rmSync(baseDir, { recursive: true, force: true });
    } catch {
      // Ignore temporary Windows lock
    }
  }

  return {
    port,
    baseDir,
    dataDir,
    mysqlExe: MYSQL_EXE,
    mysqldumpExe: MYSQLDUMP_EXE,
    bootstrapSqlFile,
    makeTestConfig,
    stop
  };
}

module.exports = { startIsolatedMysqlServer };
