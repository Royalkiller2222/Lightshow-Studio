// Laser projector: a *vector projector* for laser cues, and a simple DMX laser.
//
// Laser cues: `this.laser` (a LaserRig mounted on the fixture, aimed forward
// and slightly down) draws whatever the laser tracks that target it play, after
// this projector's output settings (`this.laserOut`: size, position, flip,
// brightness limit). A real laser connected to it (laser/RealLasers.js) draws the same.
//
// DMX (a look on the "Lasers" group, or a console): 6 channels — Dimmer, Red,
// Green, Blue, Speed, Spread — drive a ring of beams pointing down over the
// floor. Speed sets how fast it turns, Spread how wide it opens. (That one is for lasers
// with DMX only: a real one that draws the laser cues doesn't get it.)

import * as THREE from 'three';
import { Fixture } from './Fixture.js';
import { LaserRGB } from './FixtureProfile.js';
import { LaserRig } from '../laser/LaserRig.js';
import { defaultOutput } from '../laser/palettes.js';
import { SPAN, THROW } from '../laser/frame.js';

const bodyMaterial = new THREE.MeshStandardMaterial({
  color: 0x1b1b20, roughness: 0.5, metalness: 0.5,
});

const BEAMS = 18;
const RING = { strokes: Array.from({ length: BEAMS }, (_, i) => { const a = (i / BEAMS) * Math.PI * 2; return [[Math.cos(a), Math.sin(a)]]; }) };
const MIN_HALF = THREE.MathUtils.degToRad(5);
const MAX_HALF = THREE.MathUtils.degToRad(40);

export class LaserProjector extends Fixture {
  constructor(hub, scene, opts = {}) {
    super(hub, opts.universe ?? 1, opts.startAddress ?? 1, opts.profile ?? LaserRGB);
    this.scene = scene;
    this._sweep = 0;

    this.root = new THREE.Group();
    this.root.position.copy(opts.position ?? new THREE.Vector3());
    this.root.userData.fixture = this;
    this.pickRoot = this.root;
    scene.add(this.root);

    const body = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.16, 0.22), bodyMaterial);
    this.root.add(body);

    // Bright lens dot at the emission point.
    this.lensMaterial = new THREE.MeshBasicMaterial({ color: 0x000000 });
    const lens = new THREE.Mesh(new THREE.SphereGeometry(0.05, 12, 12), this.lensMaterial);
    lens.position.y = -0.08;
    this.root.add(lens);

    // The DMX laser: straight down, whatever way the fixture's cues are aimed.
    this.ring = new LaserRig(this.root, { position: new THREE.Vector3(0, -0.08, 0), tilt: Math.PI / 2, body: false });
    this._ringP = { size: 1, rotZ: 0, color: [1, 1, 1], brightness: 0 };

    // Vector projector head (laser cues). Mounted on root so it follows the
    // fixture's position and mount rotation; no housing of its own.
    this.laser = new LaserRig(this.root, { position: new THREE.Vector3(0, -0.02, 0.12), tilt: 0.32, body: false });
    this.laserOut = defaultOutput();
  }

  update(dt) {
    const level = this.attr01('Dimmer');
    const r = this.attr01('Red'), g = this.attr01('Green'), b = this.attr01('Blue');
    const peak = Math.max(r, g, b);
    const on = level > 0.003 && peak > 0.003;

    this.lensMaterial.color.setRGB(r * level, g * level, b * level);
    if (!on) { if (this.ring.active) this.ring.blank(); return; }

    const half = MIN_HALF + (MAX_HALF - MIN_HALF) * this.attr01('Spread');
    this._sweep = (this._sweep + (0.2 + 2.6 * this.attr01('Speed')) * dt) % (Math.PI * 2);
    const p = this._ringP;
    p.size = (Math.tan(half) * THROW) / SPAN;
    p.rotZ = this._sweep;
    p.color = [r / peak, g / peak, b / peak]; // the hue; the dimmer sets how bright
    p.brightness = level;
    this.ring.show(RING, p);
  }

  getPosition(target) {
    return target.copy(this.root.position);
  }

  setPosition(v) {
    this.root.position.copy(v);
  }

  _rotObject() {
    return this.root;
  }

  dispose() {
    this.laser.dispose(); // (they share materials with every other projector)
    this.ring.dispose();
    this.root.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
      if (o.material && o.material !== bodyMaterial) o.material.dispose();
    });
    this.scene.remove(this.root);
  }
}
