// The MP4 writer: the index has to lead to every picture and every bit of sound.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Mp4 } from '../src/media/mp4.js';

const CONTAINERS = ['moov', 'trak', 'mdia', 'minf', 'stbl', 'dinf', 'edts'];
/** The boxes of a file as { name: [{ at, body }] } by path. */
function read(b, from = 0, to = b.length, path = '', out = {}) {
  const v = new DataView(b.buffer, b.byteOffset);
  for (let i = from; i < to;) {
    const size = v.getUint32(i), name = path + String.fromCharCode(...b.subarray(i + 4, i + 8));
    assert.ok(size >= 8 && i + size <= to, `${name}: ${size} bytes at ${i}`);
    (out[name] ??= []).push({ at: i, body: b.subarray(i + 8, i + size) });
    if (CONTAINERS.includes(name.split('/').pop())) read(b, i + 8, i + size, `${name}/`, out);
    i += size;
  }
  return out;
}
const words = (body, skip = 0) => { const v = new DataView(body.buffer, body.byteOffset, body.length); return Array.from({ length: (body.length - skip) >> 2 }, (_, i) => v.getUint32(skip + i * 4)); };

const make = (pieces, audio) => {
  const f = new Mp4({ video: { width: 1280, height: 720, fps: 60 }, audio }), parts = [f.head()], pics = [], snds = [];
  let n = 0;
  for (const [np, ns] of pieces) {
    const p = Array.from({ length: np }, () => ({ data: new Uint8Array(5 + (n % 7)).fill(++n % 251), key: pics.length === 0 || n % 50 === 0 }));
    const s = Array.from({ length: ns }, () => ({ data: new Uint8Array(3 + (n % 4)).fill(++n % 251) }));
    pics.push(...p); snds.push(...s);
    parts.push(f.piece(p, s));
  }
  parts.push(f.tail({ avcC: Uint8Array.of(1, 2, 3, 4), setup: Uint8Array.of(0x11, 0x90), colour: { primaries: 1, transfer: 13, matrix: 6, fullRange: false } }));
  return { file: Uint8Array.from(parts.flatMap((p) => [...p])), pics, snds };
};

/** Follow the index to every sample of a track. */
function samples(file, box, i) {
  const t = 'moov/trak/mdia/minf/stbl/', nth = (k) => box[t + k][i];
  const sizes = words(nth('stsz').body, 12), chunks = words(nth('stco').body, 8), runs = words(nth('stsc').body, 8), out = [];
  let s = 0;
  chunks.forEach((at, c) => { let per = 0; for (let r = 0; r < runs.length; r += 3) if (runs[r] <= c + 1) per = runs[r + 1]; for (let k = 0; k < per; k++) { out.push(file.subarray(at, at + sizes[s])); at += sizes[s++]; } });
  assert.equal(s, sizes.length);
  return out;
}

test('every picture and every sound is where the index says', () => {
  const { file, pics, snds } = make([[60, 47], [60, 47], [60, 46], [13, 11]], { rate: 48000, channels: 2, kind: 'aac', skip: 1024 }), b = read(file);
  assert.deepEqual(samples(file, b, 0).map((x) => [...x]), pics.map((p) => [...p.data]));
  assert.deepEqual(samples(file, b, 1).map((x) => [...x]), snds.map((p) => [...p.data]));
  const keys = words(b['moov/trak/mdia/minf/stbl/stss'][0].body, 8);
  assert.deepEqual(keys, pics.flatMap((p, i) => (p.key ? [i + 1] : [])));
});

test('it lasts as long as it should, and the sound starts after the encoder\'s own silence', () => {
  const { file } = make([[60, 47], [60, 47]], { rate: 48000, channels: 2, kind: 'aac', skip: 1024 }), b = read(file);
  const mvhd = words(b['moov/mvhd'][0].body);
  assert.equal(mvhd[3], 1000);
  assert.equal(mvhd[4], 2000);
  assert.deepEqual(words(b['moov/trak/mdia/minf/stbl/stts'][0].body), [0, 1, 120, 1000]);
  assert.deepEqual(words(b['moov/trak/edts/elst'][0].body), [0, 1, Math.round(((94 * 1024 - 1024) / 48000) * 1000), 1024, 0x10000]);
});

test('a silent film has one track', () => {
  const b = read(make([[30, 0], [5, 0]], null).file);
  assert.equal(b['moov/trak'].length, 1);
  assert.equal(b.mdat.length, 2);
  assert.equal(b['moov/trak/edts'], undefined);
});
