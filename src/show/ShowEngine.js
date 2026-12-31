// The playback engine. It owns the timeline's tracks, cues and markers, and
// the fixture groups. Each frame it blacks out, then evaluates every cue active
// at the transport's time and merges them into the UniverseHub: intensity HTP
// (brightest wins), colour/position LTP (the higher track wins). Fixture cues
// are looks (layers of effects). Laser tracks target projectors (every Laser
// fixture, or chosen ones); each projector draws its own top active laser cue.
// With live Auto on (engine.auto, a LiveDirector), Auto drives every projector
// instead of the laser tracks; fixture cues keep playing.
// Laser cues can also move with the music (laser/moves.js) and patterns can run
// by themselves (Flow); both count the song's beats. Any cue can fade in and out.

import { EFFECT_BY_KEY, EFFECTS, writeAttr, writeRGB } from './effects.js';
import { makeLayer, normalizeLayers } from './looks.js';
import { patternByKey } from '../laser/patterns.js';
import { resolveLaserParams } from '../laser/envelopes.js';
import { defaultPalettes, paletteColor } from '../laser/palettes.js';
import { applyMoves, hasMoves } from '../laser/moves.js';

let _id = 1;
let _tid = 1;

// what a laser being aimed draws: the edges of what it can reach, a cross in
// the middle and a mark at the top
const AIM = { strokes: [
  [[-1, -1], [1, -1], [1, 1], [-1, 1], [-1, -1]], [[-1, 0], [1, 0]], [[0, -1], [0, 1]], [[-0.12, 0.84], [0, 1], [0.12, 0.84]],
] };
const AIM_P = { size: 1, color: [0.25, 1, 0.45], brightness: 0.8 };

const WHITE = [1, 1, 1];
const HOME = { pan: 0.5, tilt: 0.6 };
// no effect drives these yet: held here, so a fixture doesn't inherit what the
// one before it left on its channels (Speed, Spread: a DMX laser's ring)
const REST = { Strobe: 0, Zoom: 0, Speed: 0.3, Spread: 0.45 };

/** "Rainbow · Wave" — a default name from a look's layers. */
export function lookName(layers) {
  const names = (layers || []).map((l) => {
    const e = EFFECTS.find((x) => x.key === l.effectKey);
    if (!e) return null;
    const i = e.label.indexOf(' · ');
    return i >= 0 ? e.label.slice(i + 3) : e.label;
  }).filter(Boolean);
  return names.length ? names.join(' · ') : 'Empty look';
}

/** Default values for the laser-cue parameters (BEYOND-style; flow: a moving pattern's speed). */
export function laserParams() {
  return { size: 1, rotX: 0, rotY: 0, rotZ: 0, posX: 0, posY: 0, color: [0.1, 1, 0.4], brightness: 1, points: 1, scan: 1, flow: 1 };
}

/** How far a cue's fades let it through at `time`: 0..1. (fadeIn / fadeOut: seconds) */
export function fadeAt(cue, time) {
  const t = time - cue.start, left = cue.duration - t;
  let g = 1;
  if (cue.fadeIn > 0 && t < cue.fadeIn) g = t / cue.fadeIn;
  if (cue.fadeOut > 0 && left < cue.fadeOut) g = Math.min(g, left / cue.fadeOut);
  return g < 0 ? 0 : g > 1 ? 1 : g;
}

