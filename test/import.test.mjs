// Shows and rigs from other programs.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { readQlc, qlcSource } from '../src/import/qlc.js';
import { readXsq, xsqSource } from '../src/import/xlights.js';
import { makeLayer } from '../src/show/looks.js';

const near = (a, b, d = 0.005) => assert.ok(Math.abs(a - b) <= d, `${a} instead of ${b}`);
const club = () => qlcSource(readQlc(fs.readFileSync(new URL('./lib/club-rig.qxw', import.meta.url), 'utf8')), 'club-rig.qxw');

test('QLC+: the rig, with a guess for every fixture', () => {
  const src = club();
  assert.equal(src.count, 7);
  assert.equal(src.universes, 2);
  assert.deepEqual(src.kinds.map((k) => [k.label, k.count, k.guess.type]).sort(), [['Generic RGB', 3, 'led-par'], ['Generic Dimmer', 1, 'led-par'], ['Kvant Clubmax 2000', 1, 'laser'], ['Martin MAC 250 Entour', 2, 'moving-head']].sort());
  const { entries } = src.plan({});
  assert.deepEqual([entries[0].label, entries[0].universe, entries[0].startAddress], ['PAR 1', 1, 1]); // (QLC+ counts from 0)
  assert.deepEqual([entries[5].universe, entries[5].startAddress], [2, 1]);
  assert.ok(entries.every((e) => e.pos.every(Number.isFinite)));
});

test('QLC+: a show keeps its exact times, and what each part does', () => {
  const show = club().buildShow('3', () => null);
  assert.equal(show.cues, 11);
  const [wash, heads] = show.tracks;
  assert.deepEqual([wash.groupId, heads.groupId], ['pars', 'movers']);
  assert.deepEqual(wash.cues.slice(0, 2).map((c) => [c.name, c.start, c.duration]), [['Red wash', 0, 16], ['Blue wash', 16, 16]]);
  assert.deepEqual(wash.cues[0].layers.find(([k]) => k === 'c-static')[1].color, [1, 0, 0]);
  const [key, move] = heads.cues[0].layers[0];
  assert.equal(key, 'p-circle');
  near(move.size, 30 / 127); // the heads swing as far as they did there
  near(move.rate, 0.25);     // once in 4 s
  assert.ok(show.tracks.every((t) => t.cues.every((c) => c.layers.every(([k, p]) => makeLayer(k, p)))));
});

test('xLights: effects at their times, in their colours, and sections as markers', () => {
  const xsq = `<?xml version="1.0"?><xsequence><head><mediaFile>song.mp3</mediaFile><sequenceDuration>20</sequenceDuration></head>
<ColorPalettes><ColorPalette>C_BUTTON_Palette1=#FF0000,C_CHECKBOX_Palette1=1</ColorPalette></ColorPalettes><EffectDB><Effect></Effect></EffectDB>
<ElementEffects><Element type="timing" name="Sections"><EffectLayer><Effect label="Verse" startTime="0" endTime="8000"/><Effect label="Chorus" startTime="8000" endTime="20000"/></EffectLayer></Element>
<Element type="model" name="MH left"><EffectLayer><Effect ref="0" name="On" startTime="1000" endTime="5000" palette="0"/></EffectLayer></Element></ElementEffects></xsequence>`;
  const src = xsqSource(readXsq(xsq), 'mini.xsq'), kind = src.kinds[0];
  assert.equal(kind.guess.type, 'moving-head');
  const show = src.buildShow(src.shows[0].id, () => kind.guess.type, { markers: 'Sections' });
  const cue = show.tracks[0].cues[0];
  near(cue.start, 1); near(cue.duration, 4);
  assert.deepEqual(cue.layers.find(([k]) => k === 'c-static')[1].color, [1, 0, 0]);
  assert.deepEqual(show.markers.map((m) => [m.name, m.t]), [['Verse', 0], ['Chorus', 8]]);
});

test('a file of another kind says so', () => {
  assert.throws(() => readQlc('<html></html>'), /QLC\+/);
  assert.throws(() => readXsq('<html></html>'), /xLights/i);
  assert.throws(() => readQlc('not xml at all'));
});
