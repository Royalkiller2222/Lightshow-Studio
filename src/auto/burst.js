// The other way Auto directs: every laser stands in one place, right in front of
// you, and all you see are rays from there to the edges of the picture, and figures
// on the wall behind you (Style "From the middle"; the lasers: core/rigs.js
// middleSpots, the patterns: "Rays" and "Figures of beams").
//
// There is no picture to look at in this style, only movement, so it isn't written
// section by section but note by note:
//
//   - It listens for the riff: which moments of a bar come back in every loop, and
//     what sounds there (analyze.js findNotes). Each gets a gesture, and the same
//     moment always the same one, so the light seems to play the song.
//   - A gesture is light that goes somewhere: a streak over an arch and back, two that
//     part on top and meet below, a throw that bursts open white-hot and glides to a
//     soft stop (moves.js Burst). It begins where the last one ended, and leaves a
//     trail. No figure comes again before the others have had their turn (bag).
//   - Never one colour alone: two or more in every figure, and other ones for each
//     group of lasers, all from the palette of the part (palettes.js, mode "mix").
//   - Quiet parts: one throw every phrase, another way each time, dark in between; or
//     two slow figures moving against each other. A verse: a bed that melts from one
//     figure into the next every other bar, and the melody thrown on top, one way for
//     four phrases, then the next (WAYS).
//   - A build is one star that turns faster and faster, gets company, and is pulled
//     into a single point on top; then darkness; and there the drop bursts open.
//   - A drop: one gesture for each sound and black in between. The snare is every
//     laser at once, always. Long notes open up into it. Only a real beat gets this:
//     a big moment without one flows like a verse, or the light would hit at nothing.
//   - With a sound that rises, two streaks climb until they meet; with one that falls
//     they sink. A sound on the left gets a throw to the left.
//   - When a part of the song comes back, its gestures do too, mirrored and with the
//     colours swapped.
//
// Pure logic like director.js, which prepares the song's moods and colours and hands
// them over (a and b carry a section, a hit starts in c, d answers). It writes four
// tracks, 'v0' and 'v1' for the bed and 'v2' and 'v3' for what is thrown on top; which
// lasers each is for: core/rigs.js RAY_GROUPS.

import { RAY_GROUPS } from '../core/rigs.js';

const SLOTS = 12;       // moments we tell apart in a beat: halves, triplets and sixteenths all fit
const SNARE = 0.42;     // how much of a snare a hit needs to be one
const BEAT = 0.6;       // a section with this much drums has a beat to hit; with less of it the light flows…
const RIFF = 0.55;      // …unless it is a big moment whose loud sounds come back this surely
const r3 = (v) => Math.round(v * 1000) / 1000;
const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const TURN = Math.PI * 2;
const SILENCE = 0.03;   // a section with less energy than this is a gap in the sound
const line = (a, b, ease = 'linear') => ({ ease, keys: [{ t: 0, v: r3(a) }, { t: 1, v: r3(b) }] });
const burst = { burst: { amount: 1 } };
export const DENSITY = { calm: 0.6, balanced: 1, wild: 1.6 }; // how many of the sounds get something
const CROWDED = 0.3;    // sweeps a second in one section: more than this is a melody

/**
 * The riff of a section: { loop (bars), hits: [{ bar, slot, kind: 'snare' | 'kick' |
 * 'note', w }] }, w: how strongly that moment stands out, 0..1; and where each one
 * really falls: times(hit) -> [{ t, bar (of the song), v }] once per loop.
 */
export function riff(an, sec) {
  const meter = an.meter || 4, wide = meter * SLOTS, n = sec.bar1 - sec.bar0, bars = an.bars;
  const start = (b) => bars[b]?.t ?? sec.end, len = (b) => Math.max(0.1, start(b + 1) - start(b) || an.barLen);
  const rows = Array.from({ length: n }, () => new Array(wide).fill(null));
  for (const note of an.notes || []) {
    if (note.t < sec.t - 0.06 || note.t >= sec.end - 0.06) continue;
    let b = sec.bar0;
    while (b + 1 < sec.bar1 && start(b + 1) <= note.t + 0.04) b++;
    let slot = Math.round(((note.t - start(b)) / len(b)) * wide), row = b - sec.bar0;
    if (slot >= wide) { slot -= wide; row++; }
    if (slot < 0 || !rows[row] || slot >= wide) continue;
    if (!rows[row][slot] || rows[row][slot].v < note.v) rows[row][slot] = note;
  }
  // how alike are bars `lag` apart?
  const soft = rows.map((r) => r.map((_, i) => Math.max(r[i]?.v ?? 0, 0.6 * (r[i - 1]?.v ?? 0), 0.6 * (r[i + 1]?.v ?? 0))));
  const like = (lag) => {
    let s = 0, c = 0;
    for (let i = lag; i < n; i++) { let x = 0, y = 0, z = 0; for (let k = 0; k < wide; k++) { x += soft[i][k] * soft[i - lag][k]; y += soft[i][k] ** 2; z += soft[i - lag][k] ** 2; } if (y && z) { s += x / Math.sqrt(y * z); c++; } }
    return c ? s / c : 0;
  };
  let loop = Math.min(n, 1), best = -1;
  for (const [lag, price] of [[1, 0], [2, 0.03], [4, 0.07]]) if (n >= lag * 2 && like(lag) - price > best) { best = like(lag) - price; loop = lag; }

  // what comes back at the same moment, loop after loop
  const turns = Math.ceil(n / loop), mean = [];
  for (let k = 0; k < loop * wide; k++) {
    const m = { v: 0, kick: 0, snare: 0, tone: 0 };
    for (let q = 0; q < turns; q++) {
      const row = rows[q * loop + Math.floor(k / wide)];
      if (!row) continue;
      const at = k % wide, near = [row[at], row[at - 1], row[at + 1]];
      near.forEach((x, i) => { if (x) for (const p in m) m[p] = Math.max(m[p], 0); });
      const one = near.reduce((a, x, i) => (x && x.v * (i ? 0.75 : 1) > a.f ? { x, f: x.v * (i ? 0.75 : 1) } : a), { x: null, f: 0 });
      if (one.x) for (const p in m) m[p] += (p === 'v' ? one.f : one.x[p]) / turns;
    }
    mean.push(m);
  }
  const hits = mean.map((m, k) => ({ ...m, k })).filter((m, k) => m.v > 0.12 && m.v >= (mean[k - 1]?.v ?? 0) && m.v > (mean[k + 1]?.v ?? 0))
    .map((m) => ({ bar: Math.floor(m.k / wide), slot: m.k % wide, w: r3(m.v), kind: m.snare > SNARE && m.snare > 0.7 * m.kick ? 'snare' : m.kick > 0.45 && m.kick >= m.tone ? 'kick' : 'note', snare: m.snare }));
  const times = (h) => {
    const out = [];
    for (let q = 0; q < turns; q++) {
      const row = q * loop + h.bar, b = sec.bar0 + row;
      if (!rows[row]) break;
      const near = [0, -1, 1, -2, 2].map((d) => rows[row][h.slot + d]).find(Boolean);
      if (near) out.push({ t: near.t, bar: b, v: near.v });
      else if (h.w > 0.5) out.push({ t: start(b) + (h.slot / wide) * len(b), bar: b, v: h.w }); // (drowned out this once: it still counts)
    }
    return out;
  };
  return { loop, hits, times, beatOf: (h) => h.bar * meter + h.slot / SLOTS };
}

