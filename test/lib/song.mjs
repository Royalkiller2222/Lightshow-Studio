// The demo's song as an AudioBuffer look-alike: a song with known answers.
import { makeSong, BPM, PARTS } from '../../src/demo/song.js';

export { BPM, PARTS };
export const BAR = 240 / BPM;

const buffer = (left, right, sampleRate) => ({ numberOfChannels: 2, sampleRate, length: left.length, duration: left.length / sampleRate, getChannelData: (c) => (c ? right : left) });
let made = null;
export function demoBuffer() { made ||= makeSong(); return buffer(made.left, made.right, made.sampleRate); }

/** The same song starting `secs` later (silence first), or cut into (negative). */
export function shifted(secs) {
  const b = demoBuffer(), n = Math.round(secs * b.sampleRate);
  const move = (a) => { if (n < 0) return a.slice(-n); const o = new Float32Array(a.length + n); o.set(a, n); return o; };
  return buffer(move(b.getChannelData(0)), move(b.getChannelData(1)), b.sampleRate);
}
