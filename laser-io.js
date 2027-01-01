// Real lasers on the network, for the Electron main process: finds their interfaces and
// keeps them fed with points.
//
// What a laser draws is worked out in the window (src/laser/scan.js) and arrives here as
// pictures; src/laser/stream.js makes an endless row of points of them and is the last
// to check what may shine where. This file only speaks the three languages:
//
//   ether — Ether Dream: one TCP connection, points into a buffer, every command answered
//           (ether-dream.com/protocol.html)
//   idn   — the ILDA Digital Network, which several makers build in: whole pictures over
//           UDP; the projector repeats the last one and goes dark when it hears nothing
//           for a second (ILDA IDN-Hello draft 2022-03, IDN-Stream rev. 002)
//   cube  — LaserCube: points over UDP into a buffer that reports how full it is
//           (Wicked Lasers, UDP DAC Streaming Protocol v1.0)
//
// Nothing shines before arm(true). Pure Node (net, dgram): no native modules, and the
// tests run it against made-up projectors (test/lib/lasers.mjs).

'use strict';

const dgram = require('dgram');
const net = require('net');
const os = require('os');

const PORTS = { etherUdp: 7654, etherTcp: 7765, idn: 7255, cubeCmd: 45457, cubeData: 45458 };
const AHEAD = 50;        // ms of points a projector's buffer holds: what a busy PC may take to come back
const TICK = 6;          // ms between two looks at the buffers
const FORGET = 7000;     // ms after which an interface that isn't heard any more leaves the list
const P = 5;             // x y r g b in a point (scan.js)

const hex = (b) => Buffer.from(b).toString('hex').toUpperCase();
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const quiet = (fn) => { try { fn(); } catch { /* the socket has gone */ } };

/** The addresses that reach everybody on each of this PC's networks. */
function everybody() {
  const out = new Set(['255.255.255.255']);
  for (const list of Object.values(os.networkInterfaces())) {
    for (const a of list || []) {
      if (a.family !== 'IPv4' || a.internal) continue;
      const ip = a.address.split('.').map(Number), mask = a.netmask.split('.').map(Number);
      out.add(ip.map((v, i) => (v & mask[i]) | (~mask[i] & 255)).join('.'));
    }
  }
  return [...out];
}

// ------------------------------------------------------------ one real laser
/**
 * state: 'looking' (no answer yet), 'ready' (there, dark), 'on' (drawing), 'lost' (it
 * was there), 'fault' (it says no: note tells why).
 */
class Device {
  constructor(io, info, set) {
    this.io = io;
    this.info = info;
    this.stream = new io.PointStream();
    this.state = 'looking';
    this.note = '';
    this.drops = 0; // times its buffer ran dry
    this.armed = false;
    this.set(set);
  }

  /** set: { kpps, delay, half, level, guard } (stream.js); max: thousand points a second it can do. */
  set(set) {
    this.kpps = clamp(set.kpps || 30, 1, this.max || 100);
    this.stream.set({ ...set, kpps: this.kpps });
  }

  say(state, note = '') {
    if (state === this.state && note === this.note) return;
    this.state = state; this.note = note;
    this.io.changed();
  }

  picture(pts, now) { this.stream.put(pts, now); }
  arm(on, now) { this.armed = on; if (on) this.stream.begin(now); else this.stream.stop(); }
}

// --------------------------------------------------------------- Ether Dream
const ETHER_POINT = 18, ETHER_ANSWER = 22;
class EtherDream extends Device {
  constructor(io, info, set) {
    super(io, info, set);
    this.size = Math.max(200, (info.buffer || 1800) - 20);
    this.phase = 'closed'; // closed → hello → idle → (prepare) filling → running
    this.asked = [];       // the commands it hasn't answered yet, oldest first
    this.open();
  }

  set(set) { this.max = this.info.max || 100; super.set(set); }

