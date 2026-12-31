// Whole-song analysis for the pregenerated Auto show. Live Auto only ever
// hears "now"; with the decoded song we can look at all of it at once and
// find its shape the way a lighting designer listens to it:
//
//   - the beats: the plain grid of the BPM, or, for music played by people,
//     where they really fall (bpm.js trackBeats). Three or four to a bar
//   - which beat is "one": the bass comes in on it, chords change on it, the
//     kick sits on it and the snare doesn't. Each votes; one of them may be wrong
//   - how loud each bar is, and *what* is loud: sub, low mids, mids, highs, air;
//     how bright or dark it sounds, how noisy (risers) and how fast the snares
//     and hats hit (a snare roll speeding up is the sound of a build)
//   - tension per bar (fast hits + noise + highs + missing bass)
//   - drops: the exact downbeat where the sub slams back in. The sub, not "the
//     bass": a snare roll has plenty of bass and would hide the hole before a drop
//   - sections: cut where the sound changes. Songs like 8 and 16 bars but aren't
//     bound to them, so length is a preference, not a rule (sectionCuts)
//   - their names. "Drop" is the big moment of *this* song — whatever stands
//     clear above the rest — so it can't be most of it, however loud the master
//   - fills, repeats (the chorus coming back), a mood per section (energy ×
//     dark/bright), and what a section's drums ask the lasers to pulse on
//   - sweeps: a filter opening, a falling note — the sound's brightness gliding
//   - one-sided sounds: a lead or an effect sitting clearly left or right
//   - notes: the moments something is struck, played or sung, to a few
//     milliseconds, and what it was: a kick, a snare or a tone. A show can answer
//     every one of them (auto/burst.js)
//
// Cheap on purpose: one 1024-point FFT per 23 ms frame (mid and side share it;
// our own radix-2 in src/audio/fft.js, no dependency) plus two one-pole
// filters; everything else is averages on the song's beats. Values are
// normalised to the song itself (its loud parts ≈ 1), so a quiet master and a
// loud one give the same show.
//
// Works on anything shaped like an AudioBuffer: { sampleRate, length,
// numberOfChannels, getChannelData() }. No DOM; Node-testable.

import { fft, fftTables } from '../audio/fft.js';
import { trackBeats } from '../audio/bpm.js';
import { once } from '../audio/heard.js';

/** Samples per analysis frame, also the FFT size: ~23 ms, whatever the sound card's rate. */
const hopFor = (sr) => (sr > 120000 ? 4096 : sr > 60000 ? 2048 : 1024);

// ------------------------------------------------------- frame features

/** The spectral bands we listen to, in Hz. */
export const BANDS = [
  { key: 'low', lo: 40, hi: 250 },
  { key: 'lowmid', lo: 250, hi: 1000 },
  { key: 'mid', lo: 1000, hi: 4000 },
  { key: 'hi', lo: 4000, hi: 10000 },
  { key: 'air', lo: 10000, hi: 22050 },
];

/** The bands the left/right balance is read in (bass is mono in almost every mix). */
const SIDE_BANDS = BANDS.slice(1);

const TONES = 32; // FFT bins from ~130 Hz up: enough of the notes to hear a chord change

/**
 * Frame features at ~43 fps (Float32Arrays): rms, high, onset (the cheap
 * filters) and from the FFT: one array per BANDS key, sub (30–110 Hz: the kick
 * and the bass, not the snare), centroid (Hz), fluxLo / fluxMid / fluxHi (how
 * much each region just rose: below 250 Hz kicks, 1–5 kHz snares and claps,
 * above 2 kHz those and hats), flat (spectral flatness above 2 kHz: ~0 tonal,
 * → 1 noise), tilt (how bright the frame sounds, in octaves: the centre of its
 * spectrum from 150 Hz to 16 kHz on a log-frequency axis, each bin weighted by
 * the square root of its magnitude so a loud bass note doesn't pin it down; 0 =
 * silent), tones (TONES values a frame) and, for a stereo song, left / right:
 * one array per SIDE_BANDS band with that channel's level (null for mono).
 */
export function frameFeatures(buffer) {
  const sr = buffer.sampleRate, HOP = hopFor(sr), H = HOP / 2;
  const a = buffer.getChannelData(0);
  const b = (buffer.numberOfChannels || 1) > 1 ? buffer.getChannelData(1) : null;
  const n = Math.floor(a.length / HOP);
  const arr = () => new Float32Array(n);
  const F = { rms: arr(), high: arr(), onset: arr(), sub: arr(), centroid: arr(), fluxLo: arr(), fluxMid: arr(), fluxHi: arr(), flat: arr(), tilt: arr(),
    tones: new Float32Array(n * TONES), left: b ? SIDE_BANDS.map(arr) : null, right: b ? SIDE_BANDS.map(arr) : null, fps: sr / HOP };
  for (const band of BANDS) F[band.key] = arr();
  const kH = 1 - Math.exp((-2 * Math.PI * 2500) / sr); // a one-pole low-pass at 2.5 kHz: highs = signal − that
  const { win } = fftTables(HOP);
  const re = new Float64Array(HOP), im = new Float64Array(HOP);
  const mag = new Float32Array(H), prevMag = new Float32Array(H);
  const binHz = sr / HOP;
  const bin = (hz) => Math.max(1, Math.min(H, Math.round(hz / binHz)));
  const bandBins = BANDS.map((x) => [bin(x.lo), bin(x.hi)]);
  const k110 = bin(110) + 1, k250 = bin(250), k1k = bin(1000), k2k = bin(2000), k5k = bin(5000), k150 = bin(150), k16k = bin(16000), kTone = bin(130);
  const sideBins = SIDE_BANDS.map((x) => [bin(x.lo), bin(Math.min(x.hi, 16000))]);
  const octave = new Float32Array(H);
  for (let k = 1; k < H; k++) octave[k] = Math.log2(k * binHz);
  let lpH = 0, prev = 0;
  for (let f = 0; f < n; f++) {
    let s2 = 0, h2 = 0;
    const o = f * HOP;
    // mid in the real part, side in the imaginary one: two spectra from one FFT
    for (let j = 0; j < HOP; j++) {
      let l = a[o + j], r = b ? b[o + j] : l;
      if (!(l - l === 0) || !(r - r === 0)) l = r = 0; // (a damaged float file can hold NaN or Infinity, and the filter would never forget it)
      const s = (l + r) * 0.5;
      lpH += kH * (s - lpH);
      const hi = s - lpH;
      s2 += s * s; h2 += hi * hi;
      re[j] = s * win[j];
      im[j] = (l - r) * 0.5 * win[j];
    }
    F.rms[f] = Math.sqrt(s2 / HOP);
    F.high[f] = Math.sqrt(h2 / HOP);
    F.onset[f] = F.rms[f] > prev ? F.rms[f] - prev : 0;
    prev = F.rms[f];

    fft(re, im);
    if (b) {
      // left = mid + side, right = mid − side, bin by bin
      sideBins.forEach(([lo, hi], i) => {
        let l2 = 0, r2 = 0;
        for (let k = lo; k < hi; k++) {
          const q = HOP - k;
          const mr = (re[k] + re[q]) / 2, mi = (im[k] - im[q]) / 2, sr_ = (im[k] + im[q]) / 2, si = (re[q] - re[k]) / 2;
          l2 += (mr + sr_) ** 2 + (mi + si) ** 2;
          r2 += (mr - sr_) ** 2 + (mi - si) ** 2;
        }
        F.left[i][f] = Math.sqrt(l2) / HOP;
        F.right[i][f] = Math.sqrt(r2) / HOP;
      });
    }
    let sm = 0, smf = 0, fl = 0, fm = 0, fh = 0, logSum = 0, linSum = 0, tw = 0, to = 0;
    for (let k = 1; k < H; k++) {
      const q = HOP - k, mr = re[k] + re[q], mi = im[k] - im[q];
      const m = Math.sqrt(mr * mr + mi * mi) / (2 * HOP);
      mag[k] = m;
      sm += m; smf += m * k;
      const d = m - prevMag[k];
      if (d > 0) { if (k < k250) fl += d; else { if (k >= k1k && k < k5k) fm += d; if (k >= k2k) fh += d; } }
      if (k >= k2k) { logSum += Math.log(m + 1e-9); linSum += m; }
      if (k >= k150 && k < k16k) { const w = Math.sqrt(m); tw += w; to += w * octave[k]; }
      prevMag[k] = m;
    }
    F.centroid[f] = sm > 1e-9 ? (smf / sm) * binHz : 0;
    F.tilt[f] = tw > 1e-6 ? to / tw : 0;
    F.fluxLo[f] = fl; F.fluxMid[f] = fm; F.fluxHi[f] = fh;
    const nh = H - k2k;
    F.flat[f] = linSum > 1e-7 && nh > 0 ? Math.exp(logSum / nh) / (linSum / nh) : 0;
    bandBins.forEach(([lo, hi], i) => {
      let e = 0;
      for (let k = lo; k < hi; k++) e += mag[k] * mag[k];
      F[BANDS[i].key][f] = Math.sqrt(e);
    });
    let e = 0;
    for (let k = 1; k < k110; k++) e += mag[k] * mag[k];
    F.sub[f] = Math.sqrt(e);
    for (let k = 0; k < TONES; k++) F.tones[f * TONES + k] = Math.sqrt(mag[kTone + k] || 0);
  }
  return F;
}

