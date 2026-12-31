// Laser patterns, the frame a projector draws, moves with the music, keyframes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { PATTERNS, patternStrokes, hasFlow } from '../src/laser/patterns.js';
import { LaserFrame, buildFrame, galvoMap, MAX_SEGS, MAX_DOTS } from '../src/laser/frame.js';
import { MOVES, applyMoves, normalizeMoves, newMove } from '../src/laser/moves.js';
import { setKey, evalEnvelope, valueAt, clearKeys, loadAnim } from '../src/laser/envelopes.js';
import { laserParams } from '../src/show/ShowEngine.js';
import { laserSpots, matchSpots, LASER_COUNTS } from '../src/core/rigs.js';
import { levelsAt, songLevels } from '../src/audio/levels.js';
import { demoBuffer, BAR } from './lib/song.mjs';

const finite = (f) => { for (let i = 0; i < f.nSeg * 12; i++) if (!Number.isFinite(f.segs[i])) return false; for (let i = 0; i < (f.nDot + f.nAnchor) * 6; i++) if (!Number.isFinite(f.dots[i])) return false; return true; };

test('every pattern stays inside the frame, at any moment', () => {
  for (const p of PATTERNS) {
    for (let u = 0; u < 2; u += 0.037) {
      for (const s of patternStrokes(p, { phase: hasFlow(p) ? u : null })) for (const [x, y] of s) assert.ok(Math.abs(x) <= 1.001 && Math.abs(y) <= 1.001, `${p.key} at ${u}: ${x}, ${y}`);
    }
  }
});

test('every pattern draws something, with good numbers, whatever the parameters', () => {
  const f = new LaserFrame();
  for (const p of PATTERNS) {
    for (const size of [0, 0.3, 1, 2]) for (const rotY of [0, 1.2, -3]) for (const points of [0.02, 1]) for (const scan of [0.1, 1]) {
      buildFrame(f, p, { ...laserParams(), size, rotY, points, scan }, null, { phase: 0.3 });
      assert.ok(finite(f), p.key);
      assert.ok(f.nSeg <= MAX_SEGS && f.nDot + f.nAnchor <= MAX_DOTS, p.key);
      if (size === 1 && rotY === 0) assert.ok(f.nSeg + f.nDot > 0, `${p.key} draws nothing`);
    }
  }
});

test('a dark cue draws nothing; a projector flips and limits', () => {
  const f = new LaserFrame(), fan = PATTERNS.find((p) => p.key === 'beam-fan');
  buildFrame(f, fan, { ...laserParams(), brightness: 0 });
  assert.equal(f.nDot, 0);
  buildFrame(f, fan, { ...laserParams() }, { size: 1, limit: 0.5 });
  assert.equal(f.br, 0.5);
  const o = { x: 0, y: 0 };
  galvoMap({ size: 1, posX: 0.25 }, { size: 1, flipX: true })([0.5, 0.2], o);
  assert.ok(Math.abs(o.x + 0.75) < 1e-9 && Math.abs(o.y - 0.2) < 1e-9);
});

test('moves: loudest on the beat, the same every time, never out of range', () => {
  const at = (moves, beat, hear) => applyMoves(moves, laserParams(), beat, hear);
  assert.ok(at({ pulse: { amount: 1, every: 1 } }, 4).size > at({ pulse: { amount: 1, every: 1 } }, 4.5).size * 1.3);
  assert.ok(at({ flash: { amount: 1, every: 1 } }, 7).brightness > 0.99 && at({ flash: { amount: 1, every: 1 } }, 7.9).brightness < 0.1);
  assert.ok(at({ follow: { amount: 1, to: 'bass' } }, 0, { bass: 1, mid: 0, high: 0 }).brightness > at({ follow: { amount: 1, to: 'bass' } }, 0, { bass: 0.1, mid: 1, high: 1 }).brightness);
  for (const m of MOVES) {
    for (let b = -3; b < 40; b += 0.13) {
      const p = at({ [m.key]: { ...newMove(m.key), amount: 1 } }, b, { bass: 0.5, mid: 0.5, high: 0.5 });
      assert.deepEqual(p, at({ [m.key]: { ...newMove(m.key), amount: 1 } }, b, { bass: 0.5, mid: 0.5, high: 0.5 }));
      for (const k in p) if (k !== 'color') assert.ok(Number.isFinite(p[k]), `${m.key}.${k}`);
      assert.ok(p.brightness >= 0 && p.brightness <= 1 && p.size >= 0 && p.size <= 3);
    }
  }
});

