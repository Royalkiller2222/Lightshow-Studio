// Show files and undo/redo.
//
// A project is a JSON snapshot: room, fixtures (type/patch/position/rotation/
// mirror), timeline tracks, cues (fixture and laser, incl. keyframe envelopes),
// section markers, laser palettes, imported ILDA patterns (base64, so a show
// stays one file) and settings. Version-1 files (anonymous
// lanes, no tracks) are converted on open by tracksFromLanes(); older files
// without projector targets / palettes open with "all projectors" and the
// preset palettes.
// Audio isn't embedded: the song's name and length are stored, and
// core/ShowFiles.js finds the song on this PC when the show opens.
//
// Undo/redo re-apply whole-project snapshots: simple, and it covers everything
// with one record() call per committed edit. Two things keep that quick: a rig
// that didn't change is left standing (see applyProject), and the bulky data of
// imported patterns is kept once, next to the snapshots (Blobs).

import * as THREE from 'three';
import { loadAnim, cleanLaserParams } from '../laser/envelopes.js';
import { EFFECTS, EFFECT_BY_KEY } from '../show/effects.js';
import { GROUPS } from '../show/ShowEngine.js';
import { makeLayer } from '../show/looks.js';
import { importedPatterns, setImported, cleanText } from '../laser/patterns.js';
import { serializeImported, loadImported, clampFps } from '../laser/ilda.js';
import { normalizeMoves } from '../laser/moves.js';
import { defaultPalettes, normalizePalettes, normalizeColorRef, isDefaultOutput } from '../laser/palettes.js';
import { normalizeAutoSettings } from '../auto/director.js';
import { normalizeSongMap } from '../auto/analyze.js';
import { ROOM_LIMITS } from '../viz/Room.js';

// 5: imported ILDA patterns, cue text (Text pattern) + frame rate;
//    later in 5 (optional fields): Auto settings, auto tracks/markers, song map,
//    moves (move with the music), fades, Flow (a file without it: patterns stand still)
// 4: laser projectors (output settings, track targets) + palettes
// 3: fixture cues are looks (layers) · 2: named tracks + markers · 1: anonymous lanes
export const PROJECT_VERSION = 5;

const ATTR_NAME = { intensity: 'Intensity', color: 'Colour', position: 'Movement' };

/**
 * Version-1 files had five anonymous lanes. Turn every lane into named tracks:
 * one per (lane, laser | fixture group), in lane order (lane 0 = top = wins),
 * named from what's on it ("Laser 1", "Movers · Colour"). Pure; returns the
 * tracks and, per cue, the index of its track.
 */
export function tracksFromLanes(cues) {
  const tracks = [];
  const byKey = new Map();
  const index = new Array(cues.length);
  const order = cues.map((c, i) => ({ c, i })).sort((a, b) => (a.c.lane ?? 0) - (b.c.lane ?? 0) || a.i - b.i);
  for (const { c, i } of order) {
    const laser = c.kind === 'laser';
    const groupId = laser ? null : (c.groupId || 'movers');
    const key = `${c.lane ?? 0}|${laser ? 'laser' : groupId}`;
    if (!byKey.has(key)) {
      byKey.set(key, tracks.length);
      tracks.push({ kind: laser ? 'laser' : 'fixture', groupId, attrs: new Set(), open: laser });
    }
    const ti = byKey.get(key);
    if (!laser) tracks[ti].attrs.add(c.effectKey === 'sparks' ? 'sparks' : EFFECT_BY_KEY[c.effectKey]?.attr);
    index[i] = ti;
  }
  let lasers = 0;
  for (const t of tracks) {
    if (t.kind === 'laser') t.name = `Laser ${++lasers}`;
    else {
      const g = GROUPS.find((x) => x.id === t.groupId);
      const attr = t.attrs.size === 1 ? [...t.attrs][0] : null;
      t.name = attr && ATTR_NAME[attr] ? `${g ? g.label : 'Fixtures'} · ${ATTR_NAME[attr]}` : (g ? g.label : 'Fixtures');
    }
    delete t.attrs;
  }
  return { tracks, index };
}

/** Long strings kept once, whatever number of snapshots mentions them. */
export class Blobs {
  constructor() { this.byText = new Map(); this.byId = []; }
  id(text) {
    if (!this.byText.has(text)) { this.byText.set(text, this.byId.length); this.byId.push(text); }
    return this.byText.get(text);
  }
  /** A snapshot's data with the long strings back in: what a show file holds. */
  unpack(data) {
    for (const p of data.patterns || []) if (p.blob != null) { p.data = this.byId[p.blob]; delete p.blob; }
    return data;
  }
}