// (The FFT pass is the slow part and doesn't depend on the grid: made once, so a
// tempo change re-reads instantly.)
const features = (buffer) => once(buffer, 'features', () => frameFeatures(buffer));

/** The p-th percentile of an array (0..1), ignoring silence. */
function pct(arr, p, fallback = 1) {
  const v = Array.from(arr).filter((x) => x > 1e-6).sort((x, y) => x - y);
  if (!v.length) return fallback;
  return v[Math.min(v.length - 1, Math.floor(p * v.length))] || fallback;
}

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0);

export const SECTION_NAMES = { intro: 'Intro', verse: 'Verse', build: 'Build', drop: 'Drop', break: 'Break', outro: 'Outro' };
export const MOOD_NAMES = { euphoric: 'Euphoric', aggressive: 'Aggressive', dreamy: 'Dreamy', dark: 'Dark' };

/** Energy and brightness (0..1) -> one of the four moods. */
export function moodOf(energy, bright) {
  if (energy >= 0.58) return bright >= 0.5 ? 'euphoric' : 'aggressive';
  return bright >= 0.5 ? 'dreamy' : 'dark';
}

// ---------------------------------------------------------------- song

/** How loud each kind of sound counts in a bar's energy. Highs and mids count
 *  more than in the loudness itself: they are what a chorus adds to a verse. */
const ENERGY = { rms: 0.22, sub: 0.15, lowmid: 0.13, mid: 0.18, hi: 0.14, air: 0.08, busy: 0.1 };

/**
 * Analyse a decoded song on its beat grid.
 * Returns { bpm, offset, meter (beats to a bar: 4 or 3), barLen, duration,
 * drift (true: the beats wander off the BPM, so nothing may count on it),
 * phase (beats the bar grid was moved so bars start on "one"), first (seconds:
 * the first downbeat),
 * bars: [{ t, energy, bass, high, busy, bright, noise, rate, tension, fill, vec }],
 * beats: [{ t, bass, kick, snare }] (per beat, 0..1),
 * drops: [{ bar, t, strength }],
 * sections: [{ t, end, bar0, bar1, kind, name, energy, bright, tension,
 *              mood, group, repeat, hit, drums, pulse }],
 * sweeps, glide (see findSweeps), sides (see findSides), notes (see findNotes) }
 * `hit` = the beat slams in at the section's start; `group` = sections that
 * sound alike share a number, `repeat` = how many times it came before;
 * `drums` = how much of a beat there is (0..1) and `pulse` = the beats between
 * its strong hits (1, 2 or 4; 0 = nothing to pulse on).
 */
