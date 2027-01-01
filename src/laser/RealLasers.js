// The real lasers behind the ones in the room.
//
// Every laser in the show can have a real one. This remembers which (by its place in the
// room, from left to right: the rig at home stays the same whatever show is open) and how
// that one is set up, and sends each of them its picture (laser/scan.js), many times a
// second: network interfaces through the main process (laser-io.js), USB ones through a
// worker (laser/usb.js).
//
// What belongs to the real thing stays on this PC and never goes into a show file: a show
// from somebody else can't raise a limit or switch anything on. That goes for how the real
// one hangs, too (`hang`): the line no light goes below is worked out from that, not from
// where the open show has put its laser. And what a limit takes away is missing on the
// screen too: what you see is what comes out.

import { LaserFrame } from './frame.js';
import { Path, tracePath, pack } from './scan.js';
import { guardLine, lift, KPPS } from './galvo.js';

/** Where a real laser may shine. */
export const WHERE = [
  { key: 'above', label: 'Only above people', hint: 'No light lower than the line you set' },
  { key: 'crowd', label: 'Dimmed among people', hint: 'Below the line only a small part of the light, and never a beam that stands still' },
  { key: 'all', label: 'Everywhere', hint: 'For a room with nobody in it, or beams that end at a wall nobody can reach' },
];

const PEOPLE = 3;      // metres: light over people stays this high above their floor…
const NEAR = 3;        // …and they come this close to the lasers
const AHEAD = { ether: 0.055, cube: 0.055, usb: 0.045, idn: 0.02 }; // seconds from here to the light: that much earlier the picture is sent
const DIM = 0.25;      // the test picture comes with this part of the light: somebody is standing at the wall
const DEG = 180 / Math.PI;
const unit = (v) => Math.min(1, Math.max(-1, v));

/** How a projector of the room hangs: { height (of its lens, metres), up (which way up is, as it sees it) }. */
export function hangOf(pr) {
  pr.laser.group.updateWorldMatrix(true, false);
  const e = pr.laser.group.matrixWorld.elements;
  return { height: e[13], up: [e[1], e[5], e[9]] };
}
/** How many degrees something that hangs so looks down (below 0: up). */
export const pitchOf = ({ up }) => Math.asin(unit(-up[2])) * DEG;
/** The same, with another height or pitch. */
export function hangWith(hang, { height = hang.height, pitch = pitchOf(hang) }) {
  const roll = Math.atan2(hang.up[0], hang.up[1]), p = pitch / DEG;
  return { height, up: [Math.cos(p) * Math.sin(roll), Math.cos(p) * Math.cos(roll), -Math.sin(p)] };
}
const normalizeHang = (h) => {
  const l = Array.isArray(h?.up) && h.up.length === 3 && h.up.every(Number.isFinite) ? Math.hypot(...h.up) : 0;
  return l > 0.5 && Number.isFinite(h.height) ? { height: Math.min(100, Math.max(0, h.height)), up: h.up.map((v) => v / l) } : null;
};

/** How a real laser is set up when nobody has touched it. */
export function defaultSet() {
  return { kpps: KPPS, angle: 50, delay: 130, level: 1, flipX: false, flipY: false, red: 1, green: 1, blue: 1, where: 'above', low: null, part: 0.05, hang: null };
}

/** Settings as they were stored: what is missing or makes no sense is as it was at first. */
export function normalizeSet(s) {
  const d = defaultSet(), num = (k, lo, hi) => (Number.isFinite(s?.[k]) ? Math.min(hi, Math.max(lo, s[k])) : d[k]);
  return {
    kpps: num('kpps', 5, 100), angle: num('angle', 10, 120), delay: num('delay', 0, 1000), level: num('level', 0, 1),
    flipX: !!s?.flipX, flipY: !!s?.flipY, red: num('red', 0, 1), green: num('green', 0, 1), blue: num('blue', 0, 1),
    where: WHERE.some((w) => w.key === s?.where) ? s.where : d.where, low: Number.isFinite(s?.low) ? num('low', -45, 60) : null, part: num('part', 0, 1), hang: normalizeHang(s?.hang),
  };
}

/**
 * The lowest angle (degrees above level) at which the light of a laser `height` metres
 * up passes over people: level when it hangs high enough, else steep enough to be over
 * their heads where they come closest.
 */
export const lowestOver = (height) => (height >= PEOPLE ? 0 : Math.ceil(Math.atan((PEOPLE - height) / NEAR) * DEG));

