'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'); const os = require('os'); const path = require('path');
const { verifyTime } = require('../electron/time/verify');
const state = require('../electron/time/state');
const { fakeClock } = require('./helpers/db');

const T0 = Date.UTC(2026, 10, 29, 10, 0, 0);
const src = (name, utcMs) => ({ name, fetch: async () => { if (utcMs == null) throw new Error('down'); return { name, utcMs }; } });
const online = async () => true;

test('startup without internet -> no-internet', async () => {
  const r = await verifyTime({ probe: async () => false, sources: [src('a', T0), src('b', T0)] });
  assert.deepEqual([r.ok, r.kind], [false, 'no-internet']);
});
test('internet works but time services fail -> time-service (not no-internet)', async () => {
  const r = await verifyTime({ probe: online, sources: [src('a', null), src('b', null), src('c', T0)] });
  assert.deepEqual([r.ok, r.kind], [false, 'time-service']);
});
test('time sources disagree -> disagreement', async () => {
  const r = await verifyTime({ probe: online, sources: [src('a', T0), src('b', T0 + 3600e3), src('c', T0 + 7200e3)] });
  assert.deepEqual([r.ok, r.kind], [false, 'disagreement']);
});
test('success returns median of agreeing sources and ignores one outlier', async () => {
  const r = await verifyTime({ probe: online, sources: [src('a', T0), src('b', T0 + 1000), src('c', T0 + 86400e3)] });
  assert.equal(r.ok, true); assert.equal(r.sources.length, 2);
  assert.ok(Math.abs(r.utcMs - T0) <= 1000);
});
test('implausible timestamps are rejected', async () => {
  const r = await verifyTime({ probe: online, sources: [src('a', 0), src('b', 0)] });
  assert.equal(r.ok, false);
});
test('session clock advances with monotonic time, ignores Windows date changes', () => {
  const { clock, t, advance } = fakeClock(T0);
  advance(60000);
  assert.equal(clock.nowMs(), T0 + 60000);
  t.wall += 30 * 86400e3;            // Windows date moved forward a month
  assert.equal(clock.nowMs(), T0 + 60000);
  t.wall -= 90 * 86400e3;            // ...then backward
  assert.equal(clock.nowMs(), T0 + 60000);
});
test('Windows clock change pauses deletion until fresh verification', () => {
  const { clock, t, advance } = fakeClock(T0);
  assert.equal(clock.canDelete().allowed, true);
  advance(10000);
  t.wall += 3 * 86400e3;
  assert.ok(clock.observe());
  assert.equal(clock.canDelete().allowed, false);
  clock.anchorTo(T0 + 10000);
  assert.equal(clock.canDelete().allowed, true);
});
test('backward Windows change is also detected', () => {
  const { clock, t, advance } = fakeClock(T0);
  advance(10000); t.wall -= 86400e3;
  assert.ok(clock.observe());
  assert.equal(clock.canDelete().allowed, false);
});
test('sleep/resume pauses deletion; re-verification restores it', () => {
  const { clock } = fakeClock(T0);
  clock.markResume();
  assert.equal(clock.canDelete().reason, 'resume');
  clock.anchorTo(T0 + 5000);
  assert.equal(clock.canDelete().allowed, true);
});
test('internet disconnection after startup keeps time advancing and deletion allowed', () => {
  const { clock, advance } = fakeClock(T0);
  advance(3600e3);
  assert.equal(clock.nowMs(), T0 + 3600e3);
  assert.equal(clock.observe(), null);
  assert.equal(clock.canDelete().allowed, true);
});
test('no anchor means no trusted time and no deletion', () => {
  const { TrustedClock } = require('../electron/time/clock');
  const c = new TrustedClock();
  assert.equal(c.canDelete().allowed, false);
  assert.throws(() => c.nowMs());
});
test('high-water mark never decreases; rollback detection', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mg-'));
  const f = path.join(dir, 'time-state.json');
  assert.equal(state.readHighWater(f), 0);
  state.writeHighWater(f, 5000);
  state.writeHighWater(f, 1000);
  assert.equal(state.readHighWater(f), 5000);
  assert.equal(state.isRollback(T0 - 3600e3, T0), true);
  assert.equal(state.isRollback(T0 - 1000, T0), false);
  const { clock } = fakeClock(T0);
  clock.anchorTo(T0, { suspicious: true });
  assert.equal(clock.canDelete().reason, 'rollback-suspected');
});
