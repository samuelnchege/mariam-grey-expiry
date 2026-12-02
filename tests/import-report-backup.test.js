'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'); const os = require('os'); const path = require('path');
const { openDb, fakeClock } = require('./helpers/db');
const P = require('../electron/services/products');
const B = require('../electron/services/batches');
const I = require('../electron/services/importer');
const R = require('../electron/services/reports');
const K = require('../electron/services/backup');
const state = require('../electron/time/state');
const { DEFAULT_THRESHOLDS: TH } = require('../electron/logic/dates');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'mg-'));
const has = (m) => { try { require(m); return true; } catch { return false; } };
const NOW = '2026-11-29T10:00:00Z';

// ---------- import ----------
const csv = 'Item,Description,Price\r\n"Paracetamol 500mg",tab,10\r\n,,\r\n"  paracetamol   500MG ",dup,10\r\n"Amoxicillin ""Forte""",cap,20\r\nVitamin C,,5\r\n';
test('CSV parsing handles quotes, CRLF, empty rows', () => {
  const t = I.toTable(I.parseCsv(csv));
  assert.deepEqual(t.headers, ['Item', 'Description', 'Price']);
  assert.equal(t.rows[2].cells[0], '  paracetamol   500MG ');
  assert.equal(t.rows[3].cells[0], 'Amoxicillin "Forte"');
});
test('import preview: empty, duplicate-in-file, already-exists, exclusions (nothing silently dropped)', () => {
  const db = openDb(); P.createProduct(db, 'vitamin c');
  const t = I.toTable(I.parseCsv(csv));
  const items = I.classify(t, 0, I.loadExistingKeys(db));
  assert.deepEqual(items.map((i) => i.status), ['new', 'empty', 'duplicate-in-file', 'new', 'exists']);
  const s = I.summarize(items);
  assert.equal(s.total, items.length);
  assert.deepEqual([s.toImport, s.empty, s.duplicateInFile, s.alreadyExist], [2, 1, 1, 1]);
  // excluding the first occurrence promotes the later duplicate to "new"
  const ex = I.classify(t, 0, I.loadExistingKeys(db), new Set([items[0].rowNumber]));
  assert.deepEqual(ex.map((i) => i.status), ['excluded', 'empty', 'new', 'new', 'exists']);
});
test('import: missing/invalid product-name column is rejected', () => {
  const t = I.toTable(I.parseCsv(csv));
  assert.throws(() => I.classify(t, 9, new Set()), (e) => e.code === 'NO_COLUMN');
  assert.throws(() => I.classify(t, undefined, new Set()), (e) => e.code === 'NO_COLUMN');
  assert.throws(() => I.toTable(I.parseCsv('\n\n,,\n')), (e) => e.code === 'EMPTY_FILE');
});
test('import commit saves products, creates no batches; summary adds up', () => {
  const db = openDb(); P.createProduct(db, 'vitamin c');
  const items = I.classify(I.toTable(I.parseCsv(csv)), 0, I.loadExistingKeys(db));
  const sum = I.commitImport(db, items);
  assert.equal(sum.imported, 2);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM products').get().n, 3);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM batches').get().n, 0);
});
test('partial import failure rolls everything back', () => {
  const db = openDb();
  const items = I.classify(I.toTable(I.parseCsv('Name\nA\nB\nC\nD\n')), 0, new Set());
  const real = db.prepare.bind(db); let n = 0;
  const flaky = { ...db, prepare: (sql) => { const s = real(sql); return /INSERT INTO products/.test(sql) ? { run: (...a) => { if (++n === 3) throw new Error('boom'); return s.run(...a); } } : s; } };
  assert.throws(() => I.commitImport(flaky, items), /boom/);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM products').get().n, 0);
});
test('legacy .xls and unknown types give clear errors', async () => {
  await assert.rejects(I.readImportFile('/x/items.xls'), (e) => e.code === 'UNSUPPORTED_XLS' && /xlsx/.test(e.message));
  await assert.rejects(I.readImportFile('/x/items.pdf'), (e) => e.code === 'UNSUPPORTED_TYPE');
});
test('valid .xlsx import (needs exceljs: run npm install first)', { skip: !has('exceljs') }, async () => {
  const ExcelJS = require('exceljs'); const f = path.join(tmp(), 'items.xlsx');
  const wb = new ExcelJS.Workbook(); const ws = wb.addWorksheet('Items');
  ws.addRow(['Item', 'Description']); ws.addRow(['Zinc 20mg', 'x']); ws.addRow([]); ws.addRow([{ richText: [{ text: 'Folic ' }, { text: 'Acid' }] }, 'y']);
  await wb.xlsx.writeFile(f);
  const t = await I.readImportFile(f);
  assert.deepEqual(t.headers, ['Item', 'Description']);
  assert.deepEqual(I.classify(t, 0, new Set()).map((i) => [i.name, i.status]), [['Zinc 20mg', 'new'], ['', 'empty'], ['Folic Acid', 'new']]);
  fs.writeFileSync(path.join(path.dirname(f), 'bad.xlsx'), 'not a workbook');
  await assert.rejects(I.readImportFile(path.join(path.dirname(f), 'bad.xlsx')), (e) => e.code === 'INVALID_FILE');
});

