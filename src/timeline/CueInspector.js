// Edits the selected timeline cues; lives in the right-hand inspector panel.
//
// Laser cues have their own editor (LaserCueView.js). Fixture cues are looks: a
// name and up to three layers — Intensity, Colour, Movement — each with an
// effect picker (or None) and that effect's own controls (the effect lists which
// ones it uses). Which fixtures it drives belongs to its *track*. Speed shows a
// beat division when beat-synced and a rate in Hz when not. Rarely-touched
// waveform details sit under "More" (Pro).

import { EFFECTS } from '../show/effects.js';
import { SHAPES, DIVISIONS, FANS } from '../show/waveforms.js';
import { lookName } from '../show/ShowEngine.js';
import { SLOTS, slotOf, makeLayer, setLayer, removeSlot } from '../show/looks.js';
import { icon } from '../ui/icons.js';
import { esc, more, hexToRgb, rgbToHex } from '../ui/dom.js';
import { LaserCueView } from './LaserCueView.js';
import { timingHtml, showTiming, timingInput, timingDone } from './cueTiming.js';

/** Readout text for a look-layer control. */
function fmtVal(k, v) {
  if (k === 'rate') return `${(+v).toFixed(2)} Hz`;
  if (k === 'spread') return (+v).toFixed(2);
  return `${Math.round(v * 100)}%`;
}

/** "Colour · Rainbow" -> "Rainbow" (the effect list groups by attribute already). */
export function effectShortName(eff) {
  if (!eff) return 'Effect';
  const i = eff.label.indexOf(' · ');
  return i >= 0 ? eff.label.slice(i + 3) : eff.label;
}

export class CueInspector {
  /**
   * @param {object} deps  see LaserCueView; for looks also
   *   onChange(): a cue changed in a way the timeline shows,
   *   onCommit(): an edit finished (undo checkpoint), onDelete(cue),
   *   onDuplicate(), onSelectTrack(track),
   *   fixturesOf(cue): how many fixtures a look drives, onGoBuild()
   */
  constructor(deps) {
    this.d = deps;
    this.cue = null;
    this.laser = new LaserCueView(deps);

    this.look = document.createElement('div');
    this.look.className = 'cue-insp';
    this.look.hidden = true;
    this.look.innerHTML = `
      <div class="ihead">
        <div class="badge fixture">${icon('moving-head')}</div>
        <div class="txt">
          <div class="kicker" data-role="kicker">Look</div>
          <input type="text" class="ititle-input" data-look="name" aria-label="Look name" spellcheck="false" />
        </div>
      </div>
      <div class="lc-covered" data-role="nofix" hidden></div>
      <div data-role="layers"></div>
      ${timingHtml()}
      <div class="ifoot">
        <button type="button" class="btn" data-act="duplicate" title="Put a copy right behind it (Ctrl+D)">${icon('copy', 'sm')}Duplicate</button>
        <button type="button" class="btn danger" data-act="del-cue" title="Delete (Del)">${icon('trash', 'sm')}Delete</button>
      </div>`;
    this.$ = (s) => this.look.querySelector(s);
    this.look.addEventListener('click', (e) => {
      const act = e.target.closest('[data-act]')?.dataset.act;
      if (!this.cue) return;
      if (act === 'del-cue') deps.onDelete(this.cue);
      else if (act === 'duplicate') deps.onDuplicate();
      else if (act === 'track') deps.onSelectTrack(deps.engine.trackOf(this.cue));
      else if (act === 'go-build') deps.onGoBuild();
    });
    // 'input' never draws the control it comes from again: its 'change' (slider
    // released, choice made: the undo step) would have nowhere to go.
    this.look.addEventListener('input', (e) => { if (this.cue) this._onLookInput(e.target); });
    this.look.addEventListener('change', (e) => {
      if (!this.cue) return;
      const { tm, ins, slot } = e.target.dataset;
      if (tm) { timingDone([this.cue, ...this.others]); this.refreshMeta(); }
      if (ins === 'sync') { this._renderRows(slot); this.$(`[data-ins="sync"][data-slot="${slot}"]`)?.focus(); }
      deps.onCommit();
    });

    this.el = document.createElement('div');
    this.el.append(this.look, this.laser.el);
  }

