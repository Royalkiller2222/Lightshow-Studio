// The style "From the middle": the rays, the moves they are thrown with, the rig they stand on, the
// show Auto writes with them, and the one it improvises by ear.
import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeSong } from '../src/auto/analyze.js';
import { riff, moments, path } from '../src/auto/burst.js';
import { generateShow, LiveDirector, normalizeAutoSettings, MOODS, INTENSITIES, RAY_PALETTES } from '../src/auto/director.js';
import { RiffEar } from '../src/auto/liverays.js';
import { middleSpots, middleOf, voicesOf, rayTracks, matchSpots, laserSpots, LASER_COUNTS } from '../src/core/rigs.js';
import { applyMoves, normalizeMoves } from '../src/laser/moves.js';
import { evalEnvelope, loadAnim } from '../src/laser/envelopes.js';
import { paletteColor, normalizeColorRef } from '../src/laser/palettes.js';
import { PATTERNS, patternByKey, patternStrokes } from '../src/laser/patterns.js';
import { laserParams } from '../src/show/ShowEngine.js';
import { demoBuffer, BPM, BAR } from './lib/song.mjs';
import { makeShow } from './lib/show.mjs';

const ROOM = { width: 14, depth: 18, height: 6 }, BEAT = BAR / 4;
let heard = null;
const song = () => (heard ||= analyzeSong(demoBuffer(), { bpm: BPM, offset: 0 }));
const make = (settings = {}, { voices = 4, seed = 1, ...more } = {}) => generateShow(song(), { style: 'middle', ...settings }, { rig: { voices }, seed, ...more });
const end = (c) => c.start + c.duration;
const part = (kind, nth = 0) => song().sections.filter((s) => s.kind === kind)[nth];
const during = (show, s) => show.cues.filter((c) => c.start >= s.t - 0.02 && c.start < s.end - 0.02);
/** Which way the beams of a pattern point: angles from straight up, −π..π. */
const ways = (key, open, phase = 0.3) => patternStrokes(patternByKey(key), { phase }, open).filter((s) => s.length).map((s) => { const [x, y] = s.length === 1 ? s[0] : s[Math.floor(s.length / 2)]; return Math.atan2(x, y); });

test('rays: Size opens them, from one line to the whole room', () => {
  const rays = PATTERNS.filter((p) => p.group === 'rays');
  assert.ok(rays.length >= 10);
  for (const key of ['beam-arch', 'wings', 'hourglass', 'clover']) {
    const covers = (open) => new Set(ways(key, open).map((a) => Math.round(a / 0.12))).size; // how much of the circle the beams point to
    assert.ok(patternByKey(key).opens && covers(1) > covers(0.4) && covers(0.4) > covers(0.05), key);
  }
  assert.ok(ways('beam-arch', 0.02).every((a) => Math.abs(a) < 0.1), 'shut: one line upwards');
});

test('Burst: small and white-hot at first, then a soft landing at what is set', () => {
  const at = (t) => applyMoves({ burst: { amount: 1 } }, { size: 1, brightness: 0.8, rotZ: 0, color: [0, 0.4, 1] }, 0, null, { t, d: 1 });
  assert.ok(at(0).size < 0.15 && Math.min(...at(0).color) > 0.5);
  let last = 0;
  for (let t = 0; t <= 1; t += 0.05) { const s = at(t).size; assert.ok(s >= last); last = s; }
  assert.ok(last > 0.75 && last <= 1 && at(0.3).size - at(0).size > at(1).size - at(0.3).size, 'most of the way in the first third');
  assert.ok(at(1).color[0] < 0.1);
});

test('Swish arrives from the side it says; Swing is furthest out on the beat', () => {
  const swish = (t, dir) => applyMoves({ swish: { amount: 0.5, dir } }, { size: 1, brightness: 1, rotZ: 1, color: [1, 1, 1] }, 0, null, { t, d: 1 }).rotZ - 1;
  assert.ok(Math.abs(swish(0, 1) - Math.PI / 2) < 0.01 && Math.abs(swish(0, -1) + Math.PI / 2) < 0.01 && Math.abs(swish(1, 1)) < 0.35);
  const swing = (beat) => applyMoves({ swing: { amount: 1, every: 2 } }, { size: 1, brightness: 1, rotZ: 0, color: [1, 1, 1] }, beat).rotZ;
  assert.ok(swing(0) > 1.5 && swing(1) < -1.5 && Math.abs(swing(0.5)) < 0.01);
});

