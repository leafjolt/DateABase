const path = require('path');
const express = require('express');
const session = require('express-session');
const expressLayouts = require('express-ejs-layouts');
const helmet = require('helmet');

const config = require('./config');
const flash = require('./middleware/flash');
const { csrfToken, csrfCheck } = require('./middleware/csrf');
const { loadUser, requireVerifiedEmail } = require('./middleware/auth');
const { makeUpload } = require('./middleware/upload');
const { formatDateTime, formatDate } = require('./lib/time');
const { GENDER_LABELS } = require('./lib/validate');

/**
 * Build the Express app.
 * @param {object} deps
 * @param {import('better-sqlite3').Database} deps.db         app database
 * @param {session.Store} deps.sessionStore                   express-session store
 * @param {object} deps.mailer                                 from services/mailer
 * @param {string} deps.uploadDir                              where pictures are stored
 */
function createApp({ db, sessionStore, mailer, uploadDir }) {
  const app = express();
  app.locals.db = db;
  app.locals.mailer = mailer;
  app.locals.uploadDir = uploadDir;
  app.locals.upload = makeUpload(uploadDir);
  app.locals.fmt = { dateTime: formatDateTime, date: formatDate, gender: (g) => GENDER_LABELS[g] || '' };

  app.set('trust proxy', 1);
  app.set('view engine', 'ejs');
  app.set('views', path.join(__dirname, 'views'));
  app.set('layout', 'layout');
  app.use(expressLayouts);

  app.use(helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        styleSrc: ["'self'", 'https://cdn.jsdelivr.net'],
        imgSrc: ["'self'", 'data:'],
        scriptSrc: ["'self'"],
        formAction: ["'self'"],
        upgradeInsecureRequests: config.isProd ? [] : null,
      },
    },
  }));

  app.get('/healthz', (req, res) => res.type('text').send('ok'));
  app.use(express.static(path.join(__dirname, 'public'), { maxAge: config.isProd ? '1d' : 0 }));

  app.use(session({
    store: sessionStore,
    secret: config.sessionSecret,
    name: 'dab.sid',
    resave: false,
    saveUninitialized: false,
    cookie: { httpOnly: true, sameSite: 'lax', secure: config.isProd, maxAge: 14 * 24 * 60 * 60 * 1000 },
  }));

  app.use(express.urlencoded({ extended: false, limit: '100kb' }));
  app.use(flash);
  app.use(csrfToken);
  app.use(loadUser);
  app.use(requireVerifiedEmail);
  app.use((req, res, next) => {
    res.locals.path = req.path;
    res.locals.title = 'DateABase';
    next();
  });

  // The picture upload is multipart, so it parses its own body and checks CSRF itself.
  app.use(require('./routes/uploads'));
  app.use(csrfCheck);

  app.use(require('./routes/pages'));
  app.use(require('./routes/auth'));
  app.use(require('./routes/browse'));
  app.use(require('./routes/profile'));
  app.use(require('./routes/applications'));
  app.use(require('./routes/matches'));
  app.use(require('./routes/dates'));
  app.use(require('./routes/settings'));

  app.use((req, res) => {
    res.status(404).render('error', { title: 'Not found', message: "That page doesn't exist, or you don't have access to it." });
  });

  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    console.error(err);
    res.status(500).render('error', { title: 'Something went wrong', message: 'Please try again in a moment.' });
  });

  return app;
}

module.exports = { createApp };