export class ShowEngine {
  constructor(hub, fixtures) {
    this.hub = hub;
    this.fixtures = fixtures; // live array (shared with app)
    this.cues = [];
    // Named timeline tracks, top first. A cue belongs to one track (cue.track =
    // track id); the track decides its target fixtures (fixture tracks), its
    // priority (cue.lane = track index: top track wins LTP / the laser) and
    // whether it plays (mute / solo).
    this.tracks = [];
    this.show = 0; // counts the shows put on the timeline: a copied clip knows whether it is pasted into its own
    this.manualSpark = false;
    // Live masters (performance controls, not saved with the show):
    // dimmer scales all intensity + laser brightness, speed scales effect
    // rates, size scales laser size + movement swing, blackout kills output.
    this.masters = { dimmer: 1, speed: 1, size: 1, blackout: false };
    this._warp = 0;      // seconds the Speed master has put effects ahead (or behind)
    this._warp0 = new WeakMap(); // cue -> the warp when it started playing
    this._lastTime = null;
    this.fallbackLaser = null; // set by app: the default projector, used when the rig has no Laser fixtures
    this.palettes = defaultPalettes(); // named laser colour palettes (saved with the show)
    this.beatOffset = 0; // seconds to the song's first beat (set by app each frame), for palette cycles
    this._selection = []; // current viewport selection, for the "Selection" group
    this.aim = null; // [laser fixtures] being aimed in Build: they draw a test picture instead of the show
    this.auto = null; // live Auto (src/auto/director.js LiveDirector) while it's on

    // Per-frame merge buffer. Effects write here via `sink`; we flush once per
    // fixture. Intensity is HTP (brightest cue wins); colour/position are LTP
    // (last applied — i.e. top lane — wins).
    this._acc = new Map();
    this.sink = {
      fixture: null,
      acc: this._acc,
      _a() {
        let a = this.acc.get(this.fixture);
        if (!a) { a = { dim: 0, lit: false, rgb: null, pan: null, tilt: null, trig: false, height: null }; this.acc.set(this.fixture, a); }
        return a;
      },
      gain: 1, // the cue's fade
      dimmer(v) { v *= this.gain; const a = this._a(); a.lit = true; if (v > a.dim) a.dim = v; }, // HTP
      rgb(r, g, b) { this._a().rgb = [r, g, b]; },
      panTilt(p, t) { const a = this._a(); a.pan = p; a.tilt = t; },
      trigger(on) { this._a().trig = !!on; },
      height(v) { this._a().height = v; },
    };
  }

  setSelection(list) { this._selection = list || []; }

  /** Resolve a group id to its current fixture list. */
  groupFixtures(id) {
    const f = this.fixtures;
    switch (id) {
      case 'all': return f;
      case 'movers': return f.filter((x) => x.profile && x.profile.has('Pan'));
      case 'pars': return f.filter((x) => x.constructor.name === 'LedPar');
      case 'bars': return f.filter((x) => x.constructor.name === 'PixelBar' || x.constructor.name === 'Batten');
      case 'lasers': return this.projectors();
      case 'sparks': return f.filter((x) => x.profile && x.profile.has('Trigger'));
      case 'selection': return this._selection;
      default: return [];
    }
  }

  /** Laser projectors in the rig (Laser fixtures), in rig order. */
  projectors() { return this.fixtures.filter((x) => !!x.laser); }

  /**
   * Projectors a laser track plays on: `track.target` null = every projector,
   * else a list of fixtures (removed ones drop out). Fixture tracks: [].
   */
  trackProjectors(track) {
    if (!track || track.kind !== 'laser') return [];
    const all = this.projectors();
    return track.target ? all.filter((p) => track.target.includes(p)) : all;
  }

  // ---------------------------------------------------------------- tracks
  addTrack({ name, kind = 'fixture', groupId = 'movers', target = null, mute = false, solo = false, open = false, index = null, auto = false } = {}) {
    const laser = kind === 'laser';
    const track = { id: _tid++, name: name || (laser ? 'Laser' : 'Fixtures'), kind, groupId: laser ? null : groupId, target: laser && Array.isArray(target) ? target.slice() : null, mute, solo, open };
    if (auto && laser) track.auto = auto; // written by an Auto show (replaced by the next one): for which song, or just true
    if (index == null || index >= this.tracks.length) this.tracks.push(track);
    else this.tracks.splice(Math.max(0, index), 0, track);
    this.syncTracks();
    return track;
  }

  removeTrack(id) {
    const i = this.tracks.findIndex((t) => t.id === id);
    if (i < 0) return;
    this.tracks.splice(i, 1);
    this.cues = this.cues.filter((c) => c.track !== id);
    this.syncTracks();
  }

  moveTrack(id, delta) {
    const i = this.tracks.findIndex((t) => t.id === id);
    const j = i + delta;
    if (i < 0 || j < 0 || j >= this.tracks.length) return;
    const [t] = this.tracks.splice(i, 1);
    this.tracks.splice(j, 0, t);
    this.syncTracks();
  }

  trackOf(cue) { return this.tracks.find((t) => t.id === cue.track) || null; }

  /** Re-derive each cue's priority (lane = track index) and fixture target from its track. */
  syncTracks() {
    const idx = new Map(this.tracks.map((t, i) => [t.id, i]));
    for (const c of this.cues) if (idx.has(c.track)) this._syncCue(c, idx.get(c.track));
  }

  _syncCue(c, lane = this.tracks.findIndex((t) => t.id === c.track)) {
    if (lane < 0) return;
    c.lane = lane;
    const t = this.tracks[lane];
    if (c.kind === 'fixture' && t.groupId) c.groupId = t.groupId;
  }

