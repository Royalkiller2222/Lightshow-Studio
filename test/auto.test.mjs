// Auto: what it hears in a song whose answers are known, and the show it makes of it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeSong, applySongMap, normalizeSongMap } from '../src/auto/analyze.js';
import { generateShow, LiveDirector, normalizeAutoSettings, LOOKS, MOODS, INTENSITIES, MOOD_PALETTES } from '../src/auto/director.js';
import { stageSides, laserSpots, LASER_COUNTS } from '../src/core/rigs.js';
import { normalizeMoves } from '../src/laser/moves.js';
import { loadAnim } from '../src/laser/envelopes.js';
import { patternByKey, addImported, removeImported } from '../src/laser/patterns.js';
import { defaultPalettes, paletteColor, paletteMix } from '../src/laser/palettes.js';
import { LaserFrame, buildFrame } from '../src/laser/frame.js';
import { demoBuffer, BPM, BAR } from './lib/song.mjs';
import { makeShow } from './lib/show.mjs';

const ROOM = { width: 14, depth: 18, height: 6 };
const rigOf = (n) => stageSides(laserSpots(n, ROOM).map((s) => s.pos[0]));
let heard = null;
const song = () => (heard ||= analyzeSong(demoBuffer(), { bpm: BPM, offset: 0 }));
const make = (opts = {}, settings = {}) => generateShow(song(), settings, { palettes: defaultPalettes(), rig: rigOf(3), seed: 1, ...opts });
const colourOf = (show, ref) => paletteColor([...defaultPalettes(), ...show.palettes], ref);
const end = (c) => c.start + c.duration;

test('the parts of the song: found, at the right bar, by the right name', () => {
  const an = song(), at = (bar) => an.sections.find((s) => Math.abs(s.t - bar * BAR) < 0.1);
  for (const [bar, kind] of [[0, 'intro'], [4, 'verse'], [8, 'build'], [12, 'drop'], [20, 'break'], [24, 'build'], [28, 'drop']]) assert.equal(at(bar)?.kind, kind, `bar ${bar}: ${an.sections.map((s) => `${s.name} ${s.t.toFixed(1)}`)}`);
  assert.equal(an.sections.at(-1).kind, 'outro');
  assert.deepEqual(an.drops.filter((d) => at(12) && (Math.abs(d.t - 12 * BAR) < 0.1 || Math.abs(d.t - 28 * BAR) < 0.1)).length, 2);
  assert.equal(at(12).group, at(28).group); // the second drop is the first one coming back
  assert.equal(an.meter, 4);
  assert.equal(an.drift, false);
});

test('the bells in the break: right, left, right, left', () => {
  const bells = song().sides.filter((s) => s.t0 > 20 * BAR && s.t0 < 24 * BAR);
  assert.ok(bells.length >= 6, String(bells.length));
  bells.forEach((b, i) => assert.equal(b.side, i % 2 ? 'L' : 'R'));
});

test('every kind of show is made of good clips, inside the song, never two at once on a track', () => {
  for (const n of LASER_COUNTS) for (const { key: intensity } of INTENSITIES) for (const { key: mood } of MOODS) for (const seed of [1, 2]) {
    const show = make({ rig: rigOf(n), seed }, { intensity, mood });
    assert.ok(show.cues.length > 8);
    for (const lane of ['all', 'left', 'right']) {
      const list = show.cues.filter((c) => c.lane === lane);
      if (n === 1) assert.ok(lane === 'all' || !list.length);
      list.forEach((c, i) => assert.ok(!i || c.start >= end(list[i - 1]) - 0.01, `${n} ${intensity} ${mood} ${seed}: ${lane} overlaps at ${c.start}`));
    }
    for (const c of show.cues) {
      assert.ok(patternByKey(c.pattern) && c.start >= 0 && end(c) <= song().duration + 0.01 && c.duration >= 0.1);
      assert.deepEqual(normalizeMoves(c.moves), c.moves);
      assert.deepEqual(loadAnim(c.anim), c.anim);
      assert.ok(Object.keys(c.moves || {}).length <= 2, 'more than two moves at once');
      assert.ok(colourOf(show, c.colorRef), 'a colour that exists');
      for (const k in c.params) assert.ok(Number.isFinite(c.params[k]), k);
    }
  }
});

