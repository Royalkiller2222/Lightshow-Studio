// Ready-made laser rigs: where 1, 2, 3, 4 or 6 projectors go so a show looks
// good without anyone having to know why. They stand along the back of the
// stage, spread over its width and turned a little inwards, so their beams
// cross over the audience; the right half draws mirrored, so the two sides
// answer each other. Pure data from the room's size; Node-testable.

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

/** How many projectors this rig's lasers are, if they stand like a ready-made rig; else null. fixtures: { pos, rot }. */
export function matchSpots(lasers, room) {
  if (!SPOTS[lasers.length]) return null;
  const want = laserSpots(lasers.length, room);
  const near = (a, b) => a.every((v, i) => Math.abs(v - b[i]) < 0.02);
  return want.every((w) => lasers.some((l) => near(l.pos, w.pos) && near(l.rot, w.rot))) ? lasers.length : null;
}
