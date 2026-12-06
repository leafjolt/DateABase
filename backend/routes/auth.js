const express = require('express');
const bcrypt = require('bcryptjs');
const rateLimit = require('express-rate-limit');
const users = require('../services/users');
const { requireLogin, requireLoggedOut } = require('../middleware/auth');
const { str, EMAIL_RE, lengthBetween } = require('../lib/validate');
const config = require('../config');

const router = express.Router();

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: config.isTest ? 1000 : 10,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  handler: (req, res) => res.status(429).render('error', {
    title: 'Slow down', message: 'Too many attempts. Wait a few minutes and try again.',
  }),
});

/** Start a fresh session for the user (prevents session fixation). */
function logIn(req, userId, flash, cb) {
  req.session.regenerate((err) => {
    if (err) return cb(err);
    req.session.userId = userId;
    if (flash) req.session.flash = [flash];
    req.session.save(cb);
  });
}

router.get('/signup', requireLoggedOut, (req, res) => {
  res.render('signup', { title: 'Sign up', values: {}, errors: {} });
});

router.post('/signup', requireLoggedOut, authLimiter, async (req, res, next) => {
  const values = {
    email: str(req.body.email).toLowerCase(),
    firstName: str(req.body.firstName),
    lastName: str(req.body.lastName),
  };
  const password = typeof req.body.password === 'string' ? req.body.password : '';
  const confirm = typeof req.body.confirm === 'string' ? req.body.confirm : '';
  const errors = {};
  if (!EMAIL_RE.test(values.email)) errors.email = 'Use your @trinity.edu email address.';
  if (!lengthBetween(values.firstName, 1, 50)) errors.firstName = 'Enter your first name (up to 50 characters).';
  if (!lengthBetween(values.lastName, 1, 50)) errors.lastName = 'Enter your last name (up to 50 characters).';
  if (password.length < 8) errors.password = 'Use at least 8 characters.';
  else if (password.length > 200) errors.password = 'That password is too long.';
  if (password !== confirm) errors.confirm = "Passwords don't match.";

  const db = req.app.locals.db;
  if (!errors.email && users.findByEmail(db, values.email)) errors.email = 'An account with this email already exists.';
  if (Object.keys(errors).length) return res.status(400).render('signup', { title: 'Sign up', values, errors });

  try {
    const passwordHash = await bcrypt.hash(password, 12);
    const id = users.create(db, { ...values, passwordHash });
    if (!id) {
      return res.status(400).render('signup', { title: 'Sign up', values, errors: { email: 'An account with this email already exists.' } });
    }
    logIn(req, id, { type: 'success', message: 'Welcome! Finish your profile to go public and apply for a date with people.' }, (err) => {
      if (err) return next(err);
      res.redirect('/profile/edit');
    });
  } catch (e) { next(e); }
});

router.get('/login', requireLoggedOut, (req, res) => {
  res.render('login', { title: 'Log in', values: {}, error: null });
});

router.post('/login', requireLoggedOut, authLimiter, async (req, res, next) => {
  const email = str(req.body.email).toLowerCase();
  const password = typeof req.body.password === 'string' ? req.body.password : '';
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

module.exports = router;
