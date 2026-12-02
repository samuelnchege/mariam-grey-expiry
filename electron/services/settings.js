'use strict';
const { AppError } = require('../errors');
const { DEFAULT_THRESHOLDS } = require('../logic/dates');

const DEFAULTS = { ...DEFAULT_THRESHOLDS, pharmacyName: 'Mariam Grey Pharmacy' };

function getSettings(db) {
  const rows = db.prepare("SELECT key,value FROM settings WHERE key IN ('monitorMonths','approachingMonths','criticalDays','pharmacyName')").all();
  const s = { ...DEFAULTS };
  for (const r of rows) s[r.key] = r.key === 'pharmacyName' ? r.value : Number(r.value);
  return s;
}
const thresholdsOf = (s) => ({ monitorMonths: s.monitorMonths, approachingMonths: s.approachingMonths, criticalDays: s.criticalDays });

function saveSettings(db, input) {
  const errors = {};
  const int = (v) => (Number.isInteger(v) ? v : Number.NaN);
  const crit = int(input.criticalDays), appr = int(input.approachingMonths), mon = int(input.monitorMonths);
  if (!(crit >= 1 && crit <= 90)) errors.criticalDays = 'Enter a whole number of days from 1 to 90.';
  if (!(appr >= 1 && appr <= 12)) errors.approachingMonths = 'Enter a whole number of months from 1 to 12.';
  if (!(mon >= 1 && mon <= 24)) errors.monitorMonths = 'Enter a whole number of months from 1 to 24.';
  if (!errors.approachingMonths && !errors.monitorMonths && mon <= appr) errors.monitorMonths = 'Must be longer than the "Approaching Expiry" period.';
  if (!errors.criticalDays && !errors.approachingMonths && crit >= appr * 28) errors.criticalDays = 'Must be shorter than the "Approaching Expiry" period.';
  const name = typeof input.pharmacyName === 'string' ? input.pharmacyName.trim() : '';
  if (!name || name.length > 80) errors.pharmacyName = 'Enter a name up to 80 characters.';
  if (Object.keys(errors).length) throw new AppError('VALIDATION', 'Please correct the highlighted settings.', errors);
  const up = db.prepare('INSERT INTO settings(key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value');
  db.transaction(() => {
    up.run('criticalDays', String(crit)); up.run('approachingMonths', String(appr));
    up.run('monitorMonths', String(mon)); up.run('pharmacyName', name);
  })();
  return getSettings(db);
}
const getRaw = (db, key) => { const r = db.prepare('SELECT value FROM settings WHERE key=?').get(key); return r ? r.value : null; };
const setRaw = (db, key, value) => db.prepare('INSERT INTO settings(key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(key, String(value));

module.exports = { getSettings, saveSettings, thresholdsOf, getRaw, setRaw, DEFAULTS };
