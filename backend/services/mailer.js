const path = require('path');
const ejs = require('ejs');
const nodemailer = require('nodemailer');
const { formatDateTime } = require('../lib/time');

const EMAIL_VIEWS = path.join(__dirname, '..', 'views', 'emails');

function htmlToText(html) {
  return html
    .replace(/<a [^>]*href="([^"]+)"[^>]*>(.*?)<\/a>/gi, '$2 ($1)')
    .replace(/<br\s*\/?>|<\/p>|<\/h\d>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#39;/g, "'").replace(/&#34;|&quot;/g, '"')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * @param {object} config  needs appUrl, gmailUser, gmailAppPassword
 * @param {object} [opts]  { capture: true } stores emails in mailer.outbox instead of sending (tests)
 */
function createMailer(config, opts = {}) {
  const outbox = [];
  const transport = !opts.capture && config.gmailUser
    ? nodemailer.createTransport({ service: 'gmail', auth: { user: config.gmailUser, pass: config.gmailAppPassword } })
    : null;

  async function send(to, subject, template, data) {
    if (!to || !to.isActive) return;
    const html = await ejs.renderFile(path.join(EMAIL_VIEWS, `${template}.ejs`), {
      ...data, to, appUrl: config.appUrl, fmtTime: formatDateTime,
    });
    const msg = { to: to.email, subject, html, text: htmlToText(html) };
    if (opts.capture) { outbox.push({ ...msg, template }); return; }
    if (!transport) {
      console.log(`[mail:dev] to=${msg.to} subject="${subject}"\n${msg.text}\n`);
      return;
    }
    await transport.sendMail({ from: `DateABase <${config.gmailUser}>`, ...msg });
  }

  /** Fire-and-forget wrapper: never throws into the request. Returns the promise for tests. */
  function fire(...args) {
    return send(...args).catch((err) => console.error('[mail] failed:', err.message));
  }

  return {
    outbox,
    newApplication: (recipient, submitter, appId) =>
      fire(recipient, `${submitter.firstName} applied to date you`, 'newApplication', { submitter, appId }),
    applicationResponded: (submitter, recipient, response) =>
      fire(submitter,
        response === 'accepted' ? `${recipient.firstName} accepted your application!` : `${recipient.firstName} passed on your application`,
        'applicationResponded', { recipient, response }),
    newDate: (recipient, submitter, date) =>
      fire(recipient, `${submitter.firstName} wants to go on a date`, 'newDate', { submitter, date }),
    dateResponded: (submitter, recipient, date) =>
      fire(submitter,
        date.response === 'accepted' ? `${recipient.firstName} accepted your date` : `${recipient.firstName} declined your date`,
        'dateResponded', { recipient, date }),
  };
}

module.exports = { createMailer };
