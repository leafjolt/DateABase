const path = require('path');
const Database = require('better-sqlite3');
const session = require('express-session');
const SqliteStore = require('better-sqlite3-session-store')(session);
const config = require('./config');
const { openDb } = require('./db');
const { createMailer, gmailConfigured } = require('./services/mailer');
const { createApp } = require('./app');

const db = openDb(path.join(config.dataDir, 'dateabase.db'));
const sessionStore = new SqliteStore({
  client: new Database(path.join(config.dataDir, 'sessions.db')),
  expired: { clear: true, intervalMs: 15 * 60 * 1000 },
});
const mailer = createMailer(config);
console.log(gmailConfigured(config)
  ? `[mail] sending via Gmail API as ${config.gmailUser}`
  : '[mail] Gmail API not configured; emails will be logged to the console');
const app = createApp({ db, sessionStore, mailer, uploadDir: path.join(config.dataDir, 'uploads') });

app.listen(config.port, () => {
  console.log(`DateABase listening on port ${config.port} (data: ${config.dataDir})`);
});
