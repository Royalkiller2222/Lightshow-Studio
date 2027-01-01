// Channel layout decoupled from fixture scripts. A profile says *what* lives
// at *which* offset (and whether it's 8- or 16-bit); the fixture script says
// what the values mean physically. This is the asset a GDTF import will
// produce later, and what the Patch view and paperwork export read from.
//
// Offsets are 0-based from a fixture's start address. A 16-bit attribute
// occupies offset and offset+1 (coarse, fine), like real fixtures on the wire.
//
// Every make of light has an order of its own. ownProfile() makes a profile from the
// channel list in the manual of a real one, so that the light in the room and the real
// one understand the same channels (ui/ChannelsDialog.js is where that is filled in).

export class FixtureProfile {
  /** channels: [{ name, offset, bits (8 | 16), fine (where its second half is: offset + 1), back (it runs the other way round), also (more channels that do the same) }]; fixed: [{ offset, value }], channels that always stay as they are; count: how many there are in all. */
  constructor({ name, channels, fixed = [], count: all = 0 }) {
    this.name = name;
    this.channels = channels.map((c) => ({ name: c.name, offset: c.offset, bits: c.bits ?? 8, fine: c.fine ?? c.offset + 1, back: !!c.back, also: c.also || [] }));
    this.fixed = fixed;

    this._byName = new Map();
    for (const c of this.channels) this._byName.set(c.name, c);

    // Footprint = highest occupied slot (so 16-bit tails are counted).
    let count = all;
    for (const c of this.channels) count = Math.max(count, c.offset + 1, c.bits === 16 ? c.fine + 1 : 0, ...c.also.map((o) => o + 1));
    this.channelCount = count;
  }

  get(name) { return this._byName.get(name); }

  /** 0-based offset of a named attribute, or -1 if the profile lacks it. */
  offsetOf(name) {
    const c = this._byName.get(name);
    return c ? c.offset : -1;
  }

  has(name) {
    return this._byName.has(name);
  }
}

// ---- Built-in profiles (single source of truth for the demo rig) ----

export const MovingHeadRGB = new FixtureProfile({
  name: 'Moving Head (RGB, 9ch)',
  channels: [
    { name: 'Pan', offset: 0, bits: 16 },
    { name: 'Tilt', offset: 2, bits: 16 },
    { name: 'Dimmer', offset: 4 },
    { name: 'Red', offset: 5 },
    { name: 'Green', offset: 6 },
    { name: 'Blue', offset: 7 },
    { name: 'Zoom', offset: 8 },
  ],
});

export const ColdSpark2 = new FixtureProfile({
  name: 'Cold Spark (2ch)',
  channels: [
    { name: 'Trigger', offset: 0 },
    { name: 'Height', offset: 1 },
  ],
});

export const LedParRGB = new FixtureProfile({
  name: 'LED PAR (RGB, 5ch)',
  channels: [
    { name: 'Dimmer', offset: 0 },
    { name: 'Red', offset: 1 },
    { name: 'Green', offset: 2 },
    { name: 'Blue', offset: 3 },
    { name: 'Strobe', offset: 4 },
  ],
});

export const BattenRGB = new FixtureProfile({
  name: 'Wash Batten (RGB, 4ch)',
  channels: [
    { name: 'Dimmer', offset: 0 },
    { name: 'Red', offset: 1 },
    { name: 'Green', offset: 2 },
    { name: 'Blue', offset: 3 },
  ],
});

// Pixel bar: a master dimmer then N cells of R/G/B (named R1/G1/B1, R2...).
export const PIXEL_BAR_CELLS = 8;
export const PixelBarRGB = (() => {
  const channels = [{ name: 'Dimmer', offset: 0 }];
  for (let i = 0; i < PIXEL_BAR_CELLS; i++) {
    const base = 1 + i * 3;
    channels.push(
      { name: `R${i + 1}`, offset: base },
      { name: `G${i + 1}`, offset: base + 1 },
      { name: `B${i + 1}`, offset: base + 2 }
    );
  }
  return new FixtureProfile({ name: `Pixel Bar (${PIXEL_BAR_CELLS}-cell, ${1 + PIXEL_BAR_CELLS * 3}ch)`, channels });
})();

