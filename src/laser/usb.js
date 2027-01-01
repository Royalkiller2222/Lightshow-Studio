// Laser interfaces on USB, as RealLasers.js wants them: the same few calls the main
// process answers for the network (preload.js laserBridge). The work is done on a thread of
// its own (usb-worker.js), which starts when somebody looks for lasers or one is in use.

export class UsbLasers {
  static get possible() { return typeof navigator !== 'undefined' && 'usb' in navigator && !!window.laserBridge; } // (the app says which devices the page may open: main.js)

  constructor() { this.worker = null; this.hear = () => {}; }

  _send(m, pass = []) {
    if (!this.worker) {
      this.worker = new Worker(new URL('./usb-worker.js', import.meta.url), { type: 'module' });
      this.worker.onmessage = (e) => this.hear(e.data);
      this.worker.onerror = (e) => { e.preventDefault(); console.warn('USB lasers:', e.message); };
    }
    this.worker.postMessage(m, pass);
  }

  onState(fn) { this.hear = fn; }
  look(on) { clearInterval(this._again); if (!on) return; this._send({ look: true }); this._again = setInterval(() => this._send({ look: true }), 2000); }
  use(links) { if (links.length || this.worker) this._send({ use: links }); }
  arm(on) { if (this.worker) this._send({ arm: on }); }
  pictures(list) { this._send({ pictures: list }, list.map((p) => p.pts.buffer)); }
}
