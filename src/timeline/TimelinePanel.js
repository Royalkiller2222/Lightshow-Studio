// The Program workspace's timeline, built like a DAW:
//   ruler   — bars, section markers (double-click to add, drag to move), the
//             part that loops, the playhead
//   song    — the waveform of the loaded track (zooms with the view)
//   tracks  — named tracks ("Laser 1", "Movers"…), each a row of clips. A laser
//             clip wears its own colours and a picture of its pattern
//             (clipArt.js). The header has mute / solo; in Pro a laser track
//             opens to show its keyframe curves (CurveLanes.js).
// Clips are dragged, trimmed at both ends and faded with their corner handles;
// several can be selected (drag a frame, Ctrl+click) and copied, pasted,
// duplicated and split (clipEdit.js). The view zooms (Ctrl+wheel, the +/-
// buttons, Fit) and scrolls (Shift+wheel, the scrollbar, or following the
// playhead). Cue editing lives in CueInspector; track and marker editing in the
// Inspector. All show data lives on the engine.

import { GROUPS } from '../show/ShowEngine.js';
import { patternByKey, hasFlow } from '../laser/patterns.js';
import { keyTimes } from '../laser/envelopes.js';
import { newMove } from '../laser/moves.js';
import { icon } from '../ui/icons.js';
import { esc, clamp, prefs } from '../ui/dom.js';
import { menu, toast } from '../ui/overlays.js';
import { tc } from '../ui/theme.js';
import { SLOTS, slotOf, makeLayer, setLayer, lookLayers, LOOK_BY_KEY } from '../show/looks.js';
import { lookName } from '../show/ShowEngine.js';
import { snapTime, barLen } from './snap.js';
import { copyCues, pasteCues, splitCue, addCopy } from './clipEdit.js';
import { cueColors, clipBackground, drawClipThumb, laserLabel, movesLabel } from './clipArt.js';
import { CurveLanes } from './CurveLanes.js';
import { DND_TYPE, dragged, readDrop } from './dnd.js';

const NOAUDIO_WINDOW = 30; // seconds of editable timeline when no song is loaded
const NEW_BARS = 2;        // how long a newly added cue is
const SLIP = 3;            // px the mouse may move in a click without it becoming a drag
const HIT = 7;             // px radius for grabbing a marker
const EDGE = 26;           // px from the side where dragging a clip scrolls the view
const MAX_PPS = 400;       // most zoomed-in: px per second
const THUMB_FROM = 74;     // px: narrower clips have no room for a picture

const isSparks = (layers) => layers.some((l) => l.effectKey === 'sparks');

export class TimelinePanel {
  /**
   * opts: onLoadAudio(file), onEdit() (undo checkpoint), onAutoShow(),
   *       isPro() (keyframes show in Pro only),
   *       onSelect(kind: 'cue'|'track'|'marker'|null, obj),
   *       onCueMoved(cue) (dragged/resized), onCurveChange(cue) (keys edited here),
   *       onCurvePick(key), laserTargetLabel(track): projector names for a
   *       laser track's header, or ''
   */
  constructor(transport, audio, engine, root, opts = {}) {
    this.transport = transport;
    this.audio = audio;
    this.engine = engine;
    this.root = root;
    this.o = opts;
    if (!engine.markers) engine.markers = [];

    this.selection = new Set();  // selected clips…
    this.selected = null;        // …and the one the inspector shows
    this.selectedTrack = null;
    this.selectedMarker = null;
    this.curves = new CurveLanes(this);
    this.clipboard = null;       // see clipEdit.js
    this.pps = 0;                // px per second (0 = not laid out yet -> fit)
    this.t0 = 0;                 // time at the left edge of the view
    this._clips = new Map();     // cue id -> { el, sig }
    this._sorted = [];           // the cues by time
    this._hidden = new Set();    // laser cues another one plays over
    this._follow = true;         // the view goes along with the playhead
    this._wave = { key: '', peaks: null };

    root.innerHTML = `
      <div class="tl-toolbar">
        <button type="button" class="btn sm" data-act="load-audio" title="Load a song (mp3, wav, ogg, m4a) — its tempo is detected automatically">${icon('music', 'sm')}Load song</button>
        <span class="tl-track"><span class="nm none" data-role="audio-name">No song loaded — the clock runs free</span></span>
        <label class="tl-vol" data-role="vol" title="Volume" hidden>${icon('volume', 'sm')}<input type="range" min="0" max="1" step="0.01" aria-label="Volume" /></label>
        <span class="tl-spacer"></span>
        <button type="button" class="btn sm" data-act="auto-show" title="Let the app make a laser show from the song's builds, drops and breaks">${icon('sparkles', 'sm')}Auto show</button>
        <button type="button" class="btn sm" data-act="add-marker" title="Name this moment of the song (M)">${icon('flag', 'sm')}Marker</button>
        <button type="button" class="btn sm" data-act="loop" aria-pressed="false" title="Play one part over and over: the selected clips, or the section you're in (L)">${icon('loop', 'sm')}Loop</button>
        <span class="tl-zoom">
          <button type="button" class="btn ghost icon sm" data-act="zoom-out" title="Zoom out (Ctrl+wheel)" aria-label="Zoom out">${icon('minus', 'sm')}</button>
          <button type="button" class="btn ghost icon sm" data-act="zoom-in" title="Zoom in (Ctrl+wheel)" aria-label="Zoom in">${icon('plus', 'sm')}</button>
          <button type="button" class="btn ghost sm" data-act="fit" title="Show the whole song">Fit</button>
        </span>
        <input type="file" accept="audio/*" data-role="audio-file" hidden />
      </div>
      <div class="tl-row tl-ruler-row">
        <div class="tl-corner muted small" data-role="corner">Bars</div>
        <div class="tl-cv"><canvas data-role="ruler" title="Click to move the playhead · double-click to add a marker"></canvas></div>
      </div>
      <div class="tl-row tl-song-row">
        <div class="tl-corner" title="The song">${icon('music', 'sm')}<span data-role="song-label">Song</span></div>
        <div class="tl-cv"><canvas data-role="wave" title="Click to move the playhead"></canvas></div>
      </div>
      <div class="tl-trackwrap">
        <div class="tl-tracks" data-role="tracks"></div>
        <div class="tl-ph" data-role="ph"></div>
      </div>
      <div class="tl-row tl-hbar">
        <div class="tl-corner"></div>
        <div class="tl-hscroll" data-role="hscroll"><div data-role="hspace"></div></div>
      </div>`;

    this.$ = (s) => root.querySelector(s);
    this.ruler = this.$('[data-role="ruler"]');
    this.wave = this.$('[data-role="wave"]');
    this.tracksEl = this.$('[data-role="tracks"]');
    this.ph = this.$('[data-role="ph"]');
    this.hscroll = this.$('[data-role="hscroll"]');
    this.hspace = this.$('[data-role="hspace"]');

    this._wire();
    this.render();
  }

  // ===================================================================== view
  _window() {
    // It reaches past the last cue, so every clip's end stays in reach — also
    // when the song is shorter than the show made for another one.
    let end = 0;
    for (const c of this.engine.cues) end = Math.max(end, c.start + c.duration);
    if (this.transport.hasAudio && this.transport.duration > 0) return end > this.transport.duration + 0.5 ? end + 4 : this.transport.duration;
    for (const m of this.engine.markers) end = Math.max(end, m.t);
    return Math.max(NOAUDIO_WINDOW, end + 4);
  }

  /** Show length the top bar displays. */
  get length() { return this.transport.hasAudio ? this.transport.duration : this._window(); }

  get bodyW() { return this.ruler.clientWidth; }
  get span() { return this.pps > 0 ? this.bodyW / this.pps : this._window(); }
  x(t) { return (t - this.t0) * this.pps; }
  t(x) { return this.t0 + x / this.pps; }
  _pro() { return this.o.isPro?.() ?? true; }

  _minPps() { return this.bodyW > 0 ? (this.bodyW / this._window()) * 0.5 : 1; }

  fit() {
    if (!this.bodyW) return;
    this.pps = this.bodyW / this._window();
    this.t0 = 0;
    this._viewChanged();
  }