function serializeFixtures(patch) {
  const idx = new Map(patch.entries.map((e, i) => [e.fixture, i]));
  const v = new THREE.Vector3();
  return patch.entries.map((e) => {
    const fx = e.fixture;
    fx.getPosition(v);
    return {
      type: fx.typeKey, universe: fx.universe, startAddress: fx.startAddress, label: e.label,
      pos: [+v.x.toFixed(3), +v.y.toFixed(3), +v.z.toFixed(3)], rot: fx.getRotation().map((r) => +r.toFixed(4)),
      mirror: fx.mirror && idx.has(fx.mirror) ? idx.get(fx.mirror) : null,
      // laser projector output (only when changed from the defaults)
      laser: fx.laserOut && !isDefaultOutput(fx.laserOut) ? { ...fx.laserOut } : undefined,
      channels: fx.own ?? undefined, // the channels of the real light, where somebody has said them
    };
  });
}

/** A fade as it is saved: not longer than its clip (rounding can make it that), as it is when it's loaded. */
const fade = (cue, k) => (cue[k] > 0 ? Math.min(cue[k], cue.duration) : undefined);

/**
 * ctx: { room, houseLight, placement, rig, patch, engine, transport, project,
 *        atmosphere, timeline, editTools } — project.song: { name, length } | null
 * blobs: for undo snapshots, where the long strings go.
 */
export function serializeProject(ctx, blobs = null) {
  const { room, patch, engine, transport, project, atmosphere } = ctx;
  const idx = new Map(patch.entries.map((e, i) => [e.fixture, i]));
  const trackIdx = new Map(engine.tracks.map((t, i) => [t.id, i]));
  return {
    app: 'lightshow-studio', version: PROJECT_VERSION,
    room: { w: room.size.width, d: room.size.depth, h: room.size.height },
    settings: {
      bpm: transport.bpm, beatOffset: transport.beatOffset, tempoByHand: transport.byHand || undefined,
      haze: atmosphere.haze, brightness: atmosphere.brightness, house: atmosphere.houseMode ?? atmosphere.house,
    },
    fixtures: serializeFixtures(patch),
    // (ids: undo gives tracks and cues theirs back, so a selection finds them again)
    tracks: engine.tracks.map((t) => ({
      id: t.id, name: t.name, kind: t.kind, groupId: t.groupId, mute: t.mute, solo: t.solo, open: t.open,
      // laser tracks: null = every projector, else fixture indices
      target: t.target ? t.target.filter((f) => idx.has(f)).map((f) => idx.get(f)) : null,
      auto: t.auto || undefined, // made by an Auto show: for which song (before v0.19 just true)
    })),
    // imported ILDA patterns travel inside the show file
    patterns: importedPatterns().map(serializeImported).map((p) => { if (!blobs) return p; const { data, ...rest } = p; return { ...rest, blob: blobs.id(data) }; }),
    palettes: engine.palettes.map((p) => ({ id: p.id, name: p.name, colors: p.colors.map((c) => [...c]) })),
    cues: engine.cues.map((c) => (c.kind === 'laser'
      ? {
        id: c.id, kind: 'laser', pattern: c.pattern,
        start: c.start, duration: c.duration, track: trackIdx.get(c.track) ?? 0,
        params: { ...c.params, color: [...c.params.color] },
        anim: loadAnim(c.anim), // laser keyframe envelopes
        colorRef: normalizeColorRef(c.colorRef) || undefined, // palette colour
        text: c.text != null ? c.text : undefined, // Text pattern
        fps: c.fps || undefined, // animated (imported) pattern frame rate
        moves: normalizeMoves(c.moves), // moves with the music (always in the same order: "Edited" compares the text of two snapshots)
        fadeIn: fade(c, 'fadeIn'), fadeOut: fade(c, 'fadeOut'),
      }
      : {
        id: c.id, kind: 'fixture', name: c.name, groupId: c.groupId,
        start: c.start, duration: c.duration, track: trackIdx.get(c.track) ?? 0,
        layers: c.layers.map((l) => ({ effectKey: l.effectKey, params: structuredClone(l.params) })),
        fadeIn: fade(c, 'fadeIn'), fadeOut: fade(c, 'fadeOut'),
      })),
    markers: (engine.markers || []).map((m) => ({ t: m.t, name: m.name, auto: m.auto || undefined })).sort((x, y) => x.t - y.t),
    auto: normalizeAutoSettings(engine.autoSettings), // Auto (live + pregenerate) settings
    songMap: normalizeSongMap(engine.songMap) || undefined, // the user's section edits for Pregenerate
    audioName: project.song?.name || null,
    audioLength: project.song?.length || undefined, // seconds: tells two songs of one name apart
  };
}

