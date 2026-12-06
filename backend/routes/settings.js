const express = require('express');
const users = require('../services/users');
const { requireLogin } = require('../middleware/auth');

const router = express.Router();

router.get('/settings', requireLogin, (req, res) => {
  res.render('settings', { title: 'Settings', error: null });
});

router.post('/settings/deactivate', requireLogin, (req, res, next) => {
  if (req.body.confirm !== 'yes') {
    return res.status(400).render('settings', { title: 'Settings', error: 'Check the box to confirm.' });
  }
  users.deactivate(req.app.locals.db, req.me.id);
  req.session.regenerate((err) => {
    if (err) return next(err);
    req.session.flash = [{ type: 'success', message: 'Your account is deactivated. Log in any time to reactivate it.' }];
    req.session.save(() => res.redirect('/'));
  });
});

module.exports = router;