// ---------- exports ----------
function seed(db) {
  const a = P.createProduct(db, 'Alpha'), b = P.createProduct(db, 'Beta');
  const add = (p, bn, e) => B.addBatch(db, p.productId, { batchNumber: bn, manufacturingDate: '01/01/2025', expiryDate: e }, NOW);
  add(a, 'A1', '10/11/2026'); add(a, 'A2', '30/11/2026'); add(b, 'B1', '05/11/2026'); add(b, 'B2', '01/12/2026'); add(b, '', '15/01/2027');
}
test('report contains only the filtered rows, correct period and DD/MM/YYYY', () => {
  const db = openDb(); seed(db);
  const filter = { kind: 'month', year: 2026, month: 11 };
  const rows = B.queryExpiry(db, { filter }, '2026-11-29', TH);
  const rep = R.buildReport(rows, { pharmacyName: 'Mariam Grey Pharmacy', filter, today: '2026-11-29' });
  assert.equal(rep.rows.length, 3);
  assert.equal(rep.period, 'November 2026'); assert.equal(rep.generated, '29/11/2026');
  assert.deepEqual(rep.rows.map((r) => r[2]), ['B1', 'A1', 'A2']);
  assert.deepEqual(rep.rows[0].slice(3, 5), ['01/01/2025', '05/11/2026']);
  assert.equal(rep.rows[0][6], ''); // blank verification/remarks column
  assert.ok(R.periodLabel({ kind: 'nextMonth' }, '2026-12-10').startsWith('January 2027'));
});
test('Excel export has only the filtered rows (needs exceljs)', { skip: !has('exceljs') }, async () => {
  const db = openDb(); seed(db);
  const filter = { kind: 'month', year: 2026, month: 11 };
  const rep = R.buildReport(B.queryExpiry(db, { filter }, '2026-11-29', TH), { pharmacyName: 'Mariam Grey Pharmacy', filter, today: '2026-11-29' });
  const f = path.join(tmp(), 'r.xlsx'); await R.exportExcel(rep, f);
  const ExcelJS = require('exceljs'); const wb = new ExcelJS.Workbook(); await wb.xlsx.readFile(f);
  const ws = wb.worksheets[0]; const vals = []; ws.eachRow((r) => vals.push(r.values.slice(1)));
  assert.equal(vals[0][0], 'Mariam Grey Pharmacy');
  assert.ok(vals.some((v) => v[0] === 'Reporting period:' && v[1] === 'November 2026'));
  const data = vals.filter((v) => /^\d+$/.test(String(v[0])));
  assert.equal(data.length, 3); assert.equal(data[0][4], '05/11/2026');
});
test('PDF export is a valid multi-page A4 landscape document (needs pdfkit)', { skip: !has('pdfkit') }, async () => {
  const rep = { pharmacyName: 'Mariam Grey Pharmacy', title: 'Expiry Report', period: 'November 2026', generated: '29/11/2026', headers: R.HEADERS,
    rows: Array.from({ length: 60 }, (_, i) => [String(i + 1), 'Product ' + i, 'B' + i, '01/01/2025', '10/11/2026', 'Critical', '']) };
  const f = path.join(tmp(), 'r.pdf'); await R.exportPdf(rep, f);
  const buf = fs.readFileSync(f).toString('latin1');
  assert.ok(buf.startsWith('%PDF'));
  assert.ok((buf.match(/\/Type \/Page\b/g) || []).length >= 2);
  assert.ok(/841\.89/.test(buf)); // landscape width
  const empty = path.join(tmp(), 'e.pdf'); await R.exportPdf({ ...rep, rows: [] }, empty);
  assert.ok(fs.statSync(empty).size > 500);
});

