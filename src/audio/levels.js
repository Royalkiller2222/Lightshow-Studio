// How loud the bass, the mids and the highs of a song are at every moment,
// worked out once when it loads. Sound-following effects read it by time, so
// they look the same on every playback, also while paused or scrubbing (a live
// analyser only knows what is coming out of the speakers right now, a little
// late, and nothing at all when the song isn't playing).
//
// Three cheap filters, one value per band 60 times a second, quick to rise and
// slower to fall like a level meter. Each band is stretched between its own
// recent quiet and loud, so a kick reads as a kick in a wall of sound as well
// as in a sparse beat. Works on anything shaped like an AudioBuffer; Node-testable.

import { once } from './heard.js';

/** Loudness as a number, wherever the app measures it: 0 is FLOOR dB, 1 is SPAN above it (nothing real gets that loud). */
export const FLOOR = -95, SPAN = 80;

const FPS = 60;
const FALL = 0.11;      // seconds a level takes to fall away
const AROUND = 4;       // seconds on each side that count as "recent"
const QUIET = 0.3;      // a passage far below the song's loud level stays low

/** { fps, bass, mid, high }: Float32Arrays of 0..1. (Made once per song.) */
export const songLevels = (buffer) => once(buffer, 'levels', () => measure(buffer));

function measure(buffer) {
  const sr = buffer.sampleRate;
  const a = buffer.getChannelData(0);
  const b = (buffer.numberOfChannels || 1) > 1 ? buffer.getChannelData(1) : null;
  const hop = sr / FPS;
  const n = Math.max(1, Math.ceil(a.length / hop));
  const raw = [new Float32Array(n), new Float32Array(n), new Float32Array(n)];
  // two one-pole low-passes in a row: 150 Hz (bass) and 2 kHz (mids below, highs above)
  const kB = 1 - Math.exp((-2 * Math.PI * 150) / sr), kM = 1 - Math.exp((-2 * Math.PI * 2000) / sr);
  let b1 = 0, b2 = 0, m1 = 0, m2 = 0;
  for (let f = 0; f < n; f++) {
    const i0 = Math.floor(f * hop), i1 = Math.min(a.length, Math.floor((f + 1) * hop));
    let sb = 0, sm = 0, sh = 0;
    for (let i = i0; i < i1; i++) {
      let x = b ? (a[i] + b[i]) * 0.5 : a[i];
      if (!(x - x === 0)) x = 0; // (a damaged file can hold NaN or Infinity, and the filters would never forget it)
      b1 += kB * (x - b1); b2 += kB * (b1 - b2);
      m1 += kM * (x - m1); m2 += kM * (m1 - m2);
      const mid = m2 - b2, high = x - m2;
      sb += b2 * b2; sm += mid * mid; sh += high * high;
    }
    const c = Math.max(1, i1 - i0);
    raw[0][f] = Math.sqrt(sb / c); raw[1][f] = Math.sqrt(sm / c); raw[2][f] = Math.sqrt(sh / c);
  }
  const [bass, mid, high] = raw.map(shape);
  return { fps: FPS, bass, mid, high };
}

/** One band's loudness -> 0..1 against its own surroundings, with a meter's fall. */
function shape(v) {
  const n = v.length;
  const keep = Math.exp(-1 / (FALL * FPS));
  let y = 0;
  for (let i = 0; i < n; i++) { y = Math.max(v[i], y * keep); v[i] = y; }
  const pct = (arr, p) => (arr.length ? arr[Math.min(arr.length - 1, Math.floor(p * arr.length))] : 0);
  const loud = pct(Float32Array.from(v).sort(), 0.96);
  if (!(loud > 1e-6)) return new Float32Array(n);
  // quiet and loud around each second, read twice a second and joined smoothly
  const step = FPS / 2, half = AROUND * FPS, lo = [], hi = [];
  for (let c = 0; c < n + step; c += step) {
    const w = [];
    for (let i = Math.max(0, c - half); i < Math.min(n, c + half); i += 3) w.push(v[i]);
    w.sort((x, z) => x - z);
    lo.push(pct(w, 0.12));
    hi.push(Math.max(pct(w, 0.95), QUIET * loud));
  }
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const k = i / step, j = Math.min(lo.length - 2, Math.floor(k)), f = Math.max(0, Math.min(1, k - j));
    const l = lo[j] + (lo[j + 1] - lo[j]) * f, h = hi[j] + (hi[j + 1] - hi[j]) * f;
    const x = (v[i] - l) / Math.max(h - l, 0.12 * loud);
    out[i] = x < 0 ? 0 : x > 1 ? 1 : x;
  }
  return out;
}

/** The levels at time t (seconds): { bass, mid, high }. */
export function levelsAt(levels, t) {
  const at = (arr) => {
    const x = Math.max(0, Math.min(arr.length - 1, t * levels.fps)), i = Math.floor(x), f = x - i;
    return i + 1 < arr.length ? arr[i] + (arr[i + 1] - arr[i]) * f : arr[i];
  };
  return { bass: at(levels.bass), mid: at(levels.mid), high: at(levels.high) };
}
