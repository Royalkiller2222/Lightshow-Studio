// Finds the beat of music it hears as it plays: a microphone, a line-in, a DJ.
// (For a loaded song bpm.js does it better, with the whole song in hand.)
//
// Fed with the raw sound, it reads the levels of three bands 60 times a second —
// of *sound*, so a slow computer or a stuck window doesn't make it miss a kick. It
// keeps the last ten seconds of onsets, how much each band just rose, and twice a
// second asks two things:
//
//   tempo  which beat length makes those seconds repeat after 1, 2, 4 and 8
//          beats, and a little at half of one? (autocorrelation, with a liking
//          for tempi near 122 BPM and for the one it already had: people don't
//          change tempo every second). The half is what tells a beat from one and
//          a half: drum & bass repeats at both, but only the real one has eighths.
//   phase  where in that beat do the bass hits land?
//
// Its own clock runs on between answers and is only nudged towards them, so one
// odd fill doesn't throw it off. Pure numbers, no Web Audio; Node-testable.

import { fft } from './fft.js';
import { FLOOR, SPAN } from './levels.js';

const PACE = 60;                  // readings a second of sound
const SMOOTH = 0.5;               // how much of the last reading stays in the next (as an AnalyserNode does it)
const BANDS = { bass: [20, 150], mid: [150, 2000], high: [2000, 9000] }; // Hz
const RATE = 100;                 // onset slots a second
const KEEP = 10;                  // seconds it remembers
const N = RATE * KEEP;
const SLOWEST = 70, FASTEST = 180; // BPM
const STEP = 0.0025;              // tempo candidates lie 0.25 % apart
const REPEATS = [[0.5, 0.4], [1, 1], [2, 1], [4, 1.2], [8, 1]]; // [beats, weight]
const EVERY = 0.5;                // seconds between two looks at it
const LEAD = 0.03;                // seconds a reading is behind the sound (it looks at the last 43 ms)
const BELIEVE = 0.12;             // a beat this clear is followed; anything less, it just keeps counting

const BPMS = [];
for (let b = SLOWEST; b <= FASTEST; b *= 1 + STEP) BPMS.push(b);
const LIKING = BPMS.map((b) => Math.exp(-0.5 * (Math.log2(b / 122) / 0.75) ** 2));

/** Raw sound in, band levels out: { bass, mid, high }, PACE times a second of sound. */
class SoundLevels {
  constructor(rate) {
    const n = this.n = 2048 * 2 ** Math.max(0, Math.round(Math.log2(rate / 48000))); // about 43 ms
    this.rate = rate;
    this.ring = new Float32Array(n);
    this.at = 0;
    this.wait = rate / PACE; // samples until the next reading
    this.win = Float32Array.from({ length: n }, (_, i) => 0.42 - 0.5 * Math.cos((2 * Math.PI * i) / n) + 0.08 * Math.cos((4 * Math.PI * i) / n)); // Blackman
    this.re = new Float64Array(n);
    this.im = new Float64Array(n);
    this.mag = new Float32Array(n / 2);
  }

  /** Seconds of sound since the last reading. */
  get rest() { return 1 / PACE - this.wait / this.rate; }

  take(x, each) {
    for (let i = 0; i < x.length;) {
      const m = Math.min(x.length - i, Math.max(1, Math.ceil(this.wait)), this.n - this.at);
      this.ring.set(x.subarray(i, i + m), this.at);
      this.at = (this.at + m) % this.n;
      this.wait -= m;
      i += m;
      if (this.wait <= 0) { this.wait += this.rate / PACE; each(this._read()); }
    }
  }

  _read() {
    const { n, re, im, win, ring, at, mag } = this, out = {};
    for (let i = 0; i < n; i++) re[i] = ring[(at + i) % n] * win[i];
    im.fill(0);
    fft(re, im);
    for (const k in BANDS) {
      const [lo, hi] = BANDS[k], i0 = Math.max(1, Math.floor((lo * n) / this.rate)), i1 = Math.min(n / 2 - 1, Math.ceil((hi * n) / this.rate));
      let power = 0;
      for (let i = i0; i <= i1; i++) { // (bands share their edges: only the first one to come smooths a bin)
        if (i > i0 || k === 'bass') mag[i] = SMOOTH * mag[i] + ((1 - SMOOTH) * Math.hypot(re[i], im[i])) / n;
        power += mag[i] ** 2;
      }
      out[k] = power > 0 ? Math.min(1, Math.max(0, (10 * Math.log10(power) - FLOOR) / SPAN)) : 0;
    }
    return out;
  }
}