/** The strongest hits, at least `gap` beats apart, at most `most`: in the order they come. */
export function choose(hits, beatOf, gap, most, beats) {
  const out = [];
  for (const h of [...hits].sort((a, b) => b.w - a.w)) {
    if (out.length >= most) break;
    const b = beatOf(h);
    if (out.every((o) => { const d = Math.abs(beatOf(o) - b); return Math.min(d, beats - d) >= gap - 0.01; })) out.push(h);
  }
  return out.sort((a, b) => beatOf(a) - beatOf(b));
}

const UP = 0, DOWN = Math.PI, SIDE = Math.PI / 2;
const opposite = (a) => (a > 0.01 ? a - Math.PI : a + Math.PI);
/** The two tracks that take turns throwing. */
const OUTER = [2, 3];
const spin = (every, dir) => ({ spin: { amount: 1, every, dir } });
/** The light goes from one direction to another (both as rotations), fast, and stays there. */
const swishTo = (from, to) => ({ rot: to, moves: { swish: { amount: r3(Math.min(1, Math.abs(from - to) / Math.PI)), dir: from > to ? 1 : -1 } } });
/** Everything in the list comes once before anything comes again, and nothing twice in a row. */
const bag = (list, pick) => {
  let left = [], last = null;
  return () => { if (!left.length) left = list.filter((x) => x !== last); const x = pick(left); left.splice(left.indexOf(x), 1); last = x; return x; };
};
/** n steps of a turning figure, one for each moment it lights up. (A full turn is no turn: the angles stay small.) */
const steps = (n, from, by, turn = TURN) => ({ ease: 'step', keys: Array.from({ length: n }, (_, k) => ({ t: r3(k / n), v: r3((from + k * by) % turn) })) });

/**
 * What every laser at once can be: for each group of lasers [pattern, colours, how].
 * The first one is what a drop starts with: it bursts out of the point on top that the
 * build was pulled into.
 */
const BLAST = [['bow', 'cdb', { size: 1, moves: burst, fadeOut: 0.6 }], ['wedge', 'ba', { size: 1.5, moves: burst, fadeOut: 0.85 }], ['twinkle', 'abcd', { size: 1.2, flow: 4, turn: 8, fadeOut: 0.7 }], ['wings', 'dc', { size: 1.4, rot: DOWN, moves: burst, trail: 0.4, fadeOut: 0.7 }]];
// (they burst open, flicker or climb; hardly one of them turns: a figure that spins draws the same rings as
// every other. The first two are for one laser each, the others for a pair: those have few beams, or it is a fog.)
const STARS = [
  [['bow', 'cd', { moves: burst }], ['twinkle', 'da', { flow: 4 }], ['runners', 'bc', { size: 1.7, moves: burst, trail: 0.6 }], ['bow', 'ab', { rot: DOWN, moves: burst }]],            // arches from above and below
  [['columns', 'abc', { flow: 4, trail: 0.4 }], ['eye', 'ca', { moves: burst }], ['frame', 'bd', { size: 1.4, moves: burst }], ['beam-row', 'dc', { rot: DOWN, moves: burst, trail: 0.4 }]], // a window with an eye in it
  [['propeller', 'cdb', { size: 2, flicker: Math.PI / 3 }], ['clover', 'dc', { size: 2, flicker: Math.PI / 4 }], ['beam-row', 'ba', { rot: SIDE / 2, moves: burst, trail: 0.4 }], ['wings', 'ab', { moves: burst, trail: 0.4 }]], // triangle and square, flickering, and an X
  [['loops', 'bcda', { flow: 4, trail: 0.8 }], ['twinkle', 'ad', { flow: 4 }], ['bow', 'db', { moves: burst }], ['wings', 'cb', { rot: DOWN, size: 1.4, moves: burst, trail: 0.5 }]],     // coils
  [['small-rings', 'cbad', { flicker: 0.63 }], ['beam-star', 'ba', { size: 2, turn: -8, trail: 0.4 }], ['crosses', 'cd', { size: 1.2, moves: burst }], ['runners', 'ab', { rot: DOWN, size: 1.7, moves: burst, trail: 0.6 }]], // rings that jump round
  [['twinkle', 'cb', { flow: 4 }], ['helix', 'da', { flow: 4, trail: 0.4 }], ['beam-row', 'cd', { moves: burst, trail: 0.4 }], ['beam-row', 'bd', { rot: DOWN, moves: burst, trail: 0.4 }]], // a cloud between two rows
];

/**
 * What the lasers can do with one sound: { star(t, seconds, set, kind, first), GESTURES,
 * play(lane, t, seconds, way, colour, bright) }.
 * put(lane, pattern, t0, t1, o) makes the clip (o: size, bright, flow, rot, trail, moves,
 * anim, colour, fadeOut); mix(set, 'ab'): several colours of the set at once; voices: how
 * many groups of lasers there are.
 */