  /** Mute / solo: with any track soloed, only soloed tracks play. */
  audible(cue) {
    const t = this.trackOf(cue);
    if (!t) return true;
    return this.tracks.some((x) => x.solo) ? t.solo : !t.mute;
  }

  // ------------------------------------------------------------------ cues
  /**
   * A fixture cue is a *look*: up to three layers (intensity / colour /
   * movement), each one effect with its own params (see looks.js). Pass
   * `layers`, or a single `effectKey` for a one-layer look.
   */
  addCue({ effectKey = 'i-flat', layers = null, name = null, groupId = 'movers', start = 0, duration = 4, lane = 0, track = null } = {}) {
    const ls = normalizeLayers(layers || [makeLayer(effectKey)]);
    const cue = { id: _id++, kind: 'fixture', name: name || lookName(ls), layers: ls, groupId, start, duration, lane, track };
    this.cues.push(cue);
    if (track != null) this._syncCue(cue);
    return cue;
  }

  /** A BEYOND-style laser cue: a vector pattern + the 7 laser parameters. */
  addLaserCue({ pattern = 'beam-fan', start = 0, duration = 4, lane = 0, track = null } = {}) {
    const cue = { id: _id++, kind: 'laser', pattern, start, duration, lane, track, params: laserParams(), colorRef: null };
    // An imported (coloured) pattern starts white so the file's own colours show.
    if (patternByKey(pattern)?.colored) cue.params.color = [1, 1, 1];
    this.cues.push(cue);
    if (track != null) this._syncCue(cue);
    return cue;
  }

  /** Undo brings cues and tracks back under the ids they had, so whoever holds one finds it again. */
  keepId(thing, id, isTrack = false) {
    if (!Number.isInteger(id) || id <= 0) return;
    thing.id = id;
    if (isTrack) _tid = Math.max(_tid, id + 1); else _id = Math.max(_id, id + 1);
  }

  removeCue(id) {
    const i = this.cues.findIndex((c) => c.id === id);
    if (i >= 0) this.cues.splice(i, 1);
  }

  update(time, bpm, bands = null) {
    if (this.hub.mode !== 'internal') { this._blankLasers(); return; } // a console runs the show
    this._acc.clear();

    // Speed master: effects run on a warped clock. The warp accumulates
    // (speed - 1) × elapsed time, so moving the fader changes the rate smoothly
    // instead of jumping every effect's phase; a seek (time jump) resets it, and
    // so does the next beat once the fader is back at 100 %: on the music again.
    const m = this.masters;
    const dt = time - (this._lastTime ?? time), beatAt = (t) => Math.floor(((t - (this.beatOffset || 0)) * (bpm || 120)) / 60 + 1e-6);
    const home = m.speed === 1 && this._warp !== 0 && beatAt(time) !== beatAt(time - dt);
    this._lastTime = time;
    if (dt > 0 && dt < 0.5 && !home) this._warp += (m.speed - 1) * dt;
    else if (dt !== 0) { this._warp = 0; this._warp0 = new WeakMap(); }

    // Apply lower lanes first so the top lane (lane 0) wins per channel (LTP);
    // within a lane, later-starting cues take precedence. Intensity from HTP
    // cues is accumulated as a max instead of replaced.
    // (Every frame: so sort what plays now, not the thousands of clips of a long show.)
    const on = this.cues.filter((c) => c.kind === 'fixture' && time >= c.start && time < c.start + c.duration && this.audible(c)).sort((a, b) => (b.lane - a.lane) || (a.start - b.start));
    for (const cue of on) {
      const group = this.groupFixtures(cue.groupId);
      const n = group.length;
      // (the warped clock alone speeds up both Hz and beat-synced effects; each
      // cue counts from its own start, or one that begins after a slow passage
      // would wait for the clock to catch up)
      if (!this._warp0.has(cue)) this._warp0.set(cue, this._warp);
      const localT = Math.max(0, time - cue.start + this._warp - this._warp0.get(cue));
      const beat = (localT * bpm) / 60;
      this.sink.gain = fadeAt(cue, time);
      for (const layer of cue.layers) {
        const effect = EFFECT_BY_KEY[layer.effectKey];
        if (!effect) continue;
        // Size master scales how far movement layers swing.
        const p = m.size !== 1 && effect.attr === 'position' ? { ...layer.params, size: (layer.params.size ?? 1) * m.size } : layer.params;
        for (let i = 0; i < n; i++) {
          this.sink.fixture = group[i];
          effect.apply(group[i], { t: localT, beat, i, n, p, out: this.sink, bands, bpm });
        }
      }
    }

    if (this.manualSpark && !m.blackout) {
      for (const fx of this.groupFixtures('sparks')) {
        this.sink.fixture = fx;
        this.sink.trigger(true);
        this.sink.height(0.8);
      }
    }

    this.sink.gain = 1;

    this._flush();
    this._renderLaser(time, bpm, bands);
  }

