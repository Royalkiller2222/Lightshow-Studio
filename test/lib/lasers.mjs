// Made-up laser projectors for the tests: they listen on this PC and keep strictly to the
// makers' documents (see laser-io.js), draw what they get at their own pace and write it
// down. What breaks the rules lands in `wrong`.

import dgram from 'node:dgram';
import net from 'node:net';

const now = () => performance.now();

/** Ports nobody uses right now: { name: port … }. (Fixed numbers won't do: some computers keep whole ranges to themselves.) */
export async function freePorts(...names) {
  const out = {}, held = [];
  while (names.length) {
    const server = net.createServer(), socket = dgram.createSocket('udp4');
    await new Promise((r) => { server.listen(0, '127.0.0.1', r); });
    const { port } = server.address();
    held.push(server, socket);
    if (await new Promise((r) => { socket.once('error', () => r(false)); socket.bind(port, () => r(true)); })) out[names.shift()] = port; // (free for both)
  }
  await Promise.all(held.map((s) => new Promise((r) => { try { s.close(r); } catch { r(); } })));
  return out;
}

/** The points a projector draws, at its own speed, out of a buffer. */
class Buffered {
  constructor(size) { this.size = size; this.queue = []; this.drawn = []; this.dry = 0; this.running = false; this.rate = 0; }
  begin(rate) { this.rate = rate; this.t = now(); this.running = true; }
  /** Draw what is due by now. True when it ran dry on the way. */
  run() {
    if (!this.running) return false;
    const t = now(), n = Math.floor(((t - this.t) * this.rate) / 1000);
    if (n <= 0) return false;
    const got = this.queue.splice(0, n);
    for (const p of got) this.drawn.push(p);
    this.t += (n * 1000) / this.rate;
    if (got.length < n) { this.dry++; return true; }
    return false;
  }
}

/** An Ether Dream: TCP, a small buffer, an answer to every command. */
export async function etherDream({ tcp, udp, size = 1800, max = 100000 }) {
  const b = new Buffered(size), me = { ...b, wrong: [], commands: [], calls: 0, stopped: false, drawn: b.drawn, buffer: b, state: 0, dark: 0 };
  let playing = 0, flags = 0;
  const status = () => { const s = Buffer.alloc(20); s[1] = me.stopped ? 3 : 0; s[2] = playing; s.writeUInt16LE(me.stopped ? 2 : 0, 4); s.writeUInt16LE(flags, 6); s.writeUInt16LE(b.queue.length, 10); s.writeUInt32LE(playing ? b.rate : 0, 12); return s; };
  const draw = () => { if (b.run()) { playing = 0; flags |= 2; b.running = false; } };
  let guest = null;
  const server = net.createServer((s) => {
    if (guest) { s.destroy(); return; }
    guest = s;
    s.on('error', () => {}); s.on('close', () => { guest = null; playing = 0; b.running = false; b.queue.length = 0; });
    const say = (code, cmd) => s.write(Buffer.concat([Buffer.from([code.charCodeAt(0), cmd]), status()]));
    say('a', 0x3f);
    let got = Buffer.alloc(0);
    s.on('data', (d) => {
      got = Buffer.concat([got, d]);
      for (;;) {
        if (!got.length) return;
        draw();
        const c = got[0], ch = String.fromCharCode(c), need = ch === 'b' ? 7 : ch === 'd' ? (got.length >= 3 ? 3 + 18 * got.readUInt16LE(1) : 3) : ch === 't' ? 5 : 1;
        if (got.length < need || (ch === 'd' && got.length < 3)) return;
        const m = got.subarray(0, need);
        got = got.subarray(need);
        if (ch !== 'd' || me.commands.at(-1) !== 'd') me.commands.push(ch);
        if (ch === '?') say('a', c);
        else if (ch === 'c') { if (me.stopped) say('!', c); else say('a', c); }
        else if (me.stopped) say('!', c);
        else if (ch === 'p') { if (playing) { me.wrong.push('prepare while playing'); say('I', c); } else { playing = 1; flags = 0; b.queue.length = 0; say('a', c); } }
        else if (ch === 'b') { if (playing !== 1 || !b.queue.length) { me.wrong.push('begin without points'); say('I', c); } else { playing = 2; const rate = m.readUInt32LE(3); if (rate > max) me.wrong.push(`${rate} points a second`); b.begin(rate); say('a', c); } }
        else if (ch === 's') { const was = playing; playing = 0; b.running = false; b.queue.length = 0; say(was ? 'a' : 'I', c); }
        else if (ch === 'd') {
          const n = m.readUInt16LE(1);
          if (!playing) { say('I', c); continue; }
          if (b.queue.length + n > b.size) { me.wrong.push('too many points'); say('F', c); continue; }
          for (let i = 0, o = 3; i < n; i++, o += 18) b.queue.push([m.readInt16LE(o + 2), m.readInt16LE(o + 4), m.readUInt16LE(o + 6), m.readUInt16LE(o + 8), m.readUInt16LE(o + 10)]);
          say('a', c);
        } else { me.wrong.push(`unknown command ${c}`); me.stopped = true; say('a', c); }
      }
    });
  });
  await new Promise((r) => { server.listen(tcp, '127.0.0.1', r); });
  const call = dgram.createSocket('udp4'), id = Buffer.from([2, 0xaa, 0xbb, 1, 2, 3]);
  const shout = () => { const m = Buffer.alloc(16); id.copy(m); m.writeUInt16LE(2, 6); m.writeUInt16LE(2, 8); m.writeUInt16LE(size, 10); m.writeUInt32LE(max, 12); call.send(Buffer.concat([m, status()]), udp, '127.0.0.1', () => {}); me.calls++; };
  const every = setInterval(shout, 250);
  me.id = 'ether:02AABB010203';
  me.playing = () => { draw(); return playing === 2; };
  me.close = () => { clearInterval(every); call.close(); guest?.destroy(); server.close(); };
  return me;
}

