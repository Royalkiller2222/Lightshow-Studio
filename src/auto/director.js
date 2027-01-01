// The Auto "director": turns what analyze.js heard into a laser show.
//
//   generateShow()  writes ordinary, editable clips for the whole song.
//   LiveDirector    plays along: with a loaded song it runs that same show;
//                   with a microphone it only hears "now", and makes the same
//                   kind of choices from the loudness of the last seconds.
//
// How it directs, and why:
//
//   - Restraint first. A drop only feels big if what came before was small, so
//     light is spent like money: quiet parts get a beam or two, dim and slow;
//     a verse gets one picture made of beams; only the big moments fill the
//     room. What a pattern costs is in LOOKS (measured from the audience).
//   - A build tightens and rises: many beams close up into a few, climb, and
//     strobe through the last bars. Then a blink of darkness, one bar where
//     everything hits together and dies away, and only then the full rig.
//   - Movement is `moves` (Pulse, Spin, Sway…) and the pattern's own Flow, not
//     keyframes: a beginner can switch those on and off. Keyframes are left for
//     what no move can do — a build's climb, following a sweep, leaning over.
//   - One main track carries the show on every laser. The lasers at the sides
//     get clips of their own only where they differ: framing the big picture in
//     a drop, answering each other, following a sound that sits on one side.
//   - Colour tells the story: one colour a section, two in the big moments, the
//     same ones when a section comes back. A build already wears the second
//     colour of the drop it leads to.
//   - Changes land on bar lines, a phrase apart. Neighbours never look alike;
//     a part that returns looks like itself again.
//
// Moves count the song's beats. A band that doesn't keep one tempo (an.drift)
// would slide off them, so there the lasers follow the sound instead.
//
// That is the style for lasers across a stage. When they all stand in the middle,
// right in front of you, there are no pictures to see, only rays: burst.js writes
// that one (settings.style 'middle'), with the moods and colours from here.
//
// Pure logic, no DOM, no Three.js — Node-testable. Same song + settings + seed
// = same show.

import { burstShow } from './burst.js';
import { LiveRays } from './liverays.js';
import { allPatterns } from '../laser/patterns.js';
import { paletteColor, paletteMix } from '../laser/palettes.js';

/**
 * What each built-in pattern is good for.
 *   light  how much it fills the room: 0 a beam or two, 1 a picture of beams or
 *          one sheet, 2 haze everywhere (seen from the audience, a "2" gives
 *          3-20 times the light of a "0")
 *   fam    its family: a part that comes back gets a look from the same one
 *   feel   the moods it suits (picked about 3 times as often in those)
 *   dance  the moves that suit it, best first
 */
export const LOOKS = {
  'single-beam': { light: 0, fam: 'ray', feel: 'dark dreamy', dance: ['sway'] },
  'twin-beams': { light: 0, fam: 'ray', feel: 'dark dreamy aggressive euphoric', dance: ['spin', 'sway'] },
  'beam-x': { light: 1, fam: 'fan', feel: 'aggressive dark', dance: ['spin', 'sway'] },
  'beam-fan': { light: 1, fam: 'fan', feel: 'euphoric aggressive dreamy', dance: ['sway', 'spin'] },
  'split-fan': { light: 1, fam: 'fan', feel: 'euphoric aggressive', dance: ['sway', 'spin'] },
  'beam-wall': { light: 1, fam: 'fan', feel: 'aggressive dark', dance: ['bounce', 'sway'] },
  'beam-ring': { light: 1, fam: 'ring', feel: 'euphoric dreamy', dance: ['spin'] },
  dots: { light: 1, fam: 'ring', feel: 'dreamy dark', dance: ['spin', 'sway'] },
  'light-sheet': { light: 1, fam: 'sheet', feel: 'dreamy dark', dance: [] },
  'liquid-sky': { light: 1, fam: 'sheet', feel: 'dreamy euphoric', dance: [] },
  cross: { light: 2, fam: 'line', feel: 'aggressive dark', dance: ['spin'] },
  curtain: { light: 2, fam: 'line', feel: 'dark aggressive', dance: ['spin', 'sway'] },
  lines: { light: 2, fam: 'line', feel: 'aggressive dark', dance: ['spin'] },
  grid: { light: 2, fam: 'line', feel: 'dark aggressive', dance: ['spin'] },
  zigzag: { light: 2, fam: 'line', feel: 'aggressive', dance: ['spin'] },
  'ray-burst': { light: 2, fam: 'burst', feel: 'euphoric aggressive', dance: ['spin'] },
  star: { light: 2, fam: 'burst', feel: 'euphoric', dance: ['spin', 'turn'] },
  triangle: { light: 2, fam: 'burst', feel: 'dark aggressive', dance: ['spin', 'turn'] },
  square: { light: 2, fam: 'burst', feel: 'aggressive', dance: ['spin', 'turn'] },
  hexagon: { light: 2, fam: 'burst', feel: 'dreamy', dance: ['spin', 'turn'] },
  cone: { light: 2, fam: 'tunnel', feel: 'dreamy dark', dance: ['turn', 'sway'] },
  tunnel: { light: 2, fam: 'tunnel', feel: 'dark aggressive euphoric', dance: ['turn', 'sway'] },
  'double-tunnel': { light: 2, fam: 'tunnel', feel: 'aggressive euphoric', dance: ['spin'] },
  spiral: { light: 2, fam: 'tunnel', feel: 'dark dreamy', dance: ['turn'] },
  wave: { light: 2, fam: 'wave', feel: 'dreamy', dance: ['turn'] },
  'double-wave': { light: 2, fam: 'wave', feel: 'dreamy euphoric', dance: ['turn'] },
  'wave-stack': { light: 2, fam: 'wave', feel: 'euphoric', dance: ['spin'] },
  'figure-8': { light: 2, fam: 'wave', feel: 'dreamy', dance: ['turn', 'spin'] },
  lissajous: { light: 2, fam: 'wave', feel: 'dreamy euphoric', dance: ['turn'] },
  heart: { light: 2, fam: 'wave', feel: 'euphoric dreamy', dance: ['turn'] },
};

/** Where the lasers stand, and with that how Auto writes for them. */
export const STYLES = [
  { key: 'middle', label: 'From the middle', short: 'Middle', hint: 'All lasers in front of you: rays from one point, every note a gesture' },
  { key: 'stage', label: 'Across the stage', short: 'Stage', hint: 'Lasers side by side at the back: pictures and sheets of light over the crowd' },
];

export const INTENSITIES = [
  { key: 'calm', label: 'Calm' },
  { key: 'balanced', label: 'Balanced' },
  { key: 'wild', label: 'Wild' },
];
/** How often the picture changes: 'auto' follows the music, else every N bars. */
export const CHANGE_RATES = [
  { key: 'auto', label: 'Auto' },
  { key: 1, label: '1 bar' },
  { key: 2, label: '2 bars' },
  { key: 4, label: '4 bars' },
  { key: 8, label: '8 bars' },
];
export const AUTO_GROUPS = [
  { key: 'beams', label: 'Beams' },
  { key: 'shapes', label: 'Shapes' },
  { key: 'waves', label: 'Waves' },
  { key: 'graphics', label: 'Graphics' },
];
/** Pregenerate's overall mood: 'auto' reads it from the music. */
export const MOODS = [
  { key: 'auto', label: 'From the music' },
  { key: 'euphoric', label: 'Euphoric' },
  { key: 'dark', label: 'Dark' },
  { key: 'dreamy', label: 'Dreamy' },
  { key: 'aggressive', label: 'Aggressive' },
];

