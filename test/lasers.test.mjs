// Laser patterns, the frame a projector draws, moves with the music, keyframes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { PATTERNS, patternStrokes, hasFlow } from '../src/laser/patterns.js';
import { LaserFrame, buildFrame, galvoMap, MAX_SEGS, MAX_DOTS } from '../src/laser/frame.js';
import { MOVES, applyMoves, normalizeMoves, newMove } from '../src/laser/moves.js';
import { LASER_PARAMS, setKey, evalEnvelope, valueAt, clearKeys, loadAnim } from '../src/laser/envelopes.js';
import { mixAt, paletteMix, paletteColor, lightOf, normalizeColorRef } from '../src/laser/palettes.js';
import { laserParams } from '../src/show/ShowEngine.js';
import { makeShow } from './lib/show.mjs';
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
  assert.deepEqual(loadAnim({ size: { ease: 'odd', keys: [{ t: 2, v: 1 }, { t: 0, v: 1.5 }] } }).size, { ease: 'linear', keys: [{ t: 0, v: 1.5 }, { t: 1, v: 1 }] });
  const { min, max } = LASER_PARAMS.find((p) => p.key === 'size');
  assert.deepEqual(loadAnim({ size: { keys: [{ t: 0, v: -1e9 }, { t: 1, v: 1e9 }] } }).size.keys.map((k) => k.v), [min, max], 'and nothing goes beyond what its slider can');
});

