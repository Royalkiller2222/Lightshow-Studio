// What the app has worked out about a song, kept with it: the onset envelopes
// and the tempo found in them (bpm.js), the frame features of Auto's analysis
// (auto/analyze.js) and the sound levels (levels.js). They take slow passes over
// the whole song and are needed again and again (every change of the tempo, every
// frame), so they are made once, by whoever asks first: usually listening.js, on
// threads of its own. They go when the song goes.

const songs = new WeakMap(); // buffer -> { envelopes, tempo, features, levels }

/** A song's `part`, made with make() the first time. */
export function once(buffer, part, make) {
  if (!songs.has(buffer)) songs.set(buffer, {});
  return songs.get(buffer)[part] ??= make();
}

/** Is it there already? */
export const has = (buffer, part) => songs.get(buffer)?.[part] != null;

/** Parts that were made somewhere else. */
export function keep(buffer, parts) { songs.set(buffer, { ...songs.get(buffer), ...parts }); }