const num = (v, lo, hi, or) => (Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : or);
const text = (v, or) => (typeof v === 'string' && v.trim() ? v.slice(0, 200) : or);
const group = (id) => (GROUPS.some((g) => g.id === id) ? id : 'movers');

/**
 * Replace the current show with `data`. Throws on a file that isn't a project.
 * One that is may come from anybody and hold anything: every value is checked
 * here (or by the module it belongs to), so past this point a number is a
 * number and a name is a text; what makes no sense is set right or left out.
 * undo: one of our own snapshots is coming back — the playhead stays, ids are kept.
 */
export function applyProject(ctx, data, { undo = false } = {}) {
  if (!data || data.app !== 'lightshow-studio' || !Array.isArray(data.fixtures)) {
    throw new Error('not a Lightshow Studio show file');
  }
  const { room, houseLight, placement, rig, patch, engine, transport, atmosphere, timeline, editTools } = ctx;
  if (!undo) { editTools.deselect(); engine.show++; }
  engine.cues.length = 0;
  engine.tracks.length = 0;
  engine.markers = (Array.isArray(data.markers) ? data.markers : [])
    .filter((m) => m && Number.isFinite(m.t))
    .map((m) => ({ t: Math.max(0, m.t), name: text(m.name, 'Marker'), ...(m.auto ? { auto: true } : {}) }))
    .sort((a, b) => a.t - b.t);

  const r = { w: num(data.room?.w, ...ROOM_LIMITS.width, 14), d: num(data.room?.d, ...ROOM_LIMITS.depth, 18), h: num(data.room?.h, ...ROOM_LIMITS.height, 6) };
  if (r.w !== room.size.width || r.d !== room.size.depth || r.h !== room.size.height) {
    room.build(r.w, r.d, r.h);
    houseLight.setRoom(r.w, r.d, r.h);
    placement.setTrussY(r.h - 0.6);
  }

  // The same rig stays standing: building it again takes time, and its moving
  // heads would swing in from their rest position at every undo.
  let made;
  if (JSON.stringify(serializeFixtures(patch)) === JSON.stringify(data.fixtures)) made = patch.entries.map((e) => e.fixture);
  else {
    editTools.deselect();
    patch.batch(() => {
      rig.clear();
      made = data.fixtures.map((f) => rig.restore(f));
      data.fixtures.forEach((f, i) => {
        const fx = made[i], twin = fx && Number.isInteger(f.mirror) && f.mirror !== i ? made[f.mirror] : null;
        if (!fx) return;
        if (twin && !fx.mirror && !twin.mirror) { fx.mirror = twin; twin.mirror = fx; } // (always both ways)
      });
    });
  }

  engine.palettes = normalizePalettes(data.palettes) ?? defaultPalettes();
  engine.autoSettings = normalizeAutoSettings(data.auto);
  engine.songMap = normalizeSongMap(data.songMap);
  setImported(loadImported(data.patterns));

  // Tracks: saved ones (v2), or derived from the old lanes (v1).
  const cues = (Array.isArray(data.cues) ? data.cues : []).filter((c) => c && Number.isFinite(c.start) && Number.isFinite(c.duration) && c.duration > 0);
  let savedTracks = Array.isArray(data.tracks) ? data.tracks.filter(Boolean) : null;
  let cueTrack;
  if (savedTracks) {
    cueTrack = cues.map((c) => c.track ?? 0);
  } else {
    const m = tracksFromLanes(cues);
    savedTracks = m.tracks;
    cueTrack = m.index;
  }
  const made2 = savedTracks.map((t) => engine.addTrack({
    name: text(t.name, null), kind: t.kind === 'laser' ? 'laser' : 'fixture', groupId: group(t.groupId),
    // a saved projector list -> those fixtures (ones that failed to load drop out)
    target: Array.isArray(t.target) ? t.target.map((i) => made[i]).filter((f) => f && f.laser) : null,
    mute: !!t.mute, solo: !!t.solo, open: !!t.open, auto: text(t.auto, !!t.auto),
  }));
  if (undo) made2.forEach((t, i) => engine.keepId(t, savedTracks[i].id, true));
  // A cue pointing at a missing / wrong-kind track gets a fresh track of its kind.
  const trackFor = (c, i) => {
    const t = made2[cueTrack[i]];
    const kind = c.kind === 'laser' ? 'laser' : 'fixture';
    if (t && t.kind === kind) return t;
    const fresh = engine.addTrack({ kind, groupId: group(c.groupId), name: kind === 'laser' ? 'Laser' : 'Fixtures' });
    made2.push(fresh);
    return fresh;
  };

  cues.forEach((c, i) => {
    const track = trackFor(c, i).id;
    const cue = c.kind === 'laser'
      ? engine.addLaserCue({ pattern: text(c.pattern, undefined), start: c.start, duration: c.duration, track })
      : engine.addCue({
        // v3 stores layers; v1/v2 fixture cues were a single effect -> a one-layer look.
        layers: (Array.isArray(c.layers) ? c.layers : [{ effectKey: c.effectKey || 'i-flat', params: c.params }])
          .filter((l) => l && EFFECTS.some((e) => e.key === l.effectKey)).map((l) => makeLayer(l.effectKey, l.params)),
        name: text(c.name, null), groupId: group(c.groupId), start: c.start, duration: c.duration, track,
      });
    if (undo) engine.keepId(cue, c.id);
    // (before v0.19 patterns stood still: a cue without Flow keeps doing that)
    if (c.kind === 'laser' && c.params) cue.params = cleanLaserParams(c.params, { ...cue.params, flow: 0 });
    for (const k of ['fadeIn', 'fadeOut']) if (Number.isFinite(c[k]) && c[k] > 0) cue[k] = Math.min(c[k], cue.duration);
    const anim = c.kind === 'laser' ? loadAnim(c.anim) : undefined;
    if (anim) cue.anim = anim;
    if (c.kind === 'laser') {
      cue.colorRef = normalizeColorRef(c.colorRef, engine.palettes);
      if (typeof c.text === 'string') cue.text = cleanText(c.text);
      if (Number.isFinite(c.fps)) cue.fps = clampFps(c.fps);
      const moves = normalizeMoves(c.moves);
      if (moves) cue.moves = moves;
    }
  });
  engine.syncTracks();

  const s = data.settings || {};
  transport.bpm = num(s.bpm, 20, 300, transport.bpm);
  transport.beatOffset = num(s.beatOffset, 0, 3600, transport.beatOffset);
  transport.byHand = s.tempoByHand === true;
  if (Number.isFinite(s.haze)) atmosphere.setHaze(s.haze);
  if (Number.isFinite(s.brightness)) atmosphere.setBrightness(s.brightness);
  atmosphere.setHouse(s.house === 'task' || s.house === true ? s.house : false);

  if (!undo) transport.stop();
  // Cues/tracks/markers were recreated; drop stale selections.
  timeline.selectedTrack = null;
  timeline.selectedMarker = null;
  timeline.selectCue(null);
  timeline.renderCues();
}