  open() {
    if (this.done) return;
    clearTimeout(this.again);
    this.phase = 'hello';
    this.asked = ['?']; // (it says hello as if it had been asked how it is)
    this.got = Buffer.alloc(0);
    const s = this.sock = net.connect({ host: this.info.address, port: this.info.port || this.io.ports.etherTcp });
    s.setNoDelay(true);
    s.setTimeout(3000, () => s.destroy());
    s.on('data', (b) => { this.got = this.got.length ? Buffer.concat([this.got, b]) : b; while (this.got.length >= ETHER_ANSWER && this.phase !== 'closed') { const a = this.got.subarray(0, ETHER_ANSWER); this.got = this.got.subarray(ETHER_ANSWER); this.answer(a); } });
    s.on('error', () => { /* 'close' follows */ });
    s.on('close', () => {
      if (s !== this.sock) return;
      this.phase = 'closed';
      if (this.done) return;
      this.say(this.state === 'looking' ? 'looking' : 'lost', 'It doesn\'t answer. Is another program using it?');
      this.again = setTimeout(() => this.open(), 1500);
    });
  }

  send(cmd, body = null) {
    if (this.phase === 'closed' || !this.sock.writable) return;
    this.asked.push(cmd);
    this.sock.write(body ? Buffer.concat([Buffer.from(cmd, 'latin1'), body]) : Buffer.from(cmd, 'latin1'));
  }

  /** Its answer to the oldest command: taken or not, and how it is. */
  answer(a) {
    const yes = a[0] === 0x61, cmd = String.fromCharCode(a[1]), asked = this.asked.shift();
    if (asked === undefined || (cmd !== asked && yes)) { this.sock.destroy(); return; } // (out of step: start over)
    const now = this.io.now(), engine = a[3], playing = a[4], flags = a.readUInt16LE(6);
    this.full = a.readUInt16LE(12); this.fullAt = now;
    if (engine === 3 || a[0] === 0x21) {
      this.say('fault', flags & 0x18 ? 'It is too hot.' : 'Its emergency stop is on.');
      this.phase = 'idle';
      if (asked !== 'c') this.clear = now + (asked === '?' ? 0 : 500);
      return;
    }
    if (this.phase === 'hello') { this.phase = 'idle'; if (playing) this.send('s'); }
    if (!this.armed) { this.say('ready'); return; }
    if (asked === 'p') { this.phase = yes ? 'filling' : 'idle'; return; }
    if (asked === 'b') { if (yes) { this.phase = 'running'; this.say('on'); } else this.phase = 'idle'; return; }
    if (asked === 'd') {
      if (a[0] === 0x46) this.full = this.size; // (no room: what was sent is lost)
      else if (!yes || (this.phase === 'running' && playing !== 2)) { if (this.phase === 'running') this.drops++; this.phase = 'idle'; } // (it ran dry and stopped)
    }
  }

  /** How many points it still has now. */
  left(now) { return this.phase === 'running' ? Math.max(0, this.full - (now - this.fullAt) * this.kpps) : this.full || 0; }

  pump(now) {
    if (this.phase === 'closed' || this.phase === 'hello') return;
    if (this.state === 'fault') { if (now >= (this.clear || 0) && !this.asked.length) { this.clear = now + 1000; this.send('c'); this.state = 'looking'; } return; }
    if (!this.armed) { if (!this.asked.length && now - (this.pinged || 0) > 1000) { this.pinged = now; this.send('?'); } return; }
    if (this.phase === 'idle') {
      if (this.asked.length) return;
      this.send('p'); this.phase = 'preparing'; this.full = 0;
      return;
    }
    if (this.phase !== 'filling' && this.phase !== 'running') return;
    const want = Math.min(this.size, Math.round(AHEAD * this.kpps));
    const sent = this.asked.filter((c) => c === 'd').length;
    const room = Math.floor(want - this.left(now));
    if (sent < 2 && room >= (this.phase === 'running' ? 60 : 1)) {
      const n = Math.min(room, 1000), body = Buffer.alloc(2 + n * ETHER_POINT), pts = this.stream.read(n, now);
      body.writeUInt16LE(n, 0);
      for (let i = 0, a = 0, o = 2; i < n; i++, a += P, o += ETHER_POINT) {
        const r = pts[a + 2] * 2, g = pts[a + 3] * 2, b = pts[a + 4] * 2;
        body.writeInt16LE(pts[a], o + 2); body.writeInt16LE(pts[a + 1], o + 4);
        body.writeUInt16LE(r, o + 6); body.writeUInt16LE(g, o + 8); body.writeUInt16LE(b, o + 10); body.writeUInt16LE(Math.max(r, g, b), o + 12);
      }
      this.send('d', body);
      this.full = this.left(now) + n; this.fullAt = now;
    }
    if (this.phase === 'filling' && this.full >= want * 0.5 && !this.asked.includes('b')) {
      const body = Buffer.alloc(6);
      body.writeUInt32LE(Math.round(this.kpps * 1000), 2);
      this.send('b', body);
    }
  }

