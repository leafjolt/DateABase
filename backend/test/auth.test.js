const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const Database = require('better-sqlite3');
const { setup, signup, mailToken, csrfFrom, userId, request } = require('./helpers');
const { migrate } = require('../db');

async function postForm(agent, pageUrl, url, body) {
  const page = await agent.get(pageUrl);
  return agent.post(url).type('form').send({ _csrf: csrfFrom(page.text), ...body });
}

test('unverified users can only reach /verify until they click the emailed link', async () => {
  const { app, db } = setup();
  const agent = await signup(app, 'una', { verify: false });

  for (const url of ['/', '/profile/edit', '/matches', '/settings']) {
    const res = await agent.get(url);
    assert.equal(res.status, 302, url);
    assert.equal(res.headers.location, '/verify', url);
  }
  const page = await agent.get('/verify');
  assert.match(page.text, /una@trinity\.edu/);
  assert.doesNotMatch(page.text, /href="\/matches"/, 'nav is hidden while unverified');
  assert.equal((await agent.get('/privacy')).status, 200);

  // Resend is limited to one email a minute.
  const token1 = await mailToken(app, 'una@trinity.edu', 'verifyEmail');
  await postForm(agent, '/verify', '/verify/resend', {});
  assert.equal(app.locals.mailer.outbox.filter((m) => m.template === 'verifyEmail').length, 1);

  const res = await agent.get(`/verify/${token1}`);
  assert.equal(res.headers.location, '/profile/edit');
  assert.ok(db.prepare('SELECT emailVerifiedAt FROM User WHERE id = ?').get(userId(db, 'una')).emailVerifiedAt);
  assert.equal((await agent.get('/profile/edit')).status, 200);

  // A link only works once.
  assert.equal((await request(app).get(`/verify/${token1}`)).status, 400);
});

test('expired and made-up verification links are rejected', async () => {
  const { app, db } = setup();
  await signup(app, 'exp', { verify: false });
  const token = await mailToken(app, 'exp@trinity.edu', 'verifyEmail');
  db.prepare("UPDATE EmailToken SET expiresAt = '2000-01-01T00:00:00.000Z'").run();
  assert.equal((await request(app).get(`/verify/${token}`)).status, 400);
  assert.equal((await request(app).get('/verify/not-a-real-token-at-all-xxxxxxxx')).status, 400);
});

test('signing up with an unverified email takes the account over; a verified one is refused', async () => {
  const { app, db } = setup();
  const squatter = await signup(app, 'jane', { verify: false });
  const oldToken = await mailToken(app, 'jane@trinity.edu', 'verifyEmail');

  // The real owner signs up with the same address.
  const owner = request.agent(app);
  const res = await postForm(owner, '/signup', '/signup', {
    email: 'jane@trinity.edu', firstName: 'Jane', lastName: 'Real', password: 'realpassword', confirm: 'realpassword',
  });
  assert.equal(res.headers.location, '/verify');
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM User').get().n, 1);
  assert.equal(db.prepare("SELECT lastName FROM User WHERE email = 'jane@trinity.edu'").get().lastName, 'Real');

  // The squatter is signed out and their link no longer works.
  assert.equal((await squatter.get('/verify')).headers.location, '/login');
  assert.equal((await request(app).get(`/verify/${oldToken}`)).status, 400);

  // Once verified, the address can't be taken again.
  for (let i = 0; i < 200 && app.locals.mailer.outbox.filter((m) => m.template === 'verifyEmail').length < 2; i++) {
    await new Promise((r) => setTimeout(r, 5));
  }
  await owner.get(`/verify/${await mailToken(app, 'jane@trinity.edu', 'verifyEmail')}`);
  const again = await postForm(request.agent(app), '/signup', '/signup', {
    email: 'jane@trinity.edu', firstName: 'X', lastName: 'Y', password: 'password123', confirm: 'password123',
  });
  assert.equal(again.status, 400);
  assert.match(again.text, /already exists/);
});

