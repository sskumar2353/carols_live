require('dotenv').config();
const fs = require('fs');
const path = require('path');
const mysql = require('mysql2/promise');
const { loadConfig } = require('../server/config/env');

async function main() {
  const args = new Set(process.argv.slice(2));
  const shouldSeed = args.has('--seed');
  const config = loadConfig(process.env);

  const conn = config.db.url
    ? await mysql.createConnection({ uri: config.db.url, multipleStatements: true, timezone: 'Z' })
    : await mysql.createConnection({
        host: config.db.host,
        port: config.db.port,
        user: config.db.user,
        password: config.db.password,
        multipleStatements: true,
        timezone: 'Z'
      });

  try {
    if (!config.db.url) {
      const safeDbName = config.db.database.replace(/[^a-zA-Z0-9_]/g, '');
      await conn.query(
        `CREATE DATABASE IF NOT EXISTS \`${safeDbName}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`
      );
      await conn.query(`USE \`${safeDbName}\``);
    }

    const migrationsDir = path.join(__dirname, '..', 'database', 'migrations');
    const files = fs
      .readdirSync(migrationsDir)
      .filter((f) => f.endsWith('.sql'))
      .sort();

    await conn.query(`
      CREATE TABLE IF NOT EXISTS \`schema_migrations\` (
        \`id\` INT UNSIGNED NOT NULL AUTO_INCREMENT,
        \`filename\` VARCHAR(255) NOT NULL,
        \`applied_at\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        PRIMARY KEY (\`id\`),
        UNIQUE KEY \`uq_schema_migrations_filename\` (\`filename\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    const [appliedRows] = await conn.query('SELECT filename FROM schema_migrations');
    const applied = new Set(appliedRows.map((r) => r.filename));

    for (const file of files) {
      if (applied.has(file)) {
        console.log(`Skipping already-applied migration: ${file}`);
        continue;
      }
      const sql = fs.readFileSync(path.join(migrationsDir, file), 'utf8');
      console.log(`Applying migration: ${file}`);
      await conn.query(sql);
      await conn.execute('INSERT INTO schema_migrations (filename) VALUES (?)', [file]);
      console.log(`Applied migration: ${file}`);
    }

    if (shouldSeed) {
      const seedPath = path.join(__dirname, '..', 'database', 'seeds', 'seed.sql');
      if (fs.existsSync(seedPath)) {
        const seedSql = fs.readFileSync(seedPath, 'utf8');
        console.log('Applying database/seeds/seed.sql...');
        await conn.query(seedSql);
        console.log('Seed applied successfully.');
      }
    }

    console.log('Database migration completed.');
  } finally {
    await conn.end();
  }
}

main().catch((err) => {
  console.error('Migration failed:', err.message);
  process.exit(1);
});
