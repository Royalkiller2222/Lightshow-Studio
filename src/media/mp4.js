// Writes an MP4 file from finished pictures (H.264) and sound (AAC, or Opus where
// a PC has no AAC encoder). The encoders are the browser's; putting their output
// into a file people can play, send and edit is what's here.
//
// The file is made front to back, so it can go to disk while it grows: a start,
// then about a second of pictures and sound at a time (piece), then the index
// that says where everything is and when it plays (tail). Pictures come at one
// steady rate and in the order they are shown. Pure bytes; Node-testable.
//
// Boxes: [size, name, contents], some with a version and flags. The names are the
// standard's (ISO 14496-12, -14, -15).

const CLOCK = 1000; // the file's own clock: ms

const text = (s) => Uint8Array.from(s, (c) => c.charCodeAt(0));
/** Numbers as big-endian bytes, `bytes` long each. */
function list(bytes, values) {
  const out = new Uint8Array(values.length * bytes);
  values.forEach((v, i) => { for (let b = bytes - 1, x = v; b >= 0; b--) { out[i * bytes + b] = x % 256; x = Math.floor(x / 256); } });
  return out;
}
const num = (bytes, ...values) => list(bytes, values);
const zeros = (n) => new Uint8Array(n);
function join(parts) {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}
const box = (name, ...parts) => { const body = join(parts); return join([num(4, body.length + 8), text(name), body]); };
const full = (name, flags, ...parts) => box(name, num(4, flags), ...parts);
/** A table: how many rows, then the rows. */
const table = (name, rows, bytes = 4) => full(name, 0, num(4, rows.length), list(bytes, rows.flat()));
const MATRIX = num(4, 0x10000, 0, 0, 0, 0x10000, 0, 0, 0, 0x40000000);

/** A track: what has been written of it so far. */
class Track {
  constructor(o) { Object.assign(this, o, { sizes: [], keys: [], chunks: [], runs: [] }); }

  /** These samples went to `at` in the file, one after the other. */
  add(at, samples) {
    if (!samples.length) return;
    this.chunks.push(at);
    const last = this.runs[this.runs.length - 1];
    if (!last || last[1] !== samples.length) this.runs.push([this.chunks.length, samples.length, 1]);
    for (const s of samples) { this.sizes.push(s.data.length); if (s.key) this.keys.push(this.sizes.length); }
  }

  /** How long it plays, on the file's clock. */
  get ms() { return Math.round(((this.sizes.length * this.step - (this.skip || 0)) / this.rate) * CLOCK); }

  box(id, entry) {
    const far = this.chunks.length && this.chunks[this.chunks.length - 1] > 0xffffffff, total = this.sizes.length * this.step;
    return box('trak',
      full('tkhd', 3, num(4, 0, 0, id, 0, this.ms), zeros(8), num(2, 0, 0, this.sound ? 0x100 : 0, 0), MATRIX, num(4, (this.width || 0) * 65536, (this.height || 0) * 65536)),
      // an encoder starts with a little silence of its own: the player begins after it
      ...(this.skip ? [box('edts', full('elst', 0, num(4, 1, this.ms, this.skip, 0x10000)))] : []),
      box('mdia',
        full('mdhd', 0, num(4, 0, 0, this.rate, total), num(2, 0x55c4, 0)), // (0x55c4: no language)
        full('hdlr', 0, zeros(4), text(this.sound ? 'soun' : 'vide'), zeros(12), text(this.sound ? 'Sound\0' : 'Video\0')),
        box('minf',
          this.sound ? full('smhd', 0, zeros(4)) : full('vmhd', 1, zeros(8)),
          box('dinf', full('dref', 0, num(4, 1), full('url ', 1))),
          box('stbl',
            full('stsd', 0, num(4, 1), entry),
            table('stts', [[total / this.step, this.step]]),
            ...(this.sound ? [] : [table('stss', this.keys)]),
            table('stsc', this.runs),
            full('stsz', 0, num(4, 0, this.sizes.length), list(4, this.sizes)),
            far ? table('co64', this.chunks, 8) : table('stco', this.chunks)))));
  }
}

/** What the pictures are: H.264, with the settings the encoder gave (avcC). */
function pictureEntry(t, avcC, colour) {
  const nclx = colour ? [box('colr', text('nclx'), num(2, colour.primaries, colour.transfer, colour.matrix), num(1, colour.fullRange ? 0x80 : 0))] : [];
  return box('avc1', zeros(6), num(2, 1), zeros(16), num(2, t.width, t.height), num(4, 0x480000, 0x480000, 0), num(2, 1), zeros(32), num(2, 0x18, 0xffff),
    box('avcC', avcC), ...nclx, box('pasp', num(4, 1, 1)));
}
/** What the sound is. */
function soundEntry(t, setup) {
  const head = [zeros(6), num(2, 1), zeros(8), num(2, t.channels, 16, 0, 0), num(4, t.rate * 65536)];
  if (t.kind === 'opus') return box('Opus', ...head, box('dOps', num(1, 0, t.channels), num(2, t.skip || 0), num(4, t.rate), zeros(3)));
  const tag = (id, ...parts) => { const body = join(parts); return join([num(1, id, body.length), body]); }; // (all shorter than 128 bytes)
  return box('mp4a', ...head, full('esds', 0, tag(3, num(2, 2), num(1, 0), tag(4, num(1, 0x40, 0x15), zeros(3), num(4, t.bits || 0, t.bits || 0), tag(5, setup)), tag(6, num(1, 2)))));
}

export class Mp4 {
  /**
   * video: { width, height, fps }. audio (null: a silent film): { rate, channels,
   * kind: 'aac' | 'opus', bits (a second), skip (samples of silence the encoder
   * puts in front) }.
   */
  constructor({ video, audio = null }) {
    this.video = new Track({ width: video.width, height: video.height, rate: video.fps * 1000, step: 1000 });
    this.audio = audio && new Track({ ...audio, sound: true, step: audio.kind === 'opus' ? 960 : 1024 });
    this.at = 0; // bytes written so far
  }

  _out(bytes) { this.at += bytes.length; return bytes; }

  /** The first bytes of the file. */
  head() { return this._out(box('ftyp', text('isom'), num(4, 0x200), text('isomiso2avc1mp41'))); }

  /** The next stretch: pictures [{ data, key }] and the sound that goes with them [{ data }]. */
  piece(pictures, sounds = []) {
    const from = this.at + 8;
    this.video.add(from, pictures);
    this.audio?.add(from + pictures.reduce((n, p) => n + p.data.length, 0), sounds);
    return this._out(box('mdat', ...pictures.map((p) => p.data), ...sounds.map((s) => s.data)));
  }

  /** The last bytes. avcC, setup: the encoders' own descriptions; colour: { primaries, transfer, matrix (numbers), fullRange }. */
  tail({ avcC, setup = null, colour = null }) {
    const tracks = [this.video.box(1, pictureEntry(this.video, avcC, colour))];
    if (this.audio?.sizes.length) tracks.push(this.audio.box(2, soundEntry(this.audio, setup)));
    const ms = Math.max(this.video.ms, this.audio?.ms || 0);
    return this._out(box('moov', full('mvhd', 0, num(4, 0, 0, CLOCK, ms, 0x10000), num(2, 0x100, 0), zeros(8), MATRIX, zeros(24), num(4, tracks.length + 1)), ...tracks));
  }
}
