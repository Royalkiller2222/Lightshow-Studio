// Floating controls on top of the 3D view: the Select / Move / Rotate tools
// (Build) and the camera's views (top-left), atmosphere — haze, room light, house light —
// (top-right), the cold-spark button + mouse hint (bottom-left), and the laser
// galvo preview (bottom-right, Program and Live) with a switcher for which
// projector it shows (all of them overlaid, or one). Atmosphere lives here rather than
// in a panel because it changes how you *see* the venue, not the show itself.

import { icon } from './icons.js';
import { prefs, esc } from './dom.js';
import { VIEWS } from '../viz/Views.js';

const TOOLS = [
  { id: 'select', icon: 'pointer', label: 'Select', key: 'V' },
  { id: 'move', icon: 'move', label: 'Move', key: 'X' },
  { id: 'rotate', icon: 'rotate', label: 'Rotate (15° steps)', key: 'C' },
];

export class ViewportOverlay {
  /**
   * @param {HTMLElement} root
   * @param {object} deps
   *   atmosphere: Atmosphere (haze / brightness / house light + onChange),
   *   onTool(mode), views (viz/Views.js), onSpark(on), onAtmosphereCommit(what),
   *   hasSparks(): bool, fixtureCount(): number,
   *   workspace(): 'build'|'program'|'live',
   *   labelOf(fx): a fixture's name (for the projector switcher)
   */
  constructor(root, deps) {
    this.root = root;
    this.deps = deps;
    this.atmo = deps.atmosphere;
    this.tool = 'select';
    this._hintGone = prefs.get('hint.camera', false);

    const tools = TOOLS.map((t) => `<button type="button" data-tool="${t.id}" title="${t.label} (${t.key})" aria-label="${t.label}">${icon(t.icon)}</button>`).join('');
    root.innerHTML = `
      <div class="vo-tl float">
        <div class="seg vo-views" role="group" aria-label="Where you look from">${VIEWS.map((v) => `<button type="button" data-view="${v.id}" title="${v.hint}">${icon(v.icon, 'sm')}<span>${v.label}</span></button>`).join('')}</div>
        <span class="vo-sep" data-ws-only="build"></span>
        <div class="seg icons" role="group" aria-label="Tools" data-ws-only="build">${tools}</div>
      </div>
      <div class="vo-tr float">
        <label class="atmo" title="Haze — beams only show where light scatters in haze">${icon('haze')}<input type="range" min="0" max="1" step="0.01" data-atmo="haze" aria-label="Haze" /></label>
        <span class="vo-sep"></span>
        <label class="atmo" title="Room light — how much of the venue you can see">${icon('sun')}<input type="range" min="0" max="2.5" step="0.01" data-atmo="brightness" aria-label="Room light" /></label>
        <span class="vo-sep"></span>
        <button type="button" class="btn ghost icon sm" data-atmo="house" title="House light — floods the venue so you can see the rig" aria-label="House light">${icon('bulb', 'sm')}</button>
      </div>
      <div class="vo-bl">
        <button type="button" class="btn spark-btn" data-act="spark" title="Hold to fire every cold spark machine" hidden>${icon('sparkles')}Hold for sparks</button>
        <div class="vo-hint${this._hintGone ? ' gone' : ''}" data-role="hint">Left-drag to orbit · right-drag to pan · scroll to zoom</div>
      </div>
      <div class="vo-br float" data-ws-only="program live">
        <canvas width="304" height="228" data-role="laser" aria-label="Laser output preview"></canvas>
        <div class="cap"><select data-role="laser-proj" aria-label="Which projector the preview shows" title="Which projector the preview shows"></select><span data-role="laser-state">idle</span></div>
      </div>
      <div class="vo-empty" data-role="empty" hidden></div>`;

    this.$ = (s) => root.querySelector(s);
    this.laserCanvas = this.$('[data-role="laser"]');
    this.laserPick = 'all'; // 'all' | a projector fixture
    this._projSig = null;
    this._tick = 0;
    this.$('[data-role="laser-proj"]').addEventListener('change', (e) => {
      const i = e.target.value;
      this.laserPick = i === 'all' ? 'all' : (this._projs[+i] ?? 'all');
    });

    root.addEventListener('click', (e) => {
      const t = e.target.closest('[data-tool]');
      if (t) { this.deps.onTool(t.dataset.tool); return; }
      const v = e.target.closest('[data-view]');
      if (v) { this.deps.views.pick(v.dataset.view); return; }
      if (e.target.closest('[data-atmo="house"]')) { this.atmo.setHouse(!this.atmo.house); this.deps.onAtmosphereCommit('house'); }
    });
    root.addEventListener('input', (e) => {
      const k = e.target.dataset.atmo;
      if (k === 'haze') this.atmo.setHaze(parseFloat(e.target.value));
      else if (k === 'brightness') this.atmo.setBrightness(parseFloat(e.target.value));
    });
    root.addEventListener('change', (e) => { if (e.target.dataset.atmo) this.deps.onAtmosphereCommit(); });

    const spark = this.$('[data-act="spark"]');
    const fire = (on) => { spark.classList.toggle('on', on); this.deps.onSpark(on); };
    spark.addEventListener('pointerdown', (e) => { spark.setPointerCapture(e.pointerId); fire(true); });
    spark.addEventListener('pointerup', () => fire(false));
    spark.addEventListener('pointercancel', () => fire(false));
    spark.addEventListener('lostpointercapture', () => fire(false));

    this._syncView = () => { for (const b of root.querySelectorAll('[data-view]')) { b.setAttribute('aria-pressed', String(b.dataset.view === deps.views.current)); const no = !deps.views.has(b.dataset.view); if (b.hidden !== no) b.hidden = no; } };
    deps.views.onChange(this._syncView);
    this._syncView();
    this.atmo.onChange(() => this.syncAtmosphere());
    this.syncAtmosphere();
    this.setTool('select');
  }