  arm(on, now) {
    super.arm(on, now);
    if (on || this.phase === 'closed' || this.phase === 'hello') return;
    this.send('s'); // (at once dark: what it still has isn't drawn)
    this.phase = 'idle';
    if (this.state === 'on') this.say('ready');
  }

  close() { this.done = true; clearTimeout(this.again); if (this.phase !== 'closed') quiet(() => this.sock.end(Buffer.from('s', 'latin1'))); this.phase = 'closed'; }
}

// ---------------------------------------------------- IDN (ILDA Digital Network)
const TAGS = [0x4200, 0x4010, 0x4210, 0x4010, 0x527e, 0x5214, 0x51cc, 0]; // x and y in 16 bits, red 638 nm, green 532 nm, blue 460 nm, filler
const IDN_POINT = 7;
/** An IDN-Hello packet: a command and its number. */
const idnPacket = (cmd, seq, size = 0) => { const b = Buffer.alloc(4 + size); b[0] = cmd; b.writeUInt16BE(seq & 0xffff, 2); return b; };

/** One picture (x y r g b …) as an IDN channel message, drawn in frame mode. config: say what the points look like too. */
function idnFrame(cmd, seq, pts, kpps, now, { service = 0, config = true } = {}) {
  const n = pts.length / P, head = config ? 4 + TAGS.length * 2 : 0, size = 8 + head + 4 + n * IDN_POINT, b = idnPacket(cmd, seq, size);
  b.writeUInt16BE(size, 4);
  b.writeUInt16BE(0x8000 | (config ? 0x4000 : 0) | 0x02, 6); // channel 0, a whole frame
  b.writeUInt32BE(Math.floor(now * 1000) % 4294967296, 8);
  let o = 12;
  if (config) {
    b[o] = TAGS.length / 2; b[o + 1] = 0x11; b[o + 2] = service; b[o + 3] = 0x02; // route the channel; laser graphics, frame by frame
    TAGS.forEach((t, i) => b.writeUInt16BE(t, o + 4 + i * 2));
    o += head;
  }
  b.writeUInt32BE(Math.round(((n - 1) * 1000) / kpps) & 0xffffff, o);
  b[o] = 0x10;
  o += 4;
  for (let a = 0; a < pts.length; a += P, o += IDN_POINT) {
    b.writeInt16BE(pts[a], o); b.writeInt16BE(pts[a + 1], o + 2);
    b[o + 4] = pts[a + 2] >> 7; b[o + 5] = pts[a + 3] >> 7; b[o + 6] = pts[a + 4] >> 7;
  }
  return b;
}

class Idn extends Device {
  constructor(io, info, set) {
    super(io, info, set);
    this.seq = 0;
    this.heard = -Infinity;
    this.sock = dgram.createSocket('udp4');
    this.sock.on('error', () => {});
    this.sock.on('message', (m) => this.hear(m));
    this.to = [this.info.port || this.io.ports.idn, this.info.address];
  }

