'use strict';
/**
 * Session = trusted clock + open database + background duties. No Electron imports,
 * so the startup / offline / sleep / restore behaviour is unit-tested with fakes.
 */
const fs = require('fs');
const path = require('path');
const { AppError } = require('./errors');
const { TrustedClock } = require('./time/clock');
const state = require('./time/state');
const { lagosDate } = require('./logic/dates');
const { runCleanup } = require('./services/cleanup');
const { getSettings, thresholdsOf, getRaw, setRaw } = require('./services/settings');
const K = require('./services/backup');
const { SCHEMA_VERSION } = require('./db');

const MESSAGES = {
  'no-internet': 'No Internet Connection \u2014 Mariam Grey Expiry Dashboard requires an internet connection to verify the current date and time before starting. Please connect to the internet and try again.',
  'time-service': 'Time Service Unavailable \u2014 Your internet connection is working, but the application could not verify the current date and time from a trusted source. Please try again in a moment. If this keeps happening, check that a firewall or antivirus is not blocking secure (HTTPS) connections.',
  disagreement: 'Time Could Not Be Confirmed \u2014 The trusted time sources did not agree with each other. Please check your internet connection and try again.'
};
const RESYNC_RETRY_MS = 60 * 1000;
const RESYNC_EVERY_MS = 6 * 3600 * 1000;
const CLEANUP_EVERY_MS = 15 * 60 * 1000;

class Session {
  constructor({ dataDir, verify, openDb, mono, wall }) {
    this.dataDir = dataDir;
    this.dbPath = path.join(dataDir, 'mariam-grey-expiry.db');
    this.hwFile = path.join(dataDir, 'time-state.json');
    this.safetyDir = path.join(dataDir, 'safety-copies');
    this.verify = verify; this.openDb = openDb;
    this.clock = new TrustedClock({ mono, wall });
    this.mono = this.clock.mono; this.wall = this.clock.wall;
    this.db = null; this.started = false;
    this.lastAttempt = null; this._inflight = null; this._startInflight = null;
    this._lastRetryMono = -Infinity; this._lastCleanupMono = -Infinity;
    this.lastCleanup = null;
  }
  today() { return lagosDate(this.clock.nowMs()); }
  nowIso() { return new Date(this.clock.nowMs()).toISOString(); }
  thresholds() { return thresholdsOf(getSettings(this.db)); }

  _record(v) {
    const db = this.db;
    db.prepare('INSERT INTO time_verifications(verifiedAtUtc,sources,spreadMs,windowsClockOffsetMs) VALUES (?,?,?,?)')
      .run(new Date(v.utcMs).toISOString(), v.sources.join(','), v.spreadMs, Math.round(this.wall() - this.clock.nowMs()));
    db.prepare('DELETE FROM time_verifications WHERE id <= (SELECT MAX(id) FROM time_verifications) - 200').run();
    const prev = Number(getRaw(db, 'lastVerifiedUtc')) || 0;
    setRaw(db, 'lastVerifiedUtc', Math.max(prev, v.utcMs));
    state.writeHighWater(this.hwFile, v.utcMs);
  }
  _highWater() {
    const dbHw = this.db ? Number(getRaw(this.db, 'lastVerifiedUtc')) || 0 : 0;
    return Math.max(state.readHighWater(this.hwFile), dbHw);
  }
  _anchor(v) {
    const suspicious = state.isRollback(v.utcMs, this._highWater());
    this.clock.anchorTo(v.utcMs, { suspicious });
    return suspicious;
  }

  startup() {
    if (this.started) return Promise.resolve({ ok: true });
    if (!this._startInflight) this._startInflight = this._startup().finally(() => { this._startInflight = null; });
    return this._startInflight;
  }
  async _startup() {
    const v = await this.verify();
    this.lastAttempt = { ok: v.ok, kind: v.kind || null, atMono: this.mono() };
    if (!v.ok) return { ok: false, kind: v.kind, message: MESSAGES[v.kind] || MESSAGES['time-service'] };
    this.clock.anchorTo(v.utcMs);                       // anchor immediately: verified UTC <-> monotonic now
    fs.mkdirSync(this.dataDir, { recursive: true });
    this.db = this.openDb(this.dbPath, {});             // database is loaded only after trusted time exists
    if (state.isRollback(v.utcMs, this._highWater())) this.clock.setAnomaly('rollback-suspected');
    this._record(v);
    this.started = true;
    this.lastCleanup = runCleanup(this.db, this.clock); this._lastCleanupMono = this.mono();
    return { ok: true, cleanup: this.lastCleanup };
  }