  /** Every projector dark (while a console drives the fixtures, the timeline's lasers rest). */
  _blankLasers() {
    for (const p of this.projectors()) if (p.laser.active) p.laser.blank();
    if (this.fallbackLaser?.active) this.fallbackLaser.blank();
  }

  /**
   * Each projector draws the top active laser cue (lane 0 wins) among the
   * tracks that target it, with keyframed parameters evaluated at the
   * cue-local time (0..1) and a palette colour resolved at the song beat.
   * With no Laser fixtures in the rig, the default projector plays every
   * laser track.
   */
  _renderLaser(time, bpm, bands) {
    const projs = this.projectors();
    const fb = this.fallbackLaser;
    if (fb) { fb.setVisible(!projs.length); if (projs.length) fb.blank(); }
    if (this.aim) {
      for (const pr of projs) if (this.aim.includes(pr)) pr.laser.show(AIM, AIM_P, pr.laserOut); else pr.laser.blank();
      return;
    }
    const active = [];
    for (const c of this.cues) {
      if (c.kind !== 'laser' || time < c.start || time >= c.start + c.duration) continue;
      if (this.audible(c)) active.push(c);
    }
    // live Auto keeps its own beat clock (it runs with the transport stopped too)
    const beat = this.auto ? this.auto.beat : ((time - (this.beatOffset || 0)) * (bpm || 120)) / 60;
    this._now = { bands, moveBeat: beat + (this._warp * (bpm || 120)) / 60 }; // (the Speed master runs moves faster or slower)
    const draw = (rig, out, onIt) => {
      let top = null;
      for (const c of active) {
        if (!onIt(this.trackOf(c))) continue;
        if (!top || c.lane < top.lane || (c.lane === top.lane && c.start >= top.start)) top = c; // (a tie: the newer one, as looks do)
      }
      this._drawCue(rig, out, top, time);
    };
    if (this.auto) {
      const at = this.auto.at(time); // (improvising, its clips begin and end on a clock of its own)
      if (!projs.length) { if (fb) this._drawCue(fb, null, this.auto.cueFor(0), at); return; }
      projs.forEach((pr, i) => this._drawCue(pr.laser, pr.laserOut, this.auto.cueFor(i), at));
      return;
    }
    if (!projs.length) { if (fb) draw(fb, null, () => true); return; }
    for (const pr of projs) draw(pr.laser, pr.laserOut, (t) => !t || !t.target || t.target.includes(pr));
  }

  _drawCue(rig, out, cue, time) {
    const pat = cue && patternByKey(cue.pattern);
    const m = this.masters;
    if (!pat || m.blackout || m.dimmer <= 0) { rig.blank(); return; }
    const { p, opts } = this.moment(cue, pat, time, this._now.moveBeat, this._now.bands);
    p.brightness *= m.dimmer;
    p.size *= m.size;
    rig.show(pat, p, out, opts);
  }

  /**
   * One moment of a laser cue: its parameters with keyframes, moves, palette
   * and fades worked in (a fresh copy), and what the pattern needs to draw
   * itself (patternStrokes). beat: the song's beat (the Speed master runs it
   * faster or slower); bands: the sound right now.
   */
  moment(cue, pat, time, beat, bands) {
    const u = Math.min(1, Math.max(0, (time - cue.start) / (cue.duration || 1))), p = { ...resolveLaserParams(cue, u) };
    if (cue.colorRef) p.color = paletteColor(this.palettes, cue.colorRef, beat, u) || p.color; // (before the moves: Burst starts white)
    if (hasMoves(cue)) applyMoves(cue.moves, p, beat, bands, { t: Math.max(0, time - cue.start), d: cue.duration || 1 });
    p.brightness *= fadeAt(cue, time);
    return {
      p,
      opts: {
        text: cue.text, // the Text pattern draws the cue's text
        // animated imports play from the cue's start at its frame rate
        frame: pat.frames ? Math.floor(Math.max(0, time - cue.start) * (cue.fps || pat.fps || 30)) : 0,
        // a pattern that moves by itself: cycles since bar 1, so it runs on through a cut
        phase: pat.flow && p.flow ? (p.flow * (pat.rate ?? 1) * beat) / 4 : null,
      },
    };
  }

