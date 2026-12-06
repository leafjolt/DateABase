const crypto = require('crypto');
const { now } = require('../db');

/** How long each kind of emailed link stays valid. */
const TTL_MS = { verify: 24 * 60 * 60 * 1000, reset: 60 * 60 * 1000 };

const hash = (token) => crypto.createHash('sha256').update(token).digest('hex');

/**
 * Create a one-time token for the user and return it (the raw value goes in
 * the emailed link; only its hash is stored). Earlier unused tokens of the same
 * purpose stop working.
 */
function issue(db, userId, purpose) {
  const token = crypto.randomBytes(32).toString('base64url');
  const t = now();
  db.transaction(() => {
    db.prepare('UPDATE EmailToken SET usedAt = ? WHERE user_id = ? AND purpose = ? AND usedAt IS NULL').run(t, userId, purpose);
    db.prepare('INSERT INTO EmailToken (user_id, purpose, tokenHash, expiresAt, createdAt) VALUES (?, ?, ?, ?, ?)')
      .run(userId, purpose, hash(token), new Date(Date.now() + TTL_MS[purpose]).toISOString(), t);
  })();
  return token;
}

/** The token row if it is unused and unexpired, else null. Does not use it up. */
function find(db, token, purpose) {
  if (typeof token !== 'string' || token.length < 20 || token.length > 100) return null;
  return db.prepare(
    'SELECT * FROM EmailToken WHERE tokenHash = ? AND purpose = ? AND usedAt IS NULL AND expiresAt > ?'
  ).get(hash(token), purpose, now()) || null;
}

/**
 * Use up a token found with find(), along with every other unused token of the
 * same purpose for that user. Returns false if it was already used (a race).
 */
function consume(db, row) {
  const t = now();
  const ok = db.prepare('UPDATE EmailToken SET usedAt = ? WHERE id = ? AND usedAt IS NULL').run(t, row.id).changes === 1;
  if (ok) {
    db.prepare('UPDATE EmailToken SET usedAt = ? WHERE user_id = ? AND purpose = ? AND usedAt IS NULL').run(t, row.user_id, row.purpose);
  }
  return ok;
}

/** True if a token of this purpose was issued to the user within the last `ms`. */
function issuedWithin(db, userId, purpose, ms) {
  const since = new Date(Date.now() - ms).toISOString();
  return Boolean(db.prepare('SELECT 1 FROM EmailToken WHERE user_id = ? AND purpose = ? AND createdAt > ?').get(userId, purpose, since));
}

module.exports = { issue, find, consume, issuedWithin, TTL_MS };
