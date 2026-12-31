// The start screen: what you see when the app opens. The big card is the
// shortest way to a laser show — pick a song, the app does the rest. Under it:
// carry on with a recent show, the demo, an empty venue, or a show file; and how
// much of the interface to see (Simple is chosen on the very first run). Picking
// something here only calls back into the app, which does the work. It can be
// switched off in Settings and reopened from Help or Ctrl+K.

import { icon } from './icons.js';
import { logoSvg } from './logo.js';
import { esc } from './dom.js';

const STARTS = [
  { id: 'demo', icon: 'play', title: 'Watch the demo', sub: 'A finished show, playing. Look around, then change things.' },
  { id: 'empty', icon: 'build', title: 'Start empty', sub: 'A bare room and an empty timeline. Build it all yourself.' },
  { id: 'open', icon: 'open', title: 'Open a show…', sub: 'A show file you saved, or one someone sent you.' },
];

const MODES = [
  { id: 'simple', title: 'Simple', sub: 'Just what you need. Best if this is new to you.' },
  { id: 'pro', title: 'Pro', sub: 'Everything: keyframes, DMX, every control.' },
];

export class Welcome {
  /**
   * deps: shell (Simple/Pro),
   *       onStart(id: 'song' | 'demo' | 'empty' | 'open' | 'tour' | 'guide'),
   *       recent(): Promise of [{ path, name, at, missing }], onRecent(path),
   *       onClose(): closed without choosing
   */
  constructor({ shell, onStart, recent, onRecent, onClose = null }) {
    this.shell = shell;
    this.onStart = onStart;
    this.recent = recent;
    this.onRecent = onRecent;
    this.onClose = onClose;

    this.back = document.createElement('div');
    this.back.className = 'wl-back';
    this.back.hidden = true;
    this.back.innerHTML = `
      <div class="wl" role="dialog" aria-modal="true" aria-labelledby="wl-title">
        <div class="wl-head">
          ${logoSvg({ id: 'wlmark', cls: 'wl-mark' })}
          <div>
            <h1 id="wl-title">Lightshow Studio</h1>
            <p>Laser shows that move with your music.</p>
          </div>
          <button type="button" class="btn ghost icon wl-x" data-act="close" title="Close (Esc)" aria-label="Close">${icon('x')}</button>
        </div>
        <button type="button" class="wl-song" data-start="song">
          <span class="wl-ico">${icon('music')}</span>
          <span class="wl-txt"><span class="wl-t">Make a show from a song</span>
            <span class="wl-s">Pick a song you like. The app listens to it, finds its beat, builds and drops, and programs the lasers to it. You can change everything afterwards.</span></span>
          <span class="btn primary">Choose a song…</span>
        </button>
        <div class="wl-recent" data-role="recent" hidden></div>
        <div class="wl-starts">${STARTS.map((s) => `
          <button type="button" class="wl-card" data-start="${s.id}">
            <span class="wl-ico">${icon(s.icon)}</span>
            <span class="wl-txt"><span class="wl-t">${esc(s.title)}</span><span class="wl-s">${esc(s.sub)}</span></span>
          </button>`).join('')}
        </div>
        <div class="wl-foot">
          <div class="wl-modes" role="radiogroup" aria-label="How much of the interface to show">${MODES.map((m) => `
            <button type="button" class="wl-mode" role="radio" data-mode="${m.id}">
              <span class="wl-radio"></span>
              <span><span class="wl-t">${esc(m.title)}</span><span class="wl-s">${esc(m.sub)}</span></span>
            </button>`).join('')}
          </div>
          <div class="wl-links">
            <button type="button" class="btn ghost sm" data-start="tour">${icon('pointer', 'sm')}Show me around</button>
            <button type="button" class="btn ghost sm" data-start="guide">${icon('book', 'sm')}User guide</button>
          </div>
        </div>
      </div>`;
    document.body.appendChild(this.back);
    this.$ = (s) => this.back.querySelector(s);

    this.back.addEventListener('click', (e) => {
      if (e.target === this.back || e.target.closest('[data-act="close"]')) { this.close(); return; }
      const mode = e.target.closest('[data-mode]');
      if (mode) { this.shell.setPro(mode.dataset.mode === 'pro'); this._syncMode(); return; }
      const rec = e.target.closest('[data-recent]');
      if (rec) { this.onRecent(rec.dataset.recent); return; } // (goes when the show is on screen: it may not open)
      const start = e.target.closest('[data-start]');
      if (start) this._choose(start.dataset.start);
    });
    this._key = (e) => {
      const at = document.activeElement;
      if (at && at !== document.body && !this.back.contains(at)) return; // another window is on top of this one
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); this.close(); }
      else if (e.key === 'Tab') this._trapTab(e);
    };
  }

  get isOpen() { return !this.back.hidden; }

  async open() {
    this._syncMode();
    this.back.hidden = false;
    window.addEventListener('keydown', this._key, true);
    this.$('[data-start="song"]').focus({ preventScroll: true });
    const box = this.$('[data-role="recent"]');
    const list = (await this.recent?.()) || [];
    box.hidden = !list.length;
    box.innerHTML = list.length ? `<span class="wl-label">Carry on with</span>${list.slice(0, 5).map((r) => `
      <button type="button" class="wl-rec" data-recent="${esc(r.path)}" ${r.missing ? 'disabled' : ''} title="${esc(r.path)}${r.missing ? ' — not there any more' : ''}">
        <span class="nm">${esc(r.name)}</span><span class="muted">${r.missing ? 'not found' : esc(day(r.at))}</span></button>`).join('')}` : '';
  }

  /** Closed without choosing: what's on screen stays. */
  close() {
    if (this.back.hidden) return;
    this._hide();
    this.onClose?.();
  }

  /** Gone, because something was picked. */
  hide() { if (!this.back.hidden) this._hide(); }

  _hide() {
    this.back.hidden = true;
    window.removeEventListener('keydown', this._key, true);
  }

  _choose(id) {
    // The song and file pickers and the guide open on top of this screen. It goes
    // once a file is picked (the app closes it), so cancelling comes back here.
    if (!['song', 'open', 'guide'].includes(id)) this._hide();
    this.onStart(id);
  }

  _syncMode() {
    for (const b of this.back.querySelectorAll('[data-mode]')) b.setAttribute('aria-checked', String((b.dataset.mode === 'pro') === this.shell.pro));
  }

  // Keep Tab focus inside the dialog.
  _trapTab(e) {
    const items = [...this.back.querySelectorAll('button, input')].filter((x) => !x.disabled && x.offsetParent);
    if (!items.length) return;
    const first = items[0], last = items[items.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  }
}

/** "today", "yesterday", "Monday" or a date. */
function day(at) {
  const d = new Date(at), now = new Date();
  const days = Math.round((new Date(now.getFullYear(), now.getMonth(), now.getDate()) - new Date(d.getFullYear(), d.getMonth(), d.getDate())) / 864e5);
  if (days <= 0) return `today, ${d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}`;
  if (days === 1) return 'yesterday';
  if (days < 7) return d.toLocaleDateString(undefined, { weekday: 'long' });
  return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: d.getFullYear() === now.getFullYear() ? undefined : 'numeric' });
}
