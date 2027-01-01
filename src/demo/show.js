// The demo show, written by hand to the demo song (song.js): what this app can
// do, in 78 seconds. It is an ordinary show file (core/project.js) with bars
// instead of seconds, so it can be opened, changed and saved like any other.
//
// It goes by the same rules as Auto (auto/director.js): a beam or two while the
// song is small, beams closing in and climbing through a build, a beat of
// darkness, one hit where everything fires at once, and only then the full room.
// Each bell in the break lights the laser on the side it rings from.

import { BPM, SONG_NAME, DURATION, BELLS } from './song.js';
import { defaultPalettes } from '../laser/palettes.js';

/** Bars to seconds. */
const at = (bar) => Math.round(((bar * 240) / BPM) * 1000) / 1000;

const COLOURS = { cyan: 0, pink: 1, gold: 2, violet: 3, white: 4 };
const PALETTE = { id: 'night-drive', name: 'Night drive', colors: [[0.05, 0.85, 1], [1, 0.05, 0.6], [1, 0.6, 0.05], [0.5, 0.2, 1], [1, 1, 1]] };

const LEFT = 0, RIGHT = 1, LASERS = 2, HEADS = 3, SPARKS = 4; // the tracks, top first

/** One colour ('cyan'), or several at once ('cyan+pink'). */
const inColours = (names) => { const of = names.split('+').map((n) => COLOURS[n]); return { palette: PALETTE.id, mode: of.length > 1 ? 'mix' : 'pick', index: of[0], ...(of.length > 1 ? { of } : {}), every: of.length > 1 ? 0 : 1, fade: false }; };
/** A laser clip from bar to bar. params: its size, brightness, flow, trail…; more: moves, anim, fades (seconds). */
const laser = (track, from, to, pattern, colour, params = {}, more = {}) => ({
  kind: 'laser', track, pattern, start: at(from), duration: Math.round((at(to) - at(from)) * 1000) / 1000,
  params: { flow: 1, ...params }, colorRef: inColours(colour), ...more,
});
/** The same clip on the left and the right laser. */
const sides = (...clip) => [laser(LEFT, ...clip), laser(RIGHT, ...clip)];
/** A look for the moving heads: how bright, what colour, how they move. */
const heads = (name, from, to, intensity, colour, move, more = {}) => ({
  kind: 'fixture', track: HEADS, name, start: at(from), duration: Math.round((at(to) - at(from)) * 1000) / 1000,
  layers: [intensity, colour, move].filter(Boolean).map(([effectKey, params]) => ({ effectKey, params })), ...more,
});
const still = (a, b) => ({ ease: 'linear', keys: [{ t: 0, v: a }, { t: 1, v: b }] });
const rgb = (name) => PALETTE.colors[COLOURS[name]];

const pulse = (amount, every = 1) => ({ pulse: { amount, every } });
const flash = (amount, every = 1) => ({ flash: { amount, every } });
const spin = (every, dir = 1) => ({ spin: { amount: 1, every, dir } });
const sway = (amount, every) => ({ sway: { amount, every } });
const turn = (amount, every) => ({ turn: { amount, every } });

/** Four bars that lead to a drop: beams close in, climb and get brighter, then strobe. The last beat is dark. */
const build = (b, pattern, dir) => [
  laser(LASERS, b, b + 2.5, pattern, 'gold+pink', { trail: 0.5 }, { moves: { ...flash(0.6), ...spin(32, dir) }, anim: { size: still(1.15, 0.7), posY: still(-0.3, 0.15), brightness: still(0.35, 0.85) } }),
  laser(LASERS, b + 2.5, b + 3.75, 'twin-beams', 'white+gold', { size: 0.5, trail: 0.4 }, { moves: { strobe: { amount: 1, every: 0.25 }, ...spin(4, dir) }, anim: { posY: still(0.15, 0.5) } }),
  heads('Racing up', b, b + 2.5, ['i-chase', { size: 0.5, base: 0.02, division: 0.5 }], ['c-static', { color: rgb('gold') }], ['p-wave', { size: 0.15, division: 4, spread: 0.5, tilt: 0.64 }]),
  heads('Strobe', b + 2.5, b + 3.75, ['i-wave', { shape: 'square', division: 0.25, duty: 0.25, size: 0.8 }], ['c-static', { color: rgb('white') }], ['p-static', { pan: 0.5, tilt: 0.58 }]),
];
/** The first bar of a drop: every laser on one picture, sparks, lights full. Then it falls away. */
const hit = (b, colour) => [
  laser(LASERS, b, b + 1, 'ray-burst', `${colour}+pink+cyan`, { size: 1.2 }, { moves: spin(16), fadeOut: 1.4 }),
  heads('Hit', b, b + 1, ['i-flat', { size: 1 }], ['c-static', { color: rgb(colour) }], ['p-static', { pan: 0.5, tilt: 0.5 }], { fadeOut: 1.5 }),
  { kind: 'fixture', track: SPARKS, name: 'Cold sparks', start: at(b), duration: at(1), layers: [{ effectKey: 'sparks', params: { size: 0.8 } }] },
];
/** The bells in the break: the laser on the side one rings from answers. */
const bells = BELLS.map(([beat, , side]) => laser(side < 0 ? LEFT : RIGHT, 20 + beat / 4, 20 + beat / 4 + 0.45, 'beam-ring', 'gold+pink', { size: 0.55 }, { fadeOut: 0.7 }));

