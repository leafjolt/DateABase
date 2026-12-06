const { test } = require('node:test');
const assert = require('node:assert/strict');
const { setup, signup, csrfFrom, userId, PNG, request } = require('./helpers');

const tick = () => new Promise((r) => setImmediate(r));

test('health check and landing page', async () => {
  const { app } = setup();
  assert.equal((await request(app).get('/healthz')).text, 'ok');
  const home = await request(app).get('/');
  assert.equal(home.status, 200);
  assert.match(home.text, /Sign up with your Trinity email/);
});

test('signup rejects non-Trinity emails and duplicates; login/logout work', async () => {
  const { app } = setup();
  const agent = request.agent(app);
  let page = await agent.get('/signup');
  let res = await agent.post('/signup').type('form').send({
    _csrf: csrfFrom(page.text), email: 'x@gmail.com', firstName: 'X', lastName: 'Y', password: 'password123', confirm: 'password123',
  });
  assert.equal(res.status, 400);
  assert.match(res.text, /@trinity.edu email/);

  await signup(app, 'amy');
  page = await agent.get('/signup');
  res = await agent.post('/signup').type('form').send({
    _csrf: csrfFrom(page.text), email: 'AMY@Trinity.edu', firstName: 'A', lastName: 'B', password: 'password123', confirm: 'password123',
  });
  assert.equal(res.status, 400);
  assert.match(res.text, /already exists/);

  page = await agent.get('/login');
  res = await agent.post('/login').type('form').send({ _csrf: csrfFrom(page.text), email: 'amy@trinity.edu', password: 'wrong-pass' });
  assert.equal(res.status, 400);
  res = await agent.post('/login').type('form').send({ _csrf: csrfFrom(page.text), email: 'amy@trinity.edu', password: 'password123' });
  assert.equal(res.status, 302);
  const browse = await agent.get('/');
  assert.match(browse.text, /Filters/);
  await agent.post('/logout').type('form').send({ _csrf: csrfFrom(browse.text) });
  assert.match((await agent.get('/')).text, /Sign up with your Trinity email/);
});

test('POST without CSRF token is rejected', async () => {
  const { app } = setup();
  const a = await signup(app, 'amy');
  const res = await a.post('/profile/questions').type('form').send({ question: 'hi?' });
  assert.equal(res.status, 403);
});

test('cannot go public with an incomplete profile; can once complete', async () => {
  const { app, db } = setup();
  const a = await signup(app, 'amy');
  await a.post2('/profile/visibility', { isPublic: '1' });
  assert.equal(db.prepare('SELECT isPublic FROM User').get().isPublic, 0);
  await a.post('/profile/picture').field('_csrf', a.csrf).attach('picture', PNG, { filename: 'me.png', contentType: 'image/png' });
  await a.post2('/profile', { year: String(new Date().getFullYear()), gender: 'man', majorIds: ['1', '2'] });
  await a.post2('/profile/visibility', { isPublic: '1' });
  assert.equal(db.prepare('SELECT isPublic FROM User').get().isPublic, 1);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM UserMajor').get().n, 2);
  // Removing a required field makes it private again
  await a.post2('/profile', { year: '', gender: 'man', majorIds: '1' });
  assert.equal(db.prepare('SELECT isPublic FROM User').get().isPublic, 0);
});

test('upload rejects non-images and files pretending to be images', async () => {
  const { app, db } = setup();
  const a = await signup(app, 'amy');
  await a.post('/profile/picture').field('_csrf', a.csrf).attach('picture', Buffer.from('hello'), { filename: 'x.txt', contentType: 'text/plain' });
  await a.post('/profile/picture').field('_csrf', a.csrf).attach('picture', Buffer.from('not really a png'), { filename: 'x.png', contentType: 'image/png' });
  assert.equal(db.prepare('SELECT pictureUrl FROM User').get().pictureUrl, null);
});