/** Undo/redo over whole-project snapshots (JSON strings). */
export class History {
  constructor({ snapshot, restore, limit = 100 }) {
    this.snapshot = snapshot;
    this.restore = restore;
    this.limit = limit;
    this.past = [];
    this.future = [];
    this.present = null;
    this.saved = null;     // snapshot at the last save/open, for the "Edited" flag
    this.applying = false;
    this.listeners = new Set();
  }

  onChange(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  _emit() { for (const fn of this.listeners) fn(this); }

  get canUndo() { return this.past.length > 0; }
  get canRedo() { return this.future.length > 0; }
  get dirty() { return this.present !== this.saved; }

  /** Forget history; the current show becomes the clean baseline. */
  reset() {
    this.present = this.snapshot(); // (first: if this throws, nothing is forgotten)
    this.past.length = 0;
    this.future.length = 0;
    this.saved = this.present;
    this._emit();
  }

  /** What was just written to disk (by default what's on screen) counts as saved. */
  markSaved(snap = this.present) { this.saved = snap; this._emit(); }

  /** Snapshot after a committed edit (no-op if nothing changed). */
  record() {
    if (this.applying) return;
    const snap = this.snapshot();
    if (snap === this.present) return;
    if (this.present != null) this.past.push(this.present);
    if (this.past.length > this.limit) this.past.shift();
    this.present = snap;
    this.future.length = 0;
    this._emit();
  }

  undo() {
    if (!this.past.length) return;
    this.future.push(this.present);
    this.present = this.past.pop();
    this._apply();
  }

  redo() {
    if (!this.future.length) return;
    this.past.push(this.present);
    this.present = this.future.pop();
    this._apply();
  }

  _apply() {
    this.applying = true;
    // (what came back is what counts: it may differ a little, see restore in app.js)
    try { this.restore(this.present); this.present = this.snapshot(); } finally { this.applying = false; }
    this._emit();
  }
}
