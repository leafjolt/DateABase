const express = require('express');
const dates = require('../services/dates');
const matches = require('../services/matches');
const users = require('../services/users');
const { requireLogin } = require('../middleware/auth');
const { str, int, lengthBetween } = require('../lib/validate');
const { localInputToUtcIso, nowLocalInputValue } = require('../lib/time');

const router = express.Router();

/** The matched, active user at :userId, or null. */
function matchedUser(req) {
  const db = req.app.locals.db;
  const id = int(req.params.userId);
  if (!id || id === req.me.id) return null;
  const other = users.findById(db, id);
  if (!other || !other.isActive || !matches.areMatched(db, req.me.id, id)) return null;
  return other;
}

function renderNew(res, other, { values = {}, errors = {}, status = 200 } = {}) {
  res.status(status).render('dateNew', {
    title: `Propose a date with ${other.firstName}`, other, values, errors, minTime: nowLocalInputValue(),
  });
}

router.get('/matches/:userId/dates/new', requireLogin, (req, res, next) => {
  const other = matchedUser(req);
  if (!other) return next();
  renderNew(res, other);
});

router.post('/matches/:userId/dates', requireLogin, (req, res, next) => {
  const db = req.app.locals.db;
  const other = matchedUser(req);
  if (!other) return next();
  const values = { time: str(req.body.time), info: str(req.body.info) };
  const errors = {};
  const timeIso = localInputToUtcIso(values.time);
  if (!timeIso) errors.time = 'Pick a date and time.';
  if (!lengthBetween(values.info, 1, 500)) errors.info = 'Add some details (up to 500 characters).';
  if (Object.keys(errors).length) return renderNew(res, other, { values, errors, status: 400 });

  const result = dates.create(db, { submitterId: req.me.id, recipientId: other.id, timeIso, info: values.info });
  if (!result.ok) {
    if (result.error === 'past') return renderNew(res, other, { values, errors: { time: 'Pick a time in the future.' }, status: 400 });
    if (result.error === 'pending') {
      req.flash('error', `You already have a pending date request to ${other.firstName}. Cancel it first to send a new one.`);
      return res.redirect('/dates');
    }
    return next();
  }
  req.app.locals.mailer.newDate(other, req.me, { time: timeIso, info: values.info });
  req.flash('success', `Date request sent to ${other.firstName}.`);
  res.redirect('/dates');
});

router.get('/dates', requireLogin, (req, res) => {
  const db = req.app.locals.db;
  res.render('dates', {
    title: 'Dates',
    incoming: dates.incoming(db, req.me.id),
    outgoing: dates.outgoing(db, req.me.id),
    upcoming: dates.upcoming(db, req.me.id),
    nowIso: new Date().toISOString(),
  });
});

router.post('/dates/:id/respond', requireLogin, (req, res, next) => {
  const db = req.app.locals.db;
  const id = int(req.params.id);
  const response = req.body.response;
  if (!id || !['accepted', 'denied'].includes(response)) return next();
  const result = dates.respond(db, req.me.id, id, response);
  if (!result.ok) {
    req.flash('error', result.error === 'expired'
      ? "That date's time has already passed, so it can't be accepted."
      : 'That date request was already answered or is no longer available.');
    return res.redirect('/dates');
  }
  req.app.locals.mailer.dateResponded(users.findById(db, result.date.submitter_id), req.me, result.date);
  req.flash('success', response === 'accepted' ? "Date accepted! It's on your Upcoming list." : 'Date declined.');
  res.redirect('/dates');
});

router.post('/dates/:id/cancel', requireLogin, (req, res) => {
  const id = int(req.params.id);
  if (id && dates.cancel(req.app.locals.db, req.me.id, id)) req.flash('success', 'Date request cancelled.');
  else req.flash('error', 'That date request can no longer be cancelled.');
  res.redirect('/dates');
});

module.exports = router;
