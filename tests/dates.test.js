'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const D = require('../electron/logic/dates');

test('DD/MM/YYYY parsing rejects impossible dates, accepts leap day', () => {
  assert.equal(D.parseDMY('31/02/2026'), null);
  assert.equal(D.parseDMY('29/02/2027'), null);
  assert.equal(D.parseDMY('29/02/2028'), '2028-02-29');
  assert.equal(D.parseDMY('5/1/2026'), '2026-01-05');
  assert.equal(D.parseDMY('2026-01-05'), null);
  assert.equal(D.formatDMY('2026-11-05'), '05/11/2026');
});
test('addMonths is calendar-aware (month-end, leap years, year change)', () => {
  assert.equal(D.addMonths('2027-01-31', 1), '2027-02-28');
  assert.equal(D.addMonths('2028-01-31', 1), '2028-02-29');
  assert.equal(D.addMonths('2026-12-15', 1), '2027-01-15');
  assert.equal(D.addMonths('2026-03-31', 1), '2026-04-30');
  assert.equal(D.addMonths('2026-01-15', -2), '2025-11-15');
});
test('deletion eligibility matches the spec examples', () => {
  assert.equal(D.deletionEligibility('2026-11-05'), '2026-12-05');
  assert.equal(D.deletionEligibility('2026-11-15'), '2026-12-15');
  assert.equal(D.deletionEligibility('2027-01-31'), '2027-02-28');
  assert.equal(D.isDeletable('2026-11-05', '2026-12-04'), false);
  assert.equal(D.isDeletable('2026-11-05', '2026-12-05'), true);
  assert.equal(D.isDeletable('2027-01-31', '2027-02-27'), false);
  assert.equal(D.isDeletable('2027-01-31', '2027-02-28'), true);
});
test('status: today, tomorrow, yesterday, boundaries', () => {
  const today = '2026-11-29';
  assert.equal(D.expiryStatus('2026-11-29', today), 'critical');   // expires today: not yet expired
  assert.equal(D.expiryStatus('2026-11-30', today), 'critical');   // tomorrow
  assert.equal(D.expiryStatus('2026-11-28', today), 'expired');
  assert.equal(D.expiryStatus('2026-12-29', today), 'critical');   // exactly 30 days
  assert.equal(D.expiryStatus('2026-12-30', today), 'approaching');
  assert.equal(D.expiryStatus('2027-02-28', today), 'approaching'); // exactly 3 months
  assert.equal(D.expiryStatus('2027-03-01', today), 'monitor');
  assert.equal(D.expiryStatus('2027-05-29', today), 'monitor');    // exactly 6 months
  assert.equal(D.expiryStatus('2027-05-30', today), 'good');
});
test('configurable thresholds', () => {
  const t = { monitorMonths: 12, approachingMonths: 6, criticalDays: 60 };
  assert.equal(D.expiryStatus('2027-01-20', '2026-11-29', t), 'critical');
  assert.equal(D.expiryStatus('2027-04-01', '2026-11-29', t), 'approaching');
});
test('filter ranges: this/next month, December-to-January, leap February', () => {
  assert.deepEqual(D.filterRange({ kind: 'thisMonth' }, '2026-11-29'), { start: '2026-11-01', end: '2026-11-30' });
  assert.deepEqual(D.filterRange({ kind: 'nextMonth' }, '2026-12-10'), { start: '2027-01-01', end: '2027-01-31' });
  assert.deepEqual(D.filterRange({ kind: 'nextMonth' }, '2026-01-31'), { start: '2026-02-01', end: '2026-02-28' });
  assert.deepEqual(D.filterRange({ kind: 'month', year: 2028, month: 2 }, '2026-11-29'), { start: '2028-02-01', end: '2028-02-29' });
  assert.deepEqual(D.filterRange({ kind: 'expired' }, '2026-11-29'), { start: null, end: '2026-11-28' });
});
test('remaining time text', () => {
  assert.equal(D.remainingText('2026-11-29', '2026-11-29'), 'Expires today');
  assert.equal(D.remainingText('2026-11-28', '2026-11-29'), 'Expired 1 day ago');
  assert.equal(D.remainingText('2027-02-04', '2026-11-29'), '2 months, 6 days');
  assert.equal(D.remainingText('2028-01-29', '2026-11-29'), '1 year, 2 months');
});
test('Lagos date uses UTC+1', () => {
  assert.equal(D.lagosDate(Date.UTC(2026, 10, 29, 23, 30)), '2026-11-30');
  assert.equal(D.lagosDate(Date.UTC(2026, 10, 29, 22, 59)), '2026-11-29');
});
