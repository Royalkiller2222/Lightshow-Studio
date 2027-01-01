// The bar that appears over the 3D view when the app has made a show from a
// song: where the lasers stand, how many, whether they shine above people, mood,
// energy, another take. Each change makes the show
// again on the spot while the song keeps playing, so you choose by watching.
// Everything it does is an ordinary Auto show (undoable, editable); "More…"
// opens the full Auto show window with the song map and every setting.

import { icon } from './icons.js';
import { esc } from './dom.js';
import { INTENSITIES, MOODS, STYLES } from '../auto/director.js';
import { LASER_COUNTS } from '../core/rigs.js';

export class ShowMaker {
  /**
   * deps: getSettings() / setSettings(s) (the Auto settings; not an undo step:
   *       the remake() that follows is, with them in it), remake(),
   *       lasers() -> { n, middle, above } (null: a rig of your own, don't touch it),
   *       setLasers({ n } or { above }), onMore()
   */
  constructor(root, deps) {
    this.d = deps;
    this.el = document.createElement('div');
    this.el.className = 'vo-make float';
    this.el.dataset.wsOnly = 'program'; // (it changes what is on the timeline)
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
      else if (b.dataset.style) this._set({ style: b.dataset.style });
      else if (b.dataset.energy) this._set({ intensity: b.dataset.energy });
    });
    this.el.addEventListener('change', ({ target: t }) => {
      if (t.dataset.role === 'mood') this._set({ mood: t.value });
      else if (t.dataset.role === 'lasers' || t.dataset.role === 'aim') { this.d.setLasers(t.dataset.role === 'aim' ? { above: t.value === 'above' } : { n: Number(t.value) }); this.d.remake(); this.render(); }
    });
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
    const s = this.d.getSettings(), n = this.d.lasers(), sig = [this.title, s.style, s.mood, s.intensity, n?.n, n?.above].join('|');
    if (sig === this._sig) return;
    this._sig = sig;
    const focused = this.el.contains(document.activeElement) ? document.activeElement.dataset : null;
    const seg = (label, items) => `<span class="mk-l">${label}</span><div class="seg" role="group" aria-label="${label}">${items}</div>`;
    this.el.innerHTML = `
        <b class="mk-t" title="Try things: the show is made again while you watch. Then click any clip on the timeline to change it.">${icon('sparkles', 'sm')}<span>${esc(this.title)}</span></b>
        ${seg('Lasers', STYLES.map((x) => `<button type="button" data-style="${x.key}" aria-pressed="${x.key === s.style}" title="${esc(`${x.label}. ${x.hint}`)}">${esc(x.short)}</button>`).join(''))}
        ${n ? `<select data-role="lasers" aria-label="How many lasers" title="How many lasers there are. With real ones: as many as you have.">${LASER_COUNTS.map((c) => `<option value="${c}"${c === n.n ? ' selected' : ''}>${c} laser${c === 1 ? '' : 's'}</option>`).join('')}</select>
        <select data-role="aim" aria-label="Where they shine" title="Above people: they hang high and look up, so no light goes lower than they are. That is the safe way for real lasers."><option value="crowd"${n.above ? '' : ' selected'}>Into the audience</option><option value="above"${n.above ? ' selected' : ''}>Above people</option></select>` : ''}
        <label class="mk-l" for="mk-mood">Mood</label><select id="mk-mood" data-role="mood" title="The mood of the show: its colours and its pace">${MOODS.map((m) => `<option value="${m.key}"${m.key === s.mood ? ' selected' : ''}>${esc(m.label)}</option>`).join('')}</select>
        ${seg('Energy', INTENSITIES.map((i) => `<button type="button" data-energy="${i.key}" aria-pressed="${i.key === s.intensity}" title="How much happens: ${esc(i.label.toLowerCase())}">${esc(i.label)}</button>`).join(''))}
        <button type="button" class="btn sm" data-act="again" title="Make a different show with the same choices (Ctrl+Z brings this one back)">${icon('rotate', 'sm')}New take</button>
        <button type="button" class="btn sm ghost" data-act="more" title="Every setting, and the parts of the song it found">More…</button>
        <button type="button" class="btn ghost icon sm mk-x" data-act="close" title="Done: hide this bar (Auto show brings it back)" aria-label="Hide">${icon('x', 'sm')}</button>`;
    // keep the keyboard where it was
    if (focused) for (const k of ['style', 'energy', 'act', 'role']) if (focused[k]) this.el.querySelector(`[data-${k}="${focused[k]}"]`)?.focus();
  }
}
