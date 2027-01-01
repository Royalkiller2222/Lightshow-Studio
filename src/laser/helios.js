// A Helios laser interface on USB (by Gitle Mikkelsen; github.com/Grix/helios_dac).
//
// It takes short pieces of points ("frames" of up to 4095) and has room for two: while it
// plays one, the next can be sent. We cut our endless row of points (stream.js) into pieces
// of about 30 ms and ask it to play each only once: with no more coming, it goes dark by
// itself, whatever became of us.
//
// It talks through WebUSB, which the app's own browser brings along, so there is no driver
// or native module to install. Runs in a worker (usb-worker.js), away from the drawing.
// `device` is a USBDevice; the tests use a made-up one.

const VENDOR = 0x1209, PRODUCT = 0xe500;
const FRAMES = 2, SAY = 6, HEAR = 3;  // endpoints: points out, commands out, answers in
const STOP = 1, SHUTTER = 2, STATUS = 3, FIRMWARE = 4, NAME = 5, VERSION = 7;
const PIECE = 30;      // ms in one piece
const MOST = 4000;     // points in one piece
const ONCE = 2;        // flag: play it once, don't repeat it
const P = 5;

const sleep = (ms) => new Promise((r) => { setTimeout(r, ms); });
export const isHelios = (d) => d.vendorId === VENDOR && d.productId === PRODUCT;

/** A piece of points (x y r g b …, whole numbers as scan.js packs them) the way it wants them: 7 bytes each, then speed, count and flags. */
export function heliosFrame(pts, kpps) {
  let n = pts.length / P, pps = Math.round(kpps * 1000);
  if (n >= 45 && (n - 45) % 64 === 0) { n--; pps = Math.round((pps * n) / (n + 1)); } // (transfers of just this length get stuck in it)
  const b = new Uint8Array(n * 7 + 5);
  let o = 0;
  for (let i = 0, a = 0; i < n; i++, a += P, o += 7) {
    const x = 2048 + (pts[a] >> 4), y = 2048 + (pts[a + 1] >> 4), r = pts[a + 2] >> 7, g = pts[a + 3] >> 7, c = pts[a + 4] >> 7;
    b[o] = x >> 4; b[o + 1] = ((x & 15) << 4) | (y >> 8); b[o + 2] = y & 255;
    b[o + 3] = r; b[o + 4] = g; b[o + 5] = c; b[o + 6] = Math.max(r, g, c);
  }
  b[o] = pps & 255; b[o + 1] = pps >> 8; b[o + 2] = n & 255; b[o + 3] = n >> 8; b[o + 4] = ONCE;
  return b;
}

export class Helios {
  /** stream: the row of points it plays (PointStream); say(state, note): how it is (see laser-io.js). */
  constructor(device, stream, say = () => {}) {
    this.device = device;
    this.stream = stream;
    this.tell = say;
    this.armed = false;
    this.alive = true;
    this.drops = 0;
    this._waiting = new Map(); // what an answer begins with -> who waits for it
  }

  say(state, note = '') { if (state !== this.state || note !== this.note) { this.state = state; this.note = note; this.tell(state, note); } }

  async open() {
    try {
      const d = this.device;
      await d.open();
      if (!d.configuration) await d.selectConfiguration(1);
      await d.claimInterface(0);
      await d.selectAlternateInterface(0, 1);
      this._listen();
      await sleep(100);
      for (let i = 0; i < 3 && !this.firmware; i++) { const a = await this.ask(FIRMWARE); if (a?.length >= 5) this.firmware = a[1] | (a[2] << 8) | (a[3] << 16); }
      if (!this.firmware) throw new Error('no answer');
      await this.command(VERSION, 6);
      const name = await this.ask(NAME);
      if (name) this.name = String.fromCharCode(...name.slice(1)).replace(/\0.*$/s, '').trim();
      this.say('ready');
      this._run();
      return true;
    } catch (e) {
      this.say('lost', /access|claim|denied/i.test(e.message) ? 'Another program is using it.' : 'It doesn\'t answer. Unplug it and plug it in again.');
      return false;
    }
  }

  /** Its answers come whenever they come: each goes to who asked. */
  async _listen() {
    while (this.alive) {
      let a;
      try { a = await this.device.transferIn(HEAR, 32); } catch { if (this.alive) this.gone(); return; }
      if (!a.data?.byteLength) continue;
      const b = new Uint8Array(a.data.buffer, a.data.byteOffset, a.data.byteLength), who = this._waiting.get(b[0]);
      if (who) { this._waiting.delete(b[0]); who([...b]); }
    }
  }

  command(...bytes) { return this.device.transferOut(SAY, Uint8Array.from(bytes)); }

  /** A question, and its answer (its bytes; null when none comes). */
  ask(what) {
    return new Promise((done) => {
      const t = setTimeout(() => { this._waiting.delete(what | 0x80); done(null); }, 60);
      this._waiting.set(what | 0x80, (b) => { clearTimeout(t); done(b); });
      this.command(what, 0).catch(() => { clearTimeout(t); done(null); });
    });
  }

  gone() { if (!this.alive) return; this.alive = false; this.say('lost', 'It has been unplugged.'); }

  /** Feed it, as long as it is there. */
  async _run() {
    let quiet = 0;
    while (this.alive) {
      if (!this.armed) { await sleep(20); continue; }
      const a = await this.ask(STATUS);
      if (!this.alive) return;
      if (!a) { if (++quiet > 20) { this.say('lost', 'It doesn\'t answer.'); await sleep(200); } continue; }
      quiet = 0;
      if (!this.armed) continue;
      if (!a[1]) { await sleep(2); continue; } // (it still has two of them)
      const n = Math.min(MOST, Math.round(this.stream.kpps * PIECE));
      try { await this.device.transferOut(FRAMES, heliosFrame(this.stream.read(n, performance.now()), this.stream.kpps)); this.say('on'); } catch { this.gone(); return; }
      await sleep(4);
    }
  }

  async arm(on) {
    if (on === this.armed) return;
    if (on) this.stream.begin(performance.now()); else this.stream.stop();
    this.armed = on;
    try { await this.command(SHUTTER, on ? 1 : 0); if (!on) await this.command(STOP, 0); } catch { this.gone(); }
    if (!on && this.alive) this.say('ready');
  }

  async close() {
    await this.arm(false);
    this.alive = false;
    try { await this.device.close(); } catch { /* it has gone */ }
  }
}
