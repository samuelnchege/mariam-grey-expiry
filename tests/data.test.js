'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { openDb, fakeClock } = require('./helpers/db');
const P = require('../electron/services/products');
const B = require('../electron/services/batches');
const { runCleanup } = require('../electron/services/cleanup');
const { DEFAULT_THRESHOLDS: TH } = require('../electron/logic/dates');

const at = (y, m, d) => Date.UTC(y, m - 1, d, 10, 0, 0); // 11:00 Lagos same day
const NOW = '2026-11-29T10:00:00Z';
const mk = (db, name, batches = []) => {
  const p = P.createProduct(db, name);
  for (const [bn, mfg, exp] of batches) B.addBatch(db, p.productId, { batchNumber: bn, manufacturingDate: mfg, expiryDate: exp }, NOW);
  return p;
};
const count = (db) => db.prepare('SELECT COUNT(*) n FROM batches').get().n;

test('products: add, trim, preserve display name, block duplicates (case/space-insensitive)', () => {
  const db = openDb();
  const p = P.createProduct(db, '  Vitamin C   1000mg ');
  assert.equal(p.productName, 'Vitamin C   1000mg');
  assert.throws(() => P.createProduct(db, 'vitamin c 1000MG'), (e) => e.code === 'DUPLICATE');
  assert.throws(() => P.createProduct(db, 'VITAMIN   C 1000mg'), (e) => e.code === 'DUPLICATE');
  assert.throws(() => P.createProduct(db, '   '), (e) => e.code === 'VALIDATION');
  assert.equal(P.listProducts(db, {}, '2026-11-29').length, 1);
});
test('products: search and alphabetical order', () => {
  const db = openDb();
  ['zinc', 'Amoxicillin', 'paracetamol 500'].forEach((n) => P.createProduct(db, n));
  assert.deepEqual(P.listProducts(db, {}, '2026-11-29').map((p) => p.productName), ['Amoxicillin', 'paracetamol 500', 'zinc']);
  assert.deepEqual(P.listProducts(db, { search: ' PARA ' }, '2026-11-29').map((p) => p.productName), ['paracetamol 500']);
});
test('batches: several per product, correct relationships, different statuses', () => {
  const db = openDb();
  const a = mk(db, 'Vitamin C 1000mg', [['VC001', '10/01/2025', '01/12/2026'], ['VC002', '15/03/2025', '01/03/2027'], ['VC003', '20/06/2025', '01/01/2028']]);
  const b = mk(db, 'Other', [['X1', '01/01/2025', '01/01/2027']]);
  const rows = B.listBatchesForProduct(db, a.productId, '2026-11-29', TH);
  assert.equal(rows.length, 3);
  assert.deepEqual(rows.map((r) => r.status), ['critical', 'monitor', 'good']);
  assert.equal(rows[0].expiryDate, '01/12/2026');
  assert.equal(B.listBatchesForProduct(db, b.productId, '2026-11-29', TH).length, 1);
});
test('batches: validation', () => {
  const db = openDb(); const p = P.createProduct(db, 'X');
  const bad = (i) => assert.throws(() => B.addBatch(db, p.productId, i, NOW), (e) => e.code === 'VALIDATION');
  bad({ batchNumber: '', manufacturingDate: '', expiryDate: '01/01/2027' });
  bad({ batchNumber: '', manufacturingDate: '01/01/2026', expiryDate: '' });
  bad({ batchNumber: '', manufacturingDate: '31/02/2026', expiryDate: '01/01/2027' });
  bad({ batchNumber: '', manufacturingDate: '01/06/2026', expiryDate: '01/05/2026' });
  B.addBatch(db, p.productId, { batchNumber: '', manufacturingDate: '01/01/2026', expiryDate: '01/01/2027' }, NOW); // batch number optional
  assert.equal(count(db), 1);
});
test('batches: editing corrects data and updates status immediately', () => {
  const db = openDb(); const p = mk(db, 'X', [['A1', '01/01/2025', '01/01/2030']]);
  const id = B.listBatchesForProduct(db, p.productId, '2026-11-29', TH)[0].batchId;
  assert.equal(B.listBatchesForProduct(db, p.productId, '2026-11-29', TH)[0].status, 'good');
  B.updateBatch(db, id, { batchNumber: 'A1-fixed', manufacturingDate: '01/01/2025', expiryDate: '15/12/2026' });
  const r = B.listBatchesForProduct(db, p.productId, '2026-11-29', TH)[0];
  assert.equal(r.batchNumber, 'A1-fixed'); assert.equal(r.status, 'critical');
  assert.throws(() => B.updateBatch(db, id, { batchNumber: '', manufacturingDate: '01/01/2025', expiryDate: '01/01/2024' }), (e) => e.code === 'VALIDATION');
  assert.throws(() => B.updateBatch(db, 9999, { batchNumber: '', manufacturingDate: '01/01/2025', expiryDate: '01/01/2026' }), (e) => e.code === 'NOT_FOUND');
});
test('deleting one batch keeps siblings and the product; product with batches cannot be deleted', () => {
  const db = openDb(); const p = mk(db, 'X', [['A', '01/01/2025', '01/01/2027'], ['B', '01/01/2025', '01/02/2027']]);
  const [a, b] = B.listBatchesForProduct(db, p.productId, '2026-11-29', TH);
  assert.throws(() => P.deleteProduct(db, p.productId), (e) => e.code === 'HAS_BATCHES');
  B.deleteBatch(db, a.batchId);
  assert.equal(count(db), 1);
  assert.equal(B.listBatchesForProduct(db, p.productId, '2026-11-29', TH)[0].batchId, b.batchId);
  B.deleteBatch(db, b.batchId);
  assert.equal(P.getProduct(db, p.productId).productName, 'X'); // product survives its last batch
});
test('expiry query: month filter returns only that month, batch-based', () => {
  const db = openDb();
  mk(db, 'A', [['1', '01/01/2025', '30/11/2026'], ['2', '01/01/2025', '01/12/2026']]);
  mk(db, 'B', [['3', '01/01/2025', '01/11/2026'], ['4', '01/01/2025', '31/10/2026']]);
  const r = B.queryExpiry(db, { filter: { kind: 'month', year: 2026, month: 11 } }, '2026-11-29', TH);
  assert.deepEqual(r.map((x) => x.batchNumber), ['3', '1']);
});
test('expiry query: December-to-January next month, quick filters, search, sort', () => {
  const db = openDb();
  mk(db, 'Alpha', [['a1', '01/01/2025', '15/01/2027'], ['a2', '01/01/2025', '20/12/2026']]);
  mk(db, 'Beta', [['b1', '01/01/2025', '31/01/2027'], ['b2', '01/01/2025', '01/02/2027'], ['b3', '01/01/2025', '01/12/2026']]);
  const today = '2026-12-10';
  assert.deepEqual(B.queryExpiry(db, { filter: { kind: 'nextMonth' } }, today, TH).map((x) => x.batchNumber), ['a1', 'b1']);
  assert.deepEqual(B.queryExpiry(db, { filter: { kind: 'expired' } }, today, TH).map((x) => x.batchNumber), ['b3']);
  assert.equal(B.queryExpiry(db, { filter: { kind: 'all' } }, today, TH).length, 5);
  assert.deepEqual(B.queryExpiry(db, { filter: { kind: 'all' }, search: 'beta', sortKey: 'expiry', sortDir: 'desc' }, today, TH).map((x) => x.batchNumber), ['b2', 'b1', 'b3']);
  assert.equal(B.queryExpiry(db, { filter: { kind: 'within3' } }, today, TH).length, 4); // a1, a2, b1, b2 fall on or before 10/03/2027
});
test('dashboard stats come from real records', () => {
  const db = openDb();
  mk(db, 'A', [['1', '01/01/2025', '30/11/2026'], ['2', '01/01/2025', '15/12/2026'], ['3', '01/01/2025', '01/02/2027'], ['4', '01/01/2025', '01/01/2030'], ['5', '01/01/2025', '01/11/2026']]);
  mk(db, 'B');
  const s = B.dashboardStats(db, '2026-11-29', TH);
  assert.equal(s.totalProducts, 2); assert.equal(s.activeBatches, 4);
  assert.equal(s.expiringThisMonth, 2); assert.equal(s.expiringNextMonth, 1);
  assert.equal(s.approaching, 3); assert.equal(s.expiredAwaitingDeletion, 1);
});