test('moves from a file: nonsense is dropped or set right', () => {
  assert.equal(normalizeMoves(null), undefined);
  assert.equal(normalizeMoves({ dance: { amount: 1 } }), undefined);
  assert.deepEqual(normalizeMoves({ pulse: { amount: 9, every: 0.33 }, spin: { dir: -1, every: 8 } }), { pulse: { amount: 1, every: 1 }, spin: { amount: 1, every: 8, dir: -1 } });
});

test('keyframes: hold at the ends, blend between, one key per moment', () => {
  const cue = { duration: 4, params: laserParams() };
  setKey(cue, 'size', 0.25, 1);
  setKey(cue, 'size', 0.75, 2);
  assert.equal(valueAt(cue, 'size', 0), 1);
  assert.equal(valueAt(cue, 'size', 0.5), 1.5);
  assert.equal(valueAt(cue, 'size', 1), 2);
  setKey(cue, 'size', 0.7501, 3);
  assert.equal(cue.anim.size.keys.length, 2);
  clearKeys(cue, 'size', 0.5);
  assert.equal(cue.params.size, 2);
  assert.equal(evalEnvelope({ ease: 'step', keys: [{ t: 0, v: 1 }, { t: 1, v: 2 }] }, 0.99), 1);
});

test('keyframes on neighbouring beats of a long cue stay apart', () => {
  const cue = { duration: 240, params: laserParams() }, beat = 60 / 128;
  for (let i = 0; i < 8; i++) setKey(cue, 'size', (i * beat) / 240, i);
  assert.equal(cue.anim.size.keys.length, 8);
});

test('keyframes from a file: unknown parameters and bad keys are dropped, Flow has none', () => {
  assert.equal(loadAnim({ flow: { keys: [{ t: 0, v: 1 }] }, nope: { keys: [{ t: 0, v: 1 }] }, size: { keys: [{ t: 'x', v: 1 }] } }), undefined);
  assert.deepEqual(loadAnim({ size: { ease: 'odd', keys: [{ t: 2, v: 1 }, { t: 0, v: 3 }] } }).size, { ease: 'linear', keys: [{ t: 0, v: 3 }, { t: 1, v: 1 }] });
});

test('ready-made rigs: inside the room, symmetrical, and recognised again', () => {
  for (const room of [{ width: 14, depth: 18, height: 6 }, { width: 8, depth: 10, height: 3.5 }]) {
    for (const n of LASER_COUNTS) {
      const spots = laserSpots(n, room);
      assert.equal(spots.length, n);
      for (const { pos: [x, y, z] } of spots) assert.ok(Math.abs(x) < room.width / 2 && y > 0 && y < room.height && Math.abs(z) < room.depth / 2);
      assert.ok(Math.abs(spots.reduce((s, p) => s + p.pos[0], 0)) < 1e-9);
      assert.equal(matchSpots(spots, room), n);
      const moved = structuredClone(spots); moved[0].pos[0] += 0.5;
      assert.equal(matchSpots(moved, room), null);
    }
  }
});

test('sound levels: the bass is up on a kick and down between kicks', () => {
  const l = songLevels(demoBuffer());
  let on = 0, off = 0;
  for (let q = 0; q < 16; q++) { const t = 13 * BAR + (q * BAR) / 4; on += levelsAt(l, t + 0.03).bass; off += levelsAt(l, t - 0.03).bass; }
  assert.ok(on / 16 > 0.75 && off < on * 0.75, `${on / 16} ${off / 16}`);
  assert.ok(levelsAt(l, 21.5 * BAR).bass < 0.2, 'no bass in the break');
});
