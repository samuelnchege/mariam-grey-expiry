'use strict';
/**
 * Establishes real-world UTC from the internet.
 * - probe(): is the internet reachable at all? (separate from the time sources)
 * - sources: independent HTTPS hosts; each returns {name, utcMs}
 * Needs >= minAgree sources agreeing within toleranceMs. Result = median of the agreeing cluster.
 * Failure kinds: 'no-internet' | 'time-service' | 'disagreement'
 */
const MIN_PLAUSIBLE = Date.UTC(2025, 0, 1);
const MAX_PLAUSIBLE = Date.UTC(2100, 0, 1);

async function verifyTime({ probe, sources, toleranceMs = 5000, minAgree = 2 }) {
  let online = false;
  try { online = await probe(); } catch { online = false; }
  if (!online) return { ok: false, kind: 'no-internet' };

  const settled = await Promise.allSettled(sources.map((s) => s.fetch()));
  const good = settled
    .filter((r) => r.status === 'fulfilled' && r.value && Number.isFinite(r.value.utcMs) &&
      r.value.utcMs >= MIN_PLAUSIBLE && r.value.utcMs <= MAX_PLAUSIBLE)
    .map((r) => r.value);
  if (good.length < minAgree) return { ok: false, kind: 'time-service', answered: good.length };

  let best = [];
  for (const g of good) {
    const cluster = good.filter((o) => Math.abs(o.utcMs - g.utcMs) <= toleranceMs);
    if (cluster.length > best.length) best = cluster;
  }
  if (best.length < minAgree) return { ok: false, kind: 'disagreement', answered: good.length };

  const sorted = best.map((b) => b.utcMs).sort((a, b) => a - b);
  const utcMs = sorted[Math.floor(sorted.length / 2)];
  return {
    ok: true, utcMs, sources: best.map((b) => b.name),
    spreadMs: sorted[sorted.length - 1] - sorted[0]
  };
}
module.exports = { verifyTime, MIN_PLAUSIBLE, MAX_PLAUSIBLE };