  /** Show `cue` (or nothing); others: the rest of the selection. */
  show(cue, others = []) {
    this.cue = cue;
    const laser = cue?.kind === 'laser';
    this.laser.show(laser ? cue : null, others.filter((c) => c.kind === 'laser'));
    this.look.hidden = !cue || laser;
    if (cue && !laser) { this.others = others.filter((c) => c !== cue && c.kind === 'fixture'); this._showLook(); }
  }

  /** Re-read the current cue (keys were edited in the timeline, undo, Simple / Pro…). */
  refresh() {
    if (!this.cue) return;
    if (this.cue.kind === 'laser') this.laser.refresh(); else this._showLook();
  }

  /** After the timeline moved / resized the cue. */
  refreshMeta() {
    if (!this.cue) return;
    if (this.cue.kind === 'laser') this.laser.refreshMeta();
    else showTiming(this.look, this.cue, this.d.transport, this.d.engine.trackOf(this.cue)?.name ?? '—');
  }

  setFocus(key) { this.laser.setFocus(key); }
  frame() { this.laser.frame(); }

  // --------------------------------------------------------------- look cue
  _showLook() {
    const cue = this.cue, name = this.$('[data-look="name"]');
    if (document.activeElement !== name) name.value = cue.name || '';
    this.$('[data-role="kicker"]').textContent = this.others.length ? `Look (${this.others.length + 1} clips selected)` : 'Look';
    // a look on fixtures the rig doesn't have does nothing: say so
    const none = this.d.fixturesOf(cue) === 0, box = this.$('[data-role="nofix"]');
    box.hidden = !none;
    if (none) box.innerHTML = `${icon('warning', 'sm')}<div>Nothing plays this yet: there are no fixtures for this track. <button type="button" class="btn sm" data-act="go-build">Add some in Build</button></div>`;
    this._renderLayers();
    this.refreshMeta();
  }

  _layer(slot) { return this.cue.layers.find((l) => slotOf(l.effectKey) === slot); }

  /** One section per slot: an effect picker (or None) + that effect's controls. */
  _renderLayers() {
    this.$('[data-role="layers"]').innerHTML = SLOTS.map(({ key, label }) => {
      const layer = this._layer(key), effs = EFFECTS.filter((e) => slotOf(e.key) === key);
      const pick = `<select data-slot-effect="${key}"><option value="">None</option>${effs.map((e) => `<option value="${e.key}"${layer?.effectKey === e.key ? ' selected' : ''}>${esc(e.key === 'sparks' ? 'Cold sparks' : effectShortName(e))}</option>`).join('')}</select>`;
      return `<div class="sec layer${layer ? '' : ' off'}" data-slot-sec="${key}">
          <div class="sec-title"><span class="slot-dot ${key}"></span>${label}</div>
          <label class="prop"><span class="name">Effect</span><span class="ctl">${pick}</span></label>
          <div data-role="rows">${this._rowsHtml(key)}</div>
        </div>`;
    }).join('');
  }

  /** The controls of one slot again; its effect picker stays (it has the focus). */
  _renderRows(slot) {
    const sec = this.$(`[data-slot-sec="${slot}"]`);
    sec.classList.toggle('off', !this._layer(slot));
    sec.querySelector('[data-role="rows"]').innerHTML = this._rowsHtml(slot);
  }