export function hands({ put, mix, voices, beatLen }) {
  const v = (track) => `v${track}`, top = (group) => v(RAY_GROUPS[voices].lastIndexOf(group)); // (a star covers everything: each group's uppermost track)
  const two = (set, side) => mix(set, side === 3 ? 'db' : 'cb'); // (whoever throws next has other colours)

  /** Every laser at once. kind: which of them; first: the one a drop starts with. */
  function star(t, d, set, kind, first = false) {
    const dir = kind % 2 ? 1 : -1, n = clamp(Math.round((d * 4) / beatLen), 1, 12); // (flicker: a sixteenth on, a sixteenth further on)
    (first ? BLAST : STARS[((kind % STARS.length) + STARS.length) % STARS.length]).slice(0, voices).forEach(([pattern, colours, { turn, flicker, moves, ...how }], i) => {
      put(top(i), pattern, t, t + d, { size: 1, fadeOut: 0.4, ...how, moves: { ...moves, ...(turn ? spin(Math.abs(turn), Math.sign(turn) * dir) : {}) }, ...(flicker ? { anim: { rotZ: steps(n, 0, flicker) } } : {}), colour: mix(set, colours) });
    });
  }

  /**
   * What a sound can look like: (t, room: seconds until the next one, { set, side: the
   * track whose turn it is, from: the direction the light is in, to: where it goes, dir }).
   */
  const GESTURES = {
    // from one place to another
    swish: (t, room, { set, side, from, to }) => put(v(side), 'beam-arch', t, t + clamp(room * 0.8, 0.12, 0.24), { size: 0.3, trail: 0.45, ...swishTo(from, to), colour: two(set, side), fadeOut: 0.3 }),
    swoosh: (t, room, { set, side, from, dir }) => put(v(side), 'swoosh', t, t + clamp(room * 0.92, 0.2, 0.62), { rot: from, trail: 0.4, colour: two(set, side), anim: { size: dir < 0 ? line(1.8, 0) : line(0.2, 2) } }),
    dash: (t, room, { set, side, from, dir }) => put(v(side), 'beam-row', t, t + clamp(room * 0.9, 0.14, 0.4), { size: 0.2, rot: from, trail: 0.55, colour: mix(set, side === 3 ? 'da' : 'dc'), anim: { posX: line(-0.75 * dir, 0.75 * dir, 'out') }, fadeOut: 0.3 }), // a short line that shoots across
    weave: (t, room, { set, side, from, dir }) => { // over the arch, back, and over again
      const n = Math.max(2, Math.round(room / Math.max(0.27, beatLen * 0.5)));
      put(v(side), 'swoosh', t, t + room * 0.96, { rot: from, trail: 0.4, colour: mix(set, side === 3 ? 'dcb' : 'cba'), anim: { size: { ease: 'linear', keys: Array.from({ length: n + 1 }, (_, k) => ({ t: r3(k / n), v: (k % 2 === 0) === dir > 0 ? 0 : 2 })) } } });
    },
    run: (t, room, { set, side, from }) => put(v(side), 'runners', t, t + Math.min(room * 0.97, beatLen * 2), { rot: from, trail: 0.55, colour: two(set, side), anim: { size: line(0.35, 2) } }), // parts here, meets on the other side
    blades: (t, room, { set, side, from, to }) => put(v(side), 'windmill', t, t + room * 0.95, { size: 0.4, ...swishTo(from, from + (to > from ? 1 : -1) * SIDE), colour: mix(set, 'ab'), fadeOut: 0.3 }),
    pendulum: (t, room, { set, side, from }) => put(v(side), 'wedge', t, t + room * 0.95, { size: 0.32, rot: from, trail: 0.3, moves: { swing: { amount: 1, every: 2 } }, colour: two(set, side), fadeOut: 0.1 }),
    // bursts open and glides
    fan: (t, room, { set, side, from }) => put(v(side), 'beam-arch', t, t + clamp(room * 1.1, 0.25, 0.9), { size: 1.1, rot: from, trail: 0.35, moves: { burst: { amount: 0.8 } }, colour: mix(set, side === 3 ? 'da' : 'dc'), fadeOut: 0.6 }),
    bow: (t, room, { set, side, from }) => put(v(side), 'bow', t, t + clamp(room * 1.05, 0.3, 1.1), { rot: from, moves: burst, colour: mix(set, side === 3 ? 'cd' : 'bc'), fadeOut: 0.55 }),
    wings: (t, room, { set, side, from }) => put(v(side), 'wings', t, t + clamp(room * 1.1, 0.25, 1), { size: 1.2, rot: from, trail: 0.45, moves: burst, colour: mix(set, side === 3 ? 'bd' : 'ca'), fadeOut: 0.55 }),
    row: (t, room, { set, side, from }) => put(v(side), 'beam-row', t, t + clamp(room, 0.25, 0.9), { rot: from, trail: 0.35, moves: burst, colour: mix(set, side === 3 ? 'da' : 'db'), fadeOut: 0.55 }),
    eye: (t, room, { set, side, from }) => put(v(side), 'eye', t, t + clamp(room, 0.25, 0.9), { rot: from ? SIDE : 0, moves: burst, colour: two(set, side), fadeOut: 0.55 }),
    frame: (t, room, { set, side, from }) => put(v(side), 'frame', t, t + clamp(room, 0.25, 0.9), { size: 1.3, rot: from ? SIDE / 2 : 0, moves: burst, colour: mix(set, 'bdca'), fadeOut: 0.55 }),
    crosses: (t, room, { set, side, dir }) => put(v(side), 'crosses', t, t + clamp(room, 0.25, 0.9), { size: 1.2, trail: 0.35, moves: { ...burst, swish: { amount: 0.2, dir } }, colour: mix(set, side === 3 ? 'da' : 'cb'), fadeOut: 0.5 }),
    petals: (t, room, { set, side, from }) => put(v(side), 'hourglass', t, t + clamp(room * 0.95, 0.25, 0.9), { rot: from + SIDE, trail: 0.4, colour: mix(set, side === 3 ? 'db' : 'bc'), anim: { size: { ease: 'smooth', keys: [{ t: 0, v: 0.1 }, { t: 0.45, v: 1.2 }, { t: 1, v: 0.05 }] } } }),
    // keeps moving for as long as the sound lasts
    climb: (t, room, { set, side, from }) => put(v(side), 'columns', t, t + Math.min(room * 0.97, beatLen * 2.5), { rot: from + DOWN, flow: 4, trail: 0.4, colour: mix(set, 'cbda'), anim: { size: line(0.15, 1, 'out') }, fadeOut: 0.25 }),
    loops: (t, room, { set, side, dir }) => put(v(side), 'loops', t, t + room * 0.97, { flow: 4 * dir, trail: 0.75, colour: mix(set, 'bcda'), fadeOut: 0.35 }),
    ribbon: (t, room, { set, side, from, dir }) => put(v(side), 'infinity', t, t + room * 0.97, { rot: from ? SIDE : 0, flow: 4 * dir, trail: 0.5, colour: mix(set, side === 3 ? 'dcb' : 'cba'), fadeOut: 0.3 }),
    twist: (t, room, { set, side, from, dir }) => put(v(side), 'helix', t, t + room * 0.97, { rot: from ? SIDE : 0, flow: 4 * dir, trail: 0.4, colour: two(set, side), fadeOut: 0.3 }),
    arrows: (t, room, { set, side, from }) => put(v(side), 'fountain', t, t + room * 0.95, { size: 0.9, flow: 4, rot: from, trail: 0.35, colour: mix(set, 'bcd') }),
    // flashes, turned a little further each time, black in between
    rings: (t, room, { set, side, dir }) => put(v(side), 'small-rings', t, t + room * 0.95, { colour: mix(set, 'bcda'), moves: { strobe: { amount: 1, every: 0.25 } }, anim: { rotZ: steps(clamp(Math.round((room * 4) / beatLen), 1, 12), 0, dir * 0.63) } }),
    blink: (t, room, { set, side, from, dir }) => put(v(side), side === 3 ? 'small-rings' : 'crosses', t, t + clamp(room * 0.6, 0.08, 0.16), { size: 1.1, rot: from + dir * 0.4, colour: mix(set, side === 3 ? 'dcab' : 'cb') }),
    stack: (t, room, { set, side, from }) => put(v(side), 'clover', t, t + Math.min(room * 0.95, beatLen * 2), { size: 0.3, rot: from + Math.PI / 4, colour: mix(set, 'cbda'), anim: { points: steps(4, 0.25, 0.25, 2), rotZ: steps(4, from + Math.PI / 4, Math.PI / 9) } }),
    // opens up into the next sound, or is pulled into a point for it
    open: (t, room, { set, side, from }) => put(v(side), 'wedge', t, t + room * 0.97, { rot: from, colour: two(set, side), anim: { size: line(0.06, 1.3, 'in'), brightness: line(0.4, 0.9) } }),
    close: (t, room, { set, side, to }) => put(v(side), 'wings', t, t + room * 0.97, { rot: to, trail: 0.4, colour: mix(set, side === 3 ? 'bd' : 'bc'), anim: { size: line(1.9, 0.02, 'in') } }),
    meet: (t, room, { set, side, to }) => put(v(side), 'runners', t, t + room * 0.98, { rot: to + DOWN, trail: 0.6, colour: two(set, side), anim: { size: { ease: 'linear', keys: [{ t: 0, v: 0.35 }, { t: 0.5, v: 0.85 }, { t: 1, v: 2 }] } } }), // (off with the sound, faster and faster)
  };

  /** One note of a melody, thrown the way `way` says (WAYS). */
  function play(lane, t, d, way, colour, bright) {
    const o = { rot: way.rot, bright, colour, trail: way.trail ?? 0.45, fadeOut: 0.6 };
    if (way.run) put(lane, 'swoosh', t, t + Math.min(d, 0.75), { ...o, fadeOut: 0, anim: { size: way.run < 0 ? line(1.8, 0) : line(0.2, 2) } });
    else put(lane, way.pattern || 'wings', t, t + d, { ...o, size: way.size, moves: burst });
  }

  return { star, GESTURES, play };
}