export const LaserRGB = new FixtureProfile({
  name: 'Laser (fan, 6ch)',
  channels: [
    { name: 'Dimmer', offset: 0 },
    { name: 'Red', offset: 1 },
    { name: 'Green', offset: 2 },
    { name: 'Blue', offset: 3 },
    { name: 'Speed', offset: 4 },
    { name: 'Spread', offset: 5 },
  ],
});

// ---- a light as it really is

/** What the channels of a light can do that is built like `stock`: [{ key, label }]. */
export function channelJobs(stock) {
  const plain = { Trigger: 'Sparks on', Height: 'Height of the sparks' }, out = [];
  for (const c of stock.channels) {
    const cell = /^([RGB])(\d+)$/.exec(c.name), label = plain[c.name] || (cell ? `Cell ${cell[2]} ${{ R: 'red', G: 'green', B: 'blue' }[cell[1]]}` : c.name);
    out.push({ key: c.name, label });
    if (c.bits === 16) out.push({ key: `${c.name} fine`, label: `${label} fine` });
  }
  if (stock.has('Red')) out.push({ key: 'White', label: 'White' });
  return out;
}

/** The app's own channels of a light as such a list: [[job] …]. */
export function stockList(stock) {
  const list = Array.from({ length: stock.channelCount }, () => ['fixed', 0]);
  for (const c of stock.channels) { list[c.offset] = [c.name]; if (c.bits === 16) list[c.fine] = [`${c.name} fine`]; }
  return list;
}

const MOST = 64; // channels one light can have here
/**
 * Channels as somebody filled them in, or as a show file brings them: { name, list: [[job] or
 * ['fixed', value], …], pan, tilt (how far it turns, degrees), panBack, tiltBack }. Null when
 * there is nothing sensible in it.
 */
export function normalizeChannels(own, stock) {
  if (!own || !Array.isArray(own.list) || !stock?.channelCount) return null;
  const jobs = new Set(channelJobs(stock).map((j) => j.key));
  const list = own.list.slice(0, MOST).map((c) => (Array.isArray(c) && jobs.has(c[0]) ? [c[0]] : ['fixed', Math.min(255, Math.max(0, Math.round(Number(c?.[1]) || 0)))]));
  if (!list.some(([job]) => job !== 'fixed')) return null;
  const deg = (v, or) => (Number.isFinite(v) ? Math.min(900, Math.max(30, v)) : or);
  return {
    name: typeof own.name === 'string' && own.name.trim() ? own.name.trim().slice(0, 80) : 'Your light', list,
    ...(stock.has('Pan') ? { pan: deg(own.pan, 540), tilt: deg(own.tilt, 270), panBack: !!own.panBack, tiltBack: !!own.tiltBack } : {}),
  };
}

/** The profile for such channels (normalizeChannels). */
export function ownProfile(own) {
  const channels = [], fixed = [], at = (job) => own.list.findIndex(([j]) => j === job);
  own.list.forEach(([job, value], offset) => {
    if (job === 'fixed') { fixed.push({ offset, value }); return; }
    if (job.endsWith(' fine')) { if (at(job) !== offset || at(job.slice(0, -5)) < 0) fixed.push({ offset, value: 0 }); return; } // (belongs to its first half)
    const first = channels.find((c) => c.name === job);
    if (first) { first.also.push(offset); return; } // three heads in one light, each with a red of its own: all three do what red does
    const fine = at(`${job} fine`);
    channels.push({ name: job, offset, bits: fine >= 0 ? 16 : 8, fine: fine >= 0 ? fine : undefined, also: [], back: (job === 'Pan' && own.panBack) || (job === 'Tilt' && own.tiltBack) });
  });
  return new FixtureProfile({ name: `${own.name} (${own.list.length}ch)`, channels, fixed, count: own.list.length });
}

// A non-DMX stage prop: zero channels, so it never takes a patch address.
export const PodiumProp = new FixtureProfile({ name: 'Podium (prop)', channels: [] });