test('small before big: a beam or two in the quiet parts, dark, then the full room', () => {
  for (const seed of [1, 2, 3, 4, 5]) {
    const show = make({ seed }), main = show.cues.filter((c) => c.lane === 'all'), on = (t) => show.cues.filter((c) => t >= c.start && t < end(c));
    const lightAt = (bar) => LOOKS[main.find((c) => bar * BAR >= c.start && bar * BAR < end(c)).pattern].light;
    assert.equal(lightAt(1), 0);
    assert.equal(lightAt(21), 0);
    assert.equal(lightAt(12.5), 2);
    assert.equal(lightAt(30), 2);
    for (const drop of [12, 28]) {
      assert.equal(on(drop * BAR - 0.2).length, 0, 'dark just before the drop');
      assert.equal(on(drop * BAR + 0.05).length, 1, 'every laser on one picture as it hits');
    }
    const bright = (c) => { const rgb = colourOf(show, c.colorRef); return Math.min(...rgb) > 0.45 * Math.max(...rgb); };
    for (const c of main) if (LOOKS[c.pattern].light === 2) assert.ok(!bright(c), `white haze in ${c.pattern}`);
  }
});

test('mostly moves, hardly any keyframes', () => {
  const show = make({}, { sweeps: false, stereo: false }), keyed = show.cues.filter((c) => c.anim);
  for (const c of keyed) assert.ok(song().sections.some((s) => s.kind === 'build' && c.start >= s.t - 0.01 && c.start < s.end), 'keyframes outside a build');
  assert.ok(show.cues.filter((c) => c.moves).length > show.cues.length * 0.7);
});

test('a sound on one side: that side answers, and the same bell gets the same picture', () => {
  const show = make(), bells = show.cues.filter((c) => c.lane !== 'all' && c.start > 20 * BAR && c.start < 24 * BAR);
  assert.ok(bells.length >= 6 && show.followed.sides >= 6);
  bells.forEach((c, i) => { assert.equal(c.lane, i % 2 ? 'left' : 'right'); assert.equal(c.pattern, bells[0].pattern); });
  const alone = make({ rig: rigOf(1) });
  assert.ok(alone.cues.some((c) => c.anim?.posX), 'one laser leans over instead');
  assert.ok(!make({}, { stereo: false }).cues.some((c) => c.lane !== 'all' && c.start > 20 * BAR && c.start < 24 * BAR));
});

test('the same choices make the same show; another take is another show', () => {
  assert.deepEqual(make({ seed: 7 }), make({ seed: 7 }));
  assert.notDeepEqual(make({ seed: 7 }).cues.map((c) => c.pattern), make({ seed: 8 }).cues.map((c) => c.pattern));
});

test('a pattern the user imported is seen in most shows, once or twice, in its own colours', () => {
  addImported({ key: 'ild:logo', label: 'Logo', group: 'imported', colored: true, fps: 30, data: '', frames: [[[[0, 0], [1, 1]]]] });
  let shows = 0;
  for (let seed = 1; seed <= 60; seed++) {
    const mine = make({ seed }).cues.filter((c) => c.pattern === 'ild:logo');
    shows += mine.length > 0;
    assert.ok(mine.length <= 6 && mine.every((c) => c.colorRef === null));
  }
  assert.ok(shows > 27, `in ${shows} of 60`);
  assert.ok(!make({ seed: 1 }, { imported: false }).cues.some((c) => c.pattern === 'ild:logo'));
  removeImported('ild:logo');
});

test('the user knows better: a section renamed on the song map is directed as such', () => {
  const map = normalizeSongMap({ song: { name: 'x', duration: 1 }, edits: [{ t: 20 * BAR, kind: 'drop', mood: 'aggressive' }] });
  const an = applySongMap(song(), map), sec = an.sections.find((s) => Math.abs(s.t - 20 * BAR) < 0.1);
  assert.equal(sec.kind, 'drop');
  const show = generateShow(an, {}, { palettes: defaultPalettes(), rig: rigOf(3) });
  const c = show.cues.find((x) => x.lane === 'all' && x.start > 21 * BAR && x.start < 24 * BAR);
  assert.equal(LOOKS[c.pattern].light, 2);
  assert.equal(c.colorRef.palette, MOOD_PALETTES.aggressive.id);
});

test('where the lasers stand: the outer ones are the sides, the inner ones the middle', () => {
  assert.deepEqual(rigOf(1).lanes, [-1]);
  assert.deepEqual(rigOf(2).lanes, [0, 1]);
  assert.deepEqual(rigOf(3).lanes, [0, -1, 1]);
  assert.deepEqual(rigOf(4).lanes, [0, -1, -1, 1]);
  assert.deepEqual(rigOf(6).lanes, [0, 0, -1, -1, 1, 1]);
  assert.deepEqual(stageSides([2, 2, 2]), { lanes: [0, 1, 0], apart: false, sides: true, middle: false });
  assert.deepEqual(stageSides([]), { lanes: [], apart: false, sides: false, middle: true });
});

