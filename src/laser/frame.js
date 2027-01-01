// The frame a projector draws right now, as plain numbers.
//
// A pattern is a list of strokes in galvo space (−1..1 each way).
// buildFrame() runs them through the cue's parameters (visible points, spin,
// size, 3D tilt, position) and the projector's own output settings, and cuts
// them into
//   pieces — short lines. In haze each one is a thin triangle of light from
//            the projector to that bit of the picture: together they are the
//            sheets, cones and tunnels people think of as "a laser show"
//   beams  — single points. The beam stands still there, so it is one solid,
//            bright ray. A stroke of one point is a beam; the corners and ends
//            of a shape get a faint one too, because a real scanner slows
//            down there and the light piles up.
// Two things can make a picture richer: a mix (several colours at once, dealt out
// to the beams, or running along the lines) and a trail (whatever moves leaves
// the way it has just come behind it, fading: the frame is given the same clip a
// few moments ago, and joins them up).
// The 3D view (LaserRig + viz/laserLight.js) and the flat preview draw this
// same data, so they can't disagree. And it only holds what a real projector can
// draw: everything in it has its price (laser/galvo.js). The more there is, the
// less light is left for each part, and a trail is as long as what remains allows.
// No Three.js, no DOM; Node-testable.

import { patternStrokes } from './patterns.js';
import { SPAN, THROW, TILT, HOLD, BEAD, STEP, TAIL_STEP, TURN, ENDS, KPPS, FLICKER, route, lift } from './galvo.js';

export { SPAN, THROW };

export const MAX_SEGS = 2048;
export const MAX_DOTS = 512;
export const SEG_STRIDE = 12; // ax ay bx by · tangent at a, at b · r g b weight
export const DOT_STRIDE = 6;  // x y · r g b weight

const PIECE = 0.07;                             // longest piece: short enough to bend round the room's corners
const CORNER = Math.cos((38 * Math.PI) / 180);  // a sharper turn than this is a corner, not a curve
const TINY = 0.02;                              // a stroke shorter than this is a point
const ANCHOR = 0.32;                            // how strong the faint beam at a corner is
const FULL = 165;                               // a picture that costs this many points is drawn at normal brightness (a big circle, or seven rays): more spreads the light thinner
const LEAP = 0.55;                              // a beam that is further away than this a moment ago didn't move there: it jumped
const TAIL = 0.62;                              // how bright a trail is where it begins
const GAP = 0.13;                               // a trail of one beam has a beam in it every so far
const VEIL = 0.17;                              // how much of a figure's lines shows in the air: from in front of the lasers you look along the sheet…
const MIST = 0.45;                              // …and how much of a trail

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const WHITE = [1, 1, 1];

/** Reusable buffers for one projector's frame (laid out for the GPU). */
export class LaserFrame {
  constructor() {
    this.segs = new Float32Array(MAX_SEGS * SEG_STRIDE);
    this.dots = new Float32Array(MAX_DOTS * DOT_STRIDE);
    this.line = new Uint16Array(MAX_SEGS); // which line each piece is a part of (its pieces come in order)
    this.on = new Int16Array(MAX_DOTS);    // the piece a beam stands on, when a line runs through it; -1: it stands alone
    this.clear();
  }

  clear() {
    this.nSeg = 0;     // pieces
    this.nDot = 0;     // beams of the pattern itself
    this.nAnchor = 0;  // faint corner beams, stored after them
    this.nLine = 0;    // lines the pieces make up…
    this.nOwn = 0;     // …and how many pieces are the picture itself: the rest are its trail;
    this.nRay = 0;     // the same for the beams
    this.thin = 1;     // how bright it is for all there is to draw (already in every weight too)
    this.cost = 0;     // what drawing it once takes, in points
    this.br = 0;       // brightness 0..1 (already in every weight too)
    this.glow = 0;     // how much light leaves it in all, 0..1
  }
}

/**
 * Galvo-space transform for one frame. The cue spins, scales, tilts (a real
 * 3D turn of the flat picture, with perspective, so a circle seen from the
 * side squashes) and places the pattern — Position is independent of Size —
 * then the projector's output scales, flips and offsets the result.
 * Returns (point, o) => o with o.x, o.y written.
 */
