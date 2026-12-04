const { now } = require('../db');
const matches = require('./matches');

/**
 * Create a date request between matched, active users.
 * @returns {{ok:true,id:number}|{ok:false,error:'notMatched'|'past'|'pending'}}
 */
function create(db, { submitterId, recipientId, timeIso, info }) {
  if (!matches.areMatched(db, submitterId, recipientId)) return { ok: false, error: 'notMatched' };
  const other = db.prepare('SELECT isActive FROM User WHERE id = ?').get(recipientId);
  if (!other || !other.isActive) return { ok: false, error: 'notMatched' };
  if (timeIso <= now()) return { ok: false, error: 'past' };
  try {
    const r = db.prepare('INSERT INTO "Date" (submitter_id, recipient_id, time, info) VALUES (?, ?, ?, ?)')
      .run(submitterId, recipientId, timeIso, info);
    return { ok: true, id: Number(r.lastInsertRowid) };
  } catch (e) {
    if (e.code === 'SQLITE_CONSTRAINT_UNIQUE') return { ok: false, error: 'pending' };
    throw e;
  }
}

const COLS = `d.id, d.submitter_id, d.recipient_id, d.time, d.info, d.response, d.createdAt, d.respondedAt,
  o.id AS otherId, o.firstName, o.lastName, o.pictureUrl`;

function incoming(db, me) {
  return db.prepare(`
    SELECT ${COLS} FROM "Date" d JOIN User o ON o.id = d.submitter_id
    WHERE d.recipient_id = ? AND o.isActive = 1
    ORDER BY (d.response = 'not responded') DESC, d.time DESC
  `).all(me);
}

function outgoing(db, me) {
  return db.prepare(`
    SELECT ${COLS} FROM "Date" d JOIN User o ON o.id = d.recipient_id
    WHERE d.submitter_id = ? AND o.isActive = 1
    ORDER BY (d.response = 'not responded') DESC, d.time DESC
  `).all(me);
}

function upcoming(db, me) {
  return db.prepare(`
    SELECT ${COLS} FROM "Date" d
    JOIN User o ON o.id = CASE WHEN d.submitter_id = @me THEN d.recipient_id ELSE d.submitter_id END
    WHERE (d.submitter_id = @me OR d.recipient_id = @me)
      AND d.response = 'accepted' AND d.time > @now AND o.isActive = 1
    ORDER BY d.time
  `).all({ me, now: now() });
}

/**
 * Recipient accepts/denies a pending request from an active sender.
 * Accepting requires the time to still be in the future.
 * @returns {{ok:true,date:object}|{ok:false,error:'notFound'|'expired'}}
 */
function respond(db, me, id, response) {
  const d = db.prepare(`
    SELECT d.* FROM "Date" d JOIN User s ON s.id = d.submitter_id
    WHERE d.id = ? AND d.recipient_id = ? AND d.response = 'not responded' AND s.isActive = 1
  `).get(id, me);
  if (!d) return { ok: false, error: 'notFound' };
  const t = now();
  if (response === 'accepted' && d.time <= t) return { ok: false, error: 'expired' };
  db.prepare('UPDATE "Date" SET response = ?, respondedAt = ? WHERE id = ?').run(response, t, id);
  return { ok: true, date: { ...d, response } };
}

function cancel(db, me, id) {
  return db.prepare(`
    UPDATE "Date" SET response = 'cancelled', respondedAt = ?
    WHERE id = ? AND submitter_id = ? AND response = 'not responded'
  `).run(now(), id, me).changes === 1;
}

module.exports = { create, incoming, outgoing, upcoming, respond, cancel };
