// Real lasers: what is sent is what the picture shows, and nothing shines that shouldn't.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { PATTERNS, patternByKey } from '../src/laser/patterns.js';
import { LaserFrame, buildFrame } from '../src/laser/frame.js';
import { Path, tracePath, pack, MAX_POINTS } from '../src/laser/scan.js';
import { PointStream } from '../src/laser/stream.js';
import { guardLine, mirrorsFor, placeOf, lift, travel, REACH } from '../src/laser/galvo.js';
import * as THREE from 'three';
import { RealLasers, normalizeSet, defaultSet, lowestOver, keptBy, hangOf, hangWith, pitchOf } from '../src/laser/RealLasers.js';
import { laserSpots, middleSpots, matchSpots, middleOf, LASER_COUNTS } from '../src/core/rigs.js';
import { laserParams } from '../src/show/ShowEngine.js';
import { makeShow } from './lib/show.mjs';
import { Helios, heliosFrame } from '../src/laser/helios.js';
import { etherDream, idnProjector, laserCube, heliosDevice } from './lib/lasers.mjs';

const { LaserIO } = createRequire(import.meta.url)('../laser-io.js');
const SEG = 12, DOT = 6, P = 5;
const draw = (key, params = {}, out = null, opts = {}) => buildFrame(new LaserFrame(), patternByKey(key), { ...laserParams(), flow: 0, ...params }, out, opts);
const points = (p) => Array.from({ length: p.n }, (_, i) => { const q = p.pts.subarray(i * P, i * P + P); return { x: q[0], y: q[1], on: Math.max(q[2], q[3], q[4]), rgb: [q[2], q[3], q[4]] }; });
const toPiece = (x, y, s) => { const dx = s[2] - s[0], dy = s[3] - s[1], l = dx * dx + dy * dy, t = l ? Math.max(0, Math.min(1, ((x - s[0]) * dx + (y - s[1]) * dy) / l)) : 0; return Math.hypot(s[0] + dx * t - x, s[1] + dy * t - y); };

test('the way through a picture: all of it, and nothing else', () => {
  const { engine } = makeShow(), f = new LaserFrame(), path = new Path();
  for (const p of PATTERNS) for (const trail of [0, 0.6]) for (const t of [2.9, 4.4]) {
    const now = engine.moment({ kind: 'laser', pattern: p.key, start: 2, duration: 5, text: 'HI', params: { ...laserParams(), trail }, moves: { spin: { amount: 1, every: 4, dir: 1 } } }, p, t, t * 2, null, 2);
    buildFrame(f, p, now.p, null, now.opts);
    tracePath(path, f);
    const all = points(path), lit = all.filter((q) => q.on > 1e-4), S = (i) => f.segs.subarray(i * SEG, i * SEG + SEG), D = (i) => f.dots.subarray(i * DOT, i * DOT + DOT), name = `${p.key}, trail ${trail}, ${t} s`;
    assert.ok(path.n > 0 && path.n < MAX_POINTS && path.hz() > 24, `${name}: ${path.n} points, ${Math.round(path.hz())} times a second`);
    for (const q of lit) {
      let near = 9;
      for (let i = 0; i < f.nDot && near > 2e-3; i++) near = Math.min(near, Math.hypot(D(i)[0] - q.x, D(i)[1] - q.y));
      for (let i = 0; i < f.nSeg && near > 2e-3; i++) near = Math.min(near, toPiece(q.x, q.y, S(i)));
      assert.ok(near < 2e-3, `${name}: light where there is none, ${near.toFixed(3)} away`);
    }
    for (let i = 0; i < f.nDot; i++) if (D(i)[5] > 0.02) assert.ok(lit.some((q) => Math.hypot(q.x - D(i)[0], q.y - D(i)[1]) < 0.01), `${name}: ray ${i} is missing`);
    for (let i = 0; i < f.nSeg; i++) { const s = S(i); if (s[11] > 0.02) assert.ok(lit.some((q) => Math.hypot(q.x - (s[0] + s[2]) / 2, q.y - (s[1] + s[3]) / 2) < 0.06), `${name}: piece ${i} is missing`); }
    // the mirrors can follow: no step is longer than they get
    for (let i = 1; i < all.length; i++) { const d = Math.hypot(all[i].x - all[i - 1].x, all[i].y - all[i - 1].y); assert.ok(d < (all[i].on && all[i - 1].on ? 0.075 : 0.13), `${name}: a step of ${d.toFixed(3)}`); }
  }
});