/** An IDN projector: frames over UDP; it repeats the last one and goes dark after a second of silence. */
export async function idnProjector({ port, name = 'Testlaser' }) {
  const s = dgram.createSocket('udp4'), me = { wrong: [], frames: [], closed: 0, linked: false, status: 1 };
  let seq = null, heard = 0, layout = null;
  const reply = (to, cmd, no, body) => { const h = Buffer.alloc(4); h[0] = cmd; h.writeUInt16BE(no, 2); s.send(Buffer.concat([h, body]), to.port, to.address, () => {}); };
  const message = (m, last) => {
    if (m.length === 0) return 0;
    const size = m.readUInt16BE(0), content = m.readUInt16BE(2), t = m.readUInt32BE(4);
    if (size !== m.length || size < 8) { me.wrong.push(`size ${size} of ${m.length}`); return 0xee; }
    if (!(content & 0x8000)) { me.wrong.push('no channel message'); return 0xee; }
    if (me.time != null && ((t - me.time) >>> 0) > 2 ** 31) me.wrong.push('time runs backwards');
    me.time = t;
    let o = 8;
    if (content & 0x4000) {
      const words = m[o], flags = m[o + 1], service = m[o + 2], mode = m[o + 3], tags = [];
      for (let i = 0; i < words * 2; i++) tags.push(m.readUInt16BE(o + 4 + i * 2));
      o += 4 + words * 4;
      if (flags & 2) { me.closed++; layout = null; }
      if (flags & 1) {
        if (service !== 1) me.wrong.push(`service ${service}`);
        if (mode !== 2) me.wrong.push(`mode ${mode}`);
        // what each octet of a sample is: x y r g b, high or low half
        const at = []; let last2 = null;
        for (const tag of tags) { if (tag === 0) continue; if (tag === 0x4010) { at.push([last2, 0]); continue; } last2 = { 0x4200: 'x', 0x4210: 'y', 0x527e: 'r', 0x5214: 'g', 0x51cc: 'b' }[tag]; if (!last2) me.wrong.push(`tag ${tag.toString(16)}`); at.push([last2, 1]); }
        layout = { at, match: (flags >> 4) & 3 };
      }
    }
    const type = content & 0xff;
    if (type === 0) return 0;
    if (type !== 2) { me.wrong.push(`chunk ${type}`); return 0; }
    if (!layout) { me.wrong.push('points before the channel was opened'); return 0; }
    const head = m.readUInt32BE(o), n = (m.length - o - 4) / layout.at.length, us = head & 0xffffff;
    if (((head >>> 28) & 3) !== layout.match) me.wrong.push('points of another make');
    if (!Number.isInteger(n) || n < 2) { me.wrong.push(`${n} points`); return 0; }
    o += 4;
    const pts = [];
    for (let i = 0; i < n; i++) { const p = { x: 0, y: 0, r: 0, g: 0, b: 0 }; for (const [k, high] of layout.at) p[k] += m[o++] << (high ? 8 : 0); pts.push([(p.x << 16) >> 16, (p.y << 16) >> 16, p.r, p.g, p.b]); }
    me.frames.push({ t: now(), rate: ((n - 1) * 1e6) / us, pts, last });
    return 0;
  };
  s.on('message', (m, from) => {
    const cmd = m[0], no = m.readUInt16BE(2);
    if (cmd === 0x10) { const b = Buffer.alloc(40); b[0] = 40; b[1] = 0x01; b[2] = me.status; b.set([7, 1, 1, 2, 3, 4, 5, 6], 4); b.write(name, 20); reply(from, 0x11, no, b); return; }
    if (cmd === 0x12) {
      const entry = (id, type, label) => { const e = Buffer.alloc(24); e[0] = id; e[1] = type; e.write(label, 4); return e; };
      reply(from, 0x13, no, Buffer.concat([Buffer.from([4, 24, 0, 2]), entry(1, 0x80, 'main'), entry(2, 0x05, 'dmx')])); return;
    }
    if (![0x40, 0x41, 0x44].includes(cmd)) { me.wrong.push(`command ${cmd}`); return; }
    if (now() - heard > 1000) { seq = null; layout = null; me.time = null; }
    if (seq != null && no !== ((seq + 1) & 0xffff)) me.wrong.push(`number ${no} after ${seq}`);
    seq = no; heard = now(); me.linked = true;
    const code = message(m.subarray(4), cmd === 0x44);
    if (cmd === 0x41) { const b = Buffer.alloc(10); b[0] = 10; b[1] = code; reply(from, 0x47, no, b); }
    if (cmd === 0x44) { me.linked = false; heard = 0; }
  });
  await new Promise((r) => { s.bind(port, '127.0.0.1', r); });
  me.id = 'idn:01010203040506:1';
  me.playing = () => me.linked && now() - heard < 1000;
  me.close = () => s.close();
  return me;
}

