const express = require('express');
const bcrypt = require('bcryptjs');
const rateLimit = require('express-rate-limit');
const users = require('../services/users');
const tokens = require('../services/tokens');
const { now } = require('../db');
const { requireLogin, requireLoggedOut } = require('../middleware/auth');
const { str, EMAIL_RE, lengthBetween } = require('../lib/validate');
const config = require('../config');

const router = express.Router();

const tooMany = (req, res) => res.status(429).render('error', {
  title: 'Slow down', message: 'Too many attempts. Wait a few minutes and try again.',
});

/** Password guessing: login, signup, and setting a new password. */
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: config.isTest ? 1000 : 10,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  handler: tooMany,
});

/** Anything that sends an email on request (resend verification, forgot password). */
const emailLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: config.isTest ? 1000 : 5,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  handler: tooMany,
});

/** Don't email the same person the same kind of link more than once a minute. */
const RESEND_COOLDOWN_MS = 60 * 1000;

/** Start a fresh session for the user (prevents session fixation). */
function logIn(req, userId, flash, cb) {
  req.session.regenerate((err) => {
    if (err) return cb(err);
    req.session.userId = userId;
    req.session.authAt = now();
    if (flash) req.session.flash = [flash];
    req.session.save(cb);
  });
}

function passwordErrors(password, confirm) {
  const errors = {};
  if (password.length < 8) errors.password = 'Use at least 8 characters.';
  else if (password.length > 200) errors.password = 'That password is too long.';
  if (password !== confirm) errors.confirm = "Passwords don't match.";
  return errors;
}

const bodyStr = (v) => (typeof v === 'string' ? v : '');

function sendVerification(req, user) {
  const token = tokens.issue(req.app.locals.db, user.id, 'verify');
  req.app.locals.mailer.verifyEmail(user, token);
}

// ---------- Sign up ----------

router.get('/signup', requireLoggedOut, (req, res) => {
  res.render('signup', { title: 'Sign up', values: {}, errors: {} });
});

const EMAIL_TAKEN = 'An account with this email already exists. Forgot your password? Reset it from the login page.';

router.post('/signup', requireLoggedOut, authLimiter, async (req, res, next) => {
  const values = {
    email: str(req.body.email).toLowerCase(),
    firstName: str(req.body.firstName),
    lastName: str(req.body.lastName),
  };
  const password = bodyStr(req.body.password);
  const errors = {};
  if (!EMAIL_RE.test(values.email)) errors.email = 'Use your @trinity.edu email address.';
  if (!lengthBetween(values.firstName, 1, 50)) errors.firstName = 'Enter your first name (up to 50 characters).';
  if (!lengthBetween(values.lastName, 1, 50)) errors.lastName = 'Enter your last name (up to 50 characters).';
  Object.assign(errors, passwordErrors(password, bodyStr(req.body.confirm)));

  const db = req.app.locals.db;
  const existing = !errors.email ? users.findByEmail(db, values.email) : null;
  if (existing && existing.emailVerifiedAt) errors.email = EMAIL_TAKEN;
  if (Object.keys(errors).length) return res.status(400).render('signup', { title: 'Sign up', values, errors });

  try {
    const passwordHash = await bcrypt.hash(password, 12);
    // An unverified account with this email goes to whoever signs up now;
    // in the end it belongs to whoever clicks the link sent to that inbox.
    const id = existing
      ? (users.reclaimUnverified(db, existing.id, { ...values, passwordHash }) ? existing.id : null)
      : users.create(db, { ...values, passwordHash });
    if (!id) {
      return res.status(400).render('signup', { title: 'Sign up', values, errors: { email: EMAIL_TAKEN } });
    }
    sendVerification(req, users.findById(db, id));
    logIn(req, id, null, (err) => {
      if (err) return next(err);
      res.redirect('/verify');
    });
  } catch (e) { next(e); }
});

// ---------- Email verification ----------

router.get('/verify', requireLogin, (req, res) => {
  if (req.me.emailVerifiedAt) return res.redirect('/');
  res.render('verify', { title: 'Check your email' });
});

router.post('/verify/resend', requireLogin, emailLimiter, (req, res) => {
  if (req.me.emailVerifiedAt) return res.redirect('/');
  if (tokens.issuedWithin(req.app.locals.db, req.me.id, 'verify', RESEND_COOLDOWN_MS)) {
    req.flash('info', 'We just sent a link. Give it a minute, and check your spam folder.');
  } else {
    sendVerification(req, req.me);
    req.flash('success', `Sent a new link to ${req.me.email}.`);
  }
  res.redirect('/verify');
});

