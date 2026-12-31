// Ctrl+K command search: every action in the app by name, with its shortcut.
// Beginners find features by describing them, in their own words ("make it
// pulse", "music", "color"): commands carry extra words to be found by, and the
// guide's best answers follow under them. Pros get keyboard access to
// everything without memorising menus.

import { icon } from './icons.js';
import { esc } from './dom.js';

// words people use -> words the commands use
const ALSO = {
  color: 'colour', colors: 'colour', colours: 'colour', music: 'song', mp3: 'song', audio: 'song', track: 'track song', fog: 'haze', smoke: 'haze',
  remove: 'delete', erase: 'delete', clip: 'clip cue', loud: 'volume', louder: 'volume', quieter: 'volume', sound: 'song volume', beat: 'beat tempo', bpm: 'tempo',
  dark: 'blackout house dark', light: 'light lights', fixture: 'fixture lights', animate: 'move', animation: 'move', motion: 'move', movement: 'move', repeat: 'loop',
  generate: 'auto', automatic: 'auto', automatically: 'auto', ai: 'auto', start: 'play start', camera: 'view audience overview', '3d': 'view', cut: 'cut split', trim: 'length split',
};
const FILLER = new Set(['how', 'do', 'i', 'to', 'the', 'a', 'an', 'my', 'can', 'is', 'it', 'make', 'of', 'in', 'on', 'for', 'with', 'where', 'what']);

/** How well a command answers the words typed: 0 = not at all. */
function score(cmd, words) {
  const title = cmd.title.toLowerCase(), hay = `${cmd.group} ${cmd.title} ${cmd.words || ''}`.toLowerCase();
  const start = (text, w) => text.startsWith(w) || text.includes(` ${w}`);
  const whole = title.split(/[^a-z0-9]+/);
  let s = 0;
  for (const w of words) {
    if (whole.includes(w)) s += 5.5; // "red" is the colour before it's the start of "Redo"
    else if (start(title, w)) s += 4;
    else if (start(hay, w)) s += 2;
    else if (w.length > 2 && hay.includes(w)) s += 1;
    else if ((ALSO[w] || '').split(' ').some((x) => x && start(hay, x))) s += 1.5;
    else return 0;
  }
  const all = words.join(' ');
  return s + (!title.startsWith(all) ? 0 : /[a-z0-9]/.test(title[all.length] || ' ') ? 1 : 3); // (a whole word there, or half of one)
}

/** What someone typed -> the words that matter: "how do i make it pulse" -> pulse. */
export function wordsOf(typed) {
  const all = typed.toLowerCase().split(/[\s,?!.]+/).filter(Boolean), told = all.filter((w) => !FILLER.has(w));
  return told.length ? told : all;
}

/** The commands that answer those words, best first. */
export function rank(commands, words) {
  return commands.map((c, i) => ({ c, i, s: score(c, words) })).filter((x) => x.s > 0).sort((a, b) => b.s - a.s || a.i - b.i).map((x) => x.c);
}

export class CommandPalette {
  /**
   * getCommands(): [{ group, title, words?, keys?, run(), when?() }]
   * findInGuide(query): [{ title, run() }]
   */
  constructor(getCommands, findInGuide = null) {
    this.getCommands = getCommands;
    this.findInGuide = findInGuide;
    this.items = [];
    this.active = 0;

    this.back = document.createElement('div');
    this.back.className = 'cmdk-back';
    this.box = document.createElement('div');
    this.box.className = 'cmdk';
    this.box.setAttribute('role', 'dialog');
    this.box.setAttribute('aria-label', 'Search commands');
    this.box.innerHTML = `
      <div class="cmdk-in">${icon('search')}<input type="text" placeholder="What do you want to do? Try “pulse”, “red”, “save”, “haze”" aria-label="Search commands" spellcheck="false" /></div>
      <div class="cmdk-list" role="listbox"></div>
      <div class="cmdk-foot"><span><kbd>↑</kbd> <kbd>↓</kbd> choose</span><span><kbd>Enter</kbd> run</span><span><kbd>Esc</kbd> close</span></div>`;
    this.back.hidden = this.box.hidden = true;
    document.body.append(this.back, this.box);
    this.input = this.box.querySelector('input');
    this.list = this.box.querySelector('.cmdk-list');

    this.back.addEventListener('pointerdown', () => this.close());
    this.input.addEventListener('input', () => { this.active = 0; this._render(); });
    this.input.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown') { e.preventDefault(); this._move(1); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); this._move(-1); }
      else if (e.key === 'Enter') { e.preventDefault(); this._run(this.items[this.active]); }
      else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); this.close(); }
    });
    this.list.addEventListener('pointermove', (e) => {
      const it = e.target.closest('[data-i]');
      if (it && Number(it.dataset.i) !== this.active) { this.active = Number(it.dataset.i); this._highlight(); }
    });
    this.list.addEventListener('click', (e) => {
      const it = e.target.closest('[data-i]');
      if (it) this._run(this.items[Number(it.dataset.i)]);
    });
  }

  get isOpen() { return !this.box.hidden; }

  open() {
    this._prevFocus = document.activeElement;
    this.back.hidden = this.box.hidden = false;
    this.input.value = '';
    this.active = 0;
    this.findInGuide?.(''); // (have the pages ready)
    this._render();
    this.input.focus();
  }

  close() {
    if (this.box.hidden) return;
    this.back.hidden = this.box.hidden = true;
    if (this._prevFocus && this._prevFocus.isConnected) this._prevFocus.focus?.({ preventScroll: true });
  }

  _render() {
    const words = wordsOf(this.input.value);
    let list = this.getCommands().filter((c) => !c.when || c.when());
    if (words.length) {
      const asked = this.findInGuide?.(words.join(' ')) || [];
      list = [...rank(list, words).slice(0, 60), ...asked.map((g) => ({ group: 'Guide', title: g.title, run: g.run }))];
    }
    this.items = list;
    if (!list.length) {
      this.list.innerHTML = '<div class="cmdk-empty">Nothing found. Try another word, or press <kbd>F1</kbd> for the guide.</div>';
      return;
    }
    this.active = Math.min(this.active, list.length - 1);
    this.list.innerHTML = list.map((c, i) => `
      <div class="cmdk-item${i === this.active ? ' active' : ''}" role="option" data-i="${i}">
        <span class="grp">${esc(c.group)}</span><span class="ttl">${esc(c.title)}</span>
        ${c.keys ? c.keys.split(' ').map((k) => `<kbd>${esc(k)}</kbd>`).join('') : ''}
      </div>`).join('');
    this.list.scrollTop = 0;
  }

  _highlight() {
    for (const el of this.list.querySelectorAll('[data-i]')) el.classList.toggle('active', Number(el.dataset.i) === this.active);
    this.list.querySelector('.active')?.scrollIntoView({ block: 'nearest' });
  }

  _move(d) {
    if (!this.items.length) return;
    this.active = (this.active + d + this.items.length) % this.items.length;
    this._highlight();
  }

  _run(cmd) {
    if (!cmd) return;
    this.close();
    cmd.run();
  }
}
