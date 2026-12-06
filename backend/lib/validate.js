const GENDERS = ['man', 'woman', 'nonbinary', 'other'];
const GENDER_LABELS = { man: 'Man', woman: 'Woman', nonbinary: 'Non-binary', other: 'Other' };
const EMAIL_RE = /^[^\s@]+@trinity\.edu$/i;

/** Trimmed string, '' for missing/non-string. */
function str(v) {
  return typeof v === 'string' ? v.trim() : '';
}

/** Always an array of trimmed non-empty strings (handles single value or repeated field). */
function arr(v) {
  if (v === undefined || v === null) return [];
  return (Array.isArray(v) ? v : [v]).map(str).filter(Boolean);
}

function int(v) {
  const n = Number.parseInt(str(String(v ?? '')), 10);
  return Number.isInteger(n) ? n : null;
}

function lengthBetween(s, min, max) {
  return s.length >= min && s.length <= max;
}

function gradYearRange() {
  const y = new Date().getFullYear();
  return { min: y, max: y + 5 };
}

module.exports = { GENDERS, GENDER_LABELS, EMAIL_RE, str, arr, int, lengthBetween, gradYearRange };
