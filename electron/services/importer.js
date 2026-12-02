'use strict';
const fs = require('fs');
const path = require('path');
const { AppError } = require('../errors');
const { nameKey } = require('../logic/names');
const { cleanName } = require('./products');

const MAX_ROWS = 100000;

/** Minimal RFC-4180 CSV parser (quotes, escaped quotes, CRLF, BOM). Returns array of string arrays. */
function parseCsv(text) {
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  const rows = []; let row = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += c;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows;
}
const cellText = (v) => {
  if (v == null) return '';
  if (typeof v === 'object') {
    if (v.richText) return v.richText.map((t) => t.text).join('');
    if (v.result !== undefined) return cellText(v.result);
    if (v.text !== undefined) return cellText(v.text);
    if (v instanceof Date) return v.toISOString();
    return '';
  }
  return String(v);
};

/** First non-empty row = headers; the rest = data (row numbers are file row numbers). */
function toTable(grid) {
  const firstIdx = grid.findIndex((r) => r.some((c) => String(c).trim() !== ''));
  if (firstIdx === -1) throw new AppError('EMPTY_FILE', 'The file has no data.');
  const width = Math.max(...grid.map((r) => r.length));
  const headers = Array.from({ length: width }, (_, i) => String(grid[firstIdx][i] ?? '').trim() || `Column ${i + 1}`);
  const rows = grid.slice(firstIdx + 1).map((r, i) => ({ rowNumber: firstIdx + 2 + i, cells: headers.map((_, c) => String(r[c] ?? '')) }));
  if (rows.length > MAX_ROWS) throw new AppError('TOO_LARGE', `The file has more than ${MAX_ROWS} rows.`);
  return { headers, rows };
}

async function readImportFile(file) {
  const ext = path.extname(file).toLowerCase();
  if (ext === '.xls') throw new AppError('UNSUPPORTED_XLS', 'This is an older Excel (.xls) file. Open it in Excel and choose Save As > Excel Workbook (.xlsx), or export the list from QuickBooks as CSV, then try again.');
  if (ext === '.csv') return toTable(parseCsv(fs.readFileSync(file, 'utf8')));
  if (ext === '.xlsx') {
    const ExcelJS = require('exceljs');
    const wb = new ExcelJS.Workbook();
    try { await wb.xlsx.readFile(file); } catch { throw new AppError('INVALID_FILE', 'This file could not be read. Make sure it is a valid .xlsx workbook.'); }
    const ws = wb.worksheets[0];
    if (!ws) throw new AppError('EMPTY_FILE', 'The workbook has no sheets.');
    const grid = [];
    ws.eachRow({ includeEmpty: true }, (row, n) => {
      const cells = []; row.eachCell({ includeEmpty: true }, (c, col) => { cells[col - 1] = cellText(c.value); });
      grid[n - 1] = Array.from(cells, (x) => x ?? '');
    });
    return toTable(Array.from(grid, (r) => r || []));
  }
  throw new AppError('UNSUPPORTED_TYPE', 'Choose an Excel (.xlsx) or CSV (.csv) file.');
}

/**
 * Classify every row so nothing is silently dropped.
 * statuses: new | empty | invalid | duplicate-in-file | exists | excluded
 */
function classify(table, colIndex, existingKeys, excluded = new Set()) {
  if (!Number.isInteger(colIndex) || colIndex < 0 || colIndex >= table.headers.length) throw new AppError('NO_COLUMN', 'Choose the column that contains the product names.');
  const seen = new Set();
  return table.rows.map((r) => {
    const raw = r.cells[colIndex] ?? '';
    const item = { rowNumber: r.rowNumber, name: raw.trim(), status: 'new' };
    if (excluded.has(r.rowNumber)) return { ...item, status: 'excluded' };
    if (!item.name) return { ...item, status: 'empty' };
    try { cleanName(item.name); } catch { return { ...item, status: 'invalid' }; }
    const key = nameKey(item.name);
    if (existingKeys.has(key)) return { ...item, status: 'exists' };
    if (seen.has(key)) return { ...item, status: 'duplicate-in-file' };
    seen.add(key);
    return item;
  });
}
const loadExistingKeys = (db) => new Set(db.prepare('SELECT nameKey FROM products').all().map((r) => r.nameKey));

function summarize(items) {
  const count = (s) => items.filter((i) => i.status === s).length;
  return { toImport: count('new'), empty: count('empty'), invalid: count('invalid'), duplicateInFile: count('duplicate-in-file'), alreadyExist: count('exists'), excluded: count('excluded'), total: items.length };
}

/** All-or-nothing: one transaction; any failure rolls back every row. */
function commitImport(db, items) {
  const ins = db.prepare('INSERT INTO products(productName,nameKey) VALUES (?,?)');
  const fresh = items.filter((i) => i.status === 'new');
  db.transaction(() => { for (const i of fresh) ins.run(i.name, nameKey(i.name)); })();
  return { imported: fresh.length, ...summarize(items), toImport: 0 };
}
module.exports = { parseCsv, toTable, readImportFile, classify, loadExistingKeys, summarize, commitImport };