test('browse hides private, inactive and self; filters work', async () => {
  const { app, db } = setup();
  const me = await signup(app, 'amy', { complete: true, isPublic: true });
  await signup(app, 'bob', { complete: true, isPublic: true });
  await signup(app, 'cat', { complete: true }); // private
  await signup(app, 'dan', { complete: true, isPublic: true });
  db.prepare('UPDATE User SET isActive = 0 WHERE id = ?').run(userId(db, 'dan'));
  db.prepare("UPDATE User SET gender = 'man' WHERE id = ?").run(userId(db, 'bob'));

  let html = (await me.get('/')).text;
  assert.match(html, /Bob T\./);
  assert.doesNotMatch(html, /Cat T\./);
  assert.doesNotMatch(html, /Dan T\./);
  assert.doesNotMatch(html, /Amy T\./);

  html = (await me.get('/?gender=woman')).text;
  assert.doesNotMatch(html, /Bob T\./);
  html = (await me.get('/?q=bo')).text;
  assert.match(html, /Bob T\./);
  html = (await me.get('/?q=%25')).text; // literal % should not match everything
  assert.doesNotMatch(html, /Bob T\./);
  html = (await me.get('/?major=2')).text;
  assert.doesNotMatch(html, /Bob T\./);
});

test('profile visibility rules', async () => {
  const { app, db } = setup();
  const amy = await signup(app, 'amy', { complete: true });
  await signup(app, 'cat', { complete: true }); // private
  assert.equal((await amy.get(`/users/${userId(db, 'cat')}`)).status, 404);
  assert.equal((await amy.get(`/users/${userId(db, 'amy')}`)).status, 200);
});

