'use strict';
const fs = require('fs');
const path = require('path');
const { AppError } = require('../errors');
const { APP_ID, SCHEMA_VERSION } = require('../db');

const q = (p) => p.replace(/'/g, "''");
const count = (db, t) => db.prepare(`SELECT COUNT(*) n FROM ${t}`).get().n;
function integrityOk(db) { return db.prepare('PRAGMA integrity_check').all().every((r) => Object.values(r)[0] === 'ok'); }

/** Read-only inspection of a candidate backup. Throws AppError('INVALID_BACKUP') if unusable. */
function validateBackup(file, openDb) {
  let db;
  try {
    db = openDb(file, { readonly: true });
    if (!integrityOk(db)) throw new Error('integrity');
    const id = db.prepare("SELECT value FROM settings WHERE key='app_id'").get();
    if (!id || id.value !== APP_ID) throw new Error('not-ours');
    const version = db.prepare('PRAGMA user_version').get().user_version;
    if (version > SCHEMA_VERSION) throw new AppError('INVALID_BACKUP', 'This backup was made by a newer version of the application. Please update the application first.');
    const lv = db.prepare("SELECT value FROM settings WHERE key='lastVerifiedUtc'").get();
    return { version, products: count(db, 'products'), batches: count(db, 'batches'), lastVerifiedUtc: lv ? lv.value : null };
  } catch (e) {
    if (e.isAppError) throw e;
    throw new AppError('INVALID_BACKUP', 'This is not a valid Mariam Grey Expiry Dashboard backup file. Your current data has not been changed.');
  } finally { try { db && db.close(); } catch { /* ignore */ } }
}

/** Transaction-safe snapshot (VACUUM INTO), then verified before success is reported. */
function createBackup(db, dest, openDb) {
  if (fs.existsSync(dest)) fs.unlinkSync(dest);
  try { db.exec(`VACUUM INTO '${q(dest)}'`); }
  catch (e) { try { fs.unlinkSync(dest); } catch { /* ignore */ } throw new AppError('BACKUP_FAILED', 'The backup could not be created. Check that the chosen location is writable.'); }
  let info;
  try { info = validateBackup(dest, openDb); } catch { try { fs.unlinkSync(dest); } catch { /* ignore */ } throw new AppError('BACKUP_FAILED', 'The backup failed its integrity check and was discarded. Please try again.'); }
  if (info.products !== count(db, 'products') || info.batches !== count(db, 'batches')) {
    try { fs.unlinkSync(dest); } catch { /* ignore */ }
    throw new AppError('BACKUP_FAILED', 'The backup did not match the live data and was discarded. Please try again.');
  }
  return { path: dest, products: info.products, batches: info.batches };
}

function swapIn(dbPath, sourceFile) {
  const tmp = dbPath + '.restoring';
  fs.copyFileSync(sourceFile, tmp);
  for (const s of ['', '-wal', '-shm']) { try { fs.unlinkSync(dbPath + s); } catch { /* ignore */ } }
  fs.renameSync(tmp, dbPath);
}

/**
 * Replaces (never merges) the current database with the backup.
 * 1) validate backup  2) safety copy of current DB  3) close + swap  4) reopen/migrate + integrity check
 * On any failure after the swap, the safety copy is put back. Returns { db, safetyCopy, info }.
 */
function restoreBackup({ dbPath, backupPath, currentDb, openDb, safetyDir, stamp }) {
  const info = validateBackup(backupPath, openDb);
  fs.mkdirSync(safetyDir, { recursive: true });
  const safetyCopy = path.join(safetyDir, `MariamGrey_PreRestore_${stamp}.db`);
  createBackup(currentDb, safetyCopy, openDb);
  currentDb.close();
  let db;
  try {
    swapIn(dbPath, backupPath);
    db = openDb(dbPath, {});
    if (!integrityOk(db)) throw new Error('integrity');
    return { db, safetyCopy, info };
  } catch {
    try { db && db.close(); } catch { /* ignore */ }
    swapIn(dbPath, safetyCopy);
    const back = openDb(dbPath, {});
    throw Object.assign(new AppError('RESTORE_FAILED', 'The backup could not be restored. Your previous data has been put back unchanged.'), { db: back });
  }
}
module.exports = { validateBackup, createBackup, restoreBackup };