  /** Re-verify against the internet (resume, clock change, restore, or every few hours). Never throws. */
  reverify() {
    if (!this.started) return Promise.resolve({ ok: false, kind: 'not-started' });
    if (!this._inflight) this._inflight = this._reverify().finally(() => { this._inflight = null; });
    return this._inflight;
  }
  async _reverify() {
    let v;
    try { v = await this.verify(); } catch { v = { ok: false, kind: 'time-service' }; }
    this._lastRetryMono = this.mono();
    this.lastAttempt = { ok: v.ok, kind: v.kind || null, atMono: this.mono() };
    if (!v.ok) return v;           // keep the existing anchor: the app keeps working offline
    const suspicious = state.isRollback(v.utcMs, this._highWater());
    this.clock.anchorTo(v.utcMs, { suspicious });
    this._record(v);
    this.lastCleanup = runCleanup(this.db, this.clock); this._lastCleanupMono = this.mono();
    return v;
  }
  /** Called every ~30 s by the main process. */
  async tick() {
    if (!this.started) return;
    const m = this.mono();
    this.clock.observe();
    const stale = this.clock.lastVerifiedUtcMs != null && this.clock.nowMs() - this.clock.lastVerifiedUtcMs > RESYNC_EVERY_MS;
    if ((this.clock.needsReverify() || stale) && m - this._lastRetryMono >= RESYNC_RETRY_MS) await this.reverify();
    else if (m - this._lastCleanupMono >= CLEANUP_EVERY_MS) { this.lastCleanup = runCleanup(this.db, this.clock); this._lastCleanupMono = m; }
  }
  onResume() { if (!this.started) return Promise.resolve(); this.clock.markResume(); this._lastRetryMono = -Infinity; return this.reverify(); }
  onSuspend() { if (this.started) this.clock.markResume(); }

  status() {
    if (!this.started) return { started: false };
    const gate = this.clock.canDelete();
    const lv = Number(getRaw(this.db, 'lastVerifiedUtc')) || null;
    return {
      started: true, utcMs: this.clock.nowMs(), today: this.today(),
      verifiedThisSession: this.clock.lastVerifiedUtcMs != null,
      lastVerifiedUtc: this.clock.lastVerifiedUtcMs != null ? new Date(this.clock.lastVerifiedUtcMs).toISOString() : (lv ? new Date(lv).toISOString() : null),
      cleanupAllowed: gate.allowed, pauseReason: gate.reason,
      offline: !!(this.lastAttempt && !this.lastAttempt.ok),
      anomaly: this.clock.anomaly
    };
  }

  // ---- backup / restore (time-safety aware) ----
  createBackup(dest) {
    const r = K.createBackup(this.db, dest, this.openDb);
    setRaw(this.db, 'lastBackupUtc', this.nowIso());
    return r;
  }
  async restore(backupPath) {
    const stamp = this.nowIso().replace(/[:.]/g, '-');
    let out;
    try {
      out = K.restoreBackup({ dbPath: this.dbPath, backupPath, currentDb: this.db, openDb: this.openDb, safetyDir: this.safetyDir, stamp });
    } catch (e) { if (e.db) this.db = e.db; throw e; }
    this.db = out.db;
    // The restored metadata may be OLDER: the high-water mark can only go up, and deletion waits for fresh verification.
    state.writeHighWater(this.hwFile, Number(getRaw(this.db, 'lastVerifiedUtc')) || 0);
    this.clock.requireReverify('restore');
    this.lastCleanup = null;
    this._lastRetryMono = -Infinity;
    this.reverify().catch(() => {});   // if online, cleanup resumes right after verification
    return { products: out.info.products, batches: out.info.batches, safetyCopy: out.safetyCopy };
  }
  databaseInfo() {
    const one = (sql) => this.db.prepare(sql).get().n;
    let size = 0; try { size = fs.statSync(this.dbPath).size; } catch { /* ignore */ }
    return { products: one('SELECT COUNT(*) n FROM products'), batches: one('SELECT COUNT(*) n FROM batches'), schemaVersion: SCHEMA_VERSION, sizeBytes: size, lastBackupUtc: getRaw(this.db, 'lastBackupUtc') };
  }
}
module.exports = { Session, MESSAGES };