export function analyzeSong(buffer, { bpm = 120, offset = 0 } = {}) {
  const duration = buffer.length / buffer.sampleRate;
  const F = features(buffer);
  const beatLen = 60 / (bpm || 120);
  const avg = (arr, t0, t1) => {
    const i0 = Math.max(0, Math.floor(t0 * F.fps)), i1 = Math.min(arr.length, Math.ceil(t1 * F.fps));
    if (i1 <= i0) return 0;
    let s = 0;
    for (let i = i0; i < i1; i++) s += arr[i];
    return s / (i1 - i0);
  };

  // ---- beats: where they fall, and what is on them
  const tracked = beatsOf(buffer, bpm, beatLen, duration);
  const times = tracked || [];
  if (!tracked) for (let t = ((offset % beatLen) + beatLen) % beatLen; t < duration; t += beatLen) times.push(t);
  const top = (arr, t) => { // the strongest frame around a hit at t (a frame is 23 ms, a drummer is human)
    let v = 0;
    for (let i = Math.max(0, Math.round((t - 0.035) * F.fps)); i <= Math.min(arr.length - 1, Math.round((t + 0.05) * F.fps)); i++) if (arr[i] > v) v = arr[i];
    return v;
  };
  const beats = times.map((t, i) => {
    const t1 = times[i + 1] ?? t + beatLen;
    return { t, bass: avg(F.sub, t - 0.03, t + Math.min(0.15, beatLen * 0.4)), level: avg(F.sub, t, t1), kick: top(F.fluxLo, t), snare: top(F.fluxMid, t), tones: tonesAt(F, t, t1) };
  });
  for (const [k, p] of [['bass', 0.9], ['level', 0.9], ['kick', 0.95], ['snare', 0.95]]) { const ref = pct(beats.map((b) => b[k]), p); for (const b of beats) b[k] = clamp01(b[k] / ref); }
  // a pad swelling has "onsets" too: they only count when they stand out of the sound they are in
  const punch = clamp01((pct(F.fluxLo, 0.97, 0) / pct(F.low, 0.9) - 0.35) / 0.5) || 0;

  // ---- bars: how many beats, and which one is "one"
  const meter = beatsPerBar(beats);
  const barLen = beatLen * meter;
  const near = beats.length ? times.reduce((m, t, i) => (Math.abs(t - offset) < Math.abs(times[m] - offset) ? i : m), 0) : 0; // the beat the grid calls "one"
  const phase = downbeatPhase(beats, near % meter, meter);
  const one = (near + phase) % meter;
  const first = tracked ? times[one] ?? 0 : phase || offset < 0 || offset >= barLen ? (((offset + phase * beatLen) % barLen) + barLen) % barLen : offset;
  const starts = []; // every bar line
  if (tracked) for (let i = one; i < times.length; i += meter) starts.push(times[i]);
  else for (let t = first; t < duration; t += barLen) starts.push(t);
  while (starts.length && starts[starts.length - 1] >= duration - 0.25 * barLen) starts.pop();

  // ---- hits: peaks of the high flux (snares, claps, hats)
  const thrHi = 1.5 * pct(F.fluxHi, 0.5, 0);
  const peak = new Uint8Array(F.fluxHi.length);
  let lastPeak = -9;
  for (let i = 1; i < F.fluxHi.length - 1; i++) {
    const v = F.fluxHi[i];
    if (v > thrHi && v >= F.fluxHi[i - 1] && v > F.fluxHi[i + 1] && i - lastPeak >= 2) { peak[i] = 1; lastPeak = i; }
  }
  const count = (t0, t1) => {
    let c = 0;
    for (let i = Math.max(0, Math.floor(t0 * F.fps)); i < Math.min(peak.length, Math.ceil(t1 * F.fps)); i++) c += peak[i];
    return c;
  };
  // high-band flatness, weighted by how loud the highs are (silence isn't noise)
  const flatW = (t0, t1) => {
    let s = 0, w = 0;
    for (let i = Math.max(0, Math.floor(t0 * F.fps)); i < Math.min(F.flat.length, Math.ceil(t1 * F.fps)); i++) { s += F.flat[i] * F.high[i]; w += F.high[i]; }
    return w > 1e-9 ? s / w : 0;
  };

  // ---- the bars. The bit before the first downbeat joins the first one.
  const raw = starts.map((t, i) => {
    const t0 = i ? t : 0, t1 = Math.min(duration, starts[i + 1] ?? t + barLen), beat = (t1 - t) / meter;
    const r = { t: t0, rms: avg(F.rms, t0, t1), sub: avg(F.sub, t0, t1), high: avg(F.high, t0, t1), busy: avg(F.onset, t0, t1),
      centroid: avg(F.centroid, t0, t1), flat: flatW(t0, t1), hits: count(t, t1), fluxHi: avg(F.fluxHi, t0, t1),
      lastBeatFlux: avg(F.fluxHi, t1 - beat, t1 - 1.5 / F.fps) }; // stop short of the next downbeat
    for (const band of BANDS) r[band.key] = avg(F[band.key], t0, t1);
    return r;
  });
  // normalise each feature to the song's loud bars. Near the very top, not at
  // it: cut off any lower and every loud bar is "1", chorus and verse alike.
  const N = {};
  for (const k of ['rms', 'sub', 'high', 'busy', ...BANDS.map((x) => x.key)]) N[k] = pct(raw.map((b) => b[k]), 0.97);
  const span = (k) => {
    const lo = pct(raw.map((b) => b[k]), 0.1, 0), hi = pct(raw.map((b) => b[k]), 0.9, 1);
    return (v) => (hi - lo > 1e-9 ? clamp01((v - lo) / (hi - lo)) : 0.5);
  };
  const relC = span('centroid'), relF = span('flat');
  const bars = raw.map((b, i) => {
    const at = (k) => clamp01(b[k] / N[k]);
    const bass = at('sub'), high = at('high'), rms = at('rms');
    let energy = 0;
    for (const k in ENERGY) energy += ENERGY[k] * at(k);
    // bright: half relative to this song, half absolute (≈ 600 Hz dark .. 3.6 kHz bright)
    const bright = clamp01(0.5 * relC(b.centroid) + 0.5 * clamp01((b.centroid - 600) / 3000));
    const noise = relF(b.flat) * clamp01(high / 0.3); // flatness of near-silent highs means nothing
    const rate = b.hits / meter; // hits per beat
    const tension = clamp01(0.35 * Math.min(1, rate / 4) + 0.25 * noise + 0.2 * high + 0.2 * (1 - bass));
    // a fill: the bar's last beat hits much harder than the last beat of the
    // bars before it (so a clap on every 4th beat isn't one)
    const prevLast = mean(raw.slice(Math.max(0, i - 3), i).map((x) => x.lastBeatFlux));
    const fill = i >= 2 && b.lastBeatFlux > 1.8 * prevLast && b.lastBeatFlux > 1.5 * b.fluxHi && rms > 0.15;
    const vec = [bass, ...BANDS.map((x) => at(x.key)), bright, energy, Math.min(1, rate / 4), noise];
    return { t: b.t, energy, bass, high, busy: at('busy'), bright, noise, rate, tension, fill, vec };
  });
  if (!bars.length) bars.push({ t: 0, energy: 0.5, bass: 0.5, high: 0.5, busy: 0.5, bright: 0.5, noise: 0, rate: 0, tension: 0.3, fill: false, vec: [0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0, 0] });

  const drops = findDrops(bars);
  const sections = findSections(bars, duration, drops);
  for (const s of sections) Object.assign(s, drumsOf(beats.filter((b) => b.t >= s.t - 0.05 && b.t < s.end - 0.05), punch, one, meter, beats));
  const { sweeps, glide } = findSweeps(F, beatLen);
  const sides = findSides(F), notes = once(buffer, 'notes', () => findNotes(F, buffer));
  return { bpm, offset, meter, barLen, duration, drift: !!tracked, phase, first, bars, beats: beats.map(({ t, bass, kick, snare }) => ({ t, bass, kick, snare })), drops, sections, sweeps, glide, sides, notes };
}

/** Beats that wander off the BPM, from 0:00 to the end; null when the plain grid is right. */
function beatsOf(buffer, bpm, beatLen, duration) {
  const t = trackBeats(buffer, bpm);
  if (!t || t.length < 8) return null;
  const a = (t[7] - t[0]) / 7, z = (t[t.length - 1] - t[t.length - 8]) / 7;
  while (t[0] - a >= 0) t.unshift(t[0] - a);
  while (t[t.length - 1] + z < duration) t.push(t[t.length - 1] + z);
  return t;
}

