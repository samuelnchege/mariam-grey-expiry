'use strict';
const { AppError } = require('../errors');
const { nameKey } = require('../logic/names');

const MAX_NAME = 200;
function cleanName(name) {
  const n = typeof name === 'string' ? name.trim() : '';
  if (!n) throw new AppError('VALIDATION', 'Product name cannot be empty.', { productName: 'Enter the product name.' });
  if (n.length > MAX_NAME) throw new AppError('VALIDATION', 'Product name is too long.', { productName: `Use ${MAX_NAME} characters or fewer.` });
  return n;
}
const dupError = (existing) => new AppError('DUPLICATE', `"${existing}" is already registered.`, { productName: 'A product with this name already exists.' });

function createProduct(db, name) {
  const clean = cleanName(name);
  const key = nameKey(clean);
  const ex = db.prepare('SELECT productName FROM products WHERE nameKey=?').get(key);
  if (ex) throw dupError(ex.productName);
  const r = db.prepare('INSERT INTO products(productName,nameKey) VALUES (?,?)').run(clean, key);
  return { productId: Number(r.lastInsertRowid), productName: clean };
}
function updateProduct(db, productId, name) {
  const clean = cleanName(name);
  const key = nameKey(clean);
  const ex = db.prepare('SELECT productId, productName FROM products WHERE nameKey=?').get(key);
  if (ex && ex.productId !== productId) throw dupError(ex.productName);
  const r = db.prepare('UPDATE products SET productName=?, nameKey=? WHERE productId=?').run(clean, key, productId);
  if (r.changes === 0) throw new AppError('NOT_FOUND', 'That product no longer exists.');
  return { productId, productName: clean };
}
function getProduct(db, productId) {
  const p = db.prepare('SELECT productId, productName FROM products WHERE productId=?').get(productId);
  if (!p) throw new AppError('NOT_FOUND', 'That product no longer exists.');
  return p;
}
function listProducts(db, { search = '' } = {}, today) {
  const q = nameKey(search || '');
  return db.prepare(
    `SELECT p.productId, p.productName, COUNT(b.batchId) AS batchCount,
            MIN(CASE WHEN b.expiryDate >= ? THEN b.expiryDate END) AS nextExpiry
       FROM products p LEFT JOIN batches b ON b.productId = p.productId
      WHERE (? = '' OR instr(p.nameKey, ?) > 0)
      GROUP BY p.productId ORDER BY p.productName COLLATE NOCASE`
  ).all(today, q, q);
}
/** A product can only be removed when it has no batches (never cascades). */
function deleteProduct(db, productId) {
  const n = db.prepare('SELECT COUNT(*) AS n FROM batches WHERE productId=?').get(productId).n;
  if (n > 0) throw new AppError('HAS_BATCHES', 'This product still has batches. Delete its batches first.');
  const r = db.prepare('DELETE FROM products WHERE productId=?').run(productId);
  if (r.changes === 0) throw new AppError('NOT_FOUND', 'That product no longer exists.');
}
module.exports = { createProduct, updateProduct, getProduct, listProducts, deleteProduct, cleanName };
