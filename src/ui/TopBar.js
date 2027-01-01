// The top bar: project name, file + undo actions, workspace tabs, transport
// (play / stop / time / BPM), the switch for real lasers (once one is connected),
// Simple-Pro switch, the output status pill (opens the Art-Net / sACN settings), command search, Settings (the gear) and help.
// It owns no state of its own — it reads the transport/shell and calls back
// into the app.

import { icon } from './icons.js';
import { logoSvg } from './logo.js';
import { esc, fmtTime } from './dom.js';
import { Popover } from './overlays.js';
import { WORKSPACES } from './Shell.js';

export class TopBar {
  /**
   * @param {HTMLElement} root
   * @param {object} deps
   *   transport, shell,
   *   getDuration(): seconds shown after the playhead time,
   *   actions: { open, save, undo, redo, search, setBpm(v), tempoHalf, tempoDouble, playPause, stop, welcome, tour, guide, settings },
   *   output: { get(): {mode, artnetIp, sacn}, set(patch), usb: UsbOutput or null, open(): "Real lights" },
   *   lasers: { possible, state(): 'none' | 'off' | 'on' | 'trouble', toggle(), open() }
   */
  constructor(root, { transport, shell, getDuration, actions, output, lasers }) {
    this.root = root;
    this.transport = transport;
    this.shell = shell;
    this.getDuration = getDuration;
    this.actions = actions;
    this.output = output;
    this.lasers = lasers;
    this._last = { time: '', dur: '', playing: null };

    const tabs = WORKSPACES.map((w) => `
      <button type="button" role="tab" data-tab="${w.id}" title="${esc(w.hint)} (${w.keys})">${icon(w.icon, 'sm')}${esc(w.label)}</button>`).join('');

    root.innerHTML = `
      <div class="tb-brand" title="Lightshow Studio">
        ${logoSvg({ id: 'tbmark', cls: 'tb-mark' })}
        <span class="tb-project" data-role="project">Untitled show</span>
        <span class="tb-dirty" data-role="dirty" hidden>Edited</span>
      </div>
      <span class="tb-div"></span>
      <div class="tb-group">
        <button type="button" class="btn ghost icon" data-act="open" title="Open a show (Ctrl+O)" aria-label="Open a show">${icon('open')}</button>
        <button type="button" class="btn ghost icon" data-act="save" title="Save the show (Ctrl+S)" aria-label="Save the show">${icon('save')}</button>
        <button type="button" class="btn ghost icon" data-act="undo" title="Undo (Ctrl+Z)" aria-label="Undo">${icon('undo')}</button>
        <button type="button" class="btn ghost icon" data-act="redo" title="Redo (Ctrl+Y)" aria-label="Redo">${icon('redo')}</button>
      </div>
      <div class="seg tb-tabs" role="tablist" aria-label="Workspace">${tabs}</div>
      <span class="tb-flex"></span>
      <div class="tb-transport">
        <button type="button" class="tb-play" data-act="play" title="Play / pause (Space)" aria-label="Play">${icon('play')}</button>
        <button type="button" class="btn ghost icon" data-act="stop" title="Stop and go back to the start" aria-label="Stop">${icon('stop', 'sm')}</button>
        <div class="tb-time" title="Playhead / show length"><b data-role="time">0:00.0</b><span data-role="dur">/ 0:00</span></div>
        <label class="tb-bpm" title="Tempo in beats per minute. Loading a song detects it.">
          <input type="number" min="20" max="300" step="0.01" data-role="bpm" aria-label="Tempo (BPM)" /> BPM
        </label>
        <div class="tb-tempo pro" role="group" aria-label="Halve or double the tempo">
          <button type="button" data-act="tempoHalf" title="Half tempo — the grid shows twice as many beats as you count">÷2</button>
          <button type="button" data-act="tempoDouble" title="Double tempo — you count twice as many beats as the grid shows">×2</button>
        </div>
      </div>
      <span class="tb-flex"></span>
      <div class="tb-las" data-role="lasers" hidden>
        <button type="button" data-act="lasers"><span class="dot"></span><span data-role="las-label"></span></button>
        <button type="button" data-act="laserSetup" title="Real lasers: which, and where they may shine" aria-label="Real lasers">${icon('chev-down', 'sm')}</button>
      </div>
      <div class="seg" role="group" aria-label="Interface detail">
        <button type="button" data-mode="simple" title="Simple: just the essentials">Simple</button>
        <button type="button" data-mode="pro" title="Pro: every control; advanced ones sit under 'More'">Pro</button>
      </div>
      <button type="button" class="tb-output" data-role="output" aria-haspopup="dialog" title="DMX output settings">
        <span class="dot"></span><span data-role="out-label">Art-Net</span><span class="ip" data-role="out-ip"></span>${icon('chev-down', 'sm')}
      </button>
      <button type="button" class="tb-search" data-act="search" title="Search every command (Ctrl+K)">${icon('search', 'sm')}<span class="lbl">Search</span><kbd>Ctrl K</kbd></button>
      <button type="button" class="btn ghost icon" data-act="settings" title="Settings: theme, start-up, updates (Ctrl+,)" aria-label="Settings">${icon('gear')}</button>
      <button type="button" class="btn ghost icon" data-role="help" title="Shortcuts and help (?)" aria-label="Help">${icon('help')}</button>`;

    this.$ = (s) => root.querySelector(s);
    this.bpmInput = this.$('[data-role="bpm"]');
    this.playBtn = this.$('[data-act="play"]');
    this.timeEl = this.$('[data-role="time"]');
    this.durEl = this.$('[data-role="dur"]');

    // (Tabs use data-tab, not data-ws: <body data-ws> is an ancestor of every
    // button, so closest('[data-ws]') would match the body for any click.)
    root.addEventListener('click', (e) => {
      const tab = e.target.closest('[data-tab]');
      if (tab) { shell.setWorkspace(tab.dataset.tab); return; }
      const mode = e.target.closest('[data-mode]');
      if (mode) { shell.setPro(mode.dataset.mode === 'pro'); return; }
      const act = e.target.closest('[data-act]')?.dataset.act;
      if (act === 'play') actions.playPause();
      else if (act === 'lasers') lasers.toggle();
      else if (act === 'laserSetup') lasers.open();
      else if (act === 'stop') actions.stop();
      else if (act && actions[act]) actions[act]();
    });
    this.bpmInput.addEventListener('change', () => {
      const v = parseFloat(this.bpmInput.value);
      if (Number.isFinite(v) && v >= 20 && v <= 300) actions.setBpm(v);
      this.syncBpm();
    });
    this.bpmInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') this.bpmInput.blur(); });

    this._buildOutputPopover();
    this._buildHelpPopover();

    transport.onChange(() => this._syncPlay());
    shell.onChange(() => this.syncShell());
    this.syncShell();
    this.syncBpm();
    this.syncOutput();
    this.syncLasers();
    this._syncPlay();
  }