/** A LaserCube: points over UDP into a ring of 8000, and it says how full that is. */
export async function laserCube({ cmd, data, size = 8000, max = 35000 }) {
  const b = new Buffered(size), me = { wrong: [], drawn: b.drawn, buffer: b, output: false, interlock: true, packets: 0, replies: true };
  const c = dgram.createSocket('udp4'), d = dgram.createSocket('udp4');
  let rate = max, next = null, before = null;
  const draw = () => { if (b.run()) b.running = false; };
  c.on('message', (m, from) => {
    draw();
    const say = (x) => c.send(Buffer.from(x), from.port, from.address, () => {});
    if (m[0] === 0x77) {
      const r = Buffer.alloc(64);
      r[0] = 0x77; r[3] = 2; r[4] = 2; r[5] = (me.output ? 1 : 0) | (me.interlock ? 2 : 0);
      r.writeUInt32LE(rate, 10); r.writeUInt32LE(max, 14); r[18] = 3; r.writeUInt16LE(size - b.queue.length, 19); r.writeUInt16LE(size, 21); r[23] = 80; r[24] = 41; r[25] = 2;
      r.set([1, 2, 3, 4, 5, 6], 26); r.set([127, 0, 0, 1], 32); r.write('LaserCube Pro', 38); say(r);
    } else if (m[0] === 0x78) { me.replies = !!m[1]; say([m[0], 0]); } else if (m[0] === 0x80) { me.output = !!m[1]; if (!m[1]) { b.running = false; next = null; } say([m[0], 0]); } else if (m[0] === 0x82) {
      const v = m.readUInt32LE(1); if (v < 6000 || v > max) { me.wrong.push(`${v} points a second`); say([m[0], 1]); } else { rate = v; if (b.running) b.rate = v; say([m[0], 0]); }
    } else if (m[0] === 0x8d) { b.queue.length = 0; say([m[0], 0]); } else { me.wrong.push(`command ${m[0]}`); say([m[0], 1]); }
  });
  d.on('message', (m, from) => {
    draw();
    if (m[0] !== 0xa9 || m[1] || m[3] || (m.length - 4) % 10 || m.length > 1464) { me.wrong.push(`packet ${m.subarray(0, 4).toString('hex')} of ${m.length}`); return; }
    const no = m[2], n = (m.length - 4) / 10;
    me.packets++;
    me.output = true;
    if (no === before) { me.wrong.push('the same number twice'); return; }
    if (next != null && no !== next) me.wrong.push(`number ${no} instead of ${next}`);
    before = no; next = (no + 1) & 255;
    if (b.queue.length + n > size) { me.wrong.push('too many points'); return; }
    for (let i = 0, o = 4; i < n; i++, o += 10) { const p = [0, 2, 4, 6, 8].map((k) => m.readUInt16LE(o + k)); if (p.some((v) => v > 4095)) me.wrong.push('more than 12 bits'); b.queue.push(p); }
    if (!b.running && b.queue.length >= 1500) b.begin(rate);
    if (me.replies) { const r = Buffer.alloc(4); r[0] = 0x8a; r[1] = no; r.writeUInt16LE(size - b.queue.length, 2); d.send(r, from.port, from.address, () => {}); }
  });
  await Promise.all([[c, cmd], [d, data]].map(([s, p]) => new Promise((r) => { s.bind(p, '127.0.0.1', r); })));
  me.id = 'cube:010203040506';
  me.playing = () => { draw(); return b.running; };
  me.close = () => { c.close(); d.close(); };
  return me;
}

