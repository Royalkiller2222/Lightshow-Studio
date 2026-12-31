// Watching the show: the 3D view alone, over the whole screen, for a projector
// or a second monitor. Every panel goes away; the keys keep working (Space, the
// section keys, blackout…). A line at the bottom says how to get out, and it and
// the mouse pointer disappear while the mouse rests.

const REST = 2500; // ms without moving the mouse until they go

export class Stage {
  /** workspace(): which one it is started from (the section keys belong to Live). */
  constructor(workspace) {
    this.hint = document.createElement('div');
    this.hint.className = 'stage-hint';
    document.getElementById('center').appendChild(this.hint);
    document.addEventListener('fullscreenchange', () => {
      document.body.classList.toggle('stage', this.on);
      this.hint.innerHTML = `<kbd>F</kbd> or <kbd>Esc</kbd> back · <kbd>Space</kbd> play / pause${workspace() === 'live' ? ' · <kbd>1</kbd>–<kbd>9</kbd> sections' : ''} · <kbd>B</kbd> blackout`;
      this._awake();
      window.dispatchEvent(new Event('resize'));
    });
    window.addEventListener('pointermove', () => { if (this.on) this._awake(); });
  }

  get on() { return !!document.fullscreenElement; }

  _awake() {
    document.body.classList.remove('stage-rest');
    clearTimeout(this._timer);
    if (this.on) this._timer = setTimeout(() => document.body.classList.add('stage-rest'), REST);
  }

  toggle() {
    if (this.on) document.exitFullscreen?.();
    else document.documentElement.requestFullscreen?.().catch(() => {});
  }
}