/** What is sounding between t0 and t1, as one vector of length 1 (which notes, not how loud). */
function tonesAt(F, t0, t1) {
  const v = new Float32Array(TONES);
  for (let f = Math.max(0, Math.round(t0 * F.fps)); f < Math.min(F.rms.length, Math.round(t1 * F.fps)); f++) for (let k = 0; k < TONES; k++) v[k] += F.tones[f * TONES + k];
  let s = 0;
  for (const x of v) s += x * x;
  if (s > 0) { s = Math.sqrt(s); for (let k = 0; k < TONES; k++) v[k] /= s; }
  return v;
}

/**
 * Three beats to a bar, or four? Compare every beat's kick and snare with the
 * ones three and four further on: a waltz repeats after three. Four unless it's clear.
 */
export function beatsPerBar(beats) {
  const like = (lag) => {
    let s = 0, c = 0;
    for (let i = 0; i + lag < beats.length; i++) { s += Math.abs(beats[i].kick - beats[i + lag].kick) + Math.abs(beats[i].snare - beats[i + lag].snare); c++; }
    return c ? s / c : 1;
  };
  if (beats.length < 48) return 4;
  return like(3) < 0.6 * Math.min(like(4), like(2)) && like(6) < 0.6 * Math.min(like(4), like(8)) ? 3 : 4;
}

/**
 * How many beats after beat `from` the bar really starts (0 .. meter − 1).
 * Four witnesses, each saying how much more it likes one position in the bar
 * than the others, in standard errors, so a witness that hears nothing says
 * nothing: the sub coming in and staying (drops, verses), the notes changing
 * (chords), the kick, and a snare one and three beats later. Unless one
 * position wins clearly, the grid stays as it is.
 */
export function downbeatPhase(beats, from = 0, meter = 4) {
  const n = beats.length;
  if (n < meter * 4) return 0;
  const lv = beats.map((b) => b.level);
  const votes = new Array(meter).fill(0);
  const pos = (j) => (((j - from) % meter) + meter) % meter;
  const ask = (value, weight) => {
    const xs = beats.map((_, j) => value(j)).map((v) => (Number.isFinite(v) ? v : 0));
    const all = mean(xs), sd = Math.sqrt(mean(xs.map((x) => (x - all) ** 2)));
    if (!(sd > 1e-9)) return;
    for (let p = 0; p < meter; p++) {
      const mine = xs.filter((_, j) => pos(j) === p);
      votes[p] += weight * Math.max(-4, Math.min(4, (mean(mine) - all) / (sd / Math.sqrt(mine.length || 1))));
    }
  };
  // the sub comes in and stays: rare, but when it does it's on "one"
  const lift = lv.map((_, j) => (j < 4 || j + 4 > n ? 0 : mean(lv.slice(j, j + 4)) - mean(lv.slice(j - 4, j))));
  const entry = (j) => { if (lift[j] < 0.3) return 0; for (let k = Math.max(0, j - 4); k <= Math.min(n - 1, j + 4); k++) if (lift[k] > lift[j]) return 0; return lift[j]; };
  ask(entry, 1.5);
  // chords change on it: two beats' notes against the two before
  const mix = (j) => { const v = new Float32Array(TONES); for (const b of [beats[j], beats[j + 1]]) if (b) for (let k = 0; k < TONES; k++) v[k] += b.tones[k]; return v; };
  const far = (a, b) => { let s = 0, x = 0, y = 0; for (let k = 0; k < TONES; k++) { s += a[k] * b[k]; x += a[k] ** 2; y += b[k] ** 2; } return x && y ? 1 - s / Math.sqrt(x * y) : 0; };
  ask((j) => (j < 2 || j + 1 >= n ? 0 : far(mix(j - 2), mix(j))), 1);
  ask((j) => beats[j].kick, 0.5);
  if (meter === 4) ask((j) => (beats[j + 1]?.snare ?? 0) + (beats[j + 3]?.snare ?? 0) - beats[j].snare - (beats[j + 2]?.snare ?? 0), 0.5);
  const best = votes.indexOf(Math.max(...votes));
  return best && votes[best] - votes[0] > 1.5 ? best : 0;
}

/**
 * A section's drums: how much of a beat it has (0..1), and the beats between
 * its strong hits. Kick and snare both count: "boom - clap - boom - clap" asks
 * for a pulse on every beat, a half-time "boom - - - clap - - -" for one on 1 and 3.
 */
function drumsOf(own, punch, one, meter, all) {
  if (own.length < meter) return { drums: 0, pulse: 0 };
  const at = new Array(meter).fill(0), c = new Array(meter).fill(0);
  const i0 = all.indexOf(own[0]);
  own.forEach((b, i) => { const p = (((i0 + i - one) % meter) + meter) % meter; at[p] += Math.max(b.kick, 0.85 * b.snare); c[p]++; });
  for (let p = 0; p < meter; p++) at[p] /= c[p] || 1;
  const drums = Math.round(clamp01(punch * mean(at) * 1.6) * 100) / 100, loud = Math.max(...at);
  if (drums < 0.2) return { drums, pulse: 0 };
  const strong = at.map((v) => v > 0.5 * loud);
  if (meter !== 4) return { drums, pulse: strong.every(Boolean) ? 1 : 0 };
  return { drums, pulse: strong.every(Boolean) || (strong[1] && strong[3]) ? 1 : strong[2] ? 2 : 4 };
}

// ------------------------------------------------------------- sweeps

const SWEEP_MIN = 0.7;    // octaves: a smaller glide is the mix breathing, not a sweep
const UNDER = 0.35;        // seconds: longer than a drum hit, shorter than a sweep
const SWEEP_SHORT = 0.4;  // seconds: a faster one is a cut or a hit, not a sweep
const SWEEP_LONG = 12;    // seconds: a slower one is the song changing, not a sweep
const SWEEP_FAST = 4;     // octaves a second: steeper is a hard cut smeared by the smoothing
const SWEEP_FULL = 1;     // octaves that swing the lasers (nearly) all the way
const GLIDE_HOLD = 6;     // seconds: how long a sweep's swing lasts while sweeps keep coming
const GLIDE_HOME = 2;     // beats: how fast the lasers drift home once nothing sweeps
const GLIDE_FPS = 20;     // the movement curve's resolution

/** The value the n frames around each frame are above most of the time (p: 0.5 = the median). */
function rankFilter(src, n, p) {
  const out = new Float32Array(src.length), h = n >> 1, w = [];
  for (let i = 0; i < src.length; i++) {
    w.length = 0;
    for (let j = Math.max(0, i - h); j <= Math.min(src.length - 1, i + h); j++) w.push(src[j]);
    w.sort((x, y) => x - y);
    out[i] = w[Math.floor(p * (w.length - 1))];
  }
  return out;
}

function boxFilter(src, n) {
  const out = new Float32Array(src.length), h = n >> 1;
  let s = 0, c = 0;
  for (let i = 0; i < Math.min(h, src.length); i++) { s += src[i]; c++; }
  for (let i = 0; i < src.length; i++) {
    if (i + h < src.length) { s += src[i + h]; c++; }
    if (i - h - 1 >= 0) { s -= src[i - h - 1]; c--; }
    out[i] = s / c;
  }
  return out;
}

