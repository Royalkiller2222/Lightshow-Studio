// The rig: every fixture in the venue plus its patch entry. Adding a fixture
// auto-patches it to the first free addresses (so beginners never have to think
// about DMX), names it ("Moving head 3") and, when it isn't told where, puts it
// in the next free spot of the room; removing one tears down its 3D objects and
// unlinks its mirror twin.

import * as THREE from 'three';
import { fixtureType } from '../fixtures/registry.js';
import { normalizeOutput } from '../laser/palettes.js';
import { normalizeChannels } from '../fixtures/FixtureProfile.js';

export class Rig {
  constructor({ hub, scene, patch, room }) {
    this.room = room;
    this.hub = hub;
    this.scene = scene;
    this.patch = patch;
    this.fixtures = [];      // live array shared with the engine, tools and renderer loop
    this.onRemoved = null;   // (fx) => void — lets the edit tools drop a stale selection
  }

  /** "Moving head 3": one more than the highest number in use. */
  _nextName(type) {
    let n = 0;
    for (const e of this.patch.entries) if (e.fixture.typeKey === type.key) n = Math.max(n, Number(/(\d+)\s*$/.exec(e.label)?.[1]) || 1);
    return `${type.label} ${n + 1}`;
  }

  /**
   * Where the next one of a type goes: on its row (truss: a bit upstage; lasers
   * and floor pieces: at the back), from the middle outwards, the first place
   * nothing stands. pair: a place off the centre line, for a mirrored pair.
   */
  freeSpot(typeKey, pair = false) {
    const type = fixtureType(typeKey), { width, depth, height } = this.room.size;
    const y = type.onTruss ? height - 0.6 : 0, back = -depth / 2 + 1.5, v = new THREE.Vector3();
    const first = typeKey === 'laser' || !type.onTruss ? back : Math.max(back + 1, -depth / 6);
    const free = (x, z) => !this.fixtures.some((f) => { f.getPosition(v); return Math.abs(v.x - x) < 0.6 && Math.abs(v.z - z) < 0.6 && Math.abs(v.y - y) < 0.8; });
    for (let row = 0; row < 40; row++) {
      const z = first + (row % 2 ? 1 : -1) * Math.ceil(row / 2) * 1.5;
      if (Math.abs(z) > depth / 2 - 0.5) continue;
      for (let x = pair ? 1.5 : 0; x <= width / 2 - 0.5; x += 1.5) {
        if (free(x, z) && (!pair || free(-x, z))) return new THREE.Vector3(x, y, z);
        if (!pair && x > 0 && free(-x, z)) return new THREE.Vector3(-x, y, z);
      }
    }
    return new THREE.Vector3(pair ? 1.5 : 0, y, first); // a full house
  }

  /**
   * Hang a laser the way its real one hangs: { height (of the lens), up (which way up is, as
   * it sees it) }. Where it stands and which way it faces stay as they are.
   */
  hangLike(fx, { height, up }) {
    const g = fx.laser.group, v = new THREE.Vector3(0, 0, 1);
    fx.root.updateWorldMatrix(true, true);
    v.applyQuaternion(g.getWorldQuaternion(new THREE.Quaternion()));
    const turn = new THREE.Euler(Math.asin(Math.min(1, Math.max(-1, -up[2]))), Math.atan2(v.x, v.z), Math.atan2(up[0], up[1]), 'YXZ');
    const q = new THREE.Quaternion().setFromEuler(turn).multiply(g.quaternion.clone().invert()), e = new THREE.Euler().setFromQuaternion(q);
    fx.setRotation([e.x, e.y, e.z]);
    fx.root.updateWorldMatrix(true, true);
    const p = fx.getPosition(new THREE.Vector3());
    p.y = Math.min(this.room.size.height - 0.1, Math.max(0.1, p.y + height - g.getWorldPosition(v).y));
    fx.setPosition(p);
    fx.root.updateWorldMatrix(true, true);
  }

  /** Create a fixture of `typeKey`, patched to the first free addresses. */
  spawn(typeKey, position = null, { startAddress = null, label = null } = {}) {
    const type = fixtureType(typeKey);
    if (!type) return null;
    const name = label ?? this._nextName(type);
    const fx = type.create(this.hub, this.scene, { universe: 1, position: position ?? this.freeSpot(typeKey) });
    fx.typeKey = typeKey;
    if (startAddress != null) fx.startAddress = startAddress;
    else if (fx.channelCount > 0) ({ universe: fx.universe, address: fx.startAddress } = this.patch.nextFree(fx.channelCount));
    this.fixtures.push(fx);
    this.patch.addFixture(fx, name);
    return fx;
  }

  /** Place one fixture per point (drag-drop). Two points = a linked mirror pair. */
  place(typeKey, points) {
    const made = points.map((p) => this.spawn(typeKey, new THREE.Vector3(p.x, p.y, p.z))).filter(Boolean);
    if (made.length === 2) {
      made[0].mirror = made[1];
      made[1].mirror = made[0];
      // A mirrored pair of laser projectors also mirrors what they draw.
      if (made[1].laserOut) made[1].laserOut.flipX = true;
    }
    return made;
  }

  remove(fx) {
    const index = this.patch.entries.findIndex((e) => e.fixture === fx);
    if (index < 0) return;
    this.patch.remove(index);
    this.onRemoved?.(fx); // clear selection/gizmo before teardown
    if (fx.mirror) fx.mirror.mirror = null; // unlink the surviving twin
    const i = this.fixtures.indexOf(fx);
    if (i >= 0) this.fixtures.splice(i, 1);
    fx.dispose?.();
  }

  labelOf(fx) {
    return this.patch.entries.find((e) => e.fixture === fx)?.label ?? 'Fixture';
  }

  hasType(pred) { return this.fixtures.some(pred); }

  /** Remove everything (project load). */
  clear() {
    for (const fx of this.fixtures.slice()) { this.onRemoved?.(fx); fx.dispose?.(); }
    this.fixtures.length = 0;
    this.patch.clear();
  }

  /** Rebuild one fixture from a saved project entry. Only real numbers get in: a show file can hold anything. */
  restore(f) {
    const type = f && fixtureType(f.type);
    if (!type) return null;
    const three = (a) => Array.isArray(a) && a.length === 3 && a.every(Number.isFinite);
    const whole = (v, hi) => Number.isInteger(v) && v >= 1 && v <= hi;
    const pos = three(f.pos) ? f.pos.map((v) => Math.min(1000, Math.max(-1000, v))) : [0, 0, 0];
    const fx = type.create(this.hub, this.scene, { universe: whole(f.universe, 63999) ? f.universe : 1, position: new THREE.Vector3(...pos) });
    const own = normalizeChannels(f.channels, fx.stock);
    if (own) fx.useChannels(own);
    if (whole(f.startAddress, 512)) fx.startAddress = f.startAddress;
    else if (fx.channelCount > 0) ({ universe: fx.universe, address: fx.startAddress } = this.patch.nextFree(fx.channelCount)); // (a ready-made rig leaves the address to us)
    fx.typeKey = f.type;
    if (three(f.rot)) fx.setRotation(f.rot);
    else if (Number.isFinite(f.yaw)) fx.setRotation([0, f.yaw, 0]); // back-compat
    if (fx.laserOut) fx.laserOut = normalizeOutput(f.laser);
    this.fixtures.push(fx);
    this.patch.addFixture(fx, typeof f.label === 'string' && f.label.trim() ? f.label.slice(0, 200) : this._nextName(type));
    return fx;
  }
}
