'use strict';
const { AppError } = require('../errors');
const D = require('../logic/dates');

function validateBatchInput(input) {
  const errors = {};
  const bn = typeof input.batchNumber === 'string' ? input.batchNumber.trim() : '';
  if (bn.length > 100) errors.batchNumber = 'Use 100 characters or fewer.';
  const mfg = D.parseDMY(input.manufacturingDate);
  const exp = D.parseDMY(input.expiryDate);
  if (!String(input.manufacturingDate || '').trim()) errors.manufacturingDate = 'Enter the manufacturing date (DD/MM/YYYY).';
  else if (!mfg) errors.manufacturingDate = 'Not a valid date. Use DD/MM/YYYY.';
  if (!String(input.expiryDate || '').trim()) errors.expiryDate = 'Enter the expiry date (DD/MM/YYYY).';
  else if (!exp) errors.expiryDate = 'Not a valid date. Use DD/MM/YYYY.';
  if (mfg && exp && exp < mfg) errors.expiryDate = 'Expiry date cannot be earlier than the manufacturing date.';
  if (Object.keys(errors).length) throw new AppError('VALIDATION', 'Please correct the highlighted fields.', errors);
  return { batchNumber: bn || null, manufacturingDate: mfg, expiryDate: exp };
}

function addBatch(db, productId, input, registeredAtIso) {
  const v = validateBatchInput(input);
  if (!db.prepare('SELECT 1 FROM products WHERE productId=?').get(productId)) throw new AppError('NOT_FOUND', 'That product no longer exists.');
  const r = db.prepare('INSERT INTO batches(productId,batchNumber,manufacturingDate,expiryDate,dateRegistered) VALUES (?,?,?,?,?)')
    .run(productId, v.batchNumber, v.manufacturingDate, v.expiryDate, registeredAtIso);
  return { batchId: Number(r.lastInsertRowid) };
}
function updateBatch(db, batchId, input) {
  const v = validateBatchInput(input);
  const r = db.prepare('UPDATE batches SET batchNumber=?, manufacturingDate=?, expiryDate=? WHERE batchId=?')
    .run(v.batchNumber, v.manufacturingDate, v.expiryDate, batchId);
  if (r.changes === 0) throw new AppError('NOT_FOUND', 'That batch no longer exists (it may have been removed automatically).');
}
/** Deletes exactly one batch; sibling batches and the product are untouched. */
function deleteBatch(db, batchId) {
  const r = db.prepare('DELETE FROM batches WHERE batchId=?').run(batchId);
  if (r.changes === 0) throw new AppError('NOT_FOUND', 'That batch no longer exists.');
}

function decorate(row, today, thresholds) {
  const status = D.expiryStatus(row.expiryDate, today, thresholds);
  return {
    batchId: row.batchId, productId: row.productId, productName: row.productName,
    batchNumber: row.batchNumber || '',
    manufacturingDate: D.formatDMY(row.manufacturingDate), expiryDate: D.formatDMY(row.expiryDate),
    expiryISO: row.expiryDate, mfgISO: row.manufacturingDate,
    status, statusLabel: D.STATUS_LABELS[status],
    remaining: D.remainingText(row.expiryDate, today),
    daysRemaining: D.diffDays(row.expiryDate, today)
  };
}
const SELECT = `SELECT b.batchId, b.productId, p.productName, b.batchNumber, b.manufacturingDate, b.expiryDate
                  FROM batches b JOIN products p ON p.productId = b.productId`;

function listBatchesForProduct(db, productId, today, thresholds) {
  return db.prepare(SELECT + ' WHERE b.productId=? ORDER BY b.expiryDate').all(productId).map((r) => decorate(r, today, thresholds));
}

const SORTERS = {
  product: (a, b) => a.productName.localeCompare(b.productName, undefined, { sensitivity: 'base' }),
  batchNumber: (a, b) => a.batchNumber.localeCompare(b.batchNumber, undefined, { numeric: true, sensitivity: 'base' }),
  manufacturing: (a, b) => a.mfgISO.localeCompare(b.mfgISO),
  expiry: (a, b) => a.expiryISO.localeCompare(b.expiryISO),
  status: (a, b) => D.STATUS_SEVERITY[a.status] - D.STATUS_SEVERITY[b.status]
};
/** Batch-based expiry query: filter by expiry-date range, then search + sort. Used by the screen AND the exports. */
function queryExpiry(db, { filter, search = '', sortKey = 'expiry', sortDir = 'asc' }, today, thresholds) {
  const { start, end } = D.filterRange(filter, today);
  const q = String(search || '').trim().toLowerCase();
  let rows = db.prepare(SELECT + ' WHERE (? IS NULL OR b.expiryDate >= ?) AND (? IS NULL OR b.expiryDate <= ?)').all(start, start, end, end)
    .map((r) => decorate(r, today, thresholds));
  if (q) rows = rows.filter((r) => r.productName.toLowerCase().includes(q) || r.batchNumber.toLowerCase().includes(q));
  const cmp = SORTERS[sortKey] || SORTERS.expiry;
  const dir = sortDir === 'desc' ? -1 : 1;
  rows.sort((a, b) => dir * cmp(a, b) || a.expiryISO.localeCompare(b.expiryISO) || SORTERS.product(a, b));
  return rows;
}

function dashboardStats(db, today, thresholds) {
  const one = (sql, ...a) => db.prepare(sql).get(...a).n;
  const tm = D.filterRange({ kind: 'thisMonth' }, today), nm = D.filterRange({ kind: 'nextMonth' }, today);
  const apprEnd = D.addMonths(today, thresholds.approachingMonths);
  return {
    totalProducts: one('SELECT COUNT(*) n FROM products'),
    activeBatches: one('SELECT COUNT(*) n FROM batches WHERE expiryDate >= ?', today),
    expiringThisMonth: one('SELECT COUNT(*) n FROM batches WHERE expiryDate BETWEEN ? AND ?', tm.start, tm.end),
    expiringNextMonth: one('SELECT COUNT(*) n FROM batches WHERE expiryDate BETWEEN ? AND ?', nm.start, nm.end),
    // "Approaching" card = Approaching Expiry + Critical (not yet expired)
    approaching: one('SELECT COUNT(*) n FROM batches WHERE expiryDate BETWEEN ? AND ?', today, apprEnd),
    expiredAwaitingDeletion: one('SELECT COUNT(*) n FROM batches WHERE expiryDate < ?', today),
    recentProducts: db.prepare('SELECT productId, productName FROM products ORDER BY productId DESC LIMIT 6').all(),
    recentBatches: db.prepare(SELECT + ' ORDER BY b.batchId DESC LIMIT 6').all().map((r) => decorate(r, today, thresholds))
  };
}
module.exports = { validateBatchInput, addBatch, updateBatch, deleteBatch, listBatchesForProduct, queryExpiry, dashboardStats, decorate };