  /** The switch for real lasers: there once one is connected. */
  syncLasers() {
    const s = this.lasers?.state() || 'none', box = this.$('[data-role="lasers"]'), b = this.$('[data-act="lasers"]'), on = s === 'on' || s === 'trouble';
    box.hidden = s === 'none';
    box.dataset.state = s;
    this.$('[data-role="las-label"]').textContent = on ? 'Lasers ON' : 'Lasers off';
    b.setAttribute('aria-pressed', String(on));
    b.title = on ? `The real lasers are on${s === 'trouble' ? ', but not all of them draw: the arrow shows why' : ''}. Click or Esc: off.` : 'Switch the real lasers on';
  }

  // ---------------------------------------------------------------- output
  _buildOutputPopover() {
    const box = document.createElement('div');
    box.innerHTML = `
      <h3>Output</h3>
      <label class="prop"><span class="name">Send Art-Net to</span><span class="ctl"><input type="text" data-out="ip" spellcheck="false" /></span></label>
      <div data-role="out-pro">
        <label class="prop"><span class="name">This app</span><span class="ctl"><select data-out="mode">
          <option value="internal">Plays the show (sends DMX)</option>
          <option value="external">Follows a console (previz)</option>
        </select></span></label>
        <label class="prop"><span class="name">sACN (E1.31)</span><span class="ctl"><input type="checkbox" class="switch" data-out="sacn" /><span class="muted small">also send multicast</span></span></label>
      </div>
      <p data-role="out-note"></p>
      <div class="rd-two"><button type="button" class="btn sm" data-out="lights">Real lights…</button>${this.lasers?.possible ? '<button type="button" class="btn sm" data-out="lasers">Real lasers…</button>' : ''}</div>`;
    this.outBox = box;
    const commitIp = () => {
      const ip = box.querySelector('[data-out="ip"]').value.trim() || '127.0.0.1';
      this.output.set({ artnetIp: ip });
      this.syncOutput();
    };
    box.querySelector('[data-out="ip"]').addEventListener('change', commitIp);
    box.querySelector('[data-out="ip"]').addEventListener('keydown', (e) => { if (e.key === 'Enter') commitIp(); });
    box.querySelector('[data-out="mode"]').addEventListener('change', (e) => { this.output.set({ mode: e.target.value }); this.syncOutput(); });
    box.querySelector('[data-out="sacn"]').addEventListener('change', (e) => { this.output.set({ sacn: e.target.checked }); this.syncOutput(); });
    box.querySelector('[data-out="lights"]').addEventListener('click', () => { this.outPop.close(); this.output.open(); });
    box.querySelector('[data-out="lasers"]')?.addEventListener('click', () => { this.outPop.close(); this.lasers.open(); });
    this.outPop = new Popover(this.$('[data-role="output"]'), box, { label: 'Output settings', onOpen: () => this.syncOutput() });
  }

