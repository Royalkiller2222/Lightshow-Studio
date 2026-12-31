// The show itself: engine, rig, undo, show files, clip editing.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { makeShow, SHOW } from './lib/show.mjs';
import { applyProject } from '../src/core/project.js';
import { copyCues, pasteCues, splitCue } from '../src/timeline/clipEdit.js';
import { fadeAt } from '../src/show/ShowEngine.js';
import { valueAt, setKey, clearKeys, loadAnim } from '../src/laser/envelopes.js';
import { addImported, importedPatterns, setImported } from '../src/laser/patterns.js';
import { DEMO_SHOW } from '../src/demo/show.js';
import { laserSpots } from '../src/core/rigs.js';
import { Atmosphere } from '../src/viz/Atmosphere.js';
import { Transport } from '../src/timeline/Transport.js';

const dimmer = (s, i) => s.rig.fixtures[i].attr('Dimmer');

test('a show file comes back as it went out', () => {
  const s = makeShow();
  const once = s.serialize(), again = makeShow(once).serialize();
  for (const d of [once, again]) for (const x of [...d.cues, ...d.tracks]) delete x.id;
  assert.deepEqual(again, once);
  assert.equal(once.cues[0].moves.pulse.amount, 0.5);
  assert.equal(once.fixtures[0].mirror, 1);
  assert.equal(once.fixtures[3].laser.flipX, true);
});

test('the demo show is a good show file', () => {
  const s = makeShow(DEMO_SHOW), out = s.serialize();
  assert.equal(out.cues.length, DEMO_SHOW.cues.length);
  assert.equal(out.fixtures.length, DEMO_SHOW.fixtures.length);
  assert.ok(!s.patch.collisions().some(Boolean));
});

test('a file with nonsense in it opens; one that is no show is refused', () => {
  const s = makeShow({ ...SHOW, room: { w: 'big' }, settings: { bpm: -120, beatOffset: null }, fixtures: [null, ...SHOW.fixtures, { type: 'toaster' }], cues: [null, { kind: 'laser' }, { kind: 'laser', pattern: 'star', start: 1, duration: 0 }, ...SHOW.cues], tracks: [null, ...SHOW.tracks] });
  assert.equal(s.engine.cues.length, 3);
  assert.equal(s.rig.fixtures.length, 4);
  assert.ok(s.transport.bpm >= 20 && s.transport.bpm <= 300);
  assert.equal(s.room.size.width, 14);
  assert.throws(() => applyProject(s.ctx, { hello: 1 }), /not a Lightshow Studio show/);
});

test('a show file from anybody: whatever one of its values is, only numbers, choices and names get in', () => {
  const BAD = '"><img src=x onerror=alert(1)>';
  const full = {
    ...SHOW,
    palettes: [{ id: 'p1', name: 'Mine', colors: [[1, 0, 0], [0, 0, 1]] }],
    cues: [
      { ...SHOW.cues[0], params: { size: 1, rotX: 0, rotY: 0, rotZ: 0, posX: 0, posY: 0, color: [1, 0, 0], brightness: 1, points: 1, scan: 1, flow: 1 }, colorRef: { palette: 'p1', mode: 'cycle', index: 0, every: 1, fade: true }, text: 'HI', fps: 30, fadeOut: 1 },
      SHOW.cues[1],
      { ...SHOW.cues[2], groupId: 'movers', layers: [
        { effectKey: 'i-wave', params: { shape: 'sine', sync: true, division: 1, rate: 1, size: 1, base: 0, spread: 0, fan: 'tail', dir: 1, duty: 0.5, phase: 0 } },
        { effectKey: 'c-two', params: { color: [1, 0, 0], color2: [0, 0, 1] } }, { effectKey: 'p-static', params: { pan: 0.5, tilt: 0.5 } }] },
    ],
    auto: { intensity: 'wild', every: 'auto', palette: 'auto', mood: 'auto', groups: ['beams'], source: 'song' },
    songMap: { song: { name: 'a', duration: 10 }, edits: [{ t: 1, kind: 'drop', mood: 'dark' }] },
  };
  const NAMES = ['name', 'label', 'pattern', 'text', 'audioName', 'id', 'palette']; // words the user or a file gave: shown as text, always escaped
  const look = (v, path) => {
    if (typeof v === 'string') assert.ok(!v.includes('<') || NAMES.includes(path.at(-1)), `a text at ${path.join('.')}`);
    else if (typeof v === 'number') assert.ok(Number.isFinite(v), `no number at ${path.join('.')}`);
    else if (v && typeof v === 'object') for (const k in v) look(v[k], [...path, k]);
  };
  let n = 0;
  const each = (obj, path) => {
    for (const k of Object.keys(obj)) {
      const was = obj[k];
      for (const bad of [BAD, null, -1e9, Infinity, {}, [BAD, BAD, BAD]]) {
        if (path.length === 0 && ['app', 'fixtures'].includes(k)) continue;
        obj[k] = bad;
        const s = makeShow(full), out = s.serialize();
        look(out, []);
        for (const t of [0.2, 5]) s.engine.update(t, s.transport.bpm, null);
        for (const u of s.hub.universes.keys()) assert.ok(Number.isInteger(u) && u >= 1);
        n++;
      }
      obj[k] = was;
      if (was && typeof was === 'object') each(was, [...path, k]);
    }
  };
  each(full, []);
  assert.ok(n > 500);
});

