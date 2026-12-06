const express = require('express');
const config = require('../config');

const router = express.Router();

// Effective date of the current privacy policy. Bump it whenever views/privacy.ejs changes meaningfully.
const PRIVACY_EFFECTIVE = 'December 6, 2026';

router.get('/privacy', (req, res) => {
  res.render('privacy', { title: 'Privacy Policy', effective: PRIVACY_EFFECTIVE, contactEmail: config.contactEmail });
});

module.exports = router;