  hear(m) {
    const now = this.io.now();
    this.heard = now;
    if (m[0] === 0x11 && m.length >= 8) { // how it is
      const s = m[6];
      if (s & 0x80) this.say('fault', 'It reports a malfunction.');
      else if (s & 0x40) this.say('fault', 'It is switched off: starting up, too hot, or its emergency stop is on.');
      else if (s & 0x20) this.say('fault', 'It is set to listen to somebody else.');
      else if (!this.armed) this.say('ready', s & 0x10 ? 'Another program is using it.' : '');
    } else if (m[0] === 0x47 && m.length >= 6 && this.armed) { // our pictures
      const no = m[5];
      if (no === 0) this.say('on');
      else this.say('fault', no === 0xec ? 'Another program is using it.' : no === 0xed ? 'It is set to listen to somebody else.' : 'It doesn\'t take our pictures.');
    }
  }

  send(b) { quiet(() => this.sock.send(b, ...this.to, () => {})); }

  picture(pts, now) { super.picture(pts, now); this.fresh = true; }

  pump(now) {
    if (now - this.heard > 2500 && this.state !== 'looking') this.say('lost', 'It doesn\'t answer.');
    if (now - (this.pinged || 0) > 1000) { this.pinged = now; this.send(idnPacket(0x10, 0)); }
    if (!this.armed) return;
    // a new picture as soon as there is one (60 a second at most); the same one again now and then, so it knows we are there
    const since = now - (this.drawn ?? -Infinity);
    if (!(this.fresh ? since > 14 : since > 40)) return;
    this.fresh = false;
    this.drawn = now;
    const config = now - (this.told ?? -Infinity) > 200, ask = now - (this.askedAt ?? -Infinity) > 500;
    if (config) this.told = now;
    if (ask) this.askedAt = now;
    this.send(idnFrame(ask ? 0x41 : 0x40, this.seq++, this.stream.pass(now), this.kpps, now, { service: this.info.service || 0, config }));
  }

  /** Dark, and the channel closed: the projector's mirrors go to rest. */
  hangUp(now) {
    const b = idnPacket(0x44, this.seq++, 12);
    b.writeUInt16BE(12, 4); b.writeUInt16BE(0xc000, 6); b.writeUInt32BE(Math.floor(now * 1000) % 4294967296, 8);
    b[13] = 0x02;
    this.send(b);
  }

  arm(on, now) {
    const was = this.armed;
    super.arm(on, now);
    this.told = this.askedAt = this.drawn = -Infinity;
    if (was && !on) { this.send(idnFrame(0x40, this.seq++, this.stream.pass(now), this.kpps, now, { service: this.info.service || 0 })); this.hangUp(now); if (this.state === 'on') this.say('ready'); }
  }

  close() { if (this.armed) this.arm(false, this.io.now()); const s = this.sock; setTimeout(() => quiet(() => s.close()), 60); }
}

// ----------------------------------------------------------------- LaserCube
const CUBE_POINTS = 140;
/** What a LaserCube says about itself (the 64 bytes after command 0x77), or null. */
function cubeInfo(m) {
  if (m.length < 64 || m[0] !== 0x77 || m[1] !== 0) return null;
  const s = m[5];
  return {
    firmware: m[3] + m[4] / 10, output: !!(s & 1), interlock: !!(s & 2), warm: !!(s & 4), hot: !!(s & 8),
    rate: m.readUInt32LE(10), max: m.readUInt32LE(14), free: m.readUInt16LE(19), size: m.readUInt16LE(21) || 8000,
    battery: m[23], temperature: m.readInt8(24), mac: hex(m.subarray(26, 32)), name: m.toString('latin1', 38, 63).replace(/\0.*$/s, '').trim(),
  };
}

class Cube extends Device {
  constructor(io, info, set) {
    super(io, info, set);
    this.size = info.buffer || 8000;
    this.number = 0;
    this.heard = -Infinity;
    this.cmd = dgram.createSocket('udp4');
    this.data = dgram.createSocket('udp4'); // (one port for as long as it lasts: the answers come back to it)
    for (const s of [this.cmd, this.data]) { s.on('error', () => {}); s.on('message', (m) => this.hear(m)); }
  }