// ---- automatic deletion ----
test('cleanup: not expired / expired within retention / eligible / edge dates', () => {
  const db = openDb();
  mk(db, 'A', [['future', '01/01/2025', '01/01/2027'], ['today', '01/01/2025', '05/12/2026'], ['recent', '01/01/2025', '06/11/2026'], ['edge', '01/01/2025', '05/11/2026'], ['old', '01/01/2025', '01/01/2026']]);
  const { clock } = fakeClock(at(2026, 12, 5)); // 05/12/2026
  const r = runCleanup(db, clock);
  assert.equal(r.deleted, 2); // 'edge' (eligible exactly today) and 'old'
  const left = db.prepare('SELECT batchNumber FROM batches ORDER BY batchNumber').all().map((x) => x.batchNumber);
  assert.deepEqual(left, ['future', 'recent', 'today']);
  assert.equal(P.listProducts(db, {}, '2026-12-05').length, 1); // product kept
  assert.equal(db.prepare('SELECT COUNT(*) n FROM system_log').get().n, 1);
});
test('cleanup: month-end rule 31/01 -> 28/02 (and 29/02 in leap year)', () => {
  const db = openDb(); mk(db, 'A', [['m', '01/01/2026', '31/01/2027']]);
  assert.equal(runCleanup(db, fakeClock(at(2027, 2, 27)).clock).deleted, 0);
  assert.equal(runCleanup(db, fakeClock(at(2027, 2, 28)).clock).deleted, 1);
  const d2 = openDb(); mk(d2, 'A', [['m', '01/01/2027', '31/01/2028']]);
  assert.equal(runCleanup(d2, fakeClock(at(2028, 2, 28)).clock).deleted, 0);
  assert.equal(runCleanup(d2, fakeClock(at(2028, 2, 29)).clock).deleted, 1);
});
test('cleanup: uses the Lagos date, not UTC', () => {
  const db = openDb(); mk(db, 'A', [['x', '01/01/2026', '05/11/2026']]);
  // 04/12/2026 23:30 UTC = 05/12/2026 00:30 Lagos -> eligible
  assert.equal(runCleanup(db, fakeClock(Date.UTC(2026, 11, 4, 23, 30)).clock).deleted, 1);
});
test('cleanup: uncertain time postpones deletion (every unsafe state)', () => {
  const db = openDb(); mk(db, 'A', [['old', '01/01/2025', '01/01/2026']]);
  const { TrustedClock } = require('../electron/time/clock');
  assert.equal(runCleanup(db, new TrustedClock()).ran, false);       // no trusted time
  const f1 = fakeClock(at(2026, 12, 5)); f1.clock.markResume();
  assert.equal(runCleanup(db, f1.clock).deleted, 0);                  // after resume
  const f2 = fakeClock(at(2026, 12, 5)); f2.advance(10000); f2.t.wall += 5 * 86400e3;
  assert.equal(runCleanup(db, f2.clock).ran, false);                  // Windows date changed (observe inside cleanup)
  const f3 = fakeClock(at(2026, 12, 5)); f3.clock.anchorTo(at(2026, 12, 5), { suspicious: true });
  assert.equal(runCleanup(db, f3.clock).ran, false);                  // rollback suspected
  const f4 = fakeClock(at(2026, 12, 5)); f4.clock.requireReverify('restore');
  assert.equal(runCleanup(db, f4.clock).ran, false);                  // after restore
  assert.equal(count(db), 1);
});
test('cleanup: deleted batches vanish from profiles, filters and reports; siblings stay', () => {
  const db = openDb(); const p = mk(db, 'A', [['old', '01/01/2025', '01/01/2026'], ['keep', '01/01/2025', '01/01/2030']]);
  runCleanup(db, fakeClock(at(2026, 12, 5)).clock);
  assert.deepEqual(B.listBatchesForProduct(db, p.productId, '2026-12-05', TH).map((b) => b.batchNumber), ['keep']);
  assert.equal(B.queryExpiry(db, { filter: { kind: 'expired' } }, '2026-12-05', TH).length, 0);
  assert.equal(B.queryExpiry(db, { filter: { kind: 'all' } }, '2026-12-05', TH).length, 1);
});
test('cleanup is transactional: a failure deletes nothing', () => {
  const db = openDb(); mk(db, 'A', [['o1', '01/01/2025', '01/01/2026'], ['o2', '01/01/2025', '01/02/2026']]);
  const real = db.prepare.bind(db);
  let n = 0;
  const flaky = { ...db, prepare: (sql) => { const s = real(sql); if (!/DELETE FROM batches/.test(sql)) return s; return { run: (...a) => { if (++n === 2) throw new Error('disk error'); return s.run(...a); } }; } };
  assert.throws(() => runCleanup(flaky, fakeClock(at(2026, 12, 5)).clock), /disk error/);
  assert.equal(count(db), 2);
});
