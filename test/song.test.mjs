// Listening: tempo and bar 1 on a song whose answers are known.
import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeTempo } from '../src/audio/bpm.js';
import { BeatEar } from '../src/audio/BeatEar.js';
import { songLevels } from '../src/audio/levels.js';
import { analyzeSong } from '../src/auto/analyze.js';
import { demoBuffer, shifted, BPM, BAR, PARTS } from './lib/song.mjs';

test('the demo song: clean, and the drop is the loudest part', () => {
  const b = demoBuffer(), l = b.getChannelData(0), loud = {};
  assert.ok(l.every((v) => Number.isFinite(v) && Math.abs(v) <= 1));
  for (const [name, from, n] of PARTS) { let e = 0; const a = Math.floor(from * BAR * b.sampleRate), z = Math.floor((from + n) * BAR * b.sampleRate); for (let i = a; i < z; i++) e += l[i] * l[i]; loud[name] = 10 * Math.log10(e / (z - a)); }
  assert.ok(loud.Drop > loud.Groove + 3 && loud.Drop > loud.Break + 4 && loud.Groove > loud.Intro + 4, JSON.stringify(loud));
});

for (const late of [0, 0.7, 1.31]) {
  test(`tempo and beat, the song starting ${late} s late`, () => {
    const t = analyzeTempo(shifted(late)), beat = 60 / BPM;
    assert.ok(Math.abs(t.bpm - BPM) < 0.05, String(t.bpm));
    const off = ((t.offset - late) / beat) % 1;
    assert.ok(Math.min(Math.abs(off), 1 - Math.abs(off)) * beat < 0.012, `beat off by ${off} beats`);
  });
}

test('one damaged sample does not make it deaf for the rest of the song', () => {
  const b = shifted(0), l = b.getChannelData(0);
  l[50000] = NaN; l[60000] = Infinity;
  const v = songLevels(b), an = analyzeSong(b, { bpm: BPM, offset: 0 });
  for (const band of ['bass', 'mid', 'high']) assert.ok(v[band].every((x) => x >= 0 && x <= 1) && v[band].slice(2000).some((x) => x > 0.5), band);
  assert.ok(an.bars.every((x) => Number.isFinite(x.energy)));
  assert.ok(Math.abs(analyzeTempo(b).bpm - BPM) < 0.05);
});

test('hears the beat of sound that comes in, also on a slow computer', () => {
  const b = demoBuffer(), rate = b.sampleRate, l = b.getChannelData(0), r = b.getChannelData(1), x = l.map((v, i) => (v + r[i]) / 2);
  // [seconds between two pictures] — a fast one, a slow one, and one that gets stuck now and then
  for (const [name, step] of [['60 a second', () => 1 / 60], ['15 a second', () => 1 / 15], ['stuck for 0.4 s, five times a minute', (n) => (n % 700 === 699 ? 0.4 : 1 / 60)]]) {
    const ear = new BeatEar(120);
    let t = 0, at = 0, good = 0, all = 0, last = -Infinity;
    for (let n = 0; ; n++) {
      const dt = step(n), to = Math.round((t += dt) * rate);
      if (t > 38 * BAR) break;
      ear.take(x.subarray(at, to), rate);
      at = to;
      const beat = ear.run(Math.min(dt, 0.1)), off = beat - (t * BPM) / 60;
      assert.ok(beat >= last, 'it never runs back');
      last = beat;
      if (t > 10) { all++; if (Math.abs(off - Math.round(off)) < 0.1) good++; }
    }
    assert.ok(Math.abs(ear.bpm - BPM) < 0.5, `${name}: ${ear.bpm} BPM`);
    assert.ok(good / all > 0.95, `${name}: on the beat ${Math.round((100 * good) / all)} % of the time`);
  }
});

test('drum & bass by ear: the real tempo or half of it, never two thirds', () => {
  // the two-step beat: kick on one and after three, snare on two and four, hats on every eighth
  const beat = (bpm, from) => (t) => {
    const b = (t * bpm) / 60 + from, q = b % 4, since = (x, len = 0.05) => Math.exp((-((q - x + 4) % 4) * 60) / bpm / len);
    const kick = Math.max(since(0), since(2.5)), snare = Math.max(since(1), since(3)), hat = Math.exp((-(q % 0.5) * 60) / bpm / 0.03);
    return { bass: 0.62 + 0.3 * kick, mid: 0.6 + 0.25 * snare, high: 0.5 + 0.3 * snare + 0.12 * hat };
  };
  for (const bpm of [165, 170, 174, 178]) for (const from of [0, 0.7, 1.6, 2.9]) {
    const ear = new BeatEar(120), bands = beat(bpm, from);
    for (let k = 0; k < 60 * 24; k++) ear.hear(bands(k / 60), 1 / 60);
    assert.ok([0.5, 1].some((r) => Math.abs(ear.bpm / bpm / r - 1) < 0.02), `${bpm} BPM from beat ${from}: heard ${ear.bpm.toFixed(1)}`);
  }
});
