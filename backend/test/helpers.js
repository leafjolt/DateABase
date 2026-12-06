process.env.NODE_ENV = 'test';

const fs = require('fs');
const os = require('os');
const path = require('path');
const session = require('express-session');
const request = require('supertest');
const { openDb } = require('../db');
const { createMailer } = require('../services/mailer');
const { createApp } = require('../app');

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/5+hHgAHggJ/PchI7wAAAABJRU5ErkJggg==', 'base64');

function setup() {
  const db = openDb(':memory:');
  const sessionStore = new session.MemoryStore();
  const mailer = createMailer({ appUrl: 'http://test' }, { capture: true });
  const uploadDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dab-uploads-'));
  const app = createApp({ db, sessionStore, mailer, uploadDir });
  return { app, db, mailer, uploadDir };
}

/** Pull the CSRF token out of a rendered page. */
function csrfFrom(html) {
  const m = /name="_csrf" value="([^"]+)"/.exec(html);
  if (!m) throw new Error('no csrf token in page');
  return m[1];
}

/** A logged-in agent with helpers. */
/**
 * Wait for the latest captured email of `template` to `to`, and return the
 * token from its link (/verify/<token> or /reset/<token>).
 */
async function mailToken(app, to, template) {
  const { outbox } = app.locals.mailer;
  for (let i = 0; i < 200; i++) {
    const mail = outbox.filter((m) => m.to === to && m.template === template).at(-1);
    if (mail) return /\/(?:verify|reset)\/([\w-]+)/.exec(mail.html)[1];
    await new Promise((r) => setTimeout(r, 5));
  }
  throw new Error(`no ${template} email to ${to}`);
}

async function signup(app, handle, { complete = false, isPublic = false, verify = true } = {}) {
  const agent = request.agent(app);
  let page = await agent.get('/signup');
  const res = await agent.post('/signup').type('form').send({
    _csrf: csrfFrom(page.text), email: `${handle}@trinity.edu`, firstName: handle[0].toUpperCase() + handle.slice(1),
    lastName: 'Test', password: 'password123', confirm: 'password123',
  });
  if (res.status !== 302) throw new Error(`signup failed: ${res.status} ${res.text.slice(0, 500)}`);
  if (verify) await agent.get(`/verify/${await mailToken(app, `${handle}@trinity.edu`, 'verifyEmail')}`);
  page = await agent.get(verify ? '/profile/edit' : '/verify');
  agent.csrf = csrfFrom(page.text);
  agent.post2 = (url, body = {}) => agent.post(url).type('form').send({ _csrf: agent.csrf, ...body });
  if (complete) {
    await agent.post('/profile/picture').field('_csrf', agent.csrf).attach('picture', PNG, { filename: 'me.png', contentType: 'image/png' });
    await agent.post2('/profile', { year: String(new Date().getFullYear() + 1), gender: 'woman', majorIds: '1', interests: ['man', 'woman'] });
  }
  if (isPublic) await agent.post2('/profile/visibility', { isPublic: '1' });
  return agent;
}

function userId(db, handle) {
  return db.prepare('SELECT id FROM User WHERE email = ?').get(`${handle}@trinity.edu`).id;
}

module.exports = { setup, signup, mailToken, csrfFrom, userId, PNG, request };
