const { now } = require('../db');
const questions = require('./questions');

function existing(db, submitterId, recipientId) {
  return db.prepare('SELECT * FROM Application WHERE submitter_id = ? AND recipient_id = ?').get(submitterId, recipientId);
}

/**
 * Create an application with answers for every active question of the recipient.
 * @param {Record<number,string>} answers questionId -> answer text (already trimmed)
 * @returns {{ok:true,id:number}|{ok:false,error:string,fieldErrors?:object}}
 */
function submit(db, { submitterId, recipientId, message, answers }) {
  return db.transaction(() => {
    if (existing(db, submitterId, recipientId)) return { ok: false, error: 'already' };
    const qs = questions.active(db, recipientId);
    const fieldErrors = {};
    for (const q of qs) {
      const a = answers[q.id] || '';
      if (a.length < 1 || a.length > 1000) fieldErrors[`answer_${q.id}`] = 'Answer this question (up to 1000 characters).';
    }
    const extra = Object.keys(answers).map(Number).filter((id) => !qs.some((q) => q.id === id));
    if (extra.length) return { ok: false, error: 'questionsChanged' };
    if (Object.keys(fieldErrors).length) return { ok: false, error: 'invalid', fieldErrors };

    const id = Number(db.prepare('INSERT INTO Application (submitter_id, recipient_id, message) VALUES (?, ?, ?)')
      .run(submitterId, recipientId, message).lastInsertRowid);
    const ins = db.prepare('INSERT INTO Answer (question_id, application_id, answer) VALUES (?, ?, ?)');
    qs.forEach((q) => ins.run(q.id, id, answers[q.id]));
    return { ok: true, id };
  })();
}

const LIST_COLS = `
  a.id, a.message, a.response, a.createdAt, a.respondedAt,
  o.id AS otherId, o.firstName, o.lastName, o.pictureUrl, o.year
`;

function inbox(db, me) {
  return db.prepare(`
    SELECT ${LIST_COLS} FROM Application a JOIN User o ON o.id = a.submitter_id
    WHERE a.recipient_id = ? AND o.isActive = 1
    ORDER BY (a.response = 'not responded') DESC, a.createdAt DESC
  `).all(me);
}

function sent(db, me) {
  return db.prepare(`
    SELECT ${LIST_COLS} FROM Application a JOIN User o ON o.id = a.recipient_id
    WHERE a.submitter_id = ? AND o.isActive = 1
    ORDER BY a.createdAt DESC
  `).all(me);
}

/** Application detail if `me` is a party and the other party is active. */
function detail(db, me, id) {
  const app = db.prepare('SELECT * FROM Application WHERE id = ? AND (submitter_id = ? OR recipient_id = ?)').get(id, me, me);
  if (!app) return null;
  const otherId = app.submitter_id === me ? app.recipient_id : app.submitter_id;
  const other = db.prepare('SELECT * FROM User WHERE id = ? AND isActive = 1').get(otherId);
  if (!other) return null;
  app.answers = db.prepare(`
    SELECT q.question, an.answer FROM Answer an JOIN Question q ON q.id = an.question_id
    WHERE an.application_id = ? ORDER BY q.position, q.id
  `).all(id);
  app.iAmRecipient = app.recipient_id === me;
  return { app, other };
}

/** Recipient accepts/denies once. Returns the updated row or null. */
function respond(db, me, id, response) {
  const r = db.prepare(`
    UPDATE Application SET response = ?, respondedAt = ?
    WHERE id = ? AND recipient_id = ? AND response = 'not responded'
      AND EXISTS (SELECT 1 FROM User s WHERE s.id = submitter_id AND s.isActive = 1)
  `).run(response, now(), id, me);
  if (r.changes !== 1) return null;
  return db.prepare('SELECT * FROM Application WHERE id = ?').get(id);
}

module.exports = { existing, submit, inbox, sent, detail, respond };
