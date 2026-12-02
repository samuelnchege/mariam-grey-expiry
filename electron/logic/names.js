'use strict';
/** Comparison key: ignores case, leading/trailing spaces and repeated whitespace. */
const nameKey = (s) => String(s).normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();
module.exports = { nameKey };
