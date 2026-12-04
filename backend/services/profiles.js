const { now } = require('../db');

function isComplete(db, userId) {
  return Boolean(db.prepare(`
    SELECT u.pictureUrl IS NOT NULL AND u.year IS NOT NULL AND u.gender IS NOT NULL
           AND EXISTS (SELECT 1 FROM UserMajor m WHERE m.user_id = u.id) AS complete
    FROM User u WHERE u.id = ?
  `).get(userId)?.complete);
}

/** Human-readable list of what's missing for a complete profile. */
function missingFields(db, userId) {
  const u = db.prepare('SELECT pictureUrl, year, gender FROM User WHERE id = ?').get(userId);
  const hasMajor = db.prepare('SELECT 1 FROM UserMajor WHERE user_id = ?').get(userId);
  const missing = [];
  if (!u.pictureUrl) missing.push('picture');
  if (!u.year) missing.push('graduation year');
  if (!hasMajor) missing.push('major');
  if (!u.gender) missing.push('gender');
  return missing;
}

function majorsFor(db, userId) {
  return db.prepare(`
    SELECT m.id, m.name FROM UserMajor um JOIN Major m ON m.id = um.major_id
    WHERE um.user_id = ? ORDER BY m.name
  `).all(userId);
}

function interestsFor(db, userId) {
  return db.prepare('SELECT gender FROM UserInterest WHERE user_id = ? ORDER BY gender').all(userId).map((r) => r.gender);
}

/** Full profile for display/editing. */
function getProfile(db, userId) {
  const u = db.prepare('SELECT * FROM User WHERE id = ?').get(userId);
  if (!u) return null;
  u.majors = majorsFor(db, userId);
  u.interests = interestsFor(db, userId);
  return u;
}

function allMajors(db) {
  return db.prepare('SELECT id, name FROM Major ORDER BY name').all();
}

function majorIdsExist(db, ids) {
  if (!ids.length) return true;
  const n = db.prepare(`SELECT COUNT(*) AS n FROM Major WHERE id IN (${ids.map(() => '?').join(',')})`).get(...ids).n;
  return n === ids.length;
}

/** Save profile fields, majors and interests; auto-hide if no longer complete. */
function update(db, userId, { year, gender, pronouns, bio, majorIds, interests }) {
  db.transaction(() => {
    db.prepare('UPDATE User SET year = ?, gender = ?, pronouns = ?, bio = ?, updatedAt = ? WHERE id = ?')
      .run(year, gender, pronouns || null, bio || null, now(), userId);
    db.prepare('DELETE FROM UserMajor WHERE user_id = ?').run(userId);
    const addMajor = db.prepare('INSERT INTO UserMajor (user_id, major_id) VALUES (?, ?)');
    majorIds.forEach((m) => addMajor.run(userId, m));
    db.prepare('DELETE FROM UserInterest WHERE user_id = ?').run(userId);
    const addInterest = db.prepare('INSERT INTO UserInterest (user_id, gender) VALUES (?, ?)');
    interests.forEach((g) => addInterest.run(userId, g));
    if (!isComplete(db, userId)) db.prepare('UPDATE User SET isPublic = 0 WHERE id = ?').run(userId);
  })();
}

function setPicture(db, userId, pictureUrl) {
  db.prepare('UPDATE User SET pictureUrl = ?, updatedAt = ? WHERE id = ?').run(pictureUrl, now(), userId);
}

/** Returns false if trying to go public with an incomplete profile. */
function setVisibility(db, userId, isPublic) {
  if (isPublic && !isComplete(db, userId)) return false;
  db.prepare('UPDATE User SET isPublic = ?, updatedAt = ? WHERE id = ?').run(isPublic ? 1 : 0, now(), userId);
  return true;
}

/** Is there an application between a and b in either direction? */
function haveApplication(db, a, b) {
  return Boolean(db.prepare(`
    SELECT 1 FROM Application
    WHERE (submitter_id = ? AND recipient_id = ?) OR (submitter_id = ? AND recipient_id = ?)
  `).get(a, b, b, a));
}

/** Visibility rules from DESIGN.md F2. */
function canView(db, viewerId, target) {
  if (!target) return false;
  if (target.id === viewerId) return true;
  if (!target.isActive) return false;
  if (target.isPublic) return true;
  return haveApplication(db, viewerId, target.id);
}

/** Can `me` see this picture file? Same rules as profiles, keyed by the file URL. */
function canViewPicture(db, viewerId, pictureUrl) {
  const owners = db.prepare('SELECT * FROM User WHERE pictureUrl = ?').all(pictureUrl);
  return owners.some((u) => canView(db, viewerId, u));
}

module.exports = {
  isComplete, missingFields, getProfile, allMajors, majorIdsExist, update,
  setPicture, setVisibility, canView, canViewPicture, haveApplication,
};