test('forgot password does not reveal whether an account exists', async () => {
  const { app } = setup();
  const res = await postForm(request.agent(app), '/forgot', '/forgot', { email: 'nobody@trinity.edu' });
  assert.equal(res.status, 200);
  assert.match(res.text, /If there(&#39;|')s an account for/);
  await new Promise((r) => setTimeout(r, 50));
  assert.equal(app.locals.mailer.outbox.filter((m) => m.template === 'passwordReset').length, 0);
});

test('password reset sets a new password, signs out old sessions, and works once', async () => {
  const { app } = setup();
  const oldSession = await signup(app, 'rita');
  assert.equal((await oldSession.get('/matches')).status, 200);

  await postForm(request.agent(app), '/forgot', '/forgot', { email: 'rita@trinity.edu' });
  const token = await mailToken(app, 'rita@trinity.edu', 'passwordReset');

  const browser = request.agent(app);
  const form = await browser.get(`/reset/${token}`);
  assert.equal(form.status, 200);
  let res = await browser.post(`/reset/${token}`).type('form').send({ _csrf: csrfFrom(form.text), password: 'newpassword1', confirm: 'nope' });
  assert.equal(res.status, 400);
  assert.match(res.text, /don(&#39;|')t match/);
  res = await browser.post(`/reset/${token}`).type('form').send({ _csrf: csrfFrom(form.text), password: 'newpassword1', confirm: 'newpassword1' });
  assert.equal(res.headers.location, '/login');

  assert.equal((await oldSession.get('/matches')).headers.location, '/login', 'old session signed out');
  assert.equal((await request(app).get(`/reset/${token}`)).status, 400, 'link works once');

  const bad = await postForm(request.agent(app), '/login', '/login', { email: 'rita@trinity.edu', password: 'password123' });
  assert.equal(bad.status, 400);
  const good = await postForm(request.agent(app), '/login', '/login', { email: 'rita@trinity.edu', password: 'newpassword1' });
  assert.equal(good.headers.location, '/');
});

test('resetting the password also verifies the email', async () => {
  const { app, db } = setup();
  await signup(app, 'vic', { verify: false });
  await postForm(request.agent(app), '/forgot', '/forgot', { email: 'vic@trinity.edu' });
  const token = await mailToken(app, 'vic@trinity.edu', 'passwordReset');
  const browser = request.agent(app);
  const form = await browser.get(`/reset/${token}`);
  await browser.post(`/reset/${token}`).type('form').send({ _csrf: csrfFrom(form.text), password: 'newpassword1', confirm: 'newpassword1' });
  assert.ok(db.prepare('SELECT emailVerifiedAt FROM User WHERE id = ?').get(userId(db, 'vic')).emailVerifiedAt);
});

test('migration adds the new columns and grandfathers existing accounts as verified', () => {
  const db = new Database(':memory:');
  db.exec(`CREATE TABLE User (id INTEGER PRIMARY KEY, email TEXT NOT NULL UNIQUE, firstName TEXT, lastName TEXT,
    passwordHash TEXT, isPublic INTEGER NOT NULL DEFAULT 0, isActive INTEGER NOT NULL DEFAULT 1,
    createdAt TEXT NOT NULL, updatedAt TEXT)`);
  db.prepare("INSERT INTO User (email, createdAt) VALUES ('old@trinity.edu', '2026-12-05T00:00:00.000Z')").run();
  db.exec(fs.readFileSync(path.join(__dirname, '..', 'db', 'schema.sql'), 'utf8'));
  migrate(db);
  migrate(db); // safe to repeat
  const row = db.prepare('SELECT emailVerifiedAt, passwordChangedAt FROM User').get();
  assert.equal(row.emailVerifiedAt, '2026-12-05T00:00:00.000Z');
  assert.equal(row.passwordChangedAt, null);
});
