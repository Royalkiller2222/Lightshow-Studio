// "The channels of your light": every make of DMX light has a channel order of its own, in
// the table of its manual. Here somebody copies that table: channel 1 does this, channel 2
// that. From then on the light in the room listens to the same channels as the real one,
// and both do the same (fixtures/FixtureProfile.js ownProfile).
//
// Lights that were filled in once are remembered on this PC and offered again.

import { icon } from './icons.js';
import { esc, prefs } from './dom.js';
import { channelJobs, stockList, normalizeChannels } from '../fixtures/FixtureProfile.js';

const KEPT = 40; // lights remembered

export class ChannelsDialog {
  /**
   * deps: typeLabel(fixture), labelOf(fixture), same(fixture): all lights of its kind,
   *       onApply(fixtures, own | null)
   */
  constructor(deps) {
    this.d = deps;
    this.back = document.createElement('div');
    this.back.className = 'cmdk-back';
    this.back.hidden = true;
    this.root = document.createElement('div');
    this.root.className = 'ad ch';
    this.root.setAttribute('role', 'dialog');
    this.root.setAttribute('aria-modal', 'true');
    this.root.setAttribute('aria-label', 'The channels of your light');
    this.root.hidden = true;
    document.body.append(this.back, this.root);
    this.back.addEventListener('pointerdown', () => this.close());
    this.root.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); this.close(); } });
    this.root.addEventListener('click', (e) => this._click(e.target.closest('[data-act]')?.dataset.act));
    this.root.addEventListener('change', (e) => this._change(e.target));
  }

  get isOpen() { return !this.root.hidden; }

  /** after(): when it is closed again. */
  open(fx, after = null) {
    this.fx = fx;
    this.after = after;
    this.now = structuredClone(fx.own) || this._stock();
    this.all = true;
    this.back.hidden = false;
    this.root.hidden = false;
    this.render();
    this.root.querySelector('[data-k="name"]')?.focus();
  }

  close() { this.back.hidden = true; this.root.hidden = true; const { after } = this; this.after = null; after?.(); }

  /** The app's own channels, as a start. */
  _stock() {
    const s = this.fx.stock;
    return { name: '', list: stockList(s), ...(s.has('Pan') ? { pan: 540, tilt: 270, panBack: false, tiltBack: false } : {}) };
  }

  _mine() { return (prefs.get('lights.mine', []) || []).filter((l) => l && l.type === this.fx.typeKey && normalizeChannels(l, this.fx.stock)); }

  render() {
    const { fx, now } = this, jobs = channelJobs(fx.stock), mine = this._mine(), others = this.d.same(fx).length;
    const at = this.root.querySelector('.ad-body')?.scrollTop || 0;
    const used = new Set(now.list.map(([job]) => job));
    const row = ([job, value], i) => `<tr><td class="n">${i + 1}</td>
      <td><select data-job="${i}" aria-label="What channel ${i + 1} does">${jobs.map((j) => `<option value="${esc(j.key)}"${j.key === job ? ' selected' : ''}>${esc(j.label)}</option>`).join('')}<option value="fixed"${job === 'fixed' ? ' selected' : ''}>Something else: always the same value</option></select></td>
      <td>${job === 'fixed' ? `<input type="number" min="0" max="255" value="${value}" data-val="${i}" aria-label="Value of channel ${i + 1}" />` : now.list.findIndex(([j]) => j === job) < i ? '<span class="muted small">the same</span>' : ''}</td></tr>`;
    const lacks = ['Pan', 'Tilt', 'Red', 'Green', 'Blue', 'Trigger'].filter((k) => fx.stock.has(k) && !used.has(k));
    const turn = fx.stock.has('Pan') ? `
      <h3>How far it turns</h3>
      <div class="ch-turn">
        <label>Pan <input type="number" min="30" max="900" value="${now.pan}" data-k="pan" /> degrees</label><label><input type="checkbox" data-k="panBack"${now.panBack ? ' checked' : ''} /> the other way round</label>
        <label>Tilt <input type="number" min="30" max="900" value="${now.tilt}" data-k="tilt" /> degrees</label><label><input type="checkbox" data-k="tiltBack"${now.tiltBack ? ' checked' : ''} /> the other way round</label>
      </div>` : '';
    this.root.innerHTML = `
      <div class="ad-head">${icon('sliders')}<span class="ad-title">The channels of your light</span>
        <button type="button" class="btn ghost icon sm" data-act="close" title="Close (Esc)" aria-label="Close">${icon('x', 'sm')}</button></div>
      <div class="ad-body">
        <p class="ad-p">Every make of light has its own order of channels. Look for the DMX table in the manual of yours, for the mode its display shows, and say here what each channel does. Then the real one and “${esc(this.d.labelOf(fx))}” do the same.</p>
        <div class="st-row"><label class="muted small" for="ch-name">Its name</label><input id="ch-name" type="text" data-k="name" value="${esc(now.name)}" placeholder="e.g. Spot 110, 16 channels" spellcheck="false" />
          ${mine.length ? `<select data-k="mine" aria-label="Lights you have filled in before"><option value="">Filled in before…</option>${mine.map((l, i) => `<option value="${i}">${esc(l.name)}</option>`).join('')}</select>` : ''}</div>
        <table class="ch-tab"><tbody>${now.list.map(row).join('')}</tbody></table>
        <div class="st-row"><button type="button" class="btn sm" data-act="add">${icon('plus', 'sm')}One more channel</button><button type="button" class="btn sm" data-act="less"${now.list.length > 1 ? '' : ' disabled'}>${icon('minus', 'sm')}One less</button><span class="grow"></span><button type="button" class="ad-link" data-act="stock">Back to the app's own channels</button></div>
        <p class="ad-p small muted">For what the app doesn't play (gobos, prisms, speed, a mode), choose “Something else” and give the value it should always have. A shutter usually has to be open: see the manual for the value.</p>
        ${lacks.length ? `<p class="warn-text small">No channel for ${esc(lacks.join(', ').toLowerCase())}: ${lacks.includes('Pan') || lacks.includes('Tilt') ? 'it won\'t move' : 'that part of a look won\'t be seen'}.</p>` : ''}
        ${turn}
      </div>
      <div class="ad-foot">${others > 1 ? `<label class="st-line"><input type="checkbox" data-k="all"${this.all ? ' checked' : ''} /><span>For all ${others} of this kind</span></label>` : ''}<span class="grow"></span>
        <button type="button" class="btn" data-act="close">Cancel</button><button type="button" class="btn primary" data-act="apply">Use these channels</button></div>`;
    this.root.querySelector('.ad-body').scrollTop = at;
  }

  _change(t) {
    const { now } = this, k = t.dataset.k;
    if (t.dataset.job != null) { now.list[+t.dataset.job] = t.value === 'fixed' ? ['fixed', 0] : [t.value]; this.render(); this.root.querySelector(`[data-job="${t.dataset.job}"]`)?.focus(); return; }
    if (t.dataset.val != null) { const v = Math.min(255, Math.max(0, Math.round(Number(t.value) || 0))); now.list[+t.dataset.val] = ['fixed', v]; t.value = v; return; }
    if (k === 'all') this.all = t.checked;
    else if (k === 'mine') { const l = this._mine()[+t.value]; if (l) { const { type, ...own } = l; this.now = normalizeChannels(structuredClone(own), this.fx.stock); this.render(); } } else if (k === 'name') now.name = t.value;
    else if (k) now[k] = t.type === 'checkbox' ? t.checked : Number(t.value);
  }

  _click(act) {
    const { now } = this;
    if (act === 'close') this.close();
    else if (act === 'add' && now.list.length < 64) { now.list.push(['fixed', 0]); this.render(); } else if (act === 'less' && now.list.length > 1) { now.list.pop(); this.render(); } else if (act === 'stock') { this.now = this._stock(); this.render(); } else if (act === 'apply') {
      const same = JSON.stringify(now.list) === JSON.stringify(stockList(this.fx.stock)) && (!('pan' in now) || (now.pan === 540 && now.tilt === 270 && !now.panBack && !now.tiltBack));
      const own = same ? null : normalizeChannels(now, this.fx.stock);
      if (own) prefs.set('lights.mine', [{ type: this.fx.typeKey, ...own }, ...(prefs.get('lights.mine', []) || []).filter((l) => l && !(l.type === this.fx.typeKey && l.name === own.name))].slice(0, KEPT));
      this.d.onApply(this.all ? this.d.same(this.fx) : [this.fx], own);
      this.close();
    }
  }
}