  /** Zoom by `factor`, keeping time `at` (default: the playhead when it's in view, else the middle) under the same pixel. */
  zoom(factor, at = null) {
    if (!this.bodyW) return;
    const now = this.transport.time;
    const anchorT = at ?? (now >= this.t0 && now <= this.t0 + this.span ? now : this.t(this.bodyW / 2));
    const ax = this.x(anchorT);
    this.pps = clamp(this.pps * factor, this._minPps(), MAX_PPS);
    this.t0 = anchorT - ax / this.pps;
    this._viewChanged();
  }

  scrollBy(seconds) { this.t0 += seconds; this._viewChanged(); }

  /** The user moved the view: stay there, also while the song plays on. */
  _lookAround() {
    const t = this.transport.time;
    if (t < this.t0 || t > this.t0 + this.span) this._follow = false;
  }

  _clampView() {
    const maxT0 = Math.max(0, this._window() - this.span * 0.9);
    this.t0 = clamp(this.t0, 0, maxT0);
  }

  _viewChanged() {
    this._clampView();
    this._syncScrollbar();
    this._layoutClips();
  }

  _syncScrollbar() {
    const total = Math.max(this.bodyW, (this._window() + this.span * 0.1) * this.pps);
    this.hspace.style.width = `${Math.round(total)}px`;
    this._syncingScroll = true;
    this.hscroll.scrollLeft = this.t0 * this.pps;
    this._syncingScroll = false;
  }

  // ================================================================== wiring
  _wire() {
    const audioFile = this.$('[data-role="audio-file"]');
    this.root.addEventListener('click', (e) => {
      const act = e.target.closest('[data-act]')?.dataset.act;
      if (act === 'load-audio') this.pickAudio();
      else if (act === 'add-marker') this.addMarker();
      else if (act === 'add-laser-track') this.addTrack('laser');
      else if (act === 'add-fixture-track') this.addTrack('fixture');
      else if (act === 'zoom-in') this.zoom(1.5);
      else if (act === 'zoom-out') this.zoom(1 / 1.5);
      else if (act === 'fit') this.fit();
      else if (act === 'loop') this.toggleLoop();
      else if (act === 'auto-show') this.o.onAutoShow?.();
    });
    audioFile.addEventListener('change', () => {
      const file = audioFile.files[0], use = this._useSong || this.o.onLoadAudio;
      this._useSong = null;
      audioFile.value = '';
      if (file) use?.(file);
    });
    audioFile.addEventListener('cancel', () => { this._useSong = null; });

    const vol = this.$('[data-role="vol"] input');
    vol.value = String(prefs.get('volume', 0.8));
    this.audio.volume = +vol.value;
    vol.addEventListener('input', () => { this.audio.volume = +vol.value; prefs.set('volume', +vol.value); });

    this.hscroll.addEventListener('scroll', () => {
      if (this._syncingScroll || !this.pps) return;
      this.t0 = this.hscroll.scrollLeft / this.pps;
      this._clampView();
      this._layoutClips();
      this._lookAround();
    });

    // Wheel: Ctrl = zoom at the cursor; Shift (or over the ruler/song) = scroll in time.
    const onWheel = (e, timeAxis) => {
      if (!this.pps) return;
      const r = this.ruler.getBoundingClientRect();
      if (e.ctrlKey) {
        e.preventDefault();
        this.zoom(Math.exp(-e.deltaY * 0.0015), this.t(e.clientX - r.left));
      } else if (timeAxis || e.shiftKey) {
        e.preventDefault();
        this.scrollBy(((e.shiftKey ? e.deltaY || e.deltaX : (e.deltaX || e.deltaY)) / this.pps));
      } else return;
      this._lookAround();
    };
    this.ruler.addEventListener('wheel', (e) => onWheel(e, true), { passive: false });
    this.wave.addEventListener('wheel', (e) => onWheel(e, true), { passive: false });
    this.tracksEl.addEventListener('wheel', (e) => onWheel(e, false), { passive: false });
    this.transport.onChange((_t, why) => { if (why !== 'loop') this._follow = true; }); // played, stopped, jumped: show where it is

    this.wave.addEventListener('pointerdown', (e) => this._scrub(e, this.wave));
    this.ruler.addEventListener('pointerdown', (e) => this._onRulerDown(e));
    this.ruler.addEventListener('dblclick', (e) => {
      const r = this.ruler.getBoundingClientRect();
      if (!this._markerAt(e.clientX - r.left)) this.addMarker(snapTime(this.transport, this.t(e.clientX - r.left)));
    });
    this.ruler.addEventListener('contextmenu', (e) => this._onRulerMenu(e));

    this.tracksEl.addEventListener('pointerdown', (e) => this._onTracksDown(e));
    this.tracksEl.addEventListener('click', (e) => this._onTracksClick(e));
    this.tracksEl.addEventListener('dblclick', (e) => this._onTracksDblClick(e));
    this.tracksEl.addEventListener('contextmenu', (e) => this._onTracksMenu(e));
    this.tracksEl.addEventListener('keydown', (e) => {
      if ((e.key === 'Delete' || e.key === 'Backspace') && e.target.matches('canvas')) {
        e.preventDefault();
        e.stopPropagation(); // Del in a curve lane means "this keyframe"
        this.curves.remove();
      }
    });

    this.tracksEl.addEventListener('dragover', (e) => this._onDragOver(e));
    this.tracksEl.addEventListener('dragleave', (e) => { if (!this.tracksEl.contains(e.relatedTarget)) this._clearGhost(); });
    this.tracksEl.addEventListener('drop', (e) => this._onDrop(e));

    new ResizeObserver(() => { if (this.bodyW && !this.pps) this.fit(); else if (this.pps) this._viewChanged(); }).observe(this.ruler);
  }

  // ================================================================ tracks
  _defaultTrackName(kind, groupId = 'movers') {
    const taken = new Set(this.engine.tracks.map((t) => t.name));
    if (kind === 'laser') {
      let n = 1;
      while (taken.has(`Laser ${n}`)) n++;
      return `Laser ${n}`;
    }
    // Fixture tracks are named after the fixtures they drive.
    const base = GROUPS.find((x) => x.id === groupId)?.label ?? 'Fixtures';
    let n = 2;
    if (!taken.has(base)) return base;
    while (taken.has(`${base} ${n}`)) n++;
    return `${base} ${n}`;
  }

  /** A new track. Laser tracks go on top: the top one is the one you see. target: only these projectors. */
  _newTrack(kind, groupId = 'movers', target = null) {
    return this.engine.addTrack({ kind, groupId, target, name: this._defaultTrackName(kind, groupId), open: false, index: kind === 'laser' ? 0 : null });
  }

  /** Can the lights of this group do it: a burst of sparks, or any other look? (With none in the room: by its name.) */
  _canPlay(groupId, sparks) {
    const lights = this.engine.groupFixtures(groupId);
    if (!lights.length) return sparks ? groupId === 'sparks' || groupId === 'all' : groupId !== 'sparks';
    return lights.some((f) => f.profile?.has(sparks ? 'Trigger' : 'Dimmer'));
  }

  /** The lights a look on a new track is for: moving heads, else what there is. */
  _groupFor(sparks) {
    if (sparks) return 'sparks';
    return ['movers', 'pars', 'bars'].find((g) => this.engine.groupFixtures(g).length) ?? 'movers';
  }

  addTrack(kind, { groupId = this._groupFor(false) } = {}) {
    const track = this._newTrack(kind, groupId);
    this.render();
    this.selectTrack(track);
    this.o.onEdit?.();
    return track;
  }

  deleteTrack(track) {
    if (!track) return;
    for (const c of [...this.selection]) if (c.track === track.id) this.selection.delete(c);
    if (this.selected?.track === track.id) this.selectCue(null);
    if (this.selectedTrack === track) this.selectTrack(null);
    this.engine.removeTrack(track.id);
    this.render();
    this.o.onEdit?.();
  }

  moveTrack(track, delta) {
    this.engine.moveTrack(track.id, delta);
    this.render();
    this.o.onEdit?.();
  }

  /** Put a cue's track above the one whose clips play over it. */
  bringToFront(cue) {
    const by = this.engine.coveredBy(cue), track = this.engine.trackOf(cue), other = by && this.engine.trackOf(by);
    if (!track || !other || track === other) return;
    const from = this.engine.tracks.indexOf(track), to = this.engine.tracks.indexOf(other);
    if (from > to) this.engine.moveTrack(track.id, to - from);
    this.render();
    this.o.onEdit?.();
  }