  /** The controls the effect in this slot uses. */
  _rowsHtml(s) {
    const layer = this._layer(s);
    if (!layer) return '';
    const p = layer.params, uses = new Set(EFFECTS.find((x) => x.key === layer.effectKey)?.controls);
    if (uses.has('sync')) uses.delete(p.sync ? 'rate' : 'division');
    const opt = (list, cur) => list.map((x) => `<option value="${x.key}"${String(x.key) === String(cur) ? ' selected' : ''}>${esc(x.label)}</option>`).join('');
    const range = (k, min, max, step) => `<input type="range" min="${min}" max="${max}" step="${step}" value="${esc(p[k])}" data-ins="${k}" data-slot="${s}" /><span class="val" data-insval="${s}-${k}">${fmtVal(k, p[k])}</span>`;
    const pick = (k, list) => `<select data-ins="${k}" data-slot="${s}">${opt(list, p[k])}</select>`;
    const row = (k, label, ctl) => (uses.has(k) ? `<label class="prop"><span class="name">${label}</span><span class="ctl">${ctl}</span></label>` : '');
    const rows = [
      row('color', 'Colour', `<input type="color" value="${rgbToHex(p.color)}" data-ins="color" data-slot="${s}" />`),
      row('color2', 'Colour 2', `<input type="color" value="${rgbToHex(p.color2)}" data-ins="color2" data-slot="${s}" />`),
      row('size', 'Amount', range('size', 0, 1, 0.01)),
      row('sync', 'Beat-sync', `<input type="checkbox" class="switch" data-ins="sync" data-slot="${s}" ${p.sync ? 'checked' : ''} />`),
      row('division', 'Speed', pick('division', DIVISIONS)),
      row('rate', 'Speed', range('rate', 0.05, 8, 0.05)),
      row('band', 'Follows', pick('band', [{ key: 'bass', label: 'Bass' }, { key: 'mid', label: 'Mids' }, { key: 'high', label: 'Highs' }])),
      row('pan', 'Pan', range('pan', 0, 1, 0.01)),
      row('tilt', 'Tilt', range('tilt', 0, 1, 0.01)),
    ].join('');
    const adv = [
      row('shape', 'Wave shape', pick('shape', SHAPES)),
      row('base', 'Floor', range('base', 0, 1, 0.01)),
      row('spread', 'Spread', range('spread', 0, 2, 0.01)),
      row('fan', 'Spread mode', pick('fan', FANS)),
      row('dir', 'Direction', pick('dir', [{ key: 1, label: 'Forward' }, { key: -1, label: 'Reverse' }])),
      row('duty', 'Duty', range('duty', 0.05, 0.95, 0.01)),
    ].join('');
    return rows + (adv ? more(`look-${s}`, adv) : '');
  }

  _onLookInput(el) {
    const cue = this.cue;
    if (timingInput(el, [cue, ...this.others], this.d.transport)) { this.refreshMeta(); this.d.onChange(); return; }
    if (el.dataset.look === 'name') { cue.name = el.value.trim() || lookName(cue.layers); this.d.onChange(); return; }
    if (el.dataset.slotEffect !== undefined) {
      const slot = el.dataset.slotEffect;
      const autoName = !cue.name || cue.name === lookName(cue.layers);
      if (el.value) setLayer(cue, makeLayer(el.value)); else removeSlot(cue, slot);
      if (autoName) { cue.name = lookName(cue.layers); this.$('[data-look="name"]').value = cue.name; }
      this._renderRows(slot);
      this.d.onChange();
      return;
    }
    const key = el.dataset.ins;
    const layer = key && this._layer(el.dataset.slot);
    if (!layer) return;
    if (key === 'color' || key === 'color2') layer.params[key] = hexToRgb(el.value);
    else if (key === 'sync') { layer.params.sync = el.checked; return; } // (its rows change when it's done)
    else if (key === 'shape' || key === 'fan' || key === 'band') layer.params[key] = el.value;
    else layer.params[key] = parseFloat(el.value);
    const out = this.$(`[data-insval="${el.dataset.slot}-${key}"]`);
    if (out) out.textContent = fmtVal(key, layer.params[key]);
  }
}