test('full application → match → date flow with emails', async () => {
  const { app, db, mailer } = setup();
  const amy = await signup(app, 'amy', { complete: true });
  const bob = await signup(app, 'bob', { complete: true, isPublic: true });
  const bobId = userId(db, 'bob');
  const amyId = userId(db, 'amy');

  await bob.post2('/profile/questions', { question: 'Favorite food?' });
  await bob.post2('/profile/questions', { question: 'Cats or dogs?' });
  const qs = db.prepare('SELECT id FROM Question WHERE user_id = ? ORDER BY position').all(bobId);

  // Missing answer is rejected
  let res = await amy.post2(`/users/${bobId}/apply`, { message: 'Hi Bob!', [`answer_${qs[0].id}`]: 'Tacos' });
  assert.equal(res.status, 400);

  res = await amy.post2(`/users/${bobId}/apply`, {
    message: 'Hi Bob!', [`answer_${qs[0].id}`]: 'Tacos', [`answer_${qs[1].id}`]: 'Dogs',
  });
  assert.equal(res.status, 302);
  await tick();
  assert.equal(mailer.outbox.at(-1).template, 'newApplication');
  assert.equal(mailer.outbox.at(-1).to, 'bob@trinity.edu');

  // Second application to the same person is blocked
  res = await amy.post2(`/users/${bobId}/apply`, {
    message: 'Again', [`answer_${qs[0].id}`]: 'x', [`answer_${qs[1].id}`]: 'y',
  });
  assert.equal(db.prepare('SELECT COUNT(*) n FROM Application').get().n, 1);

  const appId = db.prepare('SELECT id FROM Application').get().id;
  // Bob edits a question afterwards: old answer keeps the old text
  await bob.post2(`/profile/questions/${qs[0].id}`, { question: 'Favorite dessert?' });
  let detail = (await bob.get(`/applications/${appId}`)).text;
  assert.match(detail, /Favorite food\?/);

  // Amy (applicant) can't respond to her own application
  await amy.post2(`/applications/${appId}/respond`, { response: 'accepted' });
  assert.equal(db.prepare('SELECT response FROM Application').get().response, 'not responded');

  // Date requests blocked before a match
  await amy.post2(`/matches/${bobId}/dates`, { time: '2099-01-01T19:00', info: 'Coffee' });
  assert.equal(db.prepare('SELECT COUNT(*) n FROM "Date"').get().n, 0);

  await bob.post2(`/applications/${appId}/respond`, { response: 'accepted' });
  await tick();
  assert.equal(mailer.outbox.at(-1).template, 'applicationResponded');
  // Responses are final
  await bob.post2(`/applications/${appId}/respond`, { response: 'denied' });
  assert.equal(db.prepare('SELECT response FROM Application').get().response, 'accepted');

  // Matches page shows email
  assert.match((await amy.get('/matches')).text, /bob@trinity.edu/);
  // Bob went private? Amy can still view Bob's profile through the application
  await bob.post2('/profile/visibility', { isPublic: '0' });
  assert.equal((await amy.get(`/users/${bobId}`)).status, 200);

  // Past date rejected
  res = await amy.post2(`/matches/${bobId}/dates`, { time: '2000-01-01T19:00', info: 'Coffee' });
  assert.equal(res.status, 400);
  // Valid date
  res = await amy.post2(`/matches/${bobId}/dates`, { time: '2099-01-01T19:00', info: 'Coffee at Einstein' });
  assert.equal(res.status, 302);
  await tick();
  assert.equal(mailer.outbox.at(-1).template, 'newDate');
  const date = db.prepare('SELECT * FROM "Date"').get();
  assert.equal(date.time, '2099-01-02T01:00:00.000Z'); // 7pm CST = 01:00Z next day
  // Second pending in same direction rejected
  await amy.post2(`/matches/${bobId}/dates`, { time: '2099-01-02T19:00', info: 'Again' });
  assert.equal(db.prepare('SELECT COUNT(*) n FROM "Date"').get().n, 1);
  // But Bob can send one the other way
  await bob.post2(`/matches/${amyId}/dates`, { time: '2099-02-01T19:00', info: 'Dinner' });
  assert.equal(db.prepare('SELECT COUNT(*) n FROM "Date"').get().n, 2);

  // Amy cancels hers, Bob can't cancel Amy's
  await bob.post2(`/dates/${date.id}/cancel`);
  assert.equal(db.prepare('SELECT response FROM "Date" WHERE id = ?').get(date.id).response, 'not responded');
  await amy.post2(`/dates/${date.id}/cancel`);
  assert.equal(db.prepare('SELECT response FROM "Date" WHERE id = ?').get(date.id).response, 'cancelled');

  // Amy accepts Bob's
  const bobsDate = db.prepare('SELECT id FROM "Date" WHERE submitter_id = ?').get(bobId).id;
  await amy.post2(`/dates/${bobsDate}/respond`, { response: 'accepted' });
  await tick();
  assert.equal(mailer.outbox.at(-1).template, 'dateResponded');
  assert.match((await bob.get('/dates')).text, /Upcoming[\s\S]*Amy Test/);
  // Request history is kept, in sections that start collapsed.
  const amyDates = (await amy.get('/dates')).text;
  assert.match(amyDates, /<details class="date-section">\s*<summary><h3>Requests to you/);
  assert.doesNotMatch(amyDates, /<details class="date-section" open/);
});

test('expired date requests cannot be accepted', async () => {
  const { app, db } = setup();
  const amy = await signup(app, 'amy', { complete: true });
  await signup(app, 'bob', { complete: true, isPublic: true });
  const amyId = userId(db, 'amy');
  const bobId = userId(db, 'bob');
  db.prepare("INSERT INTO Application (submitter_id, recipient_id, message, response) VALUES (?, ?, 'hi', 'accepted')").run(bobId, amyId);
  const id = db.prepare(`INSERT INTO "Date" (submitter_id, recipient_id, time, info) VALUES (?, ?, '2001-01-01T00:00:00.000Z', 'x')`)
    .run(bobId, amyId).lastInsertRowid;
  await amy.post2(`/dates/${id}/respond`, { response: 'accepted' });
  assert.equal(db.prepare('SELECT response FROM "Date"').get().response, 'not responded');
  await amy.post2(`/dates/${id}/respond`, { response: 'denied' });
  assert.equal(db.prepare('SELECT response FROM "Date"').get().response, 'denied');
});

