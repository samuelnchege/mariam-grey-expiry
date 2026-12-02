'use strict';
/**
 * Schema + migrations. Services only use: db.prepare(), db.exec(), db.transaction(), db.close()
 * (so they run on better-sqlite3 in Electron and on node:sqlite in tests).
 */
const APP_ID = 'MariamGreyExpiry';

const MIGRATIONS = [
  // v1
  `CREATE TABLE products(
     productId   INTEGER PRIMARY KEY AUTOINCREMENT,
     productName TEXT NOT NULL CHECK(length(trim(productName)) > 0),
     nameKey     TEXT NOT NULL UNIQUE
   );
   CREATE TABLE batches(
     batchId           INTEGER PRIMARY KEY AUTOINCREMENT,
     productId         INTEGER NOT NULL REFERENCES products(productId) ON DELETE RESTRICT,
     batchNumber       TEXT,
     manufacturingDate TEXT NOT NULL,
     expiryDate        TEXT NOT NULL,
     dateRegistered    TEXT NOT NULL,
     CHECK(expiryDate >= manufacturingDate)
   );
   CREATE INDEX idx_batches_expiry  ON batches(expiryDate);
   CREATE INDEX idx_batches_product ON batches(productId);
   CREATE TABLE settings(key TEXT PRIMARY KEY, value TEXT NOT NULL);
   CREATE TABLE time_verifications(
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     verifiedAtUtc TEXT NOT NULL,
     sources TEXT,
     spreadMs INTEGER,
     windowsClockOffsetMs INTEGER
   );
   CREATE TABLE system_log(
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     atUtc TEXT NOT NULL,
     event TEXT NOT NULL,
     detail TEXT
   );`
];
const SCHEMA_VERSION = MIGRATIONS.length;

function migrate(db) {
  const current = db.prepare('PRAGMA user_version').get().user_version;
  if (current > SCHEMA_VERSION) throw new Error('Database was created by a newer version of the application.');
  for (let v = current; v < SCHEMA_VERSION; v++) {
    db.exec('BEGIN');
    try {
      db.exec(MIGRATIONS[v]);
      db.exec(`PRAGMA user_version = ${v + 1}`);
      db.exec('COMMIT');
    } catch (e) { db.exec('ROLLBACK'); throw e; }
  }
  db.prepare("INSERT OR IGNORE INTO settings(key,value) VALUES ('app_id', ?)").run(APP_ID);
}

/** Production opener (better-sqlite3). */
function openDatabase(file, { readonly = false } = {}) {
  const Database = require('better-sqlite3');
  const db = new Database(file, { readonly });
  if (!readonly) {
    db.exec('PRAGMA journal_mode = WAL');
    db.exec('PRAGMA foreign_keys = ON');
    migrate(db);
  }
  return db;
}
module.exports = { APP_ID, SCHEMA_VERSION, migrate, openDatabase };
