const fs = require('fs');
const path = require('path');
const Database = require('better-sqlite3');
const { seedMajors } = require('./seeds/majors');

const schema = fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8');

/**
 * Open (or create) the app database, apply the schema and seed majors.
 * Pass ':memory:' for tests.
 */
function openDb(file) {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new Database(file);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  db.exec(schema);
  migrate(db);
  seedMajors(db);
  return db;
}

/**
 * Bring databases created before a schema change up to date. schema.sql only
 * creates missing tables, so new columns on existing tables are added here.
 * Safe to run on every start.
 */
function migrate(db) {
  const cols = new Set(db.prepare('PRAGMA table_info(User)').all().map((c) => c.name));
  db.transaction(() => {
    if (!cols.has('emailVerifiedAt')) {
      db.exec('ALTER TABLE User ADD COLUMN emailVerifiedAt TEXT');
      // Accounts made before email verification existed are grandfathered in.
      db.prepare('UPDATE User SET emailVerifiedAt = createdAt').run();
    }
    if (!cols.has('passwordChangedAt')) {
      db.exec('ALTER TABLE User ADD COLUMN passwordChangedAt TEXT');
    }
  })();
}

/** ISO-8601 UTC timestamp matching the schema's DEFAULT format. */
function now() {
  return new Date().toISOString();
}

module.exports = { openDb, migrate, now };