/** How much of a picture lies above a guard line: 0..1. out: what the projector makes of every picture (its size, height, place). */
export function keptBy(guard, { size = 1, tall = 1, posX = 0, posY = 0 } = {}) {
  if (!guard) return 1;
  let n = 0;
  for (let x = -0.9; x < 0.91; x += 0.2) for (let y = -0.9; y < 0.91; y += 0.2) if (lift(guard, x * size + posX, y * size * tall + posY) >= 0) n++;
  return n / 100;
}

export class RealLasers {
  /**
   * engine; net: window.laserBridge (none in a browser); usb: UsbLasers or null;
   * store: { get(key, or), set(key, value) }; order(list): the projectors by their place.
   */
  constructor({ engine, net = null, usb = null, store }) {
    this.engine = engine;
    this.net = net;
    this.usb = usb;
    this.store = store;
    this.links = (store.get('lasers.links', []) || []).map((l) => (l && typeof l.id === 'string' && typeof l.kind === 'string' ? l : null));
    this.sets = {};
    for (const [id, s] of Object.entries(store.get('lasers.sets', {}) || {})) this.sets[id] = normalizeSet(s);
    this.found = { net: [], usb: [] };
    this.states = new Map();
    this.armed = false;
    this.testing = null;     // the projector that shows the test picture
    this.listeners = new Set();
    this._frames = new Map(); // projector -> { frame, path }
    this._sent = '';
    this._at = -Infinity;
    const heard = (from) => ({ list, states, armed }) => {
      this.found[from] = list;
      for (const s of states) this.states.set(s.id, s);
      if (from === 'net' && armed && !this.armed) this.net.arm(false); // (off here is off there)
      else if (from === 'net' && armed) this._sure = true;
      else if (from === 'net' && armed === false && this.armed && this._sure) { this.armed = false; this.usb?.arm(false); this.stopped = true; } // (the main process has switched off: Esc. What it said before it heard of "on" doesn't count)
      // an interface that got another address, or told its name only now
      this.links.forEach((l, i) => { const d = l && list.find((x) => x.id === l.id); if (d && ['address', 'name', 'port', 'max', 'buffer'].some((k) => d[k] !== l[k])) { this.links[i] = { ...d }; this._keep(); } });
      this._tell();
    };
    net?.onState(heard('net'));
    usb?.onState(heard('usb'));
  }

  /** Can this PC drive real lasers at all? */
  get possible() { return !!(this.net || this.usb); }

