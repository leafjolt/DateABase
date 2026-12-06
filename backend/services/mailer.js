const path = require('path');
const ejs = require('ejs');
const nodemailer = require('nodemailer');
const { formatDateTime } = require('../lib/time');

const EMAIL_VIEWS = path.join(__dirname, '..', 'views', 'emails');

/**
 * Plain-text version of an email, sent alongside the HTML. A readable text part
 * that matches the HTML is one of the things spam filters check.
 */
function htmlToText(html) {
  return html
    .replace(/<head[\s\S]*?<\/head>/i, '')
    .replace(/<a [^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi, (m, href, text) => (text.trim() === href ? href : `${text.trim()}: ${href}`))
    .replace(/<hr[^>]*>/gi, '\n--\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>|<\/h\d>/gi, '\n\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#39;/g, "'").replace(/&#34;|&quot;/g, '"')
    .split('\n').map((line) => line.trim()).join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const SEND_URL = 'https://gmail.googleapis.com/gmail/v1/users/me/messages/send';
const TIMEOUT_MS = 15000;

/**
 * Sends through the Gmail REST API over HTTPS. Railway blocks outbound SMTP on
 * non-Pro plans, so SMTP (smtp.gmail.com) times out there.
 * Auth is an OAuth refresh token for GMAIL_USER with the gmail.send scope.
 */
function createGmailApiSender(config, fetchImpl = fetch) {
  const composer = nodemailer.createTransport({ streamTransport: true, buffer: true, newline: 'windows' });
  let accessToken = null;
  let expiresAt = 0;

  async function getAccessToken() {
    if (accessToken && Date.now() < expiresAt) return accessToken;
    const res = await fetchImpl(TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: config.gmailClientId,
        client_secret: config.gmailClientSecret,
        refresh_token: config.gmailRefreshToken,
        grant_type: 'refresh_token',
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok || !body.access_token) {
      throw new Error(`Gmail token refresh failed (${res.status}): ${body.error || ''} ${body.error_description || ''}`.trim());
    }
    accessToken = body.access_token;
    // Refresh a minute early so a token never expires mid-request.
    expiresAt = Date.now() + ((body.expires_in || 3600) - 60) * 1000;
    return accessToken;
  }

  return async function sendViaApi(msg) {
    const { message } = await composer.sendMail(msg);
    const token = await getAccessToken();
    const res = await fetchImpl(SEND_URL, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ raw: message.toString('base64url') }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!res.ok) {
      if (res.status === 401) accessToken = null;
      const text = await res.text().catch(() => '');
      throw new Error(`Gmail send failed (${res.status}): ${text.slice(0, 300)}`);
    }
  };
}

/** True when every Gmail API setting is present. */
function gmailConfigured(config) {
  return Boolean(config.gmailUser && config.gmailClientId && config.gmailClientSecret && config.gmailRefreshToken);
}

/**
 * @param {object} config  needs appUrl; to send for real also gmailUser, gmailClientId, gmailClientSecret, gmailRefreshToken
 * @param {object} [opts]  { capture: true } stores emails in mailer.outbox instead of sending (tests);
 *                         { fetch } overrides global fetch (tests)
 */
function createMailer(config, opts = {}) {
  const outbox = [];
  const deliver = !opts.capture && gmailConfigured(config)
    ? createGmailApiSender(config, opts.fetch)
    : null;

  /** force: send even to a deactivated account (verification and reset links). */
  async function send(to, subject, template, data, { force = false } = {}) {
    if (!to || (!to.isActive && !force)) return;
    const html = await ejs.renderFile(path.join(EMAIL_VIEWS, `${template}.ejs`), {
      ...data, to, subject, appUrl: config.appUrl, fmtTime: formatDateTime,
    });
    const msg = { to: to.email, subject, html, text: htmlToText(html) };
    if (opts.capture) { outbox.push({ ...msg, template }); return; }
    if (!deliver) {
      console.log(`[mail:dev] to=${msg.to} subject="${subject}"
${msg.text}
`);
      return;
    }
    await deliver({ from: `DateABase <${config.gmailUser}>`, ...msg });
  }

  /** Fire-and-forget wrapper: never throws into the request. Returns the promise for tests. */
  function fire(...args) {
    return send(...args).catch((err) => console.error('[mail] failed:', err.message));
  }

  return {
    outbox,
    newApplication: (recipient, submitter, appId) =>
      fire(recipient, `${submitter.firstName} applied to date you on DateABase`, 'newApplication', { submitter, appId }),
    applicationResponded: (submitter, recipient, response) =>
      fire(submitter,
        response === 'accepted' ? `${recipient.firstName} accepted your DateABase application` : `Update on your application to ${recipient.firstName}`,
        'applicationResponded', { recipient, response }),
    newDate: (recipient, submitter, date) =>
      fire(recipient, `${submitter.firstName} sent you a date request on DateABase`, 'newDate', { submitter, date }),
    verifyEmail: (user, token) =>
      fire(user, 'Confirm your email address for DateABase', 'verifyEmail', { link: `${config.appUrl}/verify/${token}` }, { force: true }),
    passwordReset: (user, token) =>
      fire(user, 'Reset your DateABase password', 'passwordReset', { link: `${config.appUrl}/reset/${token}` }, { force: true }),
    dateResponded: (submitter, recipient, date) =>
      fire(submitter,
        date.response === 'accepted' ? `${recipient.firstName} accepted your date request` : `${recipient.firstName} declined your date request`,
        'dateResponded', { recipient, date }),
  };
}

module.exports = { createMailer, gmailConfigured };
