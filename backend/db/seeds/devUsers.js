// Local-only fake users for trying the site. Run: npm run seed:dev
// Every seeded account uses the password "password123".
const path = require('path');
const fs = require('fs');
const bcrypt = require('bcryptjs');
const config = require('../../config');
const { openDb } = require('..');

if (config.isProd) {
  console.error('Refusing to seed fake users in production.');
  process.exit(1);
}

const db = openDb(path.join(config.dataDir, 'dateabase.db'));
const hash = bcrypt.hashSync('password123', 10);
const year = new Date().getFullYear();
const majors = db.prepare('SELECT id, name FROM Major').all();
const majorId = (name) => majors.find((m) => m.name === name).id;

// Copy the default avatar as a stand-in picture so seeded profiles count as complete.
const uploadDir = path.join(config.dataDir, 'uploads');
fs.mkdirSync(uploadDir, { recursive: true });

const people = [
  ['alex', 'Alex', 'Rivera', 'man', ['woman'], 'Computer Science', 1, 'he/him'],
  ['bea', 'Bea', 'Nguyen', 'woman', ['man', 'woman'], 'Biology', 2, 'she/her'],
  ['casey', 'Casey', 'Park', 'nonbinary', ['man', 'woman', 'nonbinary'], 'Philosophy', 0, 'they/them'],
  ['dana', 'Dana', 'Lopez', 'woman', ['man'], 'Economics', 3, ''],
  ['eli', 'Eli', 'Thompson', 'man', ['man'], 'Music', 1, 'he/him'],
  ['fran', 'Fran', 'Okafor', 'woman', ['woman', 'nonbinary'], 'Neuroscience', 2, 'she/they'],
];

const insert = db.transaction(() => {
  for (const [handle, first, last, gender, interests, major, yOff, pronouns] of people) {
    const email = `${handle}@trinity.edu`;
    if (db.prepare('SELECT 1 FROM User WHERE email = ?').get(email)) continue;
    const pic = `${'00000000-0000-4000-8000-' + String(people.findIndex((p) => p[0] === handle)).padStart(12, '0')}.png`;
    // 1x1 PNG placeholder
    fs.writeFileSync(path.join(uploadDir, pic), Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/5+hHgAHggJ/PchI7wAAAABJRU5ErkJggg==', 'base64'));
    const id = db.prepare(`INSERT INTO User (email, firstName, lastName, passwordHash, pictureUrl, year, gender, pronouns, bio, isPublic, emailVerifiedAt)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`).run(
      email, first, last, hash, `/uploads/${pic}`, year + yOff, gender, pronouns || null,
      `Hi, I'm ${first}! Seeded test profile.`, new Date().toISOString()).lastInsertRowid;
    db.prepare('INSERT INTO UserMajor (user_id, major_id) VALUES (?, ?)').run(id, majorId(major));
    interests.forEach((g) => db.prepare('INSERT INTO UserInterest (user_id, gender) VALUES (?, ?)').run(id, g));
    db.prepare('INSERT INTO Question (user_id, question, position) VALUES (?, ?, 0), (?, ?, 1)').run(
      id, "What's your ideal Saturday?", id, 'Best spot on campus?');
  }
});
insert();
console.log(`Seeded ${people.length} dev users (password: password123). e.g. alex@trinity.edu`);
