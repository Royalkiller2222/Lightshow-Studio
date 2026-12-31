// What you can do with clips besides dragging them: copy, paste, duplicate,
// split. Works on the engine's cues and knows nothing about the screen;
// Node-testable. The clipboard belongs to the app, not to one show: a clip
// copied in one show can be pasted into the next, and brings its palette and
// its imported pattern along (under a new name when that show has another one of
// the same name).

import { isAnimated, evalEnvelope } from '../laser/envelopes.js';
import { importedPatterns, addImported, patternByKey, newImportKey } from '../laser/patterns.js';
import { newPaletteId } from '../laser/palettes.js';

const EXTRAS = ['anim', 'colorRef', 'text', 'fps', 'moves', 'fadeIn', 'fadeOut']; // a cue's optional parts
const MIN = 0.1; // seconds: the shortest piece a split leaves

/** A plain copy of a cue: its data, without its id. */
function dataOf(c) {
  const d = { kind: c.kind, start: c.start, duration: c.duration, track: c.track };
  if (c.kind === 'laser') Object.assign(d, { pattern: c.pattern, params: structuredClone(c.params) });
  else Object.assign(d, { name: c.name, layers: structuredClone(c.layers) });
  for (const k of EXTRAS) if (c[k] != null) d[k] = structuredClone(c[k]);
  return d;
}

/** A new cue made from such a copy. */
export function addCopy(engine, d, { start = d.start, duration = d.duration, track = d.track } = {}) {
  const cue = d.kind === 'laser' ? engine.addLaserCue({ pattern: d.pattern, start, duration, track })
    : engine.addCue({ layers: structuredClone(d.layers), name: d.name, start, duration, track });
  if (d.kind === 'laser') cue.params = structuredClone(d.params);
  for (const k of EXTRAS) if (d[k] != null) cue[k] = structuredClone(d[k]);
  return cue;
}

/** Copy cues: { start, end, cues, tracks (id -> what it plays on), palettes, patterns }, or null for none. */
export function copyCues(engine, cues) {
  if (!cues.length) return null;
  const tracks = new Map(engine.tracks.filter((t) => cues.some((c) => c.track === t.id)).map((t) => [t.id, { groupId: t.groupId, target: t.target?.slice() ?? null }]));
  const used = new Set(cues.map((c) => c.colorRef?.palette).filter(Boolean)), keys = new Set(cues.map((c) => c.pattern));
  return {
    start: Math.min(...cues.map((c) => c.start)),
    end: Math.max(...cues.map((c) => c.start + c.duration)),
    cues: cues.map(dataOf).sort((a, b) => a.start - b.start),
    tracks, show: engine.show,
    palettes: structuredClone(engine.palettes.filter((p) => used.has(p.id))),
    patterns: importedPatterns().filter((p) => keys.has(p.key)),
  };
}

/**
 * Paste a copy so that it begins at `at`. trackFor(cue data, start) picks the
 * track (an engine track) of each one. Returns the new cues.
 */
export function pasteCues(engine, clip, at, trackFor) {
  // In its own show a palette is the one with that id, however it has changed since.
  // In another show the same id is just a coincidence: there it's the colours that count.
  const own = clip.show === engine.show, renamed = new Map();
  for (const p of clip.palettes) {
    const look = (x) => JSON.stringify([x.name, x.colors]), there = engine.palettes.find((x) => x.id === p.id);
    if (there && (own || look(there) === look(p))) continue;
    const twin = own ? null : engine.palettes.find((x) => look(x) === look(p));
    const id = twin?.id ?? (there ? newPaletteId(engine.palettes) : p.id);
    if (!twin) engine.palettes.push({ ...structuredClone(p), id });
    renamed.set(p.id, id);
  }
  for (const p of clip.patterns) {
    const there = patternByKey(p.key);
    if (there && (own || there.data === p.data)) continue;
    const twin = own ? null : importedPatterns().find((x) => x.data === p.data), key = twin?.key ?? (there ? newImportKey(p.label) : p.key);
    if (!twin) addImported({ ...p, key });
    renamed.set(p.key, key);
  }
  const mine = (d) => ({ ...d, pattern: renamed.get(d.pattern) ?? d.pattern, colorRef: d.colorRef && { ...d.colorRef, palette: renamed.get(d.colorRef.palette) ?? d.colorRef.palette } });
  // (tracks first: a clip must not be in the way of the next one from the same copy)
  const plan = clip.cues.map((d) => { const start = Math.max(0, at + d.start - clip.start); return { d, start, track: trackFor(d, start) }; });
  return plan.map(({ d, start, track }) => addCopy(engine, mine(d), { start, track: track.id }));
}

/** An envelope set cut in two at u (0..1): [left, right], each 0..1 again. */
export function splitAnim(anim, u) {
  const left = {}, right = {};
  for (const key in anim) {
    const env = anim[key];
    if (!env.keys?.length) continue;
    const v = evalEnvelope(env, u), copy = (x) => (Array.isArray(x) ? [...x] : x);
    const cut = env.keys.find((k) => Math.abs(k.t - u) < 1e-6)?.v ?? v; // cut at a keyframe: the right half starts with it (a step only gets there now)
    left[key] = { ease: env.ease, keys: [...env.keys.filter((k) => k.t < u).map((k) => ({ t: k.t / u, v: copy(k.v) })), { t: 1, v: copy(v) }] };
    right[key] = { ease: env.ease, keys: [{ t: 0, v: copy(cut) }, ...env.keys.filter((k) => k.t > u + 1e-6).map((k) => ({ t: (k.t - u) / (1 - u), v: copy(k.v) }))] };
  }
  return [left, right];
}

/** Cut a cue in two at time t. Returns the new right half, or null when t isn't (well) inside it. */
export function splitCue(engine, cue, t) {
  const at = t - cue.start;
  if (at < MIN || cue.duration - at < MIN) return null;
  const right = addCopy(engine, dataOf(cue), { start: t, duration: cue.duration - at });
  if (cue.anim && Object.keys(cue.anim).some((k) => isAnimated(cue, k))) [cue.anim, right.anim] = splitAnim(cue.anim, at / cue.duration);
  cue.duration = at;
  // the seam is a cut, not a fade
  delete cue.fadeOut; delete right.fadeIn;
  if (cue.fadeIn > cue.duration) cue.fadeIn = cue.duration;
  if (right.fadeOut > right.duration) right.fadeOut = right.duration;
  return right;
}
