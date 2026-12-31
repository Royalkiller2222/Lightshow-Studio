// The bar that appears over the 3D view when the app has made a show from a
// song: mood, energy, how many lasers, another take. Each change makes the show
// again on the spot while the song keeps playing, so you choose by watching.
// Everything it does is an ordinary Auto show (undoable, editable); "More…"
// opens the full Auto show window with the song map and every setting.

import { icon } from './icons.js';
import { esc } from './dom.js';
import { INTENSITIES, MOODS } from '../auto/director.js';
import { LASER_COUNTS } from '../core/rigs.js';

export class ShowMaker {
  /**
   * deps: getSettings() / setSettings(s) (the Auto settings), remake(),
   *       lasers() -> how many (null: a rig of your own, don't touch it),
   *       setLasers(n), onMore()
   */
  constructor(root, deps) {
    this.d = deps;
    this.el = document.createElement('div');
    this.el.className = 'vo-make float';
    this.el.hidden = true;
    this.el.setAttribute('role', 'group');
    this.el.setAttribute('aria-label', 'Your Auto show');
    root.appendChild(this.el);
    this.el.addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      if (b.dataset.act === 'close') this.hide();
      else if (b.dataset.act === 'more') this.d.onMore();
      else if (b.dataset.act === 'again') this.d.remake();
      else if (b.dataset.energy) this._set({ intensity: b.dataset.energy });
      else if (b.dataset.lasers) { this.d.setLasers(Number(b.dataset.lasers)); this.d.remake(); this.render(); }
    });
    this.el.addEventListener('change', (e) => { if (e.target.dataset.role === 'mood') this._set({ mood: e.target.value }); });
  }

  get isOpen() { return !this.el.hidden; }

  _set(change) {
    this.d.setSettings({ ...this.d.getSettings(), ...change });
    this.d.remake();
    this.render();
  }

  show(title = 'Your show is ready') { this.title = title; this.el.hidden = false; this.render(); }
  hide() { this.el.hidden = true; }

  /** (Called after every edit: it only draws when what it shows has changed.) */
  render() {
    if (this.el.hidden) { this._sig = ''; return; }
    const s = this.d.getSettings(), n = this.d.lasers(), sig = [this.title, s.mood, s.intensity, n].join('|');
    if (sig === this._sig) return;
    this._sig = sig;
    const focused = this.el.contains(document.activeElement) ? document.activeElement.dataset : null;
    const seg = (label, items) => `<span class="mk-l">${label}</span><div class="seg" role="group" aria-label="${label}">${items}</div>`;
    this.el.innerHTML = `
        <b class="mk-t" title="Try things: the show is made again while you watch. Then click any clip on the timeline to change it.">${icon('sparkles', 'sm')}<span>${esc(this.title)}</span></b>
        <label class="mk-l" for="mk-mood">Mood</label><select id="mk-mood" data-role="mood">${MOODS.map((m) => `<option value="${m.key}"${m.key === s.mood ? ' selected' : ''}>${esc(m.label)}</option>`).join('')}</select>
        ${seg('Energy', INTENSITIES.map((i) => `<button type="button" data-energy="${i.key}" aria-pressed="${i.key === s.intensity}">${esc(i.label)}</button>`).join(''))}
        ${n ? seg('Lasers', LASER_COUNTS.map((c) => `<button type="button" data-lasers="${c}" aria-pressed="${c === n}" title="${c} laser projector${c === 1 ? '' : 's'}">${c}</button>`).join('')) : ''}
        <button type="button" class="btn sm" data-act="again" title="Make a different show with the same choices (Ctrl+Z brings this one back)">${icon('rotate', 'sm')}New take</button>
        <button type="button" class="btn sm ghost" data-act="more" title="Every setting, and the parts of the song it found">More…</button>
        <button type="button" class="btn ghost icon sm mk-x" data-act="close" title="Done: hide this bar (Auto show brings it back)" aria-label="Hide">${icon('x', 'sm')}</button>`;
    // keep the keyboard where it was
    if (focused) for (const k of ['energy', 'lasers', 'act', 'role']) if (focused[k]) this.el.querySelector(`[data-${k}="${focused[k]}"]`)?.focus();
  }
}
