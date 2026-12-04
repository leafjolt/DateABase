const fs = require('fs');
const path = require('path');
const express = require('express');
const multer = require('multer');
const profiles = require('../services/profiles');
const { requireLogin } = require('../middleware/auth');
const { csrfValid, csrfReject } = require('../middleware/csrf');
const { hasImageMagic, FILENAME_RE } = require('../middleware/upload');

const router = express.Router();

// Serve a picture to logged-in users who are allowed to see its owner's profile.
router.get('/uploads/:file', requireLogin, (req, res, next) => {
  const { file } = req.params;
  if (!FILENAME_RE.test(file)) return next();
  if (!profiles.canViewPicture(req.app.locals.db, req.me.id, `/uploads/${file}`)) return next();
  res.set('Cache-Control', 'private, max-age=86400');
  res.sendFile(path.join(req.app.locals.uploadDir, file), (err) => { if (err) next(); });
});

// Upload/replace profile picture (multipart: parse, then CSRF check).
router.post('/profile/picture', requireLogin, (req, res, next) => {
  req.app.locals.upload(req, res, (err) => {
    const fail = (message) => {
      if (req.file) fs.unlink(req.file.path, () => {});
      req.flash('error', message);
      res.redirect('/profile/edit');
    };
    if (err instanceof multer.MulterError) {
      return fail(err.code === 'LIMIT_FILE_SIZE' ? 'That picture is over 5 MB.' : 'Pictures must be JPG, PNG, or WebP.');
    }
    if (err) return next(err);
    if (!csrfValid(req)) {
      if (req.file) fs.unlink(req.file.path, () => {});
      return csrfReject(res);
    }
    if (!req.file) return fail('Choose a picture to upload.');
    const ext = path.extname(req.file.filename).slice(1);
    if (!hasImageMagic(req.file.path, ext)) return fail('That file is not a valid JPG, PNG, or WebP image.');
    profiles.setPicture(req.app.locals.db, req.me.id, `/uploads/${req.file.filename}`);
    req.flash('success', 'Picture updated.');
    res.redirect('/profile/edit');
  });
});

module.exports = router;
