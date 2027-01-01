// Live Auto's rays (Style "From the middle") for music it has never heard: a
// microphone, a DJ.
//
// It can't know what comes next, but most music tells: what sounded at this moment of
// the last bars will sound again. So it listens for hits, remembers at which sixteenth
// of the bar they come (RiffEar), and throws the light on those: right on the beat, not
// a moment late, and the same moment always the same way, as in a written show
// (burst.js, whose gestures these are). Until it knows the riff, and when there is none,
// it answers every hit as it hears it.
//
// Quiet: two slow stars and a throw now and then. In the middle: a bed that melts from
// one shape into the next, the riff thrown on top. Full power: hit by hit, black in
// between. (How much is going on: director.js LiveDirector, tier.)
//
// Its clips are ordinary ones, with their colours worked out, on the four tracks of
// core/rigs.js RAY_GROUPS; they begin and end in `clock` time. Pure logic, Node-testable.

import { hands, choose, moments, path, gestureBags, WAYS, DENSITY } from './burst.js';

const SLOTS = 16;          // sixteenths of a bar
const CLEAR = 0.42;        // how surely the strongest moments must come back before it counts on them
const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const hit = (slot, kind, w) => ({ bar: 0, slot: slot * 3, kind, w }); // (burst.js counts 12 slots to a beat)
/** Nothing to hear: a plain beat. */
const PLAIN_BEAT = [hit(0, 'kick', 1), hit(4, 'snare', 0.9), hit(8, 'kick', 0.8), hit(10, 'note', 0.5), hit(12, 'snare', 1)];

/** How suddenly one band gets louder, against its own strongest jumps of the last seconds: 0..1. */
class Rise {
  constructor() { this.slow = 0; this.top = 0; this.now = 0; }
  hear(v, dt) {
    const x = v ** 4, up = Math.max(0, x - this.slow); // (a jump counts for more when it is loud)
    this.slow += (x - this.slow) * (1 - Math.exp(-dt / 0.08));
    this.top = Math.max(up, 0.015, this.top * Math.exp(-dt / 5));
    this.now = up / this.top;
  }
}

/** Hears hits and learns the riff: at which sixteenths of the bar they come back. */
export class RiffEar {
  constructor() {
    this.low = new Rise(); this.mid = new Rise(); this.high = new Rise();
    this.bar = Array.from({ length: SLOTS }, () => ({ kick: 0, snare: 0, w: 0 }));
    this._slot = -1;
    this._max = { kick: 0, snare: 0, w: 0 };
    this._armed = true;
  }

  /** bands: { bass, mid, high } (0..1); beat: the beat counted so far. Returns the hit that comes right now, or null: { kick, snare } 0..1. */
  hear(bands, beat, dt) {
    this.low.hear(bands.bass, dt); this.mid.hear(bands.mid, dt); this.high.hear(bands.high, dt);
    const now = { kick: this.low.now, snare: Math.sqrt(this.mid.now * this.high.now) };
    now.w = Math.max(now.kick, now.snare, 0.75 * this.mid.now, 0.6 * this.high.now);
    const slot = ((Math.round(beat * 4) % SLOTS) + SLOTS) % SLOTS;
    if (slot !== this._slot) {
      const m = this.bar[this._slot];
      if (m) for (const k in m) m[k] += (this._max[k] - m[k]) * 0.35;
      this._slot = slot;
      this._max = { kick: 0, snare: 0, w: 0 };
    }
    for (const k in now) this._max[k] = Math.max(this._max[k], now[k]);
    if (now.w < 0.25) this._armed = true;
    if (!this._armed || now.w < 0.55) return null;
    this._armed = false;
    return { kick: now.kick, snare: now.snare };
  }

  /** The riff as burst.js reads one, or null while there is none to count on. */
  riff() {
    const m = this.bar, at = (k) => m[(k + SLOTS) % SLOTS].w;
    const hits = m.map((x, k) => ({ x, k })).filter(({ x, k }) => x.w > 0.3 && x.w >= at(k - 1) && x.w > at(k + 1))
      .map(({ x, k }) => hit(k, x.snare > 0.38 && x.snare > 0.75 * x.kick ? 'snare' : x.kick > 0.4 ? 'kick' : 'note', x.w));
    const best = hits.map((h) => h.w).sort((a, b) => b - a).slice(0, 3);
    return best.length === 3 && best.reduce((a, b) => a + b) / 3 > CLEAR ? hits : null;
  }
}

// what a verse lies on, one after the other: [pattern, size, flow of its own (none: it is turned)]
const BEDS = [['carousel', 1, 1], ['beam-star', 1], ['ellipses', 0.8, 1], ['clover', 1.5], ['infinity', 1, 1], ['propeller', 1.7], ['helix', 1, 0.5], ['hourglass', 1.9]];