/** The palette each mood uses when Colours is "By mood" (added to the show when first used). */
export const MOOD_PALETTES = {
  euphoric: { id: 'mood-euphoric', name: 'Sunrise', colors: [[1, 0.25, 0.55], [1, 0.7, 0.05], [0.05, 0.8, 1], [1, 1, 1]] },
  aggressive: { id: 'mood-aggressive', name: 'Acid', colors: [[1, 0, 0.05], [0.4, 1, 0], [1, 0, 0.55], [1, 1, 1]] },
  dreamy: { id: 'mood-dreamy', name: 'Dream', colors: [[0.55, 0.35, 1], [0.15, 0.9, 0.85], [1, 0.4, 0.8], [0.5, 0.75, 1]] },
  dark: { id: 'mood-dark', name: 'Deep', colors: [[0.55, 0, 1], [1, 0, 0.15], [0.05, 0.1, 1], [0.35, 0, 0.6]] },
};
/**
 * The same for rays, where every colour has its job: two neighbours carry the show (a
 * deep one, a bright one), the third is what a hit starts in, the fourth answers.
 */
export const RAY_PALETTES = {
  euphoric: { id: 'rays-euphoric', name: 'Neon', colors: [[0, 0.3, 1], [0.03, 0.85, 1], [0.72, 1, 0.12], [1, 0.05, 0.72]] },
  aggressive: { id: 'rays-aggressive', name: 'Voltage', colors: [[0, 0.27, 1], [0.05, 0.75, 1], [1, 1, 1], [0.45, 1, 0.05]] },
  dreamy: { id: 'rays-dreamy', name: 'Deep sea', colors: [[0, 0.28, 1], [0.03, 0.82, 1], [0.45, 1, 0.75], [0.62, 0.12, 1]] },
  dark: { id: 'rays-dark', name: 'Midnight', colors: [[0, 0.13, 1], [0.4, 0.06, 1], [1, 0.12, 0.6], [1, 0.03, 0.08]] },
};

/** How a mood directs: how fast things move (in octaves: +1 = twice as fast), how bright, how long a look holds. */
const MOOD_STYLE = {
  euphoric: { speed: 0, bright: 1, hold: 1 },
  aggressive: { speed: 1, bright: 1, hold: 0.5 },
  dreamy: { speed: -1, bright: 0.85, hold: 2 },
  dark: { speed: 0, bright: 0.85, hold: 1 },
};
const PUSH = { calm: { amount: 0.6, speed: -1, hold: 2 }, balanced: { amount: 1, speed: 0, hold: 1 }, wild: { amount: 1.35, speed: 1, hold: 0.5 } };

export const AUTO_DEFAULTS = {
  style: 'stage',         // a STYLES key
  intensity: 'balanced',
  every: 'auto',
  palette: 'auto',        // a palette id, or 'auto' = by mood
  mood: 'auto',           // pregenerate: a MOODS key ('auto' = from the music)
  groups: ['beams', 'shapes', 'waves', 'graphics'],
  imported: true,         // may use the show's imported ILDA patterns
  alternate: true,        // with 2+ projectors, the ones at the sides get clips of their own
  sweeps: true,           // the picture moves up / down with sweeps in the sound
  stereo: true,           // a sound on one side changes only that side's lasers
  markers: true,          // pregenerate: add section markers (they become Live pads)
  source: 'song',         // live: 'song' (the loaded track) or 'input' (sound input)
};

/** Clean saved Auto settings (unknown values fall back to the defaults). */
export function normalizeAutoSettings(s) {
  const d = AUTO_DEFAULTS;
  if (!s || typeof s !== 'object') return structuredClone(d);
  const groups = Array.isArray(s.groups) ? s.groups.filter((g) => AUTO_GROUPS.some((x) => x.key === g)) : d.groups;
  return {
    style: STYLES.some((x) => x.key === s.style) ? s.style : d.style,
    intensity: INTENSITIES.some((x) => x.key === s.intensity) ? s.intensity : d.intensity,
    every: CHANGE_RATES.some((x) => x.key === s.every) ? s.every : d.every,
    palette: typeof s.palette === 'string' ? s.palette : d.palette,
    mood: MOODS.some((x) => x.key === s.mood) ? s.mood : d.mood,
    groups: groups.length ? groups : d.groups.slice(),
    imported: s.imported !== false,
    alternate: s.alternate !== false,
    sweeps: s.sweeps !== false,
    stereo: s.stereo !== false,
    markers: s.markers !== false,
    source: s.source === 'input' ? 'input' : 'song',
  };
}

const BAR_REF = 1.875;  // seconds: the bar length (128 BPM) the hold times below are meant for
const LONGEST = 17;     // seconds: no picture stays longer (unless the user asks for it)
const SWEEP_DEPTH = { calm: 0.3, balanced: 0.45, wild: 0.6 }; // Position Y a full sweep reaches (1 ≈ 21°)
const LEAN_DEPTH = { calm: 0.2, balanced: 0.3, wild: 0.4 };   // Position X one projector leans to a one-sided sound
const CROWDED = 0.3;    // sweeps a second in one section: more than this is a melody
const SILENCE = 0.03;   // a section with less energy than this is a gap in the sound
const NO_BEAT = 0.25;   // a section with less drums than this has nothing to pulse to

const r3 = (v) => Math.round(v * 1000) / 1000;
const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
/** A rate `octaves` faster, kept among the ones a move offers. */
const faster = (every, octaves, lo, hi) => clamp(every / 2 ** octaves, lo, hi);

/** Seeded random numbers, so the same song + settings give the same show. */
export function rng(seed = 1) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ------------------------------------------------------------ casting

/**
 * Patterns Auto may use under these settings: [{ key, light, fam, feel, dance }].
 * Never Text. guest: one the user brought along (a logo, say): it should be seen,
 * once or twice, in its own colours.
 */
export function candidates(settings) {
  const out = [];
  for (const p of allPatterns()) {
    if (p.text) continue;
    if (p.group === 'imported') { if (settings.imported) out.push({ key: p.key, light: 2, fam: 'imported', feel: '', dance: ['turn'], guest: true }); continue; }
    if (settings.groups.includes(p.group)) out.push({ key: p.key, light: 1, fam: p.group, feel: '', dance: ['spin'], ...LOOKS[p.key] });
  }
  return out;
}

/**
 * Picks patterns, remembering what was used: the less a pattern has been on,
 * the likelier it is now, so a song sees the whole library before it repeats.
 */
class Casting {
  constructor(settings, rand) { this.list = candidates(settings); this.rand = rand; this.used = new Map(); }

  /** One of about this much light (the nearest there is), not one of `avoid`; from family `fam` if it can be. */
  pick(light, { mood = '', avoid = [], fam = null } = {}) {
    const free = this.list.filter((c) => !avoid.includes(c.key));
    const pool = free.length ? free : this.list;
    const near = Math.min(...pool.map((c) => Math.abs(c.light - light)));
    let from = pool.filter((c) => Math.abs(c.light - light) === near);
    const kin = fam && from.filter((c) => c.fam === fam);
    if (kin?.length) from = kin;
    const guests = from.filter((c) => c.guest).length; // (one or ten of them: together about every other big moment, until each was on)
    const w = from.map((c) => { const n = this.used.get(c.key) || 0; return ((c.feel.includes(mood) ? 3 : 1) * (c.guest ? (n ? 0.3 : 14 / guests) : 1)) / (1 + n) ** 2; });
    let r = this.rand() * w.reduce((x, y) => x + y, 0), i = 0;
    while (i < from.length - 1 && (r -= w[i]) >= 0) i++;
    this.used.set(from[i].key, (this.used.get(from[i].key) || 0) + 1);
    return from[i];
  }
}

/**
 * How a pattern is worn: its size, brightness, flow and moves for one kind of
 * moment ('quiet', 'verse', 'drop', 'side'). beat: { pulse (beats between the
 * strong hits, 0 = none), follow (true: listen to the bass instead of counting) }.
 * At most two moves at a time: more and nobody can say what it is doing.
 */
