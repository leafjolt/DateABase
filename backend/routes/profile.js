const express = require('express');
const profiles = require('../services/profiles');
const questions = require('../services/questions');
const applications = require('../services/applications');
const matches = require('../services/matches');
const { requireLogin } = require('../middleware/auth');
const { str, arr, int, GENDERS, lengthBetween, gradYearRange } = require('../lib/validate');

const router = express.Router();

function renderEdit(req, res, { values, errors, status = 200, questionErrors = {} } = {}) {
  const db = req.app.locals.db;
  const profile = profiles.getProfile(db, req.me.id);
  res.status(status).render('profileEdit', {
    title: 'Edit profile',
    profile,
    values: values || {
      year: profile.year, gender: profile.gender, pronouns: profile.pronouns, bio: profile.bio,
      majorIds: profile.majors.map((m) => m.id), interests: profile.interests,
    },
    errors: errors || {},
    questionErrors,
    majors: profiles.allMajors(db),
    years: gradYearRange(),
    genders: GENDERS,
    questions: questions.active(db, req.me.id),
    maxQuestions: questions.MAX_ACTIVE,
    missing: profiles.missingFields(db, req.me.id),
  });
}

router.get('/profile/edit', requireLogin, (req, res) => renderEdit(req, res));

router.post('/profile', requireLogin, (req, res) => {
  const db = req.app.locals.db;
  const { min, max } = gradYearRange();
  const values = {
    year: int(req.body.year),
    gender: str(req.body.gender) || null,
    pronouns: str(req.body.pronouns),
    bio: str(req.body.bio),
    majorIds: [...new Set(arr(req.body.majorIds).map(int).filter(Boolean))],
    interests: [...new Set(arr(req.body.interests))],
  };
  const errors = {};
  if (values.year !== null && (values.year < min || values.year > max)) errors.year = `Pick a year from ${min} to ${max}.`;
  if (values.gender && !GENDERS.includes(values.gender)) errors.gender = 'Pick a gender from the list.';
  if (values.interests.some((g) => !GENDERS.includes(g))) errors.interests = 'Pick from the list.';
  if (values.majorIds.length > 2) errors.majorIds = 'Pick at most 2 majors.';
  else if (!profiles.majorIdsExist(db, values.majorIds)) errors.majorIds = 'Pick majors from the list.';
  if (values.pronouns.length > 30) errors.pronouns = 'Up to 30 characters.';
  if (values.bio.length > 500) errors.bio = 'Up to 500 characters.';
  if (Object.keys(errors).length) return renderEdit(req, res, { values, errors, status: 400 });

  const wasPublic = req.me.isPublic;
  profiles.update(db, req.me.id, values);
  const nowPublic = profiles.getProfile(db, req.me.id).isPublic;
  req.flash('success', wasPublic && !nowPublic
    ? 'Profile saved. It is now private because it is no longer complete.'
    : 'Profile saved.');
  res.redirect('/profile/edit');
});

router.post('/profile/visibility', requireLogin, (req, res) => {
  const db = req.app.locals.db;
  const makePublic = req.body.isPublic === '1';
  if (!profiles.setVisibility(db, req.me.id, makePublic)) {
    req.flash('error', `Add your ${profiles.missingFields(db, req.me.id).join(', ')} before going public.`);
  } else {
    req.flash('success', makePublic ? 'Your profile is public. People can find you on Browse.' : 'Your profile is private.');
  }
  res.redirect('/profile/edit');
});

// --- Questions ---

function questionText(req) {
  const text = str(req.body.question);
  return lengthBetween(text, 1, 200) ? text : null;
}

router.post('/profile/questions', requireLogin, (req, res) => {
  const text = questionText(req);
  if (!text) req.flash('error', 'Questions must be 1 to 200 characters.');
  else if (!questions.add(req.app.locals.db, req.me.id, text)) req.flash('error', `You can have up to ${questions.MAX_ACTIVE} questions.`);
  else req.flash('success', 'Question added.');
  res.redirect('/profile/edit#questions');
});

router.post('/profile/questions/:id', requireLogin, (req, res, next) => {
  const id = int(req.params.id);
  const text = questionText(req);
  if (!text) {
    req.flash('error', 'Questions must be 1 to 200 characters.');
    return res.redirect('/profile/edit#questions');
  }
  if (!id || !questions.edit(req.app.locals.db, req.me.id, id, text)) return next();
  req.flash('success', 'Question updated.');
  res.redirect('/profile/edit#questions');
});

router.post('/profile/questions/:id/archive', requireLogin, (req, res, next) => {
  const id = int(req.params.id);
  if (!id || !questions.archive(req.app.locals.db, req.me.id, id)) return next();
  req.flash('success', 'Question removed.');
  res.redirect('/profile/edit#questions');
});

router.post('/profile/questions/:id/move', requireLogin, (req, res) => {
  const id = int(req.params.id);
  const dir = req.body.dir === 'up' ? 'up' : 'down';
  if (id) questions.move(req.app.locals.db, req.me.id, id, dir);
  res.redirect('/profile/edit#questions');
});

// --- View a profile ---

router.get('/users/:id', requireLogin, (req, res, next) => {
  const db = req.app.locals.db;
  const id = int(req.params.id);
  const profile = id && profiles.getProfile(db, id);
  if (!profile || !profiles.canView(db, req.me.id, profile)) return next();
  const isSelf = profile.id === req.me.id;
  const myApplication = isSelf ? null : applications.existing(db, req.me.id, profile.id);
  const theirApplication = isSelf ? null : applications.existing(db, profile.id, req.me.id);
  res.render('profile', {
    title: `${profile.firstName} ${profile.lastName}`,
    profile,
    isSelf,
    myApplication,
    theirApplication,
    matched: !isSelf && matches.areMatched(db, req.me.id, profile.id),
    canApply: !isSelf && !myApplication && profile.isPublic && profile.isActive,
  });
});

module.exports = router;
