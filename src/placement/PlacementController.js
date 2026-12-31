// Viewport placement: drag a fixture card from the Build library into the
// venue to create it (mirrored across centre by default, snapped to the grid).
// A ghost preview shows where things will land. Repositioning existing
// fixtures is handled by the Move/Rotate gizmo in EditTools.

import * as THREE from 'three';
import { placementPoints } from './placement.js';

export class PlacementController {
  constructor({ canvas, camera, controls, scene, fixtures, fixtureType, onPlace, room, grid = 0.5, trussY = 5.4, getMirror = () => true }) {
    this.canvas = canvas;
    this.camera = camera;
    this.controls = controls;
    this.scene = scene;
    this.fixtures = fixtures; // same array app mutates; stays current
    this.fixtureType = fixtureType;
    this.onPlace = onPlace;
    this.room = room; // { size } — things land inside it
    this.grid = grid;
    this.trussY = trussY;
    this.getMirror = getMirror;

    this.raycaster = new THREE.Raycaster();
    this.floor = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    this._ndc = new THREE.Vector2();
    this._hit = new THREE.Vector3();
    this._tmp = new THREE.Vector3();

    this._pendingType = null; // type key cached on dragstart (DnD data isn't readable during dragover)

    this._buildPreview();

    canvas.addEventListener('dragover', (e) => this._onDragOver(e));
    canvas.addEventListener('drop', (e) => this._onDrop(e));
    canvas.addEventListener('dragleave', () => this._hidePreview());
  }

  setPendingType(key) {
    this._pendingType = key || null;
  }

  setTrussY(y) {
    this.trussY = y;
  }

  // ---- preview markers ----
  _buildPreview() {
    this.preview = new THREE.Group();
    this.preview.visible = false;

    const disc = (color) => {
      const m = new THREE.Mesh(
        new THREE.RingGeometry(0.18, 0.32, 28),
        new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.85, side: THREE.DoubleSide, depthWrite: false })
      );
      m.rotation.x = -Math.PI / 2;
      m.position.y = 0.02;
      return m;
    };
    this.discA = disc(0x66ccff);
    this.discB = disc(0xff9966);

    const lineGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(0, 0.02, -40),
      new THREE.Vector3(0, 0.02, 40),
    ]);
    this.centerLine = new THREE.Line(lineGeo, new THREE.LineBasicMaterial({ color: 0x4a6a8a, transparent: true, opacity: 0.55 }));

    this.preview.add(this.discA, this.discB, this.centerLine);
    this.scene.add(this.preview);
  }

  _showPreview(point, mirror) {
    const pts = placementPoints(point, { mirror, grid: this.grid });
    this.preview.visible = true;
    const y = Math.max(0.02, point.y);
    this.discA.position.set(pts[0].x, y, pts[0].z);
    this.discB.visible = pts.length > 1;
    if (pts.length > 1) this.discB.position.set(pts[1].x, y, pts[1].z);
    this.centerLine.visible = mirror;
  }

  _hidePreview() {
    this.preview.visible = false;
  }

  // ---- raycasting helpers ----
  _ndcFrom(e) {
    const r = this.canvas.getBoundingClientRect();
    this._ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    return this._ndc;
  }

  /**
   * Where a fixture dropped here goes: under the mouse at the height it hangs
   * (truss) or stands (floor), and always inside the room.
   */
  _point(e, onTruss) {
    this.raycaster.setFromCamera(this._ndcFrom(e), this.camera);
    const ray = this.raycaster.ray, y = onTruss ? this.trussY : 0;
    this.floor.constant = -y;
    // (looking up at a truss, or down past it, the ray may miss that height: take the floor under the mouse, else straight ahead)
    let p = ray.intersectPlane(this.floor, this._hit);
    if (!p) { this.floor.constant = 0; p = ray.intersectPlane(this.floor, this._hit) || ray.at(8, this._hit); }
    const { width, depth } = this.room.size, in_ = (v, half) => Math.max(-half, Math.min(half, v));
    return { x: in_(p.x, Math.floor(width - 0.6) / 2), y, z: in_(p.z, Math.floor(depth - 0.6) / 2) };
  }

  // ---- drag-in placement ----
  _onDragOver(e) {
    // Only fixture drags (which announce their type on dragstart) drop here —
    // library patterns/effects belong on the timeline, not in the venue.
    if (!this._pendingType) { this._hidePreview(); return; }
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
    this._showPreview(this._point(e, !!this.fixtureType(this._pendingType)?.onTruss), this.getMirror());
  }

  _onDrop(e) {
    if (!this._pendingType) return; // not a fixture
    e.preventDefault();
    const key = this._pendingType;
    this._pendingType = null;
    this._hidePreview();

    const type = this.fixtureType(key);
    if (!type) return;
    const pts = placementPoints(this._point(e, type.onTruss), { mirror: this.getMirror(), grid: this.grid });
    this.onPlace(key, pts);
  }
}
