const express = require('express');
const matches = require('../services/matches');
const { requireLogin } = require('../middleware/auth');

const router = express.Router();

router.get('/matches', requireLogin, (req, res) => {
  res.render('matches', { title: 'Matches', items: matches.list(req.app.locals.db, req.me.id) });
});

module.exports = router;
