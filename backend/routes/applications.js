const express = require('express');
const applications = require('../services/applications');
const profiles = require('../services/profiles');
const questions = require('../services/questions');
const users = require('../services/users');
const { requireLogin, requireCompleteProfile } = require('../middleware/auth');
const { str, int, lengthBetween } = require('../lib/validate');

const router = express.Router();

/** Target user if `me` may apply to them, else null. */
function applyTarget(req) {
  const db = req.app.locals.db;
  const id = int(req.params.id);
  if (!id || id === req.me.id) return null;
  const target = profiles.getProfile(db, id);
  if (!target || !target.isActive || !target.isPublic) return null;
  return target;
}

function renderApply(req, res, target, { values = {}, errors = {}, status = 200 } = {}) {
  res.status(status).render('apply', {
    title: `Apply to ${target.firstName}`,
    target,
    questions: questions.active(req.app.locals.db, target.id),
    values,
    errors,
  });
}

router.get('/users/:id/apply', requireLogin, requireCompleteProfile, (req, res, next) => {
  const target = applyTarget(req);
  if (!target) return next();
  if (applications.existing(req.app.locals.db, req.me.id, target.id)) {
    req.flash('error', `You already applied to ${target.firstName}.`);
    return res.redirect(`/users/${target.id}`);
  }
  renderApply(req, res, target);
});

router.post('/users/:id/apply', requireLogin, requireCompleteProfile, (req, res, next) => {
  const db = req.app.locals.db;
  const target = applyTarget(req);
  if (!target) return next();

  const message = str(req.body.message);
  const answers = {};
  for (const [k, v] of Object.entries(req.body)) {
    const m = /^answer_(\d+)$/.exec(k);
    if (m) answers[Number(m[1])] = str(v);
  }
  const values = { message, answers };
  const errors = {};
  if (!lengthBetween(message, 1, 1000)) errors.message = 'Write a message (up to 1000 characters).';

  const result = Object.keys(errors).length
    ? { ok: false, error: 'invalid', fieldErrors: {} }
    : applications.submit(db, { submitterId: req.me.id, recipientId: target.id, message, answers });

  if (!result.ok) {
    if (result.error === 'already') {
      req.flash('error', `You already applied to ${target.firstName}.`);
      return res.redirect(`/users/${target.id}`);
    }
    if (result.error === 'questionsChanged') {
      req.flash('error', `${target.firstName} just changed their questions. Please answer the current ones.`);
      return renderApply(req, res, target, { values, status: 409 });
    }
    return renderApply(req, res, target, { values, errors: { ...errors, ...result.fieldErrors }, status: 400 });
  }

  req.app.locals.mailer.newApplication(users.findById(db, target.id), req.me, result.id);
  req.flash('success', `Application sent to ${target.firstName}!`);
  res.redirect('/applications/sent');
});

router.get('/applications/inbox', requireLogin, (req, res) => {
  res.render('inbox', { title: 'Inbox', items: applications.inbox(req.app.locals.db, req.me.id) });
});

router.get('/applications/sent', requireLogin, (req, res) => {
  res.render('sent', { title: 'Sent', items: applications.sent(req.app.locals.db, req.me.id) });
});

router.get('/applications/:id', requireLogin, (req, res, next) => {
  const db = req.app.locals.db;
  const id = int(req.params.id);
  const found = id && applications.detail(db, req.me.id, id);
  if (!found) return next();
  const other = profiles.getProfile(db, found.other.id);
  res.render('application', { title: 'Application', app: found.app, other });
});

router.post('/applications/:id/respond', requireLogin, (req, res, next) => {
  const db = req.app.locals.db;
  const id = int(req.params.id);
  const response = req.body.response;
  if (!id || !['accepted', 'denied'].includes(response)) return next();
  const updated = applications.respond(db, req.me.id, id, response);
  if (!updated) {
    req.flash('error', 'That application was already answered or is no longer available.');
    return res.redirect('/applications/inbox');
  }
  const submitter = users.findById(db, updated.submitter_id);
  req.app.locals.mailer.applicationResponded(submitter, req.me, response);
  if (response === 'accepted') {
    req.flash('success', `It's a match! You can now see ${submitter.firstName}'s email and propose a date.`);
    return res.redirect('/matches');
  }
  req.flash('success', 'Application declined.');
  res.redirect('/applications/inbox');
});

module.exports = router;