/**
 * Sweeps: stretches where the sound's brightness (frame tilt) glides at least
 * SWEEP_MIN octaves one way — a filter opening or closing, a riser, a note
 * falling away. Returns
 *   sweeps: [{ t0, t1, dir: 1 up | -1 down, span (octaves) }]
 *   glide:  { fps, v: Float32Array } the movement that copies them, −1..1:
 *           0 at rest; each sweep moves it by its own glide (a filter that
 *           opens and closes takes the lasers up and back), and it drifts
 *           home — slowly while sweeps keep coming, within a bar or two once
 *           they stop — so a big sweep never parks the lasers at the edge.
 * Quiet passages count too (a faint swoosh still sweeps), silence doesn't.
 */
export function findSweeps(F, beatLen = 0.5) {
  const n = F.tilt.length;
  const glide = { fps: GLIDE_FPS, v: new Float32Array(Math.ceil((n / F.fps) * GLIDE_FPS) + 1) };
  if (n < 8) return { sweeps: [], glide };
  // silence has no brightness: hold the last one heard
  const quiet = 0.02 * pct(F.rms, 0.9, 0);
  const s0 = new Float32Array(n);
  let last = 0;
  for (let i = 0; i < n; i++) if (F.tilt[i] > 0 && F.rms[i] > quiet) { last = F.tilt[i]; break; }
  for (let i = 0; i < n; i++) { if (F.tilt[i] > 0 && F.rms[i] > quiet) last = F.tilt[i]; s0[i] = last; }
  // Snares and hats are bright too, for a moment: listen underneath them (the
  // low side of the last 0.35 s), to the sound that is still there between hits.
  const s = boxFilter(rankFilter(s0, Math.max(3, Math.round(UNDER * F.fps) | 1), 0.25), Math.max(3, Math.round(0.15 * F.fps) | 1));

  // turning points: the curve has to come back SWEEP_MIN from an extreme
  // before that extreme counts (a zigzag), so wiggles inside a sweep don't end it
  const piv = [0];
  let dir = 0, ext = 0;
  for (let i = 1; i < n; i++) {
    if (dir >= 0 && s[i] > s[ext]) ext = i;
    else if (dir <= 0 && s[i] < s[ext]) ext = i;
    if (dir === 0) {
      if (Math.abs(s[i] - s[piv[0]]) >= SWEEP_MIN) { dir = s[i] > s[piv[0]] ? 1 : -1; ext = i; }
    } else if ((s[ext] - s[i]) * dir >= SWEEP_MIN) {
      piv.push(ext);
      dir = -dir;
      ext = i;
    }
  }
  if (dir !== 0 && ext !== piv[piv.length - 1]) piv.push(ext);

  // legs between turning points; a leg starts where the curve leaves its
  // turning point for good (it may rest there for a while first)
  const legs = [];
  for (let k = 0; k + 1 < piv.length; k++) {
    const i1 = piv[k + 1], d = s[i1] - s[piv[k]];
    let i0 = i1;
    while (i0 > piv[k] && Math.abs(s[i0 - 1] - s[piv[k]]) > 0.12 * Math.abs(d)) i0--;
    i0 = Math.max(piv[k], i0 - 1);
    const dur = (i1 - i0) / F.fps;
    legs.push({ p0: piv[k], i0, i1, d, ok: Math.abs(d) >= SWEEP_MIN && dur >= SWEEP_SHORT && dur <= SWEEP_LONG && Math.abs(d) <= SWEEP_FAST * dur });
  }
  const sweeps = legs.filter((l) => l.ok).map((l) => ({
    t0: r3s(l.i0 / F.fps), t1: r3s(l.i1 / F.fps), dir: l.d > 0 ? 1 : -1, span: r3s(Math.abs(l.d)),
  }));

  // the movement curve: inside a sweep it moves as the brightness does;
  // all the time it leaks home (a soft limit instead of a hard stop keeps
  // movement visible after a very big sweep)
  const inLeg = new Uint8Array(n);
  for (const l of legs) if (l.ok) inLeg.fill(1, l.i0 + 1, l.i1 + 1);
  const kIn = Math.exp(-1 / (GLIDE_HOLD * F.fps)), kOut = Math.exp(-1 / (GLIDE_HOME * beatLen * F.fps));
  const raw = new Float32Array(n);
  let g = 0;
  for (let i = 1; i < n; i++) {
    g = inLeg[i] ? Math.max(-1.5, Math.min(1.5, g * kIn + (s[i] - s[i - 1]) / SWEEP_FULL)) : g * kOut;
    raw[i] = Math.tanh(g);
  }
  const curve = boxFilter(raw, Math.max(3, Math.round(0.3 * F.fps) | 1));
  for (let j = 0; j < glide.v.length; j++) {
    const x = (j / GLIDE_FPS) * F.fps, i = Math.min(n - 1, Math.floor(x)), f = x - i;
    glide.v[j] = i + 1 < n ? curve[i] + (curve[i + 1] - curve[i]) * f : curve[i];
  }
  return { sweeps, glide };
}

const r3s = (v) => Math.round(v * 1000) / 1000;

// ------------------------------------------------------------- notes

const NOTE_GAP = 0.075;   // seconds: two onsets closer than this are one
const NOTE_FLOOR = 0.1;   // of the song's strong onsets: weaker ones are only texture

/**
 * The notes: every moment something new sounds. Returns [{ t, kick, snare, tone,
 * v }] in time order: how much of it is a kick (below 250 Hz), a snare or clap
 * (1–5 kHz, noise), a tone (new notes between 130 Hz and 1.5 kHz), each 0..1 of
 * the song's strong ones, and v, how much it stands out. t is where it is struck,
 * to a few milliseconds (a frame is 23): light that comes late is seen.
 */
export function findNotes(F, buffer = null) {
  const n = F.rms.length, tone = new Float32Array(n), T = F.tones;
  if (n < 8) return [];
  for (let f = 2; f < n; f++) {
    let s = 0;
    for (let k = 0; k < TONES; k++) { // (against its neighbours too: a singer's vibrato isn't new notes)
      const a = f * TONES + k, p = a - TONES, q = p - TONES;
      s += Math.max(0, T[a] - Math.max(T[p], T[q], k ? T[p - 1] : 0, k + 1 < TONES ? T[p + 1] : 0));
    }
    tone[f] = s;
  }
  const parts = { kick: F.fluxLo, snare: F.fluxMid, tone };
  const norm = {};
  for (const k in parts) { const ref = pct(parts[k], 0.985, 0); norm[k] = Float32Array.from(parts[k], (v) => (ref > 0 ? Math.min(1, v / ref) : 0)); }
  const all = new Float32Array(n);
  for (let f = 0; f < n; f++) all[f] = 0.8 * norm.kick[f] + norm.snare[f] + norm.tone[f];
  // a peak counts when it stands out of the second around it
  const around = rankFilter(all, Math.round(F.fps * 1.1) | 1, 0.6), out = [];
  for (let f = 2; f < n - 1; f++) {
    const v = all[f] - around[f];
    if (v < NOTE_FLOOR * 2.2 || all[f] < all[f - 1] || all[f] <= all[f + 1]) continue;
    // (an onset that falls between two frames shows in both)
    const at = (a) => Math.max(a[f], 0.9 * a[f - 1], 0.9 * a[f + 1]), last = out[out.length - 1];
    const note = { t: struck(buffer, F, f), kick: r3s(at(norm.kick)), snare: r3s(at(norm.snare)), tone: r3s(at(norm.tone)), v: r3s(Math.min(1, v / 1.6)) };
    if (last && note.t - last.t < NOTE_GAP) { if (note.v > last.v) out[out.length - 1] = note; } else out.push(note);
  }
  return out;
}