export function galvoMap(p, out = null) {
  const cz = Math.cos(p.rotZ || 0), sz = Math.sin(p.rotZ || 0);
  const rx = p.rotX || 0, ry = p.rotY || 0, tilted = !!(rx || ry);
  const cx = Math.cos(rx), sx = Math.sin(rx), cy = Math.cos(ry), sy = Math.sin(ry);
  const size = p.size ?? 1, px = p.posX || 0, py = p.posY || 0;
  const os = out ? out.size ?? 1 : 1;
  const fx = out && out.flipX ? -os : os, fy = (out && out.flipY ? -os : os) * (out?.tall ?? 1);
  const ox = out ? out.posX || 0 : 0, oy = out ? out.posY || 0 : 0;
  return (pt, o) => {
    let x = (pt[0] * cz - pt[1] * sz) * size, y = (pt[0] * sz + pt[1] * cz) * size;
    if (tilted) {
      const z = -x * sy;                  // turn about the vertical axis…
      x *= cy;
      const z2 = y * sx + z * cx;         // …then about the horizontal one
      y = y * cx - z * sx;
      const s = 1 / Math.max(0.2, 1 + z2 * TILT); // nearer parts look bigger
      x *= s; y *= s;
    }
    o.x = (x + px) * fx + ox;
    o.y = (y + py) * fy + oy;
    return o;
  };
}

// scratch space for one stroke (grown when an import needs more)
let X = new Float32Array(512), Y = new Float32Array(512), DX = new Float32Array(512), DY = new Float32Array(512), LN = new Float32Array(512);
function room(n) {
  if (n <= X.length) return;
  const m = Math.max(n, X.length * 2);
  X = new Float32Array(m); Y = new Float32Array(m); DX = new Float32Array(m); DY = new Float32Array(m); LN = new Float32Array(m);
}
const _o = { x: 0, y: 0 };

// where each stroke was last (for its trail): a single beam; of a line its first point, and in TW, TD one further on.
// TB: the beam it is, TL: the line its trail has become.
const MAX_TAILS = 256;
const TX = new Float32Array(MAX_TAILS), TY = new Float32Array(MAX_TAILS), TW = new Float32Array(MAX_TAILS), TD = new Float32Array(MAX_TAILS), TON = new Uint8Array(MAX_TAILS);
const TB = new Int16Array(MAX_TAILS), TL = new Int16Array(MAX_TAILS);
// the trail's pieces and beams: how old each one is, and what the trail has cost up to it
const SAGE = new Float32Array(MAX_SEGS), SCOST = new Float32Array(MAX_SEGS), DAGE = new Float32Array(MAX_DOTS);
// the things in the picture, each from one end to the other: what the mirrors have to visit
const MAX_STOPS = 4096;
const AX = new Float32Array(MAX_STOPS), AY = new Float32Array(MAX_STOPS), BX = new Float32Array(MAX_STOPS), BY = new Float32Array(MAX_STOPS), ROUTE = new Int16Array(MAX_STOPS);

const _c = [1, 1, 1];
/** The colour of place `at` in a mix ({ colors, shift, soft }), between two places in between. Always the same array. */
function dealt(mix, at) {
  const n = mix.colors.length, x = at + (mix.shift || 0), k = Math.floor(x + 1e-6), a = mix.colors[((k % n) + n) % n], q = x - k;
  if (q < 1e-3) { _c[0] = a[0]; _c[1] = a[1]; _c[2] = a[2]; return _c; }
  const b = mix.colors[(((k + 1) % n) + n) % n];
  for (let i = 0; i < 3; i++) _c[i] = a[i] + (b[i] - a[i]) * q;
  // (halfway between two pure colours there is less light: no dark patch there)
  const top = Math.max(_c[0], _c[1], _c[2]), want = Math.max(...a) * (1 - q) + Math.max(...b) * q;
  if (top > 0.01) for (let i = 0; i < 3; i++) _c[i] *= want / top;
  return _c;
}

