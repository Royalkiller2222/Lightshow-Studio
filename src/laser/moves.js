// "Move with the music": ready-made movements for a laser cue. Switch one on
// and the picture pulses, spins or sways in time — no keyframes to draw.
//
// A cue holds them as `cue.moves = { pulse: { amount, every }, spin: {…} }`,
// at most one of each kind. They run on the song's beat (so every cue stays in
// step, and moving a cue keeps it on the beat) and on top of whatever the cue
// already does: its set values or its keyframes. "Follow the sound" listens to
// the song instead of counting it. Burst and Swish count from the clip's own
// start: put a clip on a note, and the light jumps with that note and lands softly.
//
// Pure functions of the beat and the sound's level: the same moment always
// looks the same, also when paused or scrubbing. No DOM; Node-testable.

const TAU = Math.PI * 2;
const frac = (x) => x - Math.floor(x);
const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

/** How often something happens, in beats (4 = a bar). */
export const RATES = [
  { key: 0.25, label: '4 × a beat' },
  { key: 0.5, label: '2 × a beat' },
  { key: 1, label: 'Every beat' },
  { key: 2, label: 'Every 2 beats' },
  { key: 4, label: 'Every bar' },
  { key: 8, label: 'Every 2 bars' },
  { key: 16, label: 'Every 4 bars' },
  { key: 32, label: 'Every 8 bars' },
];

/** What "Follow the sound" can listen to. */
export const SOUNDS = [
  { key: 'bass', label: 'The bass' },
  { key: 'mid', label: 'The mids' },
  { key: 'high', label: 'The highs' },
];

/** A hit on every beat: 1 at once, then falling away. */
const hit = (beat, every, fall = 4) => Math.exp(-frac(beat / every) * fall);

/**
 * How far something thrown at the clip's start still has to go: 1 at once, then
 * mostly there in no time and drifting on towards 0 for the rest of the clip. That
 * soft landing is what makes one look flow into the next. clip: { t, d } seconds
 * since its start, and its length.
 */
const throwLeft = ({ t, d }) => { const x = t / clamp(d * 0.2, 0.05, 1.1); return 0.78 * Math.exp(-x) + 0.22 * Math.exp(-0.32 * x); };
const LONG_AGO = { t: 1e6, d: 4 };

/**
 * The moves. Each changes the cue's values for one moment:
 *   apply(p, beat, m, hear, clip) — p: a copy of the values, safe to change;
 *   beat: beats since bar 1; m: { amount 0..1, every (beats), dir ±1, to };
 *   hear: { bass, mid, high } 0..1 now; clip: { t, d } seconds since the clip
 *   began, and its length.
 * `rates`: which "how often" choices make sense (null: it happens once, or all
 * the time); `dir`: it has a direction.
 */
