'use strict';
/**
 * High-water mark: the latest internet-verified UTC ever seen. It is kept in a file
 * outside the database AND in the database; the larger value wins. It can never
 * decrease, so restoring an old backup cannot wind it back.
 */
const fs = require('fs');

function readHighWater(file) {
  try {
    const v = JSON.parse(fs.readFileSync(file, 'utf8')).highWaterUtcMs;
    return Number.isFinite(v) ? v : 0;
  } catch { return 0; }
}
function writeHighWater(file, utcMs) {
  const next = Math.max(readHighWater(file), utcMs);
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify({ highWaterUtcMs: next }));
  fs.renameSync(tmp, file);
  return next;
}
const ROLLBACK_TOLERANCE_MS = 5 * 60 * 1000;
/** Internet time earlier than a previously verified time is suspicious. */
const isRollback = (verifiedUtcMs, highWaterMs) => verifiedUtcMs < highWaterMs - ROLLBACK_TOLERANCE_MS;
module.exports = { readHighWater, writeHighWater, isRollback, ROLLBACK_TOLERANCE_MS };
