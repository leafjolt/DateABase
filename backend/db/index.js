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
  seedMajors(db);
  return db;
}

/** ISO-8601 UTC timestamp matching the schema's DEFAULT format. */
function now() {
  return new Date().toISOString();
}

module.exports = { openDb, now };
