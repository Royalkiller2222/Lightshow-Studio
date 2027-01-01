// From the picture to the points a real laser is sent.
//
// laser/frame.js says what there is to see: rays and lines, with their colours. Here it
// becomes the way the one beam of a real projector takes through it, point by point:
// where the mirrors point and how much light there is. On the way from one thing to the
// next the light is off and the mirrors get the time they need; at every ray, corner and
// end it rests for a moment; along a line it walks in small steps. (laser/galvo.js has
// the prices.) Nothing is drawn that isn't in the frame, and everything that is in it is
// drawn, as bright next to each other as on the screen.
//
//   tracePath(path, frame)     the way through a picture, in the frame's own measures
//   pack(path, projector)      the same for one projector: mirror angles, colours, limits
//
// Plain numbers, no DOM, no Three.js; Node-testable.

import { SEG_STRIDE as SEG, DOT_STRIDE as DOT, MAX_SEGS, MAX_DOTS } from './frame.js';
import { HOLD, BEAD, STEP, TAIL_STEP, TURN, ENDS, KPPS, FLICKER, STEADY, REACH, travel, along, route, mirrorsFor } from './galvo.js';

/** More points than this are never sent for one picture. */
export const MAX_POINTS = 4000;
export const POINT = 5; // x y · r g b

const FAINT = 0.004;                            // less light than this isn't worth the way
const CORNER = Math.cos((38 * Math.PI) / 180);  // a sharper turn than this is a corner
const SHARP = Math.cos((80 * Math.PI) / 180);

/** The way through one picture: n points of x, y (as in the frame) and r, g, b (light, 0..1: half is half the power). */
export class Path {
  constructor() {
    this.pts = new Float32Array(MAX_POINTS * POINT);
    this.n = 0;
    this.way = 0;    // points the mirrors need from its end back to its beginning
    this.x = this.y = 0; // where the last one began: the next begins near there, so every ray is visited at an even pace
  }

  /** How many times a second a projector of that speed gets through it. */
  hz(kpps = KPPS) { return this.n ? (kpps * 1000) / (this.n + this.way) : 0; }
}

// the stops: rays (a beam of the frame) and runs (pieces that hang together)
const AX = new Float32Array(MAX_SEGS + MAX_DOTS), AY = new Float32Array(MAX_SEGS + MAX_DOTS), BX = new Float32Array(MAX_SEGS + MAX_DOTS), BY = new Float32Array(MAX_SEGS + MAX_DOTS);
const RAY = new Int16Array(MAX_SEGS + MAX_DOTS), FROM = new Int16Array(MAX_SEGS + MAX_DOTS), COUNT = new Int16Array(MAX_SEGS + MAX_DOTS), ORDER = new Int16Array(MAX_SEGS + MAX_DOTS);
// the pieces of every line in order; the beams that stand on a piece
const HEAD = new Int16Array(MAX_SEGS), LAST = new Int16Array(MAX_SEGS), NEXT = new Int16Array(MAX_SEGS), RUN = new Int16Array(MAX_SEGS);
const BEADS = new Int16Array(MAX_SEGS), MORE = new Int16Array(MAX_DOTS);
const HERE = new Int16Array(MAX_DOTS), AT = new Float32Array(MAX_DOTS); // those on the piece it is walking along, and how far along

const light = (c) => (c <= 0 ? 0 : c >= 1 ? 1 : c ** 2.2); // (screen colours are gamma-coded; a laser's aren't)

/**
 * The way through frame `f` for a projector of `kpps` thousand points a second. When the
 * picture is a small one it takes its time (rays rest longer, lines are walked in finer
 * steps); when it is a big one it hurries, as far as the mirrors can follow.
 */