test('curves that start fast or slow, and a colour that turns into another', () => {
  const v = (ease, t) => evalEnvelope({ ease, keys: [{ t: 0, v: 0 }, { t: 1, v: 1 }] }, t);
  assert.ok(v('out', 0.3) > 0.45 && v('in', 0.3) < 0.2);
  for (const ease of ['in', 'out']) assert.ok(v(ease, 0) === 0 && v(ease, 1) === 1);
  const pals = [{ id: 'p', name: 'P', colors: [[1, 0, 0], [0, 0, 1]] }], ref = { palette: 'p', mode: 'blend', index: 0, to: 1, every: 1, fade: false };
  assert.deepEqual(normalizeColorRef(ref), ref);
  assert.deepEqual(paletteColor(pals, ref, 0, 0), [1, 0, 0]);
  assert.deepEqual(paletteColor(pals, ref, 0, 1), [0, 0, 1]);
});

test('six lasers in the middle: in the room, symmetrical, recognised again, in four groups', () => {
  for (const room of [ROOM, { width: 6, depth: 8, height: 3 }]) {
    const spots = middleSpots(room);
    assert.equal(spots.length, 6);
    for (const s of spots) assert.ok(Math.abs(s.pos[0]) < room.width / 2 && s.pos[1] > 0.5 && s.pos[1] < room.height && Math.abs(s.pos[2]) < room.depth / 2);
    assert.deepEqual(matchSpots(spots, room), { n: 6, middle: true, above: false });
    assert.ok(Math.abs(middleOf(spots).at[0]) < 0.01 && !middleOf(spots).above);
  }
  for (const n of LASER_COUNTS) { assert.deepEqual(matchSpots(laserSpots(n, ROOM), ROOM), { n, middle: false, above: false }); assert.equal(middleOf(laserSpots(n, ROOM)), null, 'across the stage is not the middle'); }
  const xs = middleSpots(ROOM).map((s) => s.pos[0]), groups = voicesOf(xs);
  assert.equal(groups.length, 4);
  assert.deepEqual(groups.map((g) => g.length), [1, 1, 2, 2]);
  for (const g of groups.slice(2)) assert.ok(Math.abs(g.reduce((a, i) => a + xs[i], 0)) < 0.01, 'a left one with a right one');
  // however many lasers there are: every one has something to do
  for (const list of [[0], [-1, 1], [-1, 0, 1], [-2, -1, 1, 2], xs, [-3, -2, -1, 0, 1, 2, 3, 4]]) {
    const tracks = rayTracks(list);
    assert.equal(tracks.length, 4);
    assert.deepEqual([...new Set(tracks.flat())].sort((a, b) => a - b), list.map((_, i) => i));
  }
});

test('it hears the riff: the snares on two and four, in every drop', () => {
  for (const nth of [0, 1]) {
    const R = riff(song(), part('drop', nth)), snares = R.hits.filter((h) => h.kind === 'snare' && h.w > 0.8).map(R.beatOf);
    assert.equal(R.loop, 1);
    assert.deepEqual(snares, [1, 3]);
    for (const h of R.hits) for (const x of R.times(h)) assert.ok(x.t > part('drop', nth).t - 0.1 && x.t < part('drop', nth).end);
  }
});

test('good clips whatever is asked for: inside the song, never two at once on a track, each its own', () => {
  for (const voices of [1, 2, 3, 4]) for (const { key: intensity } of INTENSITIES) for (const { key: mood } of MOODS) {
    const show = make({ intensity, mood }, { voices, seed: voices });
    assert.ok(show.cues.length > 40);
    const own = new Set();
    for (const c of show.cues) {
      assert.ok(patternByKey(c.pattern) && show.lanes.includes(c.lane) && c.start >= 0 && end(c) <= song().duration + 0.05 && c.duration >= 0.05);
      assert.deepEqual(normalizeMoves(c.moves), c.moves);
      assert.deepEqual(loadAnim(c.anim), c.anim);
      assert.ok(paletteColor(show.palettes, c.colorRef), 'a colour that exists');
      for (const k in c.params) assert.ok(Number.isFinite(c.params[k]), k);
      assert.ok((c.fadeIn || 0) <= c.duration && (c.fadeOut || 0) <= c.duration);
      // (a clip is edited on its own: none may share its settings with another)
      for (const o of [c.params, c.colorRef, ...Object.values(c.moves || {}), ...Object.values(c.anim || {})]) { assert.ok(!own.has(o)); own.add(o); }
    }
    for (const lane of show.lanes) { const list = show.cues.filter((c) => c.lane === lane); list.forEach((c, i) => assert.ok(!i || c.start >= end(list[i - 1]) - 0.005, `${lane} overlaps at ${c.start}`)); }
  }
});