test('rays of a picture get the same light; a fainter one gets less; a dark clip sends nothing', () => {
  const path = new Path(), f = draw('beam-fan'), sum = (i) => points(path).filter((q) => Math.hypot(q.x - f.dots[i * DOT], q.y - f.dots[i * DOT + 1]) < 1e-3).reduce((a, q) => a + q.rgb[1], 0);
  tracePath(path, f);
  const each = Array.from({ length: f.nDot }, (_, i) => sum(i));
  assert.ok(Math.min(...each) > 0.95 * Math.max(...each), each.map((v) => v.toFixed(1)).join(' '));
  const half = tracePath(new Path(), draw('beam-fan', { brightness: 0.5 })), top = (p) => Math.max(...points(p).map((q) => q.on));
  assert.ok(Math.abs(top(half) / top(path) - 0.5) < 0.02, 'half as bright is half the light');
  assert.equal(tracePath(new Path(), draw('beam-fan', { brightness: 0 })).n, 0);
});

test('mirror angles there and back, and which side is which', () => {
  for (const [x, y] of [[0, 0], [1, 1], [-0.7, 0.3], [0.2, -1]]) { const b = placeOf(...mirrorsFor(x, y)); assert.ok(Math.hypot(b[0] - x, b[1] - y) < 1e-9); }
  assert.ok(Math.abs(mirrorsFor(1, 0)[0] - REACH) < 1e-9 && REACH > 20 && REACH < 22);
  const one = (x, y, set) => { const p = new Path(); p.n = 1; p.pts.set([x, y, 1, 0.5, 0]); return [...pack(p, set)]; };
  const a = one(0.5, 0.25);
  assert.ok(a[0] < 0 && a[1] > 0, 'what the audience sees on its right is on the left of a projector that faces it');
  assert.deepEqual(one(0.5, 0.25, { flipX: true, flipY: true }).slice(0, 2), [-a[0], -a[1]]);
  assert.deepEqual(one(0.5, 0.25, { red: 0.5, green: 0 }).slice(2), [16383, 0, 0]);
  assert.deepEqual(one(1, 0, { half: 15 }).slice(2), [0, 0, 0], 'further than it can reach: dark');
  assert.ok(Math.abs(one(1, 0, { half: 2 * REACH })[0] + 16384) < 3, 'a projector that reaches twice as far needs half the way');
});

test('no light below the line: in the picture, and again in what is sent', () => {
  const g = guardLine([0, 1, 0], 5), f = draw('beam-ring', {}, { guard: g }), full = draw('beam-ring');
  let up = 0, down = 0;
  for (let i = 0; i < f.nDot; i++) { const o = i * DOT; if (lift(g, f.dots[o], f.dots[o + 1]) >= 0) { assert.equal(f.dots[o + 5], full.dots[o + 5]); up++; } else { assert.equal(f.dots[o + 5], 0); down++; } }
  assert.ok(up > 2 && down > 2);
  const c = draw('cone', {}, { guard: g });
  for (let i = 0; i < c.nSeg; i++) { const s = c.segs.subarray(i * SEG, i * SEG + SEG); if (s[11] > 0) assert.ok(lift(g, s[0], s[1]) > -1e-3 && lift(g, s[2], s[3]) > -1e-3, 'a line ends at the line'); }
  // a picture that ignores it is cut by the last one in the row
  const all = pack(tracePath(new Path(), full), { half: 25 }), lit = (guard, pts = all) => { const s = new PointStream({ half: 25, delay: 0, guard }); s.begin(-5000); s.put(pts, 0); const a = s.read(3000, 1), out = { up: 0, down: 0 }; for (let i = 0; i < 3000; i++) { const light = a[i * P + 3]; if (!light) continue; const q = placeOf((a[i * P] / 32767) * 25, (a[i * P + 1] / 32767) * 25); out[lift(g, -q[0], q[1]) >= -1e-3 ? 'up' : 'down'] += light; } return out; };
  const open = lit(null), cut = lit(g), some = lit(guardLine([0, 1, 0], 5, 0.1));
  assert.ok(open.down > 0 && cut.down === 0 && Math.abs(cut.up - open.up) < 0.02 * open.up);
  assert.ok(some.down > 0 && some.down < 0.12 * open.down, 'or only the part that may');
  // light among people that stands still is darker yet
  const still = Int16Array.from(Array.from({ length: 100 }, () => [0, -8000, 0, 30000, 0]).flat());
  assert.ok(lit(guardLine([0, 1, 0], 5, 0.1), still).down < 0.05 * lit(null, still).down);
});

