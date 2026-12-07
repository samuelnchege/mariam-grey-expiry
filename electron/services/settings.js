'use strict';
const { AppError } = require('../errors');
const { DEFAULT_THRESHOLDS } = require('../logic/dates');
const { detectImage } = require('../logic/image');

const BRANDINGS = ['both', 'name', 'logo'];
const DEFAULTS = { ...DEFAULT_THRESHOLDS, pharmacyName: 'Mariam Grey Pharmacy', reportBranding: 'both' };
const MAX_LOGO_BYTES = 2 * 1024 * 1024;
const TEXT_KEYS = ['pharmacyName', 'reportBranding'];

const getRaw = (db, key) => { const r = db.prepare('SELECT value FROM settings WHERE key=?').get(key); return r ? r.value : null; };
const setRaw = (db, key, value) => db.prepare('INSERT INTO settings(key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(key, String(value));

function getSettings(db) {
  const rows = db.prepare("SELECT key,value FROM settings WHERE key IN ('monitorMonths','approachingMonths','criticalDays','pharmacyName','reportBranding')").all();
  const s = { ...DEFAULTS };
  for (const r of rows) s[r.key] = TEXT_KEYS.includes(r.key) ? r.value : Number(r.value);
  if (!BRANDINGS.includes(s.reportBranding)) s.reportBranding = 'both';
  return s;
}
const thresholdsOf = (s) => ({ monitorMonths: s.monitorMonths, approachingMonths: s.approachingMonths, criticalDays: s.criticalDays });

// ---- report logo (stored inside the database so backups carry it) ----
function setLogo(db, buffer) {
  if (buffer.length > MAX_LOGO_BYTES) throw new AppError('IMAGE_TOO_LARGE', 'That image is larger than 2 MB. Please choose a smaller file.');
  const info = detectImage(buffer);
  if (!info) throw new AppError('INVALID_IMAGE', 'Please choose a PNG or JPG image.');
  if (info.width < 16 || info.height < 16 || info.width > 6000 || info.height > 6000) throw new AppError('INVALID_IMAGE', 'That image has an unsuitable size. Please use one between 16 and 6000 pixels.');
  db.transaction(() => { setRaw(db, 'reportLogo', buffer.toString('base64')); setRaw(db, 'reportLogoMime', info.mime); })();
  return info;
}
function getLogo(db) {
  const b64 = getRaw(db, 'reportLogo');
  if (!b64) return null;
  const buffer = Buffer.from(b64, 'base64');
  const info = detectImage(buffer);
  return info ? { buffer, mime: info.mime, width: info.width, height: info.height } : null;
}
function logoDataUrl(db) {
  const l = getLogo(db);
  return l ? `data:${l.mime};base64,${l.buffer.toString('base64')}` : null;
}
function clearLogo(db) {
  db.transaction(() => {
    db.prepare("DELETE FROM settings WHERE key IN ('reportLogo','reportLogoMime')").run();
    if (getSettings(db).reportBranding !== 'name') setRaw(db, 'reportBranding', 'name'); // nothing left to show but the name
  })();
}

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
  const branding = input.reportBranding === undefined ? getSettings(db).reportBranding : input.reportBranding;
  if (!BRANDINGS.includes(branding)) errors.reportBranding = 'Choose how the report heading should look.';
  else if (branding !== 'name' && !getLogo(db)) errors.reportBranding = 'Upload a logo first, or choose "Name only".';
  if (Object.keys(errors).length) throw new AppError('VALIDATION', 'Please correct the highlighted settings.', errors);
  const up = db.prepare('INSERT INTO settings(key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value');
  db.transaction(() => {
    up.run('criticalDays', String(crit)); up.run('approachingMonths', String(appr));
    up.run('monitorMonths', String(mon)); up.run('pharmacyName', name); up.run('reportBranding', branding);
  })();
  return getSettings(db);
}

module.exports = { getSettings, saveSettings, thresholdsOf, getRaw, setRaw, setLogo, getLogo, logoDataUrl, clearLogo, DEFAULTS, BRANDINGS, MAX_LOGO_BYTES };