test('incomplete profile cannot apply', async () => {
  const { app, db } = setup();
  const amy = await signup(app, 'amy');
  await signup(app, 'bob', { complete: true, isPublic: true });
  const res = await amy.post2(`/users/${userId(db, 'bob')}/apply`, { message: 'hi' });
  assert.equal(res.status, 302);
  assert.equal(res.headers.location, '/profile/edit');
  assert.equal(db.prepare('SELECT COUNT(*) n FROM Application').get().n, 0);
});

test('deactivation hides the user everywhere and login reactivates', async () => {
  const { app, db } = setup();
  const amy = await signup(app, 'amy', { complete: true, isPublic: true });
  const bob = await signup(app, 'bob', { complete: true, isPublic: true });
  const amyId = userId(db, 'amy');
  const bobId = userId(db, 'bob');
  await amy.post2(`/users/${bobId}/apply`, { message: 'Hi Bob!' });
  assert.match((await bob.get('/applications/inbox')).text, /Amy Test/);

  await amy.post2('/settings/deactivate', { confirm: 'yes' });
  const row = db.prepare('SELECT isActive FROM User WHERE id = ?').get(amyId);
  assert.equal(row.isActive, 0);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM Application').get().n, 1); // nothing deleted
  assert.doesNotMatch((await bob.get('/')).text, /Amy T\./);
  assert.doesNotMatch((await bob.get('/applications/inbox')).text, /Amy Test/);
  assert.equal((await bob.get(`/users/${amyId}`)).status, 404);
  // Bob can't accept the hidden application
  const appId = db.prepare('SELECT id FROM Application').get().id;
  await bob.post2(`/applications/${appId}/respond`, { response: 'accepted' });
  assert.equal(db.prepare('SELECT response FROM Application').get().response, 'not responded');

  const fresh = request.agent(app);
  const page = await fresh.get('/login');
  await fresh.post('/login').type('form').send({ _csrf: csrfFrom(page.text), email: 'amy@trinity.edu', password: 'password123' });
  assert.equal(db.prepare('SELECT isActive FROM User WHERE id = ?').get(amyId).isActive, 1);
  assert.match((await fresh.get('/')).text, /Welcome back/);
  assert.match((await bob.get('/applications/inbox')).text, /Amy Test/);
});

test('uploads are only served to logged-in users who can see the profile', async () => {
  const { app, db } = setup();
  const amy = await signup(app, 'amy', { complete: true, isPublic: true });
  const cat = await signup(app, 'cat', { complete: true }); // private
  const amyPic = db.prepare('SELECT pictureUrl FROM User WHERE id = ?').get(userId(db, 'amy')).pictureUrl;
  const catPic = db.prepare('SELECT pictureUrl FROM User WHERE id = ?').get(userId(db, 'cat')).pictureUrl;
  assert.equal((await request(app).get(amyPic)).status, 302); // logged out → login
  assert.equal((await cat.get(amyPic)).status, 200);
  assert.equal((await amy.get(catPic)).status, 404);
  assert.equal((await amy.get('/uploads/..%2F..%2Fetc%2Fpasswd')).status, 404);
});

test('questions: max 5, archive and reorder', async () => {
  const { app, db } = setup();
  const amy = await signup(app, 'amy');
  for (let i = 1; i <= 6; i++) await amy.post2('/profile/questions', { question: `Q${i}?` });
  const active = () => db.prepare('SELECT id, question FROM Question WHERE archivedAt IS NULL ORDER BY position').all();
  assert.equal(active().length, 5);
  const [q1, q2] = active();
  await amy.post2(`/profile/questions/${q2.id}/move`, { dir: 'up' });
  assert.equal(active()[0].id, q2.id);
  await amy.post2(`/profile/questions/${q1.id}/archive`);
  assert.equal(active().length, 4);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM Question').get().n, 5);
});

test('privacy policy is public and linked from signup and the footer', async () => {
  const { app } = setup();
  const res = await request(app).get('/privacy');
  assert.equal(res.status, 200);
  assert.match(res.text, /Privacy Policy/);
  assert.match(res.text, /dab\.sid/);
  const signupPage = await request(app).get('/signup');
  assert.match(signupPage.text, /href="\/privacy"/);
});
