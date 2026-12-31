// One laser projector's output, drawn two ways from the same frame data
// (laser/frame.js): light in the hazy room — sheets, solid beams, the lines
// they leave where they land, the glare in the lens (materials and geometry:
// viz/laserLight.js) — and a flat galvo preview drawn on demand into a canvas.
//
// Every Laser fixture in the rig carries one, mounted on the fixture so it
// moves and rotates with it. A show with no Laser fixtures uses a standalone
// "default projector" at the back of the room, so laser cues always draw.

import * as THREE from 'three';
import { LaserFrame, buildFrame, drawFrame, SEG_STRIDE, DOT_STRIDE } from './frame.js';
import { LASER_MATERIALS, createLensMaterials, sheetGeometry, traceGeometry, beamGeometry, spotGeometry, lensGeometry } from '../viz/laserLight.js';

export class LaserRig {
  /**
   * parent: the scene (standalone) or a fixture's root group.
   * opts: position, tilt (radians down from level), body (draw a housing; default true)
   */
  constructor(parent, opts = {}) {
    this.parent = parent;
    this.group = new THREE.Group();
    this.group.position.copy(opts.position ?? new THREE.Vector3(0, 5.2, -7.5));
    this.group.rotation.x = opts.tilt ?? 0.32; // aim forward + slightly down
    parent.add(this.group);

    if (opts.body !== false) {
      const body = new THREE.Mesh(
        new THREE.BoxGeometry(0.4, 0.2, 0.3),
        new THREE.MeshStandardMaterial({ color: 0x14141a, roughness: 0.5, metalness: 0.5 })
      );
      this.group.add(body);
      this._body = body;
    }

    this.frame = new LaserFrame();
    this._seg = new THREE.InstancedInterleavedBuffer(this.frame.segs, SEG_STRIDE, 1);
    this._dot = new THREE.InstancedInterleavedBuffer(this.frame.dots, DOT_STRIDE, 1);
    for (const b of [this._seg, this._dot]) b.setUsage(THREE.DynamicDrawUsage);

    const add = (geometry, material) => {
      const m = new THREE.Mesh(geometry, material);
      m.frustumCulled = false;
      m.visible = false;
      m.userData.ignorePick = true; // clicking a beam never grabs the fixture…
      m.raycast = () => {};         // …and there's nothing here to test
      this.group.add(m);
      return m;
    };
    this.sheets = add(sheetGeometry(this._seg), LASER_MATERIALS.sheet);
    this.traces = add(traceGeometry(this._seg), LASER_MATERIALS.trace);
    this.beams = add(beamGeometry(this._dot), LASER_MATERIALS.beam);
    this.spots = add(spotGeometry(this._dot), LASER_MATERIALS.spot);
    const [lens, aura] = createLensMaterials();
    this.lens = add(lensGeometry(), lens);
    this.aura = add(lensGeometry(), aura);

    this.blank();
  }

  /** True while a laser cue is being drawn (the preview shows "live"). */
  get active() { return this._on; }

  /** Show / hide the whole projector (the default one hides when the rig has its own). */
  setVisible(on) { this.group.visible = on; }

  blank() {
    this._on = false;
    this.frame.clear();
    for (const m of [this.sheets, this.traces, this.beams, this.spots, this.lens, this.aura]) m.visible = false;
  }

  /**
   * Draw `pattern` under cue params `p`, then the projector's output settings
   * `out` (optional). opts: { frame, text, phase } — see patternStrokes().
   */
  show(pattern, p, out = null, opts = {}) {
    const f = buildFrame(this.frame, pattern, p, out, opts);
    const beams = f.nDot + f.nAnchor;
    upload(this._seg, f.nSeg * SEG_STRIDE);
    upload(this._dot, beams * DOT_STRIDE);
    this.sheets.geometry.instanceCount = this.traces.geometry.instanceCount = f.nSeg;
    this.beams.geometry.instanceCount = beams;
    this.spots.geometry.instanceCount = f.nDot;
    this.sheets.visible = this.traces.visible = f.nSeg > 0;
    this.beams.visible = beams > 0;
    this.spots.visible = f.nDot > 0;

    const u = this.lens.material.uniforms, c = p.color || [1, 1, 1];
    u.uColor.value.setRGB(c[0], c[1], c[2], THREE.SRGBColorSpace);
    u.uLevel.value = f.br;
    u.uGlow.value = f.glow;
    this.lens.visible = f.br > 0.01;
    this.aura.visible = f.glow > 0.02;
    this._on = true;
  }

  /** The current frame, flat, into a 2D context. Additive: projectors can share a preview. */
  drawPreview(ctx, w, h) { if (this._on) drawFrame(ctx, this.frame, w, h); }

  dispose() {
    for (const m of [this.sheets, this.traces, this.beams, this.spots, this.lens, this.aura]) m.geometry.dispose();
    for (const m of [this.lens, this.aura]) m.material.dispose(); // (the other materials are shared by every projector)
    if (this._body) { this._body.geometry.dispose(); this._body.material.dispose(); }
    this.parent.remove(this.group);
  }
}

/** Send only the part of a buffer that's in use. */
function upload(buffer, count) {
  if (!count) return;
  buffer.clearUpdateRanges();
  buffer.addUpdateRange(0, count);
  buffer.needsUpdate = true;
}
