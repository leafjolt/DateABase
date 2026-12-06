/** Minimal session flash messages: req.flash('success'|'error', msg); read via res.locals.flash. */
module.exports = function flash(req, res, next) {
  res.locals.flash = req.session.flash || [];
  delete req.session.flash;
  req.flash = (type, message) => {
    req.session.flash = req.session.flash || [];
    req.session.flash.push({ type, message });
  };
  next();
};
