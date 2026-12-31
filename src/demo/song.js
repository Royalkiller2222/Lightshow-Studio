// The demo show's song, composed here in code: about 75 seconds of house in
// A minor with everything a laser show wants to answer to — an intro, a groove,
// two builds with a riser and a moment of silence, two drops, and a break with
// bells calling from the left and answering from the right.
//
// Written as code so there's no sound file in the app (and nobody's copyright),
// and so tests have a song whose tempo, beats and sections are known exactly.
// Pure: works in Node; a couple of seconds to make. render() does it in slices so
// the window stays alive meanwhile.

export const BPM = 126;
/** What happens when, in bars: [name, first bar, number of bars]. */
export const PARTS = [
  ['Intro', 0, 4], ['Groove', 4, 4], ['Build', 8, 4], ['Drop', 12, 8],
  ['Break', 20, 4], ['Build', 24, 4], ['Drop', 28, 8], ['Outro', 36, 4],
];
const BARS = 40, TAIL = 1.6; // seconds of echo after the last bar
export const SONG_NAME = 'Demo song';

const TAU = Math.PI * 2;
const beat = 60 / BPM, bar = beat * 4, step = beat / 4;
export const DURATION = BARS * bar + TAIL;

const hz = (n) => 440 * 2 ** ((n - 69) / 12); // MIDI note -> Hz
// Am – F – C – G, one bar each
const CHORDS = [[57, 60, 64], [53, 57, 60], [55, 60, 64], [55, 59, 62]];
const ROOTS = [33, 29, 36, 31];
const ARP = [0, 1, 2, 3, 2, 1, 3, 2, 0, 2, 1, 3, 2, 3, 1, 2]; // chord tones, by sixteenth (3 = the root an octave up)
// the drop's melody, by eighth note (0 = hold on / rest)
const LEAD = [
  [76, 0, 76, 74, 72, 0, 69, 0], [72, 0, 72, 74, 72, 0, 69, 67],
  [67, 0, 72, 0, 76, 0, 74, 72], [74, 0, 71, 0, 67, 0, 71, 74],
];
const STAB = [1, 0, 0, 1, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 0, 0]; // where the chords hit in a drop, by sixteenth
/** The bells of the break: [beat of the break, note, side (−1 left, 1 right)]. */
export const BELLS = [[0, 81, -1], [2, 84, 1], [4, 88, -1], [6, 84, 1], [8, 83, -1], [10, 79, 1], [12, 84, -1], [14, 76, 1]];

/** Make the song at once: { sampleRate, left, right }. */
export function makeSong(sr = 44100) {
  const it = compose(sr);
  let r;
  do r = it.next(); while (!r.done);
  return r.value;
}

/** Make it bit by bit; a few milliseconds of work at a time. */
export async function render(sr = 44100, slice = 8) {
  const it = compose(sr);
  for (;;) {
    const t0 = performance.now();
    while (performance.now() - t0 < slice) { const r = it.next(); if (r.done) return r.value; }
    await new Promise((ok) => setTimeout(ok, 0));
  }
}