  // ================================================================== cues
  _overlaps(trackId, start, dur, except = null) {
    return this.engine.cues.some((c) => c !== except && c.track === trackId && c.start < start + dur - 1e-3 && start < c.start + c.duration - 1e-3);
  }

  /**
   * Which track a new clip goes on: the selected one if it has room, else the
   * highest one with room where nothing above would hide it; null = start a new
   * one (on top). Tracks made by Auto are left alone: a new take replaces them.
   * A look goes where the lights can do it (sparks: a burst of cold sparks).
   */
  _trackFor(kind, start, dur, sparks = false) {
    const ok = (t) => t && t.kind === kind && !t.auto && (kind === 'laser' || this._canPlay(t.groupId, sparks));
    if (ok(this.selectedTrack) && !this._overlaps(this.selectedTrack.id, start, dur)) return this.selectedTrack;
    const own = this.selected && this.engine.trackOf(this.selected);
    if (ok(own) && !this._overlaps(own.id, start, dur) && kind !== 'laser') return own;
    for (const t of this.engine.tracks) {
      if (t.kind !== kind) continue;
      if (ok(t) && !this._overlaps(t.id, start, dur)) return t;
      if (kind === 'laser' && !t.mute && this._overlaps(t.id, start, dur)) return null; // lower down it wouldn't be seen
    }
    return null;
  }

  /** Where and how long a new clip is: two bars from the beat nearest `time` (default: the playhead). */
  _placement(time) {
    const win = this.length, len = Math.min(NEW_BARS * barLen(this.transport), win);
    const at = time ?? snapTime(this.transport, this.transport.time);
    return { start: clamp(at, 0, Math.max(0, win - len)), duration: len };
  }

  addLaserCueAt(pattern, time, trackId) {
    const { start, duration } = this._placement(time);
    const track = (trackId != null && this.engine.tracks.find((t) => t.id === trackId)) || this._trackFor('laser', start, duration) || this._newTrack('laser');
    const cue = this.engine.addLaserCue({ pattern, start, duration, track: track.id });
    // a picture that stands still would look dead next to the music: give it a pulse
    if (!hasFlow(patternByKey(pattern))) cue.moves = { pulse: { ...newMove('pulse'), amount: 0.35 } };
    this._added(cue);
    return cue;
  }

  /** Add a look cue from `layers` (+ name) on a fixture track whose lights can do it. */
  _addLook(layers, name, time, trackId) {
    const { start, duration } = this._placement(time), sparks = isSparks(layers);
    const track = (trackId != null && this.engine.tracks.find((t) => t.id === trackId)) || this._trackFor('fixture', start, duration, sparks) || this._newTrack('fixture', this._groupFor(sparks));
    const cue = this.engine.addCue({ layers, name, groupId: track.groupId, start, duration, track: track.id });
    this._added(cue);
    return cue;
  }

  /** A one-layer look from a single effect. */
  addFixtureCueAt(effectKey, time, trackId) {
    const layers = [makeLayer(effectKey)];
    return this._addLook(layers, lookName(layers), time, trackId);
  }

  /** A ready-made look from the library (looks.js). */
  addLookAt(key, time, trackId) {
    const preset = LOOK_BY_KEY[key];
    return preset ? this._addLook(lookLayers(key), preset.name, time, trackId) : null;
  }

  /** Something from the library, at the playhead. */
  addItem(item) {
    if (item.kind === 'pattern') return this.addLaserCueAt(item.key);
    return item.kind === 'look' ? this.addLookAt(item.key) : this.addFixtureCueAt(item.key);
  }

  _added(cue) {
    this.render();
    this.selectCue(cue);
    this._reveal(cue);
    this.o.onEdit?.();
  }

  /** Scroll so that a clip can be seen. */
  _reveal(cue) {
    if (this.pps && (cue.start > this.t0 + this.span * 0.95 || cue.start + cue.duration < this.t0)) { this.t0 = cue.start - this.span * 0.1; this._viewChanged(); }
    this.tracksEl.querySelector(`.trk[data-track="${cue.track}"]`)?.scrollIntoView({ block: 'nearest' });
  }

  deleteCue(cue) { if (cue) this.deleteCues([cue]); }
  deleteSelected() { this.deleteCues([...this.selection]); }
  deleteCues(list) {
    if (!list.length) return;
    for (const c of list) { this.engine.removeCue(c.id); this.selection.delete(c); }
    this._select([...this.selection]);
    this.render();
    this.o.onEdit?.();
  }

  // ========================================================= copy and paste
  copy() { const c = copyCues(this.engine, [...this.selection]); if (c) this.clipboard = c; return !!c; }
  cut() { if (this.copy()) this.deleteSelected(); }

  /** Paste at `at` (default: the beat nearest the playhead). onto: a track to prefer. */
  paste(at = snapTime(this.transport, this.transport.time), onto = null) {
    if (this.clipboard) this._paste(this.clipboard, Math.max(0, at), onto);
  }

  /** A copy of the selected clips right behind them. */
  duplicate() {
    const c = copyCues(this.engine, [...this.selection]);
    if (c) this._paste(c, c.end);
  }

  _paste(clip, at, onto = null) {
    // Clips that were on one track stay together: on `onto` (where the user
    // points) or that track, or for looks another one for the same lights, if all
    // of them fit there; else on a new one that plays on what theirs did.
    const to = new Map(), { engine } = this, here = engine.projectors();
    const made = pasteCues(engine, clip, at, (d) => {
      if (to.has(d.track)) return to.get(d.track);
      const mine = clip.cues.filter((c) => c.track === d.track), { groupId, target } = clip.tracks.get(d.track);
      const free = (t) => t?.kind === d.kind && mine.every((c) => !this._overlaps(t.id, at + c.start - clip.start, c.duration));
      const can = (t) => d.kind === 'laser' || mine.every((c) => this._canPlay(t.groupId, isSparks(c.layers)));
      const same = (t) => d.kind === 'fixture' && t.groupId === groupId && !t.auto;
      const track = (free(onto) && can(onto) ? onto : null) ?? engine.tracks.find((t) => t.id === d.track && free(t)) ?? engine.tracks.find((t) => same(t) && free(t))
        ?? this._newTrack(d.kind, groupId ?? 'movers', target?.some((p) => here.includes(p)) ? target : null);
      to.set(d.track, track);
      return track;
    });
    this._select(made);
    this.render();
    this._reveal(made[0]);
    this.o.onEdit?.();
  }

  /** Cut the selected clips (with none selected: whatever is under the playhead) in two at the playhead. */
  split(t = this.transport.time) {
    const under = (c) => t > c.start && t < c.start + c.duration;
    const made = (this.selection.size ? [...this.selection] : this.engine.cues).filter(under).map((c) => splitCue(this.engine, c, t)).filter(Boolean);
    if (!made.length) { toast(`Put the playhead where you want to cut${this.selection.size ? ' the clip' : ''}, then press S.`); return; }
    this._select(made);
    this.render();
    this.o.onEdit?.();
  }

  /** Move the selected clips by some beats. */
  nudge(beats) {
    const list = [...this.selection];
    if (!list.length) return;
    const dt = Math.max((beats * barLen(this.transport)) / 4, -Math.min(...list.map((c) => c.start)));
    for (const c of list) c.start += dt;
    this.render();
    this.o.onCueMoved?.(this.selected);
    this.o.onEdit?.();
  }

  // =============================================================== markers
  addMarker(t = this.transport.time) {
    const m = { t: Math.max(0, t), name: `Marker ${this.engine.markers.length + 1}` };
    this.engine.markers.push(m);
    this.engine.markers.sort((a, b) => a.t - b.t);
    this.selectMarker(m);
    this.o.onEdit?.();
    return m;
  }

  deleteMarker(m) {
    const i = this.engine.markers.indexOf(m);
    if (i < 0) return;
    this.engine.markers.splice(i, 1);
    if (this.selectedMarker === m) this.selectMarker(null);
    this.o.onEdit?.();
  }

  _markerAt(x) {
    let best = null, bestD = HIT;
    for (const m of this.engine.markers) {
      const d = Math.abs(this.x(m.t) - x);
      if (d <= bestD) { bestD = d; best = m; }
    }
    return best;
  }

