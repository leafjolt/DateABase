const PAGE_SIZE = 24;

function escapeLike(s) {
  return s.replace(/[\\%_]/g, (c) => `\\${c}`);
}

/**
 * Search public, active profiles (excluding `me`).
 * @param {{genders:string[], years:number[], majorId:number|null, q:string, page:number}} f
 */
function search(db, me, f) {
  const where = ['u.isActive = 1', 'u.isPublic = 1', 'u.id <> @me'];
  const params = { me };

  if (f.genders.length) {
    where.push(`u.gender IN (${f.genders.map((_, i) => `@g${i}`).join(',')})`);
    f.genders.forEach((g, i) => { params[`g${i}`] = g; });
  }
  if (f.years.length) {
    where.push(`u.year IN (${f.years.map((_, i) => `@y${i}`).join(',')})`);
    f.years.forEach((y, i) => { params[`y${i}`] = y; });
  }
  if (f.majorId) {
    where.push('EXISTS (SELECT 1 FROM UserMajor um WHERE um.user_id = u.id AND um.major_id = @major)');
    params.major = f.majorId;
  }
  if (f.q) {
    where.push("(u.firstName LIKE @q ESCAPE '\\' OR u.lastName LIKE @q ESCAPE '\\')");
    params.q = `%${escapeLike(f.q)}%`;
  }
  const whereSql = where.join(' AND ');

  const total = db.prepare(`SELECT COUNT(*) AS n FROM User u WHERE ${whereSql}`).get(params).n;
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const page = Math.min(Math.max(1, f.page || 1), pages);

  const rows = db.prepare(`
    SELECT u.id, u.firstName, substr(u.lastName, 1, 1) AS lastInitial, u.year, u.pronouns, u.pictureUrl,
           (SELECT group_concat(name, ' / ') FROM (
              SELECT m.name FROM UserMajor um JOIN Major m ON m.id = um.major_id
              WHERE um.user_id = u.id ORDER BY m.name)) AS majors,
           EXISTS (SELECT 1 FROM Application a WHERE a.submitter_id = @me AND a.recipient_id = u.id) AS applied
    FROM User u
    WHERE ${whereSql}
    ORDER BY u.updatedAt DESC, u.id DESC
    LIMIT @limit OFFSET @offset
  `).all({ ...params, limit: PAGE_SIZE, offset: (page - 1) * PAGE_SIZE });

  return { rows, total, page, pages };
}

/** Graduation years present among browseable users, for the filter. */
function visibleYears(db, me) {
  return db.prepare(`
    SELECT DISTINCT year FROM User
    WHERE isActive = 1 AND isPublic = 1 AND id <> ? AND year IS NOT NULL ORDER BY year
  `).all(me).map((r) => r.year);
}

module.exports = { search, visibleYears, PAGE_SIZE };
