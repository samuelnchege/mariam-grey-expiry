'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'); const os = require('os'); const path = require('path');
const { openDb } = require('./helpers/db');
const { makePng } = require('./helpers/png');
const S = require('../electron/services/settings');
const R = require('../electron/services/reports');
const has = (m) => { try { require(m); return true; } catch { return false; } };
const base = { criticalDays: 30, approachingMonths: 3, monitorMonths: 6, pharmacyName: 'Mariam Grey Pharmacy' };

test('logo upload: stored, read back with size, and previewable', () => {
  const db = openDb(); const png = makePng(64, 32);
  const info = S.setLogo(db, png);
  assert.deepEqual([info.mime, info.width, info.height], ['image/png', 64, 32]);
  const l = S.getLogo(db);
  assert.equal(l.width, 64); assert.ok(l.buffer.equals(png));
  assert.ok(S.logoDataUrl(db).startsWith('data:image/png;base64,'));
});
test('logo upload rejects non-images, tiny images and oversized files', () => {
  const db = openDb();
  assert.throws(() => S.setLogo(db, Buffer.from('this is plain text, not a picture at all!!')), (e) => e.code === 'INVALID_IMAGE');
  assert.throws(() => S.setLogo(db, makePng(4, 4)), (e) => e.code === 'INVALID_IMAGE');
  assert.throws(() => S.setLogo(db, Buffer.alloc(S.MAX_LOGO_BYTES + 1)), (e) => e.code === 'IMAGE_TOO_LARGE');
  assert.equal(S.getLogo(db), null);
});
test('report heading: name / logo / both, and logo options need a logo', () => {
  const db = openDb();
  assert.throws(() => S.saveSettings(db, { ...base, reportBranding: 'both' }), (e) => e.code === 'VALIDATION' && !!e.fields.reportBranding);
  assert.equal(S.saveSettings(db, { ...base, reportBranding: 'name' }).reportBranding, 'name');
  S.setLogo(db, makePng());
  assert.equal(S.saveSettings(db, { ...base, reportBranding: 'logo' }).reportBranding, 'logo');
  assert.equal(S.saveSettings(db, { ...base, reportBranding: 'both' }).reportBranding, 'both');
  assert.throws(() => S.saveSettings(db, { ...base, reportBranding: 'banana' }), (e) => e.code === 'VALIDATION');
});
test('removing the logo falls back to name only', () => {
  const db = openDb(); S.setLogo(db, makePng()); S.saveSettings(db, { ...base, reportBranding: 'logo' });
  S.clearLogo(db);
  assert.equal(S.getSettings(db).reportBranding, 'name'); assert.equal(S.getLogo(db), null);
});
test('buildReport uses the logo only when one exists', () => {
  const db = openDb(); const ctx = { pharmacyName: 'MG', filter: { kind: 'all' }, today: '2026-11-29' };
  assert.equal(R.buildReport([], { ...ctx, reportBranding: 'both', logo: null }).logo, null);       // no logo -> name
  assert.equal(R.buildReport([], { ...ctx, reportBranding: 'both', logo: null }).showName, true);
  S.setLogo(db, makePng()); const logo = S.getLogo(db);
  const both = R.buildReport([], { ...ctx, reportBranding: 'both', logo });
  const only = R.buildReport([], { ...ctx, reportBranding: 'logo', logo });
  const name = R.buildReport([], { ...ctx, reportBranding: 'name', logo });
  assert.deepEqual([!!both.logo, both.showName], [true, true]);
  assert.deepEqual([!!only.logo, only.showName], [true, false]);
  assert.deepEqual([!!name.logo, name.showName], [false, true]);
});
test('PDF and Excel with a logo are produced (needs pdfkit/exceljs)', { skip: !(has('pdfkit') && has('exceljs')) }, async () => {
  const db = openDb(); S.setLogo(db, makePng(120, 40)); const logo = S.getLogo(db);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mg-'));
  for (const reportBranding of ['both', 'logo', 'name']) {
    const rep = R.buildReport([{ productName: 'Alpha', batchNumber: 'A1', manufacturingDate: '01/01/2025', expiryDate: '10/11/2026', statusLabel: 'Critical' }], { pharmacyName: 'Mariam Grey Pharmacy', filter: { kind: 'month', year: 2026, month: 11 }, today: '2026-11-29', reportBranding, logo });
    const pdf = path.join(dir, `${reportBranding}.pdf`), xlsx = path.join(dir, `${reportBranding}.xlsx`);
    await R.exportPdf(rep, pdf); await R.exportExcel(rep, xlsx);
    assert.ok(fs.readFileSync(pdf).toString('latin1').startsWith('%PDF'));
    const ExcelJS = require('exceljs'); const wb = new ExcelJS.Workbook(); await wb.xlsx.readFile(xlsx);
    assert.equal(wb.model.media.length, reportBranding === 'name' ? 0 : 1);
    const row1 = []; wb.worksheets[0].getRow(1).eachCell((c) => row1.push(c.value));
    assert.equal(row1.includes('Mariam Grey Pharmacy'), reportBranding !== 'logo');
  }
});
