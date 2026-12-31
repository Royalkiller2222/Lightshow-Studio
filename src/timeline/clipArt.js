// How a clip looks on the timeline: a laser clip wears its own colours and a
// small picture of its pattern, so you can read the show without playing it.
// The pictures are drawn once per pattern + colour and then copied.

import { patternByKey, drawPatternThumb, cleanText, DEFAULT_TEXT } from '../laser/patterns.js';
import { isAnimated } from '../laser/envelopes.js';
import { MOVES } from '../laser/moves.js';
import { rgbToHex } from '../ui/dom.js';

const W = 88, H = 56, MAX = 300;
const cache = new Map();

/** The colours a laser cue goes through, as #rrggbb (one, or several). */
export function cueColors(cue, palettes) {
  const ref = cue.colorRef, pal = ref && palettes.find((p) => p.id === ref.palette);
  if (pal) return ref.mode === 'cycle' ? pal.colors.map(rgbToHex) : (ref.mode === 'blend' ? [ref.index, ref.to ?? 0] : [ref.index]).map((i) => rgbToHex(pal.colors[i % pal.colors.length]));
  if (isAnimated(cue, 'color')) return [...new Set(cue.anim.color.keys.map((k) => rgbToHex(k.v)))];
  return [rgbToHex(cue.params.color)];
}

/** CSS background for a clip in these colours. */
export function clipBackground(colors, strength = 34) {
  const mix = (c) => `color-mix(in srgb, ${c} ${strength}%, var(--tl-track))`;
  return colors.length === 1 ? mix(colors[0]) : `linear-gradient(90deg, ${colors.map(mix).join(', ')})`;
}

/** Draw the cue's pattern into a small canvas. */
export function drawClipThumb(canvas, cue, hex) {
  const pat = patternByKey(cue.pattern);
  const key = `${cue.pattern}|${hex}|${pat?.text ? cue.text ?? '' : ''}`;
  let art = cache.get(key);
  if (!art) {
    if (cache.size >= MAX) cache.clear();
    art = document.createElement('canvas');
    art.width = W; art.height = H;
    const n = parseInt(hex.slice(1), 16);
    drawPatternThumb(art, pat, { color: [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255], text: cue.text });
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