export class BeatEar {
  constructor(bpm = 120) { this.start(bpm); }

  /** Forget everything; count at `bpm` until it hears better. */
  start(bpm = 120) {
    this.bpm = bpm;
    this._mean = bpm;                    // the tempo as measured, before it is taken for a whole one
    this.sure = 0;                       // 0..1: how clearly it hears a beat
    this._beat = 0;
    this._shown = 0;                     // the beat run() last gave
    this._sound = null;                  // SoundLevels, once sound comes in
    this._t = 0;
    this._look = EVERY;
    this._was = null;                    // the band levels of the frame before
    this._all = new Float32Array(N);     // onsets of every band…
    this._low = new Float32Array(N);     // …and of the bass alone
    this._slot = 0;                      // slots written so far
    this._other = { bpm: 0, votes: 0 };  // a tempo that would like to take over
    this._off = 0;                       // looks in a row that found the beat somewhere else…
    this._faith = 0;                     // …and before that, the ones that found it where it was
  }

  /** Beats counted so far (a whole number = on the beat, right now). */
  get beat() { return this._beat + (LEAD * this.bpm) / 60; }

  /** What came in since the last call: raw sound, and the seconds of it that got lost before that. */
  take(samples, rate, lost = 0) {
    if (this._sound?.rate !== rate) this._sound = new SoundLevels(rate);
    if (lost > 0) this._pass(lost);
    this._sound.take(samples, (bands) => this.hear(bands, 1 / PACE));
  }

  /**
   * The beat for the picture that comes dt seconds after the last one. It runs on
   * evenly and only leans towards what is heard, so nothing on stage stutters.
   */
  run(dt) {
    const real = this.beat + ((this._sound?.rest || 0) * this.bpm) / 60, step = (dt * this.bpm) / 60;
    const off = real - this._shown - step;
    if (off > 0.25) this._shown = real;                          // it was stuck, or found the beat elsewhere
    else this._shown += off < -0.25 ? step / 2 : step + off * Math.min(1, dt * 6);
    return this._shown;
  }

  /** Time goes by: the beat runs on, and there are new slots for onsets. */
  _pass(dt) {
    this._beat += (dt * this.bpm) / 60;
    this._t += dt;
    const slot = Math.floor(this._t * RATE);
    for (; this._slot <= slot; this._slot++) { this._all[this._slot % N] = 0; this._low[this._slot % N] = 0; }
    return slot;
  }

  /** One reading: bands { bass, mid, high } (louder is more, even steps of loudness), dt seconds after the last. */
  hear(bands, dt) {
    const slot = this._pass(dt);
    const now = { bass: bands.bass ** 4, mid: bands.mid ** 4, high: bands.high ** 4 }; // (a rise counts for more when it is loud)
    const up = (k) => (this._was ? Math.max(0, now[k] - this._was[k]) : 0);
    const low = up('bass'), all = low + 0.5 * up('mid') + 0.5 * up('high');
    this._was = now;
    this._all[slot % N] += all;
    this._low[slot % N] += low;
    if ((this._look -= dt) <= 0) { this._look = EVERY; if (this._t > 3) this._listen(slot); }
  }