// ---------- backup / restore ----------
test('backup is complete, verified, and restores onto a fresh install', () => {
  const dir = tmp(); const src = openDb(path.join(dir, 'live.db')); seed(src);
  src.prepare("INSERT INTO settings(key,value) VALUES ('criticalDays','20')").run();
  src.prepare("INSERT INTO time_verifications(verifiedAtUtc,sources) VALUES (?,?)").run('2026-11-29T10:00:00Z', 'a,b');
  const bk = path.join(dir, 'MariamGrey_Expiry_Backup_2026-11-29.db');
  const r = K.createBackup(src, bk, openDb);
  assert.deepEqual([r.products, r.batches], [2, 5]);
  const fresh = openDb(path.join(dir, 'new-pc.db'));
  const out = K.restoreBackup({ dbPath: path.join(dir, 'new-pc.db'), backupPath: bk, currentDb: fresh, openDb, safetyDir: path.join(dir, 'safety'), stamp: 't1' });
  assert.equal(out.db.prepare('SELECT COUNT(*) n FROM batches').get().n, 5);
  assert.equal(out.db.prepare("SELECT value FROM settings WHERE key='criticalDays'").get().value, '20');
  assert.equal(out.db.prepare('SELECT COUNT(*) n FROM time_verifications').get().n, 1);
  assert.equal(out.db.prepare('PRAGMA user_version').get().user_version, 1);
  assert.ok(fs.existsSync(out.safetyCopy));
});
test('restore REPLACES (never merges), keeps a safety copy of current data', () => {
  const dir = tmp(); const dbPath = path.join(dir, 'live.db'); const live = openDb(dbPath);
  P.createProduct(live, 'Old product'); const bk = path.join(dir, 'b.db'); K.createBackup(live, bk, openDb);
  P.createProduct(live, 'Newer product');
  const out = K.restoreBackup({ dbPath, backupPath: bk, currentDb: live, openDb, safetyDir: path.join(dir, 's'), stamp: 't2' });
  assert.deepEqual(out.db.prepare('SELECT productName FROM products').all().map((r) => r.productName), ['Old product']);
  const safety = openDb(out.safetyCopy, { readonly: true });
  assert.equal(safety.prepare('SELECT COUNT(*) n FROM products').get().n, 2);
});
test('invalid backups are rejected and the current database is untouched', () => {
  const dir = tmp(); const dbPath = path.join(dir, 'live.db'); const live = openDb(dbPath); P.createProduct(live, 'Keep me');
  const garbage = path.join(dir, 'g.db'); fs.writeFileSync(garbage, 'this is not sqlite at all');
  const foreign = path.join(dir, 'f.db'); const f = openDb(foreign); f.exec('CREATE TABLE other(x)'); f.exec("DELETE FROM settings"); f.close();
  const newer = path.join(dir, 'n.db'); K.createBackup(live, newer, openDb);
  const nd = openDb(newer); nd.exec('PRAGMA user_version = 99'); nd.close();
  for (const bad of [garbage, foreign, newer, path.join(dir, 'missing.db')]) {
    assert.throws(() => K.restoreBackup({ dbPath, backupPath: bad, currentDb: live, openDb, safetyDir: path.join(dir, 's'), stamp: 'x' }), (e) => e.code === 'INVALID_BACKUP');
  }
  assert.equal(live.prepare('SELECT COUNT(*) n FROM products').get().n, 1); // still open and intact
});
test('restoring an old backup cannot wind trusted time back or enable deletion', () => {
  const dir = tmp(); const hwFile = path.join(dir, 'time-state.json');
  const dbPath = path.join(dir, 'live.db'); const live = openDb(dbPath);
  live.prepare("INSERT INTO settings(key,value) VALUES ('lastVerifiedUtc', ?)").run(String(Date.UTC(2026, 0, 1)));
  const old = path.join(dir, 'old.db'); K.createBackup(live, old, openDb);
  state.writeHighWater(hwFile, Date.UTC(2026, 10, 29)); // recent verification already on record
  B.addBatch(live, P.createProduct(live, 'X').productId, { batchNumber: 'e', manufacturingDate: '01/01/2020', expiryDate: '01/01/2021' }, NOW);
  const { clock } = fakeClock(Date.UTC(2026, 11, 29, 10));
  const out = K.restoreBackup({ dbPath, backupPath: old, currentDb: live, openDb, safetyDir: path.join(dir, 's'), stamp: 'r' });
  clock.requireReverify('restore'); // what the app does after every restore
  const restoredHw = Number(out.db.prepare("SELECT value FROM settings WHERE key='lastVerifiedUtc'").get().value);
  state.writeHighWater(hwFile, restoredHw);
  assert.equal(state.readHighWater(hwFile), Date.UTC(2026, 10, 29)); // not rolled back
  assert.equal(clock.canDelete().allowed, false);                    // cleanup waits for fresh verification
});