test('a drop: dark before it, every laser on it, and on every snare', () => {
  for (const seed of [1, 2, 3]) {
    const show = make({}, { seed });
    for (const nth of [0, 1]) {
      const d = part('drop', nth), on = (t) => show.cues.filter((c) => t >= c.start && t < end(c)), full = (t) => new Set(show.cues.filter((c) => Math.abs(c.start - t) < 0.05).map((c) => c.lane)).size === 4;
      assert.equal(on(d.t - 0.2).length, 0, 'black just before');
      assert.ok(full(d.t), 'everything at once');
      const R = riff(song(), d);
      const { loud } = moments(R, { barLen: song().barLen }); // (in a fast song one snare a bar gets every laser, the other one an answer)
      assert.ok(loud.size >= 1 && [...loud].every((h) => h.kind === 'snare'));
      for (const h of loud) for (const x of R.times(h).slice(1, -1)) assert.ok(full(x.t), `the snare at ${x.t.toFixed(2)}`);
      let dark = 0;
      for (let t = d.t; t < d.end - 0.1; t += 0.02) { dark = on(t).length ? 0 : dark + 0.02; assert.ok(dark < 1.2, `dark for long at ${t.toFixed(1)}`); }
    }
  }
});

test('never one figure over and over, never one colour alone', () => {
  for (const seed of [1, 2, 3, 4]) {
    const show = make({}, { seed });
    for (const nth of [0, 1]) {
      const list = during(show, part('drop', nth)), used = new Set(list.map((c) => c.pattern));
      assert.ok(used.size >= 8, `${used.size} figures in a drop`);
      const spinning = list.filter((c) => c.moves?.spin).reduce((a, c) => a + c.duration, 0) / list.reduce((a, c) => a + c.duration, 0);
      assert.ok(spinning < 0.3, `${(spinning * 100).toFixed()} % of it only turns`);
    }
    for (const c of show.cues) assert.ok(c.colorRef.mode === 'mix' && new Set(c.colorRef.of).size > 1, `${c.pattern} at ${c.start} has one colour`);
    // where every laser shines at once, they don't all have the same ones
    const starts = new Map(); for (const c of show.cues) starts.set(c.start, [...(starts.get(c.start) || []), c]); // (Map.groupBy: not in Node 20, which builds the releases)
    for (const [t, all] of starts) if (all.length === 4) assert.ok(new Set(all.map((c) => String(c.colorRef.of))).size >= 3, `at ${t}`);
    assert.ok(show.cues.filter((c) => c.params.trail).length > show.cues.length / 2, 'most of it leaves a trail');
  }
});

test('a gesture begins where the one before it ended', () => {
  const pick = (list) => list[Math.floor(Math.random() * list.length)], R = riff(song(), part('drop')), M = moments(R, { barLen: song().barLen, intensity: 'wild' });
  for (let i = 0; i < 50; i++) {
    const way = path(M, { beats: R.loop * 4, beatOf: R.beatOf, beatLen: BEAT, pick }), over = new Set(['bow', 'swoosh', 'weave', 'run', 'climb', 'fan', 'wings', 'row']);
    way.forEach((g, k) => { const next = way[k + 1]; if (next && g.gesture !== 'star' && next.gesture !== 'star' && over.has(g.gesture) && over.has(next.gesture)) assert.ok(Math.cos(g.from - next.from) < 0, `${g.gesture} from ${g.from}, then ${next.gesture} from ${next.from}`); });
  }
});

test('what comes back looks the same again, in swapped colours; another take is another show', () => {
  const show = make(), [a, b] = [0, 1].map((n) => during(show, part('drop', n)).slice(0, 40));
  assert.deepEqual(a.map((c) => c.pattern).slice(0, 12), b.map((c) => c.pattern).slice(0, 12));
  assert.notDeepEqual(a.map((c) => c.colorRef.index), b.map((c) => c.colorRef.index));
  assert.deepEqual(make(), show);
  assert.notDeepEqual(make({}, { seed: 2 }).cues, show.cues);
  assert.ok(Object.values(RAY_PALETTES).every((p) => p.colors.length >= 4));
});

test('the bells in the break: thrown to the side they ring on, also with the picture turned round', () => {
  for (const leanSign of [1, -1]) {
    const show = make({}, { leanSign }), bells = song().sides.filter((s) => s.t0 > 20 * BAR && s.t0 < 24 * BAR);
    for (const b of bells) {
      const c = show.cues.find((x) => Math.abs(x.start - b.t0) < 0.02 && x.pattern === 'wings');
      assert.ok(c, `a throw at ${b.t0.toFixed(1)}`);
      // (up, turned by rotZ: −sin is where it points sideways; leanSign: which side the audience sees that on)
      assert.equal(-Math.sin(c.params.rotZ) * leanSign > 0, b.side === 'R');
    }
    assert.ok(show.followed.sides >= bells.length);
    assert.equal(make({ stereo: false }, { leanSign }).followed.sides, 0);
  }
});