/**
 * Which moments of a riff a drop plays: { snares (never more than every other beat), loud:
 * the ones that get every laser (in a fast song, and in a calm show, only the strongest of
 * each bar), plan: all of them in order }. R: what riff() returns, or live Auto has learned.
 */
export function moments(R, { meter = 4, barLen, intensity = 'balanced' }) {
  const beats = R.loop * meter, apart = (x, y) => { const q = Math.abs(R.beatOf(x) - R.beatOf(y)); return Math.min(q, beats - q); };
  const snares = choose(R.hits.filter((h) => h.kind === 'snare'), R.beatOf, meter > 3 ? 1.9 : 1.4, 2 * R.loop, beats);
  const loud = new Set(snares.filter((h) => (barLen > 2.1 && intensity !== 'calm') || !snares.some((o) => o !== h && o.bar === h.bar && (o.w > h.w || (o.w === h.w && o.slot > h.slot)))));
  const others = choose(R.hits.filter((h) => !snares.some((x) => apart(x, h) < 0.45)), R.beatOf, intensity === 'wild' ? 0.24 : 0.45, Math.max(0, Math.round(5 * R.loop * DENSITY[intensity]) - snares.length), beats);
  return { snares, loud, plan: [...snares, ...others].sort((x, y) => R.beatOf(x) - R.beatOf(y)) };
}

/** Which gestures suit how much time there is until the next sound (seconds, roughly). */
const SHORT = ['dash', 'swoosh', 'blink', 'swoosh', 'swish'], MIDDLE = ['bow', 'swoosh', 'wings', 'run', 'row', 'eye', 'fan', 'frame', 'crosses', 'petals', 'dash'];
const LONG = ['weave', 'loops', 'run', 'climb', 'rings', 'ribbon', 'arrows', 'twist', 'bow', 'stack', 'pendulum', 'blades'], INTO = ['meet', 'open', 'close', 'meet'];
/** The light has gone to the other side when they are over. */
const CROSSES = new Set(['fan', 'wings', 'bow', 'row', 'arrows', 'pendulum', 'swoosh', 'weave', 'run', 'climb']);
/** All of them, dealt out so that nothing comes twice before everything has come once. */
export const gestureBags = (pick) => ({ short: bag(SHORT, pick), middle: bag(MIDDLE, pick), long: bag(LONG, pick), into: bag(INTO, pick), mate: bag(['under', null, 'over', 'under', null], pick) });

/**
 * What each of those moments does, for one time round: [{ gesture, loud?, from, to, dir,
 * side, mate }]. One gesture hands over to the next: it starts in the direction the last
 * one left the light in. mate: what another laser does at the same time ('under': a row
 * opposite, 'over': a streak across, or nothing). bags: gestureBags(pick); pick(list): chance.
 */
export function path({ snares, loud, plan }, { beats, beatOf, beatLen, pick, bags = gestureBags(pick) }) {
  let here = pick([UP, DOWN]), dir = pick([1, -1]), turn = 0;
  return plan.map((h, i) => {
    if (snares.includes(h)) { here = pick([UP, DOWN, UP]); return { gesture: 'star', loud: loud.has(h) }; } // (the light is everywhere: a new start)
    const nextOne = plan[(i + 1) % plan.length], room = ((((beatOf(nextOne) - beatOf(h)) % beats) + beats) % beats || beats) * beatLen, into = snares.includes(nextOne);
    const gesture = into && room >= 0.4 ? bags.into() : room < 0.3 ? bags.short() : room < 0.8 ? bags.middle() : bags.long();
    const r = { gesture, from: here, to: into ? UP : here, dir, side: OUTER[turn++ % 2], mate: room >= 0.3 ? bags.mate() : null };
    dir = -dir;
    if (['swish', 'blades'].includes(gesture)) { r.to = here + dir * pick([0.5, 0.75, 1]) * Math.PI; if (Math.abs(r.to) > Math.PI) r.to -= Math.sign(r.to) * TURN; r.from = r.to - dir * Math.abs(r.from - r.to) % TURN; here = r.to; }
    else if (CROSSES.has(gesture)) here = opposite(here); // the answer comes from the other side
    return r;
  });
}

/**
 * How a verse throws its melody, one way for four phrases, then the next: (phrase 0..3,
 * the i-th of its n notes) -> { rot, size, pattern ('wings' if it doesn't say), trail, run:
 * ±1 for a streak over the arch }. The left and the right laser of a pair mirror each
 * other: what goes to one side goes to both.
 */
export const WAYS = [
  (p, i) => ({ pattern: i % 4 === 3 ? 'bow' : 'runners', rot: [UP, DOWN, UP, UP][p], size: i % 4 === 3 ? 1 : 1.75, trail: 0.6 }), // parts on top and runs down both sides; every fourth stays an arch
  (p, i) => ({ pattern: ['wings', 'beam-row', 'wings', 'beam-arch'][i % 4], rot: [UP, DOWN, UP, SIDE][p], size: p % 2 ? 1.05 : 0.85 }), // up, from below, up, to the sides
  (p, i) => (i % 4 === 3 ? { pattern: 'bow', rot: p % 2 ? DOWN : UP, size: 1 } : { rot: p % 2 ? DOWN : UP, run: i % 2 ? -1 : 1 }), // over the arch and back, then all of it; then under it
  (p, i, n) => ({ pattern: (p + i) % 2 ? 'wings' : 'beam-arch', rot: (p > 1 ? DOWN : UP) + (p % 2 ? 1 : -1) * 1.9 * ((2 * i + 1) / n - 1), size: 0.6 }), // a hand that passes over, note by note, and back
  (p, i) => (i % 2 ? { rot: p % 2 ? DOWN : UP, size: 1, pattern: 'bow' } : { rot: SIDE, size: 0.7 }),               // the sides call, the middle answers
];