router.get('/verify/:token', (req, res) => {
  const db = req.app.locals.db;
  const row = tokens.find(db, req.params.token, 'verify');
  if (!row || !tokens.consume(db, row)) {
    return res.status(400).render('error', {
      title: 'Link expired',
      message: 'This verification link is invalid, expired, or already used. Log in to get a new one.',
      link: { href: '/verify', text: 'Get a new link' },
    });
  }
  users.markVerified(db, row.user_id);
  if (req.me && req.me.id === row.user_id) {
    req.flash('success', 'Email verified! Now finish your profile.');
    return res.redirect('/profile/edit');
  }
  req.flash('success', 'Email verified. Log in to continue.');
  res.redirect('/login');
});

// ---------- Log in / out ----------

router.get('/login', requireLoggedOut, (req, res) => {
  res.render('login', { title: 'Log in', values: {}, error: null });
});

router.post('/login', requireLoggedOut, authLimiter, async (req, res, next) => {
  const email = str(req.body.email).toLowerCase();
  const password = bodyStr(req.body.password);
  const db = req.app.locals.db;
  try {
    const user = users.findByEmail(db, email);
    const ok = user && password.length <= 200 && await bcrypt.compare(password, user.passwordHash);
    if (!ok) {
      return res.status(400).render('login', { title: 'Log in', values: { email }, error: 'Email or password is incorrect.' });
    }
    let flash = null;
    if (!user.isActive) {
      users.reactivate(db, user.id);
      flash = { type: 'success', message: 'Welcome back! Your account is active again.' };
    }
    logIn(req, user.id, flash, (err) => {
      if (err) return next(err);
      res.redirect('/');
    });
  } catch (e) { next(e); }
});

router.post('/logout', requireLogin, (req, res, next) => {
  req.session.destroy((err) => {
    if (err) return next(err);
    res.clearCookie('dab.sid');
    res.redirect('/');
  });
});

// ---------- Forgot / reset password ----------

router.get('/forgot', (req, res) => {
  res.render('forgot', { title: 'Reset your password', email: '', sent: false });
});

router.post('/forgot', emailLimiter, (req, res) => {
  const email = str(req.body.email).toLowerCase().slice(0, 254);
  const db = req.app.locals.db;
  const user = EMAIL_RE.test(email) ? users.findByEmail(db, email) : null;
  if (user && !tokens.issuedWithin(db, user.id, 'reset', RESEND_COOLDOWN_MS)) {
    req.app.locals.mailer.passwordReset(user, tokens.issue(db, user.id, 'reset'));
  }
  // Same answer whether or not the account exists.
  res.render('forgot', { title: 'Reset your password', email, sent: true });
});

function badResetLink(res) {
  return res.status(400).render('error', {
    title: 'Link expired',
    message: 'This reset link is invalid, expired, or already used. Request a new one.',
    link: { href: '/forgot', text: 'Request a new link' },
  });
}

// GET only shows the form, so email scanners that open links can't use the token up.
router.get('/reset/:token', (req, res) => {
  if (!tokens.find(req.app.locals.db, req.params.token, 'reset')) return badResetLink(res);
  res.render('reset', { title: 'Choose a new password', token: req.params.token, errors: {} });
});

router.post('/reset/:token', authLimiter, async (req, res, next) => {
  const db = req.app.locals.db;
  const { token } = req.params;
  if (!tokens.find(db, token, 'reset')) return badResetLink(res);
  const password = bodyStr(req.body.password);
  const errors = passwordErrors(password, bodyStr(req.body.confirm));
  if (Object.keys(errors).length) {
    return res.status(400).render('reset', { title: 'Choose a new password', token, errors });
  }
  try {
    const passwordHash = await bcrypt.hash(password, 12);
    // Look the token up again: another request may have used it during the hash.
    const row = tokens.find(db, token, 'reset');
    if (!row || !tokens.consume(db, row)) return badResetLink(res);
    users.setPassword(db, row.user_id, passwordHash); // also signs out every existing session
    req.session.regenerate((err) => {
      if (err) return next(err);
      req.session.flash = [{ type: 'success', message: 'Password updated. Log in with your new password.' }];
      req.session.save(() => res.redirect('/login'));
    });
  } catch (e) { next(e); }
});

module.exports = router;
