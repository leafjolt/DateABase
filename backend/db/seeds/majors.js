// Trinity University undergraduate majors. Best-effort list; verify against the current catalog.
// Seeding is idempotent (INSERT OR IGNORE), so adding names here and restarting is safe.
const MAJORS = [
  'Accounting',
  'Anthropology',
  'Art History',
  'Biochemistry & Molecular Biology',
  'Biology',
  'Business Administration',
  'Business Analytics & Technology',
  'Chemistry',
  'Chinese Studies',
  'Classical Studies',
  'Communication',
  'Computer Science',
  'Economics',
  'Educational Studies',
  'Engineering Science',
  'English',
  'Entrepreneurship',
  'Environmental Studies',
  'Finance',
  'French Studies',
  'Geosciences',
  'German Studies',
  'Global Latinx Studies',
  'History',
  'Human Communication & Theatre',
  'International Studies',
  'Management',
  'Marketing',
  'Mathematics',
  'Music',
  'Neuroscience',
  'New Media',
  'Philosophy',
  'Physics',
  'Political Science',
  'Psychology',
  'Religion',
  'Russian',
  'Sociology',
  'Spanish',
  'Sport Management',
  'Studio Art',
  'Urban Studies',
  "Women's, Gender, & Sexuality Studies",
  'Undeclared',
];

function seedMajors(db) {
  const insert = db.prepare('INSERT OR IGNORE INTO Major (name) VALUES (?)');
  db.transaction(() => MAJORS.forEach((m) => insert.run(m)))();
}

module.exports = { seedMajors, MAJORS };