  syncOutput() {
    const o = this.output.get();
    const pill = this.$('[data-role="output"]');
    const external = o.mode === 'external', { usb } = this.output, adapter = !external && usb?.link ? usb.state : null, near = o.artnetIp === '127.0.0.1';
    pill.classList.toggle('listening', external);
    pill.classList.toggle('lost', adapter === 'lost' || adapter === 'looking');
    // Simple does without this, unless a console is in charge (then the way back must be in sight) or real lights are connected
    pill.classList.toggle('pro', !external && !adapter);
    this.outBox.querySelector('[data-role="out-pro"]').classList.toggle('pro', !external);
    this.$('[data-role="out-label"]').textContent = external ? 'Following console' : adapter ? `USB adapter${near ? '' : ' + Art-Net'}` : (o.sacn ? 'Art-Net + sACN' : 'Art-Net');
    this.$('[data-role="out-ip"]').textContent = external ? 'universe 1' : adapter ? (adapter === 'on' ? '' : 'not connected') : o.artnetIp;
    pill.title = adapter ? `Real lights on a USB-DMX adapter${adapter === 'on' ? '' : `. ${usb.trouble}`} — click to change` : external
      ? 'Listening for a console on Art-Net universe 1 — click to change'
      : `Sending universe 1 at 40 Hz to ${o.artnetIp}${o.sacn ? ' (+ sACN)' : ''} — click to change`;
    const b = this.outBox;
    const ip = b.querySelector('[data-out="ip"]');
    if (document.activeElement !== ip) ip.value = o.artnetIp;
    b.querySelector('[data-out="mode"]').value = o.mode;
    b.querySelector('[data-out="sacn"]').checked = !!o.sacn;
    b.querySelector('[data-role="out-note"]').textContent = external
      ? 'Your console drives the 3D fixtures over Art-Net universe 1. The timeline is paused while following.'
      : '127.0.0.1 is this computer (to watch the output in QLC+, say); for a real rig the address of your Art-Net box, or x.x.x.255 for everything in the network. Windows Firewall must allow the app.';
  }

