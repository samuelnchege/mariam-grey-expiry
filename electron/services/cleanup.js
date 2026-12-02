'use strict';
const { lagosDate, isDeletable } = require('../logic/dates');

/**
 * Permanently deletes batches whose one-calendar-month retention has elapsed.
 * Only runs when the trusted clock says deletion is safe; otherwise records are preserved.
 * Products are never deleted here. One transaction; the log keeps a count only (no batch details).
 */
function runCleanup(db, clock) {
  clock.observe(); // catch a clock jump/sleep that happened since the last check
  const gate = clock.canDelete();
  if (!gate.allowed) return { ran: false, reason: gate.reason, deleted: 0 };
  const nowMs = clock.nowMs();
  const today = lagosDate(nowMs);
  const ids = db.prepare('SELECT batchId, expiryDate FROM batches WHERE expiryDate < ?').all(today)
    .filter((b) => isDeletable(b.expiryDate, today)).map((b) => b.batchId);
  if (ids.length === 0) return { ran: true, deleted: 0, today };
  const del = db.prepare('DELETE FROM batches WHERE batchId = ?');
  const log = db.prepare('INSERT INTO system_log(atUtc,event,detail) VALUES (?,?,?)');
  db.transaction(() => {
    for (const id of ids) del.run(id);
    log.run(new Date(nowMs).toISOString(), 'auto-cleanup', `Permanently removed ${ids.length} expired batch record(s) past the 1-month retention period.`);
  })();
  return { ran: true, deleted: ids.length, today };
}
module.exports = { runCleanup };