/**
 * Fill `f` with what `pattern` looks like under cue params `p` and projector
 * output `out`. opts: { frame, text, phase } — see patternStrokes() — and
 * `past`: the same clip a little earlier, [{ p, opts, age: 0..1 }], for its trail.
 * p.mix: { colors, shift } several colours at once (instead of p.color).
 * out.kpps: how fast the projector is; out.guard: where no light may go (galvo.js guardLine).
 */
export function buildFrame(f, pattern, p, out = null, opts = {}) {
  f.clear();
  f.br = clamp((p.brightness ?? 1) * (out ? out.limit ?? 1 : 1), 0, 1);
  if (f.br <= 0) return f;
  const strokes = patternStrokes(pattern, opts, p.size ?? 1);
  const map = galvoMap(pattern.opens ? { ...p, size: 1 } : p, out); // (Size has opened it already)
  const tint = p.color || WHITE, mix = p.mix?.colors.length > 1 ? p.mix : null, place = pattern.part || same;
  const past = opts.past?.length ? opts.past : null;
  const dash = Math.max(1, Math.round((1 - (p.scan ?? 1)) * 6)); // a low scan rate breaks lines up
  // Visible points: the first part of the picture, counted in lines and dots.
  let total = 0, drawn = 0;
  for (const s of strokes) { total += Math.max(1, s.length - 1); if (s.length > 1) drawn++; }
  let left = Math.max(1, Math.round(total * clamp(p.points ?? 1, 0, 1)));

  const S = f.segs, D = f.dots;
  let si = 0, di = 0, length = 0;
  const anchors = _anchors;
  let na = 0, j = -1, stops = 0, lit = 0; // (what the mirrors visit, and the points the light is on for)
  if (past) TON.fill(0);

  for (const s of strokes) {
    if (left <= 0) break;
    j++;
    const w = s.w ?? 1;
    const lines = Math.min(s.length - 1, left);
    left -= Math.max(1, s.length - 1);
    if (!s.length || w <= 0) continue;

    // the stroke's points, transformed; its lines' directions and lengths
    room(lines + 1);
    let len = 0;
    for (let i = 0; i <= lines; i++) { map(s[i], _o); X[i] = _o.x; Y[i] = _o.y; }
    if (past && lines > 0 && j < MAX_TAILS) { const k = Math.ceil(lines / 3); TX[j] = X[0]; TY[j] = Y[0]; TW[j] = X[k]; TD[j] = Y[k]; TON[j] = 1; }
    for (let i = 0; i < lines; i++) {
      const dx = X[i + 1] - X[i], dy = Y[i + 1] - Y[i], l = Math.hypot(dx, dy);
      LN[i] = l; DX[i] = l > 1e-7 ? dx / l : 0; DY[i] = l > 1e-7 ? dy / l : 0;
      len += l;
    }
    if (len < TINY) { // a point: one solid beam
      if (di / DOT_STRIDE < MAX_DOTS) {
        const c = s[lines > 0 ? lines : 0], t = mix ? dealt(mix, place(j)) : tint;
        D[di] = X[0]; D[di + 1] = Y[0];
        D[di + 2] = t[0] * (c[2] ?? 1); D[di + 3] = t[1] * (c[3] ?? 1); D[di + 4] = t[2] * (c[4] ?? 1);
        D[di + 5] = w;
        f.on[di / DOT_STRIDE] = -1;
        if (past && s.length === 1 && j < MAX_TAILS) { TX[j] = X[0]; TY[j] = Y[0]; TW[j] = w; TD[j] = 0; TON[j] = 1; TB[j] = di / DOT_STRIDE; TL[j] = -1; }
        di += DOT_STRIDE;
        if (stops < MAX_STOPS) { AX[stops] = BX[stops] = X[0]; AY[stops] = BY[stops++] = Y[0]; }
        lit += HOLD * (0.4 + 0.6 * w);
      }
      continue;
    }
    length += len;
    const line = f.nLine++, corners = na;
    if (stops < MAX_STOPS) { AX[stops] = X[0]; AY[stops] = Y[0]; BX[stops] = X[lines]; BY[stops++] = Y[lines]; }
    const closed = lines === s.length - 1 && Math.hypot(X[lines] - X[0], Y[lines] - Y[0]) < 1e-4;

    // a mix runs along a line: once through all its colours, from one to the next where there are several lines
    const run = !mix ? 0 : closed ? mix.colors.length : drawn > 1 ? 1 : mix.colors.length - 1;
    let k = 0, come = 0; // piece number along the stroke, for dashes; how far along it we are
    for (let i = 0; i < lines; i++) {
      if (LN[i] <= 1e-7) continue;
      // a smooth curve shares its direction with the next line, a corner doesn't
      const pi = i > 0 ? i - 1 : closed ? lines - 1 : -1, ni = i + 1 < lines ? i + 1 : closed ? 0 : -1;
      const bendIn = pi < 0 ? -1 : DX[pi] * DX[i] + DY[pi] * DY[i];
      const bendOut = ni < 0 ? -1 : DX[ni] * DX[i] + DY[ni] * DY[i];
      let ax = DX[i], ay = DY[i], bx = DX[i], by = DY[i];
      if (bendIn > CORNER) { ax += DX[pi]; ay += DY[pi]; }
      if (bendOut > CORNER) { bx += DX[ni]; by += DY[ni]; }
      if (pattern.opens) { const la = VEIL / Math.hypot(ax, ay), lb = VEIL / Math.hypot(bx, by); ax *= la; ay *= la; bx *= lb; by *= lb; }
      const c = s[i + 1]; // a line takes its end point's colour (the ILDA convention)
      let r = tint[0] * (c[2] ?? 1), g = tint[1] * (c[3] ?? 1), b = tint[2] * (c[4] ?? 1);
      const m = Math.max(1, Math.ceil(LN[i] / PIECE));
      for (let q = 0; q < m; q++, k++) {
        if (k % dash) continue;
        if (si / SEG_STRIDE >= MAX_SEGS) break;
        const u0 = q / m, u1 = (q + 1) / m;
        if (mix) { const t = dealt(mix, place(j) + ((come + LN[i] * (u0 + u1) * 0.5) / len) * run); r = t[0] * (c[2] ?? 1); g = t[1] * (c[3] ?? 1); b = t[2] * (c[4] ?? 1); }
        S[si] = X[i] + (X[i + 1] - X[i]) * u0; S[si + 1] = Y[i] + (Y[i + 1] - Y[i]) * u0;
        S[si + 2] = X[i] + (X[i + 1] - X[i]) * u1; S[si + 3] = Y[i] + (Y[i + 1] - Y[i]) * u1;
        S[si + 4] = ax + (bx - ax) * u0; S[si + 5] = ay + (by - ay) * u0;
        S[si + 6] = ax + (bx - ax) * u1; S[si + 7] = ay + (by - ay) * u1;
        S[si + 8] = r; S[si + 9] = g; S[si + 10] = b; S[si + 11] = w;
        f.line[si / SEG_STRIDE] = line;
        si += SEG_STRIDE;
      }
      // corners and loose ends glow a little more
      if (bendIn <= CORNER && na < anchors.length) anchors[na++].set(X[i], Y[i], r, g, b, w);
      if (ni < 0 && na < anchors.length) anchors[na++].set(X[i + 1], Y[i + 1], r, g, b, w);
      come += LN[i];
    }
    lit += len / STEP / dash + 2 * ENDS + TURN * Math.max(0, na - corners - 2);
  }

  const nDot = di / DOT_STRIDE;
  f.nSeg = f.nOwn = si / SEG_STRIDE;
  f.nDot = f.nRay = nDot;
  f.cost = lit + route(stops, AX, AY, BX, BY, ROUTE);
  if (past) { addTrails(f, pattern, past, out, { place, total, limit: out ? out.limit ?? 1 : 1 }); si = f.nSeg * SEG_STRIDE; di = f.nDot * DOT_STRIDE; }
  // The same light has to draw all of it: the more there is, the dimmer. (Softened, as
  // eyes and cameras do: a ray of two isn't eight times as bright as one of sixteen.)
  const ws = f.br * (f.thin = clamp(Math.sqrt(FULL / Math.max(1, f.cost)), 0.42, 1.4));
  for (let i = SEG_STRIDE - 1; i < si; i += SEG_STRIDE) S[i] *= ws;
  for (let i = DOT_STRIDE - 1; i < di; i += DOT_STRIDE) D[i] *= ws;
  // many corners (a lattice, an imported drawing) would turn into a hedgehog
  const wa = f.br * ANCHOR * clamp(Math.sqrt(8 / Math.max(1, na)), 0, 1);
  if (na <= 64) {
    for (let i = 0; i < na && di / DOT_STRIDE < MAX_DOTS; i++) {
      const a = anchors[i];
      D[di] = a.x; D[di + 1] = a.y; D[di + 2] = a.r; D[di + 3] = a.g; D[di + 4] = a.b; D[di + 5] = a.w * wa;
      di += DOT_STRIDE;
    }
  }
  f.glow = Math.min(1, 0.055 * nDot * ws + 0.11 * length * ws);
  f.nAnchor = di / DOT_STRIDE - f.nDot;
  if (out?.guard) keepOff(f, out.guard);
  return f;
}

