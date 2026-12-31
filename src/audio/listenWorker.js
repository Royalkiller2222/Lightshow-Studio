// The other thread of listening.js: gets a copy of a song's sound and answers
// with the parts of heard.js it was asked for.

import { envelopes, analyzeTempo } from './bpm.js';
import { songLevels } from './levels.js';
import { frameFeatures } from '../auto/analyze.js';

const MAKE = { envelopes, tempo: analyzeTempo, levels: songLevels, features: frameFeatures };

onmessage = ({ data: { parts, sampleRate, channels } }) => {
  const length = channels[0].length;
  const song = { sampleRate, length, duration: length / sampleRate, numberOfChannels: channels.length, getChannelData: (i) => channels[i] };
  postMessage(Object.fromEntries(parts.map((p) => [p, MAKE[p](song)])));
};