const CUES = [
  // Intro: three beams, hardly moving
  laser(LASERS, 0, 4, 'single-beam', 'violet', { size: 0.7, brightness: 0.6, flow: 0.25, trail: 1 }, { moves: sway(0.35, 32), fadeIn: 3, fadeOut: 1 }),
  // Groove: a fan that jumps on the beat, then beams all around
  laser(LASERS, 4, 6, 'beam-fan', 'cyan+violet', { size: 0.8, brightness: 0.75, flow: 0.5, trail: 0.5 }, { moves: { ...pulse(0.4), ...sway(0.35, 16) } }),
  laser(LASERS, 6, 8, 'split-fan', 'cyan+pink', { size: 0.9, brightness: 0.8, flow: 0.5, trail: 0.5 }, { moves: { ...pulse(0.5), ...sway(0.35, 16) } }),
  heads('Soft pulse', 4, 8, ['i-wave', { shape: 'rampdown', division: 1, size: 0.35, base: 0.04 }], ['c-static', { color: rgb('violet') }], ['p-wave', { size: 0.12, division: 16, spread: 0.5, tilt: 0.68 }], { fadeIn: 1 }),
  ...build(8, 'beam-ring', 1),

  // Drop
  ...hit(12, 'gold'),
  laser(LASERS, 13, 16, 'tunnel', 'cyan+violet', {}, { moves: { ...flash(0.5), ...turn(0.45, 8) } }),
  ...sides(13, 16, 'beam-fan', 'pink+gold', { size: 0.9, trail: 0.4 }, { moves: { ...flash(0.7), ...sway(0.45, 8) } }),
  laser(LASERS, 16, 18, 'wave-stack', 'pink+cyan', {}, { moves: { ...flash(0.5), ...spin(16) } }),
  laser(LASERS, 18, 20, 'star', 'cyan+pink', { trail: 0.5 }, { moves: { ...flash(0.5), ...spin(16, -1) } }),
  heads('Circle chase', 13, 16, ['i-chase', { division: 1, base: 0.05, size: 0.8 }], ['c-two', { color: rgb('cyan'), color2: rgb('pink') }], ['p-circle', { size: 0.15, division: 4, spread: 1 }]),
  heads('Sweep', 16, 20, ['i-wave', { shape: 'rampdown', division: 1, spread: 0.5, size: 0.8 }], ['c-two', { color: rgb('pink'), color2: rgb('cyan') }], ['p-wave', { size: 0.16, division: 8, spread: 0.5, tilt: 0.6 }]),

  // Break: a sheet of light breathes overhead, the bells ring left and right
  laser(LASERS, 20, 24, 'liquid-sky', 'violet+cyan', { size: 0.9, brightness: 0.45, flow: 0.25, posY: 0.1 }, { fadeIn: 1.5, fadeOut: 1 }),
  ...bells,
  heads('Glow', 20, 24, ['i-flat', { size: 0.12 }], ['c-static', { color: rgb('violet') }], ['p-wave', { size: 0.1, division: 16, spread: 0.5, tilt: 0.74 }], { fadeIn: 1.5, fadeOut: 1 }),
  ...build(24, 'dots', -1),

  // Drop, once more with everything
  ...hit(28, 'gold'),
  laser(LASERS, 29, 32, 'double-tunnel', 'pink+violet', { size: 1.1 }, { moves: { ...flash(0.5), ...spin(16) } }),
  ...sides(29, 32, 'beam-x', 'white+cyan', { size: 0.9, trail: 0.4 }, { moves: { ...flash(0.7), ...spin(16, -1) } }),
  laser(LASERS, 32, 34, 'triangle', 'cyan+violet', { size: 1.1, trail: 0.5 }, { moves: { ...flash(0.5), ...spin(8) } }),
  laser(LASERS, 34, 36, 'ray-burst', 'pink+cyan', { size: 1.1 }, { moves: { ...flash(0.5), ...spin(8, -1) } }),
  ...sides(34, 36, 'beam-fan', 'cyan+gold', { size: 1, trail: 0.4 }, { moves: { ...flash(0.8, 0.5), ...sway(0.45, 4) } }),
  heads('Circle chase', 29, 32, ['i-chase', { division: 1, base: 0.05, size: 0.8 }], ['c-two', { color: rgb('white'), color2: rgb('pink') }], ['p-circle', { size: 0.15, division: 4, spread: 1 }]),
  heads('Fast sweep', 32, 36, ['i-wave', { shape: 'rampdown', division: 1, spread: 0.5, size: 0.9 }], ['c-two', { color: rgb('cyan'), color2: rgb('gold'), division: 8 }], ['p-wave', { size: 0.18, division: 4, spread: 1, tilt: 0.6 }]),

  // Outro: back to three beams
  laser(LASERS, 36, DURATION / at(1), 'single-beam', 'violet', { size: 0.7, brightness: 0.6, flow: 0.25, trail: 1 }, { moves: sway(0.35, 32), fadeIn: 1, fadeOut: 6 }),
  heads('Glow', 36, 40, ['i-flat', { size: 0.12 }], ['c-static', { color: rgb('violet') }], ['p-wave', { size: 0.1, division: 16, spread: 0.5, tilt: 0.74 }], { fadeOut: 4 }),
];

