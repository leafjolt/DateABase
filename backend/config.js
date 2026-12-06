const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '.env'), quiet: true });

const isProd = process.env.NODE_ENV === 'production';

const config = {
  isProd,
  isTest: process.env.NODE_ENV === 'test',
  port: Number(process.env.PORT) || 3000,
  sessionSecret: process.env.SESSION_SECRET || (isProd ? null : 'dev-only-insecure-secret'),
  dataDir: path.resolve(__dirname, process.env.DATA_DIR || './data'),
  appUrl: (process.env.APP_URL || 'http://localhost:3000').replace(/\/$/, ''),
  gmailUser: process.env.GMAIL_USER || '',
  // Shown on the privacy page for questions and deletion requests.
  contactEmail: process.env.CONTACT_EMAIL || process.env.GMAIL_USER || '',
  gmailClientId: process.env.GMAIL_CLIENT_ID || '',
  gmailClientSecret: process.env.GMAIL_CLIENT_SECRET || '',
  gmailRefreshToken: process.env.GMAIL_REFRESH_TOKEN || '',
  timeZone: 'America/Chicago',
};

if (isProd && !config.sessionSecret) {
  throw new Error('SESSION_SECRET must be set in production');
}

module.exports = config;