  onChange(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  _tell() { for (const fn of this.listeners) fn(this); }
  _keep() { this.store.set('lasers.links', this.links); this.store.set('lasers.sets', this.sets); }

  /** The show's lasers by their place: left to right, lower before upper. */
  places() {
    return this.engine.projectors().map((pr) => ({ pr, x: pr.root.position.x, y: pr.root.position.y })).sort((a, b) => a.x - b.x || a.y - b.y).map((p) => p.pr);
  }

  /** Interfaces that could be connected: [{ id, kind, name, address }]. */
  get devices() { return [...this.found.net, ...this.found.usb]; }

  /** The real laser behind a projector ({ id, kind, name, … }), or null. */
  linkOf(pr) { return this.links[this.places().indexOf(pr)] || null; }
  /** Lasers of this show that have a real one. */
  connected() { return this.places().filter((_, i) => this.links[i]); }

  /** Connect a projector with an interface (null: none). One interface draws one picture. */
  connect(pr, device) {
    const i = this.places().indexOf(pr);
    if (i < 0) return;
    while (this.links.length <= i) this.links.push(null);
    if (device) this.links = this.links.map((l) => (l?.id === device.id ? null : l));
    this.links[i] = device ? { ...device } : null;
    if (device) this._hangs(pr);
    this._keep();
    if (!this.connected().length) this.arm(false);
    this.sync();
    this._tell();
  }

  setOf(id) { return this.sets[id] || defaultSet(); }
  change(id, patch) { this.sets[id] = normalizeSet({ ...this.setOf(id), ...patch }); this._keep(); this.sync(); this._tell(); }

  /** How the real laser behind a projector hangs: what nobody has said yet is taken to be as in the room. */
  _hangs(pr) { const { id } = this.linkOf(pr); if (!this.setOf(id).hang) this.sets[id] = normalizeSet({ ...this.setOf(id), hang: hangOf(pr) }); return this.sets[id].hang; }
  /** …"the way it does here, now". */
  rehang(pr) { this.change(this.linkOf(pr).id, { hang: hangOf(pr) }); }
  /** Does it hang otherwise in this show? { height (metres more than the real one), angle (degrees between them) }; null: no, or next to nothing. */
  offBy(pr) {
    const link = this.linkOf(pr), real = link && this.setOf(link.id).hang;
    if (!real) return null;
    const here = hangOf(pr), angle = Math.acos(unit(real.up.reduce((n, v, i) => n + v * here.up[i], 0))) * DEG, height = here.height - real.height;
    return Math.abs(height) > 0.25 || angle > 2 ? { height, angle } : null;
  }

  /** How it hangs in this show, in words: "3.1 m up, looking 8° up". */
  hangText(pr) { const h = hangOf(pr), p = Math.round(pitchOf(h)); return `${h.height.toFixed(1)} m up, looking ${p ? `${Math.abs(p)}° ${p > 0 ? 'down' : 'up'}` : 'straight ahead'}`; }

  /** Look for interfaces (while somebody is choosing one). */
  look(on) { this.net?.look(on); this.usb?.look(on); }
  /** Ask at an address somebody typed in. */
  ask(address) { this.net?.ask(address); }

  /** Lasers on, or off. */
  arm(on) {
    on = on && this.connected().length > 0;
    this.stopped = false;
    if (on === this.armed) return;
    if (on) for (const pr of this.connected()) this._hangs(pr);
    this.armed = on;
    this._sure = false; // has the main process said that they are on?
    if (!on) this.testing = null;
    this.sync();
    this.net?.arm(on);
    this.usb?.arm(on);
    this._at = -Infinity;
    this._tell();
  }

  /** Off, in a hurry (Esc): and somebody should say so. */
  stop() { if (!this.armed) return; this.arm(false); this.stopped = true; this._tell(); }

  /** Where the light of a projector may go (galvo.js guardLine), as the real one hangs. */
  guardOf(pr, set) {
    if (set.where === 'all') return null;
    const { height, up } = set.hang || hangOf(pr);
    return guardLine(up, set.low ?? lowestOver(height), set.where === 'crowd' ? set.part : 0);
  }

  /** Every frame: what the real ones ask for goes to the lasers in the room, and to the interfaces when it has changed. */
  sync() {
    const places = this.places(), use = [];
    places.forEach((pr, i) => {
      const link = this.links[i];
      if (!link) { pr.real = null; return; }
      const set = this.setOf(link.id), guard = this.guardOf(pr, set), kpps = Math.min(set.kpps, link.max || 100);
      if (!pr.real) pr.real = {};
      Object.assign(pr.real, { guard, kpps, link, set });
      use.push({ ...link, set: { kpps, delay: set.delay, half: set.angle / 2, level: set.level, guard: guard && { up: [set.flipX ? -1 : 1, set.flipY ? -1 : 1, 1].map((k, n) => +(k * guard.up[n]).toFixed(5)), low: guard.low, part: guard.part, sin: guard.sin } } }); // (turned round like the picture it is sent: scan.js pack)
    });
    const sig = JSON.stringify(use);
    if (sig === this._sent) return;
    this._sent = sig;
    this.net?.use(use.filter((l) => l.kind !== 'usb'));
    this.usb?.use(use.filter((l) => l.kind === 'usb'));
  }

  /** Every frame: the real lasers get their picture. playing: the show moves on; dark: nobody is to see it (a video is being made). */
  send(now, { playing = false, dark = false } = {}) {
    if (!this.armed || now - this._at < 11) return;
    this._at = now;
    const net = [], usb = [];
    for (const pr of this.connected()) {
      const { link, set, kpps } = pr.real || {};
      if (!link) continue;
      let w = this._frames.get(pr);
      if (!w) this._frames.set(pr, w = { frame: new LaserFrame(), path: new Path() });
      const f = this.engine.ahead(pr, w.frame, playing ? AHEAD[link.kind] ?? 0 : 0);
      const dim = this.engine.aim ? DIM : 1;
      const pts = dark ? new Int16Array(0) : pack(tracePath(w.path, f, { kpps }), { half: set.angle / 2, flipX: set.flipX, flipY: set.flipY, red: set.red * dim, green: set.green * dim, blue: set.blue * dim });
      (link.kind === 'usb' ? usb : net).push({ id: link.id, pts });
    }
    for (const pr of this._frames.keys()) if (!pr.real) this._frames.delete(pr);
    if (net.length) this.net?.pictures(net);
    if (usb.length) this.usb?.pictures(usb);
  }

  /** How it stands, in a word: 'none' (nothing connected), 'off', 'on', 'trouble' (on, but not all of them). */
  get state() {
    const on = this.connected();
    if (!on.length) return 'none';
    if (!this.armed) return 'off';
    return on.every((pr) => this.states.get(this.linkOf(pr).id)?.state === 'on') ? 'on' : 'trouble';
  }
}