test('ready-made rigs: inside the room, symmetrical, and recognised again', () => {
  for (const room of [{ width: 14, depth: 18, height: 6 }, { width: 8, depth: 10, height: 3.5 }]) {
    for (const n of LASER_COUNTS) {
      const spots = laserSpots(n, room);
      assert.equal(spots.length, n);
      for (const { pos: [x, y, z] } of spots) assert.ok(Math.abs(x) < room.width / 2 && y > 0 && y < room.height && Math.abs(z) < room.depth / 2);
      assert.ok(Math.abs(spots.reduce((s, p) => s + p.pos[0], 0)) < 1e-9);
      assert.deepEqual(matchSpots(spots, room), { n, middle: false, above: false });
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

// ---- trails
const clip = (pattern, params = {}, more = {}) => ({ kind: 'laser', pattern, start: 2, duration: 4, params: { ...laserParams(), ...params }, ...more });
const byKey = (key) => PATTERNS.find((p) => p.key === key);
const beamsOf = (f) => Array.from({ length: f.nDot }, (_, i) => ({ x: f.dots[i * 6], y: f.dots[i * 6 + 1], rgb: [...f.dots.subarray(i * 6 + 2, i * 6 + 5)], w: f.dots[i * 6 + 5] }));
const piecesOf = (f) => Array.from({ length: f.nSeg }, (_, i) => { const s = f.segs.subarray(i * 12, i * 12 + 12); return { a: [s[0], s[1]], b: [s[2], s[3]], rgb: [...s.subarray(8, 11)], w: s[11], long: Math.hypot(s[2] - s[0], s[3] - s[1]) }; });

test('a trail: the way a beam has just come, fading, and nothing from before the clip', () => {
  const { engine } = makeShow(), draw = (c, t) => { const f = new LaserFrame(), { p, opts } = engine.moment(c, byKey(c.pattern), t, t * 2, null, 2); buildFrame(f, byKey(c.pattern), p, null, opts); return { f, past: opts.past }; };
  const spin = { moves: { spin: { amount: 1, every: 4, dir: 1 } } }, turning = (trail) => clip('twin-beams', { flow: 0, trail }, spin);
  const without = draw(turning(0), 4).f, { f, past } = draw(turning(0.7), 4);
  assert.equal(without.nSeg, 0);
  assert.ok(past.length > 10 && past.every((m, i) => m.age > (past[i - 1]?.age ?? 0) && m.age <= 1.001), 'newest first');
  const tail = piecesOf(f);
  assert.ok(tail.length > 10 && f.nDot > without.nDot, 'a line behind each beam, with beams in it');
  assert.ok(tail[0].w > 4 * tail.at(-1).w && tail[0].w <= 1, 'fading');
  // it follows the way: every piece lies on the circle the beams go round
  const r = Math.hypot(...[beamsOf(without)[0]].map((b) => [b.x, b.y])[0]);
  for (const s of tail) assert.ok(Math.abs(Math.hypot(...s.a) - r) < 0.02);
  // a clip that has just begun has hardly a trail; one that stands still has none
  assert.ok(draw(turning(0.7), 2.05).past.every((m) => m.age < 0.2));
  assert.equal(draw(clip('twin-beams', { flow: 0, trail: 1 }), 4).f.nSeg, 0);
  assert.equal(draw(clip('square', { flow: 0, trail: 1 }), 4).f.nSeg, draw(clip('square', { flow: 0 }), 4).f.nSeg, 'nor do lines that stand still');
  assert.ok(draw(clip('square', { flow: 0, trail: 1 }, spin), 4).f.nSeg > 2 * draw(clip('square', { flow: 0 }, spin), 4).f.nSeg, 'lines that turn leave copies');
});

test('a trail never joins two places a beam jumped between, and never needs too much room', () => {
  const { engine } = makeShow(), f = new LaserFrame();
  for (const p of PATTERNS) for (const flow of [1, 4]) for (let t = 2.02; t < 6; t += 0.37) {
    const c = clip(p.key, { flow, trail: 1 }, { moves: { spin: { amount: 1, every: 2, dir: -1 }, burst: { amount: 1 } } }), { p: now, opts } = engine.moment(c, p, t, t * 2.3, null, 2.3);
    buildFrame(f, p, now, null, opts);
    assert.ok(finite(f) && f.nSeg <= MAX_SEGS && f.nDot + f.nAnchor <= MAX_DOTS, `${p.key} at ${t.toFixed(2)}, flow ${flow}: ${f.nSeg} pieces, ${f.nDot} + ${f.nAnchor} beams`);
    if (p.opens && p.key !== 'frame') for (const s of piecesOf(f)) assert.ok(s.long < 0.56, `${p.key}: a jump of ${s.long.toFixed(2)}`);
  }
});

// ---- several colours at once
test('a mix: dealt out beam by beam, once round a closed line, and moving on with the beat', () => {
  const R = [1, 0, 0], B = [0, 0, 1], G = [0, 1, 0], f = new LaserFrame(), draw = (key, mix, more = {}) => buildFrame(f, byKey(key), { ...laserParams(), flow: 0, mix, ...more }, null, {}), near = (a, b) => a.every((v, i) => Math.abs(v - b[i]) < 0.02);
  const fan = beamsOf(draw('beam-fan', { colors: [R, B], shift: 0 }));
  fan.forEach((b, i) => assert.ok(near(b.rgb, i % 2 ? B : R)));
  assert.ok(near(beamsOf(draw('beam-fan', { colors: [R, B], shift: 1 }))[0].rgb, B), 'one place on');
  const ring = piecesOf(draw('cone', { colors: [R, G, B], shift: 0 }));
  for (const c of [R, G, B]) assert.ok(ring.some((s) => near(s.rgb, c) || s.rgb.every((v, i) => Math.abs(v - c[i]) < 0.12)), 'every colour is in it');
  assert.ok(ring.every((s, i) => s.rgb.every((v, k) => Math.abs(v - ring[(i + 1) % ring.length].rgb[k]) < 0.25)), 'they run into each other, also where it closes');
  assert.ok(ring.every((s) => Math.max(...s.rgb) > 0.95), 'no dark patches in between');
  // what belongs together has one colour
  const small = beamsOf(draw('small-rings', { colors: [R, G, B], shift: 0 }));
  for (let k = 0; k < 5; k++) assert.ok(small.slice(k * 6, k * 6 + 6).every((b) => near(b.rgb, [R, G, B][k % 3])));

  const pals = [{ id: 'p', name: 'P', colors: [R, G, B] }], ref = { palette: 'p', mode: 'mix', index: 2, of: [2, 0], every: 2, fade: false };
  assert.deepEqual(normalizeColorRef(ref, pals), ref);
  assert.deepEqual(normalizeColorRef({ palette: 'p', mode: 'mix', of: [1, -1, 'x', 99], every: 'often' }, pals), { palette: 'p', mode: 'mix', index: 0, of: [1], every: 0, fade: false });
  assert.deepEqual(paletteMix(pals, ref).colors, [B, R]);
  assert.deepEqual(paletteMix(pals, { palette: 'p', mode: 'mix' }).colors, [R, G, B], 'all of them, when it does not say');
  assert.deepEqual([0, 1.9, 2, 5].map((b) => mixAt(paletteMix(pals, ref), b).shift), [0, 0, 1, 2]);
  assert.equal(mixAt({ colors: [R, B], every: 2, fade: true }, 1).shift, 0.5);
  assert.equal(paletteMix(pals, { ...ref, palette: 'gone' }), null);
  assert.deepEqual(paletteColor(pals, ref), lightOf([B, R]));
});

test('rays and figures draw all sorts of things on the wall, not one circle', () => {
  const spread = (p) => { const r = [0, 0.2, 0.4].flatMap((u) => patternStrokes(p, { phase: u }, 2).flat().map(([x, y]) => Math.hypot(x, y))), m = r.reduce((a, b) => a + b) / r.length; return Math.sqrt(r.reduce((a, b) => a + (b - m) ** 2, 0) / r.length) / m; };
  const list = PATTERNS.filter((p) => p.opens), round = list.filter((p) => spread(p) < 0.04).map((p) => p.key);
  assert.ok(list.length >= 25);
  assert.deepEqual(round, ['chase'], 'only the light that runs round a ring is one');
});

test('no number can keep a frame busy', () => {
  const { engine } = makeShow(), f = new LaserFrame(), t0 = performance.now();
  for (const key of ['square', 'text', 'bow', 'twin-beams', 'wave']) for (const size of [-1e9, 1e9, 1e300]) {
    const c = clip(key, { trail: 1 }, { anim: { size: { ease: 'linear', keys: [{ t: 0, v: 0 }, { t: 1, v: size }] } } }), { p, opts } = engine.moment(c, byKey(key), 4, 8, null, 2);
    buildFrame(f, byKey(key), p, null, opts);
    assert.ok(f.nSeg <= MAX_SEGS && f.nDot + f.nAnchor <= MAX_DOTS);
  }
  assert.ok(performance.now() - t0 < 2000, `${Math.round(performance.now() - t0)} ms`);
  assert.deepEqual(loadAnim({ size: { ease: 'linear', keys: [{ t: -3, v: -1e9 }, { t: 9, v: 1e9 }] } }), { size: { ease: 'linear', keys: [{ t: 0, v: 0 }, { t: 1, v: 2 }] } });
});

test('a streak begins and ends in a point, and is long on its way', () => {
  for (const key of ['swoosh', 'runners']) {
    const f = new LaserFrame(), long = (size) => piecesOf(buildFrame(f, byKey(key), { ...laserParams(), size, flow: 0 }, null, {})).reduce((a, s) => a + s.long, 0);
    assert.ok(long(0) < 0.02 && long(2) < 0.02 && long(1) > 0.4, key);
  }
});