  /** The part between two markers that `t` is in: { a, b }. */
  _section(t) {
    const ms = this.engine.markers;
    const a = [...ms].reverse().find((m) => m.t <= t + 1e-3)?.t ?? 0, b = ms.find((m) => m.t > t + 1e-3)?.t ?? this._window();
    return { a, b };
  }

  /** Loop the selected clips, else the section the playhead is in; off when it's on. */
  toggleLoop(range = null) {
    if (this.transport.loop && !range) this.transport.loop = null;
    else {
      const sel = [...this.selection];
      const r = range || (sel.length ? { a: Math.min(...sel.map((c) => c.start)), b: Math.max(...sel.map((c) => c.start + c.duration)) } : this._section(this.transport.time));
      r.b = Math.min(r.b, this._window());
      if (r.b - r.a < 0.2) return;
      this.transport.loop = r;
      const t = this.transport.time;
      if (t < r.a || t >= r.b) this.transport.seek(r.a);
    }
    this._syncLoop();
  }

  stopLoop() { this.transport.loop = null; this._syncLoop(); }

  _syncLoop() { this.$('[data-act="loop"]').setAttribute('aria-pressed', String(!!this.transport.loop)); }

  // ============================================================= selection
  /** Select these clips; `primary` is the one the inspector shows. */
  _select(cues, primary = cues[cues.length - 1] || null) {
    this.selection = new Set(cues);
    this.selected = primary;
    this.selectedTrack = null;
    this.selectedMarker = null;
    if (primary) {
      if (primary.kind === 'laser') this.curves.focus = { trackId: primary.track, key: this.curves.focus?.key || 'size' };
    }
    this.curves.sel = null;
    this._markSelection();
    this.o.onSelect?.(primary ? 'cue' : null, primary);
  }

  selectCue(cue) { this._select(cue ? [cue] : []); }
  selectCues(cues, primary) { this._select(cues, primary); }
  /** The laser clips you can see at the playhead. */
  lasersNow() {
    const t = this.transport.time;
    return this.engine.cues.filter((c) => c.kind === 'laser' && t >= c.start && t < c.start + c.duration && !this._hidden.has(c) && this.engine.audible(c));
  }
  selectAll() { this._select([...this.engine.cues], this.selected || this.engine.cues[0]); }

  selectTrack(track) {
    this.selectedTrack = track;
    if (track) { this.selection.clear(); this.selected = null; this.selectedMarker = null; }
    this._markSelection();
    this.o.onSelect?.(track ? 'track' : null, track);
  }

  selectMarker(m) {
    this.selectedMarker = m;
    if (m) { this.selection.clear(); this.selected = null; this.selectedTrack = null; }
    this._markSelection();
    this.o.onSelect?.(m ? 'marker' : null, m);
  }

  _markSelection() {
    this.curves.stale = true;
    const ids = new Set([...this.selection].map((c) => c.id));
    for (const [id, c] of this._clips) c.el.classList.toggle('sel', ids.has(id));
    for (const el of this.tracksEl.querySelectorAll('.trk')) el.classList.toggle('sel', Number(el.dataset.track) === this.selectedTrack?.id);
  }

  /** Open a laser cue's track and show the `key` curve lane (from the inspector). */
  focusCurve(cue, key) {
    const track = this.engine.trackOf(cue);
    if (!track || track.kind !== 'laser') return;
    this.curves.focus = { trackId: track.id, key };
    track.open = true;
    this.render();
  }

  // ================================================================ render
  /** Rebuild the track rows (after data changes). Clip positions come from the view. */
  render() {
    const tracks = this.engine.tracks;
    const rows = tracks.map((t) => this._trackHtml(t)).join('');
    // Nothing programmed yet: a "how to start" card under the tracks.
    const song = this.transport.hasAudio;
    const empty = this.engine.cues.length ? '' : `
      <div class="tl-empty" data-role="empty">
        <b>Program your show</b>
        <ol>
          <li class="${song ? 'done' : ''}">Load a song: its tempo is found for you${song ? '' : `<button type="button" class="btn sm" data-act="load-audio">${icon('music', 'sm')}Load song</button>`}</li>
          <li>Drag a laser pattern from the library to where you want it, or double-click it to put it at the playhead</li>
          <li>Press <kbd>Space</kbd> to watch</li>
        </ol>
        ${song ? `<p>Or let the app make a first version to change: <button type="button" class="btn sm primary" data-act="auto-show">${icon('sparkles', 'sm')}Auto show</button></p>` : ''}
      </div>`;
    this._clips.clear();
    this.tracksEl.innerHTML = `${rows}
      <div class="trk-add" data-role="newtrack">${icon('plus', 'sm')}<span>${tracks.length ? 'Drop something here for a new track, or add an empty one:' : 'Drag a laser pattern from the library here, or add an empty track:'}</span>
        <button type="button" class="btn sm ghost" data-act="add-laser-track">${icon('laser', 'sm')}Laser track</button>
        <button type="button" class="btn sm ghost" data-act="add-fixture-track">${icon('moving-head', 'sm')}Lights track</button></div>${empty}`;
    this.curves.collect(this.tracksEl, tracks);
    this.curves.dropHiddenKey();
    this._sorted = [...this.engine.cues].sort((a, b) => a.start - b.start);
    this._hidden = new Set(this.engine.cues.length > 1500 ? [] : this.engine.cues.filter((c) => c.kind === 'laser' && this.engine.coveredBy(c)));
    this._layoutClips();
    this._markSelection();
  }

  /** Back-compat name used by the rest of the app. */
  renderCues() { this.render(); }

  _trackHtml(t) {
    const laser = t.kind === 'laser', pro = this._pro();
    const g = GROUPS.find((x) => x.id === t.groupId);
    // Under the name: the fixtures a fixture track drives, or the projectors a
    // laser track plays on (only when it's not simply all of them).
    const sub = laser ? (this.o.laserTargetLabel?.(t) || '') : (g ? g.label : '');
    return `
      <div class="trk${laser ? ' laser' : ''}${t.mute ? ' muted' : ''}" data-track="${t.id}">
        <div class="trk-head" data-track-head="${t.id}" title="Click to edit the track · double-click to rename">
          ${laser && pro ? `<button type="button" class="trk-chev" data-act-trk="open" title="${t.open ? 'Hide' : 'Show'} the keyframe curves" aria-label="Keyframe curves" aria-expanded="${t.open}">${icon(t.open ? 'chev-down' : 'chev-right', 'sm')}</button>` : '<span class="trk-chev none"></span>'}
          <span class="trk-ico">${icon(laser ? 'laser' : 'moving-head', 'sm')}</span>
          <span class="trk-txt" title="${esc(t.name)}${sub ? ` — ${laser ? 'plays on' : 'drives'} ${esc(sub)}` : ''}"><span class="trk-name">${esc(t.name)}</span>${sub && !t.name.includes(sub) ? `<span class="trk-sub">${esc(sub)}</span>` : ''}</span>
          <button type="button" class="trk-btn" data-act-trk="mute" aria-pressed="${t.mute}" title="Mute: don't play this track" aria-label="Mute">M</button>
          <button type="button" class="trk-btn solo${t.solo ? '' : ' pro'}" data-act-trk="solo" aria-pressed="${t.solo}" title="Solo: play only the tracks marked S" aria-label="Solo">S</button>
        </div>
        <div class="trk-body" data-track-body="${t.id}"></div>
      </div>${laser && pro && t.open ? this.curves.html(t) : ''}`;
  }

  /** Position every clip for the current zoom/scroll, and draw the ones that changed. */
  _layoutClips() {
    this.curves.stale = true;
    if (!this.pps) return;
    const bodies = new Map([...this.tracksEl.querySelectorAll('[data-track-body]')].map((b) => [Number(b.dataset.trackBody), b]));
    const viewEnd = this.t0 + this.span, seen = new Set(), covered = new Map();
    for (const cue of this._sorted) {
      const body = bodies.get(cue.track);
      if (!body || cue.start > viewEnd || cue.start + cue.duration < this.t0) continue;
      // Thousands of short cues seen from afar (an imported sequence): one that
      // would lie under its neighbour's few pixels isn't drawn.
      const x = this.x(cue.start), w = cue.duration * this.pps;
      if (w < 5 && x < (covered.get(cue.track) ?? -Infinity) && !this.selection.has(cue)) continue;
      covered.set(cue.track, x + Math.max(6, w));
      seen.add(cue.id);
      let c = this._clips.get(cue.id);
      if (!c) this._clips.set(cue.id, c = { el: this._clipShell(cue), sig: '' });
      const sig = this._clipSig(cue);
      if (sig !== c.sig) { c.sig = sig; this._drawClip(c.el, cue); }
      this._placeClip(c.el, cue);
      if (c.el.parentNode !== body) body.appendChild(c.el);
    }
    for (const [id, c] of this._clips) if (!seen.has(id)) { c.el.remove(); this._clips.delete(id); }
  }

