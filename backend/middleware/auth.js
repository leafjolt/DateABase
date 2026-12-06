const users = require('../services/users');
const profiles = require('../services/profiles');

/** Load the logged-in user (if any) and nav badge counts into res.locals. */
function loadUser(req, res, next) {
  res.locals.me = null;
  const id = req.session.userId;
  if (!id) return next();
  const db = req.app.locals.db;
  const me = users.findById(db, id);
  // Signed out if deactivated, or if the password changed after this session logged in.
  const stale = me && me.passwordChangedAt && !(req.session.authAt >= me.passwordChangedAt);
  if (!me || !me.isActive || stale) {
    return req.session.regenerate(() => next());
  }
  me.complete = profiles.isComplete(db, me.id);
  req.me = me;
  res.locals.me = me;
  res.locals.badges = users.badgeCounts(db, me.id);
  next();
}

// Pages an unverified user may still reach.
const UNVERIFIED_OK = [/^\/verify(\/|$)/, /^\/logout$/, /^\/privacy$/, /^\/forgot$/, /^\/reset\//];

/** Until the email is verified, everything except the pages above redirects to /verify. */
function requireVerifiedEmail(req, res, next) {
  if (!req.me || req.me.emailVerifiedAt || UNVERIFIED_OK.some((re) => re.test(req.path))) return next();
  res.redirect('/verify');
}

function requireLogin(req, res, next) {
  if (req.me) return next();
  req.flash('error', 'Please log in first.');
  res.redirect('/login');
}

function requireLoggedOut(req, res, next) {
  if (!req.me) return next();
  res.redirect('/');
}

function requireCompleteProfile(req, res, next) {
  if (req.me && req.me.complete) return next();
  req.flash('error', 'Finish your profile (picture, graduation year, major, and gender) before applying.');
  res.redirect('/profile/edit');
}

module.exports = { loadUser, requireVerifiedEmail, requireLogin, requireLoggedOut, requireCompleteProfile };