  set(set) { this.max = this.info.max || 35; super.set(set); if (this.armed) this.rate(); }

  hear(m) {
    const now = this.io.now();
    this.heard = now;
    if (m[0] === 0x8a && m.length >= 4) { // how much room there is, after packet number m[1]
      const since = (this.number - 1 - m[1]) & 255;
      if (since < 100) { this.full = this.size - m.readUInt16LE(2) + since * CUBE_POINTS; this.fullAt = now; }
      return;
    }
    const i = cubeInfo(m);
    if (!i) return;
    this.size = i.size;
    if (i.hot) this.say('fault', 'It is too hot.');
    else if (!i.interlock) this.say('fault', 'Its interlock is open: the key, the safety plug or the remote stop.');
    else this.say(this.armed ? 'on' : 'ready', i.warm ? 'It is getting hot.' : i.battery <= 15 ? `Its battery is at ${i.battery} %.` : '');
  }

  tell(bytes, times = 2) { const b = Buffer.from(bytes); for (let i = 0; i < times; i++) quiet(() => this.cmd.send(b, this.io.ports.cubeCmd, this.info.address, () => {})); }
  rate() { const b = Buffer.alloc(5); b[0] = 0x82; b.writeUInt32LE(Math.round(clamp(this.kpps, 6, this.max) * 1000), 1); this.tell(b); }

  left(now) { return Math.max(0, (this.full || 0) - (now - (this.fullAt || 0)) * this.kpps); }

  pump(now) {
    if (now - this.heard > 2500 && this.state !== 'looking') this.say('lost', 'It doesn\'t answer.');
    if (now - (this.pinged || 0) > 1000) { this.pinged = now; this.tell([0x77], 1); }
    if (!this.armed) return;
    const want = Math.max(500, AHEAD * this.kpps);
    for (let i = 0; i < 12 && want - this.left(now) >= CUBE_POINTS * 0.5; i++) {
      const pts = this.stream.read(CUBE_POINTS, now), b = Buffer.alloc(4 + CUBE_POINTS * 10);
      b[0] = 0xa9; b[2] = this.number; this.number = (this.number + 1) & 255;
      for (let k = 0, a = 0, o = 4; k < CUBE_POINTS; k++, a += P, o += 10) {
        b.writeUInt16LE(2048 - clamp(pts[a] >> 4, -2047, 2047), o); // (its x runs the other way)
        b.writeUInt16LE(2048 + clamp(pts[a + 1] >> 4, -2047, 2047), o + 2);
        for (let c = 0; c < 3; c++) b.writeUInt16LE(pts[a + 2 + c] >> 3, o + 4 + c * 2);
      }
      quiet(() => this.data.send(b, this.io.ports.cubeData, this.info.address, () => {}));
      this.full = this.left(now) + CUBE_POINTS; this.fullAt = now;
    }
  }

  arm(on, now) {
    const was = this.armed;
    super.arm(on, now);
    if (on) { this.tell([0x78, 1]); this.tell([0x8d]); this.rate(); this.full = 0; this.fullAt = now; } else if (was) this.off();
  }

  /** Empty its buffer and switch the light off. (It goes on drawing what it has, whatever becomes of us.) */
  off() { this.tell([0x8d]); this.tell([0x80, 0]); this.full = 0; if (this.state === 'on') this.say('ready'); }

  close() { if (this.armed) this.off(); this.armed = false; const s = [this.cmd, this.data]; setTimeout(() => s.forEach((x) => quiet(() => x.close())), 60); }
}

const KINDS = { ether: EtherDream, idn: Idn, cube: Cube };