/** No light below the line of a guard (or only part of it). What crosses it ends there. */
function keepOff(f, g) {
  const S = f.segs, D = f.dots;
  for (let i = 0, o = 0; i < f.nDot + f.nAnchor; i++, o += DOT_STRIDE) if (lift(g, D[o], D[o + 1]) < 0) D[o + 5] *= g.part;
  for (let i = 0, o = 0; i < f.nSeg; i++, o += SEG_STRIDE) {
    const a = lift(g, S[o], S[o + 1]), b = lift(g, S[o + 2], S[o + 3]);
    if (a >= 0 && b >= 0) continue;
    if (g.part > 0 || (a < 0 && b < 0)) { S[o + 11] *= g.part; continue; }
    const q = a / (a - b), e = a < 0 ? 0 : 2; // the end that is below moves up to the line
    const x = S[o] + (S[o + 2] - S[o]) * q, y = S[o + 1] + (S[o + 3] - S[o + 1]) * q;
    S[o + e] = x; S[o + e + 1] = y;
  }
}

const same = (i) => i;

/**
 * What moves leaves its way behind it. Each single beam draws a line through where it
 * was in the moments of `past` (newest first), fainter and fainter, with a few beams in
 * it; lines leave a few faint copies of themselves. In a mix the trail turns into the
 * next colour on the way. A trail is paid for with what the picture itself has left
 * over: when that isn't enough, it is shorter.
 */
