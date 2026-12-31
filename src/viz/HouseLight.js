// Toggleable "house light": a bright source hung at the centre of the venue
// that floods the whole room when on, so you can see the rig/geometry clearly
// A hemisphere light gives even fill, a point light adds a centre hotspot, and a
// small emissive bulb shows where it hangs. Not a DMX fixture — purely a
// viewport aid.
//
// While you build with it off, a dim work light takes its place: black lights in
// a black room can't be placed, and at this level the beams still show. It isn't
// part of the show (never saved, filmed or shown full screen).

import * as THREE from 'three';

const WORK = 0.3; // the work light, against the house light

export class HouseLight {
  constructor(scene) {
    this.scene = scene;
    this.on = false;
    this.work = 0; // 0..1, how far the work light is up

    this.group = new THREE.Group();
    scene.add(this.group);

    this.point = new THREE.PointLight(0xfff4e2, 0, 60, 1.0);
    this.group.add(this.point);

    this.hemi = new THREE.HemisphereLight(0xffffff, 0x3a3a44, 0);
    this.group.add(this.hemi);

    this.bulbMat = new THREE.MeshBasicMaterial({ color: 0x000000 });
    this.bulb = new THREE.Mesh(new THREE.SphereGeometry(0.13, 16, 16), this.bulbMat);
    this.group.add(this.bulb);

    this.setRoom(14, 18, 6);
    this._apply();
  }

  /** Re-hang the light when the room is resized. */
  setRoom(w, d, h) {
    const y = h - 0.4;
    this.point.position.set(0, y, 0);
    this.point.distance = Math.max(w, d) * 1.8;
    this.hemi.position.set(0, y, 0);
    this.bulb.position.set(0, y, 0);
  }

  setOn(on) {
    this.on = on;
    this._apply();
  }

  /** Every frame: the work light comes up and goes down softly. */
  updateWork(wanted, dt) {
    const to = wanted ? 1 : 0;
    if (this.work === to) return;
    this.work = to > this.work ? Math.min(1, this.work + dt * 4) : Math.max(0, this.work - dt * 4);
    this._apply();
  }

  _apply() {
    const level = this.on ? 1 : this.work * WORK;
    this.point.intensity = 90 * level;
    this.hemi.intensity = 2.4 * level;
    this.bulb.visible = level > 0; // (switched off it would be a black ball in the beams)
    this.bulbMat.color.set(0xfff4e2).multiplyScalar(level);
  }
}
