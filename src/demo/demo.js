// The demo: a finished show (show.js) with a song of its own that is composed
// in code (song.js). That takes a second or two of work, so it starts as soon
// as the app opens, on another thread; by the time someone has read the start
// screen it is there.

import { render, SONG_NAME } from './song.js';

export { SONG_NAME };
export { DEMO_SHOW, HIGHLIGHT } from './show.js';

let making = null;

function compose() {
  return new Promise((done, fail) => {
    const here = () => render().then(done, fail); // no second thread: in small steps on this one
    try {
      const w = new Worker(new URL('./songWorker.js', import.meta.url), { type: 'module' });
      w.onmessage = (e) => { w.terminate(); done(e.data); };
      w.onerror = (e) => { e.preventDefault(); w.terminate(); here(); };
    } catch { here(); }
  });
}

/** The demo's song as an AudioBuffer (made once). */
export function demoSong(audioContext) {
  making ||= compose().then(({ sampleRate, left, right }) => {
    const b = audioContext.createBuffer(2, left.length, sampleRate);
    b.copyToChannel(left, 0);
    b.copyToChannel(right, 1);
    return b;
  });
  return making;
}

/** Another song is loaded: no need to keep it in memory. */
export function forgetDemoSong() { making = null; }