function addTrails(f, pattern, past, out, { place, total, limit }) {
  const S = f.segs, D = f.dots, maxSeg = MAX_SEGS * SEG_STRIDE, maxDot = (MAX_DOTS - 66) * DOT_STRIDE; // (the corners still have to fit)
  const gap = GAP * Math.max(1, f.nDot / 4), leaves = pattern.tail || (() => true);
  const room = Math.max(0, (((out?.kpps || KPPS) * 1000) / FLICKER) * 0.92 - f.cost), dot0 = f.nDot, seg0 = f.nSeg;
  let si = f.nSeg * SEG_STRIDE, di = f.nDot * DOT_STRIDE, copy = 0, spent = 0, now = 0;
  const piece = (ax, ay, bx, by, t, w, line) => {
    if (si >= maxSeg) return;
    const dx = bx - ax, dy = by - ay, long = Math.hypot(dx, dy), l = (long || 1) / MIST, i = si / SEG_STRIDE;
    S[si] = ax; S[si + 1] = ay; S[si + 2] = bx; S[si + 3] = by; S[si + 4] = S[si + 6] = dx / l; S[si + 5] = S[si + 7] = dy / l;
    S[si + 8] = t[0]; S[si + 9] = t[1]; S[si + 10] = t[2]; S[si + 11] = w;
    f.line[i] = line; SAGE[i] = now; SCOST[i] = spent += long / TAIL_STEP;
    si += SEG_STRIDE;
  };
  for (let h = 0; h < past.length && spent < room * 1.3; h++) {
    const { p, opts, age } = past[h], last = h === past.length - 1;
    now = age;
    // (as bright as it was then, but never brighter than the clip is now: they fade out together)
    const light = Math.sqrt(clamp((p.brightness ?? 1) * limit, 0, 1) * f.br), w = TAIL * light * Math.max(0, 1 - age) ** 1.35;
    if (!(w > 0.004)) continue;
    const strokes = patternStrokes(pattern, opts, p.size ?? 1), map = galvoMap(pattern.opens ? { ...p, size: 1 } : p, out), tint = p.color || WHITE, mix = p.mix?.colors.length > 1 ? p.mix : null;
    // copies of the lines: five of them are enough
    const again = Math.floor((age + 1e-6) * 5) > copy;
    if (again) copy = Math.floor((age + 1e-6) * 5);
    let left = Math.max(1, Math.round(total * clamp(p.points ?? 1, 0, 1))), j = -1;
    for (const s of strokes) {
      if (left <= 0) break;
      j++;
      left -= Math.max(1, s.length - 1);
      const own = s.w ?? 1;
      if (!s.length || !leaves(j)) continue;
      if (s.length === 1) {
        if (j >= MAX_TAILS || !TON[j]) continue;
        map(s[0], _o);
        const d = Math.hypot(_o.x - TX[j], _o.y - TY[j]);
        if (d > LEAP || own <= 0) { TON[j] = 0; continue; }
        if (d < 0.014 && !last) continue; // (hardly moved: wait until it is worth a piece)
        const t = mix ? dealt(mix, place(j) + age) : tint, v = w * Math.min(own, TW[j]);
        if (d > 1e-4 && si < maxSeg) {
          if (TL[j] < 0) { TL[j] = f.nLine++; f.on[TB[j]] = si / SEG_STRIDE; } // (the beam itself is where its trail begins)
          piece(TX[j], TY[j], _o.x, _o.y, t, v, TL[j]);
          for (let next = gap - TD[j]; next < d && di < maxDot; next += gap) {
            const q = next / d, k = di / DOT_STRIDE;
            D[di] = TX[j] + (_o.x - TX[j]) * q; D[di + 1] = TY[j] + (_o.y - TY[j]) * q; D[di + 2] = t[0]; D[di + 3] = t[1]; D[di + 4] = t[2]; D[di + 5] = v * 0.8;
            f.on[k] = si / SEG_STRIDE - 1; DAGE[k] = age; spent += BEAD;
            di += DOT_STRIDE;
          }
        }
        TD[j] = (TD[j] + d) % gap; TX[j] = _o.x; TY[j] = _o.y;
      } else if (again && TON[j]) {
        // (a line that hasn't moved since the last copy needs no other one)
        map(s[Math.min(s.length - 1, Math.ceil((s.length - 1) / 3))], _o);
        const kx = _o.x, ky = _o.y;
        map(s[0], _o);
        if (j < MAX_TAILS) { if (Math.hypot(_o.x - TX[j], _o.y - TY[j]) < 0.02 && Math.hypot(kx - TW[j], ky - TD[j]) < 0.02) continue; TX[j] = _o.x; TY[j] = _o.y; TW[j] = kx; TD[j] = ky; }
        const n = s.length - 1, every = Math.max(1, Math.ceil(n / 32)), closed = Math.hypot(s[0][0] - s[n][0], s[0][1] - s[n][1]) < 1e-4, run = !mix ? 0 : closed ? mix.colors.length : 1;
        let x = _o.x, y = _o.y;
        const line = f.nLine++;
        spent += 14; // (the way to it)
        for (let i = every; ; i += every) {
          const at = Math.min(i, n), c = s[at];
          map(c, _o);
          const l = Math.hypot(_o.x - x, _o.y - y), m = clamp(Math.ceil(l / 0.18), 1, 40), t = mix ? dealt(mix, place(j) + age + (at / n) * run) : tint;
          if (l > 1e-5) for (let q = 0; q < m; q++) piece(x + ((_o.x - x) * q) / m, y + ((_o.y - y) * q) / m, x + ((_o.x - x) * (q + 1)) / m, y + ((_o.y - y) * (q + 1)) / m, c.length > 2 ? [t[0] * c[2], t[1] * c[3], t[2] * c[4]] : t, w * 0.5 * own, line);
          x = _o.x; y = _o.y;
          if (at >= n || si >= maxSeg) break;
        }
      }
    }
  }
  f.nSeg = si / SEG_STRIDE;
  f.nDot = di / DOT_STRIDE;
  if (spent > room) { // more than there is light for: the trail ends where it has run out, and fades towards there
    let i = seg0;
    while (i < f.nSeg && SCOST[i] <= room) i++;
    const end = i < f.nSeg ? SAGE[i] : 1, fade = (age) => (Math.max(0, 1 - age / end) / Math.max(1e-3, 1 - age)) ** 1.35;
    f.nSeg = i;
    let k = dot0;
    while (k < f.nDot && f.on[k] < i) k++;
    f.nDot = k;
    for (i = seg0; i < f.nSeg; i++) S[i * SEG_STRIDE + 11] *= fade(SAGE[i]);
    for (k = dot0; k < f.nDot; k++) D[k * DOT_STRIDE + 5] *= fade(DAGE[k]);
    spent = room;
    for (k = 0; k < dot0; k++) if (f.on[k] >= f.nSeg) f.on[k] = -1;
  }
  f.cost += spent;
}