// ------------------------------------------------------------- all of them
class LaserIO {
  /** changed(): something about them is different now (list(), states()). now(): the clock, in ms. */
  constructor({ changed = () => {}, now = () => performance.now(), ports = {}, PointStream, broadcast = everybody } = {}) {
    this.onChange = changed;
    this.now = now;
    this.ports = { ...PORTS, ...ports };
    this.PointStream = PointStream;
    this.broadcast = broadcast;
    this.found = new Map();   // id → { id, kind, name, address, max (kpps), buffer, service, seen }
    this.devices = new Map(); // id → the ones in use
    this.armed = false;
    this.asked = new Set();   // addresses somebody typed in
  }

  changed() { this.onChange(); }

  /** Interfaces on the network: [{ id, kind, name, address, max, … }]. */
  list() { return [...this.found.values()].map(({ seen, ...d }) => d); }
  /** The ones in use: [{ id, state, note, lit, drops }]. */
  states() { return [...this.devices.values()].map((d) => ({ id: d.info.id, state: d.state, note: d.note, lit: d.armed && d.stream.lit, drops: d.drops })); }

  _found(d) {
    const was = this.found.get(d.id), now = { ...was, ...d, seen: this.now() };
    this.found.set(d.id, now);
    const use = this.devices.get(d.id);
    if (use && use.info.address !== d.address) { const { set } = use; use.close(); this._use({ ...now, set }); } // (it got another address)
    if (!was || was.address !== d.address || was.name !== d.name) this.changed();
  }

  // ---- looking for them
  /** Look for interfaces (on), or stop looking. */
  look(on) {
    if (on === !!this.looking) return;
    if (!on) { clearInterval(this.looking); this.looking = null; for (const s of this.ears || []) quiet(() => s.close()); this.ears = null; return; }
    this.ears = [];
    const ear = (port, take) => {
      const s = dgram.createSocket({ type: 'udp4', reuseAddr: true });
      s.on('error', () => {});
      s.on('message', (m, from) => { try { take(m, from, s); } catch { /* not what we thought it was */ } });
      s.bind(port, () => quiet(() => s.setBroadcast(true)));
      this.ears.push(s);
      return s;
    };
    ear(this.ports.etherUdp, (m, from) => this._hearEther(m, from)); // (they call out themselves, once a second)
    const ask = ear(0, (m, from, s) => this._hear(m, from, s));
    let seq = 0;
    const round = () => {
      for (const [id, d] of this.found) if (this.now() - d.seen > FORGET && !this.devices.has(id)) { this.found.delete(id); this.changed(); }
      for (const to of [...this.broadcast(), ...this.asked]) {
        quiet(() => ask.send(idnPacket(0x10, seq++), this.ports.idn, to, () => {}));
        quiet(() => ask.send(Buffer.from([0x77]), this.ports.cubeCmd, to, () => {}));
      }
      for (const to of this.asked) this._knockEther(to);
    };
    this.looking = setInterval(round, 1500);
    setTimeout(round, 80);
    this.round = round;
  }

  /** Somebody typed in an address: ask there too. */
  ask(address) {
    if (!net.isIPv4(address)) return false;
    this.asked.add(address);
    this.round?.();
    return true;
  }

  /** An Ether Dream's call: who it is and how it is. */
  _hearEther(m, from) {
    if (m.length < 36) return;
    const mac = hex(m.subarray(0, 6)), d = { id: `ether:${mac}`, kind: 'ether', name: `Ether Dream ${mac.slice(-6)}`, address: from.address, buffer: m.readUInt16LE(10), max: Math.round(m.readUInt32LE(12) / 1000) };
    // one that was asked at its address before: the same laser, not another one. (In use under that name it keeps it.)
    const asked = `ether:${from.address}`;
    if (this.devices.has(asked)) d.id = asked; else if (this.found.delete(asked)) this.changed();
    this._found(d);
  }