test('the row of points: rises when switched on, waits for the mirrors, goes dark by itself', () => {
  const pts = pack(tracePath(new Path(), draw('beam-ring'))), s = new PointStream({ kpps: 30, delay: 0 }), top = (a) => { let m = 0; for (let i = 0; i < a.length; i += P) m = Math.max(m, a[i + 2], a[i + 3], a[i + 4]); return m; };
  s.put(pts, 0);
  assert.equal(top(s.read(1000, 0)) > 0, false, 'nothing before it is switched on');
  s.begin(0);
  s.put(pts, 100);
  const early = top(s.read(600, 100));
  s.put(pts, 2000);
  const full = top(s.read(600, 2000));
  assert.ok(early > 0 && early < 0.2 * full && full > 30000, `${early} ${full}`);
  assert.ok(top(s.read(900, 2250)) > 0);
  assert.equal(top(s.read(900, 2400)), 0, 'no picture for a while: dark');
  assert.ok(Math.hypot(s.x, s.y) < 1, 'and at rest');
  s.put(pts, 3000); s.read(200, 3000); s.put(new Int16Array(0), 3005);
  assert.equal(top(s.read(50, 3005)), 0, 'a blackout is one at once');
  // the light comes later than the mirrors
  const a = new PointStream({ delay: 0 }), b = new PointStream({ delay: 200 });
  for (const x of [a, b]) { x.begin(-5000); x.put(pts, 0); }
  const A = a.read(500, 1), B = b.read(500, 1);
  for (let i = 0; i < 480; i++) { assert.equal(A[i * P], B[i * P]); assert.equal(A[i * P + 3], B[(i + 6) * P + 3]); }
  // the same for a projector that repeats it itself: once round, and closed
  const once = a.pass(2), n = once.length / P;
  assert.equal(n, pts.length / P + Math.round(travel(Math.hypot(...[0, 1].map((k) => placeOf((pts[k] / 32767) * 25, 0)[0] - placeOf((pts[pts.length - P + k] / 32767) * 25, 0)[0])))), 'the picture and the way back');
  assert.ok(Math.hypot(once[(n - 1) * P] - once[0], once[(n - 1) * P + 1] - once[1]) < 2);
});

// ---- the lasers in the room and the real ones behind them
const store = (data = {}) => ({ data, get(k, or) { return k in data ? structuredClone(data[k]) : or; }, set(k, v) { data[k] = structuredClone(v); } });
const withRig = (spots) => { const s = makeShow(); s.rig.clear(); const made = spots.map((x) => s.rig.restore({ type: 'laser', universe: 1, startAddress: null, pos: x.pos, rot: x.rot, laser: { flipX: x.flip, tall: x.tall } })); return { ...s, made }; };
const fakeNet = () => { const n = { used: [], armed: [], sent: [], onState(fn) { n.hear = fn; }, look() {}, ask() {}, use(l) { n.used.push(l); }, arm(on) { n.armed.push(on); }, pictures(l) { n.sent.push(l); } }; return n; };
const device = (i) => ({ id: `ether:${i}`, kind: 'ether', name: `Laser ${i}`, address: `10.0.0.${i}`, max: 100 });

