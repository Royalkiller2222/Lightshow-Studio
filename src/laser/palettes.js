// Named colour palettes and per-projector output settings for laser shows.
//
// A palette is a short list of colours saved with the show ("Ice", "Fire",
// "Club RGB" to start, plus any the user makes). A laser cue's colour can
// *reference* a palette instead of holding its own RGB: either one colour of
// it ("pick"), the whole palette stepping on the beat ("cycle"), one colour
// turning into another while the clip lasts ("blend"), or several of them at the
// same time, dealt out to the beams or running along the lines ("mix"). Editing a
// palette colour changes every cue that uses it — that's the point.
//
// Projector output is BEYOND's projection-zone idea in small: every laser
// projector scales, offsets, flips and brightness-limits whatever it is sent,
// after the cue's own parameters. Pure functions — unit-testable in Node.

export const PRESET_PALETTES = [
  { id: 'ice', name: 'Ice', colors: [[0.55, 0.9, 1], [0.1, 0.5, 1], [1, 1, 1], [0.35, 0.25, 1]] },
  { id: 'fire', name: 'Fire', colors: [[1, 0.12, 0], [1, 0.45, 0], [1, 0.8, 0.1], [1, 0, 0.15]] },
  { id: 'club', name: 'Club RGB', colors: [[1, 0, 0], [0, 1, 0.1], [0.05, 0.2, 1], [1, 0, 1]] },
];

/** One-click colours: what RGB lasers make well. */
export const LASER_COLORS = [
  { name: 'Red', c: [1, 0.05, 0.05] }, { name: 'Orange', c: [1, 0.38, 0.04] }, { name: 'Yellow', c: [1, 0.85, 0.1] },
  { name: 'Green', c: [0.12, 1, 0.2] }, { name: 'Mint', c: [0.15, 1, 0.65] }, { name: 'Cyan', c: [0.1, 0.85, 1] },
  { name: 'Blue', c: [0.12, 0.35, 1] }, { name: 'Purple', c: [0.55, 0.2, 1] }, { name: 'Pink', c: [1, 0.2, 0.75] },
  { name: 'White', c: [1, 1, 1] },
];

/** A fresh copy of the preset palettes (new shows start with these). */
export function defaultPalettes() { return structuredClone(PRESET_PALETTES); }

/** How often a cycling palette moves to its next colour, in beats. */
export const CYCLE_RATES = [
  { key: 0.5, label: 'Every ½ beat' },
  { key: 1, label: 'Every beat' },
  { key: 2, label: 'Every 2 beats' },
  { key: 4, label: 'Every bar' },
  { key: 8, label: 'Every 2 bars' },
];

export const MAX_COLORS = 8;

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const isRgb = (c) => Array.isArray(c) && c.length === 3 && c.every(Number.isFinite);

/** Clean a saved palette list; null if there's nothing usable. */
export function normalizePalettes(list) {
  if (!Array.isArray(list)) return null;
  const seen = new Set();
  const out = [];
  for (const p of list) {
    if (!p || typeof p.id !== 'string' || seen.has(p.id)) continue;
    const colors = (Array.isArray(p.colors) ? p.colors : []).filter(isRgb).slice(0, MAX_COLORS).map((c) => c.map(clamp01));
    if (!colors.length) continue;
    seen.add(p.id);
    out.push({ id: p.id, name: String(p.name || 'Palette'), colors });
  }
  return out;
}

/** A unique id for a new user palette. */
export function newPaletteId(palettes) {
  let n = palettes.length + 1;
  while (palettes.some((p) => p.id === `p${n}`)) n++;
  return `p${n}`;
}

/**
 * A cue's colour reference: { palette: id, mode: 'pick'|'cycle'|'blend'|'mix', index,
 * to (blend: the colour it ends in), of (mix: which colours, in the order they are
 * dealt out; none: all of them), every (beats; in a mix 0: they stay where they are),
 * fade }. Returns null when it doesn't point at a palette.
 */
export function normalizeColorRef(ref, palettes) {
  if (!ref || typeof ref.palette !== 'string') return null;
  if (palettes && !palettes.some((p) => p.id === ref.palette)) return null;
  const mix = ref.mode === 'mix', every = CYCLE_RATES.some((r) => r.key === ref.every) ? ref.every : mix ? 0 : 1;
  const of = mix && Array.isArray(ref.of) ? ref.of.filter((i) => Number.isInteger(i) && i >= 0 && i < MAX_COLORS).slice(0, MAX_COLORS) : [];
  return {
    palette: ref.palette,
    mode: ['cycle', 'blend', 'mix'].includes(ref.mode) ? ref.mode : 'pick',
    index: Number.isInteger(ref.index) && ref.index >= 0 ? ref.index : 0,
    ...(ref.mode === 'blend' ? { to: Number.isInteger(ref.to) && ref.to >= 0 ? ref.to : 0 } : {}),
    ...(of.length ? { of } : {}),
    every,
    fade: !!ref.fade,
  };
}

