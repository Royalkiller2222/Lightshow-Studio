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
// The 3D view (LaserRig + viz/laserLight.js) and the flat preview draw this
// same data, so they can't disagree. No Three.js, no DOM; Node-testable.

import { patternStrokes } from './patterns.js';

/** ±1 in the frame is ±SPAN metres at THROW metres: ±21° of beam angle. */
export const SPAN = 4.2;
export const THROW = 11;
const TILT = SPAN / THROW;

export const MAX_SEGS = 2048;
export const MAX_DOTS = 512;
export const SEG_STRIDE = 12; // ax ay bx by · tangent at a, at b · r g b weight
export const DOT_STRIDE = 6;  // x y · r g b weight

const STEP = 0.07;                              // longest piece: short enough to bend round the room's corners
const CORNER = Math.cos((38 * Math.PI) / 180);  // a sharper turn than this is a corner, not a curve
const TINY = 0.02;                              // a stroke shorter than this is a point
const ANCHOR = 0.32;                            // how strong the faint beam at a corner is
const FULL_LENGTH = 6;                          // a picture this long (a big circle) is drawn at normal brightness…
const FULL_BEAMS = 7;                           // …and so are this many beams: more spreads the light thinner

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const WHITE = [1, 1, 1];

/** Reusable buffers for one projector's frame (laid out for the GPU). */
export class LaserFrame {
  constructor() {
    this.segs = new Float32Array(MAX_SEGS * SEG_STRIDE);
    this.dots = new Float32Array(MAX_DOTS * DOT_STRIDE);
    this.clear();
  }