function wear(look, scene, { energy = 0.5, beat = { pulse: 0 }, speed = 0, amount = 1, bright = 1, dir = 1, big = 1 } = {}) {
  const S = {
    quiet: { light: 0, size: 0.6, bright: 0.42 + 0.2 * energy, hit: 0, flow: 0.25, spin: 32 },
    verse: { light: 1, size: 0.8, bright: 0.5 + 0.2 * energy, hit: 0.35, flow: 0.5, spin: 32 },
    drop: { light: 2, size: 1, bright: 0.95, hit: 0.55, flow: 1, spin: 16 },
    side: { light: 1, size: 0.9, bright: 1, hit: 0.75, flow: 1, spin: 16 },
  }[scene];
  const over = Math.max(0, look.light - S.light); // more light than the moment asks for: turn it down
  const params = { size: r3(clamp(S.size * big, 0.4, 1.25)), brightness: r3(clamp(S.bright * bright * 0.5 ** over, 0.12, 1)), flow: clamp(Math.round((S.flow * 2 ** speed) * 4) / 4, 0.25, 3) };
  if (['ray', 'fan', 'ring'].includes(look.fam)) params.trail = scene === 'quiet' ? 0.6 : 0.45; // (single beams leave their way behind them; sheets fill the room as it is)
  const moves = {};
  const hit = clamp(S.hit * amount, 0, 1);
  if (hit && beat.follow) moves.follow = { amount: r3(clamp(hit + 0.1, 0, 0.85)), to: 'bass' };
  else if (hit && beat.pulse) {
    // beams jump apart on the beat; a room full of haze flashes instead (its size hardly shows)
    if (scene === 'side' || look.light === 2) moves.flash = { amount: r3(scene === 'drop' ? hit * 0.9 : hit), every: beat.pulse };
    else moves.pulse = { amount: r3(hit), every: beat.pulse };
  }
  const dance = look.dance.find((k) => scene !== 'quiet' || k !== 'spin' || look.light === 0);
  if (dance === 'spin') moves.spin = { amount: 1, every: faster(S.spin, speed, 4, 32), dir };
  else if (dance === 'sway') moves.sway = { amount: r3(scene === 'drop' || scene === 'side' ? 0.45 : 0.35), every: faster(scene === 'quiet' ? 32 : scene === 'verse' ? 16 : 8, speed, 4, 32) };
  else if (dance === 'turn') moves.turn = { amount: r3(scene === 'drop' ? 0.45 : 0.3), every: faster(scene === 'drop' ? 8 : 32, speed, 4, 32) };
  else if (dance === 'bounce' && beat.pulse && !beat.follow) moves.bounce = { amount: 0.3, every: Math.max(1, beat.pulse) };
  return { params, moves };
}

// ------------------------------------------------------------ colour

const red = (c) => c[0] > 0.7 && c[1] < 0.35 && c[2] < 0.35, green = (c) => c[1] > 0.7 && c[0] < 0.6 && c[2] < 0.35;
/** How well two colours go together: the more different the better (0 .. ~1.7), but red with green is Christmas. */
const contrast = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) * ((red(a) && green(b)) || (green(a) && red(b)) ? 0.4 : 1);
/** White and near-white: sharp on beams and strobes, but a room full of white haze is grey fog. */
const pale = (c) => Math.min(...c) > 0.45 * Math.max(...c);

/**
 * Who wears what. Every group of sections (a verse and its return are one
 * group) gets colours of its palette: `a` is the section's colour, `b` joins it
 * in the big moments (both rich ones, if the palette has them), `c` is for beams
 * and strobes on top, and may be white. Sections next to each other don't share
 * their first one.
 */
class Wardrobe {
  constructor({ palettes, settings, rand, moods = MOOD_PALETTES }) { this.pals = palettes; this.s = settings; this.rand = rand; this.moods = moods; this.added = []; this.of = new Map(); }

  palette(mood) {
    const own = this.s.palette !== 'auto' && this.pals.find((p) => p.id === this.s.palette);
    if (own) return own;
    const m = this.moods[mood], have = [...this.pals, ...this.added].find((p) => p.id === m.id);
    if (have) return have;
    const p = structuredClone(m);
    this.added.push(p);
    return p;
  }

  /** A group's colours: { pal, a, b, c }. not: the ones of its neighbours, when they are known. */
  colours(group, mood, not = []) {
    const key = `${group}|${mood}`;
    let c = this.of.get(key);
    if (c) return c;
    const pal = this.palette(mood), all = pal.colors.map((_, i) => i), rich = all.filter((i) => !pale(pal.colors[i]));
    const taken = not.filter((x) => x && x.pal === pal).map((x) => x.a), from = rich.length ? rich : all, free = from.filter((i) => !taken.includes(i));
    const pool = free.length ? free : from, a = pool[Math.floor(this.rand() * pool.length)], best = (list) => list.filter((i) => i !== a).sort((x, y) => contrast(pal.colors[y], pal.colors[a]) - contrast(pal.colors[x], pal.colors[a]))[0];
    const b = best(from) ?? best(all) ?? a, white = all.filter((i) => i !== a && !from.includes(i));
    this.of.set(key, c = { pal, a, b, c: white.length && this.rand() < 0.5 ? white[Math.floor(this.rand() * white.length)] : b });
    return c;
  }
}
/** Two of them at the same time, the one asked for first: from beam to beam, or along the lines. */
const colour = (set, which = 'a') => {
  const with_ = { a: set.b, b: set.c !== set.b ? set.c : set.a, c: set.a }[which];
  return with_ === set[which] ? { palette: set.pal.id, mode: 'pick', index: set[which], every: 1, fade: false } : { palette: set.pal.id, mode: 'mix', index: set[which], of: [set[which], with_], every: 0, fade: false };
};

// ------------------------------------------------------------ the show

/** The bars a look holds before the next one. Looks last in time, not in bars: a slow song changes after half as many. */
function phraseBars(s, kind, style, barLen) {
  if (s.every !== 'auto') return s.every;
  const base = { drop: 4, verse: 8, break: 8, intro: 8, outro: 8 }[kind] || 4;
  let v = clamp(base * style.hold * PUSH[s.intensity].hold * 2 ** Math.round(Math.log2(BAR_REF / barLen)), kind === 'drop' ? 2 : 4, 16);
  while (v > 2 && v * barLen > LONGEST) v /= 2;
  return Math.round(v);
}

/** Bars b0 .. b1 in phrases of `per`: [[from, to], ...]. A short rest joins the phrase before it. */
function phrases(b0, b1, per) {
  const cuts = [];
  for (let b = b0; b < b1; b += per) cuts.push(b);
  if (cuts.length > 1 && b1 - cuts[cuts.length - 1] < Math.max(1, per / 2)) cuts.pop();
  return cuts.map((b, i) => [b, cuts[i + 1] ?? b1]);
}

/**
 * Pregenerate: the analysis -> clips.
 * rig: { sides (are there lasers left and right?), middle (is there one on
 * neither side?) }, as core/rigs.js stageSides says. leanSign: −1 when a single
 * projector's Position X runs against the audience's left → right. rig.voices: how
 * many groups of lasers can draw something of their own (style 'middle').
 * Returns { cues: [{ lane, pattern, start, duration, params, moves?, anim?,
 *           colorRef, fadeIn?, fadeOut? }], markers: [{ t, name }],
 *           palettes: [palettes the show doesn't have yet but the cues use],
 *           sections: [{ t, name }], followed: { sweeps, sides } (how many),
 *           lanes: the lanes, top first }.
 * Times in seconds. lane 'all' is the main track, for every laser; 'left' and
 * 'right' go on tracks above it and win their side's lasers while they last. (Style
 * 'middle': 'v0' to 'v3'; which lasers each is for: core/rigs.js RAY_GROUPS.)
 */