  setTool(mode) {
    this.tool = mode;
    for (const b of this.root.querySelectorAll('[data-tool]')) b.setAttribute('aria-pressed', String(b.dataset.tool === mode));
  }

  syncAtmosphere() {
    const set = (k, v) => { const el = this.$(`[data-atmo="${k}"]`); if (+el.value !== v) el.value = v; };
    set('haze', this.atmo.haze);
    set('brightness', this.atmo.brightness);
    this.$('[data-atmo="house"]').setAttribute('aria-pressed', String(this.atmo.house));
  }

  /** The camera hint fades for good once the user has moved the camera. */
  cameraMoved() {
    if (this._hintGone) return;
    this._hintGone = true;
    prefs.set('hint.camera', true);
    this.$('[data-role="hint"]').classList.add('gone');
  }

  /**
   * Per-frame: draw the chosen projector(s) into the preview and keep the
   * switcher's list in step with the rig. With no Laser fixtures the default
   * projector is the only choice.
   */
  drawLaser(engine) {
    const projs = engine.projectors();
    const sig = projs.map((p) => this.deps.labelOf(p)).join('');
    const sel = this.$('[data-role="laser-proj"]');
    if (sig !== this._projSig || projs.some((p, i) => p !== this._projs[i])) { // (undo may have made them anew)
      const was = this._projs?.indexOf(this.laserPick) ?? -1;
      this._projSig = sig;
      this._projs = projs;
      if (this.laserPick !== 'all' && !projs.includes(this.laserPick)) this.laserPick = projs[was] || 'all';
      sel.innerHTML = projs.length
        ? `<option value="all">${projs.length > 1 ? 'All projectors' : esc(this.deps.labelOf(projs[0]))}</option>${projs.length > 1 ? projs.map((p, i) => `<option value="${i}">${esc(this.deps.labelOf(p))}</option>`).join('') : ''}`
        : '<option value="all">Default projector</option>';
      sel.disabled = projs.length < 2;
      sel.value = this.laserPick === 'all' ? 'all' : String(projs.indexOf(this.laserPick));
    }
    const rigs = !projs.length ? (engine.fallbackLaser ? [engine.fallbackLaser] : [])
      : this.laserPick === 'all' ? projs.map((p) => p.laser) : [this.laserPick.laser];
    const c = this.laserCanvas;
    const ctx = c.getContext('2d');
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = '#050507';
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.globalCompositeOperation = 'lighter'; // overlapping projectors add up, like light
    let live = false;
    for (const r of rigs) { if (r.active) { live = true; r.drawPreview(ctx, c.width, c.height); } }
    ctx.globalCompositeOperation = 'source-over';
    this.setLaserState(live ? 'live' : 'idle');
  }

  setLaserState(text) {
    const el = this.$('[data-role="laser-state"]');
    if (el.textContent !== text) el.textContent = text;
  }

  /** Cheap checks as it runs: spark button only when sparks exist; the views there are; empty-venue note. */
  frame() {
    if (++this._tick % 15 === 0) this._syncView();
    const spark = this.$('[data-act="spark"]');
    const has = this.deps.hasSparks();
    if (spark.hidden === has) spark.hidden = !has;
    // An empty venue: say what to do. Only in Build — elsewhere it would sit in
    // front of the show, and laser cues play without any fixtures.
    const want = this.deps.fixtureCount() === 0 && (this.deps.workspace?.() ?? 'build') === 'build';
    if (want !== this._empty) {
      this._empty = want;
      const box = this.$('[data-role="empty"]');
      box.hidden = !want;
      box.innerHTML = '<b>Your venue is empty</b>Drag a laser from the library on the left into the room, or double-click it to add a pair.';
    }
  }
}
