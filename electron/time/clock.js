'use strict';
/**
 * Trusted session clock.
 *
 * trusted now = verified internet UTC at anchor time + (monotonic elapsed since anchor)
 * The Windows calendar clock is never used to compute trusted time. It is only
 * *compared* against monotonic elapsed time to detect clock changes / sleep.
 *
 * LIMITATION (be honest): this protects a running session from changes to the Windows
 * date. It cannot defeat someone with full control of the PC and the app files.
 * When unsure, deletion is paused (records are preserved).
 */
const defaultMono = () => Number(process.hrtime.bigint()) / 1e6;
const DRIFT_TOLERANCE_MS = 5000;

class TrustedClock {
  constructor({ mono = defaultMono, wall = Date.now } = {}) {
    this.mono = mono;
    this.wall = wall;
    this.anchor = null;
    this.lastVerifiedUtcMs = null; // this session's last successful verification
    this.confidence = 'none';      // 'none' | 'high' | 'low'
    this.pendingReason = null;     // why a fresh verification is required
    this.anomaly = null;           // e.g. 'rollback-suspected'
    this.events = [];              // recent clock events (for Settings / logs)
    this._obs = null;
  }
  /** Called after a successful internet verification. */
  anchorTo(utcMs, { suspicious = false } = {}) {
    this.anchor = { utcMs, mono: this.mono() };
    this.lastVerifiedUtcMs = utcMs;
    this._obs = { wall: this.wall(), mono: this.mono() };
    this.pendingReason = null;
    this.anomaly = suspicious ? 'rollback-suspected' : null;
    this.confidence = suspicious ? 'low' : 'high';
  }
  hasAnchor() { return this.anchor !== null; }
  nowMs() {
    if (!this.anchor) throw new Error('Trusted time has not been established.');
    return this.anchor.utcMs + (this.mono() - this.anchor.mono);
  }
  _flag(type, reason, extra) {
    this.events.push({ type, at: this.nowMs(), ...extra });
    if (this.events.length > 20) this.events.shift();
    this.pendingReason = this.pendingReason || reason;
    if (this.confidence === 'high') this.confidence = 'low';
  }
  /** Compare Windows clock progress with monotonic progress. Call every ~30 s and before cleanup. */
  observe() {
    if (!this.anchor || !this._obs) return null;
    const w = this.wall(), m = this.mono();
    const delta = (w - this._obs.wall) - (m - this._obs.mono);
    this._obs = { wall: w, mono: m };
    if (Math.abs(delta) > DRIFT_TOLERANCE_MS) {
      this._flag('clock-discontinuity', 'clock-change-or-sleep', { deltaMs: Math.round(delta) });
      return { type: 'clock-discontinuity', deltaMs: Math.round(delta) };
    }
    return null;
  }
  /** Mark time as untrustworthy for deletion (e.g. database high-water mark is ahead of internet time). */
  setAnomaly(name) { this.anomaly = name; this.confidence = 'low'; }
  markResume() { if (this.anchor) this._flag('resume', 'resume'); }
  requireReverify(reason) { if (this.anchor) this._flag('reverify-required', reason); }
  needsReverify() { return this.pendingReason !== null || this.confidence !== 'high'; }
  /** The single gate for irreversible deletion. */
  canDelete() {
    if (!this.anchor) return { allowed: false, reason: 'no-trusted-time' };
    if (this.anomaly) return { allowed: false, reason: this.anomaly };
    if (this.pendingReason) return { allowed: false, reason: this.pendingReason };
    if (this.confidence !== 'high') return { allowed: false, reason: 'low-confidence' };
    return { allowed: true, reason: null };
  }
}
module.exports = { TrustedClock, DRIFT_TOLERANCE_MS };