/** Where in and around frame f the sound jumps up: the steepest rise of its level, 3 ms at a time. */
function struck(buffer, F, f) {
  const mid = (f + 0.5) / F.fps;
  if (!buffer) return r3s(mid);
  const x = buffer.getChannelData(0), sr = buffer.sampleRate, step = Math.max(16, Math.round(sr * 0.003)), from = Math.max(0, Math.round((f - 0.9) / F.fps * sr)), to = Math.min(x.length, Math.round((f + 1.1) / F.fps * sr));
  const e = [];
  for (let i = from; i + step <= to; i += step) { let s = 0; for (let j = i; j < i + step; j++) s += x[j] * x[j]; e.push(Math.sqrt(s / step)); }
  let best = 0, where = -1;
  for (let i = 2; i < e.length - 1; i++) { const d = (e[i] + e[i + 1]) - (e[i - 1] + e[i - 2]); if (d > best) { best = d; where = i; } }
  return r3s(where < 0 ? mid : (from + where * step) / sr);
}

// ------------------------------------------------------- one-sided sounds

const SIDE_ON = 0.2;      // how far the balance has to lean to start a one-sided moment…
const SIDE_OFF = 0.08;    // …and how far back it has to come to end it ("normal stereo")
const SIDE_MIN = 0.3;     // seconds: shorter is a ping-pong hat, not a part on one side
const SIDE_GAP = 0.2;     // seconds: two moments on one side this close are one

/**
 * One-sided sounds: moments when what is playing above the bass sits clearly
 * left or right. Per frame the balance (right − left) / (right + left) is
 * read in each SIDE_BANDS band, weighted by how loud that band is compared to
 * its own loud level (so a panned hat counts although hats are quiet), minus
 * the mix's own slow lean (a guitar parked on the left all song is "normal").
 * Returns [{ t0, t1, side: 'L' | 'R', amount (0..1, the peak lean) }].
 */
export function findSides(F) {
  if (!F.left) return [];
  const n = F.rms.length, nb = F.left.length;
  const sm = Math.max(3, Math.round(0.1 * F.fps) | 1);
  const L = F.left.map((x) => boxFilter(x, sm)), R = F.right.map((x) => boxFilter(x, sm));
  const ref = L.map((_, i) => {
    const sum = new Float32Array(n);
    for (let f = 0; f < n; f++) sum[f] = L[i][f] + R[i][f];
    return pct(sum, 0.9, 0);
  });
  const lean = new Float32Array(n), loud = new Float32Array(n);
  for (let f = 0; f < n; f++) {
    let d = 0, w = 0;
    for (let i = 0; i < nb; i++) {
      if (!(ref[i] > 0)) continue;
      d += (R[i][f] - L[i][f]) / ref[i];
      w += (R[i][f] + L[i][f]) / ref[i];
    }
    loud[f] = w / nb;
    lean[f] = w > 1e-6 ? d / w : 0;
  }
  // the mix's own lean: the median over ±8 s, read once a second
  const step = Math.max(1, Math.round(F.fps)), half = Math.round(8 * F.fps);
  const slow = [];
  for (let c = 0; c < n; c += step) {
    const w = [];
    for (let j = Math.max(0, c - half); j < Math.min(n, c + half); j += 2) if (loud[j] > 0.1) w.push(lean[j]);
    w.sort((x, y) => x - y);
    slow.push(w.length ? w[w.length >> 1] : 0);
  }
  for (let f = 0; f < n; f++) lean[f] -= slow[Math.min(slow.length - 1, Math.floor(f / step))];

  const out = [];
  let cur = null;
  const close = (f) => {
    cur.t1 = f / F.fps;
    const prev = out[out.length - 1];
    if (prev && prev.side === cur.side && cur.t0 - prev.t1 <= SIDE_GAP) { prev.t1 = cur.t1; prev.amount = Math.max(prev.amount, cur.amount); }
    else out.push(cur);
    cur = null;
  };
  for (let f = 0; f < n; f++) {
    const v = lean[f], a = Math.abs(v);
    if (cur) {
      const same = (v > 0) === (cur.side === 'R');
      if (!same || a < SIDE_OFF || loud[f] < 0.1) close(f);
      else cur.amount = Math.max(cur.amount, a);
    }
    if (!cur && a >= SIDE_ON && loud[f] >= 0.2) cur = { t0: f / F.fps, t1: 0, side: v > 0 ? 'R' : 'L', amount: a };
  }
  if (cur) close(n);
  return out.filter((x) => x.t1 - x.t0 >= SIDE_MIN).map((x) => ({ t0: r3s(x.t0), t1: r3s(x.t1), side: x.side, amount: r3s(Math.min(1, x.amount)) }));
}

/** Drops: bars where the sub (and the energy) jump up and stay up. */
export function findDrops(bars) {
  const n = bars.length;
  const lift = bars.map((b, i) => {
    if (i < 1) return 0;
    const pre = bars.slice(Math.max(0, i - 2), i), post = bars.slice(i, i + 2);
    const bassLift = mean(post.map((x) => x.bass)) - mean(pre.map((x) => x.bass));
    const eLift = mean(post.map((x) => x.energy)) - mean(pre.map((x) => x.energy));
    return 0.6 * bassLift + 0.4 * Math.max(0, eLift); // (the last bars of a noisy build can be louder than the drop itself)
  });
  const cands = [];
  for (let i = 1; i < n; i++) {
    const post = bars.slice(i, i + 2);
    if (lift[i] > 0.22 && mean(post.map((x) => x.bass)) > 0.5 && bars[i].energy > 0.4) cands.push(i);
  }
  // one drop per 8 bars: keep the strongest
  const out = [];
  for (const i of cands.sort((a, b) => lift[b] - lift[a])) {
    if (out.some((d) => Math.abs(d.bar - i) < 8)) continue;
    out.push({ bar: i, t: bars[i].t, strength: Math.round(lift[i] * 1000) / 1000 });
  }
  return out.sort((a, b) => a.bar - b.bar);
}

const dist = (a, b) => Math.sqrt(a.reduce((s, x, i) => s + (x - b[i]) ** 2, 0) / a.length);
const SAME_DROP = 0.18; // sound distance: phrases of one drop are ~0.1 apart, a new part 0.2+
const LONGEST = 32;     // bars: no section is longer
const BIG = [0.1, 0.6]; // the big moments are at least / at most this share of a song
const meanVec = (rows) => rows[0].map((_, i) => mean(rows.map((r) => r[i])));