test('rigs above people: over three metres up, and no picture goes below level', () => {
  for (const room of [{ width: 14, depth: 18, height: 6 }, { width: 30, depth: 40, height: 12 }]) for (const middle of [true, false]) for (const n of LASER_COUNTS) {
    const spots = middle ? middleSpots(room, { n, above: true }) : laserSpots(n, room, true), name = `${n} ${middle ? 'in the middle' : 'across the stage'}`;
    assert.equal(spots.length, n);
    assert.deepEqual(matchSpots(spots, room), { n, middle, above: true }, name);
    if (n > 1) assert.equal(!!middleOf(spots)?.above, middle, name); // (a single one is in the middle either way)
    const { engine, made } = withRig(spots), real = new RealLasers({ engine, net: fakeNet(), store: store() });
    for (const pr of made) {
      assert.ok(pr.root.position.y >= 3);
      const g = real.guardOf(pr, defaultSet());
      assert.equal(g.low, 0);
      const f = buildFrame(new LaserFrame(), { strokes: [[[-1, -1], [1, -1], [1, 1], [-1, 1], [-1, -1]]] }, { ...laserParams(), size: 1 }, { ...pr.laserOut, guard: g });
      for (let i = 0; i < f.nSeg; i++) assert.ok(f.segs[i * SEG + 11] > 0, `${name}: cut off`);
    }
  }
  // at eye height most of it would be
  const { engine, made } = withRig(middleSpots({ width: 14, depth: 18, height: 6 })), real = new RealLasers({ engine, net: fakeNet(), store: store() });
  assert.equal(lowestOver(1.7), 24);
  assert.equal(keptBy(real.guardOf(made[0], defaultSet())), 0);
  assert.equal(keptBy(real.guardOf(made[0], { ...defaultSet(), where: 'all' })), 1);
  // hung above people: all of it is, because the pictures of those lasers are only half as high
  for (const spots of [laserSpots(3, { width: 14, depth: 18, height: 6 }, true), middleSpots({ width: 14, depth: 18, height: 6 }, { n: 6, above: true })]) {
    const up = withRig(spots), r = new RealLasers({ engine: up.engine, net: fakeNet(), store: store() });
    for (const pr of up.made) { const g = r.guardOf(pr, defaultSet()); assert.equal(keptBy(g, pr.laserOut), 1); assert.ok(keptBy(g) < 1); }
  }
});

test('real lasers: remembered by their place, one picture each, off until somebody says on', () => {
  const room = { width: 14, depth: 18, height: 6 }, s = withRig(laserSpots(3, room, true)), net = fakeNet(), mem = store();
  const real = new RealLasers({ engine: s.engine, net, store: mem });
  assert.equal(real.state, 'none');
  net.hear({ list: [device(1), device(2)], states: [], armed: false });
  const [left, middle, right] = real.places();
  assert.ok(left.root.position.x < middle.root.position.x && middle.root.position.x < right.root.position.x);
  real.connect(left, device(1)); real.connect(right, device(2));
  assert.deepEqual(net.used.at(-1).map((l) => l.id), ['ether:1', 'ether:2']);
  assert.equal(real.state, 'off');
  real.send(100);
  assert.equal(net.sent.length, 0, 'nothing is sent while they are off');
  real.connect(middle, device(1));
  assert.equal(real.linkOf(left), null, 'an interface draws one picture');
  real.connect(left, device(1));
  // on: every connected one gets what its laser in the room shows, a moment early
  real.arm(true);
  s.engine.update(1, 120, null);
  real.sync(); real.send(200, { playing: true });
  assert.deepEqual(net.sent.at(-1).map((p) => p.id), ['ether:1', 'ether:2']);
  assert.ok(net.sent.at(-1)[0].pts.length > 50 && net.sent.at(-1)[0].pts instanceof Int16Array);
  real.send(205, { playing: true });
  assert.equal(net.sent.length, 1, 'not more often than anyone can see');
  s.engine.masters.blackout = true; s.engine.update(1.1, 120, null); real.send(300, { playing: true });
  assert.equal(net.sent.at(-1)[0].pts.length, 0, 'a blackout is one for them too');
  // what the main process said before it heard of "on" is old; once it has said "on", its "off" counts (Esc): so has the window
  net.hear({ list: [], states: [], armed: false });
  assert.ok(real.armed, 'an old message switches nothing off');
  net.hear({ list: [], states: [], armed: true }); net.hear({ list: [], states: [], armed: false });
  assert.ok(!real.armed && real.stopped);
  // and never is it on there while it is off here
  const said = net.armed.length; net.hear({ list: [], states: [], armed: true });
  assert.deepEqual(net.armed.slice(said), [false]);
  // another show with lasers in the same places: the same real ones. Settings are kept, nonsense in them isn't.
  real.change('ether:1', { kpps: 20, where: 'crowd', level: 7 });
  const again = new RealLasers({ engine: withRig(laserSpots(3, room)).engine, net: fakeNet(), store: mem });
  assert.deepEqual(again.links.map((l) => l?.id ?? null), ['ether:1', null, 'ether:2']);
  assert.deepEqual([again.setOf('ether:1').kpps, again.setOf('ether:1').where, again.setOf('ether:1').level], [20, 'crowd', 1]);
  assert.equal(again.armed, false);
  assert.deepEqual(normalizeSet({ kpps: 'x', where: 'nowhere', low: NaN, angle: 1e9 }), { ...defaultSet(), angle: 120 });
  real.connect(left, null); real.connect(right, null);
  assert.equal(real.state, 'none');
});

