// What the lights hang from. Nobody has to place it: where fixtures hang in a
// row there is a truss above them, on steel wires from the ceiling, and one that
// is mounted low stands on a pole. It follows the rig while things are moved, and
// it isn't part of the show (nothing to save, nothing to click). Without it every
// light in the room floats in the air.

import * as THREE from 'three';

const LOW = 2.2;       // metres: below this a fixture stands on a pole
const SAME = 0.35;     // metres: this close is the same line
const WIDE = 0.29;     // the truss is a square this wide…
const BAY = 0.5;       // …with a diagonal this often
const OVER = 0.12;     // from a fixture's middle up to the truss
const END = 0.6;       // how far it goes on past the last fixture

const material = new THREE.MeshStandardMaterial({ color: 0x5b5f66, metalness: 0.35, roughness: 0.55 });

/** Collects thin square bars into one geometry. */
class Bars {
  constructor() { this.pos = []; this.nor = []; this.idx = []; this._u = new THREE.Vector3(); this._v = new THREE.Vector3(); this._d = new THREE.Vector3(); }

  add(ax, ay, az, bx, by, bz, r) {
    const d = this._d.set(bx - ax, by - ay, bz - az).normalize();
    const u = this._u.set(Math.abs(d.y) > 0.9 ? 1 : 0, Math.abs(d.y) > 0.9 ? 0 : 1, 0).cross(d).normalize(), v = this._v.crossVectors(d, u);
    for (const [nx, ny, nz, tx, ty, tz] of [[u.x, u.y, u.z, v.x, v.y, v.z], [v.x, v.y, v.z, -u.x, -u.y, -u.z], [-u.x, -u.y, -u.z, -v.x, -v.y, -v.z], [-v.x, -v.y, -v.z, u.x, u.y, u.z]]) {
      const i = this.pos.length / 3;
      for (const [x, y, z] of [[ax, ay, az], [bx, by, bz]]) for (const s of [-1, 1]) {
        this.pos.push(x + r * (nx + s * tx), y + r * (ny + s * ty), z + r * (nz + s * tz));
        this.nor.push(nx, ny, nz);
      }
      this.idx.push(i, i + 1, i + 2, i + 1, i + 3, i + 2);
    }
  }

  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setIndex(this.idx);
    return g;
  }
}

/**
 * Lines that hold everything: [{ along: 'x' | 'z', y, at (the other axis), from, to, on: [points] }].
 * The longest rows first; across the stage before front to back. Pure.
 */
export function trussLines(points) {
  const left = points.slice(), lines = [];
  while (left.length) {
    let best = null;
    for (const along of ['x', 'z']) {
      const other = along === 'x' ? 'z' : 'x';
      for (const p of left) {
        const on = left.filter((q) => Math.abs(q.y - p.y) < SAME && Math.abs(q[other] - p[other]) < SAME);
        if (!best || on.length > best.on.length) best = { along, on };
      }
    }
    const { along, on } = best, other = along === 'x' ? 'z' : 'x', mean = (k) => on.reduce((s, q) => s + q[k], 0) / on.length;
    lines.push({ along, y: Math.max(...on.map((q) => q.y)), at: mean(other), from: Math.min(...on.map((q) => q[along])), to: Math.max(...on.map((q) => q[along])), on });
    for (const q of on) left.splice(left.indexOf(q), 1);
  }
  return lines;
}

export class Truss {
  constructor(scene, room, clock = () => performance.now()) {
    this.room = room;
    this.clock = clock;
    this.mesh = new THREE.Mesh(new THREE.BufferGeometry(), material);
    this.mesh.frustumCulled = false;
    scene.add(this.mesh);
    this._sum = null;
    this._next = 0; // not before this moment: a big rig takes a while to build, and dragging changes it every frame
    this._p = new THREE.Vector3();
    this._look = new THREE.Vector3();
  }

  /** Every frame. hangs(fixture): is it one that hangs (or stands on a pole)? */
  update(fixtures, hangs, camera) {
    // from straight above it would hide what hangs under it
    this.mesh.visible = camera.getWorldDirection(this._look).y > -0.85;
    const { width, depth, height } = this.room.size;
    let sum = width * 7 + depth * 13 + height * 17;
    for (const f of fixtures) if (hangs(f)) { f.getPosition(this._p); sum = (sum * 31 + Math.round(this._p.x * 100) * 73 + Math.round(this._p.y * 100) * 179 + Math.round(this._p.z * 100) * 283 + 11) % 9007199254; }
    const now = this.clock();
    if (sum === this._sum || now < this._next) return;
    this._sum = sum;
    this._build(fixtures.filter(hangs).map((f) => { f.getPosition(this._p); return { x: this._p.x, y: this._p.y, z: this._p.z }; }));
    const ms = this.clock() - now;
    this._next = ms > 3 ? now + ms * 9 : 0;
  }

  _build(points) {
    const { width, depth, height } = this.room.size, bars = new Bars();
    for (const p of points) if (p.y < LOW && p.y > 0.15) { bars.add(p.x, 0, p.z, p.x, p.y, p.z, 0.02); for (const [x, z] of [[0.3, 0], [-0.3, 0], [0, 0.3], [0, -0.3]]) bars.add(p.x, 0.02, p.z, p.x + x, 0.02, p.z + z, 0.02); }
    for (const l of trussLines(points.filter((p) => p.y >= LOW))) {
      const across = l.along === 'x', half = (across ? width : depth) / 2 - 0.1, h = WIDE / 2;
      const y0 = l.y + OVER, y1 = y0 + WIDE;
      let a = Math.max(-half, l.from - END), b = Math.min(half, l.to + END);
      if (b - a < 2) { const m = Math.max(1 - half, Math.min(half - 1, (a + b) / 2)); a = m - 1; b = m + 1; }
      const bar = (s0, y, o0, s1, yy, o1, r) => (across ? bars.add(s0, y, l.at + o0, s1, yy, l.at + o1, r) : bars.add(l.at + o0, y, s0, l.at + o1, yy, s1, r));
      for (const o of [-h, h]) for (const y of [y0, y1]) bar(a, y, o, b, y, o, 0.022); // the four long tubes
      const n = Math.max(1, Math.round((b - a) / BAY)), step = (b - a) / n;
      for (let i = 0; i <= n; i++) {
        const s = a + i * step, t = s + step, up = i % 2;
        if (!(i % 4) || i === n) { bar(s, y0, -h, s, y0, h, 0.01); bar(s, y1, -h, s, y1, h, 0.01); for (const o of [-h, h]) bar(s, y0, o, s, y1, o, 0.01); }
        if (i === n) break;
        for (const o of [-h, h]) bar(s, up ? y1 : y0, o, t, up ? y0 : y1, o, 0.01);
        for (const y of [y0, y1]) bar(s, y, up ? h : -h, t, y, up ? -h : h, 0.01);
      }
      for (const p of l.on) bars.add(p.x, p.y, p.z, p.x, y0, p.z, 0.025); // the clamps
      if (y1 < height - 0.03) for (const s of [a + 0.5, b - 0.5]) bar(s, y1, 0, s, height, 0, 0.006); // wires to the ceiling
    }
    this.mesh.geometry.dispose();
    this.mesh.geometry = bars.geometry();
  }
}