/** How much a section length sounds like music: 8, 16, 32 best, then 4 and 12, odd ones only when the sound insists. */
const lengthTaste = (len) => (len < 4 ? -0.25 : len % 8 === 0 ? 0.05 : len % 4 === 0 ? 0.03 : len % 2 === 0 ? 0 : -0.04);

/**
 * Where the song changes: the set of cuts that together explain it best. Every
 * cut earns the novelty at its bar (how much the next bars differ from the last
 * ones) minus a price, and every length between two cuts has its taste. The best
 * total is found by going through the bars once (dynamic programming) — so one
 * odd two-bar tag moves the phrases after it, instead of putting them all off.
 */
function sectionCuts(bars, drops) {
  const n = bars.length;
  const change = (i, w) => { // the w bars from here on against the w before
    const a = bars.slice(Math.max(0, i - w), i), b = bars.slice(i, i + w);
    return dist(meanVec(a.map((x) => x.vec)), meanVec(b.map((x) => x.vec))) + 0.5 * Math.abs(mean(b.map((x) => x.energy)) - mean(a.map((x) => x.energy)));
  };
  const median = (xs) => [...xs].sort((x, y) => x - y)[xs.length >> 1];
  const novelty = bars.map((_, i) => (i ? (change(i, 4) + change(i, 2)) / 2 : 0));
  const usual = median(novelty);
  // a sudden change from one bar to the next pins the cut to the exact bar
  const step = bars.map((_, i) => (i ? change(i, 1) : 0)), calm = median(step);
  step.forEach((v, i) => { novelty[i] += 0.25 * Math.max(0, v - calm); });
  const price = Math.max(0.09, usual * 1.5);
  const forced = new Set(drops.map((d) => d.bar));
  const best = new Array(n + 1).fill(-Infinity), from = new Array(n + 1).fill(0);
  best[0] = 0;
  for (let j = 1; j <= n; j++) {
    const here = j === n ? 0 : novelty[j] - price + (forced.has(j) ? 1 : 0);
    for (let len = 1; len <= Math.min(LONGEST, j); len++) {
      const v = best[j - len] + here + (j === n ? 0.5 : 1) * lengthTaste(len);
      if (v > best[j]) { best[j] = v; from[j] = j - len; }
    }
  }
  const cuts = [];
  for (let j = from[n]; j > 0; j = from[j]) cuts.push(j);
  return cuts.reverse();
}

/**
 * How many bars before `end` belong to a build: the last 16, 8 or 4 whose
 * tension climbs step by step (a flat calm stretch followed by a short build
 * isn't a 16-bar build) and which don't start in something louder (the tail of
 * a drop isn't a build). 0 = none.
 */
function buildBefore(bars, end, floor) {
  for (const k of [16, 8, 4]) {
    const s = end - k;
    if (s < floor) continue;
    const q = [0, 1, 2, 3].map((j) => mean(bars.slice(s + (j * k) / 4, s + ((j + 1) * k) / 4).map((x) => x.tension)));
    const climbs = q[1] - q[0] > 0.015 && q[2] - q[1] > -0.02 && q[3] - q[2] > -0.02 && q[3] - q[0] > 0.1;
    const e0 = mean(bars.slice(s, s + k / 4).map((x) => x.energy)), e3 = mean(bars.slice(end - k / 4, end).map((x) => x.energy));
    if (climbs && mean(q) > 0.3 && e0 <= e3 + 0.1) return k;
  }
  return 0;
}

/**
 * Which sections are the big moments? The ones above the widest gap in the
 * song's section energies, as long as that leaves them a sensible share of it.
 * A song without such a gap (it is loud all the way) has its big moments where
 * the beat comes back after a quiet part.
 */
function bigOnes(secs, total) {
  const order = [...secs].sort((a, b) => b.energy - a.energy);
  let gap = 0, cut = Infinity, share = 0;
  for (let i = 0; i + 1 < order.length; i++) {
    share += (order[i].bar1 - order[i].bar0) / total;
    const g = order[i].energy - order[i + 1].energy;
    if (share >= BIG[0] && share <= BIG[1] && order[i].energy > 0.45 && g > gap) { gap = g; cut = (order[i].energy + order[i + 1].energy) / 2; }
  }
  const back = (s, i) => s.hit && i > 0 && secs[i - 1].energy < s.energy - 0.15;
  if (gap >= 0.03) return secs.map((s, i) => s.energy > cut || (back(s, i) && s.energy > cut - 0.08 && i > 1));
  const again = secs.map((s, i) => back(s, i) && i > 1);
  if (again.some(Boolean)) return again;
  const line = order[Math.floor(order.length * 0.34)]?.energy ?? 1;
  return secs.map((s) => s.energy >= line && s.energy > (secs.length > 1 ? 0.45 : 0.55));
}

/**
 * Cut the bars into sections and name them from their energy, their tension
 * and what comes next. Returns them with their mood, repeat group and `hit`.
 */