test('a show file can\'t move the line: it goes by how the real laser hangs, and that stays on this PC', () => {
  const room = { width: 14, depth: 18, height: 6 }, s = withRig(laserSpots(3, room, true)), mem = store(), real = new RealLasers({ engine: s.engine, net: fakeNet(), store: mem });
  const pr = real.places()[0];
  real.connect(pr, device(1));
  const set = () => real.setOf('ether:1'), mine = set().hang, line = real.guardOf(pr, set());
  assert.ok(Math.abs(mine.height - hangOf(pr).height) < 1e-6 && real.offBy(pr) === null, 'connected: taken to be as in the room');
  // it is really at 2 metres, looking 10 degrees down: the line is steeper, and the room shows it like that
  real.change('ether:1', { hang: hangWith(mine, { height: 2, pitch: 10 }) });
  assert.ok(Math.abs(pitchOf(set().hang) - 10) < 1e-6);
  const real2 = real.guardOf(pr, set());
  assert.ok(real2.low === lowestOver(2) && real2.low > line.low);
  const off = real.offBy(pr);
  assert.ok(off.height > 1 && off.angle > 5);
  s.rig.hangLike(pr, set().hang);
  assert.equal(real.offBy(pr), null, 'hung in the room like the real one');
  assert.ok(Math.abs(hangOf(pr).height - 2) < 1e-6 && Math.abs(pitchOf(hangOf(pr)) - 10) < 1e-4);
  // somebody else's show: its lasers hang at five metres, turned right up to the ceiling, upside down
  for (const turn of [[0, 0, 0], [-1.2, 0.4, 0], [0.5, -0.3, Math.PI], [0.1, 2, 1]]) {
    const theirs = withRig(laserSpots(3, room)), r = new RealLasers({ engine: theirs.engine, net: fakeNet(), store: mem }), p = r.places()[0];
    p.setRotation(turn); p.setPosition(p.getPosition(new THREE.Vector3()).setY(5));
    assert.deepEqual(r.guardOf(p, r.setOf('ether:1')), real2, 'the same line');
    assert.ok(r.offBy(p), 'and it is said that it hangs differently');
    theirs.rig.hangLike(p, r.setOf('ether:1').hang);
    assert.equal(r.offBy(p), null, `hung like the real one from ${turn}`);
  }
  // nonsense where it is kept: as if nobody had said
  for (const bad of [{ height: 'x', up: [0, 1, 0] }, { height: 3, up: [0, 0, 0] }, { height: 3, up: [0, NaN, 1] }, 7]) assert.equal(normalizeSet({ hang: bad }).hang, null);
});

