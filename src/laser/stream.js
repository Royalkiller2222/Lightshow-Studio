// The endless row of points a real laser lives on.
//
// The app makes a new picture (laser/scan.js) every time it draws the room; a projector
// wants its next point 30,000 times a second, whatever the PC is doing. In between sits
// this: it walks through the newest picture, again and again, and changes over when it
// has come to the end. The way from the last point of one to the first of the next goes
// with the light off.
//
// It is also the last thing before the light comes on, so what keeps people safe is
// checked here once more, whoever sends the pictures:
//   - no picture for a moment (the app hangs, the window is gone): dark, mirrors at rest
//   - nothing below the guard line (galvo.js), or only the part of the light that may
//   - light that does go among people never stands still
//   - switched on, it rises over a second instead of jumping to full power
//
// Used by the main process (laser-io.js) and by the worker that talks to USB
// interfaces. No DOM, no Node; times are in milliseconds and come from the caller.

import { KPPS, REACH, travel, along, lift, placeOf } from './galvo.js';

const P = 5;            // x y r g b, as scan.js packs them
const FULL = 32767;
const WAIT = 300;       // ms without a new picture until it goes dark
const RISE = 1000;      // ms from switched on to full brightness
const LAG = 64;         // the most points the light can come after the mirrors
const STILL = 0.12;     // the largest part of a picture's time that light among people may spend in one place

const _p = [0, 0];

export class PointStream {
  /**
   * kpps: thousand points a second; delay: microseconds the mirrors are behind (the light
   * waits for them); half: degrees to each side at ±32767; level: 0..1, over everything;
   * guard: see galvo.js guardLine, or null.
   */
  constructor(opts = {}) {
    this.kpps = KPPS; this.delay = 130; this.half = 25; this.level = 1; this.guard = null;
    this.set(opts);
    this._now = null;      // the picture it is walking through
    this._new = null;      // the one it takes next (null: the same again)
    this._at = 0;
    this._fresh = -Infinity; // when the last picture came
    this._on = Infinity;     // when it was switched on (not yet: dark)
    this.x = this.y = 0;   // where the mirrors point
    this._hop = this._hops = 0; this._fx = this._fy = this._tx = this._ty = 0;
    this._late = new Int16Array(LAG * 3); this._l = 0;
    this.lit = false;      // was there light in the last points read?
  }

  set(opts) { for (const k of ['kpps', 'delay', 'half', 'level', 'guard']) if (opts[k] !== undefined) this[k] = opts[k]; }

  /** Switched on: the light rises from here. */
  begin(now) { this._on = now; this.stop(); }

  /** The newest picture (Int16Array x y r g b …). An empty one: dark, at once. */
  put(pts, now) {
    this._fresh = now;
    if (!pts.length) { this._now = this._new = null; this._at = this._hops = this._hop = 0; return; }
    this._new = this.guard?.part > 0 ? noRest(pts, this) : pts;
  }

  /** Dark, now. */
  stop() { this._now = this._new = null; this._at = this._hops = this._hop = 0; this._fresh = -Infinity; }

  /** The next n points, from `now` on. */
  read(n, now, out = new Int16Array(n * P)) {
    const lag = Math.min(LAG - 1, Math.max(0, Math.round((this.delay * this.kpps) / 1000))), L = this._late;
    const on = this._level(now);
    this.lit = false;
    if (now - this._fresh > WAIT && (this._now || this._new)) this.stop();
    for (let i = 0, o = 0; i < n; i++, o += P) {
      let r = 0, g = 0, b = 0;
      if (this._hop >= this._hops && !(this._now && this._at < this._now.length)) this._next();
      if (this._hop < this._hops) {
        const e = along(++this._hop, this._hops);
        this.x = this._fx + (this._tx - this._fx) * e; this.y = this._fy + (this._ty - this._fy) * e;
      } else if (this._now) {
        const A = this._now, a = this._at;
        this.x = A[a]; this.y = A[a + 1];
        const w = on * this._may(A[a], A[a + 1]);
        r = A[a + 2] * w; g = A[a + 3] * w; b = A[a + 4] * w;
        this._at += P;
      }
      // the light of this point comes on when the mirrors have got there
      const into = ((this._l + lag) % LAG) * 3, from = this._l * 3;
      L[into] = r; L[into + 1] = g; L[into + 2] = b;
      out[o] = Math.round(this.x); out[o + 1] = Math.round(this.y); out[o + 2] = L[from]; out[o + 3] = L[from + 1]; out[o + 4] = L[from + 2];
      if (L[from] | L[from + 1] | L[from + 2]) this.lit = true;
      L[from] = L[from + 1] = L[from + 2] = 0;
      this._l = (this._l + 1) % LAG;
    }
    return out;
  }