  /** Only what clips look like changed (a colour being dragged): cheaper than render(). */
  refreshClips() { this._layoutClips(); }

  _clipShell(cue) {
    const el = document.createElement('div');
    el.className = `tl-cue${cue.kind === 'laser' ? ' tl-cue-laser' : ''}${this.selection.has(cue) ? ' sel' : ''}`;
    el.dataset.id = cue.id;
    return el;
  }

  _clipSig(cue) {
    const look = cue.kind === 'laser'
      ? `${cue.pattern}|${cue.text ?? ''}|${cueColors(cue, this.engine.palettes)}|${movesLabel(cue)}|${this._pro() && cue.anim ? keyTimes(cue).join() : ''}|${this._hidden.has(cue)}`
      : `${cue.name}|${cue.layers.map((l) => l.effectKey)}`;
    return `${look}|${cue.duration * this.pps > THUMB_FROM}`;
  }

  _drawClip(el, cue) {
    const laser = cue.kind === 'laser';
    let label, sub = '', extra = '', art = '';
    if (laser) {
      const colors = cueColors(cue, this.engine.palettes);
      label = laserLabel(cue);
      sub = movesLabel(cue);
      if (this._pro()) extra = keyTimes(cue).map((t) => `<span class="tl-kf" style="left:${t * 100}%"></span>`).join('');
      if (cue.duration * this.pps > THUMB_FROM) art = '<canvas class="tl-art"></canvas>';
      el.style.background = clipBackground(colors);
      el.style.setProperty('--c', colors[0]);
      el.classList.toggle('hidden-cue', this._hidden.has(cue));
    } else {
      label = cue.name || 'Look';
      // One dot per layer (intensity / colour / movement) shows what the look does.
      art = `<span class="look-dots">${SLOTS.map((s) => `<i class="slot-dot ${s.key}${cue.layers.some((l) => slotOf(l.effectKey) === s.key) ? '' : ' off'}"></i>`).join('')}</span>`;
    }
    el.title = `${label}${sub ? ` (${sub})` : ''}${this._hidden.has(cue) ? '\nYou don\'t see this one: a clip on a higher track plays over it' : ''}\nDrag to move (Shift: anywhere, Alt: copy) · drag an end to change its length · right-click for more`;
    el.innerHTML = `<i class="tl-fade in"></i><i class="tl-fade out"></i><span class="tl-in">${art}<span class="tl-cue-label"><b>${esc(label)}</b>${sub ? `<small>${esc(sub)}</small>` : ''}</span></span>${extra}
      <span class="tl-grip l" data-grip="l"></span><span class="tl-grip r" data-grip="r"></span><span class="tl-fh in" data-grip="in" title="Fade in: drag to the right"></span><span class="tl-fh out" data-grip="out" title="Fade out: drag to the left"></span>`;
    if (laser && art) drawClipThumb(el.querySelector('canvas'), cue, cueColors(cue, this.engine.palettes)[0]);
  }

  _placeClip(el, cue) {
    const x = this.x(cue.start), w = Math.max(6, cue.duration * this.pps);
    el.style.left = `${x}px`;
    el.style.width = `${w}px`;
    el.style.setProperty('--off', `${Math.max(0, Math.min(-x, w - 40))}px`); // the name stays in view when the clip starts left of it
    el.style.setProperty('--fi', `${Math.min(w, (cue.fadeIn || 0) * this.pps)}px`);
    el.style.setProperty('--fo', `${Math.min(w, (cue.fadeOut || 0) * this.pps)}px`);
    el.classList.toggle('tiny', w < 34);
  }

  // ======================================================== track pointer
  _cueOf(el) { const c = el?.closest?.('.tl-cue'); return c ? this.engine.cues.find((x) => x.id === Number(c.dataset.id)) || null : null; }
  _trackOf(el) { const r = el?.closest?.('.trk'); return r ? this.engine.tracks.find((t) => t.id === Number(r.dataset.track)) || null : null; }

  _onTracksDown(e) {
    if (e.button !== 0) return;
    const lane = e.target.closest('canvas[data-lane]');
    if (lane) { this.curves.onDown(e, lane); return; }
    if (e.target.closest('[data-act-trk], button')) return; // buttons handle click
    const cue = this._cueOf(e.target);
    if (cue) { this._onClipDown(e, cue); return; }
    if (e.target.closest('[data-track-body], .trk-add, .tl-empty') || e.target === this.tracksEl) this._onEmptyDown(e);
  }

