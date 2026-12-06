const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createMailer } = require('../services/mailer');

const config = {
  appUrl: 'http://test',
  gmailUser: 'sender@gmail.com',
  gmailClientId: 'cid',
  gmailClientSecret: 'secret',
  gmailRefreshToken: 'refresh',
};
const bob = { email: 'bob@trinity.edu', firstName: 'Bob', isActive: 1 };
const amy = { firstName: 'Amy', lastName: 'Ng' };

function fakeFetch(handlers) {
  const calls = [];
  const fn = async (url, init) => {
    calls.push({ url, init });
    return handlers(url, init, calls);
  };
  fn.calls = calls;
  return fn;
}
const json = (status, body) => ({ ok: status < 400, status, json: async () => body, text: async () => JSON.stringify(body) });

test('Gmail API mailer refreshes a token once and sends a base64url MIME message', async () => {
  const fetch = fakeFetch((url) => (url.includes('oauth2')
    ? json(200, { access_token: 'tok', expires_in: 3600 })
    : json(200, { id: 'm1' })));
  const mailer = createMailer(config, { fetch });

  await mailer.newApplication(bob, amy, 7);
  await mailer.newApplication(bob, amy, 8);

  const tokenCalls = fetch.calls.filter((c) => c.url.includes('oauth2'));
  const sendCalls = fetch.calls.filter((c) => c.url.includes('gmail.googleapis.com'));
  assert.equal(tokenCalls.length, 1, 'access token is cached');
  assert.equal(tokenCalls[0].init.body.get('refresh_token'), 'refresh');
  assert.equal(sendCalls.length, 2);
  assert.equal(sendCalls[0].init.headers.Authorization, 'Bearer tok');
  const raw = Buffer.from(JSON.parse(sendCalls[0].init.body).raw, 'base64url').toString();
  assert.match(raw, /^To: bob@trinity\.edu/m);
  assert.match(raw, /^From: DateABase <sender@gmail\.com>/m);
  assert.match(raw, /^Subject: Amy applied to date you/m);
});

test('Gmail API errors are logged, not thrown', async () => {
  const fetch = fakeFetch(() => json(400, { error: 'invalid_grant', error_description: 'Token has been expired or revoked.' }));
  const mailer = createMailer(config, { fetch });
  const errors = [];
  const orig = console.error;
  console.error = (...a) => errors.push(a.join(' '));
  try {
    await mailer.newDate(bob, amy, { time: new Date().toISOString(), info: 'coffee' });
  } finally { console.error = orig; }
  assert.equal(errors.length, 1);
  assert.match(errors[0], /\[mail\] failed: Gmail token refresh failed \(400\): invalid_grant/);
});