test('a laser mounted upside down, or wired the other way round: the line turns with it, all the way to the light', () => {
  const room = { width: 14, depth: 18, height: 6 };
  for (const [flipX, flipY] of [[false, false], [true, false], [false, true], [true, true]]) {
    const s = withRig(laserSpots(1, room, true)), net = fakeNet(), real = new RealLasers({ engine: s.engine, net, store: store() }), pr = real.places()[0];
    s.rig.hangLike(pr, hangWith(hangOf(pr), { pitch: 0 })); // level: half of a round picture would be below the line
    pr.laserOut.tall = 1; pr.laserOut.posY = 0;
    real.connect(pr, device(1)); real.change('ether:1', { flipX, flipY }); real.arm(true);
    for (const c of s.engine.cues) if (c.kind === 'laser') { c.pattern = 'beam-ring'; Object.assign(c.params, { posY: 0, size: 1 }); c.moves = undefined; }
    s.engine.cues = s.engine.cues.filter((c) => c.kind === 'laser').slice(0, 1); s.engine.tracks.forEach((t) => { t.target = null; });
    real.sync(); s.engine.update(1, 120, null); real.send(200, { playing: false });
    const { set } = net.used.at(-1)[0], st = new PointStream(set), { pts } = net.sent.at(-1)[0];
    st.begin(-5000); st.put(pts, 0);
    const out = st.read((pts.length / P) * 3, 10), lag = Math.round((set.delay * set.kpps) / 1000);
    let lit = 0, wrong = 0, want = 0;
    for (let o = 0; o < pts.length; o += P) if (pts[o + 2] | pts[o + 3] | pts[o + 4]) want++;
    for (let i = lag; i < out.length / P; i++) { const o = i * P; if (!(out[o + 2] | out[o + 3] | out[o + 4])) continue; lit++; if (out[(i - lag) * P + 1] * (flipY ? -1 : 1) < -60) wrong++; }
    assert.ok(want > 60 && lit > want * 2, `${flipX} ${flipY}: all of it comes out (${lit} points of light in nearly three rounds of ${want})`);
    assert.equal(wrong, 0, `${flipX} ${flipY}: and none of it goes down`);
  }
});

test('what a real laser draws is what the room will show a moment later', () => {
  const { engine, rig } = makeShow(), pr = engine.projectors()[0], f = new LaserFrame(), at = (t) => { engine.update(t, 120, null); const g = pr.laser.frame; return [g.nDot, g.nSeg, [...g.dots.subarray(0, g.nDot * DOT)], [...g.segs.subarray(0, g.nSeg * SEG)]]; };
  for (const t of [0.4, 1.9, 3.97, 5.2, 7.96]) {
    engine.update(t, 120, null);
    engine.ahead(pr, f, 0.05);
    const early = [f.nDot, f.nSeg, [...f.dots.subarray(0, f.nDot * DOT)], [...f.segs.subarray(0, f.nSeg * SEG)]];
    assert.deepEqual(early, t + 0.05 < 8 ? at(t + 0.05) : [0, 0, [], []], `at ${t} s`);
  }
  assert.equal(engine.ahead(pr, f, 0), pr.laser.frame, 'standing still it is just that');
});

// ---- over the network, to made-up projectors
const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });
const until = async (fn, ms = 6000) => { for (const t = performance.now(); performance.now() - t < ms; await wait(15)) if (fn()) return true; return false; };
const PORTS = { etherUdp: 47654, etherTcp: 47765, idn: 47255, cubeCmd: 47457, cubeData: 47458 };
const pic = pack(tracePath(new Path(), draw('beam-ring', { color: [0, 1, 0.5] })));
/** The rays in a row of points: where the light rests, as [x, y] (−1..1). behind: so many points later the mirrors get where they are sent (as real ones do: the light waits for them). */
const rays = (pts, one, level, behind = 4) => { const out = []; for (let i = behind; i < pts.length; i++) { const p = pts[i], q = pts[i - behind]; if (Math.max(p[2], p[3], p[4]) < level) continue; const x = q[0] / one, y = q[1] / one; if (!out.some((q) => Math.hypot(q[0] - x, q[1] - y) < 0.02)) out.push([x, y]); } return out; };
const wanted = rays(Array.from({ length: pic.length / P }, (_, i) => [...pic.subarray(i * P, i * P + P)]), 32767, 3000, 0);
const same = (a, b) => a.length === b.length && a.every((p) => b.some((q) => Math.hypot(p[0] - q[0], p[1] - q[1]) < 0.02));