export function generateShow(an, settings, { palettes = [], rig = { sides: false, middle: true }, seed = 1, leanSign = 1 } = {}) {
  const s = normalizeAutoSettings(settings);
  const rand = rng(seed), push = PUSH[s.intensity];
  const rays = s.style === 'middle';
  const cast = new Casting(s, rand), dress = new Wardrobe({ palettes, settings: s, rand, moods: rays ? RAY_PALETTES : MOOD_PALETTES });
  const sides = s.alternate && rig.sides, followed = { sweeps: 0, sides: 0 };
  const secs = an.sections, bars = an.bars, meter = an.meter || 4, beatLen = 60 / (an.bpm || 120);
  const cues = [];
  const add = (lane, look, start, end, worn, colorRef, more = {}) => {
    if (end - start < 0.1) return null;
    const c = { lane, pattern: look.key, start: r3(start), duration: r3(end - start), params: worn.params, colorRef: look.guest ? null : colorRef, ...more };
    if (worn.moves && Object.keys(worn.moves).length) c.moves = worn.moves;
    cues.push(c);
    return c;
  };
  const barT = (b, sec) => (b < bars.length && b < sec.bar1 ? bars[b].t : sec.end);

  // ---- mood: the user's word for a section, then for the show, then the
  // music's — one for its big moments and one for the rest, so the show has two palettes, not four
  const big = secs.filter((x) => x.kind === 'drop');
  const hero = big.reduce((a, b) => (!a || b.energy >= a.energy - 0.02 ? b : a), null); // the biggest drop (the later one on a tie) gets the most
  const common = (list, fallback) => {
    const t = {};
    for (const x of list) t[x.mood] = (t[x.mood] || 0) + x.end - x.t;
    return Object.keys(t).filter((k) => MOOD_STYLE[k]).sort((a, b) => t[b] - t[a])[0] || fallback;
  };
  const calmMood = common(secs.filter((x) => x.kind !== 'drop'), 'dreamy'), bigMood = common(big, calmMood);
  const moodOf = (x) => (x.moodSet && MOOD_STYLE[x.mood] ? x.mood : s.mood !== 'auto' ? s.mood : x.kind === 'drop' ? bigMood : calmMood);
  const coloursOf = (i) => {
    const x = secs[i], next = secs[i + 1];
    if (x.kind === 'build' && next) { const p = coloursOf(i + 1); return { pal: p.pal, a: p.b, b: p.a, c: p.c }; } // it wears the drop's second colour
    const known = [secs[i - 1], next].filter((q) => q && q.kind !== 'build').map((q) => dress.of.get(`${q.group}|${moodOf(q)}`));
    return dress.colours(x.group, moodOf(x), known);
  };

  const sections = secs.map((x) => ({ t: r3(x.t), name: x.name })), markers = s.markers ? sections : [];
  if (rays) {
    // everybody keeps their job; from one group of sections to the next the two that carry it change places
    const jobs = (i) => {
      const x = secs[i].kind === 'build' && secs[i + 1] ? secs[i + 1] : secs[i], pal = dress.palette(moodOf(x)), k = (j) => j % pal.colors.length, turn = x.group % 2 === 1;
      return { pal, a: k(turn ? 1 : 0), b: k(turn ? 0 : 1), c: k(2), d: k(3) };
    };
    const show = burstShow(an, { s, rand, dice: rng, style: (sec) => MOOD_STYLE[moodOf(sec)], colours: jobs, voices: rig.voices || 1, right: -leanSign });
    return { ...show, markers, palettes: dress.added, sections };
  }

  const story = new Map(); // group -> the looks it wore, phrase by phrase
  let prev = null, dir = 1; // the pattern on the main track just before
  secs.forEach((sec, si) => {
    if (sec.energy < SILENCE) return; // nothing plays: nothing shines
    const next = secs[si + 1], mood = moodOf(sec), style = MOOD_STYLE[mood], set = coloursOf(si);
    const soft = sec.drums != null && sec.drums < NO_BEAT; // no drums: nothing hits, everything breathes
    const beat = soft ? { pulse: 0 } : { pulse: sec.pulse ?? 1, follow: an.drift };
    const speed = style.speed + push.speed - (soft ? 1 : 0);
    const how = { energy: sec.energy, beat, speed, amount: push.amount, bright: style.bright };
    // darkness just before a drop, so it hits. (Never before one without drums: that only blinks.)
    const dropNext = next?.kind === 'drop' && sec.kind !== 'drop' && !((next.drums ?? 1) < NO_BEAT);
    const end = dropNext ? Math.max(sec.t + 0.5 * (sec.end - sec.t), sec.end - (beatLen > 0.5 ? 0.5 : 1) * beatLen) : sec.end;
    const at = (b) => Math.min(end, barT(b, sec));
    const was = story.get(sec.group), looks = [];
    const choose = (k, light) => { // a part that comes back opens as it did, then stays in the family
      const old = was?.[Math.min(k, was.length - 1)];
      const look = k === 0 && old && old.key !== prev ? old : cast.pick(light, { mood, avoid: [prev, ...looks.slice(-1).map((x) => x.key)], fam: old?.fam });
      looks.push(look);
      prev = look.key;
      dir = -dir;
      return look;
    };

    if (sec.kind === 'build') build({ sec, at, end, how, set, choose, mood });
    else if (sec.kind === 'drop') drop({ sec, si, at, how, set, choose, mood, soft });
    else {
      const verse = sec.kind === 'verse', last = !next, list = phrases(sec.bar0, sec.bar1, phraseBars(s, sec.kind, style, an.barLen));
      list.forEach(([b0, b1], k) => {
        // an intro and a break open with a beam or two and grow; an outro does the opposite
        const grow = sec.kind === 'outro' ? k < list.length - 1 && !soft : k > 0;
        const look = choose(k, verse || grow ? 1 : 0), scene = verse ? 'verse' : 'quiet';
        const worn = wear(look, scene, { ...how, dir, beat: verse || (sec.drums ?? 0) > 0.6 ? beat : { pulse: 0 }, big: verse ? 1 + 0.05 * Math.min(2, sec.repeat || 0) : 1 });
        const t0 = at(b0), t1 = at(b1), dur = t1 - t0;
        const fadeIn = verse && !soft ? 0 : k || !si ? Math.min(4, dur * 0.35) : Math.min(1.5, dur * 0.25);
        const fadeOut = last && k === list.length - 1 ? Math.min(8, dur * 0.6) : verse && !soft ? 0 : dropNext ? 0 : Math.min(2, dur * 0.2);
        add('all', look, t0, t1, worn, colour(set), { ...(fadeIn ? { fadeIn: r3(fadeIn) } : {}), ...(fadeOut ? { fadeOut: r3(fadeOut) } : {}) });
        // the end of a long verse wakes up: the sides answer each other
        if (verse && sides && !soft && s.intensity !== 'calm' && k === list.length - 1 && sec.bar1 - sec.bar0 >= 12) answer(sec, b1 - 4, b1, at, how, colour(set, 'b'), mood, look, 0.7);
      });
    }
    if (!was) story.set(sec.group, looks);
  });

  /** Many beams close up into a few and climb; the last bars strobe. */
  function build({ sec, at, end, how, set, choose, mood }) {
    const n = sec.bar1 - sec.bar0, tail = n >= 8 ? 2 : n >= 3 ? 1 : 0, b1 = sec.bar1 - tail;
    const parts = phrases(sec.bar0, b1, n > 12 ? Math.ceil((b1 - sec.bar0) / 2) : n);
    const t0 = at(sec.bar0), rise = (t) => clamp((t - t0) / (end - t0), 0, 1);
    const keys = (a, b, f) => ({ ease: 'linear', keys: [{ t: 0, v: r3(f(a)) }, { t: 1, v: r3(f(b)) }] });
    const height = (u) => -0.3 + 0.75 * u; // from under the middle to over everyone's heads, where the drop starts from the top
    parts.forEach(([p0, p1], k) => {
      const look = choose(k, 1), a = at(p0), b = at(p1), worn = wear(look, 'verse', { ...how, beat: { ...how.beat, pulse: 0, follow: false }, dir });
      if (how.beat.pulse) worn.moves.flash = { amount: r3(clamp(0.6 * push.amount, 0, 0.9)), every: k || parts.length === 1 ? 1 : 2 };
      add('all', look, a, b, worn, colour(set), { anim: {
        size: keys(rise(a), rise(b), (u) => 1.15 - 0.6 * u), posY: keys(rise(a), rise(b), height), brightness: keys(rise(a), rise(b), (u) => 0.35 + 0.6 * u),
      } });
    });
    if (!tail) return;
    const look = cast.pick(0, { mood, avoid: [prev] }), a = at(b1);
    prev = look.key;
    const worn = { params: { size: 0.45, brightness: 1, flow: 1 }, moves: how.beat.pulse ? { strobe: { amount: s.intensity === 'calm' ? 0.6 : 1, every: s.intensity === 'calm' ? 0.5 : 0.25 }, spin: { amount: 1, every: 4, dir } } : {} };
    add('all', look, a, end, worn, colour(set, set.pal.colors[set.c] && pale(set.pal.colors[set.c]) ? 'c' : 'a'), { anim: { posY: keys(rise(a), 1, height) } });
  }

  /** One bar where every laser hits the same picture and it dies away; then the full rig. */
  function drop({ sec, si, at, how, set, choose, mood, soft }) {
    const isHero = sec === hero, grown = 1 + 0.04 * Math.min(2, sec.repeat || 0) + (isHero ? 0.06 : 0);
    const opens = !soft && secs[si - 1]?.kind !== 'drop' && sec.bar1 - sec.bar0 >= 4;
    let b0 = sec.bar0;
    if (opens) {
      const len = an.barLen < 1.45 ? 2 : 1, look = choose(0, 2), t0 = at(b0), t1 = at(b0 + len);
      const worn = wear(look, 'drop', { ...how, beat: { pulse: 0 }, dir, big: 1.12 });
      worn.params.brightness = 1;
      add('all', look, t0, t1, worn, colour(set, 'b'), { fadeOut: r3((t1 - t0) * 0.8) });
      b0 += len;
    }
    // phrases counted from the drop itself, so they stay on the music's own
    const per = phraseBars(s, 'drop', MOOD_STYLE[mood], an.barLen), list = phrases(sec.bar0, sec.bar1, per).map(([a, b]) => [Math.max(a, b0), b]).filter(([a, b]) => b > a);
    list.forEach(([p0, p1], k) => {
      const look = choose(k + (opens ? 1 : 0), 2), swap = k % 4 >= 2; // the two colours change places every other pair of phrases
      const worn = wear(look, soft ? 'verse' : 'drop', { ...how, dir, big: grown });
      if (soft) { worn.params.brightness = r3(clamp(0.45 * how.bright, 0.25, 1)); }
      add('all', look, at(p0), at(p1), worn, colour(set, swap ? 'b' : 'a'), soft ? { fadeIn: r3(Math.min(2, (at(p1) - at(p0)) * 0.25)) } : {});
      if (!sides || soft) return;
      // not everything all the time: framed, then answering, then every laser on the one picture
      const turn = isHero ? ['frame', 'answer', 'frame', 'answer'][k % 4] : ['frame', 'all', 'answer', 'all'][k % 4];
      const c = colour(set, set.c !== set.b ? 'c' : swap ? 'a' : 'b');
      if (turn === 'answer' || (turn === 'frame' && !rig.middle)) answer(sec, p0, p1, at, how, c, mood, look, 1);
      else if (turn === 'frame') {
        const side = cast.pick(1, { mood, avoid: [look.key] }), w = wear(side, 'side', { ...how, dir });
        for (const lane of ['left', 'right']) add(lane, side, at(p0), at(p1), structuredClone(w), { ...c });
      }
    });
  }

  /** Call and response: the left, then the right, bar by bar (two bars when they are short), over the main picture. */
  function answer(sec, b0, b1, at, how, c, mood, main, bright) {
    const step = an.barLen < 1.45 || s.intensity === 'calm' ? 2 : 1, look = cast.pick(1, { mood, avoid: [main.key] });
    const w = wear(look, 'side', { ...how, bright: how.bright * bright, dir });
    for (let b = Math.max(sec.bar0, b0), k = 0; b < b1; b += step, k++) add(k % 2 ? 'right' : 'left', look, at(b), at(Math.min(b1, b + step)), structuredClone(w), { ...c });
  }

  // ---- what no section plan knows about: sounds on one side, and sweeps
  if (s.stereo && an.sides?.length) {
    if (sides) followed.sides = oneSided(cues, an.sides, { cast, secs, coloursOf, moodOf, add, beatLen });
    else {
      const lean = leanCurve(an.sides, LEAN_DEPTH[s.intensity] * leanSign);
      followed.sides = an.sides.length;
      for (const c of cues) { const keys = curveKeys(lean, c.start, c.duration); if (keys) (c.anim ??= {}).posX = { ease: 'linear', keys }; }
    }
  }
  if (s.sweeps && an.sweeps?.length && an.glide?.v?.length) {
    // where they come thick and fast it is the tune that goes up and down, not a sweep
    const tune = secs.filter((x) => { const n = an.sweeps.filter((w) => w.t0 >= x.t && w.t0 < x.end).length; return n > 3 && n > CROWDED * (x.end - x.t); });
    const path = simplify(an.glide.v, an.glide.fps, 0.16).map((p) => ({ t: p.t, v: p.v * SWEEP_DEPTH[s.intensity] }));
    for (const c of cues) {
      if (c.lane !== 'all' || c.anim?.posY || tune.some((x) => c.start >= x.t - 0.05 && c.start < x.end - 0.05) || !an.sweeps.some((w) => w.t1 > c.start + 0.3 && w.t0 < c.start + c.duration - 0.3)) continue; // (a clip without a sweep stays free of keyframes)
      const keys = curveKeys(path, c.start, c.duration);
      if (keys) (c.anim ??= {}).posY = { ease: 'linear', keys };
    }
    const led = cues.filter((c) => c.lane === 'all' && c.anim?.posY && secs.find((x) => c.start >= x.t - 0.05 && c.start < x.end)?.kind !== 'build');
    followed.sweeps = an.sweeps.filter((w) => led.some((c) => w.t1 > c.start + 0.3 && w.t0 < c.start + c.duration - 0.3)).length;
  }
  // the song ends, whatever it was doing: so does the light
  for (const c of cues) if (!c.fadeOut && c.start + c.duration > an.duration - 0.5) c.fadeOut = r3(Math.min(3, c.duration * 0.4));
  cues.sort((x, y) => x.start - y.start || (x.lane < y.lane ? -1 : x.lane > y.lane ? 1 : 0));
  return { cues, markers, palettes: dress.added, sections, followed, lanes: ['left', 'right', 'all'] };
}