/** The levels of music with a bass drum on one and three and a snare on two and four. */
const drums = (b) => { const q = ((b % 4) + 4) % 4, f = q % 1, kick = Math.floor(q) % 2 === 0, hit = Math.exp(-f * 6); return { bass: 0.72 + (kick ? 0.2 * hit : 0), mid: 0.7 + (kick ? 0.02 : 0.16) * hit, high: 0.55 + (kick ? 0.04 : 0.3) * hit, bright: 10.5 }; };

test('by ear: it learns the riff and is right on it', () => {
  const ear = new RiffEar(), dt = 1 / 60;
  assert.equal(ear.riff(), null);
  for (let i = 0; i < 16 / dt; i++) { const beat = (i * dt * 120) / 60; ear.hear(drums(beat), beat, dt); }
  const R = ear.riff();
  assert.deepEqual(R.filter((h) => h.kind === 'snare').map((h) => h.slot / 12), [1, 3]);
  assert.deepEqual(R.filter((h) => h.kind === 'kick').map((h) => h.slot / 12), [0, 2]);

  for (const fps of [60, 24]) {
    const dir = new LiveDirector(normalizeAutoSettings({ style: 'middle' }), 3), step = 1 / fps, xs = middleSpots(ROOM).map((s) => s.pos[0]);
    dir.tracks = rayTracks(xs); dir.voices = 4;
    let late = 0, stars = 0, dark = 0, longest = 0, before = null;
    for (let i = 0; i < 40 * fps; i++) {
      const beat = i * step * 2; // 120 BPM
      dir.update({ beat, bands: drums(beat), dt: step, pulse: 0.8 });
      const now = xs.map((_, k) => dir.cueFor(k));
      for (const c of now) if (c) assert.ok(patternByKey(c.pattern) && Object.values(c.params).flat().every(Number.isFinite) && c.mix.colors.length > 1);
      if (i < 24 * fps) continue;
      dark = now.some(Boolean) ? 0 : dark + step; longest = Math.max(longest, dark);
      if (now.every(Boolean) && !before?.every(Boolean)) { stars++; const q = (beat % 4) % 2; late = Math.max(late, Math.abs(q - 1) / 2); }
      before = now;
    }
    assert.ok(stars >= 7 && late <= 0.06, `${stars} stars, up to ${(late * 1000).toFixed()} ms from the snare at ${fps} pictures a second`);
    assert.ok(longest < 1.1, `dark for ${longest.toFixed(1)} s`);
  }
});

test('by ear: calm music gets a slow star and few throws; silence gets the plain beat', () => {
  const dir = new LiveDirector(normalizeAutoSettings({ style: 'middle' }), 3), dt = 1 / 60;
  let beat = 0;
  const run = (secs, bands) => { let on = 0, n = 0; for (let i = 0; i < secs / dt; i++, n++) { beat += dt * 2; dir.update({ beat, bands: bands && bands(beat), dt }); if (dir.cueFor(0)) on++; } return on / n; };
  run(12, drums);
  assert.equal(dir.tier, 2);
  run(14, () => ({ bass: 0.4, mid: 0.6, high: 0.35, bright: 9 }));
  assert.equal(dir.tier, 0);
  assert.ok(run(20, () => ({ bass: 0.4, mid: 0.6, high: 0.35, bright: 9 })) > 0.8, 'something is always there');
  run(8, null);
  assert.ok(dir.silent && run(10, null) > 0.6);
});

test('live Auto on a loaded song draws what the tracks would draw, with any number of lasers', () => {
  for (const xs of [[0], [-1, 1], [-1, 0, 1], middleSpots(ROOM).map((s) => s.pos[0])]) {
    const tracks = rayTracks(xs), show = make({}, { voices: voicesOf(xs).length }), { engine } = makeShow(), dir = new LiveDirector(normalizeAutoSettings({ style: 'middle' }), 3);
    dir.tracks = tracks;
    dir.follow(show, engine.palettes, tracks);
    for (let bar = 0.3; bar < 40; bar += 0.77) {
      const t = bar * BAR;
      dir.update({ beat: bar * 4, time: t, bands: null, dt: 0.016 });
      xs.forEach((_, i) => {
        const want = show.lanes.filter((l) => tracks[+l[1]].includes(i)).map((l) => show.cues.findLast((c) => c.lane === l && t >= c.start && t < end(c))).find(Boolean), got = dir.cueFor(i);
        assert.equal(got?.pattern, want?.pattern, `laser ${i} of ${xs.length} at bar ${bar.toFixed(2)}`);
        if (!got) return;
        const { p } = engine.moment(got, patternByKey(got.pattern), t, bar * 4, null);
        for (const k in laserParams()) assert.ok([p[k]].flat().every(Number.isFinite), k);
      });
    }
  }
});
