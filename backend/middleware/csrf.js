const crypto = require('crypto');

/** Ensure a per-session token exists and expose it to views. */
function csrfToken(req, res, next) {
  if (!req.session.csrfToken) req.session.csrfToken = crypto.randomBytes(24).toString('hex');
  res.locals.csrfToken = req.session.csrfToken;
  next();
}

function csrfValid(req) {
  const expected = Buffer.from(req.session.csrfToken || '');
  const given = Buffer.from(String((req.body && req.body._csrf) || ''));
  return expected.length > 0 && expected.length === given.length && crypto.timingSafeEqual(expected, given);
}

function csrfReject(res) {
  res.status(403).render('error', { title: 'Forbidden', message: 'Your form expired. Go back, refresh the page, and try again.' });
}

/** Reject state-changing requests without a matching `_csrf` body field. */
function csrfCheck(req, res, next) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method) || csrfValid(req)) return next();
  csrfReject(res);
}

module.exports = { csrfToken, csrfCheck, csrfValid, csrfReject };
