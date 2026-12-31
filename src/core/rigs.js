// Ready-made laser rigs: where 1, 2, 3, 4 or 6 projectors go so a show looks
// good without anyone having to know why. They stand along the back of the
// stage, spread over its width and turned a little inwards, so their beams
// cross over the audience; the right half draws mirrored, so the two sides
// answer each other.
//
// The other way to set up a laser show: all of them close together in the middle
// at the height of your eyes, aimed straight at you (middleSpots). Every beam then
// runs from one point to the edge of what you see. Two lasers left, two in the
// middle, two right, one above the other: so up to four pictures can overlap, and
// what the outer ones draw is the same on both sides.
//
// Pure data from the room's size; Node-testable.

export const LASER_COUNTS = [1, 2, 3, 4, 6];

// how far out each one stands (−1 the left wall … 1 the right) and how high (0 the floor … 1 the ceiling)
const SPOTS = {
  1: [[0, 0.87]],
  2: [[-0.5, 0.87], [0.5, 0.87]],
  3: [[-0.66, 0.87], [0, 0.87], [0.66, 0.87]],
  4: [[-0.8, 0.56], [-0.28, 0.87], [0.28, 0.87], [0.8, 0.56]],
  6: [[-0.86, 0.5], [-0.52, 0.72], [-0.18, 0.88], [0.18, 0.88], [0.52, 0.72], [0.86, 0.5]],
};
const INWARD = 0.3; // radians the outermost ones turn towards the middle

const r2 = (v) => Math.round(v * 100) / 100;

/** The projectors of a ready-made rig, left to right: [{ pos: [x, y, z], rot: [x, y, z], flip }]. room: { width, depth, height }. */
export function laserSpots(n, room) {
  return (SPOTS[n] || SPOTS[3]).map(([x, y]) => ({
    pos: [r2(x * room.width * 0.5), r2(y * room.height), r2(-room.depth * 0.5 + 1.5)],
    rot: [0, r2(-x * INWARD), 0],
    flip: x > 0,
  }));
}

const APART = 0.42, EYES = 1.7;  // metres between the columns; how high
const LEVEL = -0.32;             // a laser looks down a little from its mount (LaserProjector.js): turned up this far it looks straight ahead
/** Six lasers in the middle, as laserSpots gives them: the lower and the upper one of each column, left to right. */
export function middleSpots(room) {
  const y = Math.min(EYES, room.height * 0.45), z = r2(-room.depth * 0.5 + 1.5);
  return [-1, 0, 1].flatMap((x) => [0, 0.24].map((up) => ({ pos: [r2(x * APART), r2(y + up), z], rot: [LEVEL, 0, 0], flip: x > 0 })));
}

/**
 * Do these projectors stand together in the middle, looking the same way? Then the point
 * between them, else null. lasers: [{ pos, rot }]
 */
export function middleOf(lasers) {
  if (lasers.length < 3) return null;
  const c = [0, 1, 2].map((i) => lasers.reduce((s, l) => s + l.pos[i], 0) / lasers.length);
  const near = lasers.every((l) => Math.hypot(...l.pos.map((v, i) => v - c[i])) < 0.9 && Math.abs(l.rot[0] - LEVEL) < 0.35 && Math.abs(l.rot[1]) < 0.4);
  return near ? c : null;
}

/**
 * Which projectors draw together when every group has something of its own to draw
 * (Auto's rays): the ones in the middle each for themselves, then a left and a
 * right one as a pair, from the middle outwards. At most four groups. xs: where
 * they stand, left to right. Returns lists of indices.
 */
export function voicesOf(xs) {
  if (!xs.length) return [[0]];
  const mid = (Math.min(...xs) + Math.max(...xs)) / 2, wide = Math.max(...xs) - Math.min(...xs);
  const all = xs.map((x, i) => ({ i, x: x - mid })), by = (a, b) => Math.abs(a.x) - Math.abs(b.x) || b.i - a.i;
  const centre = all.filter((p) => Math.abs(p.x) <= 0.1 * wide).sort(by), left = all.filter((p) => p.x < -0.1 * wide).sort(by), right = all.filter((p) => p.x > 0.1 * wide).sort(by);
  const out = [...centre.map((p) => [p.i]), ...Array.from({ length: Math.max(left.length, right.length) }, (_, k) => [left[k], right[k]].filter(Boolean).map((p) => p.i))];
  out.slice(4).forEach((more, k) => out[k % 4].push(...more));
  return out.slice(0, 4);
}

/**
 * Auto writes its rays on four tracks: 0 and 1 carry the bed, 2 and 3 what is thrown on
 * top of it. Which group of lasers each one is for, by how many groups there are; with
 * fewer than four some share one, and the upper track wins while it has something to show.
 */
export const RAY_GROUPS = { 1: [0, 0, 0, 0], 2: [0, 1, 1, 0], 3: [0, 1, 2, 1], 4: [0, 1, 2, 3] };
/** The projectors each of those tracks is for: four lists of indices. */
export function rayTracks(xs) {
  const groups = voicesOf(xs);
  return RAY_GROUPS[groups.length].map((k) => groups[k]);
}

/**
 * Which part of the stage each projector is on, for Auto: 0 left, 1 right (as
 * the audience sees it), −1 the middle. xs: where they stand, left to right.
 * The middle ones carry the big picture, the outer ones frame it. Projectors
 * all in one line front to back have no sides: they count off, odd and even
 * (`apart` false).
 */
export function stageSides(xs) {
  const lo = Math.min(...xs), hi = Math.max(...xs), mid = (lo + hi) / 2;
  const apart = xs.length > 1 && hi - lo > 0.2;
  const lanes = xs.map((x, i) => (xs.length < 2 ? -1 : !apart ? i % 2 : Math.abs(x - mid) < 0.45 * (hi - mid) ? -1 : x < mid ? 0 : 1));
  return { lanes, apart, sides: lanes.includes(0) && lanes.includes(1), middle: !xs.length || lanes.includes(-1) };
}

const near = (a, b) => a.every((v, i) => Math.abs(v - b[i]) < 0.02);
const stands = (lasers, want) => lasers.length === want.length && want.every((w) => lasers.some((l) => near(l.pos, w.pos) && near(l.rot, w.rot)));
/** Which ready-made rig these lasers stand like: how many (across the stage), 'middle', or null. lasers: { pos, rot }. */
export function matchSpots(lasers, room) {
  if (stands(lasers, middleSpots(room))) return 'middle';
  return SPOTS[lasers.length] && stands(lasers, laserSpots(lasers.length, room)) ? lasers.length : null;
}
