'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'); const os = require('os'); const path = require('path');
const { Session, MESSAGES } = require('../electron/session');
const P = require('../electron/services/products');
const B = require('../electron/services/batches');
const { openDb } = require('./helpers/db');

const T0 = Date.UTC(2026, 11, 5, 10, 0, 0); // 05/12/2026
function make({ verifyResult, dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mg-')) } = {}) {
  const t = { mono: 5000, wall: T0 };
  const net = { result: verifyResult || { ok: true, utcMs: T0, sources: ['a', 'b'], spreadMs: 100 } };
  const s = new Session({ dataDir: dir, verify: async () => net.result, openDb, mono: () => t.mono, wall: () => t.wall });
  const advance = (ms) => { t.mono += ms; t.wall += ms; };
  return { s, t, net, dir, advance };
}
const seedOld = (db) => { const p = P.createProduct(db, 'A'); B.addBatch(db, p.productId, { batchNumber: 'old', manufacturingDate: '01/01/2025', expiryDate: '05/11/2026' }, 'x'); B.addBatch(db, p.productId, { batchNumber: 'ok', manufacturingDate: '01/01/2025', expiryDate: '05/11/2027' }, 'x'); };
const count = (s) => s.db.prepare('SELECT COUNT(*) n FROM batches').get().n;

test('startup without internet: refused with the exact message, no database opened', async () => {
  const { s } = make({ verifyResult: { ok: false, kind: 'no-internet' } });
  const r = await s.startup();
  assert.equal(r.ok, false); assert.equal(r.kind, 'no-internet');
  assert.ok(r.message.startsWith('No Internet Connection \u2014 Mariam Grey Expiry Dashboard requires an internet connection'));
  assert.equal(s.started, false); assert.equal(s.db, null);
});
test('internet but time service unavailable: different message', async () => {
  const { s } = make({ verifyResult: { ok: false, kind: 'time-service' } });
  const r = await s.startup();
  assert.equal(r.kind, 'time-service'); assert.notEqual(r.message, MESSAGES['no-internet']);
  assert.equal(s.started, false);
});
test('successful startup, then retry after an earlier failure works', async () => {
  const { s, net } = make({ verifyResult: { ok: false, kind: 'no-internet' } });
  await s.startup();
  net.result = { ok: true, utcMs: T0, sources: ['a', 'b'], spreadMs: 50 };
  assert.equal((await s.startup()).ok, true);
  const st = s.status();
  assert.equal(st.started, true); assert.equal(st.today, '2026-12-05'); assert.equal(st.cleanupAllowed, true);
  assert.equal(s.db.prepare('SELECT COUNT(*) n FROM time_verifications').get().n, 1);
});
test('startup runs eligible cleanup only', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mg-'));
  const pre = openDb(path.join(dir, 'mariam-grey-expiry.db')); seedOld(pre); pre.close();
  const { s } = make({ dir });
  const r = await s.startup();
  assert.equal(r.cleanup.deleted, 1); assert.equal(count(s), 1);
});
test('internet lost after startup: keeps working, clock advances, writes still work', async () => {
  const { s, net, advance } = make();
  await s.startup();
  net.result = { ok: false, kind: 'no-internet' };
  advance(3600e3); await s.tick();
  assert.equal(s.status().today, '2026-12-05');
  P.createProduct(s.db, 'Registered offline');
  advance(20 * 3600e3);
  assert.equal(s.status().today, '2026-12-06');           // trusted clock still moves on
  assert.equal(s.status().cleanupAllowed, true);
});
test('Windows date moved forward/backward: trusted date unchanged, deletion paused', async () => {
  for (const jump of [40 * 86400e3, -40 * 86400e3]) {
    const { s, t, net, advance } = make();
    await s.startup(); seedOld(s.db);
    net.result = { ok: false, kind: 'no-internet' };
    advance(10000); t.wall += jump;
    await s.tick();
    const st = s.status();
    assert.equal(st.today, '2026-12-05');
    assert.equal(st.cleanupAllowed, false);
    assert.equal(count(s), 2); // eligible batch NOT deleted on an unreliable clock
  }
});
test('sleep/resume: deletion paused until a new verification succeeds', async () => {
  const { s, net, advance } = make();
  await s.startup(); seedOld(s.db);
  net.result = { ok: false, kind: 'no-internet' };
  advance(1000); s.onSuspend();
  await s.onResume();
  assert.equal(s.status().cleanupAllowed, false); assert.equal(s.status().offline, true);
  assert.equal(count(s), 2);                               // nothing deleted while unsure
  net.result = { ok: true, utcMs: T0 + 5000, sources: ['a', 'b'], spreadMs: 0 };
  await s.reverify();
  assert.equal(s.status().cleanupAllowed, true);
  assert.equal(count(s), 1);                               // eligible batch removed now that time is confirmed
});
test('relaunch with an earlier internet time than recorded: preserve records', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mg-'));
  const a = make({ dir, verifyResult: { ok: true, utcMs: T0 + 30 * 86400e3, sources: ['a', 'b'], spreadMs: 0 } });
  await a.s.startup(); a.s.db.close();
  const b = make({ dir });                                // internet now says T0, i.e. a month EARLIER than recorded
  const pre = openDb(path.join(dir, 'mariam-grey-expiry.db')); seedOld(pre); pre.close();
  const r = await b.s.startup();
  assert.equal(r.cleanup.ran, false); assert.equal(b.s.status().pauseReason, 'rollback-suspected');
  assert.equal(count(b.s), 2);
});
test('restore: older metadata cannot lower the high-water mark; deletion waits for fresh verification', async () => {
  const { s, net, dir } = make();
  await s.startup();
  const bk = path.join(dir, 'old.db'); s.createBackup(bk);          // backup taken now (T0)
  net.result = { ok: true, utcMs: T0 + 10 * 86400e3, sources: ['a', 'b'], spreadMs: 0 };
  await s.reverify();                                               // later verification recorded
  const later = require('../electron/time/state').readHighWater(s.hwFile);
  seedOld(s.db);
  net.result = { ok: false, kind: 'no-internet' };                  // offline restore
  const info = await s.restore(bk);
  assert.equal(info.batches, 0);
  assert.equal(require('../electron/time/state').readHighWater(s.hwFile), later);
  assert.equal(s.status().cleanupAllowed, false);
  assert.ok(fs.readdirSync(s.safetyDir).length === 1);
});
test('invalid backup restore leaves the live database working', async () => {
  const { s, dir } = make(); await s.startup(); seedOld(s.db);
  const bad = path.join(dir, 'bad.db'); fs.writeFileSync(bad, 'nope');
  await assert.rejects(s.restore(bad), (e) => e.code === 'INVALID_BACKUP');
  assert.equal(count(s), 2);
});