/**
 * The whole song. ctx (from director.js): s (settings), rand, dice (seed -> such a
 * rand), style(sec) (its mood's pace and light), colours(i) -> { pal, a, b, c, d } of
 * section i, voices: how many groups of lasers can draw something of their own, right:
 * which way a picture turns (rotZ) to point to the audience's right, 1 or −1.
 * Returns { cues: [{ lane, pattern, start, duration, params, moves?, anim?, colorRef,
 *           fadeIn?, fadeOut? }], followed: { sweeps, sides } (how many),
 *           lanes: ['v3', …, 'v0'] top first }.
 */
export function burstShow(an, { s, rand, dice, style, colours, voices = 4, right = -1 }) {
  const cues = [], meter = an.meter || 4, secs = an.sections, bars = an.bars, beatLen = 60 / (an.bpm || 120);
  const v = (track) => `v${track}`;
  const other = (side, k) => (RAY_GROUPS[voices][side] === RAY_GROUPS[voices][k] ? 1 - k : k); // bed track k, or the other one where that one's lasers are busy
  let luck = rand;                                    // (each part of the song has its own: when it comes back, it falls the same way)
  const pick = (list) => list[Math.floor(luck() * list.length)];
  const riffs = new Map(), riffOf = (sec) => { const k = `${sec.bar0}-${sec.bar1}`; if (!riffs.has(k)) riffs.set(k, riff(an, sec)); return riffs.get(k); };
  const hasBeat = (sec) => {
    const drums = sec?.drums ?? 1;
    if (drums >= BEAT || drums < 0.35 || sec.kind !== 'drop') return drums >= BEAT;
    const R = riffOf(sec), n = 3 * R.loop;
    return R.hits.map((h) => h.w).sort((a, b) => b - a).slice(0, n).reduce((a, w) => a + w, 0) / n >= RIFF;
  };
  const swapped = (set) => ({ ...set, a: set.b, b: set.a });

  /** One clip. o: size, bright, flow, rot (radians), trail, points, moves, anim, colour (a colorRef), fadeIn, fadeOut (parts of its length). */
  const put = (lane, pattern, t0, t1, o) => {
    const d = t1 - t0;
    if (d < 0.07) return null;
    const c = { lane, pattern, start: r3(t0), duration: r3(d), params: { size: o.size ?? 1, brightness: clamp(o.bright ?? 1, 0.05, 1), flow: o.flow ?? 0, rotZ: r3(o.rot ?? 0) }, colorRef: o.colour };
    if (o.points) c.params.points = o.points;
    if (o.trail) c.params.trail = o.trail;
    if (o.moves && Object.keys(o.moves).length) c.moves = structuredClone(o.moves); // (every clip its own: they are edited one by one)
    if (o.anim) c.anim = o.anim;
    if (o.fadeIn) c.fadeIn = r3(o.fadeIn * d);
    if (o.fadeOut) c.fadeOut = r3(o.fadeOut * d);
    cues.push(c);
    return c;
  };
  /** Several colours of the set at once ('ab': its first and its second). run: every so many beats they move on by one beam. */
  const mix = (set, keys, run = 0) => ({ palette: set.pal.id, mode: 'mix', index: set[keys[0]], of: [...keys].map((k) => set[k]), every: run, fade: run > 0 });
  const barT = (b, sec) => (b < sec.bar1 && b < bars.length ? bars[b].t : sec.end);

  const { star, GESTURES, play: playNote } = hands({ put, mix, voices, beatLen });

  // ------------------------------------------------------------- quiet
  /**
   * One throw into the dark for each sound that stands out. In a break, and in the
   * second half of an intro, two figures move slowly under it, against each other: beams
   * on their way round a curve, and a few thick arms. While one of them changes into the
   * next, the other is at its brightest, so a long break is never the same for long.
   */
  function quiet({ sec, set, look, at, end, prev, next }) {
    const n = sec.bar1 - sec.bar0, beat = hasBeat(sec), stars = sec.kind === 'break' || (sec.energy > 0.3 && n >= 8), from = at(prev ? sec.bar0 : sec.bar0 + Math.floor(n / 2));
    if (stars) {
      const ARMS = [['propeller', 0.28], ['hourglass', 0.34], ['clover', 0.24]], long = (end - from) / Math.max(1, Math.round((end - from) / 22)), shift = Math.floor(luck() * 3), intoBuild = next?.kind === 'build';
      const turning = (track, first, wear) => {
        for (let t = from - first, k = 0; t < end - 0.5; t += long, k++) {
          const t0 = Math.max(from, t), t1 = Math.min(end, t + long), d = t1 - t0, rise = Math.min(3, d * 0.3) / d, last = t1 > end - 0.05;
          if (d > 0.5) put(v(track), wear.pattern(k), t0, t1, { size: wear.size(k), bright: wear.bright * look.bright, flow: wear.flow(k), trail: 0.7, moves: wear.every(k) ? spin(wear.every(k), k % 2 ? -1 : 1) : null, colour: mix(set, wear.colours[k % 2], wear.run), fadeIn: rise, fadeOut: last && intoBuild ? 0.1 : rise });
        }
      };
      const SLOW = ['carousel', 'beam-star', 'infinity'];
      turning(0, 0, { pattern: (k) => SLOW[(k + shift) % 3], size: () => 1, bright: 0.42, flow: (k) => (SLOW[(k + shift) % 3] === 'beam-star' ? 0.5 : 1), every: (k) => (SLOW[(k + shift) % 3] === 'beam-star' ? 32 : 0), colours: ['ab', 'ba'], run: 8 });
      if (voices > 1) turning(1, end - from > long * 1.5 ? long / 2 : 0, { pattern: (k) => ARMS[(k + shift) % 3][0], size: (k) => ARMS[(k + shift) % 3][1], bright: 0.44, flow: () => 0, every: () => 16, colours: ['bd', 'ac'], run: 0 });
    }
    // which sounds: the strongest ones that are far enough apart (the first of the song always; with a beat going on they gather towards the end)
    const per = ([1, 2, 4].find((p) => p * an.barLen >= 3.4) ?? 4) * an.barLen * 0.9, half = at(sec.bar0 + Math.floor(n / 2)), apart = (t) => (beat ? (t >= half ? per / 2 : per) : stars && t >= from ? per * 1.7 : per);
    const lines = bars.slice(sec.bar0, sec.bar1 + 1), heard = (an.notes || []).filter((x) => x.t >= sec.t - 0.05 && x.t < end - 0.9).map((x) => ({ t: x.t, v: x.v + (lines.some((b) => Math.abs(b.t - x.t) < 0.08) ? 0.2 : 0) }));
    const picked = [], fits = (t, far) => picked.every((o) => Math.abs(o - t) >= far);
    if (!prev && heard.length) picked.push(heard[0].t);
    for (const x of heard.sort((x, y) => y.v - x.v)) if (fits(x.t, apart(x.t))) picked.push(x.t);
    for (let b = sec.bar0; b < sec.bar1; b++) if ((bars[b]?.energy ?? 0) >= 0.05 && at(b) < end - 1.5 && fits(at(b), apart(at(b)) * 1.3)) picked.push(at(b)); // (something soft goes on: so does the light)
    picked.sort((x, y) => x - y);
    let way = luck() * TURN, dir = pick([1, -1]);
    picked.forEach((t, k) => {
      const room = (picked[k + 1] ?? end) - t, long = Math.min(room - 0.12, stars && t >= from ? 4.5 : 7);
      if (long < 0.7) return;
      way = (way + TURN * (0.3 + 0.4 * luck())) % TURN; dir = -dir;
      const lane = v(OUTER[k % 2]), colour = mix(set, ['ba', 'db', 'cb', 'ad'][k % 4]);
      if (stars && t >= from) put(lane, k % 3 === 2 ? 'runners' : 'wings', t, t + long, { size: k % 3 === 2 ? 1.6 : 0.55 + 0.25 * luck(), bright: 0.85, rot: k % 2 ? UP : DOWN, trail: 0.7, moves: burst, colour, fadeOut: 0.75 });
      else put(lane, ['beam-arch', 'beam-row', 'runners'][k % 3], t, t + long, { size: k % 3 === 2 ? 1.1 : 0.75, bright: 0.9, rot: way, trail: 0.7, moves: { ...burst, swish: { amount: 0.28, dir } }, colour, fadeOut: 0.7 });
    });
  }

  // ------------------------------------------------------------- verse
  const turns = new Map(); let used = 0; // group of sections -> the way it begins with: every verse of the song has its own
  /** A bed that keeps melting into the next one, and the melody thrown on top of it (WAYS). */
  function verse({ sec, set, look, at, end, dropNext, soft }) {
    const n = sec.bar1 - sec.bar0, per = an.barLen < 1.5 ? 4 : 2, melt = voices > 1 ? Math.min(0.9, beatLen * 1.5) : 0.1, shift = Math.floor(luck() * 2), dir = pick([1, -1]);
    if (!turns.has(sec.group)) turns.set(sec.group, used++);
    const wayOf = (phrase) => turns.get(sec.group) + (sec.repeat || 0) + Math.floor(phrase / 4), wear = (phrase) => (Math.floor(phrase / 4) % 2 ? swapped(set) : set);
    const shut = dropNext && n > 2 ? at(sec.bar1 - 1) : end; // into a drop: the last bar pulls everything into a point
    // (slow: it moves by itself, no need to turn it)
    const beds = [['carousel', 1, 1], ['beam-star', 1], ['ellipses', 0.8, 1], ['clover', 1.5], ['infinity', 1, 1], ['propeller', 1.7], ['helix', 1, 0.5], ['hourglass', 1.9]];
    for (let b = sec.bar0, k = 0; b < sec.bar1; b += per, k++) {
      const a = k % 2 === 0, t0 = at(b), t1 = Math.min(shut, at(Math.min(sec.bar1, b + per))), last = t1 >= shut - 0.05, [pattern, size, slow] = beds[(k + shift * 4) % beds.length];
      if (t1 - t0 < 0.3) continue;
      const from = k ? t0 - melt / 2 : t0, to = last ? t1 : t1 + melt / 2, d = to - from;
      put(v(k % 2), pattern, from, to, { size, flow: slow ? slow * (a ? dir : -dir) : 0.5, bright: (soft ? 0.32 : 0.42) * look.bright, trail: 0.6, moves: slow ? null : spin(32, a ? dir : -dir), colour: mix(wear(k), ['ab', 'bd', 'ba', 'ac'][k % 4], 4),
        fadeIn: (k ? melt : Math.min(1.2, d / 3)) / d, fadeOut: last ? (dropNext ? 0 : 0.2) : melt / d });
    }
    if (shut < end) [['beam-arch', 'ab', 1], ['wings', 'bc', -1]].slice(0, voices).forEach(([pattern, keys, way], i) => put(v(i), pattern, shut, end, { trail: 0.4, colour: mix(set, keys), anim: { size: line(2, 0.02, 'in'), rotZ: line(way * dir * 0.5 * TURN, 0, 'out'), brightness: line(0.45, 1) } }));

    const R = riffOf(sec), notes = choose(R.hits, R.beatOf, soft ? 1 : 0.6, Math.round((soft ? 2 : 3.2) * R.loop * DENSITY[s.intensity]), R.loop * meter);
    const phrases = Array.from({ length: Math.ceil(n / per) }, () => []);
    for (const x of notes.flatMap((h) => R.times(h)).sort((x, y) => x.t - y.t)) if (x.t + 0.3 < shut) phrases[Math.floor((x.bar - sec.bar0) / per)]?.push(x);
    const throws = phrases.flatMap((list, p) => {
      const out = list.map((x, i) => ({ ...x, p, ...WAYS[wayOf(p) % WAYS.length](p % 4, i, list.length) }));
      // from one phrase to the next the light swings over, and lands where that one begins
      const next = phrases[p + 1]?.[0], here = out.at(-1), there = next && WAYS[wayOf(p + 1) % WAYS.length]((p + 1) % 4, 0, phrases[p + 1].length).rot, long = Math.min(0.5, beatLen * 0.75);
      const left = here && (here.run || here.pattern === 'runners' ? opposite(here.rot) : here.rot); // (where its light has run to)
      if (here && next && Math.abs(there - left) > 0.5 && next.t - here.t > long + 0.2) out.push({ t: next.t - long, d: long, p, over: { from: left, to: there } });
      return out;
    });
    throws.forEach((x, i) => {
      const lane = v(OUTER[i % 2]), until = throws[i + 2]?.t ?? shut, own = wear(x.p); // (until: its laser is needed again)
      if (x.over) { // (to the other side: round both ways)
        const round = Math.abs(Math.abs(((x.over.to - x.over.from + 5 * Math.PI) % TURN) - Math.PI) - Math.PI) < 0.3;
        put(lane, round ? 'runners' : 'beam-arch', x.t, x.t + x.d, { size: 0.25, bright: soft ? 0.5 : 0.8, trail: 0.6, colour: mix(own, 'bc'), ...(round ? { rot: x.over.from, anim: { size: line(0.35, 2) } } : { ...swishTo(x.over.from, x.over.to), fadeOut: 0.3 }) });
        return;
      }
      playNote(lane, x.t, Math.min(shut - x.t, clamp(until - x.t, 0.35, x.p % 2 ? 2.2 : 1.5)), x, mix(own, [['cb', 'dc'], ['db', 'ca']][x.p % 2][i % 2]), clamp(0.6 + 0.4 * x.v, 0.5, 1));
    });
  }

  // ------------------------------------------------------------- build
  /** One star, faster and faster, more and more of it and of its colours, pulled into a point on top. */
  function build({ sec, set, look, at, end, dropNext }) {
    const n = sec.bar1 - sec.bar0, t0 = at(sec.bar0), tail = n >= 8 ? 2 : 1, tg = at(sec.bar1 - tail), d = tg - t0, dir = pick([1, -1]);
    const layers = [['beam-star', 1, 0.5, 'ab', 0], ['clover', 2, 0, 'bc', 0.35], ['columns', 1, 2, 'acbd', 0.6], ['beam-star', 1, 1, 'dc', 0.78]];
    layers.slice(0, voices).forEach(([pattern, size, flow, k, enters], i) => {
      const from = t0 + d * enters, way = i % 2 ? -dir : dir, turns = pattern === 'columns' ? 0 : way * clamp(((tg - from) / an.barLen) * 0.14, 0.12, 0.95);
      if (tg - from > 0.4) put(v(i), pattern, from, tg, { size, flow, trail: 0.4, colour: mix(set, k, 1), fadeIn: Math.min(0.4, 1.2 / (tg - from)), anim: { rotZ: line(0, turns * TURN, 'in'), brightness: line((i ? 0.3 : 0.32) * look.bright, 0.62 + 0.3 * enters, 'in') } });
      // the last bars: closing, and before a real drop cut up by the snare roll
      put(v(i), i === 1 ? 'runners' : i % 2 ? 'wings' : 'beam-arch', tg, end, { trail: 0.4, colour: mix(set, ['ab', 'bc', 'da', 'cd'][i]), moves: dropNext ? { strobe: { amount: s.intensity === 'calm' ? 0.6 : 1, every: 0.25 } } : null, anim: { size: line(2, 0.02, 'in'), rotZ: line(way * 0.5 * TURN, 0, 'out'), brightness: line(0.7, 1) } });
    });
  }

  // ------------------------------------------------------------- the end
  /** Up and down open into a star, the star starts to turn, faster and faster, and closes again. */
  function ending({ sec, set, look, at, end }) {
    const t0 = at(sec.bar0), dir = pick([1, -1]), shut = clamp(1 - (an.barLen * 1.5) / (end - t0), 0.6, 0.95);
    [['hourglass', 'bd', 0, 0.75], ['propeller', 'abc', 0.5, 0.5]].slice(0, voices).forEach(([pattern, k, late, bright], i) => {
      const from = t0 + late * Math.min(6, (end - t0) * 0.3);
      put(v(i), pattern, from, end, { trail: 0.6, colour: mix(set, k), fadeIn: 0.02, fadeOut: 0.12, anim: { size: { ease: 'smooth', keys: [{ t: 0, v: 0.2 }, { t: 0.18, v: 2 }, { t: r3(shut), v: 2 }, { t: 1, v: 0.1 }] }, rotZ: line(0, (i ? -1 : 1) * dir * 0.8 * TURN, 'in'), brightness: line(bright * look.bright, bright * look.bright * 0.8) } });
    });
  }

  // ------------------------------------------------------------- drop
  /** The riff, hit by hit, and black in between. */
  function drop({ sec, set, at, end, prev, isLast }) {
    const R = riffOf(sec), beats = R.loop * meter, M = moments(R, { meter, barLen: an.barLen, intensity: s.intensity }), { plan } = M, bags = gestureBags(pick), once = () => path(M, { beats, beatOf: R.beatOf, beatLen, pick, bags });
    // The same moment always does the same — but a riff of one bar four times over is a
    // loop, not music: the second time round ends differently, the fourth is an answer of
    // its own. And after eight bars it starts from new ideas.
    const cycle = Math.max(1, Math.floor(4 / R.loop)), sets = [0, 1].map(() => {
      const base = once(), other = Array.from({ length: cycle }, once);
      return Array.from({ length: cycle }, (_, c) => (c % 2 ? base.map((r, i) => (c === 1 && R.beatOf(plan[i]) < beats / 2 ? r : other[c][i])) : base));
    });
    const all = plan.flatMap((h, i) => R.times(h).map((x) => ({ ...x, i }))).sort((x, y) => x.t - y.t);
    const first = at(sec.bar0), opens = prev?.kind !== 'drop', kind = Math.floor(luck() * STARS.length);
    if (opens) star(first, Math.min(beatLen * 2, 1.4), set, kind, true);
    const free = opens ? first + Math.min(beatLen * 1.6, 1.1) : first;
    // the song ends on a hit: that one gets everything, and all the time that is left
    const out = Math.min(an.duration, end + 3), close = isLast ? all.findLast((x) => x.v > 0.55 && out - x.t > 0.8 && end - x.t < 8) : null;
    if (close) star(close.t, Math.min(out - close.t, 4), set, kind, true);
    all.forEach((x, k) => {
      if (close && x.t >= close.t - 0.05) return;
      const row = x.bar - sec.bar0, phrase = Math.floor(row / 4), turned = (phrase + (sec.repeat || 0)) % 2 === 1, r = sets[(phrase >> 1) % 2][Math.floor((row % 4) / R.loop) % cycle][x.i];
      const room = Math.max(0.08, Math.min(end, all[k + 1]?.t ?? end) - x.t);
      if (x.t < free - 0.05 || x.t > end - 0.08) return;
      const look = turned ? swapped(set) : set; // every other phrase the colours change places, and left and right
      // (two kinds of star take turns, others after four bars)
      if (r.gesture === 'star' && r.loud) { star(x.t, Math.min(room * 0.98, beatLen * 1.1, 0.75), look, kind + phrase + 2 * (M.snares.indexOf(plan[x.i]) % 2)); return; }
      const how = r.gesture === 'star' ? { from: turned ? DOWN : UP, to: 0, dir: 1, side: 0 } : { from: turned ? -r.from : r.from, to: turned ? -r.to : r.to, dir: turned ? -r.dir : r.dir, side: r.side };
      GESTURES[r.gesture === 'star' ? 'bow' : r.gesture](x.t, Math.min(room, beatLen * 2.2), { ...how, set: look });
      // another laser at the same time, in other colours: a row on the far side, or a streak across
      if (r.mate && voices > 2 && s.intensity !== 'calm') {
        const mate = other(how.side, k % 2), far = { ...how, side: mate, from: opposite(how.from), set: { ...look, b: look.d, c: look.a, d: look.b } };
        GESTURES[r.mate === 'under' ? 'row' : 'swoosh'](x.t, Math.min(room, beatLen), far);
        return;
      }
      // a long note gets its echo: a swish on the off-beat after it
      if (room > beatLen * 0.9 && s.intensity !== 'calm' && voices > 1) GESTURES.swish(x.t + room / 2, room / 2, { from: how.from, to: how.from + (k % 2 ? 1 : -1) * 0.7 * Math.PI, side: other(how.side, k % 2), set: look });
    });
  }

  // ------------------------------------------------------------- the song, part by part
  const seeds = new Map(); // group of sections -> its luck
  /** One part (or the first bars of it), the way its music asks for. */
  function play(o) {
    const { sec } = o, main = sec.kind === 'verse' || sec.kind === 'drop', beat = hasBeat(sec);
    if (sec.kind === 'build') build(o);
    else if (sec.kind === 'drop' && beat) drop(o);
    else if (main || sec.energy > 0.5 || (beat && sec.energy > 0.4 && sec.kind !== 'intro')) verse({ ...o, soft: !main || (sec.drums ?? 1) < 0.25 });
    else quiet(o);
  }
  const finale = secs.findLast((x) => x.energy >= SILENCE);
  secs.forEach((sec, si) => {
    if (sec.energy < SILENCE) return; // nothing plays: nothing shines
    if (!seeds.has(sec.group)) seeds.set(sec.group, Math.floor(rand() * 1e9));
    luck = dice(seeds.get(sec.group));
    const next = secs[si + 1], prev = secs[si - 1], dropNext = next?.kind === 'drop' && sec.kind !== 'drop' && hasBeat(next);
    const end = dropNext ? Math.max(sec.t + 0.5 * (sec.end - sec.t), sec.end - beatLen) : sec.end; // black before it hits
    const o = { sec, set: colours(si), look: style(sec), at: (b) => Math.min(end, barT(b, sec)), end, next, prev, dropNext, isLast: sec === finale };
    if (sec !== finale || !prev || sec.kind === 'drop' || end - sec.t < 6) { play(o); return; }
    // the last part: its last bars are the ending (fewer while the beat goes on), and what comes before them plays as usual
    const bars16 = Math.ceil((hasBeat(sec) ? 9 : 16) / an.barLen), split = sec.bar1 - bars16 >= sec.bar0 + 3 ? sec.bar1 - bars16 : sec.bar0;
    if (split > sec.bar0) { const till = barT(split, sec), first = { ...sec, bar1: split, end: till }; play({ ...o, sec: first, end: till, at: (b) => Math.min(till, barT(b, first)) }); }
    ending({ ...o, sec: { ...sec, bar0: split, t: barT(split, sec) } });
  });

  // ------------------------------------------------------------- sweeps, and sounds on one side
  /** How long a track has nothing to show from t0 on: seconds (a throw that has long landed doesn't count). */
  const idleFor = (lane, t0) => {
    let next = 1e9;
    for (const c of cues) if (c.lane === lane) {
      if (c.start > t0) next = Math.min(next, c.start);
      else if ((c.moves?.burst ? Math.min(c.start + 1.3, c.start + c.duration) : c.start + c.duration) > t0 + 0.02) return 0;
    }
    return next - t0;
  };
  const idle = (tracks, t0, t1) => tracks.map(v).find((lane) => idleFor(lane, t0) >= t1 - t0) ?? null;
  /** Make room from t0 to t1 on one of these tracks, where a slow star turns: afterwards it turns on as if nothing had been. Returns the track, or null. */
  const interrupt = (tracks, t0, t1) => {
    for (const lane of tracks.map(v)) {
      const on = cues.filter((c) => c.lane === lane && c.start < t1 && c.start + c.duration > t0), c = on[0], end = c && c.start + c.duration;
      if (on.length !== 1 || !c.moves?.spin || c.moves.burst || c.anim) continue;
      const rest = { ...structuredClone(c), start: r3(t1), duration: r3(end - t1), fadeIn: 0.4 };
      if (t0 - c.start < 1) cues.splice(cues.indexOf(c), 1); // (hardly begun: not worth showing)
      else { c.duration = r3(t0 - c.start); c.fadeOut = r3(Math.min(0.3, c.duration * 0.3)); if (c.fadeIn) c.fadeIn = Math.min(c.fadeIn, r3(c.duration * 0.6)); }
      if (rest.duration > 1) { if (rest.fadeOut) rest.fadeOut = Math.min(rest.fadeOut, r3(rest.duration * 0.5)); cues.push(rest); }
      return lane;
    }
    return null;
  };
  const partAt = (t) => { const i = secs.findIndex((x) => t >= x.t - 0.05 && t < x.end - 0.05); return i < 0 ? null : { sec: secs[i], set: colours(i) }; };
  const followed = { sweeps: 0, sides: 0 };
  if (s.sweeps) for (const w of an.sweeps || []) {
    // two streaks that climb with the sound until they meet, or part and sink with it (where sweeps come thick and fast it is the tune that goes up and down)
    const d = w.t1 - w.t0, p = partAt(w.t0);
    if (!p || d < 0.8 || p.sec.kind === 'drop' || p.sec.kind === 'build' || p.sec.energy < SILENCE) continue;
    const many = an.sweeps.filter((x) => x.t0 >= p.sec.t && x.t0 < p.sec.end).length, whole = Math.min(w.t1, p.sec.end) - w.t0;
    if (whole < 0.8 || (many > 3 && many > CROWDED * (p.sec.end - p.sec.t))) continue;
    // on the track with the most time for it: it may end a little early, when the next throw comes
    const [lane, room] = [3, 2, 1, 0].map((k) => [v(k), idleFor(v(k), w.t0)]).reduce((x, y) => (Math.min(y[1], whole) > Math.min(x[1], whole) ? y : x)), t1 = w.t0 + Math.min(whole, room);
    if (t1 - w.t0 < Math.max(0.8, 0.6 * whole)) continue;
    const far = 2 * clamp(w.span / 1.4, 0.4, 1);
    put(lane, 'runners', w.t0, t1, { bright: 0.9, trail: 0.7, colour: mix(p.set, 'bc'), fadeIn: 0.12, fadeOut: 0.2, anim: { size: w.dir > 0 ? line(far, 0, 'smooth') : line(0, far, 'smooth') } });
    followed.sweeps++;
  }
  if (s.stereo && voices > 2) for (const w of an.sides || []) {
    // a throw to that side, by one of the two lasers in the middle: they have no mirror image. Where both carry the bed, it is interrupted.
    const p = partAt(w.t0), t1 = w.t0 + clamp(w.t1 - w.t0, 0.45, 1.6);
    if (!p || p.sec.energy < SILENCE) continue;
    const lane = idle([0, 1], w.t0, t1) ?? interrupt([1, 0], w.t0, t1);
    if (!lane) continue;
    put(lane, 'wings', w.t0, t1, { size: 0.6, rot: (w.side === 'R' ? 1 : -1) * right * SIDE, trail: 0.5, moves: burst, colour: mix(p.set, 'db'), fadeOut: 0.6 });
    followed.sides++;
  }

  for (const c of cues) if (!c.fadeOut && c.start + c.duration > an.duration - 0.5) c.fadeOut = r3(Math.min(3, c.duration * 0.4)); // the song ends: so does the light
  cues.sort((x, y) => x.start - y.start || (x.lane < y.lane ? -1 : x.lane > y.lane ? 1 : 0));
  // on one track a clip ends where the next one starts
  const after = {};
  for (let i = cues.length - 1; i >= 0; i--) {
    const c = cues[i], room = (after[c.lane] ?? 1e9) - c.start;
    if (room < 0.07) { cues.splice(i, 1); continue; }
    if (c.duration > room) { c.duration = r3(room); if (c.fadeOut > room * 0.8) c.fadeOut = r3(room * 0.8); if (c.fadeIn > room * 0.8) c.fadeIn = r3(room * 0.8); }
    after[c.lane] = c.start;
  }
  return { cues, followed, lanes: ['v3', 'v2', 'v1', 'v0'] };
}