  // ------------------------------------------------------------------ help
  _buildHelpPopover() {
    const k = (keys, desc) => `<span class="k">${keys.split('+').map((x) => `<kbd>${esc(x)}</kbd>`).join('')}</span><span class="d">${esc(desc)}</span>`;
    const part = (title, rows) => `<section><h4>${title}</h4><div class="keys">${rows}</div></section>`;
    const box = document.createElement('div');
    box.className = 'help';
    box.innerHTML = `
      <div class="help-actions">
        <button type="button" class="btn primary" data-help="guide">${icon('book', 'sm')}User guide<kbd>F1</kbd></button>
        <button type="button" class="btn" data-help="tour">${icon('play', 'sm')}Take the tour</button>
        <button type="button" class="btn" data-help="welcome">${icon('logo', 'sm')}Start screen</button>
      </div>
      <h3>Shortcuts</h3>
      <div class="help-keys">
        ${part('Anywhere', k('Space', 'Play / pause') + k('F', 'Watch full screen') + k('Ctrl+K', 'Search every command')
    + k('Ctrl+Z', 'Undo') + k('Ctrl+Y', 'Redo') + k('Ctrl+S', 'Save the show') + k('Ctrl+O', 'Open a show') + k('Ctrl+,', 'Settings')
    + k('Ctrl+1', 'Build (2: Program, 3: Live)') + k('B', 'Blackout on / off') + (this.lasers?.possible ? k('Esc', 'Real lasers off, at any time') : ''))}
        ${part('Live', k('1', 'Jump to section 1 (… 9)') + k('←', 'Previous / next section (→)') + k('A', 'Auto on / off'))}
        ${part('Program', k('←', 'A beat back or on (→); Shift: a bar') + k('Ctrl+C', 'Copy the selected clips') + k('Ctrl+V', 'Paste at the playhead')
    + k('Ctrl+D', 'Duplicate') + k('S', 'Split at the playhead') + k('L', 'Loop the selection or section') + k('M', 'Add a marker at the playhead') + k('Ctrl+wheel', 'Zoom the timeline'))}
        ${part('3D view', k('V', 'Select tool') + k('X', 'Move tool') + k('C', 'Rotate tool') + k('Del', 'Delete what is selected') + k('Esc', 'Deselect')
    + '<span class="k muted small">Left-drag</span><span class="d">Look around</span><span class="k muted small">Right-drag</span><span class="d">Move sideways</span><span class="k muted small">Scroll</span><span class="d">Closer, further</span>')}
      </div>`;
    box.addEventListener('click', (e) => {
      const a = e.target.closest('[data-help]')?.dataset.help;
      if (!a) return;
      this.helpPop.close();
      this.actions[a]?.();
    });
    this.helpPop = new Popover(this.$('[data-role="help"]'), box, { label: 'Shortcuts' });
  }

  openHelp() { this.helpPop.open(); }
  openOutput() { this.outPop.open(); }

  // ------------------------------------------------------------- sync bits
  syncShell() {
    for (const b of this.root.querySelectorAll('[data-tab]')) b.setAttribute('aria-selected', String(b.dataset.tab === this.shell.workspace));
    for (const b of this.root.querySelectorAll('[data-mode]')) b.setAttribute('aria-pressed', String((b.dataset.mode === 'pro') === this.shell.pro));
  }

  syncBpm() {
    if (document.activeElement !== this.bpmInput) this.bpmInput.value = Math.round(this.transport.bpm * 100) / 100;
  }

  setProject(name) {
    const el = this.$('[data-role="project"]');
    el.textContent = name || 'Untitled show';
    el.title = name || 'Untitled show';
  }

  setDirty(dirty) { this.$('[data-role="dirty"]').hidden = !dirty; }

  setHistory(canUndo, canRedo) {
    this.$('[data-act="undo"]').classList.toggle('dim', !canUndo);
    this.$('[data-act="redo"]').classList.toggle('dim', !canRedo);
  }

  _syncPlay() {
    const playing = this.transport.playing;
    if (playing === this._last.playing) return;
    this._last.playing = playing;
    this.playBtn.innerHTML = icon(playing ? 'pause' : 'play');
    this.playBtn.setAttribute('aria-label', playing ? 'Pause' : 'Play');
  }

  /** Per-frame: the clock readout (only touches the DOM when text changes). */
  frame() {
    const t = fmtTime(this.transport.time);
    if (t !== this._last.time) { this.timeEl.textContent = t; this._last.time = t; }
    const d = `/ ${fmtTime(this.getDuration(), false)}`;
    if (d !== this._last.dur) { this.durEl.textContent = d; this._last.dur = d; }
    this._syncPlay();
  }
}
