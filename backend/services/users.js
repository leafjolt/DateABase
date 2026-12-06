const { now } = require('../db');

function findById(db, id) {
  return db.prepare('SELECT * FROM User WHERE id = ?').get(id);
}

function findByEmail(db, email) {
  return db.prepare('SELECT * FROM User WHERE email = ?').get(email);
}

/** Returns the new user id, or null if the email is taken. */
function create(db, { email, firstName, lastName, passwordHash }) {
  try {
    const r = db.prepare(
      'INSERT INTO User (email, firstName, lastName, passwordHash) VALUES (?, ?, ?, ?)'
    ).run(email, firstName, lastName, passwordHash);
    return Number(r.lastInsertRowid);
  } catch (e) {
    if (e.code === 'SQLITE_CONSTRAINT_UNIQUE') return null;
    throw e;
  }
}

/**
 * Hand an unverified account to a new signup with the same email. Unverified
 * accounts can't do anything yet, so nothing is lost; whoever clicks the link
 * sent to the inbox ends up owning it. Returns false if the account is verified.
 */
function reclaimUnverified(db, id, { firstName, lastName, passwordHash }) {
  const t = now();
  return db.prepare(`UPDATE User SET firstName = ?, lastName = ?, passwordHash = ?, passwordChangedAt = ?,
      isActive = 1, deactivatedAt = NULL, updatedAt = ?
    WHERE id = ? AND emailVerifiedAt IS NULL`).run(firstName, lastName, passwordHash, t, t, id).changes === 1;
}

function markVerified(db, id) {
  db.prepare('UPDATE User SET emailVerifiedAt = COALESCE(emailVerifiedAt, ?) WHERE id = ?').run(now(), id);
}

/** New password from a reset link. Proves inbox ownership, so it also verifies the email. */
function setPassword(db, id, passwordHash) {
  const t = now();
  db.prepare(`UPDATE User SET passwordHash = ?, passwordChangedAt = ?, emailVerifiedAt = COALESCE(emailVerifiedAt, ?)
    WHERE id = ?`).run(passwordHash, t, t, id);
}

function reactivate(db, id) {
  db.prepare('UPDATE User SET isActive = 1, deactivatedAt = NULL WHERE id = ?').run(id);
}

function deactivate(db, id) {
  db.prepare('UPDATE User SET isActive = 0, deactivatedAt = ? WHERE id = ?').run(now(), id);
}

/** Pending items needing my response, for the nav badges. */
function badgeCounts(db, me) {
  const inbox = db.prepare(`
    SELECT COUNT(*) AS n FROM Application a JOIN User s ON s.id = a.submitter_id
    WHERE a.recipient_id = ? AND a.response = 'not responded' AND s.isActive = 1
  `).get(me).n;
  const dates = db.prepare(`
    SELECT COUNT(*) AS n FROM "Date" d JOIN User s ON s.id = d.submitter_id
    WHERE d.recipient_id = ? AND d.response = 'not responded' AND s.isActive = 1 AND d.time > ?
  `).get(me, now()).n;
  return { inbox, dates };
}

module.exports = {
  findById, findByEmail, create, reclaimUnverified, markVerified, setPassword, reactivate, deactivate, badgeCounts,
};