export class LiveRays {
  /** rand: chance (director.js rng). */
  constructor(rand) {
    this.rand = rand;
    this.ear = new RiffEar();
    this.voice = [null, null, null, null]; // the clip on each track
    this._beat = null;
    this._last = -9;    // when it threw something last (clock)…
    this._star = -9;    // …and all of it at once
    this._turn = 0;     // whose turn it is
    this._tier = -1;
    this._bars = 0;     // bars since it was last like this
    this._bar = null;
    this._phrase = null;
    this._bags = gestureBags((list) => list[Math.floor(this.rand() * list.length)]);
  }

  /**
   * One frame. bands: the levels now, or null (nothing to hear: it plays on the beat);
   * beat: the beat counted so far, beatLen: seconds; tier: 0 quiet, 1 the middle, 2 full
   * power; clock: seconds; colours: four of them, [r, g, b] (0 and 1 carry it, a hit starts
   * in 2, 3 answers); intensity: as in Auto's settings; voices: how many groups of lasers.
   */
  update({ bands, beat, beatLen, tier, clock, dt, colours, intensity = 'balanced', voices = 1 }) {
    const heard = bands ? this.ear.hear(bands, beat, dt) : null, t = clock, pick = (list) => list[Math.floor(this.rand() * list.length)];
    const [a, b, c, d] = colours, set = { a, b, c, d }, half = { a: b, b: a, c, d };
    const put = (lane, pattern, t0, t1, o) => {
      const len = Math.max(0.07, t1 - t0);
      this.voice[+lane[1]] = { id: `auto-${lane}`, kind: 'laser', pattern, start: t0, duration: len, lane: -1, track: null, colorRef: null, moves: o.moves || {}, ...(o.fadeIn ? { fadeIn: o.fadeIn * len } : {}), ...(o.fadeOut ? { fadeOut: o.fadeOut * len } : {}),
        params: { size: o.size ?? 1, rotX: 0, rotY: 0, rotZ: o.rot ?? 0, posX: 0, posY: 0, color: o.colour[0], brightness: o.bright ?? 1, trail: o.trail ?? 0, points: 1, scan: 1, flow: o.flow ?? 0 },
        mix: { colors: o.colour }, anim: o.anim || {} };
    };
    const mix = (s, keys) => [...keys].map((k) => s[k]), { star, GESTURES, play } = hands({ put, mix, voices, beatLen });
    const last = this._beat ?? beat, bar = Math.floor(beat / 4);
    this._beat = beat;

    // ---- a change of tier: full power starts with every laser at once, and the bed goes dark for it
    if (tier !== this._tier) {
      const more = tier === 2 && this._tier >= 0;
      this._tier = tier; this._bars = 0; this._phrase = null; this._plan = null;
      if (tier === 2) this.voice = [null, null, null, null];
      if (more) { star(t, Math.min(beatLen * 2, 1.4), set, 0, true); this._last = t + beatLen; }
    }
    if (bar !== this._bar) { if (this._bar != null) this._bars++; this._bar = bar; this._plan = null; }

    // ---- the bed: two stars against each other, or one shape melting into the next every other bar
    const phrase = Math.floor(this._bars / (tier ? 2 : 8));
    if (tier < 2 && phrase !== this._phrase) {
      const first = this._phrase == null, long = beatLen * (tier ? 8 : 32), melt = Math.min(tier ? 0.9 : 3, long / 4), k = phrase % 2, [pattern, size, slow] = tier ? BEDS[phrase % BEDS.length] : k ? ['carousel', 1, 1] : ['beam-star', 1];
      this._phrase = phrase;
      put(`v${k}`, pattern, t, t + long + melt, { size, flow: slow ?? 0.5, bright: tier ? 0.42 : 0.34, trail: 0.6, moves: slow ? {} : { spin: { amount: 1, every: 32, dir: k ? -1 : 1 } }, colour: mix(set, k ? 'bd' : 'ab'), fadeIn: (first ? 0.6 : melt) / (long + melt), fadeOut: melt / (long + melt) });
      if (!tier && voices > 1 && first) put(`v${1 - k}`, 'propeller', t, t + long + melt, { size: 0.28, bright: 0.4, trail: 0.6, moves: { spin: { amount: 1, every: 16, dir: -1 } }, colour: mix(set, 'ac'), fadeIn: 0.1, fadeOut: 0.2 });
    }

    // ---- what the riff asks for in this bar
    const density = DENSITY[intensity] ?? 1, known = bands ? this.ear.riff() : PLAIN_BEAT;
    if (known && !this._plan) {
      const R = { loop: 1, hits: known, beatOf: (h) => h.slot / 12 }, new4 = this._bars % 4 === 0 || !this._steps;
      if (tier === 2) {
        const M = moments(R, { barLen: beatLen * 4, intensity });
        // the same moments get the same gestures for four bars (what the riff has gained since then: something new)
        const way = path(M, { beats: 4, beatOf: R.beatOf, beatLen, pick, bags: this._bags }), was = new4 ? new Map() : this._steps;
        this._steps = new Map(M.plan.map((h, i) => [h.slot, was.get(h.slot)?.gesture === 'star' === (way[i].gesture === 'star') && was.has(h.slot) ? was.get(h.slot) : way[i]]));
        this._plan = M.plan;
      } else this._plan = choose(known, R.beatOf, tier ? 0.6 : 3.5, tier ? Math.max(1, Math.round(3.2 * density)) : this._bars % 2 ? 0 : 1, 4);
    }

    // ---- the moments that came since the last frame, or, without a riff, the hit it hears
    const due = [];
    if (known) for (const h of this._plan) { const at = bar * 4 + h.slot / 12; if (at > last && at <= beat && beat - last < 1) due.push(h); }
    else if (heard && t - this._last > (tier ? 0.45 * beatLen : 3.5 * beatLen) / (tier ? Math.sqrt(density) : 1)) due.push({ slot: Math.round((beat % 4) * 12), kind: heard.snare > 0.5 && heard.snare > 0.7 * heard.kick ? 'snare' : heard.kick > 0.5 ? 'kick' : 'note', w: 1, loose: true });
    else if (tier === 2 && t - this._last > Math.max(1.2, 2 * beatLen)) due.push({ slot: 0, kind: 'note', w: 0.5, loose: true }); // (never dark for long at full power)
    for (const h of due) {
      const next = known && this._plan.length ? this._plan.map((x) => (x.slot - h.slot + 48) % 48 || 48).reduce((x, y) => Math.min(x, y)) / 12 : tier === 2 ? 1 : 2, room = next * beatLen, side = 2 + (this._turn++ % 2);
      const phrase4 = Math.floor(this._bars / 2) % 4, turned = Math.floor(this._bars / 4) % 2 === 1, look = turned ? half : set;
      if (tier === 0) play(`v${side}`, t, 3.2, { rot: this._turn % 2 ? 0 : Math.PI, size: this._turn % 3 ? 0.8 : 1.6, pattern: this._turn % 3 ? 'wings' : 'runners', trail: 0.7 }, mix(set, this._turn % 2 ? 'db' : 'ba'), 0.85);
      else if (tier === 1) {
        // the melody: up, from below, up, to the sides; then a hand that passes over it; …
        const n = Math.max(1, this._plan?.length || 3) * 2, i = this._bars % 2 ? Math.floor(n / 2) + (this._plan?.indexOf(h) ?? 0) : Math.max(0, this._plan?.indexOf(h) ?? 0);
        const w = WAYS[Math.floor(this._bars / 8) % WAYS.length](phrase4, i, n), len = clamp(room * 2, 0.6, phrase4 % 2 ? 2.2 : 1.5);
        play(`v${side}`, t, len, w, mix(set, [['cb', 'dc'], ['db', 'ca']][phrase4 % 2][this._turn % 2]), 1);
      } else if (t >= this._last - 0.05 || h.kind === 'snare') {
        const step = h.loose ? null : this._steps?.get(h.slot), flip = (x) => (turned ? -x : x);
        if (step ? step.gesture === 'star' && step.loud : h.kind === 'snare' && t - this._star > beatLen * 0.9) star(t, Math.min(room * 0.98, beatLen * 1.1, 0.75), look, Math.floor(this._bars / 4) + 2 * (h.slot > 24 ? 1 : 0));
        else {
          const g = step && step.gesture !== 'star' ? step : { gesture: h.kind === 'kick' ? 'bow' : 'swoosh', from: this._turn % 4 < 2 ? 0 : Math.PI, to: 0, dir: this._turn % 2 ? 1 : -1, side };
          GESTURES[g.gesture](t, Math.min(room, beatLen * 2.2), { set: look, side: g.side, from: flip(g.from), to: flip(g.to), dir: flip(g.dir) });
          if (g.mate && voices > 2 && intensity !== 'calm') GESTURES[g.mate === 'under' ? 'row' : 'swoosh'](t, Math.min(room, beatLen), { set: { ...look, b: look.d, c: look.a, d: look.b }, side: this._turn % 2, from: g.from > 0.01 ? g.from - Math.PI : g.from + Math.PI, to: 0, dir: g.dir });
        }
        if (h.kind === 'snare') this._star = t;
      }
      this._last = t;
    }
  }

  /** The clip track k shows now, or null. */
  at(k, clock) { const c = this.voice[k]; return c && clock >= c.start && clock < c.start + c.duration ? c : null; }
}
