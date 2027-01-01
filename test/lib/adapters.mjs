// Made-up USB-DMX adapters for the tests: serial ports as the browser's Web Serial has
// them, that understand what real ones do. A "Pro" answers questions and repeats what it is
// given; an "Open" one is a bare wire, and listens to itself the way a light would: a pause,
// then a 0, then the values, 44 µs each.

const sleep = (ms) => new Promise((r) => { setTimeout(r, ms); });

class Port {
  constructor() { this.opened = null; this.signals = {}; this.closed = 0; this.lost = false; this._w = null; this._r = null; }

  async open(o) { if (this.busy) throw new DOMException('Failed to open serial port.', 'NetworkError'); if (this.opened) throw new DOMException('already open', 'InvalidStateError'); this.opened = o; }

  async close() { if (this._w?.locked || this._r?.locked) throw new TypeError('locked'); this.opened = null; this.closed++; }

  async setSignals(s) { this._check(); Object.assign(this.signals, s); this.signal?.(s); }

  _check() { if (this.lost || !this.opened) throw new DOMException('The device has been lost.', 'NetworkError'); }

  get readable() {
    if (!this.opened || this.lost) return null;
    return (this._r ??= new ReadableStream({ start: (c) => { this.answer = (b) => { try { c.enqueue(Uint8Array.from(b)); } catch { /* nobody listens any more */ } }; }, cancel: () => { this._r = null; this.answer = null; } }));
  }

  get writable() {
    if (!this.opened || this.lost) return null;
    return (this._w ??= new WritableStream({ write: async (b) => { this._check(); await this.take(new Uint8Array(b)); }, close: async () => { this._w = null; await this.drain?.(); } }));
  }

  unplug() { this.lost = true; }
}

/** A Pro: version [low, high]. .values is what its lights have now. */
export function proAdapter({ version = [44, 1], chatter = false } = {}) {
  const p = new Port(), wrong = [];
  let buf = [];
  p.values = null; p.packets = 0; p.wrong = wrong;
  p.take = async (bytes) => {
    buf.push(...bytes);
    while (buf.length >= 5) {
      if (buf[0] !== 0x7e) { wrong.push('no start'); buf.shift(); continue; }
      const n = buf[2] | (buf[3] << 8);
      if (buf.length < n + 5) return;
      if (buf[n + 4] !== 0xe7) wrong.push('no end');
      const label = buf[1], data = buf.slice(4, n + 4);
      buf = buf.slice(n + 5);
      if (label === 3) { if (chatter) p.answer?.([1, 2, 0x7e, 5, 4, 0, 9]); setTimeout(() => { const a = [0x7e, 3, 5, 0, ...version, 9, 1, 40, 0xe7]; p.answer?.(a.slice(0, 4)); p.answer?.(a.slice(4)); }, 20); } else if (label === 6) { if (n < 25 || n > 513) wrong.push(`${n} values`); if (data[0] !== 0) wrong.push('no start code'); p.values = Uint8Array.from(data.slice(1)); p.packets++; } else wrong.push(`message ${label}`);
    }
  };
  return p;
}

/** An Open one. slow: ms more before Windows passes things on. .values: what a light on the wire has understood. */
export function openAdapter({ echo = false, slow = 0 } = {}) {
  const p = new Port();
  p.values = null; p.rounds = 0; p.wrong = [];
  let pause = 0, until = 0, got = null;
  p.signal = (s) => {
    const t = performance.now();
    if (s.break === true) { if (t < until - 0.5) p.wrong.push(`a pause ${(until - t).toFixed(1)} ms too early`); if (got && got.length !== 513) p.wrong.push(`${got.length} values`); pause = t; got = null; }
    if (s.break === false && pause) { if (t - pause < 0.088) p.wrong.push('pause too short'); got = []; }
  };
  p.take = async (bytes) => {
    if (echo) p.answer?.(bytes);
    if (!pause) return; // (our question at the start: a light waits for a pause)
    if (slow) await sleep(slow);
    if (!got) { p.wrong.push('values without a pause'); return; }
    got.push(...bytes);
    until = performance.now() + bytes.length * 0.044;
    if (got.length === 513) { if (got[0] !== 0) p.wrong.push('no start code'); p.values = Uint8Array.from(got.slice(1)); p.rounds++; }
  };
  p.drain = async () => { const left = until - performance.now() - 11; if (left > 0) await sleep(left); }; // (Windows is content when the rest is in the chip: 256 bytes)
  return p;
}
