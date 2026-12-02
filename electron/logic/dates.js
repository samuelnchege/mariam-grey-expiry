'use strict';
/**
 * Calendar-date arithmetic. All business dates (manufacturing, expiry) are plain
 * calendar dates in the form 'YYYY-MM-DD' - never timestamps - so time zones and
 * DST can never shift them. Pure functions only (no Electron, no clock reads).
 *
 * RETENTION RULE (documented once, used everywhere):
 *   - A batch is "expired" when today > expiryDate  (it is still valid ON its expiry date).
 *   - A batch becomes eligible for permanent deletion on addMonths(expiryDate, 1),
 *     clamped to the last valid day of that month (31/01 -> 28/02, 29/02 -> 28/03 ...).
 *   - It is deleted when today >= that eligibility date (and trusted time is reliable).
 * "today" is always the trusted Africa/Lagos calendar date (UTC+1, no DST).
 */
const ISO_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const pad = (n, w = 2) => String(n).padStart(w, '0');
const isLeap = (y) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
const daysInMonth = (y, m) => [31, isLeap(y) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m - 1];

function validParts(y, m, d) {
  return y >= 1900 && y <= 2200 && m >= 1 && m <= 12 && d >= 1 && d <= daysInMonth(y, m);
}
function parseISO(s) {
  if (typeof s !== 'string') return null;
  const m = ISO_RE.exec(s);
  if (!m) return null;
  const [y, mo, d] = [+m[1], +m[2], +m[3]];
  return validParts(y, mo, d) ? { y, m: mo, d } : null;
}
const toISO = ({ y, m, d }) => `${pad(y, 4)}-${pad(m)}-${pad(d)}`;

/** 'DD/MM/YYYY' (UI format) -> 'YYYY-MM-DD', or null if not a real date. */
function parseDMY(s) {
  if (typeof s !== 'string') return null;
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s.trim());
  if (!m) return null;
  const [d, mo, y] = [+m[1], +m[2], +m[3]];
  return validParts(y, mo, d) ? toISO({ y, m: mo, d }) : null;
}
function formatDMY(iso) {
  const p = parseISO(iso);
  return p ? `${pad(p.d)}/${pad(p.m)}/${pad(p.y, 4)}` : '';
}

function addMonths(iso, n) {
  const p = parseISO(iso);
  const t = p.y * 12 + (p.m - 1) + n;
  const y = Math.floor(t / 12);
  const m = (t % 12) + 1;
  return toISO({ y, m, d: Math.min(p.d, daysInMonth(y, m)) });
}
const dayNumber = (iso) => {
  const p = parseISO(iso);
  return Math.round(Date.UTC(p.y, p.m - 1, p.d) / 86400000);
};
function addDays(iso, n) {
  const d = new Date((dayNumber(iso) + n) * 86400000);
  return toISO({ y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate() });
}
/** a - b in whole days. */
const diffDays = (a, b) => dayNumber(a) - dayNumber(b);

/** Africa/Lagos is a fixed UTC+1 (no DST), so the Lagos calendar date is exact. */
const LAGOS_OFFSET_MS = 3600000;
function lagosDate(utcMs) {
  const d = new Date(utcMs + LAGOS_OFFSET_MS);
  return toISO({ y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate() });
}

const DEFAULT_THRESHOLDS = { monitorMonths: 6, approachingMonths: 3, criticalDays: 30 };
const STATUS_LABELS = {
  good: 'Good', monitor: 'Monitor', approaching: 'Approaching Expiry', critical: 'Critical', expired: 'Expired'
};
const STATUS_SEVERITY = { expired: 0, critical: 1, approaching: 2, monitor: 3, good: 4 };

/** Each batch is judged on its own expiry date only. */
function expiryStatus(expiry, today, t = DEFAULT_THRESHOLDS) {
  if (expiry < today) return 'expired';
  if (diffDays(expiry, today) <= t.criticalDays) return 'critical';
  if (expiry <= addMonths(today, t.approachingMonths)) return 'approaching';
  if (expiry <= addMonths(today, t.monitorMonths)) return 'monitor';
  return 'good';
}

function remainingText(expiry, today) {
  const diff = diffDays(expiry, today);
  if (diff < 0) return `Expired ${-diff} day${diff === -1 ? '' : 's'} ago`;
  if (diff === 0) return 'Expires today';
  let months = 0;
  while (addMonths(today, months + 1) <= expiry) months++;
  const days = diffDays(expiry, addMonths(today, months));
  const years = Math.floor(months / 12);
  const parts = [];
  if (years) parts.push(`${years} year${years > 1 ? 's' : ''}`);
  if (months % 12) parts.push(`${months % 12} month${months % 12 > 1 ? 's' : ''}`);
  if (days) parts.push(`${days} day${days > 1 ? 's' : ''}`);
  return parts.join(', ');
}

const deletionEligibility = (expiry) => addMonths(expiry, 1);
const isDeletable = (expiry, today) => today >= addMonths(expiry, 1);

function monthRange(year, month) {
  return { start: toISO({ y: year, m: month, d: 1 }), end: toISO({ y: year, m: month, d: daysInMonth(year, month) }) };
}

/** Inclusive [start,end] expiry-date range for a filter; null = unbounded. */
function filterRange(filter, today) {
  const p = parseISO(today);
  switch (filter.kind) {
    case 'month': return monthRange(filter.year, filter.month);
    case 'thisMonth': return monthRange(p.y, p.m);
    case 'nextMonth': { const n = parseISO(addMonths(toISO({ ...p, d: 1 }), 1)); return monthRange(n.y, n.m); }
    case 'within3': return { start: today, end: addMonths(today, 3) };
    case 'within6': return { start: today, end: addMonths(today, 6) };
    case 'expired': return { start: null, end: addDays(today, -1) };
    case 'all': return { start: null, end: null };
    default: throw new Error('Unknown filter ' + filter.kind);
  }
}

module.exports = {
  parseISO, toISO, parseDMY, formatDMY, addMonths, addDays, diffDays, daysInMonth, lagosDate,
  DEFAULT_THRESHOLDS, STATUS_LABELS, STATUS_SEVERITY, expiryStatus, remainingText,
  deletionEligibility, isDeletable, monthRange, filterRange
};
