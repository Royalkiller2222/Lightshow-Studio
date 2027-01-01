// The 3D view's own helpers that need no graphics card.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { Sharpness } from '../src/viz/Sharpness.js';
import { Truss, trussLines } from '../src/viz/Truss.js';
import { Views } from '../src/viz/Views.js';
import { SPAN, THROW } from '../src/laser/frame.js';

/** Draw for `secs`; a frame takes cpu + gpu × the pixels drawn, at least one refresh. */
const run = (s, secs, { cpu = 4, gpu = 10, refresh = 1000 / 60 }) => { let t = 0; while (t < secs * 1000) { const ms = Math.max(refresh, cpu + gpu * s.scale ** 2); t += ms; s.frame(ms); } return s.scale; };

test('a fast computer draws every pixel', () => {
  assert.equal(run(new Sharpness(), 60, { gpu: 10 }), 1);
});

test('a slow one draws fewer, just enough of them', () => {
  const s = new Sharpness(), scale = run(s, 30, { gpu: 40 });
  assert.ok(scale < 1 && 4 + 40 * scale ** 2 <= 1000 / 42, String(scale));
  assert.equal(run(s, 60, { gpu: 40 }), scale); // and leaves it there
  s.reset(); // (the view got smaller)
  assert.equal(run(s, 30, { gpu: 10 }), 1);
});

test('when the pixels are not the problem it goes back to sharp, and hardly ever tries again', () => {
  const s = new Sharpness();
  run(s, 6, { cpu: 40, gpu: 0.5 });
  assert.equal(s.scale, 1);
  let soft = 0, changes = 0;
  for (let i = 0; i < 25 * 600; i++) { if (s.frame(40.5)) changes++; if (s.scale < 1) soft++; } // ten minutes
  assert.ok(soft / (25 * 600) < 0.03 && changes <= 10, `soft ${soft} frames, ${changes} changes`);
});

test('a heavy part that starts in the middle of a look is still judged right', () => {
  for (let quiet = 5; quiet < 7; quiet += 0.13) { // wherever the drop comes
    const s = new Sharpness(), pc = { gpu: 36, cpu: 4 };
    run(s, quiet, { gpu: 5, cpu: 4 });
    assert.equal(s.scale, 1);
    run(s, 12, pc);
    const ms = pc.cpu + pc.gpu * s.scale ** 2;
    assert.ok(ms < 24, `the drop after ${quiet.toFixed(2)} s: ${ms.toFixed(0)} ms a frame at ${s.scale}`);
  }
});

test('a pause is not a slow frame; fixed settings stay fixed', () => {
  const s = new Sharpness();
  for (let i = 0; i < 100; i++) s.frame(900);
  assert.equal(s.scale, 1);
  assert.equal(run(new Sharpness('full'), 30, { gpu: 90 }), 1);
  assert.equal(run(new Sharpness('light'), 30, { gpu: 1 }), 0.65);
  assert.equal(new Sharpness('nonsense').mode, 'auto');
});

test('a truss for every row of lights, whichever way it runs', () => {
  const at = (x, z, y = 5.4) => ({ x, y, z });
  const front = [at(-4, -3), at(-1.5, -3), at(1.5, -3.1), at(4, -3)], back = [at(-4.6, -7.5, 5.2), at(0, -7.5, 5.2), at(4.6, -7.5, 5.2)], side = [at(-6.5, -5), at(-6.5, 0), at(-6.5, 5)];
  const lines = trussLines([...front, ...back, ...side, at(2, 6)]);
  assert.deepEqual(lines.map((l) => [l.along, l.on.length]), [['x', 4], ['x', 3], ['z', 3], ['x', 1]]);
  assert.deepEqual([lines[0].from, lines[0].to], [-4, 4]);
  assert.equal(lines.reduce((n, l) => n + l.on.length, 0), 11); // everything hangs somewhere, once
  assert.deepEqual(trussLines([]), []);
});

test('the truss is rebuilt when something moves, and only then', () => {
  const lights = [[-3, 5.4, -3], [3, 5.4, -3], [0, 1.2, -6]].map((p) => ({ p, getPosition(v) { return v.set(...this.p); } })), camera = new THREE.PerspectiveCamera();
  let now = 0;
  const t = new Truss(new THREE.Scene(), { size: { width: 14, depth: 18, height: 6 } }, () => now), frame = () => { now += 16; t.update(lights, () => true, camera); return t.mesh.geometry; };
  const first = frame();
  assert.ok(first.index.count > 100 && first.attributes.position.array.every(Number.isFinite));
  assert.equal(frame(), first);
  lights[0].p[0] = -4;
  assert.notEqual(frame(), first);
  lights.length = 0;
  assert.equal(frame().index.count, 0);
  camera.lookAt(0, -1, 0); // from straight above it would hide the lights under it
  frame();
  assert.equal(t.mesh.visible, false);
});

test('the wall in front of the lasers: only for lasers that stand together, all of a figure fits on it, and it goes again', () => {
  const room = { size: { width: 14, depth: 18, height: 6 } }, scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(), controls = { target: new THREE.Vector3(), update() {}, addEventListener() {} };
  let middle = null, above = false;
  const views = new Views(camera, controls, room, () => middle && { at: middle, above }, scene), walls = () => scene.children.length;
  assert.ok(!views.has('wall') && views.has('top'));
  views.go('wall', { now: true });
  assert.ok(views.current === 'audience' && !walls(), 'no lasers in the middle: there is no such view');
  middle = [0, 1.82, -7.5];
  views.go('wall', { now: true });
  assert.ok(views.has('wall') && walls() === 1 && views.wall < 9);
  const up = (0.9 * SPAN * (views.wall - middle[2])) / THROW;
  assert.ok(middle[1] - up > 0 && middle[1] + up < 6 && up > 1.4, `${up.toFixed(2)} m up and down`);
  assert.ok(camera.position.z < views.wall && camera.position.z > middle[2], 'between the lasers and the wall');
  middle = [0, 1.2, -3]; views.refresh();
  assert.ok(walls() === 1 && views.wall > -3, 'the lasers were moved: so is the wall');
  // above people: from their lower edge, which is level, up to the ceiling
  middle = [0, 3.2, -7.5]; above = true; views.refresh();
  const top = 3.2 + (2 * 0.5 * SPAN * (views.wall - middle[2])) / THROW;
  assert.ok(top > 5 && top < 6.2, `up to ${top.toFixed(2)} m`);
  views.go('audience', { now: true });
  assert.ok(!walls() && views.wall === null);
  assert.ok(camera.position.y < 2 && controls.target.y > 3.2, 'standing on the floor, looking up at them');
});
