// Keeps the 3D view smooth on a slower computer. When frames take too long, the
// view is drawn with fewer pixels and stretched, one step at a time, until they
// don't. If a step brings nothing, the pixels weren't what took so long: then it
// goes back, and only tries again much later (a show has light and heavy parts, so
// it may have judged by the wrong one). Settings can also fix it at full or at light.
//
// Pure: it is told how long each frame took and says how sharp to draw.

const STEPS = [1, 0.8, 0.65, 0.5]; // the share of the pixels across that is drawn
const SLOW = 1000 / 42;            // ms a frame: slower than this looks jerky
const LOOK = 1000;                 // ms of frames in one look at it
const BUSY = 250;                  // ms: a gap this long is the app doing something else (or a hidden window)
const REST = 30000;                // ms until it tries again after a step that brought nothing (then twice as long…)

export const SHARPNESS = [
  { key: 'auto', label: 'Automatic', hint: 'Sharp, unless this computer can\'t keep up: then a little softer, so it stays smooth' },
  { key: 'full', label: 'Full', hint: 'Always every pixel' },
  { key: 'light', label: 'Light', hint: 'Always softer: saves power and heat' },
];

export class Sharpness {
  constructor(mode = 'auto') { this.set(mode); }

  /** The share of the pixels to draw, across and down. */
  get scale() { return STEPS[this._step]; }

  set(mode) {
    this.mode = SHARPNESS.some((m) => m.key === mode) ? mode : 'auto';
    this._step = this.mode === 'light' ? 2 : 0;
    this._before = 0;  // ms a frame took before the last step (0 = it has been judged)
    this._slow = 0;    // slow looks in a row
    this._rest = 0;    // ms to leave it alone
    this._pause = REST;
    this._start();
  }

  /** The view has another size now: what was too slow before may not be. */
  reset() { this.set(this.mode); }

  _start() { this._sum = 0; this._n = 0; }

  /** One frame took `ms`. True when `scale` has changed. */
  frame(ms) {
    if (this.mode !== 'auto') return false;
    if (ms > BUSY) { this._start(); return false; }
    if (this._rest > 0) { this._rest -= ms; return false; }
    this._sum += ms;
    this._n++;
    if (this._sum < LOOK) return false;
    const mean = this._sum / this._n;
    this._start();
    if (mean <= SLOW) { this._slow = this._before = 0; return false; }
    // Two slow looks in a row, and the second is the measure: the first may be half
    // a quiet moment, or hold the hiccup of a change of size.
    if (++this._slow < 2) return false;
    this._slow = 0;
    if (this._before && mean > this._before * 0.9) { // the last step brought nothing
      this._step--;
      this._before = 0;
      this._rest = this._pause;
      this._pause *= 2;
      return true;
    }
    this._before = 0;
    if (this._step === STEPS.length - 1) return false;
    this._before = mean;
    this._step++;
    return true;
  }
}
