'use strict';
// Test adapter: node:sqlite exposed with the small better-sqlite3 subset the services use.
const { DatabaseSync } = require('node:sqlite');
const { migrate } = require('../../electron/db');
const { TrustedClock } = require('../../electron/time/clock');

function wrap(raw) {
  return {
    raw,
    prepare: (sql) => raw.prepare(sql),
    exec: (sql) => raw.exec(sql),
    close: () => raw.close(),
    transaction(fn) {
      return (...args) => {
        raw.exec('BEGIN');
        try { const r = fn(...args); raw.exec('COMMIT'); return r; } catch (e) { raw.exec('ROLLBACK'); throw e; }
      };
    }
  };
}
function openDb(file = ':memory:', { readonly = false } = {}) {
  const raw = new DatabaseSync(file, { readOnly: readonly });
  const db = wrap(raw);
  if (!readonly) { db.exec('PRAGMA foreign_keys = ON'); migrate(db); }
  return db;
}
/** A clock anchored at the given UTC with a controllable monotonic + wall source. */
function fakeClock(utcMs) {
  const t = { mono: 1000, wall: utcMs };
  const clock = new TrustedClock({ mono: () => t.mono, wall: () => t.wall });
  clock.anchorTo(utcMs);
  return { clock, t, advance(ms, { wallToo = true } = {}) { t.mono += ms; if (wallToo) t.wall += ms; } };
}
module.exports = { openDb, fakeClock, wrap };
