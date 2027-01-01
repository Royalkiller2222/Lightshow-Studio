// DMX out of a USB adapter: the usual way to real lights at home. Two kinds are common,
// and from the outside they look the same:
//
// "Pro" (Enttec DMX USB Pro, DMXking ultraDMX and others that speak its language) has a
//   processor. It is sent the 512 values when they change and repeats them by itself.
// "Open" (Enttec Open DMX USB and most cheap cables) is nothing but a serial port. The PC
//   makes the signal, with the pause in front of every round, about 30 times a second.
//
// So the adapter is asked who it is: only a Pro answers. All this goes through the Web
// Serial of the app's own browser: no native module. It runs in a worker
// (usb-dmx-worker.js), away from the drawing. `port` is a SerialPort; the tests have
// made-up ones (test/lib/adapters.mjs).

const SIZE = 512;
const ROUND = 23;  // ms all 513 values take on the wire (44 µs each)
const LEFT = 12;   // ms: what may still sit in the adapter when Windows says everything is out
const ASK = 3, SEND = 6; // a Pro's messages: "how are you set up?", "play these values"

/** At least so long: on a busy PC a timer can also come too early, and a pause too short is none for a light. */
const sleep = async (ms) => { const t = performance.now(); do await new Promise((r) => { setTimeout(r, ms); }); while (performance.now() - t < ms * 0.95); };
const within = (p, ms) => Promise.race([p, sleep(ms).then(() => { throw new Error('stuck'); })]);

/** A message the way a Pro wants it. */
export function message(label, data) {
  const b = new Uint8Array(data.length + 5);
  b.set([0x7e, label, data.length & 255, data.length >> 8]);
  b.set(data, 4);
  b[b.length - 1] = 0xe7;
  return b;
}

/** What comes back, cut into messages: [{ label, data }]. Whatever is none is skipped. */
export class Messages {
  constructor() { this.rest = []; }

  push(bytes) {
    const out = [], b = this.rest;
    for (const x of bytes) b.push(x);
    for (;;) {
      const at = b.indexOf(0x7e);
      b.splice(0, at < 0 ? b.length : at);
      if (b.length < 5) return out;
      const n = b[2] | (b[3] << 8);
      if (n <= 600 && b.length < n + 5) return out;
      if (n > 600 || b[n + 4] !== 0xe7) { b.shift(); continue; }
      out.push({ label: b[1], data: b.slice(4, n + 4) });
      b.splice(0, n + 5);
    }
  }
}

export class UsbDmx {
  /** tell(): its state has changed: 'looking' | 'on' | 'lost', note says why. */
  constructor(port, tell = () => {}) {
    this.port = port;
    this.tell = tell;
    this.alive = true;
    this.kind = null;     // 'pro' | 'open'
    this.version = '';    // a Pro's firmware
    this.state = 'looking';
    this.note = '';
    this.data = new Uint8Array(SIZE);
    this.no = 1;          // these values are number…
    this.out = 0;         // …and this one the lights have
  }

  say(state, note = '') { if (state !== this.state || note !== this.note) { this.state = state; this.note = note; this.tell(); } }

  async open() {
    try {
      await this.port.open({ baudRate: 250000, dataBits: 8, stopBits: 2, parity: 'none', flowControl: 'none', bufferSize: 4096 });
    } catch { this.alive = false; this.say('lost', 'It can\'t be opened. Is another program using it?'); return false; }
    try {
      await this.port.setSignals({ dataTerminalReady: true, requestToSend: false }); // ("request to send" holds back the sender of some Open ones)
      const who = await this._who();
      this.kind = who ? 'pro' : 'open';
      if (who) this.version = `${who[1]}.${who[0]}`;
      this.running = (who ? this._pro() : this._open()).catch((e) => this.gone(e.message === 'stuck' ? 'It takes nothing any more. Unplug it and plug it in again.' : undefined));
      return true;
    } catch { this.gone(); return false; }
  }

  /** What a Pro says about itself; null when nobody answers. */
  async _who() {
    const heard = new Messages(), reader = this.port.readable.getReader();
    let who = null;
    const listening = (async () => {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) return;
        for (const m of heard.push(value)) if (m.label === ASK && m.data.length >= 5) who = m.data; // (an Open one that hears itself gives back the question: shorter)
      }
    })().catch(() => {});
    for (let i = 0; i < 2 && !who; i++) {
      await this._write(message(ASK, [0, 0]));
      for (const t = performance.now(); performance.now() - t < 250 && !who;) await sleep(10);
    }
    await reader.cancel().catch(() => {});
    await listening;
    reader.releaseLock();
    return who;
  }

  /** whole: come back when it is out of the PC. */
  async _write(bytes, whole = false) {
    const w = this.port.writable.getWriter();
    try { await within(whole ? w.write(bytes).then(() => w.close()) : w.write(bytes), 1500); } finally { w.releaseLock(); }
  }

  async _pro() {
    let last = -Infinity;
    while (this.alive) {
      const t = performance.now(), no = this.no;
      if (no !== this.out || t - last > 1000) { // (now and then all the same: that is how we notice it is gone)
        await this._write(message(SEND, [0, ...this.data]));
        this.out = no; last = t;
        this.say('on');
      }
      await sleep(Math.max(2, 25 - (performance.now() - t)));
    }
  }

  async _open() {
    while (this.alive) {
      const no = this.no, round = new Uint8Array(SIZE + 1); // (the 0 in front says: values for lights)
      round.set(this.data, 1);
      await this.port.setSignals({ break: true });
      await sleep(1);
      await this.port.setSignals({ break: false });
      const t = performance.now();
      await this._write(round, true);
      await sleep(Math.max(LEFT, ROUND + 3 - (performance.now() - t))); // the next pause must not cut into this round
      this.out = no;
      this.say('on');
    }
  }

  /** The newest values (512). */
  put(data) {
    if (this.data.every((v, i) => v === data[i])) return;
    this.data.set(data);
    this.no++;
  }

  /** All off; done when the lights have it. */
  async dark() {
    this.put(new Uint8Array(SIZE));
    for (const t = performance.now(), no = this.no; this.alive && this.out < no && performance.now() - t < 300;) await sleep(4);
  }

  gone(note = 'It has been unplugged.') {
    if (!this.alive) return;
    this.alive = false;
    this.say('lost', note);
    this.port.close().catch(() => {});
  }

  /** Dark, and let go of it. */
  async close() {
    if (!this.alive) return;
    if (this.kind) await this.dark();
    this.alive = false;
    await this.running;
    await this.port.close().catch(() => {});
  }
}
