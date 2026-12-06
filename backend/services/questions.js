const { now } = require('../db');

const MAX_ACTIVE = 5;

function active(db, userId) {
  return db.prepare(`
    SELECT id, question, position FROM Question
    WHERE user_id = ? AND archivedAt IS NULL ORDER BY position, id
  `).all(userId);
}

/** Returns false if the user already has the max number of active questions. */
function add(db, userId, text) {
  return db.transaction(() => {
    const qs = active(db, userId);
    if (qs.length >= MAX_ACTIVE) return false;
    const pos = qs.length ? Math.max(...qs.map((q) => q.position)) + 1 : 0;
    db.prepare('INSERT INTO Question (user_id, question, position) VALUES (?, ?, ?)').run(userId, text, pos);
    return true;
  })();
}

/** Archive the old question and insert the edited text in its place. Returns false if not found. */
function edit(db, userId, questionId, text) {
  return db.transaction(() => {
    const q = db.prepare('SELECT * FROM Question WHERE id = ? AND user_id = ? AND archivedAt IS NULL').get(questionId, userId);
    if (!q) return false;
    if (q.question === text) return true;
    db.prepare('UPDATE Question SET archivedAt = ? WHERE id = ?').run(now(), q.id);
    db.prepare('INSERT INTO Question (user_id, question, position) VALUES (?, ?, ?)').run(userId, text, q.position);
    return true;
  })();
}

function archive(db, userId, questionId) {
  return db.prepare('UPDATE Question SET archivedAt = ? WHERE id = ? AND user_id = ? AND archivedAt IS NULL')
    .run(now(), questionId, userId).changes === 1;
}

/** Swap a question with its neighbour. dir = 'up' | 'down'. */
function move(db, userId, questionId, dir) {
  return db.transaction(() => {
    const qs = active(db, userId);
    const i = qs.findIndex((q) => q.id === questionId);
    const j = dir === 'up' ? i - 1 : i + 1;
    if (i < 0 || j < 0 || j >= qs.length) return false;
    // Renumber densely so equal positions can't get stuck.
    [qs[i], qs[j]] = [qs[j], qs[i]];
    const set = db.prepare('UPDATE Question SET position = ? WHERE id = ?');
    qs.forEach((q, idx) => set.run(idx, q.id));
    return true;
  })();
}

module.exports = { MAX_ACTIVE, active, add, edit, archive, move };