class Anchor { set(x, y, r, g, b, w) { this.x = x; this.y = y; this.r = r; this.g = g; this.b = b; this.w = w; } }
const _anchors = Array.from({ length: 65 }, () => new Anchor());

/**
 * Draw a frame flat, as the projector would on a wall straight ahead (the
 * laser preview). Additive, so several projectors can share one preview.
 */
export function drawFrame(ctx, f, w, h) {
  if (!f.nSeg && !f.nDot) return;
  const sx = (x) => w / 2 + x * w * 0.45, sy = (y) => h / 2 - y * h * 0.45;
  const S = f.segs, D = f.dots;
  const css = (r, g, b, v) => `rgba(${(r * 255) | 0},${(g * 255) | 0},${(b * 255) | 0},${Math.round(clamp(v * 1.4, 0, Math.min(1, f.br)) * 25) / 25})`; // (in steps: neighbours are drawn in one go)
  ctx.lineWidth = Math.max(1.5, w / 120); // ~1.5 CSS px on the hi-DPI overlay canvas
  ctx.lineCap = 'round';
  let key = '', ex = NaN, ey = NaN;
  for (let i = 0; i < f.nSeg; i++) {
    const o = i * SEG_STRIDE;
    const k = css(S[o + 8], S[o + 9], S[o + 10], S[o + 11]);
    if (k !== key) { if (key) ctx.stroke(); ctx.strokeStyle = key = k; ctx.beginPath(); ex = NaN; }
    if (S[o] !== ex || S[o + 1] !== ey) ctx.moveTo(sx(S[o]), sy(S[o + 1]));
    ex = S[o + 2]; ey = S[o + 3];
    ctx.lineTo(sx(ex), sy(ey));
  }
  if (key) ctx.stroke();
  const r = Math.max(2.5, w / 75);
  for (let i = 0; i < f.nDot; i++) {
    const o = i * DOT_STRIDE;
    ctx.fillStyle = css(D[o + 2], D[o + 3], D[o + 4], D[o + 5]);
    ctx.beginPath(); ctx.arc(sx(D[o]), sy(D[o + 1]), r, 0, Math.PI * 2); ctx.fill();
  }
}

