function list(db, me) {
  return db.prepare(`
    SELECT o.id, o.firstName, o.lastName, o.email, o.pictureUrl, o.year, MIN(a.respondedAt) AS matchedAt
    FROM Application a
    JOIN User o ON o.id = CASE WHEN a.submitter_id = @me THEN a.recipient_id ELSE a.submitter_id END
    WHERE a.response = 'accepted'
      AND (a.submitter_id = @me OR a.recipient_id = @me)
      AND o.isActive = 1
    GROUP BY o.id
    ORDER BY matchedAt DESC
  `).all({ me });
}

function areMatched(db, a, b) {
  return Boolean(db.prepare(`
    SELECT 1 FROM Application
    WHERE response = 'accepted'
      AND ((submitter_id = @a AND recipient_id = @b) OR (submitter_id = @b AND recipient_id = @a))
  `).get({ a, b }));
}

module.exports = { list, areMatched };