test('over the network: found, switched on, draws the picture, dark again', { timeout: 40000, concurrency: true }, (t) => Promise.all([
  ['ether', () => etherDream({ tcp: PORTS.etherTcp, udp: PORTS.etherUdp }), (d) => rays(d.drawn.slice(-3000), 32767, 20000)],
  ['idn', () => idnProjector({ port: PORTS.idn }), (d) => rays(d.frames.at(-1).pts, 32767, 80)],
  ['cube', () => laserCube({ cmd: PORTS.cubeCmd, data: PORTS.cubeData }), (d) => rays(d.drawn.slice(-3000).map((p) => [-(p[0] - 2048), p[1] - 2048, p[2], p[3], p[4]]), 2047, 1200)],
].map(([kind, make, read]) => t.test(kind, async () => {
    const laser = await make(), io = new LaserIO({ PointStream, ports: PORTS, broadcast: () => ['127.0.0.1'] });
    let feed = null;
    try {
      io.look(true);
      assert.ok(await until(() => io.list().some((d) => d.id === laser.id)), `not found: ${JSON.stringify(io.list())}`);
      const d = io.list().find((x) => x.id === laser.id);
      io.use([{ ...d, set: { kpps: 30, delay: 130, half: 25 } }]);
      assert.ok(await until(() => io.states()[0].state === 'ready'), JSON.stringify(io.states()));
      io.pictures([{ id: d.id, pts: pic }]);
      await wait(150);
      assert.equal(laser.playing(), false, 'nothing before it is switched on');
      io.arm(true);
      feed = setInterval(() => io.pictures([{ id: d.id, pts: pic }]), 16);
      assert.ok(await until(() => io.states()[0].state === 'on' && laser.playing()), JSON.stringify(io.states()));
      await wait(1400);
      assert.ok(same(read(laser), wanted), `drawn ${JSON.stringify(read(laser).map((p) => p.map((v) => +v.toFixed(2))))}, wanted ${JSON.stringify(wanted.map((p) => p.map((v) => +v.toFixed(2))))}`);
      assert.ok(io.states()[0].lit);
      // the app hangs: no more pictures
      clearInterval(feed);
      assert.ok(await until(() => !io.states()[0].lit, 1500), 'dark without pictures');
      feed = setInterval(() => io.pictures([{ id: d.id, pts: pic }]), 16);
      assert.ok(await until(() => io.states()[0].lit, 1500));
      io.arm(false);
      assert.ok(await until(() => !laser.playing(), 1500), 'dark when it is switched off');
      assert.deepEqual(laser.wrong, []);
    } finally { clearInterval(feed); io.close(); await wait(90); laser.close(); }
  }))));

test('an Ether Dream that is asked at its address and calls out itself is one laser, not two', { timeout: 20000 }, async () => {
  const at = { ...PORTS, etherTcp: 47865, etherUdp: 47754 }, dream = await etherDream({ tcp: at.etherTcp, udp: at.etherUdp }), lasers = () => new LaserIO({ PointStream, ports: at, broadcast: () => [] });
  const first = lasers(), ids = (io) => io.list().map((d) => d.id);
  try {
    first.look(true); first.ask('127.0.0.1');
    assert.ok(await until(() => ids(first).includes(dream.id)));
    await wait(400);
    assert.deepEqual(ids(first), [dream.id]);
  } finally { first.close(); }
  await wait(100);
  const later = lasers(); // in use under its address, from an evening when it wasn't heard: it stays that one
  try {
    later.use([{ id: 'ether:127.0.0.1', kind: 'ether', name: 'mine', address: '127.0.0.1', set: { kpps: 30, delay: 130, half: 25 } }]);
    later.look(true);
    assert.ok(await until(() => ids(later).length && later.states()[0]?.state === 'ready'));
    await wait(400);
    assert.deepEqual([ids(later), later.states().map((s) => [s.id, s.state])], [['ether:127.0.0.1'], [['ether:127.0.0.1', 'ready']]]);
  } finally { later.close(); await wait(90); dream.close(); }
});

