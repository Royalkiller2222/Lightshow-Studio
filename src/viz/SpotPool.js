// The real light that moving heads, PARs and battens throw on the floor and
// the walls. (Their beams in the haze are separate and cost next to nothing.)
//
// Every spotlight in a scene is paid for by every pixel, a couple of hundred
// don't fit in a shader at all, and three.js builds a new shader whenever the
// number of visible lights changes. So the fixtures don't own one each: they
// describe the light they give (`fx.pool`), and the brightest ones share a
// fixed set, always switched on, dimmed to zero when there's nothing to light.

import * as THREE from 'three';

const MAX = 16; // more than this many pools of light at once: the dimmest go without
const STEP = 4; // the set grows in steps, so adding one fixture rarely means a new shader

/** What a fixture tells about its light; it owns one of these. */
export function poolLight({ distance, penumbra }) {
  return { on: false, color: new THREE.Color(), intensity: 0, angle: 0.3, distance, penumbra, pos: new THREE.Vector3(), dir: new THREE.Vector3(0, -1, 0) };
}

export class SpotPool {
  constructor(scene) {
    this.scene = scene;
    this.spots = [];
  }

  _resize(n) {
    while (this.spots.length < n) {
      const s = new THREE.SpotLight(0xffffff, 0, 20, 0.3, 0.5, 1);
      s.castShadow = false;
      this.scene.add(s, s.target);
      this.spots.push(s);
    }
    while (this.spots.length > n) { const s = this.spots.pop(); this.scene.remove(s, s.target); s.dispose(); }
  }

  /** Per frame, after the fixtures have updated. */
  update(fixtures) {
    let count = 0;
    const lit = [];
    for (const f of fixtures) if (f.pool) { count++; if (f.pool.on) lit.push(f.pool); }
    this._resize(Math.min(MAX, Math.ceil(count / STEP) * STEP));
    if (lit.length > this.spots.length) lit.sort((a, b) => b.intensity - a.intensity);
    this.spots.forEach((s, i) => {
      const p = lit[i];
      if (!p) { s.intensity = 0; return; }
      s.color.copy(p.color);
      s.intensity = p.intensity;
      s.angle = p.angle;
      s.distance = p.distance;
      s.penumbra = p.penumbra;
      s.position.copy(p.pos);
      s.target.position.copy(p.pos).add(p.dir);
    });
  }
}
