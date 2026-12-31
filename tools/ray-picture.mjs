// A picture of how an Auto show in the style "From the middle" moves, to judge it
// without watching the whole song (Docs/DESIGN_DECISIONS.md "From the middle").
//
//   node tools/ray-picture.mjs out.png demo
//   node tools/ray-picture.mjs out.png "C:/Music/song.mp3" 0-40,60-75
//
// Time runs to the right. Upwards is the direction light goes in, seen by the
// audience: straight up in the middle of a row, straight down at both edges. A hit
// is a bright point that fans out and glides on; look for holes, for the same thing
// over and over, and for hits that start somewhere else than the last one ended.
// On top the beats (bars longer), below what was heard: red kicks, green the rest.
// White lines: the parts of the song.
//
// The third argument is which seconds to draw, a row for each (else the whole song);
// after it: --energy calm|balanced|wild, --mood dark …, --seed 2 (another take).
// Songs are read by the app itself, muted, so what is heard is exactly what it hears.
import fs from 'node:fs';
import zlib from 'node:zlib';
import { analyzeSong } from '../src/auto/analyze.js';
import { generateShow } from '../src/auto/director.js';
import { patternByKey } from '../src/laser/patterns.js';
import { LaserFrame, buildFrame } from '../src/laser/frame.js';
import { laserParams } from '../src/show/ShowEngine.js';
import { middleSpots, rayTracks } from '../src/core/rigs.js';
import { makeShow } from '../test/lib/show.mjs';

const args = process.argv.slice(2), option = (name, or) => { const i = args.indexOf(`--${name}`); return i < 0 ? or : args.splice(i, 2)[1]; };
const intensity = option('energy', 'balanced'), mood = option('mood', 'auto'), seed = Number(option('seed', 1)), [out, song, which] = args;
if (!out || !song) { console.log('node tools/ray-picture.mjs out.png demo|song [from-to,from-to] [--energy wild] [--mood dark] [--seed 2]'); process.exit(1); }

/** What the app hears in a song file. */
async function listen(file) {
  const { withApp } = await import('./drive.mjs');
  return withApp({ prefs: { volume: 0 }, expose: ['showMaker', 'songAnalysis'] }, async (app) => {
    await app.dropFiles(700, 300, file);
    await app.waitFor(() => { [...document.querySelectorAll('.ask button')].find((b) => /Make a new show/.test(b.textContent))?.click(); return T.showMaker.isOpen; }, 200000);
    return app.js(() => ({ ...T.songAnalysis(), glide: null }));
  });
}
async function demo() {
  const { demoBuffer, BPM } = await import('../test/lib/song.mjs');
  return analyzeSong(demoBuffer(), { bpm: BPM, offset: 0 });
}

const an = song === 'demo' ? await demo() : await listen(song), spots = middleSpots({ width: 14, depth: 18, height: 6 }), tracks = rayTracks(spots.map((s) => s.pos[0]));
const show = generateShow(an, { style: 'middle', intensity, mood }, { rig: { voices: 4 }, seed });
const { engine } = makeShow(), frame = new LaserFrame(), WAYS = 180;
engine.palettes = show.palettes;
const clips = show.cues.map((c) => ({ kind: 'laser', ...c, params: { ...laserParams(), ...c.params } }));