/**
 * A sound on one side changes only that side's lasers, for as long as it lasts:
 * a clip on that side's track, which wins over whatever that track had there.
 * Returns how many sounds got one.
 */
function oneSided(cues, sounds, { cast, secs, coloursOf, moodOf, add, beatLen }) {
  // two moments with less than half a beat between them are one (anything shorter only flickers)
  const moments = [];
  for (const m of sounds) {
    const p = moments[moments.length - 1];
    if (p && p.side === m.side && m.t0 - p.t1 < Math.max(0.3, beatLen / 2)) p.t1 = m.t1;
    else moments.push({ ...m });
  }
  const looks = new Map(); // the clip on the main track -> the look of the sounds over it: the same bell, the same picture
  let n = 0;
  for (const m of moments) {
    const lane = m.side === 'L' ? 'left' : 'right';
    const main = cues.find((c) => c.lane === 'all' && m.t0 >= c.start - 0.05 && m.t0 < c.start + c.duration);
    const si = secs.findIndex((x) => m.t0 >= x.t - 0.05 && m.t0 < x.end);
    if (!main || si < 0 || m.t1 - m.t0 < 0.3) continue; // dark (just before a drop): stay dark
    const t1 = Math.min(m.t1, secs[si].end);
    for (const c of [...cues]) { // make room on that track
      if (c.lane !== lane || c.start >= t1 || c.start + c.duration <= m.t0) continue;
      const end = c.start + c.duration;
      if (end - t1 > 0.25) cues.push({ ...structuredClone(c), start: r3(t1), duration: r3(end - t1) });
      if (m.t0 - c.start > 0.25) c.duration = r3(m.t0 - c.start);
      else cues.splice(cues.indexOf(c), 1);
    }
    const mood = moodOf(secs[si]), look = looks.get(main) || cast.pick(1, { mood, avoid: [main.pattern] });
    looks.set(main, look);
    // it stands out, but only as far as the moment allows: a whisper in a break isn't a drop
    const room = { drop: 1, verse: 0.75, build: 0.75 }[secs[si].kind] ?? 0.5;
    add(lane, look, m.t0, t1, wear(look, 'side', { energy: secs[si].energy, bright: MOOD_STYLE[mood].bright * room }), colour(coloursOf(si), 'b'));
    n++;
  }
  return n;
}