  /**
   * For a projector that repeats a picture by itself: the newest one, once round and back
   * to where it began. (None for a moment: dark, at rest.)
   */
  pass(now) {
    if (now - this._fresh > WAIT && (this._now || this._new)) this.stop();
    if (this._new) { this._now = this._new; this._new = null; }
    const A = this._now;
    this.lit = false;
    if (!A) return new Int16Array(40 * P);
    const n = A.length / P, last = (n - 1) * P, back = Math.max(this._way(A[last], A[last + 1], A[0], A[1]), 40 - n), all = n + back, out = new Int16Array(all * P);
    const lag = Math.round((this.delay * this.kpps) / 1000), on = this._level(now);
    for (let i = 0; i < all; i++) {
      const o = i * P, c = ((i + lag) % all) * P;
      if (i >= n) { const e = along(i - n + 1, back); out[o] = A[last] + (A[0] - A[last]) * e; out[o + 1] = A[last + 1] + (A[1] - A[last + 1]) * e; continue; }
      out[o] = A[o]; out[o + 1] = A[o + 1];
      const w = on * this._may(A[o], A[o + 1]);
      for (let k = 2; k < P; k++) if ((out[c + k] = A[o + k] * w)) this.lit = true;
    }
    return out;
  }

  /** At the end of a picture: on to the newest (or the same again), or to rest in the middle. */
  _next() {
    if (this._new) { this._now = this._new; this._new = null; }
    this._at = 0;
    const A = this._now;
    this._fx = this.x; this._fy = this.y; this._tx = A ? A[0] : 0; this._ty = A ? A[1] : 0;
    this._hop = 0; this._hops = this._way(this._fx, this._fy, this._tx, this._ty);
  }

  /** Points from one place to another with the light off. */
  _way(ax, ay, bx, by) { return Math.round(travel((Math.hypot(bx - ax, by - ay) / FULL) * (this.half / REACH))); }

  _level(now) { return this.level * Math.min(1, Math.max(0, (now - this._on) / RISE)); }

  /** How much of the light may go to this place. */
  _may(x, y) {
    if (!this.guard) return 1;
    placeOf((x / FULL) * this.half, (y / FULL) * this.half, _p);
    return lift(this.guard, -_p[0], _p[1]) >= 0 ? 1 : this.guard.part; // (−: packed the way the projector sees it)
  }
}

/**
 * Light among people never rests: where it would stay in one place for more than a small
 * part of the picture's time, it is that much darker.
 */
function noRest(pts, s) {
  const out = Int16Array.from(pts), n = pts.length / P, near = (FULL / s.half) * 0.6; // (0.6 degrees: one place)
  for (let i = 0; i < n;) {
    const x = pts[i * P], y = pts[i * P + 1];
    let j = i + 1;
    while (j < n && Math.abs(pts[j * P] - x) < near && Math.abs(pts[j * P + 1] - y) < near) j++;
    const share = (j - i) / Math.max(n, 200);
    if (share > STILL && s._may(x, y) < 1) for (let k = i; k < j; k++) for (let c = 2; c < P; c++) out[k * P + c] *= STILL / share;
    i = j;
  }
  return out;
}