  _listen(slot) {
    const n = Math.min(N, slot + 1), first = slot - n + 1;
    // in order of time, a little blurred (a frame is a slot or two), without the slow ups and downs
    const read = (buf) => {
      const a = new Float32Array(n), out = new Float32Array(n);
      for (let i = 0; i < n; i++) a[i] = buf[(first + i) % N];
      let mean = 0;
      for (let i = 0; i < n; i++) { out[i] = (a[i - 2] || 0) * 0.5 + (a[i - 1] || 0) + a[i] + (a[i + 1] || 0) + (a[i + 2] || 0) * 0.5; mean += out[i] / n; }
      for (let i = 0; i < n; i++) out[i] -= mean;
      return out;
    };
    const x = read(this._all);
    let power = 0;
    for (const v of x) power += v * v;
    if (power < 1e-6) { this.sure = 0; return; }
    const maxLag = Math.min(n - 1, Math.ceil((8 * 60 * RATE) / SLOWEST) + 1), ac = new Float32Array(maxLag + 2);
    for (let lag = 14; lag <= maxLag; lag++) { let s = 0; for (let i = lag; i < n; i++) s += x[i] * x[i - lag]; ac[lag] = (s * n) / (n - lag) / power; }
    let top = -1, best = 0;
    for (let c = 0; c < BPMS.length; c++) {
      const T = (60 * RATE) / BPMS[c];
      let s = 0, w = 0;
      for (const [k, g] of REPEATS) {
        const lag = T * k, i = Math.floor(lag), f = lag - i;
        if (i + 1 > maxLag || lag > n * 0.7) continue;
        s += g * (ac[i] * (1 - f) + ac[i + 1] * f); w += g;
      }
      s = (s / w) * LIKING[c] * (Math.abs(BPMS[c] / this.bpm - 1) < 0.02 && this.sure ? 1.3 : 1);
      if (s > top) { top = s; best = c; }
    }
    const bpm = BPMS[best];
    this.sure += (Math.max(0, Math.min(1, top)) - this.sure) * 0.3;
    if (top < (this._faith > 8 ? 2 : 1) * BELIEVE) return; // nothing to go by: count on
    // the same tempo, a little more exactly; or another one, if it keeps saying so
    if (Math.abs(bpm / this._mean - 1) < 0.02) {
      this._mean += (bpm - this._mean) * (this._faith > 8 ? 0.15 : 0.4);
      // machines play whole tempi: near one, it is that one (and the clock doesn't creep away through a quiet part)
      const whole = Math.round(this._mean);
      this.bpm = this._faith > 8 && Math.abs(whole / this._mean - 1) < 0.0015 ? whole : this._mean;
      this._other.votes = 0;
    } else {
      if (Math.abs(bpm / this._other.bpm - 1) < 0.02) this._other.votes++; else this._other = { bpm, votes: 1 };
      const kin = [0.5, 2 / 3, 1.5, 2].some((k) => Math.abs(bpm / this._mean / k - 1) < 0.02); // half or twice as fast is the same music, counted differently
      if (this._other.votes >= (this._t < 8 ? 2 : 6 + (kin ? this._faith : 0))) { this.bpm = this._mean = bpm; this._other = { bpm: 0, votes: 0 }; this._faith = 0; }
    }
    // where the bass lands in the beat, the last seconds counting most
    const T = (60 * RATE) / this.bpm, bins = 24, pile = new Float32Array(bins), low = read(this._low);
    for (let i = 0; i < n; i++) {
      const v = Math.max(0, low[i]) + 0.35 * Math.max(0, x[i]);
      if (v <= 0) continue;
      const ago = (n - 1 - i) / T, at = (ago - Math.floor(ago)) * bins, b = Math.floor(at), f = at - b, g = v * 0.93 ** ago;
      pile[b % bins] += g * (1 - f);
      pile[(b + 1) % bins] += g * f;
    }
    let p = 0;
    const smooth = (b) => 0.5 * pile[(b + bins - 1) % bins] + pile[b] + 0.5 * pile[(b + 1) % bins];
    for (let b = 1; b < bins; b++) if (smooth(b) > smooth(p)) p = b;
    const l = smooth((p + bins - 1) % bins), m = smooth(p), r = smooth((p + 1) % bins), fine = l + r - 2 * m ? (0.5 * (l - r)) / (l + r - 2 * m) : 0;
    let err = (p + fine) / bins - (this._beat - Math.floor(this._beat)); // the last beat was this far (in beats) from where we thought
    err -= Math.round(err);
    if (Math.abs(err) < 0.2) { this._beat += err * 0.35; this._off = 0; this._faith = Math.min(40, this._faith + 1); return; }
    // It hears the beat somewhere else. A bass line between the kicks sounds just
    // like that, so the longer it has been right, the longer it stays put — unless
    // there is next to nothing where it is counting.
    const here = smooth(Math.round((this._beat - Math.floor(this._beat)) * bins) % bins);
    if (++this._off < 4 + this._faith * (here > m / 3 ? 3 : 0.25)) return;
    this._beat += err < 0 ? err + 1 : err; // only ever forwards: nothing on stage runs back
    this._off = 0;
    this._faith = 0;
  }
}