/**
 * Draw a frame the way it is seen from right in front of the projector: beams from the
 * middle out to the edges, and on the way the figure they draw on a wall.
 */
export function drawFront(ctx, f, w, h) {
  const D = f.dots, S = f.segs, cx = w / 2, cy = h / 2, wall = Math.min(w, h) * 0.5, far = Math.hypot(w, h);
  const css = (o, i, a) => `rgba(${(o[i] * 255) | 0},${(o[i + 1] * 255) | 0},${(o[i + 2] * 255) | 0},${a})`;
  ctx.lineCap = 'round';
  for (let k = 0; k < f.nSeg; k++) { // (a sheet: slice by slice)
    const o = k * SEG_STRIDE, a = clamp(S[o + 11], 0, 1);
    ctx.fillStyle = css(S, o + 8, 0.28 * a);
    ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx + S[o] * far, cy - S[o + 1] * far); ctx.lineTo(cx + S[o + 2] * far, cy - S[o + 3] * far); ctx.closePath(); ctx.fill();
    ctx.lineWidth = w / 110; ctx.strokeStyle = css(S, o + 8, a);
    ctx.beginPath(); ctx.moveTo(cx + S[o] * wall, cy - S[o + 1] * wall); ctx.lineTo(cx + S[o + 2] * wall, cy - S[o + 3] * wall); ctx.stroke();
  }
  for (let k = 0; k < f.nDot; k++) {
    const o = k * DOT_STRIDE, d = Math.hypot(D[o], D[o + 1]) || 1, a = clamp(D[o + 5], 0, 1), x = cx + D[o] * wall, y = cy - D[o + 1] * wall;
    ctx.lineWidth = w / 130; ctx.strokeStyle = css(D, o + 2, 0.42 * a);
    ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx + (D[o] / d) * far, cy - (D[o + 1] / d) * far); ctx.stroke();
    for (const [r, k2] of [[w / 36, 0.22], [w / 80, 1]]) { ctx.fillStyle = css(D, o + 2, k2 * a); ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill(); }
  }
}