const mod = (a, n) => ((a % n) + n) % n;

/**
 * The colour a reference resolves to at song beat `beat`. A cycle starts at
 * `index` and steps every `every` beats (fading across the step if `fade`); a
 * blend depends on `u`, how far through the clip it is (0..1), and is quick at
 * first. Returns null if the palette is gone.
 */
export function paletteColor(palettes, ref, beat = 0, u = 0) {
  const pal = ref && palettes.find((p) => p.id === ref.palette);
  if (!pal || !pal.colors.length) return null;
  const n = pal.colors.length;
  if (ref.mode === 'blend') {
    const a = pal.colors[mod(ref.index, n)], b = pal.colors[mod(ref.to ?? 0, n)], f = 1 - (1 - Math.min(1, Math.max(0, u))) ** 2.2;
    return a.map((x, i) => x + (b[i] - x) * f);
  }
  if (ref.mode === 'mix') return lightOf(paletteMix(palettes, ref).colors);
  if (ref.mode !== 'cycle' || n === 1) return pal.colors[mod(ref.index, n)].slice();
  const pos = (Number.isFinite(beat) ? beat : 0) / (ref.every || 1);
  const step = Math.floor(pos);
  const a = pal.colors[mod(ref.index + step, n)];
  if (!ref.fade) return a.slice();
  const b = pal.colors[mod(ref.index + step + 1, n)];
  let f = pos - step;
  f = f * f * (3 - 2 * f);
  return a.map((x, i) => x + (b[i] - x) * f);
}

/**
 * Several colours at once at song beat `beat`: { colors, shift } — shift: how many places
 * they have moved on (a part of one: on their way, when they `fade`). laser/frame.js
 * deals them out. mix: { colors, every (beats, 0: they stay), fade }.
 */
export function mixAt({ colors, every = 0, fade = false }, beat = 0) {
  const pos = every ? (Number.isFinite(beat) ? beat : 0) / every : 0, step = Math.floor(pos), f = pos - step;
  return { colors, shift: fade ? step + f * f * (3 - 2 * f) : step };
}

/** The mix a colour reference stands for: { colors, every, fade }. Null when it is none, or the palette is gone. */
export function paletteMix(palettes, ref) {
  const pal = ref?.mode === 'mix' && palettes.find((p) => p.id === ref.palette);
  if (!pal || !pal.colors.length) return null;
  return { colors: (ref.of?.length ? ref.of : pal.colors.map((_, i) => i)).map((i) => pal.colors[mod(i, pal.colors.length)]), every: ref.every, fade: ref.fade };
}

/**
 * One colour for several at once, where there can only be one (the glow round a laser): the
 * first, leaning towards the others. (All their light together would be grey fog, or a
 * colour that isn't in it: orange and cyan add up to green.)
 */
export function lightOf(colors) {
  if (colors.length === 1) return colors[0].slice();
  const sum = [0, 1, 2].map((i) => 0.75 * colors[0][i] + (0.25 * colors.reduce((a, c) => a + c[i], 0)) / colors.length), top = Math.max(...sum, 1e-6), bright = Math.max(...colors.map((c) => Math.max(...c)));
  return sum.map((v) => (v / top) * bright);
}

// ------------------------------------------------------- projector output

/** Default output settings for a laser projector (no change to the cue). */
export function defaultOutput() {
  return { size: 1, tall: 1, posX: 0, posY: 0, flipX: false, flipY: false, limit: 1 };
}

/** Clean saved output settings (missing / bad values fall back to defaults). */
export function normalizeOutput(o) {
  const d = defaultOutput();
  if (!o || typeof o !== 'object') return d;
  const num = (v, lo, hi, def) => (Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : def);
  return {
    size: num(o.size, 0, 2, d.size),
    tall: num(o.tall, 0.1, 1, d.tall), // (how high it is for its width: flat pictures for light just over people's heads)
    posX: num(o.posX, -1, 1, d.posX),
    posY: num(o.posY, -1, 1, d.posY),
    flipX: !!o.flipX,
    flipY: !!o.flipY,
    limit: num(o.limit, 0, 1, d.limit),
  };
}

/** True when the settings leave the cue's output untouched. */
export function isDefaultOutput(o) {
  const d = defaultOutput();
  return !o || Object.keys(d).every((k) => o[k] === d[k]);
}
