// What the two little mirrors inside a real laser projector can do.
//
// A laser show is one single beam. Two mirrors on very quick motors (galvos) throw it
// around, and what you take for a picture is that beam running through it again and
// again, tens of times a second. So every picture has its price, in points ("30K" on a
// projector means it can go through 30,000 of them a second): the light stands still for
// a few points to make a ray, walks along a line in small steps, and is off while the
// mirrors travel from one to the next.
//
// The same prices are used three times, and that is what makes the screen and a real
// laser agree: for how bright a picture is and how long its trails can be
// (laser/frame.js), for the points a real laser is sent (laser/scan.js), and for the way
// between two pictures (laser/stream.js). Plain numbers, no DOM, no Three.js; the main
// process uses it too.

/** ±1 in the frame is ±SPAN metres at THROW metres: ±21° of beam angle. */
export const SPAN = 4.2;
export const THROW = 11;
export const TILT = SPAN / THROW;
/** …so this many degrees to each side. */
export const REACH = (Math.atan(TILT) * 180) / Math.PI;

/** Prices, in points, for mirrors that run at the speed they are made for. */
export const HOLD = 9;          // a ray: the light stands still
export const BEAD = 3;          // a brighter spot in a line the light is walking along anyway
export const STEP = 0.032;      // the furthest it walks along a line from one point to the next (0.7°)
export const TAIL_STEP = 0.055; // …and along a trail, which may be fainter
export const TURN = 3;          // a sharp corner: wait for the mirrors, or it comes out round
export const ENDS = 2;          // where a line begins and ends

/**
 * How many points the mirrors need to get from one place to another, `d` apart (in the
 * frame), with the light off. (They are heavy: the time goes with the root of the way.
 * Worked out with a model of such a motor: with less they overshoot at wide angles.)
 */
export const travel = (d) => (d < 0.004 ? 0 : 3.5 + 16.5 * Math.sqrt(d));
/**
 * How far along that way they are at point i of n (1 .. n): slowly off, slowly in. The
 * first point stays where it is, or the last of the light would be smeared along the way.
 */
export const along = (i, n) => { const q = n > 1 ? (i - 1) / (n - 1) : 1; return q * q * (3 - 2 * q); };

/** What a projector can usually do, when nobody has said otherwise. */
export const KPPS = 30;
/** Times a second a picture has to be drawn: below the first it flickers, above the second more often is no use. */
export const FLICKER = 30;
export const STEADY = 100;

/**
 * Where the mirrors have to point for a place (x, y) in the frame: [horizontal, vertical]
 * in degrees. (The beam meets the sideways mirror first and the other one after it, so a
 * picture that is scaled in angles would bulge: this is what keeps straight lines straight.)
 */
export function mirrorsFor(x, y, o = [0, 0]) {
  const v = Math.atan(y * TILT);
  o[0] = (Math.atan(x * TILT * Math.cos(v)) * 180) / Math.PI;
  o[1] = (v * 180) / Math.PI;
  return o;
}

/** …and back: the place in the frame for two mirror angles in degrees. */
export function placeOf(h, v, o = [0, 0]) {
  const a = (h * Math.PI) / 180, b = (v * Math.PI) / 180;
  o[0] = Math.tan(a) / Math.cos(b) / TILT;
  o[1] = Math.tan(b) / TILT;
  return o;
}

/**
 * The line no light may go below, for one projector: `up` is which way is up as the
 * projector sees it ([x, y, z] in its own axes, a unit vector), `low` the lowest angle
 * above level (degrees), `part` how much of the light may still go below it (0: none).
 * lift(g, x, y): how far a place in the frame is above that line (< 0: below it).
 */
export const lift = (g, x, y) => {
  const a = x * TILT, b = y * TILT;
  return (g.up[0] * a + g.up[1] * b + g.up[2]) / Math.sqrt(a * a + b * b + 1) - g.sin;
};
export const guardLine = (up, low = 0, part = 0) => ({ up: [...up], low, part, sin: Math.sin((low * Math.PI) / 180) });

const MANY = 160; // more things than this are visited in the order they come
/**
 * In which order to visit `n` things, each a line from (ax, ay) to (bx, by) that may be
 * walked either way (a ray: both ends the same), so that the mirrors travel as little as
 * possible: always on to the nearest that is left, and when it is about as near, to the
 * next in line, so that the order stays the same from one picture to the next. `first`: the
 * one to begin with. Writes the order into `out` (i, or −1 − i when i is walked backwards)
 * and returns what the travelling costs, in points, back to the beginning included.
 */
export function route(n, ax, ay, bx, by, out, first = 0) {
  if (!n) return 0;
  let x = bx[first], y = by[first], cost = 0, last = first;
  out[0] = first;
  if (n > MANY) {
    for (let k = 1; k < n; k++) { const i = (first + k) % n; cost += travel(Math.hypot(ax[i] - x, ay[i] - y)); out[k] = i; x = bx[i]; y = by[i]; }
  } else {
    TAKEN.fill(0, 0, n);
    TAKEN[first] = 1;
    for (let k = 1; k < n; k++) {
      let best = -1, back = false, near = Infinity;
      for (let i = 0; i < n; i++) {
        if (TAKEN[i]) continue;
        const a = Math.hypot(ax[i] - x, ay[i] - y), b = Math.hypot(bx[i] - x, by[i] - y), d = Math.min(a, b) - (i === last + 1 ? 0.06 : 0);
        if (d < near) { near = d; best = i; back = b < a; }
      }
      TAKEN[best] = 1;
      out[k] = back ? -1 - best : best;
      cost += travel(Math.hypot((back ? bx : ax)[best] - x, (back ? by : ay)[best] - y));
      x = (back ? ax : bx)[best]; y = (back ? ay : by)[best]; last = best;
    }
  }
  return cost + travel(Math.hypot(ax[first] - x, ay[first] - y));
}
const TAKEN = new Uint8Array(MANY + 1);
