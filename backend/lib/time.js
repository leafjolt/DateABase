const { timeZone } = require('../config');

/** Offset (ms) of `timeZone` from UTC at the given instant. */
function tzOffsetMs(date, tz = timeZone) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: tz, hourCycle: 'h23',
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit',
  }).formatToParts(date);
  const p = Object.fromEntries(parts.map((x) => [x.type, x.value]));
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return asUtc - (date.getTime() - date.getMilliseconds());
}

/**
 * Convert a <input type="datetime-local"> value ("2026-12-05T19:30"), interpreted as
 * Central Time, to a UTC ISO string. Returns null for invalid input.
 */
function localInputToUtcIso(value, tz = timeZone) {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(value || '');
  if (!m) return null;
  const [, y, mo, d, h, mi] = m.map(Number);
  const naiveUtc = Date.UTC(y, mo - 1, d, h, mi);
  if (Number.isNaN(naiveUtc)) return null;
  // Two passes handle DST boundaries correctly.
  let guess = naiveUtc - tzOffsetMs(new Date(naiveUtc), tz);
  guess = naiveUtc - tzOffsetMs(new Date(guess), tz);
  return new Date(guess).toISOString();
}

/** Human-readable Central Time, e.g. "Sat, Dec 5, 7:30 PM". */
function formatDateTime(iso) {
  if (!iso) return '';
  return new Intl.DateTimeFormat('en-US', {
    timeZone, weekday: 'short', month: 'short', day: 'numeric', year: 'numeric',
    hour: 'numeric', minute: '2-digit',
  }).format(new Date(iso));
}

function formatDate(iso) {
  if (!iso) return '';
  return new Intl.DateTimeFormat('en-US', {
    timeZone, month: 'short', day: 'numeric', year: 'numeric',
  }).format(new Date(iso));
}

/** Value for a datetime-local input's `min` attribute: now, in Central Time. */
function nowLocalInputValue() {
  const d = new Date();
  const local = new Date(d.getTime() + tzOffsetMs(d));
  return local.toISOString().slice(0, 16);
}

module.exports = { localInputToUtcIso, formatDateTime, formatDate, nowLocalInputValue };