  /** Is there an Ether Dream at this address? (Its call may not get through to us.) */
  _knockEther(address) {
    if ([...this.found.values(), ...[...this.devices.values()].map((d) => d.info)].some((d) => d.kind === 'ether' && d.address === address && (this.devices.has(d.id) || this.now() - d.seen < 5000))) return;
    const s = net.connect({ host: address, port: this.ports.etherTcp });
    s.setTimeout(1000, () => s.destroy());
    s.on('error', () => {});
    s.once('data', (m) => { if (m.length >= ETHER_ANSWER && m[1] === 0x3f) this._found({ id: `ether:${address}`, kind: 'ether', name: `Ether Dream at ${address}`, address }); s.destroy(); });
  }

  /** An answer to our question: an IDN projector or a LaserCube. */
  _hear(m, from, ask) {
    if (m[0] === 0x77) {
      const i = cubeInfo(m);
      if (i) this._found({ id: `cube:${i.mac}`, kind: 'cube', name: i.name || 'LaserCube', address: from.address, max: Math.round(i.max / 1000), buffer: i.size });
    } else if (m[0] === 0x11 && m.length >= 44) {
      const unit = hex(m.subarray(9, 9 + Math.min(15, m[8]))), host = text(m.subarray(24, 44));
      (this._units ||= new Map()).set(`${from.address}:${from.port}`, { unit, host });
      quiet(() => ask.send(idnPacket(0x12, 0), from.port, from.address, () => {})); // what can it do?
    } else if (m[0] === 0x13 && m.length >= 8) {
      const u = this._units?.get(`${from.address}:${from.port}`);
      if (!u) return;
      const [head, size, relays, services] = m.subarray(4, 8);
      if (size < 24) return;
      const lasers = [];
      for (let k = relays; k < relays + services; k++) {
        const o = 4 + head + k * size;
        if (o + 24 <= m.length && (m[o + 1] & 0xfc) === 0x80) lasers.push({ service: m[o], name: text(m.subarray(o + 4, o + 24)) });
      }
      for (const l of lasers) this._found({ id: `idn:${u.unit}:${l.service}`, kind: 'idn', name: [u.host, lasers.length > 1 || !u.host ? l.name : ''].filter(Boolean).join(' · ') || 'IDN laser', address: from.address, port: from.port, service: l.service });
    }
  }

  // ---- using them
  _use(link) {
    const known = this.found.get(link.id) || {}, info = { ...link, ...known }, D = KINDS[info.kind];
    if (!D || !info.address) return;
    const d = new D(this, info, link.set || {});
    this.devices.set(link.id, d);
    if (this.armed) d.arm(true, this.now());
  }

  /** The interfaces that are to be used: [{ id, kind, address, port, service, set }], set: { kpps, delay, half, level, guard }. */
  use(links) {
    for (const [id, d] of this.devices) if (!links.some((l) => l.id === id)) { d.close(); this.devices.delete(id); }
    for (const l of links) { const d = this.devices.get(l.id); if (d) d.set(l.set || {}); else this._use(l); }
    this._run();
    this.changed();
  }

  /** Lasers on or off. */
  arm(on) {
    on = !!on;
    if (on === this.armed) return;
    this.armed = on;
    for (const d of this.devices.values()) d.arm(on, this.now());
    this._run();
    this.changed();
  }

  /** What they are to draw now: [{ id, pts: Int16Array }]. */
  pictures(list) {
    const now = this.now();
    for (const { id, pts } of list) this.devices.get(id)?.picture(pts, now);
  }

  _run() {
    clearTimeout(this.timer);
    this.timer = null;
    if (!this.devices.size) return;
    const go = () => {
      const now = this.now();
      for (const d of this.devices.values()) d.pump(now);
      this.timer = setTimeout(go, this.armed ? TICK : 100);
    };
    go();
  }

  /** Everything dark, everybody let go. */
  close() {
    this.arm(false);
    this.look(false);
    clearTimeout(this.timer);
    for (const d of this.devices.values()) d.close();
    this.devices.clear();
  }
}

/** A name of fixed length, filled up with zeros. */
function text(b) { const end = b.indexOf(0); return b.toString('utf8', 0, end < 0 ? b.length : end).trim(); }

module.exports = { LaserIO, idnFrame, cubeInfo, PORTS };
