// The right-hand panel: one place to edit whatever is selected.
//   fixture selected  -> name, position, facing, mirror twin, laser output
//                        (Laser fixtures), DMX patch (Pro)
//   track selected    -> name, fixtures / projectors, mute, solo, order
//   cue selected      -> the CueInspector (fixture effect or laser Key Effects)
//   nothing selected  -> Build: the venue (room size, rig summary)
//                        Program: the show (song, tempo, cue summary)
// Views are plain HTML re-rendered when what they show changes; live values
// (a fixture being dragged by the gizmo) update in place each frame.

import * as THREE from 'three';
import { icon, fixtureIcon } from './icons.js';
import { esc, more, fmtTime } from './dom.js';
import { mirrorX } from '../placement/placement.js';
import { defaultOutput } from '../laser/palettes.js';
import { ROOM_LIMITS } from '../viz/Room.js';

const DEG = 180 / Math.PI;
const r2 = (v) => Math.round(v * 100) / 100;

export class Inspector {
  /**
   * deps: shell, patch, rig, room, editTools, cueInspector, transport, audio,
   *       engine, fixtureType(key), getProjectName(), onCommit(),
   *       onRoomChange(w, d, h), onRemoveFixture(fx), onSelectFixture(fx),
   *       onLoadSong(), groups (fixture groups for track targets),
   *       onTrackChange(track), onMoveTrack(track, ±1), onDeleteTrack(track),
   *       onMarkerChange(marker), onDeleteMarker(marker),
   *       real (RealLasers, or null), onRealLasers(), onRealLights(), onChannels(fx)
   */
  constructor(root, deps) {
    this.root = root;
    this.d = deps;
    this.target = null; // { kind: 'fixture', fx } | { kind: 'cue', cue, others } | null
    this._sig = '';
    this._v = new THREE.Vector3();

    root.innerHTML = `
      <div class="ph">
        <span class="ph-title" data-role="title">Inspector</span>
        <button type="button" class="btn ghost icon sm" data-act="hide" title="Hide the inspector (double-click the divider to bring it back)" aria-label="Hide the inspector">${icon('panel-right', 'sm')}</button>
      </div>
      <div class="pbody" data-role="body"></div>`;
    this.body = root.querySelector('[data-role="body"]');
    root.querySelector('[data-act="hide"]').addEventListener('click', () => deps.shell.togglePanel('right', false));

    this.body.addEventListener('change', (e) => this._onChange(e));
    // Laser output sliders apply live while dragging; 'change' commits.
    this.body.addEventListener('input', (e) => { if (e.target.dataset.lo) this._onOutput(e.target, false); });
    this.body.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && e.target.matches('input[type="text"], input[type="number"]')) e.target.blur();
    });
    this.body.addEventListener('click', (e) => this._onClick(e));
  }

  /** Show a target (or the workspace default when null). */
  show(target) {
    // finish the field being typed in first: it belongs to what was shown until now
    if (this.body.contains(document.activeElement)) document.activeElement.blur();
    this.target = target;
    this._sig = '';
    this._render();
  }

  /** Re-render if the shown object changed shape (rename, repatch, counts…). */
  refresh() { this._sig = ''; this._render(); }

  _signature() {
    const t = this.target;
    const d = this.d;
    if (t?.kind === 'cue') return `cue:${t.cue.id}|${(t.others || []).map((c) => c.id)}|${d.shell.pro}`;
    if (t?.kind === 'track') {
      const tr = t.track;
      const n = d.engine.cues.filter((c) => c.track === tr.id).length;
      const projs = tr.kind === 'laser' ? d.engine.projectors().map((p) => `${d.rig.labelOf(p)}:${!tr.target || tr.target.includes(p)}`).join(',') : '';
      return `track:${tr.id}|${tr.name}|${tr.groupId}|${tr.mute}|${tr.solo}|${d.engine.tracks.indexOf(tr)}|${n}|${!!tr.target}|${projs}`;
    }
    if (t?.kind === 'marker') return `marker:${t.marker.name}|${t.marker.t.toFixed(3)}|${d.engine.markers.indexOf(t.marker)}`;
    if (t?.kind === 'fixture') {
      const e = d.patch.entries.find((x) => x.fixture === t.fx);
      const flags = d.patch.collisions();
      const i = d.patch.entries.indexOf(e);
      return `fx:${e ? `${e.label}|${e.universe}|${e.startAddress}|${flags[i]}` : 'gone'}|${t.fx.mirror ? d.rig.labelOf(t.fx.mirror) : '-'}|${(t.fx.laser && d.real?.linkOf(t.fx)?.name) || ''}|${e?.profileName}`;
    }
    const ws = d.shell.workspace;
    if (ws === 'build') {
      const s = d.room.size;
      return `venue:${s.width}x${s.depth}x${s.height}|${d.patch.entries.length}|${d.patch.entries.reduce((n, e) => n + e.channelCount, 0)}`;
    }
    let laser = 0; // (counted by hand: this runs every frame)
    for (const c of d.engine.cues) if (c.kind === 'laser') laser++;
    return `show:${d.audio.name || ''}|${d.transport.hasAudio ? d.transport.duration.toFixed(1) : '-'}|${d.transport.bpm}|${(d.transport.beatOffset || 0).toFixed(3)}|${laser}|${d.engine.cues.length}|${d.engine.tracks.length}|${d.engine.markers.length}|${d.getProjectName()}`;
  }

  _render() {
    const sig = this._signature();
    if (sig === this._sig) return;
    this._sig = sig;
    // the fields are made anew: put the cursor back into the one it was in
    const el = this.body.contains(document.activeElement) ? document.activeElement : null;
    const at = el && Object.entries(el.dataset).find(([k]) => ['fx', 'trk', 'mk', 'room', 'show'].includes(k));
    this._draw();
    const again = at && this.body.querySelector(`[data-${at[0]}="${at[1]}"]${at[0] === 'trk' && el.dataset.proj ? `[data-proj="${el.dataset.proj}"]` : ''}`);
    if (again && again !== document.activeElement) { again.focus({ preventScroll: true }); if (again.type === 'number' || again.type === 'text') again.select(); }
  }

  _draw() {
    const t = this.target;
    if (t?.kind === 'cue') {
      if (this.d.cueInspector.el.parentNode !== this.body) {
        this.body.replaceChildren(this.d.cueInspector.el);
      }
      this.d.cueInspector.show(t.cue, t.others);
      return;
    }
    this.d.cueInspector.show(null);
    if (t?.kind === 'track') {
      if (!this.d.engine.tracks.includes(t.track)) { this.target = null; this._sig = ''; this._render(); return; }
      this.body.innerHTML = this._trackHtml(t.track);
      return;
    }
    if (t?.kind === 'marker') {
      if (!this.d.engine.markers.includes(t.marker)) { this.target = null; this._sig = ''; this._render(); return; }
      this.body.innerHTML = this._markerHtml(t.marker);
      return;
    }
    if (t?.kind === 'fixture') {
      if (!this.d.patch.entries.some((e) => e.fixture === t.fx)) { this.target = null; this._sig = ''; this._render(); return; }
      this.body.innerHTML = this._fixtureHtml(t.fx);
      this._fxLive(true);
      return;
    }
    this.body.innerHTML = this.d.shell.workspace === 'build' ? this._venueHtml() : this._showHtml();
  }

  // ---------------------------------------------------------------- fixture
  _fixtureHtml(fx) {
    const d = this.d;
    const idx = d.patch.entries.findIndex((e) => e.fixture === fx);
    const e = d.patch.entries[idx];
    const type = d.fixtureType(fx.typeKey);
    const clash = d.patch.collisions()[idx];
    const twin = fx.mirror;
    const num = (key, label, title) => `<label title="${title}"><span>${label}</span><input type="number" step="0.5" data-fx="${key}" aria-label="${title}" /></label>`;
    const angle = (key, label) => `<label class="prop"><span class="name">${label}</span><span class="ctl"><input type="number" step="5" data-fx="${key}" style="width:80px" /><span class="muted small">degrees</span></span></label>`;
    const end = e.startAddress + e.channelCount - 1;

    const dmx = e.channelCount === 0
      ? '<p class="muted small" style="margin:0">A prop — it takes no DMX channels.</p>'
      : `<label class="prop"><span class="name">Universe</span><span class="ctl"><input type="number" min="1" data-fx="universe" value="${esc(e.universe)}" style="width:80px" /></span></label>
         <label class="prop"><span class="name">Start address</span><span class="ctl"><input type="number" min="1" max="512" data-fx="address" value="${esc(e.startAddress)}" style="width:80px" /></span></label>
         <div class="prop"><span class="name">Channels</span><span class="ctl muted">${esc(e.startAddress)}–${esc(end)} · ${e.channelCount} ch</span></div>
         <div class="prop"><span class="name">Profile</span><span class="ctl muted small">${esc(e.profileName)}</span></div>
         ${clash ? `<p class="warn-text small" style="display:flex;gap:6px;margin:4px 0 0">${icon('warning', 'sm')}Shares channels with another fixture.</p>` : ''}`;

    return `
      <div class="ihead">
        <div class="badge">${fixtureIcon(fx.typeKey)}</div>
        <div class="txt">
          <div class="kicker">${esc(type ? type.label : 'Fixture')}</div>
          <input type="text" class="ititle-input" data-fx="label" value="${esc(e.label)}" aria-label="Fixture name" spellcheck="false" />
        </div>
      </div>
      <div class="sec">
        <div class="sec-title">Position <span class="muted" style="font-weight:400">metres</span></div>
        <div class="xyz">
          ${num('px', 'X', 'Left / right (0 = centre line)')}
          ${num('py', 'Y', 'Height above the floor')}
          ${num('pz', 'Z', 'Back / front (negative = towards the back wall)')}
        </div>
      </div>
      <div class="sec">
        ${angle('ry', 'Facing')}
        ${angle('rx', 'Tilt')}
        ${more('fixture-rotation', angle('rz', 'Roll'), 'More rotation')}
        ${fx.laser ? '<p class="muted small" style="margin:4px 0 0">The test picture in the room shows where this laser points and how far it reaches.</p>' : ''}
      </div>
      <div class="sec">
        <div class="sec-title">Mirror</div>
        ${twin
          ? `<div class="prop"><span class="name">Twin</span><span class="ctl"><button type="button" class="btn sm" data-act="twin" title="Select the twin">${icon('link', 'sm')}${esc(d.rig.labelOf(twin))}</button></span></div>
             <p class="muted small" style="margin:2px 0 0">Moving or rotating one mirrors the other across the centre line.</p>
             <div class="pro" style="margin-top:6px"><button type="button" class="btn sm ghost" data-act="unlink">Unlink the pair</button></div>`
          : '<p class="muted small" style="margin:0">Not mirrored. Turn on "Place mirrored pairs" in the library to place fixtures as twins.</p>'}
      </div>
      ${fx.laserOut ? this._laserOutHtml(fx) : ''}
      ${fx.laser && d.real ? this._realHtml(fx) : ''}
      ${!fx.laser && e.channelCount ? `<div class="sec">
        <div class="sec-title">Real light</div>
        <p class="muted small" style="margin:0 0 8px">A real one does the same when it is set to address <b>${esc(e.startAddress)}</b>${e.universe > 1 ? ` in universe <b>${esc(e.universe)}</b>` : ''} and has the same ${e.channelCount} channels${fx.own ? ` as “${esc(fx.own.name)}”` : ''}.</p>
        <div class="rd-two"><button type="button" class="btn sm" data-act="channels">${icon('sliders', 'sm')}${fx.own ? 'Change its channels…' : 'Mine has other channels…'}</button><button type="button" class="btn sm" data-act="lights">${icon('link', 'sm')}Connect real lights…</button></div>
      </div>` : ''}
      <div class="sec pro">
        <div class="sec-title">DMX</div>
        ${dmx}
      </div>
      <div class="ifoot"><button type="button" class="btn danger" data-act="remove">${icon('trash', 'sm')}Remove fixture</button></div>`;
  }

  /** A Laser fixture's projector output: what it does to every cue it plays. */
  _laserOutHtml(fx) {
    const o = fx.laserOut;
    const pct = (v) => `${Math.round(v * 100)}%`;
    const f2 = (v) => (+v).toFixed(2);
    const range = (k, label, min, max, step, fmt, title) => `<label class="prop" title="${title}"><span class="name">${label}</span><span class="ctl"><input type="range" min="${min}" max="${max}" step="${step}" value="${o[k]}" data-lo="${k}" aria-label="${label}" /><span class="val" data-loval="${k}">${fmt(o[k])}</span></span></label>`;
    const flip = (k, label, title) => `<label class="prop" title="${title}"><span class="name">${label}</span><span class="ctl"><input type="checkbox" class="switch" data-lo="${k}" ${o[k] ? 'checked' : ''} /></span></label>`;
    return `
      <div class="sec">
        <div class="sec-title">Laser output<span class="grow"></span><button type="button" class="btn sm ghost" data-act="lo-reset" title="Back to full size, centred, no flip, full brightness">Reset</button></div>
        ${range('size', 'Size', 0, 2, 0.01, f2, 'Scales everything this projector draws')}
        ${range('tall', 'Height', 0.1, 1, 0.01, pct, 'How high its pictures are for their width. Flat ones are for light that goes just over people\'s heads.')}
        ${range('limit', 'Brightness limit', 0, 1, 0.01, pct, 'The brightest this projector ever gets: clips and the brightness master stay below it')}
        ${flip('flipX', 'Flip left–right', 'Mirror what this projector draws (a mirrored pair starts with one flipped)')}
        ${flip('flipY', 'Flip up–down', 'Turn what this projector draws upside down (for an upside-down mount)')}
        ${more('laser-output', range('posX', 'Left / right', -1, 1, 0.01, f2, 'Shift everything this projector draws sideways') + range('posY', 'Up / down', -1, 1, 0.01, f2, 'Shift everything this projector draws up or down'), 'More output')}
        <p class="muted small" style="margin:4px 0 0">Applies to every clip this projector plays. Choose which laser tracks play on it in each track's settings.</p>
      </div>`;
  }

  /** Which real laser draws what this one does. */
  _realHtml(fx) {
    const link = this.d.real.linkOf(fx);
    return `
      <div class="sec">
        <div class="sec-title">Real laser</div>
        ${link ? `<div class="prop"><span class="name">Connected</span><span class="ctl">${esc(link.name)}</span></div>` : '<p class="muted small" style="margin:0 0 8px">A laser projector of your own can draw exactly what this one draws here.</p>'}
        <button type="button" class="btn sm" data-act="real">${icon('laser', 'sm')}${link ? 'Set it up…' : 'Connect a real laser…'}</button>
      </div>`;
  }

  /** A laser-output control moved; `commit` on release (undo step). */
  _onOutput(el, commit) {
    const fx = this.target?.fx;
    if (!fx?.laserOut) return;
    const k = el.dataset.lo;
    fx.laserOut[k] = el.type === 'checkbox' ? el.checked : parseFloat(el.value);
    const out = this.body.querySelector(`[data-loval="${k}"]`);
    if (out) out.textContent = k === 'limit' || k === 'tall' ? `${Math.round(fx.laserOut[k] * 100)}%` : fx.laserOut[k].toFixed(2);
    if (commit) this.d.onCommit();
  }

  /** Copy the live position/rotation into the fields (skips the one being typed in). */
  _fxLive(force = false) {
    const fx = this.target?.fx;
    if (!fx) return;
    fx.getPosition(this._v);
    const rot = fx.getRotation();
    const vals = { px: this._v.x, py: this._v.y, pz: this._v.z, rx: rot[0] * DEG, ry: rot[1] * DEG, rz: rot[2] * DEG };
    for (const [k, v] of Object.entries(vals)) {
      const el = this.body.querySelector(`[data-fx="${k}"]`);
      if (!el || (!force && document.activeElement === el)) continue;
      const text = String(r2(v));
      if (el.value !== text) el.value = text;
    }
  }

  _applyTransform(fx) {
    const q = (k) => parseFloat(this.body.querySelector(`[data-fx="${k}"]`)?.value);
    const p = new THREE.Vector3(q('px'), q('py'), q('pz'));
    if ([p.x, p.y, p.z].every(Number.isFinite)) {
      fx.setPosition(p);
      if (fx.mirror) fx.mirror.setPosition(mirrorX({ x: p.x, y: p.y, z: p.z }));
    }
    const cur = fx.getRotation();
    const rot = ['rx', 'ry', 'rz'].map((k, i) => { const v = q(k); return Number.isFinite(v) ? v / DEG : cur[i]; });
    fx.setRotation(rot);
    // Mirror across the venue centre (x=0): keep pitch, negate yaw and roll.
    if (fx.mirror) fx.mirror.setRotation([rot[0], -rot[1], -rot[2]]);
    this.d.editTools.refresh();
  }

  // ------------------------------------------------------------------ track
  _trackHtml(tr) {
    const d = this.d;
    const laser = tr.kind === 'laser';
    const n = d.engine.cues.filter((c) => c.track === tr.id).length;
    const i = d.engine.tracks.indexOf(tr);
    const groups = d.groups.map((g) => `<option value="${g.id}"${g.id === tr.groupId ? ' selected' : ''}>${esc(g.label)}</option>`).join('');
    return `
      <div class="ihead">
        <div class="badge ${laser ? 'laser' : 'fixture'}">${icon(laser ? 'laser' : 'moving-head')}</div>
        <div class="txt">
          <div class="kicker">${laser ? 'Laser track' : 'Fixture track'}</div>
          <input type="text" class="ititle-input" data-trk="name" value="${esc(tr.name)}" aria-label="Track name" spellcheck="false" />
        </div>
      </div>
      <div class="sec">
        ${laser ? this._targetHtml(tr) : `<label class="prop"><span class="name">Fixtures</span><span class="ctl"><select data-trk="group">${groups}</select></span></label>`}
        <label class="prop"><span class="name">Mute</span><span class="ctl"><input type="checkbox" class="switch" data-trk="mute" ${tr.mute ? 'checked' : ''} /></span></label>
        <label class="prop"><span class="name">Solo</span><span class="ctl"><input type="checkbox" class="switch" data-trk="solo" ${tr.solo ? 'checked' : ''} /><span class="muted small">play only soloed tracks</span></span></label>
        <div class="prop"><span class="name">Clips</span><span class="ctl">${n}</span></div>
      </div>
      <div class="sec">
        <div class="sec-title">Order</div>
        <div style="display:flex;gap:6px">
          <button type="button" class="btn sm" data-act="trk-up" ${i === 0 ? 'disabled' : ''}>${icon('up', 'sm')}Move up</button>
          <button type="button" class="btn sm" data-act="trk-down" ${i === d.engine.tracks.length - 1 ? 'disabled' : ''}>${icon('down', 'sm')}Move down</button>
        </div>
        <p class="muted small" style="margin:6px 0 0">${laser ? 'When two laser clips overlap, the higher track is the one you see.' : 'Where tracks drive the same fixtures, the higher track wins colour and position; brightness takes the brightest.'}</p>
      </div>
      <div class="ifoot"><button type="button" class="btn danger" data-act="trk-delete">${icon('trash', 'sm')}Delete track${n ? ` and its ${n} clip${n === 1 ? '' : 's'}` : ''}</button></div>`;
  }

  /** Which projectors a laser track plays on: all of them, or a chosen few. */
  _targetHtml(tr) {
    const d = this.d;
    const projs = d.engine.projectors();
    if (!projs.length) {
      return `<div class="prop"><span class="name">Projectors</span><span class="ctl muted small">The default projector</span></div>
        <p class="muted small" style="margin:0 0 4px">Add a Laser projector in Build to place your own, then choose which ones this track plays on.</p>`;
    }
    const all = !tr.target;
    const rows = projs.map((p, i) => `<label class="chk"><input type="checkbox" data-trk="proj" data-proj="${i}" ${all || tr.target.includes(p) ? 'checked' : ''} ${all ? 'disabled' : ''} />${esc(d.rig.labelOf(p))}</label>`).join('');
    const none = !all && !projs.some((p) => tr.target.includes(p));
    return `
      <label class="prop"><span class="name">Projectors</span><span class="ctl"><input type="checkbox" class="switch" data-trk="all-proj" ${all ? 'checked' : ''} /><span class="muted small">all of them</span></span></label>
      ${projs.length > 1 || !all ? `<div class="proj-list">${rows}</div>` : ''}
      ${none ? `<p class="warn-text small" style="display:flex;gap:6px;margin:2px 0 4px">${icon('warning', 'sm')}Plays on no projector. Tick at least one.</p>` : ''}`;
  }

  // ----------------------------------------------------------------- marker
  _markerHtml(m) {
    const t = this.d.transport;
    const beat = 60 / (t.bpm || 120);
    const bar = Math.floor((m.t - (t.beatOffset || 0)) / (beat * 4)) + 1;
    return `
      <div class="ihead">
        <div class="badge" style="color:var(--warn)">${icon('flag')}</div>
        <div class="txt">
          <div class="kicker">Marker</div>
          <input type="text" class="ititle-input" data-mk="name" value="${esc(m.name)}" aria-label="Marker name" spellcheck="false" />
        </div>
      </div>
      <div class="sec">
        <div class="prop"><span class="name">Position</span><span class="ctl">${fmtTime(m.t)} <span class="muted small">bar ${Math.max(1, bar)}</span></span></div>
        <label class="prop pro"><span class="name">Exact time</span><span class="ctl"><input type="number" step="0.01" min="0" data-mk="t" value="${r2(m.t)}" style="width:90px" /><span class="muted small">seconds</span></span></label>
        <div style="margin-top:8px"><button type="button" class="btn sm" data-act="mk-go">${icon('play', 'sm')}Go to marker</button></div>
      </div>
      <div class="tip">${icon('help', 'sm')}<div>Markers name the sections of your song (Intro, Drop…). Drag them on the ruler; double-click the ruler to add one. In Live they are the pads you jump between.</div></div>
      <div class="ifoot"><button type="button" class="btn danger" data-act="mk-delete">${icon('trash', 'sm')}Delete marker</button></div>`;
  }

  // ------------------------------------------------------------------ venue
  _venueHtml() {
    const d = this.d;
    const s = d.room.size;
    const n = d.patch.entries.length;
    const ch = d.patch.entries.reduce((sum, e) => sum + e.channelCount, 0);
    const dim = (k, label, side, title) => { const [lo, hi] = ROOM_LIMITS[side]; return `<label title="${title}: ${lo} to ${hi} m"><span>${label}</span><input type="number" min="${lo}" max="${hi}" step="0.5" data-room="${k}" value="${s[side]}" /></label>`; };
    return `
      <div class="ihead">
        <div class="badge">${icon('build')}</div>
        <div class="txt"><div class="kicker">Venue</div><div class="ititle">Room and rig</div></div>
      </div>
      <div class="sec">
        <div class="sec-title">Room size <span class="muted" style="font-weight:400">metres</span></div>
        <div class="xyz">
          ${dim('w', 'W', 'width', 'Width')}
          ${dim('d', 'D', 'depth', 'Depth')}
          ${dim('h', 'H', 'height', 'Height')}
        </div>
      </div>
      <div class="sec">
        <div class="sec-title">Rig</div>
        <div class="prop"><span class="name">Fixtures</span><span class="ctl">${n}</span></div>
        <div class="prop pro"><span class="name">DMX channels</span><span class="ctl">${ch} <span class="muted small">used</span></span></div>
      </div>
      <div class="tip">${icon('help', 'sm')}<div>Drag fixtures from the library into the room, or click <b>+</b> on a card. Click a fixture in the view to edit it here.</div></div>`;
  }

  // ------------------------------------------------------------------- show
  _showHtml() {
    const d = this.d;
    const t = d.transport;
    const laser = d.engine.cues.filter((c) => c.kind === 'laser').length;
    const fixture = d.engine.cues.length - laser;
    return `
      <div class="ihead">
        <div class="badge">${icon('program')}</div>
        <div class="txt"><div class="kicker">Show</div><div class="ititle">${esc(d.getProjectName())}</div></div>
      </div>
      <div class="sec">
        <div class="sec-title">Song</div>
        <div class="prop"><span class="name">Track</span><span class="ctl ${d.audio.name ? '' : 'muted'}" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(d.audio.name || 'None — the clock runs free')}</span></div>
        ${t.hasAudio ? `<div class="prop"><span class="name">Length</span><span class="ctl">${fmtTime(t.duration, false)}</span></div>` : ''}
        <div class="prop"><span class="name">Tempo</span><span class="ctl">${r2(t.bpm)} BPM</span></div>
        <label class="prop pro" title="Where the ruler's bar 1 starts: the music's first downbeat. Loading a song finds it."><span class="name">Bar 1 starts at</span><span class="ctl"><input type="number" step="0.01" min="0" data-show="offset" value="${r2(t.beatOffset || 0)}" style="width:80px" /><span class="muted small">seconds</span></span></label>
        <div style="margin-top:8px"><button type="button" class="btn sm" data-act="load-song">${icon('music', 'sm')}${t.hasAudio ? 'Replace song' : 'Load song'}</button></div>
      </div>
      <div class="sec">
        <div class="sec-title">Timeline</div>
        <div class="prop"><span class="name">Tracks</span><span class="ctl">${d.engine.tracks.length}</span></div>
        <div class="prop"><span class="name">Laser clips</span><span class="ctl">${laser}</span></div>
        <div class="prop"><span class="name">Looks</span><span class="ctl">${fixture}</span></div>
        <div class="prop"><span class="name">Markers</span><span class="ctl">${d.engine.markers.length}</span></div>
      </div>
      ${d.onVideo ? `<div class="sec">
        <div class="sec-title">Share</div>
        <button type="button" class="btn sm" data-act="video" title="Record the show with its song into a video anyone can watch">${icon('video', 'sm')}Save as a video…</button>
        ${d.real ? `<button type="button" class="btn sm" data-act="real" title="Connect laser projectors: they draw what you see here">${icon('laser', 'sm')}Real lasers…</button>` : ''}
      </div>` : ''}
      <div class="tip">${icon('help', 'sm')}<div>Drag a laser pattern or an effect from the library onto a track (or below the tracks to start a new one), then click the clip to edit it here. Click a track's name to edit the track.</div></div>`;
  }

  // ------------------------------------------------------------------ events
  _onClick(e) {
    const act = e.target.closest('[data-act]')?.dataset.act;
    const tr = this.target?.track;
    const mk = this.target?.marker;
    if (tr && act === 'trk-up') return this.d.onMoveTrack(tr, -1);
    if (tr && act === 'trk-down') return this.d.onMoveTrack(tr, 1);
    if (tr && act === 'trk-delete') return this.d.onDeleteTrack(tr);
    if (mk && act === 'mk-go') return this.d.transport.seek(mk.t);
    if (mk && act === 'mk-delete') return this.d.onDeleteMarker(mk);
    const fx = this.target?.fx;
    if (act === 'lo-reset' && fx?.laserOut) {
      fx.laserOut = defaultOutput();
      this.d.onCommit();
      this.refresh();
      return;
    }
    if (act === 'remove' && fx) this.d.onRemoveFixture(fx);
    else if (act === 'twin' && fx?.mirror) this.d.onSelectFixture(fx.mirror);
    else if (act === 'unlink' && fx?.mirror) {
      fx.mirror.mirror = null;
      fx.mirror = null;
      this.d.onCommit();
      this.refresh();
    } else if (act === 'load-song') this.d.onLoadSong();
    else if (act === 'video') this.d.onVideo();
    else if (act === 'real') this.d.onRealLasers();
    else if (act === 'channels' && fx) this.d.onChannels(fx);
    else if (act === 'lights') this.d.onRealLights();
  }

  _onChange(e) {
    const el = e.target;
    const d = this.d;
    if (el.dataset.room) {
      const v = (k) => parseFloat(this.body.querySelector(`[data-room="${k}"]`).value);
      const w = v('w'), dd = v('d'), h = v('h');
      if ([w, dd, h].every(Number.isFinite)) d.onRoomChange(w, dd, h); // (too big or small: it gets the nearest a room can have)
      this._sig = '';
      return;
    }
    if (el.dataset.trk && this.target?.track) {
      const tr = this.target.track;
      const k = el.dataset.trk;
      if (k === 'name') { const v = el.value.trim(); if (v) tr.name = v; }
      else if (k === 'group') tr.groupId = el.value;
      else if (k === 'mute') tr.mute = el.checked;
      else if (k === 'solo') tr.solo = el.checked;
      else if (k === 'all-proj') tr.target = el.checked ? null : d.engine.projectors().slice();
      else if (k === 'proj') {
        const projs = d.engine.projectors();
        const set = new Set(d.engine.trackProjectors(tr));
        if (el.checked) set.add(projs[+el.dataset.proj]); else set.delete(projs[+el.dataset.proj]);
        tr.target = projs.filter((x) => set.has(x));
      }
      d.onTrackChange(tr); // (drawn again in the next frame: Tab has to reach the next field first)
      return;
    }
    if (el.dataset.mk && this.target?.marker) {
      const m = this.target.marker;
      if (el.dataset.mk === 'name') { const v = el.value.trim(); if (v) m.name = v; }
      else { const v = parseFloat(el.value); if (Number.isFinite(v) && v >= 0) m.t = v; }
      d.onMarkerChange(m);
      return;
    }
    if (el.dataset.show === 'offset') {
      const off = parseFloat(el.value);
      if (Number.isFinite(off) && off >= 0) { d.transport.beatOffset = off; d.transport.byHand = true; d.onCommit(); }
      this._sig = '';
      return;
    }
    if (el.dataset.lo) { this._onOutput(el, true); return; }
    const fx = this.target?.fx;
    const k = el.dataset.fx;
    if (!fx || !k) return;
    const idx = d.patch.entries.findIndex((x) => x.fixture === fx);
    if (k === 'label') {
      const name = el.value.trim();
      if (name) { d.patch.rename(idx, name); d.onRenamed(fx); }
      else el.value = d.patch.entries[idx].label;
    } else if (k === 'universe' || k === 'address') {
      d.patch.repatch(idx, k === 'universe' ? { universe: parseInt(el.value, 10) } : { startAddress: parseInt(el.value, 10) });
    } else {
      this._applyTransform(fx);
    }
    d.onCommit();
  }

  /** Per-frame: live fixture transform; re-render when the shown data changed. */
  frame() {
    if (!this.d.shell.isOpen('right')) return;
    this._render();
    if (this.target?.kind === 'fixture') this._fxLive();
  }
}