export const MOVES = [
  {
    key: 'pulse', label: 'Pulse', hint: 'Jumps bigger on the beat, then settles back',
    defaults: { amount: 0.5, every: 1 }, rates: [0.5, 1, 2, 4],
    apply(p, beat, m) { p.size *= 1 + 0.7 * m.amount * hit(beat, m.every); },
  },
  {
    key: 'flash', label: 'Flash', hint: 'Bright on the beat, then fades',
    defaults: { amount: 0.8, every: 1 }, rates: [0.25, 0.5, 1, 2, 4],
    apply(p, beat, m) { p.brightness *= 1 - m.amount + m.amount * hit(beat, m.every, 3); },
  },
  {
    key: 'spin', label: 'Spin', hint: 'Turns round and round', dir: true, noAmount: true, everyLabel: 'One turn',
    defaults: { amount: 1, every: 16, dir: 1 }, rates: [2, 4, 8, 16, 32],
    apply(p, beat, m) { p.rotZ += (m.dir || 1) * TAU * frac(beat / m.every); },
  },
  {
    key: 'swing', label: 'Swing', hint: 'Turns left and right like a pendulum, furthest out on the beat',
    defaults: { amount: 0.5, every: 4 }, rates: [1, 2, 4, 8, 16],
    apply(p, beat, m) { p.rotZ += 1.7 * m.amount * Math.cos((TAU * beat) / m.every); },
  },
  {
    key: 'sway', label: 'Sway', hint: 'Swings from side to side',
    defaults: { amount: 0.5, every: 8 }, rates: [2, 4, 8, 16, 32],
    apply(p, beat, m) { p.posX += 0.7 * m.amount * Math.sin((TAU * beat) / m.every); },
  },
  {
    key: 'bounce', label: 'Bounce', hint: 'Hops up and lands on the beat',
    defaults: { amount: 0.5, every: 1 }, rates: [0.5, 1, 2, 4],
    apply(p, beat, m) { p.posY += 0.55 * m.amount * Math.sin(Math.PI * frac(beat / m.every)); },
  },
  {
    key: 'breathe', label: 'Breathe', hint: 'Slowly grows and shrinks',
    defaults: { amount: 0.5, every: 8 }, rates: [2, 4, 8, 16, 32],
    apply(p, beat, m) { p.size *= 1 - 0.55 * m.amount * (0.5 + 0.5 * Math.cos((TAU * beat) / m.every)); },
  },
  {
    key: 'turn', label: 'Turn over', hint: 'Turns the picture in 3D, like a card',
    defaults: { amount: 0.6, every: 8 }, rates: [2, 4, 8, 16, 32],
    apply(p, beat, m) { p.rotY += 1.3 * m.amount * Math.sin((TAU * beat) / m.every); },
  },
  {
    key: 'draw', label: 'Draw', hint: 'Draws itself, again and again', noAmount: true,
    defaults: { amount: 1, every: 4 }, rates: [1, 2, 4, 8],
    apply(p, beat, m) { p.points *= clamp(frac(beat / m.every) * 1.4, 0.02, 1); },
  },
  {
    key: 'strobe', label: 'Strobe', hint: 'Fast on and off',
    defaults: { amount: 1, every: 0.25 }, rates: [0.25, 0.5, 1],
    apply(p, beat, m) { if (frac(beat / m.every) >= 0.5) p.brightness *= 1 - m.amount; },
  },
  {
    key: 'follow', label: 'Follow the sound', short: 'Follow', hint: 'Brighter and bigger when the sound is louder', sound: true,
    defaults: { amount: 0.7, to: 'bass' }, rates: null,
    apply(p, beat, m, hear) {
      const v = hear ? hear[m.to] || 0 : 0;
      p.brightness *= 1 - m.amount + m.amount * v;
      p.size *= 1 + 0.4 * m.amount * (v - 0.4);
    },
  },
  {
    key: 'burst', label: 'Burst', hint: 'Bursts open when the clip starts, white-hot, then glides to a stop',
    defaults: { amount: 1 }, rates: null,
    apply(p, beat, m, hear, clip) {
      p.size *= 1 - 0.94 * m.amount * throwLeft(clip);
      const hot = m.amount * Math.exp(-clip.t / clamp(clip.d * 0.1, 0.04, 0.3));
      const white = (rgb) => rgb.map((c) => c + (1 - c) * 0.55 * hot);
      p.color = white(p.color);
      if (p.mix) p.mix = { ...p.mix, colors: p.mix.colors.map(white) };
      p.brightness *= 1 + 0.6 * hot;
    },
  },
  {
    key: 'swish', label: 'Swish', hint: 'Sweeps in from the side when the clip starts', dir: true,
    defaults: { amount: 0.6, dir: 1 }, rates: null,
    apply(p, beat, m, hear, clip) { p.rotZ += (m.dir || 1) * Math.PI * m.amount * throwLeft(clip); },
  },
];

export const MOVE_BY_KEY = Object.fromEntries(MOVES.map((m) => [m.key, m]));

/** Fresh settings for a move that was just switched on. */
export function newMove(key) { return { ...MOVE_BY_KEY[key].defaults }; }

export function hasMoves(cue) { if (cue.moves) for (const _ in cue.moves) return true; return false; }

/** Run every move of `moves` on the values in `p` (which is changed). clip: see MOVES (none: it began long ago). */
export function applyMoves(moves, p, beat, hear = null, clip = LONG_AGO) {
  for (const def of MOVES) {
    const m = moves[def.key];
    if (m) def.apply(p, beat, m, hear, clip);
  }
  p.size = clamp(p.size, 0, 3);
  p.brightness = clamp(p.brightness, 0, 1);
  return p;
}

/** Clean saved moves: unknown kinds and bad values dropped. Undefined when none are left. */
export function normalizeMoves(moves) {
  if (!moves || typeof moves !== 'object') return undefined;
  const out = {};
  for (const def of MOVES) {
    const m = moves[def.key];
    if (!m || typeof m !== 'object') continue;
    const d = def.defaults;
    const n = { amount: Number.isFinite(m.amount) ? clamp(m.amount, 0, 1) : d.amount };
    if (def.rates) n.every = def.rates.includes(m.every) ? m.every : d.every;
    if (def.dir) n.dir = m.dir === -1 ? -1 : 1;
    if (def.sound) n.to = SOUNDS.some((s) => s.key === m.to) ? m.to : d.to;
    out[def.key] = n;
  }
  return Object.keys(out).length ? out : undefined;
}