test('a Helios on USB: draws the picture, goes dark by itself, and says when it is unplugged', async () => {
  const d = heliosDevice(), said = [], stream = new PointStream({ kpps: 30, delay: 130, half: 25 }), h = new Helios(d, stream, (state, note) => said.push(note || state));
  for (const n of [44, 45, 46, 109, 900]) { const b = heliosFrame(new Int16Array(n * P), 30), o = b.length - 5; assert.ok(((b[o + 2] | (b[o + 3] << 8)) - 45) % 64 !== 0 && o === (b[o + 2] | (b[o + 3] << 8)) * 7); }
  assert.ok(await h.open());
  assert.deepEqual([h.name, h.state, d.pieces], ['Stage Helios', 'ready', 0]);
  await h.arm(true);
  let feed = setInterval(() => stream.put(pic, performance.now()), 16);
  try {
    await wait(1500);
    assert.ok(d.playing() && d.shutter === 1 && h.state === 'on');
    assert.ok(same(rays(d.drawn.slice(-2400).map((p) => [p[0] - 2048, p[1] - 2048, p[2], p[3], p[4]]), 2047, 100), wanted));
    clearInterval(feed);
    assert.ok(await until(() => !d.playing(), 1500), 'no more pictures: dark');
    feed = setInterval(() => stream.put(pic, performance.now()), 16);
    assert.ok(await until(() => d.playing(), 1500));
    await h.arm(false);
    assert.ok(!d.playing() && d.shutter === 0);
    await h.arm(true);
    assert.ok(await until(() => d.playing(), 1500));
    d.pull();
    assert.ok(await until(() => h.state === 'lost', 1500));
    assert.match(said.at(-1), /unplugged/);
    assert.deepEqual(d.wrong, []);
  } finally { clearInterval(feed); await h.close(); }
});

test('an emergency stop, an open interlock, a projector that goes away: said so, and never forced', { timeout: 30000 }, async () => {
  const P2 = { etherUdp: 48654, etherTcp: 48765, idn: 48255, cubeCmd: 48457, cubeData: 48458 };
  const dream = await etherDream({ tcp: P2.etherTcp, udp: P2.etherUdp }), cube = await laserCube({ cmd: P2.cubeCmd, data: P2.cubeData }), io = new LaserIO({ PointStream, ports: P2, broadcast: () => ['127.0.0.1'] });
  const state = (id) => io.states().find((d) => d.id === id);
  let feed = null;
  try {
    dream.stopped = true; cube.interlock = false;
    io.look(true);
    assert.ok(await until(() => io.list().length === 2));
    io.use(io.list().map((d) => ({ ...d, set: { kpps: 30 } })));
    assert.ok(await until(() => state(dream.id)?.state === 'fault' && state(cube.id)?.state === 'fault'), JSON.stringify(io.states()));
    assert.match(state(dream.id).note, /emergency stop/); assert.match(state(cube.id).note, /interlock/);
    dream.stopped = false; cube.interlock = true;
    assert.ok(await until(() => io.states().every((d) => d.state === 'ready')), JSON.stringify(io.states()));
    io.arm(true);
    feed = setInterval(() => io.pictures([dream, cube].map((d) => ({ id: d.id, pts: pic }))), 16);
    assert.ok(await until(() => io.states().every((d) => d.state === 'on')), JSON.stringify(io.states()));
    dream.close();
    assert.ok(await until(() => state(dream.id).state === 'lost'), JSON.stringify(io.states()));
    assert.equal(state(cube.id).state, 'on', 'the other one goes on');
  } finally { clearInterval(feed); io.close(); await wait(90); cube.close(); try { dream.close(); } catch { /* it has gone */ } }
});
