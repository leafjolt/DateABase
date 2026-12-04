const express = require('express');
const browse = require('../services/browse');
const profiles = require('../services/profiles');
const { str, arr, int, GENDERS } = require('../lib/validate');

const router = express.Router();

router.get('/', (req, res) => {
  if (!req.me) return res.render('landing', { title: 'Matchmaking for Trinity students' });

  const db = req.app.locals.db;
  const filters = {
    genders: arr(req.query.gender).filter((g) => GENDERS.includes(g)),
    years: arr(req.query.year).map(int).filter(Boolean),
    majorId: int(req.query.major),
    q: str(req.query.q).slice(0, 50),
    page: int(req.query.page) || 1,
  };
  const result = browse.search(db, req.me.id, filters);

  // Query string for pagination links, preserving filters.
  const qs = new URLSearchParams();
  filters.genders.forEach((g) => qs.append('gender', g));
  filters.years.forEach((y) => qs.append('year', y));
  if (filters.majorId) qs.set('major', filters.majorId);
  if (filters.q) qs.set('q', filters.q);

  res.render('browse', {
    title: 'Browse',
    filters,
    result,
    filterQs: qs.toString(),
    hasFilters: qs.toString() !== '',
    genders: GENDERS,
    majors: profiles.allMajors(db),
    years: browse.visibleYears(db, req.me.id),
  });
});

module.exports = router;
