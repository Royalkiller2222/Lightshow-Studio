// A USB-DMX adapter as the page sees it: which are plugged in, the one in use, and one
// universe on its way to it. The work is done on a thread of its own (usb-dmx-worker.js),
// which starts when somebody looks for adapters or one was in use the last time.

export class UsbOutput {
  static get possible() { return typeof navigator !== 'undefined' && 'serial' in navigator && !!window.dmxBridge; } // (which ports the page may open, the app says: main.js)

  constructor(store) {
    this.store = store;
    this.list = [];       // plugged in: [{ id, name }]
    this.now = null;      // how the one in use is: { id, state, note, kind, version }
    this.listeners = new Set();
    const link = store.get('output.usb', null);
    this.link = link && typeof link.id === 'string' ? { id: link.id, name: String(link.name || 'USB adapter') } : null;
    const u = store.get('output.usbUniverse', 1);
    this.universe = Number.isInteger(u) && u > 0 ? u : 1;
    if (this.link) this._send({ use: this.link.id });
  }

  onChange(fn) { this.listeners.add(fn); }

  _send(m) {
    if (!this.worker) {
      this.worker = new Worker(new URL('./usb-dmx-worker.js', import.meta.url), { type: 'module' });
      this.worker.onmessage = ({ data: d }) => {
        if (d.dark) { this._dark?.(); return; }
        Object.assign(this, { list: d.list, now: d.now });
        for (const fn of this.listeners) fn();
      };
      this.worker.onerror = (e) => { e.preventDefault(); console.warn('USB-DMX:', e.message); };
    }
    this.worker.postMessage(m);
  }

  /** Keep looking for adapters (while the window for it is open). */
  look(on) {
    clearInterval(this._again);
    if (!on) return;
    this._send({ look: true });
    this._again = setInterval(() => this._send({ look: true }), 2000);
  }

  /** Use this one ({ id, name }; null: none). */
  use(link) {
    this.link = link && { id: link.id, name: link.name };
    this.now = null;
    this.store.set('output.usb', this.link);
    this._send({ use: this.link?.id ?? null });
    for (const fn of this.listeners) fn();
  }

  setUniverse(n) { this.universe = n; this.store.set('output.usbUniverse', n); for (const fn of this.listeners) fn(); }

  /** The values of its universe. */
  send(data) { if (this.link) this._send({ data: new Uint8Array(data) }); }

  /** The lights off: answers when they are (or after a moment, if nobody says so). */
  dark() {
    if (!this.link || !this.worker) return Promise.resolve();
    return new Promise((r) => { this._dark = r; setTimeout(r, 400); this._send({ dark: true }); });
  }

  /** 'none' | 'looking' | 'on' | 'lost' */
  get state() { return this.link ? this.now?.state || 'looking' : 'none'; }

  /** …and why it isn't 'on'. */
  get trouble() { return this.now?.note || (this.list.some((a) => a.id === this.link?.id) ? 'One moment…' : 'It isn\'t plugged in.'); }
}