/** One voice after the other onto the mix; yields between notes. */
function* compose(sr) {
  const n = Math.ceil(DURATION * sr);
  const L = new Float32Array(n), R = new Float32Array(n);     // dry
  const EL = new Float32Array(n), ER = new Float32Array(n);   // goes to the echo and the room
  const at = (t) => Math.round(t * sr);
  let seed = 7;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return (seed / 2147483647) * 2 - 1; }; // the same noise every time
  const part = (b) => PARTS.findLast(([, from]) => b >= from)[0];

  // when the kick plays: it also makes everything else duck
  const kicks = [];
  for (let b = 0; b < BARS; b++) {
    const p = part(b), into = b - PARTS.findLast(([, from]) => b >= from)[1];
    for (let q = 0; q < 4; q++) {
      const on = p === 'Groove' || p === 'Drop' || (p === 'Outro' && into < 3) || (p === 'Build' && into < 2);
      if (on) kicks.push(b * bar + q * beat);
    }
  }
  yield;
  const duck = new Float32Array(n).fill(1);
  yield;
  for (const t of kicks) { const i0 = at(t), len = at(beat); for (let i = 0; i < len && i0 + i < n; i++) duck[i0 + i] = 1 - 0.78 * Math.exp((-i / sr) * 11); }

  // ---- drums
  const add = (i, v, pan = 0) => { if (i < n) { L[i] += v * (1 - Math.max(0, pan)); R[i] += v * (1 + Math.min(0, pan)); } };
  for (const t of kicks) {
    const i0 = at(t), len = at(0.42), g = { Groove: 0.62, Build: 0.55, Outro: 0.55 }[part(Math.floor(t / bar + 1e-6))] ?? 1; // (held back before the drop)
    let ph = 0;
    for (let i = 0; i < len; i++) { const s = i / sr; ph += (TAU * (46 + 140 * Math.exp(-s * 32))) / sr; add(i0 + i, g * (Math.tanh(1.7 * Math.sin(ph) * Math.exp(-s * 7)) * 0.62 + (s < 0.004 ? rnd() * 0.22 : 0))); }
  }
  yield;
  /** Run fn(i) over the whole song, in pieces. */
  const all = function* (fn, from = 0) { for (let i = from; i < n; i++) { fn(i); if (i % 150000 === 0) yield; } };
  /** Noise through two one-pole filters: between lo and hi Hz. */
  const noise = (t, secs, { gain, fall, lo, hi, pan = 0, send = 0, rise = 0 }) => {
    const i0 = at(t), len = at(secs), kh = 1 - Math.exp((-TAU * hi) / sr), kl = 1 - Math.exp((-TAU * lo) / sr);
    let a = 0, b = 0;
    for (let i = 0; i < len && i0 + i < n; i++) {
      const s = i / sr;
      a += kh * (rnd() - a); b += kl * (a - b);
      const v = (a - b) * gain * (rise ? (s / secs) ** rise : Math.exp(-s * fall));
      add(i0 + i, v, pan);
      if (send) { EL[i0 + i] += v * send; ER[i0 + i] += v * send; }
    }
  };
  for (let b = 0; b < BARS; b++) {
    const [p, from] = PARTS.findLast(([, f]) => b >= f), into = b - from, t = b * bar;
    const beats = p === 'Groove' || p === 'Drop' || (p === 'Outro' && into < 2);
    if (beats && (p !== 'Groove' || into >= 2)) for (const q of [1, 3]) { for (const d of [0, 0.011, 0.023]) noise(t + q * beat + d, 0.02, { gain: 0.75, fall: 120, lo: 900, hi: 5200 }); noise(t + q * beat + 0.03, 0.22, { gain: 0.7, fall: 20, lo: 1000, hi: 5000, send: 0.25 }); }
    for (let k = 0; k < 16; k++) {
      const off = k % 4 === 2;
      if (beats || (p === 'Intro' && into >= 2) || (p === 'Build' && into < 3)) {
        if (off) noise(t + k * step, 0.16, { gain: p === 'Drop' ? 0.5 : 0.32, fall: 22, lo: 7000, hi: 15000 });
        else if (p === 'Drop') noise(t + k * step, 0.05, { gain: k % 2 ? 0.16 : 0.24, fall: 75, lo: 8000, hi: 16000, pan: k % 4 === 1 ? -0.4 : 0.4 });
      }
    }
    if (p === 'Build') { // a snare roll that doubles its speed, stopping a beat before the drop
      const every = [2, 2, 1, 0.5][into] * beat / 2;
      for (let x = 0; x < bar - (into === 3 ? beat : 0) - 1e-6; x += every) {
        const up = (into + x / bar) / 4, i0 = at(t + x);
        noise(t + x, 0.12, { gain: 0.24 + 0.5 * up, fall: 30, lo: 1200, hi: 7000, send: 0.12 });
        for (let i = 0; i < at(0.09); i++) add(i0 + i, 0.2 * (0.4 + up) * Math.sin((TAU * 190 * i) / sr) * Math.exp((-i / sr) * 34));
      }
    }
    if ((p === 'Drop' || p === 'Break' || p === 'Outro') && into === 0) noise(t, 3.2, { gain: 0.6, fall: 1.5, lo: 3500, hi: 14000, send: 0.4 }); // crash
    yield;
  }

  // ---- risers: filtered noise and a tone, both climbing for the whole build
  for (const [name, from] of PARTS) {
    if (name !== 'Build') continue;
    const i0 = at(from * bar), len = at(4 * bar - beat);
    let lp = 0, bp = 0, ph = 0;
    for (let i = 0; i < len; i++) {
      if (i % 50000 === 0) yield;
      const u = i / len, f = 2 * Math.sin((Math.PI * Math.min(9000, 260 * 34 ** u)) / sr);
      lp += f * bp; bp += f * (rnd() - lp - 0.35 * bp); // state-variable band-pass
      ph += (TAU * 170 * 9 ** u) / sr;
      const v = bp * 0.13 * u ** 1.6 + Math.sin(ph) * 0.05 * u ** 1.5;
      L[i0 + i] += v; R[i0 + i] += v; EL[i0 + i] += v * 0.3; ER[i0 + i] += v * 0.3;
    }
    yield;
  }

  // ---- everything with a pitch: band-limited saws through a low-pass
  const saw = (ph, d) => { let v = 2 * ph - 1; if (ph < d) { const x = ph / d; v -= x + x - x * x - 1; } else if (ph > 1 - d) { const x = (ph - 1) / d; v -= x * x + x + x + 1; } return v; };
  /**
   * One note. saws: how many, spread out by `wide` (cents and stereo); cut:
   * low-pass from cut[0] to cut[1] Hz, falling at rate cut[2]; up / down: attack
   * and release in seconds; send: how much goes to the echo; pump: ducks under the kick.
   */
  const note = function* (t, secs, midi, { gain, saws = 1, wide = 0, cut, up = 0.004, down = 0.05, fall = 0, send = 0, pump = true, pan = 0 }) {
    const i0 = at(t), len = Math.min(n - i0, at(secs + down)), hold = secs;
    const ph = new Float64Array(saws), d = new Float64Array(saws), pl = new Float64Array(saws), pr = new Float64Array(saws);
    for (let k = 0; k < saws; k++) { const x = saws > 1 ? (k / (saws - 1)) * 2 - 1 : 0; ph[k] = (k * 0.37 + midi * 0.13) % 1; d[k] = (hz(midi) * 2 ** ((x * wide) / 1200)) / sr; pl[k] = 1 - Math.max(0, x * 0.7 + pan); pr[k] = 1 + Math.min(0, x * 0.7 + pan); }
    let l1 = 0, l2 = 0, r1 = 0, r2 = 0;
    const g = gain / Math.sqrt(saws);
    // the slow things — how loud, how open the filter — are worked out every 16 samples, and joined up
    const level = (s) => g * Math.min(1, s / up) * (s > hold ? Math.max(0, 1 - (s - hold) / down) : 1) * (fall ? Math.exp(-s * fall) : 1);
    let e0 = level(0);
    for (let from = 0; from < len; from += 16) {
      const to = Math.min(len, from + 16), e1 = level((from + 16) / sr), k = 1 - Math.exp((-TAU * (cut[1] + (cut[0] - cut[1]) * Math.exp((-(from + 8) / sr) * (cut[2] || 0)))) / sr);
      for (let i = from; i < to; i++) {
        let a = 0, b = 0;
        for (let v = 0; v < saws; v++) { let p = ph[v] + d[v]; if (p >= 1) p -= 1; ph[v] = p; const x = saw(p, d[v]); a += x * pl[v]; b += x * pr[v]; }
        l1 += k * (a - l1); l2 += k * (l1 - l2); r1 += k * (b - r1); r2 += k * (r1 - r2);
        const e = (e0 + ((e1 - e0) * (i - from)) / 16) * (pump ? duck[i0 + i] : 1), x = l2 * e, y = r2 * e;
        L[i0 + i] += x; R[i0 + i] += y;
        if (send) { EL[i0 + i] += x * send; ER[i0 + i] += y * send; }
      }
      e0 = e1;
      if (from % 24000 < 16) yield;
    }
    yield;
  };
  for (let b = 0; b < BARS; b++) {
    const [p, from] = PARTS.findLast(([, f]) => b >= f), into = b - from, t = b * bar, c = b % 4;
    // the pad: dark in the intro, opening through a build, wide in the break
    const open = { Intro: 500 + 350 * into, Groove: 900, Build: 900 * 1.75 ** into, Drop: 0, Break: 1900, Outro: 1300 - 300 * into }[p];
    if (open) for (const m of CHORDS[c]) yield* note(t, bar - 0.05 - (p === 'Build' && into === 3 ? beat : 0), m, { gain: p === 'Break' ? 0.115 : 0.085, saws: 5, wide: 16, cut: [open, open], up: 0.25, down: 0.35, send: 0.3 });
    yield;
    // bass: between the kicks; under a drop it runs in sixteenths
    if (p === 'Groove' || p === 'Drop' || (p === 'Outro' && into < 3)) {
      for (let k = 0; k < 16; k++) if (p === 'Drop' ? k % 4 !== 0 : k % 4 === 2) yield* note(t + k * step, step * 0.8, ROOTS[c] + (p === 'Drop' && k % 8 === 7 ? 12 : 0), { gain: p === 'Drop' ? 0.46 : 0.26, saws: 2, wide: 7, cut: [p === 'Drop' ? 1300 : 700, 160, 16], down: 0.03 });
    }
    // the arpeggio
    if (p === 'Groove' || p === 'Intro' || (p === 'Build' && into < 3) || p === 'Outro') {
      const g = { Intro: 0.05 + 0.02 * into, Groove: 0.12, Build: 0.12, Outro: 0.1 - 0.025 * into }[p];
      for (let k = 0; k < 16; k++) { const tone = ARP[k], m = CHORDS[c][tone % 3] + 12 + (tone === 3 ? 12 : 0); yield* note(t + k * step, 0.09, m, { gain: g, saws: 2, wide: 9, cut: [3800, 500, 20], fall: 9, down: 0.05, send: 0.55, pan: k % 2 ? 0.35 : -0.35 }); }
    }
    yield;
    if (p === 'Drop') {
      for (let k = 0; k < 16; k++) if (STAB[k]) for (const m of CHORDS[c]) yield* note(t + k * step, step * 1.5, m + 12, { gain: 0.19, saws: 7, wide: 22, cut: [7000, 2600, 9], down: 0.09, send: 0.14 });
      yield;
      for (let k = 0; k < 8; k++) {
        const m = LEAD[c][k];
        if (!m) continue;
        const hold = LEAD[c][k + 1] === 0 ? 2 : 1;
        yield* note(t + k * beat / 2, (hold * beat) / 2 - 0.03, m, { gain: 0.17, saws: 3, wide: 11, cut: [6000, 3200, 6], down: 0.08, send: 0.35 });
        if (from === 28) yield* note(t + k * beat / 2, (hold * beat) / 2 - 0.03, m + 12, { gain: 0.08, saws: 3, wide: 14, cut: [8000, 5000, 6], down: 0.08, send: 0.35 }); // the second time an octave on top
      }
    }
    if (p === 'Break' && into === 0) {
      for (const [q, m, side] of BELLS) { // bells, hard left and hard right in turn
        const i0 = at(t + q * beat), f = hz(m), len = at(1.7);
        for (let i = 0; i < len && i0 + i < n; i++) { const s = i / sr, v = 0.3 * Math.sin(TAU * f * s + 2.2 * Math.exp(-s * 5) * Math.sin(TAU * f * 3.5 * s)) * Math.exp(-s * 2.8) * Math.min(1, s * 400); (side < 0 ? L : R)[i0 + i] += v; (side < 0 ? EL : ER)[i0 + i] += v * 0.22; }
      }
    }
    yield;
  }

  // ---- echo (three sixteenths, from side to side) and a small room
  const dl = at(step * 3);
  yield* all((i) => { EL[i] += ER[i - dl] * 0.34; ER[i] += EL[i - dl] * 0.3; }, dl);
  for (const [src, out, combs] of [[EL, L, [1557, 1617, 1491, 1422]], [ER, R, [1580, 1640, 1514, 1445]]]) {
    for (const c of combs) {
      const len = Math.round((c * sr) / 44100), buf = new Float32Array(len);
      let q = 0, lp = 0;
      for (let from = 0; from < n; from += 150000) {
        for (let i = from, to = Math.min(n, from + 150000); i < to; i++) { const y = buf[q]; lp += 0.45 * (y - lp); buf[q] = src[i] + lp * 0.8; if (++q === len) q = 0; out[i] += y * 0.11; }
        yield;
      }
    }
    yield* all((i) => { out[i] += src[i] * 0.5; });
  }

  // ---- master: quiet parts quiet, soft limit, a fade at the very end
  let peak = 0;
  yield* all((i) => { const f = Math.min(1, (n - i) / (sr * 1.4)); L[i] = Math.tanh(L[i] * 1.05) * f; R[i] = Math.tanh(R[i] * 1.05) * f; peak = Math.max(peak, Math.abs(L[i]), Math.abs(R[i])); });
  yield* all((i) => { L[i] *= 0.94 / peak; R[i] *= 0.94 / peak; });
  return { sampleRate: sr, left: L, right: R };
}