export function findSections(bars, duration, drops = []) {
  const n = bars.length;
  const cuts = new Set(sectionCuts(bars, drops));
  // the build before each drop is a section of its own
  drops.forEach((d, i) => {
    const k = buildBefore(bars, d.bar, i ? drops[i - 1].bar + 4 : 1);
    if (!k) return;
    for (const c of [...cuts]) if (c > d.bar - k && c < d.bar) cuts.delete(c);
    cuts.add(d.bar - k);
  });
  let secs = [0, ...[...cuts].filter((b) => b > 0 && b < n).sort((a, b) => a - b)].map((bar0, i, all) => ({ bar0, bar1: all[i + 1] ?? n }));
  const measure = (s) => {
    const sl = bars.slice(s.bar0, s.bar1), h = Math.floor(sl.length / 2);
    s.energy = mean(sl.map((x) => x.energy));
    s.bright = mean(sl.map((x) => x.bright));
    s.bass = mean(sl.map((x) => x.bass));
    s.tension = mean(sl.map((x) => x.tension));
    s.vec = meanVec(sl.map((x) => x.vec));
    s.hit = drops.some((d) => d.bar === s.bar0);
    s.rise = sl.length >= 2 ? mean(sl.slice(h).map((x) => x.tension)) - mean(sl.slice(0, h).map((x) => x.tension)) : 0;
    return s;
  };
  secs.forEach(measure);
  // a bar or two that sound like a neighbour belong to it; a real stop (much quieter) stays
  for (let i = secs.length - 1; i >= 0 && secs.length > 1; i--) {
    const s = secs[i], a = secs[i - 1], b = secs[i + 1];
    if (s.bar1 - s.bar0 >= 4 || (!a && b.hit) || (s.hit && (!b || b.hit)) || (a && b && Math.min(a.energy, b.energy) - s.energy > 0.2)) continue;
    const back = a && !s.hit && (!b || b.hit || dist(a.vec, s.vec) <= dist(b.vec, s.vec)); // (a crash on the first bar is still that part's first bar)
    if (back) { a.bar1 = s.bar1; measure(a); } else { b.bar0 = s.bar0; measure(b); }
    secs.splice(i, 1);
  }

  // (the loud end of a build is not the drop)
  const big = bigOnes(secs, n).map((x, i) => x && !(secs[i + 1]?.hit && secs[i].rise > 0.05 && secs[i].bass < secs[i + 1].bass - 0.15));
  // a big moment the drop detector didn't call can have a build before it too
  for (let i = secs.length - 1; i > 0; i--) {
    const a = secs[i - 1], len = a.bar1 - a.bar0;
    if (!big[i] || big[i - 1] || len < 12) continue;
    const k = buildBefore(bars, a.bar1, a.bar0 + 4);
    if (!k) continue;
    const b = measure({ bar0: a.bar1 - k, bar1: a.bar1 });
    a.bar1 -= k;
    measure(a);
    secs.splice(i, 0, b);
    big.splice(i, 0, false);
  }
  const loudest = Math.max(...secs.map((s) => s.energy));
  secs.forEach((s, i) => {
    const prev = secs[i - 1], next = secs[i + 1], len = s.bar1 - s.bar0;
    if (big[i]) s.kind = 'drop';
    else if (next && big[i + 1] && s.rise > 0.05 && s.tension > 0.3 && len <= 16) s.kind = 'build';
    else if (i === 0) s.kind = 'intro';
    else if (!next && s.energy < prev.energy - 0.05 && (len <= 8 || s.energy < 0.6 * loudest)) s.kind = 'outro'; // it winds down; a long last part with a beat doesn't
    else if (s.energy < 0.7 * loudest && s.bass < 0.5 && prev.energy - s.energy > 0.1) s.kind = 'break'; // it comes down from something, and the bass is gone
    else s.kind = 'verse';
  });
  // a part that runs on past a cut is still the same part (unless it turns into
  // something that sounds clearly different: that's a new one)
  for (let i = secs.length - 1; i > 0; i--) {
    const a = secs[i - 1], b = secs[i];
    if (a.kind !== b.kind || b.hit || a.kind === 'build' || b.bar1 - a.bar0 > LONGEST || dist(a.vec, b.vec) >= SAME_DROP * 0.7) continue;
    a.bar1 = b.bar1;
    measure(a);
    secs.splice(i, 1);
  }
  // repeats: sections that sound alike (the chorus coming back) share a group
  const groups = [];
  for (const s of secs) {
    let g = groups.findIndex((x) => x.kind === s.kind && dist(x.vec, s.vec) < 0.12);
    if (g < 0) { g = groups.length; groups.push({ kind: s.kind, vec: s.vec, n: 0 }); }
    s.group = g;
    s.repeat = groups[g].n++;
  }

  const count = {};
  const total = {};
  for (const s of secs) total[s.kind] = (total[s.kind] || 0) + 1;
  const r3 = (v) => Math.round(v * 1000) / 1000;
  return secs.map((s, i) => {
    count[s.kind] = (count[s.kind] || 0) + 1;
    const name = SECTION_NAMES[s.kind] + (total[s.kind] > 1 ? ` ${count[s.kind]}` : '');
    const t = bars[s.bar0].t;
    const end = i + 1 < secs.length ? bars[secs[i + 1].bar0].t : duration;
    return { t, end, bar0: s.bar0, bar1: s.bar1, kind: s.kind, name, energy: r3(s.energy), bright: r3(s.bright), tension: r3(s.tension),
      mood: moodOf(s.energy, s.bright), group: s.group, repeat: s.repeat, hit: s.hit };
  });
}

// ---- the song map (5b): the user's corrections on top of the analysis ----

/**
 * A song map: { song: { name, duration }, edits: [{ t, kind?, mood? }] }.
 * Saved with the show. `song` ties it to the loaded track (a different song
 * ignores it); each edit finds its section by start time, so it survives a
 * re-analysis that lands the same cuts.
 */
export function normalizeSongMap(m) {
  if (!m || typeof m !== 'object' || !Array.isArray(m.edits)) return null;
  const edits = m.edits
    .filter((e) => e && Number.isFinite(e.t) && e.t >= 0)
    .map((e) => {
      const out = { t: Math.round(e.t * 1000) / 1000 };
      if (SECTION_NAMES[e.kind]) out.kind = e.kind;
      if (MOOD_NAMES[e.mood]) out.mood = e.mood;
      return out;
    })
    .filter((e) => e.kind || e.mood);
  const song = m.song && typeof m.song === 'object'
    ? { name: String(m.song.name || ''), duration: Number.isFinite(m.song.duration) ? Math.round(m.song.duration * 100) / 100 : 0 }
    : null;
  return edits.length ? { song, edits } : null;
}

/** Does this map belong to the song (same name and length to 0.1 s)? */
export function songMapFits(map, name, duration) {
  return !!map?.song && map.song.name === name && Math.abs(map.song.duration - duration) < 0.1;
}

/** The edit for the section starting at t (within half a bar), if any. */
export function editAt(map, t, barLen) {
  return map?.edits.find((e) => Math.abs(e.t - t) < barLen / 2) || null;
}

/**
 * The analysis with the map applied: kinds and moods replaced, then names,
 * drop hits and repeat groups worked out again. Edited sections are flagged
 * `edited`, and a mood the user picked `moodSet` (it beats the overall Mood).
 * Pure: `an` is not changed.
 */
export function applySongMap(an, map) {
  if (!map?.edits?.length) return an;
  const secs = an.sections.map((s) => {
    const e = editAt(map, s.t, an.barLen);
    if (!e) return { ...s };
    const out = { ...s, edited: true, auto: { kind: s.kind, mood: s.mood } };
    if (e.kind && e.kind !== s.kind) {
      out.kind = e.kind;
      out.group = `edit-${e.kind}`; // relabelled sections of one kind share their looks
      out.repeat = 0;
    }
    if (e.mood) { out.mood = e.mood; out.moodSet = true; }
    return out;
  });
  // a drop now "hits" when it starts one (not when it continues the drop before it)
  secs.forEach((s, i) => {
    if (s.kind !== s.auto?.kind) s.hit = s.kind === 'drop' && secs[i - 1]?.kind !== 'drop';
  });
  // repeat counts within each relabelled group
  const seen = {};
  for (const s of secs) if (typeof s.group === 'string') s.repeat = (seen[s.group] = (seen[s.group] ?? -1) + 1);
  const total = {}, count = {};
  for (const s of secs) total[s.kind] = (total[s.kind] || 0) + 1;
  for (const s of secs) {
    count[s.kind] = (count[s.kind] || 0) + 1;
    s.name = SECTION_NAMES[s.kind] + (total[s.kind] > 1 ? ` ${count[s.kind]}` : '');
  }
  return { ...an, sections: secs };
}