test('live Auto on a loaded song runs that song\'s show, drawn as the timeline would draw it', () => {
  const show = make(), dir = new LiveDirector(normalizeAutoSettings(null), 3), { engine } = makeShow();
  dir.lanes = [0, -1, 1];
  dir.follow(show, engine.palettes);
  const f = new LaserFrame();
  for (const bar of [1, 5, 10, 12.2, 14, 21, 30, 33]) {
    const t = bar * BAR;
    dir.update({ beat: bar * 4, time: t, bands: { bass: 0.5, mid: 0.5, high: 0.5, bright: 10 }, dt: 0.016, palettes: engine.palettes });
    assert.ok(dir.following && !dir.silent);
    [0, 1, 2].forEach((i) => {
      const lane = ['left', 'all', 'right'][i], want = show.cues.find((c) => c.lane === lane && t >= c.start && t < end(c)) || show.cues.find((c) => c.lane === 'all' && t >= c.start && t < end(c)), got = dir.cueFor(i);
      assert.equal(got?.pattern, want?.pattern);
      const { p, opts } = engine.moment(got, patternByKey(got.pattern), t, bar * 4, { bass: 0.5, mid: 0.5, high: 0.5 });
      for (const k in p) if (k !== 'mix') assert.ok(k === 'color' ? p[k].every(Number.isFinite) : Number.isFinite(p[k]), `${k} at bar ${bar}`);
      assert.deepEqual(p.color, colourOf(show, want.colorRef));
      assert.deepEqual(p.mix.colors, paletteMix([...engine.palettes, ...show.palettes], want.colorRef).colors, 'the same colours at once');
      assert.ok(p.mix.colors.length > 1);
      buildFrame(f, patternByKey(got.pattern), p, null, opts);
    });
  }
  dir.update({ beat: 4, time: 13 * BAR, bands: null, dt: 0.016 });
  assert.match(dir.status, /^Drop 1$/);
  dir.update({ beat: 4, time: 12 * BAR - 0.2, bands: null, dt: 0.016 });
  assert.equal(dir.cueFor(1), null); // dark before the drop
});

test('live Auto by ear: small when it is quiet, big when it is loud, on the beat when it hears nothing', () => {
  const dir = new LiveDirector(normalizeAutoSettings(null), 3), dt = 1 / 60, pals = defaultPalettes();
  dir.lanes = [0, -1, 1];
  let beat = 0;
  const run = (secs, bands) => { for (let i = 0; i < secs / dt; i++) { beat += (dt * 128) / 60; dir.update({ beat, bands: bands && bands(beat), dt, palettes: pals }); for (const j of [0, 1, 2]) { const c = dir.cueFor(j); assert.ok(patternByKey(c.pattern) && Object.values(c.params).flat().every(Number.isFinite)); } } };
  // the levels of a house track, as AudioEngine.bands() measures them
  const loud = (b) => ({ bass: 0.74 + 0.2 * Math.exp(-(b % 1) * 5), mid: 0.85, high: 0.68, bright: 10.5 }), soft = () => ({ bass: 0.45, mid: 0.66, high: 0.4, bright: 9.5 });
  run(20, loud);
  assert.equal(dir.tier, 2);
  run(24, soft);
  assert.equal(dir.tier, 0);
  run(1, loud);
  assert.equal(dir.tier, 2, 'the drop, within a second');
  run(12, loud);
  assert.ok(dir.level > 0.8 && !dir.silent && !dir.following);
  run(80, loud);
  assert.ok(dir.tier === 1 || dir._full < 30, 'loud for a minute and a half: a rest somewhere');
  run(8, null);
  assert.ok(dir.silent && dir.level === 0 && dir.tier === 1);
  dir.setSettings({ ...dir.settings, palette: 'ice' });
  run(0.1, null);
  dir.setSettings({ ...dir.settings, intensity: 'wild' }); // (a change: new pictures, now in the chosen colours)
  assert.ok(pals.find((p) => p.id === 'ice').colors.some((c) => c.join() === dir.cueFor(1).params.color.join()));
});

test('no beat, no full power: ambient music stays gentle however loud it is', () => {
  const dir = new LiveDirector(normalizeAutoSettings(null), 3), dt = 1 / 60;
  for (let i = 0; i < 40 * 60; i++) { dir.update({ beat: i / 30, bands: { bass: 0.8, mid: 0.8, high: 0.6, bright: 10 }, pulse: 0.03, dt }); assert.ok(dir.tier < 2); }
});
