// Makes the demo song on a thread of its own (demo.js starts it), so the window
// never stutters meanwhile.
import { makeSong } from './song.js';

const { sampleRate, left, right } = makeSong();
postMessage({ sampleRate, left, right }, [left.buffer, right.buffer]);