/** A Helios interface, as the browser shows a USB device. It has room for two pieces and plays each one once. */
export function heliosDevice({ serial = 'A1' } = {}) {
  const me = { vendorId: 0x1209, productId: 0xe500, productName: 'Helios Laser DAC', serialNumber: serial, configuration: null, wrong: [], drawn: [], shutter: 0, gaps: 0, pieces: 0, pulled: false };
  let claimed = false, alt = 0, hear = null, queue = [], free = 0;
  const answers = [], say = (...b) => { const a = { data: new DataView(Uint8Array.from(b).buffer) }; if (hear) { const h = hear; hear = null; h.ok(a); } else answers.push(a); };
  const alive = () => { if (me.pulled) throw new Error('The device was disconnected.'); };
  const play = () => { const t = now(); while (queue.length && queue[0].end <= t) for (const p of queue.shift().pts) me.drawn.push(p); };
  me.playing = () => { play(); return queue.length > 0 && queue.some((q) => q.pts.some((p) => p[2] || p[3] || p[4])); };
  Object.assign(me, {
    async open() { alive(); },
    async close() { if (hear) { hear.no(new Error('closed')); hear = null; } },
    async selectConfiguration(n) { me.configuration = { configurationValue: n }; },
    async claimInterface(n) { alive(); if (n !== 0) me.wrong.push(`interface ${n}`); claimed = true; },
    async selectAlternateInterface(i, a) { alt = a; },
    transferIn(ep) { if (ep !== 3) me.wrong.push(`listening at ${ep}`); if (me.pulled) return Promise.reject(new Error('The device was disconnected.')); if (answers.length) return Promise.resolve(answers.shift()); return new Promise((ok, no) => { hear = { ok, no }; }); },
    async transferOut(ep, b) {
      alive();
      if (!claimed || alt !== 1) me.wrong.push('not set up');
      if (ep === 6) {
        if (b[0] === 1) queue = []; else if (b[0] === 2) me.shutter = b[1]; else if (b[0] === 3) { play(); say(0x83, queue.length < 2 ? 1 : 0); } else if (b[0] === 4) say(0x84, 9, 0, 0, 0); else if (b[0] === 5) say(0x85, ...[...'Stage Helios'].map((c) => c.charCodeAt(0)), 0); else if (b[0] !== 7) me.wrong.push(`command ${b[0]}`);
        return { status: 'ok' };
      }
      if (ep !== 2) { me.wrong.push(`points to ${ep}`); return {}; }
      play();
      const o = b.length - 5, pps = b[o] | (b[o + 1] << 8), n = b[o + 2] | (b[o + 3] << 8);
      if (o !== n * 7 || n > 4095) me.wrong.push(`${b.length} bytes for ${n} points`);
      if ((n - 45) % 64 === 0) me.wrong.push(`a piece of ${n} points gets stuck`);
      if (b[o + 4] !== 2) me.wrong.push(`flags ${b[o + 4]}`);
      if (queue.length >= 2) { me.wrong.push('no room for a third piece'); return {}; }
      const t = now(), begin = queue.length ? queue.at(-1).end : t;
      if (!queue.length && me.pieces && t - free < 1000) me.gaps++;
      const pts = [];
      for (let i = 0; i < n; i++) { const q = i * 7; pts.push([(b[q] << 4) | (b[q + 1] >> 4), ((b[q + 1] & 15) << 8) | b[q + 2], b[q + 3], b[q + 4], b[q + 5]]); }
      queue.push({ pts, end: begin + (n * 1000) / pps });
      free = queue.at(-1).end; me.pieces++;
      return { status: 'ok' };
    },
    pull() { me.pulled = true; queue = []; if (hear) { hear.no(new Error('The device was disconnected.')); hear = null; } },
  });
  return me;
}