export function tracePath(path, f, { kpps = KPPS } = {}) {
  const S = f.segs, D = f.dots, P = path.pts;
  path.n = 0;
  path.way = 0;
  if (!(f.br > 0)) return path;
  const own = 1 / (f.thin * f.br); // (a weight without what the whole picture was dimmed by)

  // the lines: their pieces in order, cut where there is a gap or nothing to see
  let stops = 0, lit = 0, runs = 0;
  HEAD.fill(-1, 0, f.nLine);
  for (let i = 0; i < f.nSeg; i++) { const l = f.line[i]; NEXT[i] = BEADS[i] = -1; if (HEAD[l] < 0) HEAD[l] = i; else NEXT[LAST[l]] = i; LAST[l] = i; }
  for (let k = 0; k < f.nDot; k++) {
    const w = Math.min(1, D[k * DOT + 5] * own), on = f.on[k];
    if (w < FAINT) continue;
    lit += k < f.nRay ? HOLD * (0.4 + 0.6 * w) : BEAD;
    if (on >= 0 && on < f.nSeg && S[on * SEG + 11] * own >= FAINT) { MORE[k] = BEADS[on]; BEADS[on] = k; continue; }
    AX[stops] = BX[stops] = D[k * DOT]; AY[stops] = BY[stops] = D[k * DOT + 1]; RAY[stops++] = k;
  }
  for (let l = 0; l < f.nLine; l++) {
    let from = runs, ex = NaN, ey = NaN, px = 0, py = 0;
    const end = () => {
      if (runs === from) return;
      const a = RUN[from] * SEG;
      AX[stops] = S[a]; AY[stops] = S[a + 1]; BX[stops] = ex; BY[stops] = ey; RAY[stops] = -1; FROM[stops] = from; COUNT[stops++] = runs - from;
      lit += 2 * ENDS;
      from = runs;
    };
    for (let i = HEAD[l]; i >= 0; i = NEXT[i]) {
      const o = i * SEG, dx = S[o + 2] - S[o], dy = S[o + 3] - S[o + 1], long = Math.hypot(dx, dy);
      if (S[o + 11] * own < FAINT || long < 1e-6) { end(); ex = NaN; continue; }
      if (!(Math.abs(S[o] - ex) < 1e-3 && Math.abs(S[o + 1] - ey) < 1e-3)) end();
      else if ((px * dx + py * dy) / long < CORNER) lit += TURN;
      RUN[runs++] = i;
      lit += long / (i < f.nOwn ? STEP : TAIL_STEP);
      ex = S[o + 2]; ey = S[o + 3]; px = dx / long; py = dy / long;
    }
    end();
  }
  if (!stops) return path;

  // round trip, beginning where the last one began
  let first = 0, near = Infinity;
  for (let i = 0; i < stops; i++) { const d = Math.hypot(AX[i] - path.x, AY[i] - path.y); if (d < near - 1e-3) { near = d; first = i; } }
  const way = route(stops, AX, AY, BX, BY, ORDER, first), most = (kpps * 1000) / FLICKER, least = (kpps * 1000) / STEADY;
  // how much longer the light stays everywhere than it has to (or shorter)
  const k = lit + way > most ? Math.max(0.55, (most - way) / lit) : lit + way < least ? Math.min(6, (least - way) / lit) : 1;

  let n = 0, x = NaN, y = NaN, r = 0, g = 0, b = 0;
  const put = (px, py, v) => { if (n >= MAX_POINTS) return; const o = n++ * POINT; P[o] = px; P[o + 1] = py; P[o + 2] = r * v; P[o + 3] = g * v; P[o + 4] = b * v; };
  const rest = (px, py, v, count) => { for (let i = Math.max(1, Math.round(count)); i > 0; i--) put(px, py, v); x = px; y = py; };
  const hop = (tx, ty) => { // on to the next, in the dark
    if (!(x === x)) return;
    const m = Math.round(travel(Math.hypot(tx - x, ty - y)));
    for (let i = 1; i <= m; i++) { const e = along(i, m); put(x + (tx - x) * e, y + (ty - y) * e, 0); }
  };
  const colour = (A, o) => { r = light(A[o]); g = light(A[o + 1]); b = light(A[o + 2]); };
  const ray = (i) => { // (a fainter one: a little shorter and a little darker)
    const o = i * DOT, w = Math.min(1, D[o + 5] * own), long = 0.4 + 0.6 * w;
    colour(D, o + 2);
    if (i < f.nRay) rest(D[o], D[o + 1], (f.br * w) / long, Math.max(4, HOLD * k * long));
    else rest(D[o], D[o + 1], f.br * Math.min(1, (w * HOLD) / BEAD), BEAD * k); // (a bead in a trail)
  };

  for (let s = 0; s < stops; s++) {
    const back = ORDER[s] < 0, i = back ? -1 - ORDER[s] : ORDER[s];
    if (RAY[i] >= 0) { hop(AX[i], AY[i]); ray(RAY[i]); continue; }
    const from = FROM[i], count = COUNT[i];
    hop(back ? BX[i] : AX[i], back ? BY[i] : AY[i]);
    let carry = 0, hx = 0, hy = 0;
    for (let q = 0; q < count; q++) {
      const at = RUN[from + (back ? count - 1 - q : q)], o = at * SEG, e = back ? 2 : 0, trail = at >= f.nOwn;
      const ax = S[o + e], ay = S[o + e + 1], bx = S[o + 2 - e], by = S[o + 3 - e], dx = bx - ax, dy = by - ay, long = Math.hypot(dx, dy);
      const w = S[o + 11] * own, v = f.br * Math.min(1, trail ? (w * TAIL_STEP) / STEP : w), step = (trail ? TAIL_STEP : STEP) / k;
      const turn = q ? (hx * dx + hy * dy) / long : -1;
      hx = dx / long; hy = dy / long;
      // the beams that stand on this piece, in the order it comes past them
      let m = 0;
      for (let j = BEADS[at]; j >= 0; j = MORE[j]) { const t = (D[j * DOT] - ax) * hx + (D[j * DOT + 1] - ay) * hy; let c = m++; while (c > 0 && AT[c - 1] > t) { AT[c] = AT[c - 1]; HERE[c] = HERE[c - 1]; c--; } AT[c] = t; HERE[c] = j; }
      colour(S, o + 8);
      if (!(m && AT[0] < 1e-3) && turn < CORNER) rest(ax, ay, v, q ? (turn < SHARP ? TURN + 1 : TURN) * Math.min(1.5, Math.max(0.7, k)) : ENDS);
      if (!q || turn < CORNER) carry = step;
      for (let c = 0; c < m; c++) {
        while (carry < AT[c] - step * 0.3) { put(ax + hx * carry, ay + hy * carry, v); carry += step; }
        ray(HERE[c]);
        colour(S, o + 8);
        carry = AT[c] + step;
      }
      while (carry < long) { put(ax + hx * carry, ay + hy * carry, v); carry += step; }
      carry -= long;
      x = bx; y = by;
      if (q === count - 1 && !(m && AT[m - 1] > long - 1e-3)) rest(bx, by, v, ENDS);
    }
  }

  path.n = n;
  path.x = P[0]; path.y = P[1];
  path.way = travel(Math.hypot(P[0] - x, P[1] - y));
  return path;
}