/**
 * Draw a frame the way it hangs in the air: light leaving the projector at the
 * top and fanning out towards you. For patterns that are nothing as a flat
 * picture (a fan of beams is a row of dots).
 */
export function drawAerial(ctx, f, w, h) {
  if (!f.nSeg && !f.nDot) return;
  const ox = w / 2, oy = h * 0.1;
  const X = (x) => w / 2 + x * w * 0.43, Y = (y) => h * 0.63 - y * h * 0.27;
  const S = f.segs, D = f.dots;
  const css = (r, g, b, a) => `rgba(${(r * 255) | 0},${(g * 255) | 0},${(b * 255) | 0},${a})`;
  ctx.lineCap = ctx.lineJoin = 'round';
  // sheets: run together the pieces that touch and share a colour
  let i = 0;
  while (i < f.nSeg) {
    const s0 = i * SEG_STRIDE, r = S[s0 + 8], g = S[s0 + 9], b = S[s0 + 10], a = clamp(S[s0 + 11], 0, 1);
    const pts = [X(S[s0]), Y(S[s0 + 1])];
    let o = s0;
    for (;;) {
      pts.push(X(S[o + 2]), Y(S[o + 3]));
      const n = o + SEG_STRIDE;
      i++;
      if (i >= f.nSeg || S[n] !== S[o + 2] || S[n + 1] !== S[o + 3] || S[n + 8] !== r || S[n + 9] !== g || S[n + 10] !== b) break;
      o = n;
    }
    const glow = ctx.createRadialGradient(ox, oy, 0, ox, oy, h);
    glow.addColorStop(0, css(r, g, b, 0.28 * a)); glow.addColorStop(1, css(r, g, b, 0.05 * a));
    ctx.fillStyle = glow;
    ctx.beginPath(); ctx.moveTo(ox, oy);
    for (let k = 0; k < pts.length; k += 2) ctx.lineTo(pts[k], pts[k + 1]);
    ctx.closePath(); ctx.fill();
    for (const [width, k2] of [[w / 34, 0.2], [w / 92, 1]]) {
      ctx.lineWidth = width; ctx.strokeStyle = css(r, g, b, k2 * a);
      ctx.beginPath(); ctx.moveTo(pts[0], pts[1]);
      for (let k = 2; k < pts.length; k += 2) ctx.lineTo(pts[k], pts[k + 1]);
      ctx.stroke();
    }
  }
  for (let k = 0; k < f.nDot; k++) {
    const o = k * DOT_STRIDE, x = X(D[o]), y = Y(D[o + 1]), a = clamp(D[o + 5], 0, 1);
    for (const [width, k2] of [[w / 30, 0.18], [w / 84, 0.95]]) {
      ctx.lineWidth = width; ctx.strokeStyle = css(D[o + 2], D[o + 3], D[o + 4], k2 * a);
      ctx.beginPath(); ctx.moveTo(ox, oy); ctx.lineTo(x, y); ctx.stroke();
    }
    ctx.fillStyle = css(D[o + 2], D[o + 3], D[o + 4], a);
    ctx.beginPath(); ctx.arc(x, y, w / 62, 0, Math.PI * 2); ctx.fill();
  }
}
