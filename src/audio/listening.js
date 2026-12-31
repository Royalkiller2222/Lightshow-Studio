// Listening to a song without the window standing still. The three slow passes
// over it (see heard.js) take a second or two on a fast computer and three times
// that on a slow one, and "Make a show from a song" is the first thing people do
// here. So they run on threads of their own, on a copy of the sound, while the
// show on screen goes on; what's left to do afterwards is quick.

import { keep, has } from './heard.js';

const LONG = 20 * 60; // seconds: a longer one (a DJ set) is copied once, not twice

/**
 * Resolves when the song has been heard. It doesn't fail: whatever didn't work
 * out here (no threads, no memory for the copy) is worked out when it's asked for.
 */
export function listenTo(buffer) {
  const a = ['levels', 'envelopes', 'tempo'], b = ['features'], jobs = buffer.duration > LONG ? [[...a, ...b]] : [a, b];
  return Promise.all(jobs.map((all) => all.filter((p) => !has(buffer, p))).filter((parts) => parts.length).map((parts) => new Promise((done) => {
    let worker = null;
    const end = () => { worker?.terminate(); done(); };
    try {
      const channels = Array.from({ length: Math.min(2, buffer.numberOfChannels) }, (_, i) => buffer.getChannelData(i).slice());
      worker = new Worker(new URL('./listenWorker.js', import.meta.url), { type: 'module' });
      worker.onmessage = (e) => { keep(buffer, e.data); end(); };
      worker.onerror = (e) => { e.preventDefault(); console.warn('Listening on another thread failed:', e.message); end(); };
      worker.postMessage({ parts, sampleRate: buffer.sampleRate, channels }, channels.map((c) => c.buffer));
    } catch (e) { console.warn('Listening on another thread failed:', e.message); end(); }
  })));
}