/** One projector: the picture slides towards each one-sided sound and back. [{ t, v }] */
function leanCurve(sounds, depth) {
  const pts = [];
  const put = (t, v) => { if (!pts.length || t > pts[pts.length - 1].t + 1e-3) pts.push({ t, v }); };
  for (const m of sounds) {
    const v = (m.side === 'L' ? -1 : 1) * depth * (0.6 + 0.4 * m.amount), t1 = Math.max(m.t0 + 0.09, m.t1);
    put(m.t0, 0); put(m.t0 + 0.08, v); put(t1, v); put(t1 + 0.3, 0);
  }
  return pts;
}

/** A sampled curve -> the few points that draw it (Douglas–Peucker). [{ t, v }] */
function simplify(v, fps, tol) {
  const n = v.length;
  if (!n) return [];
  const keep = new Uint8Array(n);
  keep[0] = keep[n - 1] = 1;
  const stack = [[0, n - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    let worst = 0, at = -1;
    for (let i = a + 1; i < b; i++) {
      const d = Math.abs(v[i] - (v[a] + ((v[b] - v[a]) * (i - a)) / (b - a)));
      if (d > worst) { worst = d; at = i; }
    }
    if (worst > tol) { keep[at] = 1; stack.push([a, at], [at, b]); }
  }
  const out = [];
  for (let i = 0; i < n; i++) if (keep[i]) out.push({ t: i / fps, v: v[i] });
  return out;
}

/** A song-long curve ([{ t, v }], straight between points) as one cue's keys; null where it rests. */
function curveKeys(pts, t0, dur) {
  if (!pts.length) return null;
  const at = (t) => {
    if (t <= pts[0].t) return pts[0].v;
    for (let i = 1; i < pts.length; i++) {
      if (pts[i].t >= t) { const a = pts[i - 1], b = pts[i]; return a.v + ((b.v - a.v) * (t - a.t)) / (b.t - a.t || 1); }
    }
    return pts[pts.length - 1].v;
  };
  const keys = [{ t: 0, v: r3(at(t0)) }];
  for (const p of pts) if (p.t > t0 + 1e-3 && p.t < t0 + dur - 1e-3) keys.push({ t: r3((p.t - t0) / dur), v: r3(p.v) });
  keys.push({ t: 1, v: r3(at(t0 + dur)) });
  return keys.some((k) => Math.abs(k.v) >= 0.05) ? keys.filter((k, i) => !i || k.t - keys[i - 1].t > 0.004) : null;
}

// ------------------------------------------------------------ live

const LIVE_SWEEP_DEAD = 0.12; // octaves the brightness may wander from its recent average
const LIVE_SWEEP_FULL = 0.45; // octaves past that for (nearly) the full swing
const LIVE_SIDE_ON = 0.2;     // balance (0..1) that starts a one-sided moment…
const LIVE_SIDE_OFF = 0.08;   // …and ends it
const MOOD_BY_TIER = ['dreamy', 'dark', 'euphoric'];
const LOST = 1.5;             // seconds of silence before it plays on the beat alone
/** The values of a clip that says nothing about them. */
const PLAIN = { size: 1, rotX: 0, rotY: 0, rotZ: 0, posX: 0, posY: 0, color: [1, 1, 1], brightness: 1, trail: 0, points: 1, scan: 1, flow: 1 };

const DB = 1 / 80;            // one decibel, as AudioEngine.bands() counts

/**
 * One band, listened to with a memory: how far it is below its own loud level,
 * and where it is between two beats. So the volume knob, the microphone and the
 * mix don't matter, and music that is loud all evening stays "loud".
 */
class Ear {
  constructor() { this.top = null; this.now = 0; this.lo = this.hi = 0; this._a = this._b = 0; this._t = 0; }

  hear(v, dt) {
    const k = (tau) => 1 - Math.exp(-dt / tau);
    if (this.top == null) { this._a = this._b = this.lo = this.hi = v; this.top = v + 4 * DB; } // (the first sound may not be the loudest)
    // as loud as its loudest moment of about the last second: between two kicks it isn't quiet
    if ((this._t += dt) > 0.6) { this._t = 0; this._b = this._a; this._a = v; }
    this._a = Math.max(this._a, v);
    this.now = Math.max(this._a, this._b);
    this.top = this.now > this.top ? this.top + (this.now - this.top) * k(0.3) : this.top + (this.now - this.top) * k(60);
    // the ups and downs of the last seconds: kicks
    const back = k(4) * (this.hi - this.lo);
    this.hi = Math.max(v, this.hi - back);
    this.lo = Math.min(v, this.lo + back);
    const range = this.hi - this.lo, sure = clamp(range / (6 * DB), 0, 1);
    this.hit = sure * clamp((v - this.lo) / (range || 1), 0, 1) + (1 - sure) * 0.6; // hardly moving: no kicks to follow
  }

  /** Decibels below its loud level (a band that is gone counts as 24). */
  get below() { return clamp((this.top - this.now) / DB, 0, 24); }
}

/**
 * Live mode. Call update() every frame with the clock and the current band
 * levels; read cueFor(i) for what projector i should draw: an ordinary laser
 * cue (pattern, params, moves, colorRef), so the engine draws it like any other.
 *
 * follow(show) hands it the show generateShow() wrote for the loaded song: while
 * that song plays, live Auto simply runs it, so it knows the drop is coming.
 * Everything else here is for music it has never heard.
 */
export class LiveDirector {
  /** Beats a second it hears (0: it doesn't know yet). */
  get pace() { return this._pace || 0; }

  /** palettes: the show's, for the first look (later ones come with update). */
  constructor(settings = AUTO_DEFAULTS, seed = Date.now() & 0xffff, palettes = []) {
    this.settings = normalizeAutoSettings(settings);
    this.rand = rng(seed);
    this.cast = new Casting(this.settings, this.rand);
    this.tier = 1;         // 0 quiet, 1 verse, 2 the big moment
    this.beat = 0;
    this.changes = 0;
    this.lanes = null;     // per projector: 0 left, 1 right, anything else the main picture (set by the app)
    this.leanSign = 1;     // −1: the single projector's Position X runs against the audience's left → right
    this.tracks = null;    // which projectors each of the four tracks of rays is for (core/rigs.js rayTracks; set by the app)
    this.voices = 1;       // …and how many groups of projectors that are
    this.clock = 0;        // seconds it has been improvising: the time its own clips count in
    this.side = null;      // 'L' | 'R' while a sound sits on one side
    this.glide = 0;        // −1..1: where sweeps have taken the pictures (Position Y)
    this.show = null;      // the loaded song's own show (see follow): { cues, sections }
    this._now = null;      // its clips right now, by lane
    this._ears = { bass: new Ear(), mid: new Ear(), high: new Ear() };
    this._slow = 0.5;      // ~3 s loudness: picks the tier
    this._fast = 0.5;      // ~0.2 s: catches drops
    this._full = 0;        // seconds at full power without a break…
    this._rest = 0;        // …and what is left of the rest that follows
    this._bass = 0;        // the pulse: up at once, then falling
    this._silent = 1e9;    // seconds since we last heard sound
    this._cool = 2;        // seconds before a drop / breakdown can trigger (none right at the start)
    this._lastBar = null;
    this._bars = 0;        // bars this look has been on
    this._due = null;      // the beat a sudden change waits for
    this._bFast = this._bSlow = 0;
    this._bOn = false;
    this._lean = this._leanSlow = this._leanX = 0;
    this._sideT = 0;
    this._cues = [this._cue(0), this._cue(1), this._cue(2)]; // main, left, right
    this._pals = palettes; // the show's palettes
    this._rays = new LiveRays(this.rand); // style 'middle'
    this._change();
  }

  /**
   * The show to run while its song plays: what generateShow() returned (null:
   * improvise). palettes: the show's, to look its colours up in; tracks: which
   * projectors each of the lanes v0, v1… is for (core/rigs.js rayTracks).
   */
  follow(show, palettes = [], tracks = []) {
    this._now = null;
    this.show = null;
    if (!show?.cues.length) return;
    const all = [...palettes, ...show.palettes];
    // a generated clip only says what is special about it: complete it, so it can be drawn as it is
    const whole = (c, i) => {
      const mix = paletteMix(all, c.colorRef), from = paletteColor(all, c.colorRef) || PLAIN.color, anim = c.colorRef?.mode === 'blend' ? { ...c.anim, color: { ease: 'out', keys: [{ t: 0, v: from }, { t: 1, v: paletteColor(all, c.colorRef, 0, 1) || from }] } } : c.anim;
      return { ...c, id: `auto-s${i}`, kind: 'laser', params: { ...PLAIN, ...c.params, color: from }, colorRef: null, ...(mix ? { mix } : {}), ...(anim ? { anim } : {}) };
    };
    this.show = { sections: show.sections, lanes: show.lanes, tracks, cues: show.cues.map(whole) };
  }

  /** How loud it is now, 0..1 (the meter in the Live panel). */
  get level() { return this.silent ? 0 : clamp(this._fast, 0, 1); }

  /** Nothing to hear for a while? */
  get silent() { return this._silent > LOST; }

  /** Lasers left and right of each other? Otherwise one-sided sounds lean the picture. */
  get two() { return this.settings.alternate && !!this.lanes && this.lanes.includes(0) && this.lanes.includes(1); }

  setSettings(s) {
    const next = normalizeAutoSettings(s);
    if (JSON.stringify(next) === JSON.stringify(this.settings)) return; // e.g. an undo that didn't touch Auto
    this.settings = next;
    this.cast = new Casting(next, this.rand);
    this._change();
  }

  _cue(i) {
    return { id: `auto-${i}`, kind: 'laser', pattern: 'beam-fan', start: 0, duration: 1e9, lane: -1, track: null, moves: {}, params: { ...PLAIN }, colorRef: null };
  }

  /** New pictures for the tier we are in. */
  _change() {
    const mood = this.settings.mood !== 'auto' ? this.settings.mood : MOOD_BY_TIER[this.tier], push = PUSH[this.settings.intensity];
    const avoid = this._cues.map((c) => c.pattern), dir = this.changes % 2 ? -1 : 1, how = { energy: this._slow, speed: push.speed, dir, bright: 1 };
    const main = this.cast.pick(this.tier, { mood, avoid }), side = this.cast.pick(1, { mood, avoid: [main.key, ...avoid] });
    this._worn = [wear(main, ['quiet', 'verse', 'drop'][this.tier], how), wear(side, 'side', how), wear(side, 'side', { ...how, dir: -dir })];
    const set = new Wardrobe({ palettes: this._pals, settings: this.settings, rand: this.rand }).colours(0, mood, [this._set]);
    this._set = set; // (the same rules as a written show: a rich colour for the picture, a second one for the sides)
    [main, side, side].forEach((l, i) => { Object.assign(this._cues[i], { pattern: l.key, moves: this._worn[i].moves }); const [x, y] = i ? [set.c, set.a] : [set.a, set.b]; this._cues[i].params.color = l.guest ? [1, 1, 1] : set.pal.colors[x].slice(); this._cues[i].mix = l.guest || x === y ? null : { colors: [set.pal.colors[x], set.pal.colors[y]] }; });
    this._look = this.changes % 4; // how the sides take part
    this.changes++;
    this._bars = 0;
  }

  /** The time its clips are in: the song's while it runs that song's own show, else its own. */
  at(time) { return this._now ? time : this.clock; }

  /** The four colours rays are thrown in now. */
  get _rayColours() {
    const mood = this.settings.mood !== 'auto' ? this.settings.mood : MOOD_BY_TIER[this.tier], key = `${mood}|${this.settings.palette}|${this._pals.length}`;
    if (key !== this._rayKey) { this._rayKey = key; this._rayPal = new Wardrobe({ palettes: this._pals, settings: this.settings, rand: this.rand, moods: RAY_PALETTES }).palette(mood); }
    const all = this._rayPal.colors;
    return [0, 1, 2, 3].map((k) => all[k % all.length]);
  }

  /** Bars per change right now. */
  get every() {
    const s = this.settings;
    return s.every !== 'auto' ? s.every : clamp([8, 8, 4][this.tier] * PUSH[s.intensity].hold, 2, 16);
  }

  /** The pattern on the main track now (the Live panel names it). */
  get patterns() { const n = this._now; return n ? [this._main?.pattern, (n.left || n.right || this._main)?.pattern] : [this._cues[0].pattern, this._cues[1].pattern]; }

  /**
   * beat: song beat number (float); time: the song's time in seconds while it
   * plays (null = improvise); bands: { bass, mid, high } — any scale, louder is
   * more —, optionally bright (octaves, 0 = unknown), or null; lean: −1 left … 1
   * right (0 = centred / unknown); pulse: how clear a beat there is, 0..1 (null =
   * unknown): without one it never goes to full power; dt: seconds since last frame.
   */
  update({ beat, time = null, bands, lean = 0, pulse = null, dt, palettes = [] }) {
    this.beat = beat;
    this._pals = palettes;
    const s = this.settings, push = PUSH[s.intensity];
    dt = clamp(dt || 0, 0, 0.1);
    const k = (tau) => 1 - Math.exp(-dt / tau);
    const b = bands || { bass: 0, mid: 0, high: 0 }, ears = this._ears;
    const quiet = Math.max(b.bass, b.mid, b.high) < 0.35; // −67 dB: a room with nothing playing
    this._silent = quiet ? this._silent + dt : 0;
    const lost = this.silent; // no sound for a while: keep going on the beat, at a medium level
    if (!quiet) for (const key in ears) ears[key].hear(b[key], dt);
    const bass = quiet ? 0 : ears.bass.hit, high = quiet ? 0 : ears.high.hit;
    const loud = lost ? 0.5 : quiet ? 0 : clamp(1 - (0.5 * ears.bass.below + 0.3 * ears.mid.below + 0.2 * ears.high.below) / 12, 0, 1);
    this._slow += (loud - this._slow) * k(3);
    this._fast += (loud - this._fast) * k(0.2);
    this._bass = Math.max(bass, this._bass * Math.exp(-dt / 0.12));
    this.clock += dt;
    const last = this._lastBeat ?? beat, pace = dt > 0 ? (beat - last) / dt : 0; // beats a second, as they come in
    this._lastBeat = beat;
    if (pace > 0.5 && pace < 6) this._pace = this._pace ? this._pace + (pace - this._pace) * k(1) : pace;
    this._cool = Math.max(0, this._cool - dt);
    if (this.show && time != null) { this._play(time); return; } // it knows this song: no need to guess
    this._now = null;

    // ---- when to change: a drop or a breakdown on the next beat, anything else on a bar line
    const e = this._slow + { calm: -0.12, balanced: 0, wild: 0.12 }[s.intensity], steady = pulse == null || lost || pulse > 0.12;
    // music that never lets up gets its rests from us, or full power stops meaning anything
    this._full = this.tier === 2 ? this._full + dt : 0;
    this._rest = this._full > 70 ? 15 : Math.max(0, this._rest - dt);
    const want = e > 0.72 && !this._rest && steady ? 2 : e > 0.36 ? 1 : 0;
    if (!this._cool && steady && this._fast > 0.6 && this._fast > this._slow + 0.22) { this._cool = 8; this.tier = s.intensity === 'calm' ? 1 : 2; this._slow = this._fast; this._due = Math.ceil(beat - 0.15); }
    else if (!this._cool && !lost && this._fast < this._slow - 0.3) { this._cool = 4; this._slow = this._fast + 0.05; this.tier = this._slow > 0.34 ? 1 : 0; this._due = Math.ceil(beat - 0.15); }
    if (this._due != null && beat >= this._due) { this._due = null; this._change(); }
    const bar = Math.floor(beat / 4);
    if (this._lastBar == null || bar < this._lastBar) this._lastBar = bar; // seek back / start
    if (bar > this._lastBar) {
      this._bars += bar - this._lastBar;
      this._lastBar = bar;
      if (this._bars >= this.every || (want !== this.tier && this._bars >= 2 && bar % 4 === 0)) { this.tier = want; this._change(); }
    }

    // ---- sweeps: the brightness now against its own last few seconds; past a dead zone the pictures glide with it
    if (s.sweeps && b.bright > 0 && !quiet) {
      if (!this._bOn) { this._bFast = this._bSlow = b.bright; this._bOn = true; }
      this._bFast += (b.bright - this._bFast) * k(0.25);
      this._bSlow += (b.bright - this._bSlow) * k(3);
    } else if (lost) this._bOn = false;
    const off = this._bOn && s.sweeps ? this._bFast - this._bSlow : 0, over = Math.abs(off) - LIVE_SWEEP_DEAD;
    this.glide += ((over > 0 ? Math.sign(off) * Math.tanh(over / LIVE_SWEEP_FULL) : 0) - this.glide) * k(0.15);

    // ---- one-sided sounds: the balance against the mix's own slow lean
    const bal = s.stereo && !quiet ? lean : 0;
    this._lean += (bal - this._lean) * k(0.06);
    this._leanSlow += (bal - this._leanSlow) * k(8);
    const tilt = this._lean - this._leanSlow;
    this._sideT += dt;
    if (this.side) { if (this._sideT > 0.25 && ((tilt > 0) !== (this.side === 'R') || Math.abs(tilt) < LIVE_SIDE_OFF)) { this.side = null; this._sideT = 0; } }
    else if (Math.abs(tilt) < LIVE_SIDE_ON) this._sideT = 0;
    else if (this._sideT >= 0.1) { this.side = tilt > 0 ? 'R' : 'L'; this._sideT = 0; }
    this._leanX += ((this.side && !this.two ? (this.side === 'L' ? -1 : 1) * LEAN_DEPTH[s.intensity] * this.leanSign : 0) - this._leanX) * k(0.08);

    // ---- the pictures: what they wear, and the kick on top (the beat itself, when there is nothing to hear)
    const hit = lost ? Math.exp(-(beat - Math.floor(beat)) * 4) : this._bass, deep = [0.15, 0.4, 0.65][this.tier] * push.amount;
    this._cues.forEach((c, i) => {
      const w = this._worn[i].params, dip = clamp(i ? deep * 1.2 : deep, 0, 0.9);
      c.params.size = clamp(w.size * (1 + 0.3 * deep * (hit - 0.3)), 0.3, 1.6);
      c.params.brightness = clamp(w.brightness * (1 - dip + dip * hit) * (0.75 + 0.25 * (lost ? 1 : Math.max(high, this._fast))), 0.05, 1);
      c.params.flow = w.flow;
      c.params.trail = w.trail ?? 0;
      c.params.posY = this.glide * SWEEP_DEPTH[s.intensity];
      c.params.posX = this._leanX;
    });
    if (s.style === 'middle') this._rays.update({ bands: lost ? null : b, beat, beatLen: 1 / (this._pace || 2), tier: this.tier, clock: this.clock, dt, colours: this._rayColours, intensity: s.intensity, voices: this.voices });
  }

  /** The loaded song's show at `time`: the clip on each track. */
  _play(time) {
    const now = {};
    let main = null; // the picture on every laser, or, where each group has its own, the newest one
    for (const c of this.show.cues) if (time >= c.start && time < c.start + c.duration) { now[c.lane] = c; if (c.lane !== 'left' && c.lane !== 'right') main = c; }
    if (this._now && main !== this._main) this.changes++;
    this._now = now;
    this._main = main;
    this._part = this.show.sections.filter((x) => time >= x.t).pop()?.name || '';
  }

  /**
   * What projector i draws (null: dark). The sides join the main picture's
   * lasers, or answer each other, or wait — and always speak up for a sound of their own.
   */
  cueFor(i) {
    const lane = this.settings.alternate && this.two ? this.lanes[i] : -1, side = lane === 0 ? 1 : lane === 1 ? 2 : 0;
    if (this._now) {
      const own = this.show.lanes.filter((l) => l[0] === 'v' && this.show.tracks[+l.slice(1)]?.includes(i)).map((l) => this._now[l]); // (the uppermost first)
      return own.length ? own.find(Boolean) ?? null : (side && this._now[side === 1 ? 'left' : 'right']) || this._now.all || null;
    }
    if (this.settings.style === 'middle') {
      for (let k = 3; k >= 0; k--) { const c = this._rays.at(k, this.clock); if (c && (!this.tracks || this.tracks[k].includes(i))) return c; } // (the uppermost first)
      return null;
    }
    if (!side) return this._cues[0];
    if (this.side) return this.side === (side === 1 ? 'L' : 'R') ? this._cues[side] : this._cues[0];
    if (this.tier < 2 || this._look === 1) return this._cues[0];
    if (this._look % 2 === 0 && this.lanes.some((x) => x !== 0 && x !== 1)) return this._cues[side]; // framed
    return Math.floor(this.beat / 4) % 2 === side - 1 ? this._cues[side] : this._cues[0];             // answering
  }

  /** A word for the moment, for the Live panel: the part of the song it knows ("Drop 1"), else how much is going on. */
  get status() { return (this._now && this._part) || ['Calm', 'Medium', 'High'][this.tier]; }

  /** Is it running the loaded song's own show? */
  get following() { return !!this._now; }
}
