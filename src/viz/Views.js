// Where you stand: the camera's ready-made views. "Audience" is the one a
// laser show is made for — in the room, looking at the stage, beams coming over
// your head. "Overview" looks in from outside, "Top" is the plan.
//
// Until you move the camera or pick a view yourself, it follows what you're
// doing: Build gets the overview (you're placing things), Program and Live the
// audience. After that it stays where you put it.
//
// Lasers that stand together in the middle (core/rigs.js middleSpots) want another
// place: right in front of them, eyes level with them, so that every beam runs from
// one point to the edges of the picture.

import * as THREE from 'three';

export const VIEWS = [
  { id: 'audience', icon: 'view-audience', label: 'Audience', hint: 'Stand in the crowd, looking at the stage' },
  { id: 'overview', icon: 'view-overview', label: 'Overview', hint: 'Look into the room from outside' },
  { id: 'top', icon: 'view-top', label: 'Top', hint: 'The plan: straight down' },
];

const MOVE = 0.75; // seconds to glide to another view
const FRONT = 5.2; // metres in front of lasers that stand together

export class Views {
  /** middle(): the point between lasers that stand together ([x, y, z]), or null. */
  constructor(camera, controls, room, middle = () => null) {
    this.camera = camera;
    this.controls = controls;
    this.room = room;
    this.middle = middle;
    this.own = false;    // the user has chosen where to look from
    this.current = null; // the view it stands in, null once it was moved
    this.listeners = new Set();
    this._go = null;
    controls.addEventListener('start', () => { this._go = null; this.own = true; this._set(null); });
  }

  onChange(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  _set(id) { if (id !== this.current) { this.current = id; for (const fn of this.listeners) fn(this); } }

  _place(id) {
    const { width: w, depth: d, height: h } = this.room.size;
    if (id === 'top') return { pos: [0, Math.max(w, d) * 1.12, 0.02], at: [0, 0, 0] };
    if (id === 'overview') { const k = Math.max(w / 14, d / 18, h / 6); return { pos: [11 * k, 7.5 * k, 14 * k], at: [0, h * 0.3, 0] }; }
    const m = this.middle();
    if (m) return { pos: [m[0], m[1], Math.min(d / 2 - 0.7, m[2] + FRONT)], at: m };
    // the crowd: near the back of the room, eyes on the stage. (The point it
    // turns about is a few metres ahead, so dragging looks around.)
    const pos = new THREE.Vector3(0.35, 1.7, d / 2 - 0.7), stage = new THREE.Vector3(0, h * 0.62, -d / 2 + 1.5);
    const at = stage.sub(pos).normalize().multiplyScalar(6).add(pos);
    return { pos: pos.toArray(), at: at.toArray() };
  }

  /** Go to a view. now: jump instead of gliding. */
  go(id, { now = false } = {}) {
    const p = this._place(id);
    const to = { pos: new THREE.Vector3(...p.pos), at: new THREE.Vector3(...p.at) };
    this._set(id);
    if (now) { this._go = null; this.camera.position.copy(to.pos); this.controls.target.copy(to.at); this.controls.update(); return; }
    this._go = { t: 0, from: { pos: this.camera.position.clone(), at: this.controls.target.clone() }, to };
  }

  /** The user picked it: it stays. */
  pick(id) { this.own = true; this.go(id); }

  /** The workspace changed: follow the task, unless the user has taken over. */
  follow(workspace) {
    if (this.own) return;
    const id = workspace === 'build' ? 'overview' : 'audience';
    if (id !== this.current) this.go(id);
  }

  /** The lasers stand somewhere else now: so does the audience. */
  refresh() { if (this.current === 'audience') this.go('audience'); }

  /** Start over: follow the task again (a new show). */
  reset(workspace, opts) { this.own = false; this.go(workspace === 'build' ? 'overview' : 'audience', opts); }

  update(dt) {
    const g = this._go;
    if (g) {
      g.t = Math.min(1, g.t + dt / MOVE);
      const f = g.t * g.t * (3 - 2 * g.t);
      this.camera.position.lerpVectors(g.from.pos, g.to.pos, f);
      this.controls.target.lerpVectors(g.from.at, g.to.at, f);
      if (g.t >= 1) this._go = null;
    }
    this.controls.update();
    if (this.camera.position.y < 0.25) this.camera.position.y = 0.25; // never under the floor
  }
}