  /**
   * The laser cue that hides this one: it plays over it, on every projector,
   * for at least half its length. Null when you can see it. (Laser cues hide
   * each other; looks mix.)
   */
  coveredBy(cue) {
    if (cue.kind !== 'laser') return null;
    const end = cue.start + cue.duration, me = this.cues.indexOf(cue);
    const over = this.cues.filter((c, i) => c !== cue && c.kind === 'laser' && c.start < end && c.start + c.duration > cue.start
      && (c.lane < cue.lane || (c.lane === cue.lane && (c.start > cue.start || (c.start === cue.start && i > me)))) && this.audible(c));
    if (!over.length) return null;
    const on = (c, p) => { const t = this.trackOf(c); return !p || !t?.target || t.target.includes(p); };
    const projs = this.projectors(), mine = projs.length ? projs.filter((p) => on(cue, p)) : [null];
    const N = 16, hits = new Map();
    let hidden = 0;
    for (let i = 0; i < N && mine.length; i++) {
      const t = cue.start + (cue.duration * (i + 0.5)) / N;
      const tops = mine.map((p) => over.find((c) => t >= c.start && t < c.start + c.duration && on(c, p)));
      if (!tops.every(Boolean)) continue;
      hidden++;
      hits.set(tops[0], (hits.get(tops[0]) || 0) + 1);
    }
    return hidden < N / 2 ? null : [...hits].sort((a, b) => b[1] - a[1])[0][0];
  }

  /** Laser cues drawing pattern `key` (an imported pattern can't go while used). */
  patternUsers(key) { return this.cues.filter((c) => c.kind === 'laser' && c.pattern === key); }

  // -------------------------------------------------------------- palettes
  paletteById(id) { return this.palettes.find((p) => p.id === id) || null; }

  /** Cues whose colour comes from palette `id`. */
  paletteUsers(id) { return this.cues.filter((c) => c.colorRef && c.colorRef.palette === id); }

  /**
   * Delete a palette. Cues that used it keep the colour they showed (their
   * first referenced colour) as a fixed colour.
   */
  removePalette(id) {
    const pal = this.paletteById(id);
    if (!pal) return;
    for (const c of this.paletteUsers(id)) {
      c.params.color = paletteColor(this.palettes, { ...c.colorRef, mode: 'pick' }) || c.params.color;
      c.colorRef = null;
    }
    this.palettes.splice(this.palettes.indexOf(pal), 1);
  }

  /** Merge the accumulator to DMX: intensity HTP, colour/position LTP. */
  _flush() {
    const m = this.masters;
    const master = m.blackout ? 0 : m.dimmer;
    for (const fx of this.fixtures) {
      if (!fx.profile) continue;
      const a = this._acc.get(fx);
      if (fx.profile.offsetOf('Dimmer') >= 0) writeAttr(fx, 'Dimmer', a ? a.dim * master : 0);
      // a look that says nothing about colour is white, not whatever was there before
      if (a && (a.rgb || a.lit)) writeRGB(fx, ...(a.rgb || WHITE));
      // heads stay where they were between looks; a new one starts out looking at the floor in front of it
      if (a && a.pan != null) { writeAttr(fx, 'Pan', a.pan); writeAttr(fx, 'Tilt', a.tilt); fx.aimed = true; }
      else if (!fx.aimed) { writeAttr(fx, 'Pan', HOME.pan); writeAttr(fx, 'Tilt', HOME.tilt); fx.aimed = true; }
      for (const k in REST) if (fx.profile.offsetOf(k) >= 0) writeAttr(fx, k, REST[k]);
      if (fx.profile.offsetOf('Trigger') >= 0) writeAttr(fx, 'Trigger', a && a.trig && !m.blackout ? 1 : 0);
      if (a && a.height != null) writeAttr(fx, 'Height', a.height);
    }
  }
}

export const GROUPS = [
  { id: 'movers', label: 'Movers' },
  { id: 'pars', label: 'LED PARs' },
  { id: 'bars', label: 'Bars' },
  { id: 'lasers', label: 'Lasers' },
  { id: 'sparks', label: 'Cold sparks' },
  { id: 'selection', label: 'Selection' },
  { id: 'all', label: 'All fixtures' },
];