  clear() {
    this.nSeg = 0;     // pieces
    this.nDot = 0;     // beams of the pattern itself
    this.nAnchor = 0;  // faint corner beams, stored after them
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
  const fx = out && out.flipX ? -os : os, fy = out && out.flipY ? -os : os;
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

/**
 * Fill `f` with what `pattern` looks like under cue params `p` and projector
 * output `out`. opts: { frame, text, phase } — see patternStrokes().
 */
export function buildFrame(f, pattern, p, out = null, opts = {}) {
  f.clear();
  f.br = clamp((p.brightness ?? 1) * (out ? out.limit ?? 1 : 1), 0, 1);
  if (f.br <= 0) return f;
  const strokes = patternStrokes(pattern, opts, p.size ?? 1);
  const map = galvoMap(pattern.opens ? { ...p, size: 1 } : p, out); // (Size has opened it already)
  const tint = p.color || WHITE;
  const dash = Math.max(1, Math.round((1 - (p.scan ?? 1)) * 6)); // a low scan rate breaks lines up
  // Visible points: the first part of the picture, counted in lines and dots.
  let total = 0;
  for (const s of strokes) total += Math.max(1, s.length - 1);
  let left = Math.max(1, Math.round(total * clamp(p.points ?? 1, 0, 1)));

  const S = f.segs, D = f.dots;
  let si = 0, di = 0, length = 0;
  const anchors = _anchors;
  let na = 0;

  for (const s of strokes) {
    if (left <= 0) break;
    const w = s.w ?? 1;
    const lines = Math.min(s.length - 1, left);
    left -= Math.max(1, s.length - 1);
    if (!s.length || w <= 0) continue;

    // the stroke's points, transformed; its lines' directions and lengths
    room(lines + 1);
    let len = 0;
    for (let i = 0; i <= lines; i++) { map(s[i], _o); X[i] = _o.x; Y[i] = _o.y; }
    for (let i = 0; i < lines; i++) {
      const dx = X[i + 1] - X[i], dy = Y[i + 1] - Y[i], l = Math.hypot(dx, dy);
      LN[i] = l; DX[i] = l > 1e-7 ? dx / l : 0; DY[i] = l > 1e-7 ? dy / l : 0;
      len += l;
    }
    if (len < TINY) { // a point: one solid beam
      if (di / DOT_STRIDE < MAX_DOTS) {
        const c = s[lines > 0 ? lines : 0];
        D[di] = X[0]; D[di + 1] = Y[0];
        D[di + 2] = tint[0] * (c[2] ?? 1); D[di + 3] = tint[1] * (c[3] ?? 1); D[di + 4] = tint[2] * (c[4] ?? 1);
        D[di + 5] = w;
        di += DOT_STRIDE;
      }
      continue;
    }
    length += len;
    const closed = lines === s.length - 1 && Math.hypot(X[lines] - X[0], Y[lines] - Y[0]) < 1e-4;

    let k = 0; // piece number along the stroke, for dashes
    for (let i = 0; i < lines; i++) {
      if (LN[i] <= 1e-7) continue;
      // a smooth curve shares its direction with the next line, a corner doesn't
      const pi = i > 0 ? i - 1 : closed ? lines - 1 : -1, ni = i + 1 < lines ? i + 1 : closed ? 0 : -1;
      const bendIn = pi < 0 ? -1 : DX[pi] * DX[i] + DY[pi] * DY[i];
      const bendOut = ni < 0 ? -1 : DX[ni] * DX[i] + DY[ni] * DY[i];
      let ax = DX[i], ay = DY[i], bx = DX[i], by = DY[i];
      if (bendIn > CORNER) { ax += DX[pi]; ay += DY[pi]; }
      if (bendOut > CORNER) { bx += DX[ni]; by += DY[ni]; }
      const c = s[i + 1]; // a line takes its end point's colour (the ILDA convention)
      const r = tint[0] * (c[2] ?? 1), g = tint[1] * (c[3] ?? 1), b = tint[2] * (c[4] ?? 1);
      const m = Math.max(1, Math.ceil(LN[i] / STEP));
      for (let q = 0; q < m; q++, k++) {
        if (k % dash) continue;
        if (si / SEG_STRIDE >= MAX_SEGS) break;
        const u0 = q / m, u1 = (q + 1) / m;
        S[si] = X[i] + (X[i + 1] - X[i]) * u0; S[si + 1] = Y[i] + (Y[i + 1] - Y[i]) * u0;
        S[si + 2] = X[i] + (X[i + 1] - X[i]) * u1; S[si + 3] = Y[i] + (Y[i + 1] - Y[i]) * u1;
        S[si + 4] = ax + (bx - ax) * u0; S[si + 5] = ay + (by - ay) * u0;
        S[si + 6] = ax + (bx - ax) * u1; S[si + 7] = ay + (by - ay) * u1;
        S[si + 8] = r; S[si + 9] = g; S[si + 10] = b; S[si + 11] = w;
        si += SEG_STRIDE;
      }
      // corners and loose ends glow a little more
      if (bendIn <= CORNER && na < anchors.length) anchors[na++].set(X[i], Y[i], r, g, b, w);
      if (ni < 0 && na < anchors.length) anchors[na++].set(X[i + 1], Y[i + 1], r, g, b, w);
    }
  }

  // The same light has to cover the whole picture: a long one is dimmer, a
  // short one brighter (softened, so busy patterns don't vanish).
  const nDot = di / DOT_STRIDE;
  const ws = f.br * clamp(Math.sqrt(FULL_LENGTH / (length + 1e-3)), 0.5, 1.5);
  for (let i = SEG_STRIDE - 1; i < si; i += SEG_STRIDE) S[i] *= ws;
  const wd = f.br * clamp(Math.sqrt(FULL_BEAMS / Math.max(1, nDot)), 0.5, 1.4);
  for (let i = DOT_STRIDE - 1; i < di; i += DOT_STRIDE) D[i] *= wd;
  // many corners (a lattice, an imported drawing) would turn into a hedgehog
  const wa = f.br * ANCHOR * clamp(Math.sqrt(8 / Math.max(1, na)), 0, 1);
  if (na <= 64) {
    for (let i = 0; i < na && di / DOT_STRIDE < MAX_DOTS; i++) {
      const a = anchors[i];
      D[di] = a.x; D[di + 1] = a.y; D[di + 2] = a.r; D[di + 3] = a.g; D[di + 4] = a.b; D[di + 5] = a.w * wa;
      di += DOT_STRIDE;
    }
  }
  f.glow = Math.min(1, 0.055 * nDot * wd + 0.11 * length * ws);
  f.nSeg = si / SEG_STRIDE;
  f.nDot = nDot;
  f.nAnchor = di / DOT_STRIDE - nDot;
  return f;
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
  const a = Math.min(1, f.br);
  const S = f.segs, D = f.dots;
  const css = (r, g, b) => `rgba(${(r * 255) | 0},${(g * 255) | 0},${(b * 255) | 0},${a})`;
  ctx.lineWidth = Math.max(1.5, w / 120); // ~1.5 CSS px on the hi-DPI overlay canvas
  ctx.lineCap = 'round';
  let key = '', ex = NaN, ey = NaN;
  for (let i = 0; i < f.nSeg; i++) {
    const o = i * SEG_STRIDE;
    const k = css(S[o + 8], S[o + 9], S[o + 10]);
    if (k !== key) { if (key) ctx.stroke(); ctx.strokeStyle = key = k; ctx.beginPath(); ex = NaN; }
    if (S[o] !== ex || S[o + 1] !== ey) ctx.moveTo(sx(S[o]), sy(S[o + 1]));
    ex = S[o + 2]; ey = S[o + 3];
    ctx.lineTo(sx(ex), sy(ey));
  }
  if (key) ctx.stroke();
  const r = Math.max(2.5, w / 75);
  for (let i = 0; i < f.nDot; i++) {
    const o = i * DOT_STRIDE;
    ctx.fillStyle = css(D[o + 2], D[o + 3], D[o + 4]);
    ctx.beginPath(); ctx.arc(sx(D[o]), sy(D[o + 1]), r, 0, Math.PI * 2); ctx.fill();
  }
}

/**
 * Draw a frame the way somebody in front of the projector sees it: beams from the
 * middle out to the edges. (For rays: flat they are a ring of dots.)
 */
export function drawFront(ctx, f, w, h) {
  const D = f.dots, S = f.segs, cx = w / 2, cy = h / 2, far = Math.hypot(w, h);
  ctx.lineCap = 'round';
  for (let k = 0; k < f.nSeg; k++) { // (a sheet: slice by slice)
    const o = k * SEG_STRIDE;
    ctx.fillStyle = `rgba(${(S[o + 8] * 255) | 0},${(S[o + 9] * 255) | 0},${(S[o + 10] * 255) | 0},${0.4 * clamp(S[o + 11], 0, 1)})`;
    ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx + S[o] * far, cy - S[o + 1] * far); ctx.lineTo(cx + S[o + 2] * far, cy - S[o + 3] * far); ctx.closePath(); ctx.fill();
  }
  for (let k = 0; k < f.nDot; k++) {
    const o = k * DOT_STRIDE, d = Math.hypot(D[o], D[o + 1]) || 1, a = clamp(D[o + 5], 0, 1);
    for (const [width, k2] of [[w / 34, 0.16], [w / 100, 0.95]]) {
      ctx.lineWidth = width; ctx.strokeStyle = `rgba(${(D[o + 2] * 255) | 0},${(D[o + 3] * 255) | 0},${(D[o + 4] * 255) | 0},${k2 * a})`;
      ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx + (D[o] / d) * far, cy - (D[o + 1] / d) * far); ctx.stroke();
    }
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