const _a = [0, 0];
const FULL = 32767;
/**
 * A path for one projector, as whole numbers: x, y (±32767 = as far as its mirrors go,
 * +x to the right as seen from behind it, +y up), r, g, b (0..32767). Out of its reach:
 * dark. half: how far its mirrors throw the beam to each side, in degrees; flipX, flipY:
 * it is wired the other way round; red, green, blue: how much of each colour it gets.
 * (In the room the picture's +x is on the projector's left: it faces you.)
 */
export function pack(path, { half = 25, flipX = false, flipY = false, red = 1, green = 1, blue = 1 } = {}) {
  const out = new Int16Array(path.n * POINT), P = path.pts, sx = flipX ? 1 : -1, sy = flipY ? -1 : 1;
  for (let i = 0, o = 0; i < path.n; i++, o += POINT) {
    mirrorsFor(P[o], P[o + 1], _a);
    const h = (sx * _a[0]) / half, v = (sy * _a[1]) / half, on = Math.abs(h) <= 1 && Math.abs(v) <= 1 ? FULL : 0;
    out[o] = Math.round(Math.max(-1, Math.min(1, h)) * FULL); out[o + 1] = Math.round(Math.max(-1, Math.min(1, v)) * FULL);
    out[o + 2] = P[o + 2] * red * on; out[o + 3] = P[o + 3] * green * on; out[o + 4] = P[o + 4] * blue * on;
  }
  return out;
}

/** How wide the whole picture is thrown, for a projector at 100 %: the angle from edge to edge, in degrees. */
export const WIDE = 2 * REACH;