test('a ready-made laser rig: the right half mirrored, addresses of its own also when the first universe is full', () => {
  const s = makeShow({ ...SHOW, fixtures: [] });
  while (s.patch.nextFreeAddress(1, 6) != null) s.rig.spawn('laser');
  const rig = laserSpots(4, s.room.size).map((x) => s.rig.restore({ type: 'laser', universe: 1, startAddress: null, pos: x.pos, rot: x.rot, laser: x.flip ? { flipX: true } : undefined }));
  assert.deepEqual(rig.map((f) => [f.universe, f.startAddress]), [[2, 1], [2, 7], [2, 13], [2, 19]]);
  assert.deepEqual(rig.map((f) => f.laserOut.flipX), [false, false, true, true]);
  assert.ok(!s.patch.collisions().some(Boolean));
});

test('the page runs only its own files: the hash in its rules fits the import map', () => {
  const html = readFileSync(new URL('../src/index.html', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
  const hash = createHash('sha256').update(/<script type="importmap">([\s\S]*?)<\/script>/.exec(html)[1]).digest('base64');
  const rule = /script-src ([^;]*);/.exec(html)[1];
  assert.equal(rule, `'self' 'sha256-${hash}'`);
  assert.equal(html.match(/<script\b/g).length, 2, 'the import map and app.js');
});

test('undo and redo: exact, ids kept, an unchanged rig left standing', () => {
  const s = makeShow(), before = s.history.present, fx = [...s.rig.fixtures], cue = s.engine.cues[0];
  cue.params.color = [0, 1, 1]; cue.start = 1; s.history.record();
  const edited = s.history.present;
  s.history.undo();
  assert.equal(s.history.present, before);
  assert.equal(s.engine.cues[0].id, cue.id);
  assert.deepEqual(s.rig.fixtures, fx, 'the same fixture objects');
  s.history.redo();
  assert.equal(s.history.present, edited);
  s.rig.remove(s.rig.fixtures[0]); s.history.record();
  s.history.undo();
  assert.equal(s.rig.fixtures.length, 4);
  assert.equal(s.rig.fixtures[0].mirror, s.rig.fixtures[1]);
  assert.equal(s.history.present, edited);
});

test('imported patterns are kept once, however many undo steps there are', () => {
  const s = makeShow(), data = 'A'.repeat(4000);
  addImported({ key: 'ild:x', label: 'X', group: 'imported', colored: true, fps: 30, data, frames: [[[[0, 0], [1, 1]]]] });
  s.history.record();
  assert.ok(!s.history.present.includes(data));
  assert.equal(s.blobs.unpack(JSON.parse(s.history.present)).patterns[0].data, data);
  assert.equal(importedPatterns().length, 1);
  setImported([]);
});

test('lights: brightest wins, colour from the top track, white when nobody says', () => {
  const s = makeShow(), e = s.engine, movers = e.tracks[2];
  e.update(1, 120, null);
  assert.equal(dimmer(s, 0), 255);
  assert.deepEqual(['Red', 'Green', 'Blue'].map((c) => s.rig.fixtures[0].attr(c)), [0, 0, 255]);
  e.cues = e.cues.filter((c) => c.kind === 'laser');
  e.addCue({ effectKey: 'i-flat', start: 0, duration: 8, track: movers.id });
  e.update(1, 120, null);
  assert.deepEqual(['Red', 'Green', 'Blue'].map((c) => s.rig.fixtures[0].attr(c)), [255, 255, 255]);
  e.masters.blackout = true; e.update(1.01, 120, null);
  assert.equal(dimmer(s, 0), 0);
});

test('a look that starts after a slow passage runs from its beginning', () => {
  const s = makeShow(), e = s.engine;
  e.masters.speed = 0.25;
  let t = 0;
  for (let i = 0; i < 600; i++) e.update(t += 1 / 60, 120, null);
  e.masters.speed = 1;
  e.addCue({ effectKey: 'i-chase', start: t, duration: 10, track: e.tracks[2].id });
  const seen = new Set();
  for (let i = 0; i < 120; i++) { e.update(t += 1 / 60, 120, null); seen.add([dimmer(s, 0), dimmer(s, 1)].join()); }
  assert.ok(seen.size > 1);
});

test('channels nobody owns are dark, and a new fixture inherits nothing', () => {
  const s = makeShow();
  s.engine.update(1, 120, null);
  s.rig.remove(s.rig.fixtures[0]);
  assert.equal(s.hub.getChannel(1, 5), 0);
  s.hub.getUniverse(1).fill(255);
  const par = s.rig.spawn('led-par');
  s.engine.update(1.02, 120, null);
  assert.equal(par.attr('Strobe'), 0);
});

test('lasers: the top track wins a projector; hidden clips are known; ties go to the newer', () => {
  const s = makeShow(), e = s.engine, [all, left] = e.tracks;
  const low = e.addLaserCue({ pattern: 'star', start: 0, duration: 4, track: left.id });
  assert.equal(e.coveredBy(low), e.cues[0]);
  e.moveTrack(left.id, -1);
  assert.equal(e.coveredBy(low), null);
  assert.equal(e.coveredBy(e.cues.find((c) => c.pattern === 'beam-fan')), null, 'the right laser still shows it');
  const a = e.addLaserCue({ pattern: 'heart', start: 20, duration: 2, track: all.id }), b = e.addLaserCue({ pattern: 'grid', start: 20, duration: 2, track: all.id });
  assert.equal(e.coveredBy(a), b);
  assert.equal(e.coveredBy(b), null);
});

test('fades', () => {
  const c = { start: 10, duration: 4, fadeIn: 1, fadeOut: 2 };
  assert.deepEqual([10, 10.5, 11, 12, 13, 14].map((t) => fadeAt(c, t)), [0, 0.5, 1, 1, 0.5, 0]);
});

test('copy, paste and split', () => {
  const s = makeShow(), e = s.engine;
  const clip = copyCues(e, [e.cues[0], e.cues[1]]);
  const [a, b] = pasteCues(e, clip, 20, (d) => e.tracks.find((t) => t.id === d.track));
  assert.deepEqual([a.start, b.start, a.pattern, b.pattern], [20, 24, 'beam-fan', 'tunnel']);
  a.moves.pulse.amount = 0.1;
  assert.equal(e.cues[0].moves.pulse.amount, 0.5, 'a copy, not the same');
  const right = splitCue(e, b, 25);
  assert.deepEqual([b.duration, right.start, right.duration], [1, 25, 3]);
  assert.equal(valueAt(b, 'size', 1), valueAt(right, 'size', 0));
  assert.equal(valueAt(b, 'size', 1), 0.75);
  assert.equal(splitCue(e, right, 25.01), null);
});

test('a clip pasted into another show keeps its colours; in its own show it follows the palette', () => {
  const pal = (name, c) => ({ id: 'p4', name, colors: [c] }), ref = { palette: 'p4', mode: 'pick', index: 0, every: 1, fade: false };
  const s = makeShow({ ...SHOW, palettes: [pal('My blue', [0, 0, 1])] }), e = s.engine;
  e.cues[0].colorRef = { ...ref };
  const clip = copyCues(e, [e.cues[0]]), onto = () => e.tracks[0], colours = (c) => e.paletteById(c.colorRef.palette).colors[0];
  e.paletteById('p4').colors[0] = [0, 1, 1];
  assert.deepEqual(colours(pasteCues(e, clip, 20, onto)[0]), [0, 1, 1]);
  assert.equal(e.palettes.length, 1);
  applyProject(s.ctx, { ...structuredClone(SHOW), palettes: [pal('Hot red', [1, 0, 0])] }); // another show, where p4 is something else
  const [a, b] = [pasteCues(e, clip, 20, onto)[0], pasteCues(e, clip, 30, onto)[0]];
  assert.deepEqual(colours(a), [0, 0, 1]);
  assert.equal(a.colorRef.palette, b.colorRef.palette, 'one new palette, not two');
  assert.deepEqual(e.paletteById('p4').colors[0], [1, 0, 0], 'the show\'s own is left alone');
  assert.deepEqual(clip.tracks.get(clip.cues[0].track), { groupId: null, target: null });
});

test('a stepped curve cut at a keyframe: the right half starts with that value', () => {
  const s = makeShow(), e = s.engine, c = e.cues[1]; // 4 s from 4 s on
  c.anim = { size: { ease: 'step', keys: [{ t: 0, v: 0.5 }, { t: 0.5, v: 1.5 }, { t: 0.75, v: 0.8 }] } };
  const right = splitCue(e, c, 6);
  assert.deepEqual([valueAt(c, 'size', 0.9), valueAt(right, 'size', 0), valueAt(right, 'size', 0.4), valueAt(right, 'size', 0.6)], [0.5, 1.5, 1.5, 0.8]);
});

test('undone back to the saved state is not "Edited", whatever order things were switched on in', () => {
  const s = makeShow(), c = s.engine.cues[1];
  c.moves = { spin: { dir: 1, every: 16, amount: 1 }, pulse: { every: 1, amount: 0.4 } };
  c.colorRef = { index: 1, palette: 'ice', every: 1, mode: 'cycle', fade: false };
  s.history.record(); s.history.markSaved();
  s.engine.cues[1].start = 5; s.history.record();
  assert.ok(s.history.dirty);
  s.history.undo();
  assert.ok(!s.history.dirty);
});

test('…nor by what an edit leaves behind that nobody can see', () => {
  const cases = {
    'a keyframe set and cleared again': (s) => { const c = s.engine.cues[0]; setKey(c, 'size', 0.5, 1); clearKeys(c, 'size', 0.5); },
    'a fade as long as its clip, rounded up': (s) => { const c = s.engine.cues[0]; c.duration = (240 / 126) * 2; c.fadeIn = Math.round(c.duration * 100) / 100; },
    'curves made in another order than the list\'s': (s) => { const c = s.engine.cues[0]; setKey(c, 'brightness', 0, 1); setKey(c, 'size', 0, 1); },
    'a room higher than one can be': (s) => s.room.build(14, 18, 80),
  };
  for (const what in cases) {
    const s = makeShow();
    cases[what](s); s.history.record(); s.history.markSaved();
    s.engine.cues[2].start = 1; s.history.record(); s.history.undo();
    assert.ok(!s.history.dirty, what);
  }
});

test('curves from a show file: only what makes sense, always in the same order', () => {
  const k = (v) => ({ ease: 'smooth', keys: [{ t: 2, v }, { t: 0, v }, { t: NaN, v }, { t: 0.5, v: 'x' }] });
  const a = loadAnim({ brightness: k(1), nonsense: k(1), flow: k(1), size: { ...k(2), ease: 'odd' }, posX: { keys: [] }, constructor: k(1) });
  assert.equal(JSON.stringify(a), '{"size":{"ease":"linear","keys":[{"t":0,"v":2},{"t":1,"v":2}]},"brightness":{"ease":"smooth","keys":[{"t":0,"v":1},{"t":1,"v":1}]}}');
  for (const bad of [null, 'x', 7, [], {}, { size: null }]) assert.equal(loadAnim(bad), undefined);
});

test('a room is as big as one can be, wherever the size comes from', () => {
  const s = makeShow({ ...SHOW, room: { w: 1000, d: 1, h: 500 } });
  assert.deepEqual(s.room.size, { width: 200, depth: 3, height: 60 });
  s.room.build(14, 18, 6);
  assert.deepEqual(s.serialize().room, { w: 14, d: 18, h: 6 });
});

test('the Speed fader back at 100 %: with the next beat everything is on the music again', () => {
  const s = makeShow(), e = s.engine;
  let t = 0;
  const run = (secs) => { for (let i = 0; i < secs * 60; i++) e.update(t += 1 / 60, 120, null); };
  run(1); e.masters.speed = 0.5; run(3.2);
  assert.ok(Math.abs(e._warp + 1.6) < 0.02);
  e.masters.speed = 1; run(0.6); // (a beat is half a second)
  assert.equal(e._warp, 0);
  assert.ok(Math.abs(e._now.moveBeat - t * 2) < 1e-6);
});

test('the clock: a loop holds whoever is in it, a jump past it goes on, the show starts over', () => {
  const t = new Transport(null), run = (secs) => { for (let i = 0; i < secs * 60; i++) t.update(1 / 60); };
  const near = (v) => assert.ok(Math.abs(t.time - v) < 0.05, `${t.time} for ${v}`);
  t.loopEnd = 10; t.loop = { a: 4, b: 10 };
  let jumps = 0; t.onChange((_t, why) => { if (why === 'loop') jumps++; });
  t.seek(9.5); run(1); near(4.5); assert.equal(jumps, 1); // (also when the loop ends where the show does)
  t.loop = { a: 1, b: 3 }; t.seek(5); run(1); near(6);
  t.seek(2.5); run(1); near(1.5);
  t.loop = null; t.seek(9.5); run(1); near(0.5);
  t.stop(); near(0);
});

test('the house light of a new show: on while you build, off for the show, the user\'s once switched', () => {
  const lamp = { on: null, setOn(v) { this.on = v; } }, a = new Atmosphere({ scene: { fog: {} }, renderer: {}, ambient: {}, houseLight: lamp, hazeUniform: {} });
  a.setHouse('task'); a.setBuilding(true); assert.equal(lamp.on, true);
  a.setBuilding(false); assert.equal(lamp.on, false); assert.equal(a.houseMode, 'task');
  a.setHouse(true); a.setBuilding(false); assert.equal(lamp.on, true);
  a.setHouse(false); a.setBuilding(true); assert.equal(lamp.on, false);
});

test('new fixtures: a free spot in the room, a name of their own, the next free addresses', () => {
  const s = makeShow({ ...SHOW, room: { w: 9, d: 9, h: 4 }, fixtures: [] });
  for (let i = 0; i < 70; i++) s.rig.spawn(i % 3 ? 'moving-head' : 'laser');
  const pos = s.serialize().fixtures;
  assert.equal(new Set(pos.map((f) => f.label)).size, 70);
  assert.ok(pos.every((f) => Math.abs(f.pos[0]) <= 4.5 && f.pos[1] < 4 && Math.abs(f.pos[2]) <= 4.5));
  assert.ok(!s.patch.collisions().some(Boolean));
  assert.ok(new Set(pos.map((f) => f.universe)).size > 1);
});