/** Seconds: where it is at its best (behind the start screen it begins here). */
export const HIGHLIGHT = at(13);

export const DEMO_SHOW = {
  app: 'lightshow-studio', version: 5, room: { w: 14, d: 18, h: 6 },
  settings: { bpm: BPM, beatOffset: 0, haze: 0.6, brightness: 0.9, house: false },
  audioName: SONG_NAME, audioLength: Math.round(DURATION * 100) / 100,
  palettes: [PALETTE, ...defaultPalettes()],
  fixtures: [
    { type: 'laser', label: 'Laser left', pos: [-4.62, 5.22, -7.5], rot: [0, 0.2, 0] },
    { type: 'laser', label: 'Laser middle', pos: [0, 5.22, -7.5], rot: [0, 0, 0] },
    { type: 'laser', label: 'Laser right', pos: [4.62, 5.22, -7.5], rot: [0, -0.2, 0], laser: { flipX: true } },
    { type: 'moving-head', label: 'Moving head 1', pos: [-4.4, 5.4, -3], rot: [0, 0, 0], mirror: 6 },
    { type: 'moving-head', label: 'Moving head 2', pos: [-1.6, 5.4, -3], rot: [0, 0, 0], mirror: 5 },
    { type: 'moving-head', label: 'Moving head 3', pos: [1.6, 5.4, -3], rot: [0, 0, 0], mirror: 4 },
    { type: 'moving-head', label: 'Moving head 4', pos: [4.4, 5.4, -3], rot: [0, 0, 0], mirror: 3 },
    { type: 'cold-spark', label: 'Cold spark 1', pos: [-3, 0, -5.5], rot: [0, 0, 0], mirror: 8 },
    { type: 'cold-spark', label: 'Cold spark 2', pos: [3, 0, -5.5], rot: [0, 0, 0], mirror: 7 },
  ].map((f) => ({ universe: 1, startAddress: null, mirror: null, ...f })),
  tracks: [
    { name: 'Left laser', kind: 'laser', target: [0] },
    { name: 'Right laser', kind: 'laser', target: [2] },
    { name: 'All lasers', kind: 'laser' },
    { name: 'Moving heads', kind: 'fixture', groupId: 'movers' },
    { name: 'Sparks', kind: 'fixture', groupId: 'sparks' },
  ],
  cues: CUES,
  markers: [['Intro', 0], ['Groove', 4], ['Build', 8], ['Drop', 12], ['Break', 20], ['Build 2', 24], ['Drop 2', 28], ['Outro', 36]].map(([name, bar]) => ({ t: at(bar), name })),
};