  /** Empty track space: a click deselects and moves the playhead there, a drag selects what it frames. */
  _onEmptyDown(e) {
    const r = this.ruler.getBoundingClientRect(), box = this.tracksEl.getBoundingClientRect();
    if (e.clientX < r.left) return;
    const keep = e.ctrlKey || e.metaKey || e.shiftKey ? [...this.selection] : [];
    let frame = null;
    const move = (ev) => {
      if (!frame) {
        if (Math.hypot(ev.clientX - e.clientX, ev.clientY - e.clientY) <= SLIP) return;
        frame = document.createElement('div');
        frame.className = 'tl-marquee';
        this.tracksEl.appendChild(frame);
      }
      const x0 = Math.max(r.left, Math.min(e.clientX, ev.clientX)), x1 = Math.max(e.clientX, ev.clientX), y0 = Math.min(e.clientY, ev.clientY), y1 = Math.max(e.clientY, ev.clientY);
      Object.assign(frame.style, { left: `${x0 - box.left}px`, width: `${x1 - x0}px`, top: `${y0 - box.top + this.tracksEl.scrollTop}px`, height: `${y1 - y0}px` });
      const a = this.t(x0 - r.left), b = this.t(x1 - r.left);
      const rows = new Set([...this.tracksEl.querySelectorAll('.trk')].filter((row) => { const q = row.getBoundingClientRect(); return q.bottom > y0 && q.top < y1; }).map((row) => Number(row.dataset.track)));
      const hit = this.engine.cues.filter((c) => rows.has(c.track) && c.start < b && c.start + c.duration > a);
      this.selection = new Set([...keep.filter((c) => this.engine.cues.includes(c)), ...hit]);
      this._markSelection();
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      if (frame) { frame.remove(); this._select([...this.selection]); return; }
      if (keep.length) return;
      this.selectCue(null);
      if (e.target.closest('[data-track-body]')) this.transport.seek(clamp(this.t(e.clientX - r.left), 0, this._window()));
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  }

  _onTracksClick(e) {
    const btn = e.target.closest('[data-act-trk]');
    const head = e.target.closest('[data-track-head]');
    const pick = e.target.closest('[data-pick-curve]');
    if (pick) {
      this.curves.focus = { trackId: Number(pick.dataset.track), key: pick.dataset.pickCurve };
      this.render();
      this.o.onCurvePick?.(pick.dataset.pickCurve);
      return;
    }
    if (!head) return;
    const track = this.engine.tracks.find((t) => t.id === Number(head.dataset.trackHead));
    if (!track) return;
    if (btn) { this._trackAction(track, btn.dataset.actTrk); return; }
    this.selectTrack(track);
  }

  _trackAction(track, act) {
    if (act === 'open') track.open = !track.open;
    else if (act === 'mute') track.mute = !track.mute;
    else if (act === 'solo') track.solo = !track.solo;
    this.render();
    this.o.onEdit?.();
    this.o.onSelect?.(this.selectedTrack ? 'track' : (this.selected ? 'cue' : null), this.selectedTrack || this.selected);
  }

  _onTracksDblClick(e) {
    const head = e.target.closest('[data-track-head]');
    if (head && !e.target.closest('button')) { this._rename(head); return; }
    const lane = e.target.closest('canvas[data-lane]');
    if (lane) this.curves.onDblClick(e, lane);
  }

  _rename(head) {
    const track = this.engine.tracks.find((t) => t.id === Number(head.dataset.trackHead)), nameEl = head.querySelector('.trk-name');
    if (!track || !nameEl) return;
    const input = document.createElement('input');
    input.type = 'text';
    input.className = 'trk-rename';
    input.value = track.name;
    nameEl.replaceWith(input);
    input.focus();
    input.select();
    let done = false;
    const finish = (save) => {
      if (done) return;
      done = true;
      const v = input.value.trim();
      if (save && v && v !== track.name) { track.name = v; this.o.onEdit?.(); }
      this.render();
      this.o.onSelect?.(this.selectedTrack ? 'track' : (this.selected ? 'cue' : null), this.selectedTrack || this.selected);
    };
    input.addEventListener('keydown', (ev) => {
      ev.stopPropagation();
      if (ev.key === 'Enter') finish(true);
      else if (ev.key === 'Escape') finish(false);
    });
    input.addEventListener('blur', () => finish(true));
  }

  // -------------------------------------------------------- dragging clips
  _onClipDown(e, cue) {
    const add = e.ctrlKey || e.metaKey || e.shiftKey, was = this.selection.has(cue);
    // Shift means two things: a click adds the clip to the selection, a drag moves
    // it without snapping. Which one it is shows when the mouse moves.
    const wait = e.shiftKey && !e.ctrlKey && !e.metaKey && !was;
    const grip = e.target.closest('[data-grip]')?.dataset.grip || 'move';
    if (add && !was && !wait) this._select([...this.selection, cue], cue);
    else if (!was && !wait) this.selectCue(cue);
    else if (was && this.selected !== cue) this._select([...this.selection], cue);
    this.curves.dropKey(); // (Del means the clip now)

    const drag = { grip, x: e.clientX, y: e.clientY, last: e, moved: false, items: [], from: this.engine.trackOf(cue), dt: 0 };
    const grab = () => { drag.items = [...this.selection].map((c) => ({ c, start: c.start, dur: c.duration, fi: c.fadeIn || 0, fo: c.fadeOut || 0, track: this.engine.tracks.findIndex((t) => t.id === c.track) })); };
    grab();
    const start = () => {
      drag.moved = true;
      document.body.classList.add('dragging-clip');
      if (wait) { this.selectCue(cue); grab(); }
      if (grip === 'move' && e.altKey) { // Alt: leave the clips and drag copies of them
        const clip = copyCues(this.engine, [...this.selection]), i = clip.cues.findIndex((d) => d.start === cue.start && d.track === cue.track);
        const copies = clip.cues.map((d) => addCopy(this.engine, d));
        cue = copies[Math.max(0, i)];
        this._select(copies, cue);
        this.render();
        grab();
      }
      const tick = () => { // near the side: the view scrolls along
        if (!drag.moved || gone()) return;
        const r = this.ruler.getBoundingClientRect(), px = drag.last.clientX;
        const d = px > r.right - EDGE ? 1 : px < r.left + EDGE && px > r.left - 60 && this.t0 > 0 ? -1 : 0;
        if (d) { const t0 = this.t0; this.scrollBy((d * 9) / this.pps); drag.x -= (this.t0 - t0) * this.pps; apply(drag.last); }
        drag.raf = requestAnimationFrame(tick);
      };
      drag.raf = requestAnimationFrame(tick);
    };
    const apply = (ev) => { this._dragClips(drag, cue, ev); this._layoutClips(); this.o.onCueMoved?.(cue); };
    const end = () => {
      for (const [ev, fn] of [['pointermove', move], ['pointerup', up], ['pointercancel', up]]) window.removeEventListener(ev, fn);
      cancelAnimationFrame(drag.raf);
      document.body.classList.remove('dragging-clip');
    };
    /** Undone while the button was down (or another show is open): there is nothing left to drag. */
    const gone = () => { if (this.engine.cues.includes(cue)) return false; drag.moved = false; end(); return true; };
    const move = (ev) => {
      if (gone()) return;
      drag.last = ev;
      if (!drag.moved) { if (Math.abs(ev.clientX - drag.x) <= SLIP && Math.abs(ev.clientY - drag.y) <= SLIP * 2) return; start(); }
      apply(ev);
    };
    const up = (ev) => {
      if (ev.type === 'pointerup') move(ev); // where it was let go counts, whatever move events were lost
      if (gone()) return;
      end();
      if (drag.moved) {
        drag.moved = false;
        this._landClips(drag, cue.kind);
        this.render();
        this.o.onEdit?.();
        this.o.onSelect?.('cue', cue);
        return;
      }
      // just a click
      if (wait) this._select([...this.selection, cue], cue);
      else if (add && was) this._select([...this.selection].filter((c) => c !== cue)); // Ctrl+click again: out of the selection
      else if (!add && this.selection.size > 1) this.selectCue(cue);
      const t = this.transport.time;
      if (!add && !this.transport.playing && (t < cue.start || t >= cue.start + cue.duration)) this.transport.seek(cue.start); // show the one you're editing
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  }

  _dragClips(drag, cue, ev) {
    const { items, grip } = drag, me = items.find((i) => i.c === cue), win = this._window();
    const raw = (ev.clientX - drag.x) / this.pps, snap = (t) => (ev.shiftKey ? t : snapTime(this.transport, t));
    const least = Math.min(0.25, barLen(this.transport) / 8);
    if (grip === 'move') {
      const dt = clamp(snap(me.start + raw) - me.start, -Math.min(...items.map((i) => i.start)), Math.max(0, win - Math.max(...items.map((i) => i.start + i.dur))));
      for (const i of items) i.c.start = i.start + dt;
      // up / down: to other tracks of the same kind
      const over = this._trackOf(document.elementFromPoint(ev.clientX, ev.clientY));
      const by = over && over.kind === cue.kind ? this.engine.tracks.indexOf(over) - me.track : null;
      if (by != null) {
        for (const i of items) { const t = this.engine.tracks[i.track + by]; i.c.track = t && t.kind === i.c.kind ? t.id : this.engine.tracks[i.track].id; }
        this.engine.syncTracks();
      }
      const row = this.$('[data-role="newtrack"]');
      drag.newRow = !!document.elementFromPoint(ev.clientX, ev.clientY)?.closest('[data-role="newtrack"]');
      row.classList.toggle('drop', drag.newRow);
    } else if (grip === 'r') {
      const d = snap(me.start + me.dur + raw) - me.start - me.dur;
      for (const i of items) i.c.duration = clamp(i.dur + d, least, Math.max(least, win - i.start));
    } else if (grip === 'l') {
      const d = snap(me.start + raw) - me.start;
      for (const i of items) { const s = clamp(i.start + d, 0, i.start + i.dur - least); i.c.start = s; i.c.duration = i.start + i.dur - s; }
    } else {
      const k = grip === 'in' ? 'fadeIn' : 'fadeOut', d = grip === 'in' ? raw : -raw;
      for (const i of items) {
        const v = clamp((grip === 'in' ? i.fi : i.fo) + d, 0, i.dur - (grip === 'in' ? i.fo : i.fi));
        if (v * this.pps < 4) delete i.c[k]; else i.c[k] = Math.round(v * 100) / 100;
      }
    }
    // (from the fades it had: trimmed too far and back again, they're whole again)
    if (grip === 'l' || grip === 'r') for (const i of items) { if (i.fi) i.c.fadeIn = Math.min(i.fi, i.c.duration); if (i.fo) i.c.fadeOut = Math.min(i.fo, i.c.duration); }
  }

  /** Dropped on the "new track" row: they get one, for the same lights. kind: of the clip that was dragged. */
  _landClips(drag, kind) {
    if (!drag.newRow) return;
    const track = this._newTrack(kind, drag.from?.groupId || 'movers', drag.from?.target);
    for (const i of drag.items) if (i.c.kind === kind) i.c.track = track.id;
    this.engine.syncTracks();
  }

  // ----------------------------------------------------------------- menus
  _onTracksMenu(e) {
    e.preventDefault();
    const r = this.ruler.getBoundingClientRect(), at = Math.max(0, this.t(e.clientX - r.left));
    const cue = this._cueOf(e.target), track = this._trackOf(e.target);
    const paste = (t, onto) => ({ label: 'Paste', icon: 'paste', keys: 'Ctrl+V', off: !this.clipboard, run: () => this.paste(t, onto) });
    if (cue) {
      if (!this.selection.has(cue)) this.selectCue(cue);
      const n = this.selection.size, all = n > 1 ? ` ${n} clips` : '';
      const now = this.transport.time;
      menu(e.clientX, e.clientY, [
        { label: `Duplicate${all}`, icon: 'copy', keys: 'Ctrl+D', run: () => this.duplicate() },
        { label: `Copy${all}`, keys: 'Ctrl+C', run: () => this.copy() },
        { label: `Cut${all}`, keys: 'Ctrl+X', run: () => this.cut() },
        paste(),
        '-',
        { label: 'Split at the playhead', icon: 'split', keys: 'S', off: ![...this.selection].some((c) => now > c.start && now < c.start + c.duration), run: () => this.split() },
        { label: 'Play this part over and over', icon: 'loop', keys: 'L', run: () => { this.transport.loop = null; this.toggleLoop(); if (!this.transport.playing) this.transport.play(); } },
        '-',
        { label: `Delete${all}`, icon: 'trash', keys: 'Del', danger: true, run: () => this.deleteSelected() },
      ]);
      return;
    }
    if (e.target.closest('[data-track-head]') && track) {
      const i = this.engine.tracks.indexOf(track);
      this.selectTrack(track);
      menu(e.clientX, e.clientY, [
        { label: 'Rename', run: () => this._rename(this.tracksEl.querySelector(`[data-track-head="${track.id}"]`)) },
        { label: 'Select its clips', off: !this.engine.cues.some((c) => c.track === track.id), run: () => this._select(this.engine.cues.filter((c) => c.track === track.id)) },
        { label: track.mute ? 'Unmute' : 'Mute', run: () => this._trackAction(track, 'mute') },
        { label: track.solo ? 'Stop solo' : 'Solo: play only this', run: () => this._trackAction(track, 'solo') },
        '-',
        { label: 'Move up', icon: 'up', off: i === 0, run: () => this.moveTrack(track, -1) },
        { label: 'Move down', icon: 'down', off: i === this.engine.tracks.length - 1, run: () => this.moveTrack(track, 1) },
        '-',
        { label: 'Delete the track', icon: 'trash', danger: true, run: () => this.deleteTrack(track) },
      ]);
      return;
    }
    if (e.clientX < r.left) return;
    const beat = Math.max(0, snapTime(this.transport, at));
    menu(e.clientX, e.clientY, [
      { ...paste(beat, track), label: 'Paste here', keys: '' },
      { label: 'Add a marker here', icon: 'flag', run: () => this.addMarker(beat) },
      { label: 'Loop this section', icon: 'loop', run: () => this.toggleLoop(this._section(at)) },
      '-',
      { label: 'Select every clip', keys: 'Ctrl+A', off: !this.engine.cues.length, run: () => this.selectAll() },
    ]);
  }

  _onRulerMenu(e) {
    e.preventDefault();
    if (!this.pps) return;
    const r = this.ruler.getBoundingClientRect(), x = e.clientX - r.left, t = Math.max(0, this.t(x)), m = this._markerAt(x);
    if (m) this.selectMarker(m);
    const part = this._section(m ? m.t : t);
    menu(e.clientX, e.clientY, [
      m ? { label: 'Delete the marker', icon: 'trash', danger: true, run: () => this.deleteMarker(m) } : { label: 'Add a marker here', icon: 'flag', keys: 'M', run: () => this.addMarker(Math.max(0, snapTime(this.transport, t))) },
      '-',
      { label: 'Loop this section', icon: 'loop', run: () => this.toggleLoop(part) },
      { label: 'Stop looping', off: !this.transport.loop, run: () => this.stopLoop() },
      { label: 'Select the clips in this section', run: () => this._select(this.engine.cues.filter((c) => c.start >= part.a - 0.05 && c.start < part.b - 0.05)) },
    ]);
  }

  // ========================================================== ruler & song
  _scrub(e, canvas) {
    if (e.button !== 0 || !this.pps) return;
    const r = canvas.getBoundingClientRect();
    const seek = (ev) => this.transport.seek(clamp(this.t(ev.clientX - r.left), 0, this._window()));
    seek(e);
    const up = () => { for (const [ev, fn] of [['pointermove', seek], ['pointerup', up], ['pointercancel', up]]) window.removeEventListener(ev, fn); };
    for (const [ev, fn] of [['pointermove', seek], ['pointerup', up], ['pointercancel', up]]) window.addEventListener(ev, fn);
  }

  _onRulerDown(e) {
    if (e.button !== 0 || !this.pps) return;
    const r = this.ruler.getBoundingClientRect();
    const m = this._markerAt(e.clientX - r.left);
    if (!m) { this._scrub(e, this.ruler); return; }
    this.selectMarker(m);
    if (!this.transport.playing) this.transport.seek(m.t);
    let moved = false;
    const move = (ev) => {
      if (!this.engine.markers.includes(m)) { up(); return; } // (undone while the button was down)
      if (!moved && Math.abs(ev.clientX - e.clientX) <= SLIP) return;
      moved = true;
      const t = this.t(ev.clientX - r.left);
      m.t = clamp(ev.shiftKey ? t : snapTime(this.transport, t), 0, this._window());
    };
    const up = () => {
      for (const [ev, fn] of [['pointermove', move], ['pointerup', up], ['pointercancel', up]]) window.removeEventListener(ev, fn);
      if (moved && this.engine.markers.includes(m)) { this.engine.markers.sort((a, b) => a.t - b.t); this.o.onEdit?.(); this.o.onSelect?.('marker', m); }
    };
    for (const [ev, fn] of [['pointermove', move], ['pointerup', up], ['pointercancel', up]]) window.addEventListener(ev, fn);
  }

  // ============================================================ drag & drop
  /** What dropping `item` here does: { cue } it changes, or { track, time } for a new clip (track null = a new one). */
  _dropTarget(e, item) {
    const laser = item?.kind === 'pattern';
    const cue = this._cueOf(e.target), track = this._trackOf(e.target);
    if (cue && item && ((laser && cue.kind === 'laser') || (item.kind === 'effect' && cue.kind === 'fixture'))) return { cue };
    const r = this.ruler.getBoundingClientRect();
    const time = Math.max(0, snapTime(this.transport, this.t(e.clientX - r.left)));
    return { track: track && item && track.kind === (laser ? 'laser' : 'fixture') ? track : null, time };
  }

  _onDragOver(e) {
    if (!e.dataTransfer.types.includes(DND_TYPE) || !this.pps) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
    const { cue, track, time } = this._dropTarget(e, dragged.item);
    this.$('[data-role="newtrack"]')?.classList.toggle('drop', !cue && !track);
    for (const [id, c] of this._clips) c.el.classList.toggle('drop', cue?.id === id);
    if (!this._ghost) { this._ghost = document.createElement('div'); this._ghost.className = 'tl-drop-ghost'; }
    if (track && !cue) {
      const body = this.tracksEl.querySelector(`[data-track-body="${track.id}"]`), at = this._placement(time);
      if (this._ghost.parentNode !== body) body.appendChild(this._ghost);
      this._ghost.style.left = `${this.x(at.start)}px`;
      this._ghost.style.width = `${at.duration * this.pps}px`;
    } else this._ghost.remove();
  }

  _clearGhost() {
    this._ghost?.remove();
    this._ghost = null;
    this.$('[data-role="newtrack"]')?.classList.remove('drop');
    for (const c of this._clips.values()) c.el.classList.remove('drop');
  }

  _onDrop(e) {
    const item = readDrop(e);
    if (!item) { this._clearGhost(); return; }
    e.preventDefault();
    const { cue, track, time } = this._dropTarget(e, item);
    this._clearGhost();
    if (cue && item.kind === 'pattern') { // another pattern on a clip: the same clip, drawing something else
      if (patternByKey(item.key)?.colored && !patternByKey(cue.pattern)?.colored && !cue.colorRef) cue.params.color = [1, 1, 1];
      cue.pattern = item.key;
      this._changed(cue);
    } else if (cue) { // an effect on a look: that layer of it
      const autoName = !cue.name || cue.name === lookName(cue.layers);
      setLayer(cue, makeLayer(item.key));
      if (autoName) cue.name = lookName(cue.layers);
      this._changed(cue);
    } else if (item.kind === 'pattern') this.addLaserCueAt(item.key, time, (track || this._newTrack('laser')).id);
    else if (item.kind === 'look') this.addLookAt(item.key, time, (track || this._newTrack('fixture', this._groupFor(isSparks(lookLayers(item.key))))).id);
    else this.addFixtureCueAt(item.key, time, (track || this._newTrack('fixture', this._groupFor(item.key === 'sparks'))).id);
  }

  _changed(cue) {
    this.render();
    this.selectCue(cue);
    this.o.onEdit?.();
  }

  // ================================================================= audio
  /** Ask for a sound file. use(file): what to do with it (default: load it into the show). */
  pickAudio(use = null) { this._useSong = use; this.$('[data-role="audio-file"]').click(); }

  /** Another song is loaded now, or none. */
  onAudioLoaded() {
    this._wave.key = '';
    this.stopLoop();
    const has = this.transport.hasAudio;
    const nm = this.$('[data-role="audio-name"]');
    nm.textContent = has ? this.audio.name || 'Song' : 'No song loaded — the clock runs free';
    nm.classList.toggle('none', !has);
    nm.title = has ? this.audio.name : '';
    this.$('[data-role="vol"]').hidden = !has;
    this.$('[data-role="song-label"]').textContent = has ? this.audio.name || 'Song' : 'Song';
    this.fit();
    if (!this.engine.cues.length) this.render(); // tick "load a song" off the empty card
  }

  // ================================================================= frame
  /** Fit a canvas to its box; null while it has none. (CurveLanes uses these too.) */
  sizeCanvas(c) {
    const w = c.clientWidth, h = c.clientHeight;
    if (!w || !h) return null;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (c.width !== Math.floor(w * dpr) || c.height !== Math.floor(h * dpr)) { c.width = Math.floor(w * dpr); c.height = Math.floor(h * dpr); }
    const ctx = c.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { ctx, w, h };
  }

  /** Beat grid lines in [0, w): bars strong, beats faint, thinned when crowded. */
  drawGrid(ctx, w, h, dim = 1) {
    const strong = tc('--tl-bar', dim), faint = tc('--tl-beat', dim);
    const beat = 60 / (this.transport.bpm || 120);
    const off = this.transport.beatOffset || 0;
    const pxBeat = beat * this.pps;
    let every = 1;
    while (pxBeat * every < 6 && every < 4096) every *= 2;
    const first = Math.ceil((this.t0 - off) / beat / every) * every;
    for (let k = first; ; k += every) {
      const s = off + k * beat;
      const x = this.x(s);
      if (x > w) break;
      if (s < 0) continue;
      const bar = ((k % 4) + 4) % 4 === 0;
      ctx.strokeStyle = bar ? strong : faint;
      ctx.beginPath(); ctx.moveTo(Math.round(x) + 0.5, 0); ctx.lineTo(Math.round(x) + 0.5, h); ctx.stroke();
    }
  }

  drawPlayhead(ctx, h, width) {
    const x = this.x(this.transport.time);
    ctx.strokeStyle = tc('--c-play');
    ctx.lineWidth = width;
    ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke();
    ctx.lineWidth = 1;
  }

  _drawRuler() {
    const s = this.sizeCanvas(this.ruler);
    if (!s) return;
    const { ctx, w, h } = s;
    ctx.fillStyle = tc('--tl-ruler');
    ctx.fillRect(0, 0, w, h);
    const loop = this.transport.loop;
    if (loop) { // the part that plays over and over
      const a = this.x(loop.a), b = this.x(loop.b);
      ctx.fillStyle = tc('--accent', 0.28);
      ctx.fillRect(a, 0, b - a, h);
      ctx.fillStyle = tc('--accent');
      ctx.fillRect(a, 0, b - a, 2);
    }
    ctx.font = '10.5px "Segoe UI", sans-serif';
    // marker names first: bar numbers keep out of their way
    const names = this.engine.markers.map((m) => { const x = this.x(m.t); return { m, x, end: x + 14 + ctx.measureText(m.name).width }; }).filter((n) => n.end > -20 && n.x <= w);
    const beat = 60 / (this.transport.bpm || 120);
    const off = this.transport.beatOffset || 0;
    const bar = beat * 4;
    const pxBar = bar * this.pps;
    let every = 1;
    while (pxBar * every < 44 && every < 4096) every *= 2;
    const first = Math.max(0, Math.ceil((this.t0 - off) / bar / every) * every);
    for (let b = first; ; b += every) {
      const x = this.x(off + b * bar);
      if (x > w) break;
      ctx.strokeStyle = tc('--tl-tick');
      ctx.beginPath(); ctx.moveTo(Math.round(x) + 0.5, h - 6); ctx.lineTo(Math.round(x) + 0.5, h); ctx.stroke();
      if (names.some((n) => x + 18 > n.x && x < n.end)) continue;
      ctx.fillStyle = tc('--tl-num');
      ctx.fillText(String(b + 1), x + 4, h - 8);
    }
    names.forEach(({ m, x }, i) => {
      const sel = m === this.selectedMarker;
      ctx.fillStyle = sel ? tc('--c-key') : tc('--warn');
      ctx.beginPath(); ctx.moveTo(x, 5); ctx.lineTo(x + 8, 9); ctx.lineTo(x, 13); ctx.fill();
      ctx.fillRect(x - 0.5, 4, 1.5, h - 4);
      const room = (names[i + 1]?.x ?? Infinity) - x - 14; // don't write over the next marker
      let name = m.name;
      while (name.length > 1 && ctx.measureText(name).width > room) name = name.slice(0, -1);
      ctx.fillStyle = sel ? tc('--text-1') : tc('--text-2');
      if (room > 8) ctx.fillText(name, x + 11, 13);
    });
    this.drawPlayhead(ctx, h, 2);
  }

  _drawWave() {
    const s = this.sizeCanvas(this.wave);
    if (!s) return;
    const { ctx, w, h } = s;
    ctx.fillStyle = tc('--tl-wave');
    ctx.fillRect(0, 0, w, h);
    const mid = h / 2;
    if (this.transport.hasAudio) {
      const key = `${this.t0.toFixed(4)}|${this.pps.toFixed(4)}|${w}`;
      if (this._wave.key !== key) {
        this._wave.peaks = this.audio.peaksRange(this.t0, this.t0 + w / this.pps, Math.max(1, Math.floor(w)));
        this._wave.key = key;
      }
      const p = this._wave.peaks;
      if (p) {
        ctx.strokeStyle = tc('--tl-waveline');
        ctx.beginPath();
        for (let x = 0; x < w; x++) {
          ctx.moveTo(x + 0.5, mid + p[x * 2] * mid * 0.92);
          ctx.lineTo(x + 0.5, mid + p[x * 2 + 1] * mid * 0.92 + 0.5);
        }
        ctx.stroke();
      }
    } else {
      ctx.fillStyle = tc('--tl-hint');
      ctx.font = '11px "Segoe UI", sans-serif';
      ctx.fillText('Load a song to see its waveform — tempo and beats are detected for you', 10, mid + 4);
    }
    this.drawGrid(ctx, w, h);
    const loop = this.transport.loop;
    if (loop) { ctx.fillStyle = tc('--tl-wave', 0.6); ctx.fillRect(0, 0, this.x(loop.a), h); ctx.fillRect(this.x(loop.b), 0, w, h); }
    this.drawPlayhead(ctx, h, 2);
  }

  frame() {
    if (!this.root.offsetParent || !this.bodyW) return; // workspace hidden
    if (!this.pps) this.fit();
    // Go along with the playhead (page forward when it leaves the view), unless
    // the user is looking somewhere else.
    const t = this.transport.time, inside = t >= this.t0 && t <= this.t0 + this.span;
    if (inside) this._follow = true;
    const off = this.transport.playing ? t > this.t0 + this.span * 0.97 || t < this.t0 : !inside;
    if (this._follow && off && !document.body.classList.contains('dragging-clip')) {
      this.t0 = Math.max(0, t - this.span * 0.05);
      this._viewChanged();
    }
    this._drawRuler();
    this._drawWave();
    this.curves.draw();
    const x = this.x(t);
    const inView = x >= 0 && x <= this.bodyW;
    this.ph.hidden = !inView; // (the line starts at the header column, set in CSS)
    if (inView) this.ph.style.transform = `translateX(${x}px)`;
  }
}