/** How much light goes in each direction at time t: WAYS × [r, g, b], from straight up all the way round. */
function light(t) {
  const sum = new Float32Array(WAYS * 3), beat = ((t - an.first) * an.bpm) / 60, now = clips.filter((c) => t >= c.start && t < c.start + c.duration);
  const add = (angle, w, r, g, b, wide) => {
    for (let d = -2; d <= 2; d++) {
      const k = (((Math.round((angle / (2 * Math.PI)) * WAYS) + d) % WAYS) + WAYS) % WAYS, q = w * Math.exp(-(d * d) / wide);
      sum[k * 3] += r * q; sum[k * 3 + 1] += g * q; sum[k * 3 + 2] += b * q;
    }
  };
  spots.forEach((spot, i) => {
    const clip = show.lanes.filter((l) => tracks[+l[1]].includes(i)).map((l) => now.findLast((c) => c.lane === l)).find(Boolean);
    if (!clip) return;
    const pattern = patternByKey(clip.pattern), { p, opts } = engine.moment(clip, pattern, t, beat, null);
    buildFrame(frame, pattern, p, spot.flip ? { size: 1, flipX: true, limit: 1 } : null, opts);
    for (let k = 0; k < frame.nDot; k++) { const [x, y, r, g, b, w] = frame.dots.subarray(k * 6, k * 6 + 6); add(Math.atan2(x, y), w, r, g, b, 0.5); }
    for (let k = 0; k < frame.nSeg; k++) { const s = frame.segs.subarray(k * 12, k * 12 + 12), a = Math.atan2(s[0], s[1]), b = Math.atan2(s[2], s[3]); add(Math.abs(b - a) > 3 ? a : (a + b) / 2, s[11] * 0.5, s[8], s[9], s[10], 2.5); }
  });
  return sum;
}

const rows = which ? which.split(',').map((x) => x.split('-').map(Number)) : Array.from({ length: Math.ceil(an.duration / 30) }, (_, i) => [i * 30, (i + 1) * 30]);
const W = 1000, TOP = 9, HIGH = TOP + WAYS + 21, H = HIGH * rows.length, px = Buffer.alloc(W * H * 3, 14);
const dot = (x, y, r, g, b) => { if (x >= 0 && x < W && y >= 0 && y < H) { const i = (Math.round(y) * W + x) * 3; px[i] = r; px[i + 1] = g; px[i + 2] = b; } };
rows.forEach(([from, to], row) => {
  const y0 = row * HIGH + TOP, xOf = (t) => Math.round(((t - from) / (to - from)) * W), here = (list) => list.filter((q) => q.t >= from && q.t < to);
  for (let x = 0; x < W; x++) {
    const sum = light(from + ((to - from) * (x + 0.5)) / W);
    for (let y = 0; y < WAYS; y++) { const k = ((WAYS / 2 - y + WAYS) % WAYS) * 3; dot(x, y0 + y, ...[0, 1, 2].map((c) => Math.min(255, 235 * sum[k + c] ** 0.8))); }
  }
  for (const b of here(an.beats)) for (let y = 0; y < 3; y++) dot(xOf(b.t), y0 - 1 - y, 150, 150, 150);
  for (const b of here(an.bars)) for (let y = 0; y < 7; y++) dot(xOf(b.t), y0 - 1 - y, 255, 230, 0);
  for (const s of here(an.sections)) for (let y = 0; y < HIGH; y++) dot(xOf(s.t), row * HIGH + y, 255, 255, 255);
  for (const n of here(an.notes)) { for (let y = 0; y < n.kick * 18; y++) dot(xOf(n.t), y0 + WAYS + 19 - y, 255, 80, 80); for (let y = 0; y < Math.max(n.snare, n.tone) * 18; y++) dot(xOf(n.t) + 1, y0 + WAYS + 19 - y, 90, 220, 90); }
});

/** A PNG, 8 bit RGB. */
function writePng(file) {
  const raw = Buffer.alloc((W * 3 + 1) * H), head = Buffer.alloc(13);
  for (let y = 0; y < H; y++) px.copy(raw, y * (W * 3 + 1) + 1, y * W * 3, (y + 1) * W * 3);
  const crc = (b) => { let c = -1; for (const v of b) { c ^= v; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; } return (c ^ -1) >>> 0; };
  const chunk = (type, data) => { const b = Buffer.alloc(12 + data.length); b.writeUInt32BE(data.length, 0); b.write(type, 4, 'ascii'); data.copy(b, 8); b.writeUInt32BE(crc(b.subarray(4, 8 + data.length)), 8 + data.length); return b; };
  head.writeUInt32BE(W, 0); head.writeUInt32BE(H, 4); head[8] = 8; head[9] = 2;
  fs.writeFileSync(file, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]));
}
writePng(out);
console.log(`${out}: ${show.cues.length} clips over ${an.sections.map((s) => `${s.name} ${s.t.toFixed(0)}`).join(', ')}; ${an.bpm} BPM`);
