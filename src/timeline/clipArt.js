// How a clip looks on the timeline: a laser clip wears its own colours and a
// small picture of its pattern, so you can read the show without playing it.
// The pictures are drawn once per pattern + colour and then copied.

import { patternByKey, drawPatternThumb, cleanText, DEFAULT_TEXT } from '../laser/patterns.js';
import { isAnimated } from '../laser/envelopes.js';
import { MOVES } from '../laser/moves.js';
import { paletteMix } from '../laser/palettes.js';
import { rgbToHex, hexToRgb } from '../ui/dom.js';

const W = 88, H = 56, MAX = 300;
const cache = new Map();

/** The colours a laser cue goes through, as #rrggbb (one, or several). */
export function cueColors(cue, palettes) {
  const ref = cue.colorRef, pal = ref && palettes.find((p) => p.id === ref.palette);
  if (pal && ref.mode === 'mix') return [...new Set(paletteMix(palettes, ref).colors.map(rgbToHex))];
  if (pal) return ref.mode === 'cycle' ? pal.colors.map(rgbToHex) : (ref.mode === 'blend' ? [ref.index, ref.to ?? 0] : [ref.index]).map((i) => rgbToHex(pal.colors[i % pal.colors.length]));
  if (isAnimated(cue, 'color')) return [...new Set(cue.anim.color.keys.map((k) => rgbToHex(k.v)))];
  return [rgbToHex(cue.params.color)];
}

/** CSS background for a clip in these colours. */
export function clipBackground(colors, strength = 34) {
  const mix = (c) => `color-mix(in srgb, ${c} ${strength}%, var(--tl-track))`;
  return colors.length === 1 ? mix(colors[0]) : `linear-gradient(90deg, ${colors.map(mix).join(', ')})`;
}

/** Draw the cue's pattern into a small canvas. hexes: its colours (cueColors); several at once only in a mix. */
export function drawClipThumb(canvas, cue, hexes) {
  const pat = patternByKey(cue.pattern), mix = cue.colorRef?.mode === 'mix' ? hexes : hexes.slice(0, 1);
  const key = `${cue.pattern}|${mix}|${pat?.text ? cue.text ?? '' : ''}`;
  let art = cache.get(key);
  if (!art) {
    if (cache.size >= MAX) cache.clear();
    art = document.createElement('canvas');
    art.width = W; art.height = H;
    drawPatternThumb(art, pat, { colors: mix.map(hexToRgb), text: cue.text });
    cache.set(key, art);
  }
  canvas.width = W; canvas.height = H;
  canvas.getContext('2d').drawImage(art, 0, 0);
}

/** "Beam fan", "Text: HELLO". */
export function laserLabel(cue) {
  const pat = patternByKey(cue.pattern);
  if (!pat) return `${cue.pattern} (missing)`;
  return pat.text ? `Text: ${cleanText(cue.text ?? DEFAULT_TEXT)}` : pat.label;
}

/** "Pulse · Spin": the moves that are on. */
export const movesLabel = (cue) => MOVES.filter((m) => cue.moves?.[m.key]).map((m) => m.label).join(' · ');
