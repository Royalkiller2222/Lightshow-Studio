// Laser pattern library — BEYOND-style vector frames. Each pattern is a list of
// "strokes" in normalised galvo space (-1..1). A stroke of several points is a
// line the scanner draws, which hangs in the haze as a sheet of light; a stroke
// of one point is a beam standing still, which hangs there as one solid ray.
// (laser/frame.js turns strokes into what is actually drawn.)
//
// Three kinds of pattern share one shape (`{ key, label, group, ... }`):
//   - built-in:          `strokes`, and often `flow(u)`: the same picture on
//                         the move — waves travel, tunnels rush past, fans open
//                         and close. u counts cycles; the cue's Flow sets how
//                         many a bar. A stroke may carry a weight (`w`, 0..1)
//                         so lines can fade in and out at the edges
//   - built-in, text:    `text: true` — strokes come from the cue's text
//                         through a 14-segment vector font (textStrokes)
//   - built-in, rays:    `opens: true` — beams around the middle, made for
//                         standing in front of the lasers. From there a beam
//                         shows where it points, not how far out, so these
//                         don't grow with Size: they open (flow(u, open))
//   - imported (ILDA):   `frames` (a list of stroke lists, played at `fps`),
//                         `colored: true` — points carry their own colour as
//                         [x, y, r, g, b]; the cue colour tints them
// Imported patterns belong to the open show (saved in its file), so they live
// in a small registry here that the library, inspector and engine all read.

function circle(n, r = 1, cx = 0, cy = 0) {
  const pts = [];
  for (let i = 0; i <= n; i++) { const a = (i / n) * Math.PI * 2; pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]); }
  return pts;
}

function polygon(sides, r = 1, rot = 0) {
  const pts = [];
  for (let i = 0; i <= sides; i++) { const a = rot + (i / sides) * Math.PI * 2; pts.push([Math.cos(a) * r, Math.sin(a) * r]); }
  return pts;
}

const TAU = Math.PI * 2;
const frac = (x) => x - Math.floor(x);
/** 0 → 1 → 0 across 0..1, flat in the middle: lines that scroll fade in and out with it. */
const edgeFade = (q, e = 0.16) => { const f = Math.max(0, Math.min(1, Math.min(q, 1 - q) / e)); return f * f * (3 - 2 * f); };

/** Points reused from frame to frame, so a moving pattern makes no garbage. */
const reuse = (n) => Array.from({ length: n }, () => [0, 0]);
const reuseStrokes = (count, n) => Array.from({ length: count }, () => reuse(n));

/** n points evenly along a horizontal line. */
const row = (n, half = 1, y = 0) => Array.from({ length: n }, (_, i) => [n === 1 ? 0 : -half + (2 * half * i) / (n - 1), y]);
/** Points -> single beams. */
const beams = (pts) => pts.map((p) => [p]);

/** Travelling waves. lines: [{ cycles, amp, y, phase, dir }]; every line moves a wavelength per cycle. */
function waves(lines, n = 96) {
  const st = reuseStrokes(lines.length, n + 1);
  return (u) => {
    lines.forEach(({ cycles, amp, y = 0, phase = 0, dir = 1 }, k) => {
      for (let i = 0; i <= n; i++) {
        const x = (i / n) * 2 - 1;
        st[k][i][0] = x;
        st[k][i][1] = y + Math.sin(x * Math.PI * cycles + phase - dir * TAU * u) * amp;
      }
    });
    return st;
  };
}

/** Rings that open from the middle and rush past, for each centre. */
function rushing(centres, rings, n, radius) {
  const st = reuseStrokes(centres.length * (rings + 1), n + 1);
  return (u) => {
    let s = 0;
    for (const cx of centres) {
      for (let k = 0; k <= rings; k++, s++) {
        const q = (k + frac(u)) / (rings + 1);
        const r = radius * q ** 1.25;
        for (let i = 0; i <= n; i++) { const a = (i / n) * TAU; st[s][i][0] = cx + Math.cos(a) * r; st[s][i][1] = Math.sin(a) * r; }
        st[s].w = edgeFade(q);
      }
    }
    return st;
  };
}

/** Parallel lines sliding sideways through the frame. vertical: up-and-down lines sliding left to right. */
function sliding(count, half, reach, vertical) {
  const st = reuseStrokes(count + 1, 2);
  return (u) => {
    for (let k = 0; k <= count; k++) {
      const q = (k + frac(u)) / (count + 1), v = -reach + 2 * reach * q;
      const [a, b] = st[k];
      if (vertical) { a[0] = b[0] = v; a[1] = -half; b[1] = half; } else { a[0] = -half; b[0] = half; a[1] = b[1] = v; }
      st[k].w = edgeFade(q);
    }
    return st;
  };
}

/** The first frame of a moving pattern, as its own still copy. */
const still = (flow, u = 0) => flow(u).map((s) => { const c = s.map((p) => [...p]); if (s.w != null) c.w = s.w; return c; });

/** A parametric curve t in 0..1 -> [x, y]. */
function curve(n, f) {
  const pts = [];
  for (let i = 0; i <= n; i++) pts.push(f(i / n));
  return pts;
}

// ---- moving patterns (see `flow` at the top)

// fans: the beams open and close
const FAN = 9;
const fanFlow = (() => { const st = beams(row(FAN)); return (u) => { const h = 0.62 + 0.38 * Math.cos(TAU * u); st.forEach(([p], i) => { p[0] = -h + (2 * h * i) / (FAN - 1); }); return st; }; })();
const splitFlow = (() => {
  const st = beams(row(8));
  return (u) => { const o = 0.18 + 0.3 * (0.5 + 0.5 * Math.cos(TAU * u)); st.forEach(([p], i) => { const side = i < 4 ? -1 : 1, k = i < 4 ? 3 - i : i - 4; p[0] = side * (o + k * 0.17); }); return st; };
})();
// a ring of beams that breathes in and out
const RING = 12;
const ringFlow = (() => { const st = beams(reuse(RING)); return (u) => { const r = 0.67 + 0.25 * Math.cos(TAU * u); st.forEach(([p], i) => { const a = (i / RING) * TAU; p[0] = Math.cos(a) * r; p[1] = Math.sin(a) * r; }); return st; }; })();
// two crossed rows of beams, scissoring
const xFlow = (() => {
  const st = beams(reuse(10));
  return (u) => { const a = Math.PI / 4 + 0.42 * Math.sin(TAU * u); st.forEach(([p], i) => { const d = i < 5 ? 1 : -1, r = [-1, -0.5, 0.02, 0.5, 1][i % 5]; p[0] = Math.cos(a) * r; p[1] = Math.sin(a) * r * d * 0.9; }); return st; };
})();
// two rows of beams sliding opposite ways
const wallFlow = (() => {
  const st = beams(reuse(14));
  return (u) => { const o = 0.14 * Math.sin(TAU * u); st.forEach(([p], i) => { const top = i < 7; p[0] = -0.84 + (i % 7) * 0.28 + (top ? o : -o); p[1] = top ? 0.34 : -0.34; }); return st; };
})();
const twinFlow = (() => { const st = beams(reuse(2)); return (u) => { const x = 0.55 * Math.cos(TAU * u); st[0][0][0] = -x; st[1][0][0] = x; return st; }; })();
// a flat sheet drifting up and down; a rippling one ("liquid sky")
const sheetFlow = (() => { const st = reuseStrokes(1, 2); return (u) => { const y = 0.5 + 0.4 * Math.cos(TAU * u); st[0][0][0] = -1; st[0][1][0] = 1; st[0][0][1] = st[0][1][1] = y; return st; }; })();
const skyFlow = (() => {
  const n = 96, st = reuseStrokes(1, n + 1);
  return (u) => { for (let i = 0; i <= n; i++) { const x = (i / n) * 2 - 1; st[0][i][0] = x; st[0][i][1] = 0.74 + 0.11 * Math.sin(x * Math.PI * 3 - TAU * u) + 0.05 * Math.sin(x * Math.PI * 5 + 2 * TAU * u); } return st; };
})();
// rays shooting outwards, every other one half a cycle later
const RAYS = 16;
const burstFlow = (() => {
  const st = reuseStrokes(RAYS, 2);
  return (u) => {
    st.forEach((s, i) => {
      const a = (i / RAYS) * TAU, q = frac(u + (i % 2) * 0.5), r0 = 0.08 + 0.72 * q, r1 = Math.min(1, r0 + 0.45);
      s[0][0] = Math.cos(a) * r0; s[0][1] = Math.sin(a) * r0; s[1][0] = Math.cos(a) * r1; s[1][1] = Math.sin(a) * r1;
      s.w = edgeFade(q, 0.2);
    });
    return st;
  };
})();
// a zig-zag running sideways (its corners stay sharp, so the points move)
const zigFlow = (() => {
  const pts = reuse(12), st = [pts];
  const tri = (x) => { const v = frac(x); return v < 0.5 ? 4 * v - 1 : 3 - 4 * v; }; // −1..1, corners at every half
  return (u) => {
    const at = (x) => 0.7 * tri(x * 2 + frac(u));
    pts.length = 0;
    pts.push([-1, at(-1)]);
    const s = frac(u);
    for (let j = Math.floor((-2 + s) * 2) + 1; j / 2 < 2 + s - 1e-6; j++) { const x = (j / 2 - s) / 2; if (x > -1 + 1e-6) pts.push([x, at(x)]); }
    pts.push([1, at(1)]);
    return st;
  };
})();
// closed curves whose shape keeps turning over
const drifting = (n, f) => { const st = reuseStrokes(1, n + 1); return (u) => { for (let i = 0; i <= n; i++) { const [x, y] = f((i / n) * TAU, TAU * u); st[0][i][0] = x; st[0][i][1] = y; } return st; }; };
const spiralFlow = (() => { const n = 160, st = reuseStrokes(1, n + 1); return (u) => { for (let i = 0; i <= n; i++) { const r = i / n, a = r * TAU * 4 - TAU * u; st[0][i][0] = Math.cos(a) * r; st[0][i][1] = Math.sin(a) * r; } return st; }; })();
const gridFlow = (() => { const h = sliding(3, 1, 0.9, false), v = sliding(3, 1, 0.9, true); return (u) => [...h(u), ...v(u)]; })();
// a field of beams twinkling at random
const DOTS = [];
for (let y = -0.8; y <= 0.81; y += 0.4) for (let x = -0.8; x <= 0.81; x += 0.4) DOTS.push([x, y]);
const dotFlow = (() => { const st = beams(DOTS.map((p) => [...p])); return (u) => { st.forEach((s, i) => { const v = 0.5 + 0.5 * Math.sin(TAU * (u + frac(Math.sin(i * 12.9898) * 43758.5453))); s.w = 0.06 + 0.94 * v * v; }); return st; }; })();

// ---- rays: beams that open around the middle like a flower (see `opens` at the top)
const OUT = 0.9;                  // how far from the middle they point
const DEG = Math.PI / 180;
/** count beams; where(i, u, open, stroke) -> the direction beam i points in, from straight up to the right. */
function rays(count, where) {
  const st = beams(reuse(count));
  return (u, open = 1) => {
    st.forEach((s, i) => { const a = where(i, u, open, s); s[0][0] = Math.sin(a) * OUT; s[0][1] = Math.cos(a) * OUT; });
    return st;
  };
}
/** Opens and closes with the flow: all the way at 0, a third of it half a cycle later. */
const bloom = (u) => 0.67 + 0.33 * Math.cos(TAU * u);
/**
 * `arms` bundles of `n` beams around the middle. Shut (Size 0) each is one line, at
 * Size 2 they have opened so far that all the beams stand evenly around: a star.
 */
const arms = (count, n, full = (TAU / count) * ((n - 1) / n)) => rays(count * n, (i, u, open) => {
  const across = n > 1 ? (i % n) / (n - 1) - 0.5 : 0; // −0.5 .. 0.5, over the bundle
  return (Math.floor(i / n) / count) * TAU + across * full * Math.min(1, (open * bloom(u)) / 2);
});
const archFlow = arms(1, 9, 180 * DEG);
// two bundles that part to the left and the right
const wingsFlow = rays(10, (i, u, open) => { const o = open * bloom(u); return (i < 5 ? -1 : 1) * (55 * DEG * o + ((i % 5) / 4 - 0.5) * 34 * DEG * o); });
// 8 pairs whose halves keep swapping places: they weave through each other
const starFlow = rays(16, (i, u, open) => (Math.floor(i / 2) / 8) * TAU + ((i % 2) - 0.5) * (TAU / 16) * Math.min(1.6, open) * Math.cos(TAU * u));
// pairs that rise in the middle and fall to both sides, one after the other
const fountainFlow = rays(16, (i, u, open, s) => {
  const q = frac(u + (i >> 2) / 4), side = i & 1 ? 1 : -1, o = 1 - (1 - q) ** 2.2;
  s.w = edgeFade(q, 0.12);
  return side * (4 + 84 * o * Math.min(2, open) + (i & 2 ? 7 * o : 0)) * DEG;
});
// filled with light instead of single beams: one wide wedge; four blades of a windmill
const blades = (count, full, n = 24) => {
  const st = reuseStrokes(count, n + 1);
  return (u, open = 1) => {
    const wide = full * Math.min(1, (open * bloom(u)) / 2);
    st.forEach((s, k) => { for (let i = 0; i <= n; i++) { const a = (k / count) * TAU + (i / n - 0.5) * wide; s[i][0] = Math.sin(a) * OUT; s[i][1] = Math.cos(a) * OUT; } });
    return st;
  };
};
// a light that runs round: bright in front, with a tail (Size: how long)
const chaseFlow = rays(16, (i, u, open, s) => { const behind = frac(u - i / 16); s.w = Math.max(0, 1 - behind / (0.12 + 0.3 * open)) ** 1.6; return (i / 16) * TAU; });
// a cloud of beams, no two the same way apart, that light up one here, one there (Size: how many at once)
const twinkleFlow = rays(26, (i, u, open, s) => { const v = 0.5 + 0.5 * Math.sin(TAU * (u + frac(Math.sin(i * 12.9898) * 43758.5453))); s.w = v ** (2.4 / (0.4 + open)); return (i * 0.61803 + 0.045 * Math.sin(i * 7.3)) * TAU; });

// ------------------------------------------------------------------- text
// 14-segment font: a cell 1 wide x 2 high. Segment letters:
//   a top, b upper-right, c lower-right, d bottom, e lower-left, f upper-left,
//   g / G middle left / right half, h i j upper diagonals + centre,
//   k l m lower diagonals + centre.
const SEG = {
  a: [[0, 2], [1, 2]], b: [[1, 2], [1, 1]], c: [[1, 1], [1, 0]], d: [[0, 0], [1, 0]],
  e: [[0, 1], [0, 0]], f: [[0, 2], [0, 1]], g: [[0, 1], [0.5, 1]], G: [[0.5, 1], [1, 1]],
  h: [[0, 2], [0.5, 1]], i: [[0.5, 2], [0.5, 1]], j: [[1, 2], [0.5, 1]],
  k: [[0.5, 1], [0, 0]], l: [[0.5, 1], [0.5, 0]], m: [[0.5, 1], [1, 0]],
};
const GLYPHS = {
  A: 'abcefgG', B: 'abcdiGl', C: 'adef', D: 'abcdil', E: 'adefg', F: 'aefg', G: 'acdefG',
  H: 'bcefgG', I: 'adil', J: 'bcde', K: 'efgjm', L: 'def', M: 'bcefhj', N: 'bcefhm',
  O: 'abcdef', P: 'abefgG', Q: 'abcdefm', R: 'abefgGm', S: 'acdfgG', T: 'ail', U: 'bcdef',
  V: 'efjk', W: 'bcefkm', X: 'hjkm', Y: 'hjl', Z: 'adjk',
  0: 'abcdefjk', 1: 'bc', 2: 'abdegG', 3: 'abcdgG', 4: 'bcfgG', 5: 'acdfgG', 6: 'acdefgG',
  7: 'abc', 8: 'abcdefgG', 9: 'abcdfgG', '-': 'gG', '+': 'gGil', '*': 'ghijklmG',
  '/': 'jk', '!': 'il', '?': 'abGl', "'": 'i', '=': 'dgG', '<': 'jm', '>': 'hk',
};
export const TEXT_MAX = 12;
export const DEFAULT_TEXT = 'LASER';

/** Upper-cases and trims to what the font can draw. */
export function cleanText(s) {
  return String(s ?? '').toUpperCase().replace(/[^A-Z0-9\-+*/!?'=<> ]/g, '').slice(0, TEXT_MAX);
}

const _textCache = new Map();
/** Strokes for a line of text, centred and fitted into -1..1. */
export function textStrokes(text) {
  const s = cleanText(text) || ' ';
  let hit = _textCache.get(s);
  if (hit) return hit;
  const adv = 1.45, w = s.length * adv - 0.45;
  const k = Math.min(1.8 / w, 0.55); // fits the width; short words stay readable size
  const strokes = [];
  [...s].forEach((ch, n) => {
    for (const code of GLYPHS[ch] || '') {
      const [[x1, y1], [x2, y2]] = SEG[code];
      const ox = n * adv - w / 2;
      strokes.push([[(ox + x1) * k, (y1 - 1) * k], [(ox + x2) * k, (y2 - 1) * k]]);
    }
  });
  hit = strokes.length ? strokes : [[[0, 0], [0.001, 0]]];
  if (_textCache.size > 64) _textCache.clear();
  _textCache.set(s, hit);
  return hit;
}

// --------------------------------------------------------------- built-ins
export const PATTERN_GROUPS = [
  { key: 'beams', label: 'Beams & sheets' },
  { key: 'rays', label: 'Rays from the middle' },
  { key: 'shapes', label: 'Shapes' },
  { key: 'waves', label: 'Waves & curves' },
  { key: 'graphics', label: 'Graphics & text' },
  { key: 'imported', label: 'Imported' },
];

export const PATTERNS = [
  // Beams & sheets — made for the air: solid beams and planes of light through haze
  { key: 'beam-fan', group: 'beams', label: 'Beam fan', rate: 0.5, strokes: still(fanFlow), flow: fanFlow },
  { key: 'split-fan', group: 'beams', label: 'Split fan', rate: 0.5, strokes: still(splitFlow), flow: splitFlow },
  { key: 'beam-ring', group: 'beams', label: 'Beam ring', rate: 0.5, strokes: still(ringFlow), flow: ringFlow },
  { key: 'beam-x', group: 'beams', label: 'Crossed beams', rate: 0.5, strokes: still(xFlow), flow: xFlow },
  { key: 'beam-wall', group: 'beams', label: 'Beam wall', rate: 0.5, strokes: still(wallFlow), flow: wallFlow },
  { key: 'twin-beams', group: 'beams', label: 'Twin beams', rate: 0.5, strokes: still(twinFlow), flow: twinFlow },
  { key: 'single-beam', group: 'beams', label: 'Single beam', strokes: [[[0, 0]]] },
  { key: 'light-sheet', group: 'beams', label: 'Light sheet', rate: 0.25, strokes: still(sheetFlow), flow: sheetFlow },
  { key: 'liquid-sky', group: 'beams', label: 'Liquid sky', rate: 0.5, strokes: still(skyFlow), flow: skyFlow },
  { key: 'cross', group: 'beams', label: 'Crossed sheets', strokes: [[[-1, 0], [1, 0]], [[0, -1], [0, 1]]] },
  { key: 'curtain', group: 'beams', label: 'Curtain', strokes: [-0.8, -0.4, 0, 0.4, 0.8].map((x) => [[x, -0.7], [x, 0.7]]), flow: sliding(5, 0.7, 1, true) },
  {
    key: 'ray-burst', group: 'beams', label: 'Ray burst', flow: burstFlow,
    strokes: Array.from({ length: RAYS }, (_, i) => { const a = (i / RAYS) * TAU; return [[Math.cos(a) * 0.15, Math.sin(a) * 0.15], [Math.cos(a), Math.sin(a)]]; }),
  },

  // Rays — for standing in front of the lasers: beams from the middle to the edges. Size opens them
  { key: 'beam-arch', group: 'rays', label: 'Beam arch', rate: 0.5, opens: true, flow: archFlow },
  { key: 'wings', group: 'rays', label: 'Wings', rate: 0.5, opens: true, flow: wingsFlow },
  { key: 'hourglass', group: 'rays', label: 'Hourglass', rate: 0.5, opens: true, flow: arms(2, 8) },
  { key: 'propeller', group: 'rays', label: 'Propeller', rate: 0.5, opens: true, flow: arms(3, 5) },
  { key: 'clover', group: 'rays', label: 'Clover', rate: 0.5, opens: true, flow: arms(4, 4) },
  { key: 'beam-star', group: 'rays', label: 'Beam star', rate: 0.25, opens: true, flow: starFlow },
  { key: 'wedge', group: 'rays', label: 'Wedge of light', rate: 0.5, opens: true, flow: blades(1, 200 * DEG, 40) },
  { key: 'windmill', group: 'rays', label: 'Windmill', rate: 0.5, opens: true, flow: blades(4, 80 * DEG) },
  { key: 'fountain', group: 'rays', label: 'Fountain', rate: 0.5, opens: true, flow: fountainFlow },
  { key: 'chase', group: 'rays', label: 'Chase', opens: true, flow: chaseFlow },
  { key: 'twinkle', group: 'rays', label: 'Twinkle', opens: true, flow: twinkleFlow },

  // Shapes
  { key: 'cone', group: 'shapes', label: 'Cone (circle)', strokes: [circle(64)] },
  { key: 'tunnel', group: 'shapes', label: 'Tunnel', strokes: [circle(64, 1), circle(48, 0.66), circle(48, 0.33)], flow: rushing([0], 3, 64, 1) },
  {
    key: 'double-tunnel', group: 'shapes', label: 'Double tunnel', flow: rushing([-0.5, 0.5], 2, 48, 0.5),
    strokes: [-0.5, 0.5].flatMap((cx) => [circle(40, 0.48, cx), circle(40, 0.3, cx), circle(40, 0.12, cx)]),
  },
  { key: 'square', group: 'shapes', label: 'Square', strokes: [polygon(4, 1, Math.PI / 4)] },
  { key: 'triangle', group: 'shapes', label: 'Triangle', strokes: [polygon(3, 1, Math.PI / 2)] },
  { key: 'hexagon', group: 'shapes', label: 'Hexagon', strokes: [polygon(6, 1, Math.PI / 2)] },
  {
    key: 'star', group: 'shapes', label: 'Star',
    strokes: [Array.from({ length: 11 }, (_, i) => { const a = Math.PI / 2 + (i / 10) * Math.PI * 2; const r = i % 2 ? 0.4 : 1; return [Math.cos(a) * r, Math.sin(a) * r]; })],
  },
  {
    key: 'heart', group: 'shapes', label: 'Heart',
    strokes: [curve(96, (t) => { const a = t * Math.PI * 2; const s = Math.sin(a); return [(16 * s * s * s) / 17, (13 * Math.cos(a) - 5 * Math.cos(2 * a) - 2 * Math.cos(3 * a) - Math.cos(4 * a)) / 17 + 0.1]; })],
  },

  // Waves & curves
  { key: 'wave', group: 'waves', label: 'Wave', flow: waves([{ cycles: 2, amp: 0.8 }]) },
  { key: 'double-wave', group: 'waves', label: 'Double wave', flow: waves([{ cycles: 2, amp: 0.6 }, { cycles: 2, amp: 0.6, phase: Math.PI, dir: -1 }]) },
  { key: 'wave-stack', group: 'waves', label: 'Wave stack', flow: waves([{ cycles: 3, amp: 0.18, y: 0.6 }, { cycles: 3, amp: 0.18, dir: -1 }, { cycles: 3, amp: 0.18, y: -0.6 }]) },
  { key: 'zigzag', group: 'waves', label: 'Zig-zag', flow: zigFlow },
  { key: 'figure-8', group: 'waves', label: 'Figure eight', rate: 0.25, flow: drifting(96, (x, u) => [Math.sin(x), 0.7 * Math.sin(2 * x + u)]) },
  { key: 'lissajous', group: 'waves', label: 'Lissajous', rate: 0.25, flow: drifting(160, (x, u) => [Math.sin(3 * x + Math.PI / 2 + u), Math.sin(2 * x)]) },
  { key: 'spiral', group: 'waves', label: 'Spiral', flow: spiralFlow },

  // Graphics & text
  {
    key: 'grid', group: 'graphics', label: 'Grid', rate: 0.5, flow: gridFlow,
    strokes: [
      [[-1, -0.6], [1, -0.6]], [[-1, 0], [1, 0]], [[-1, 0.6], [1, 0.6]],
      [[-0.6, -1], [-0.6, 1]], [[0, -1], [0, 1]], [[0.6, -1], [0.6, 1]],
    ],
  },
  {
    key: 'lines', group: 'graphics', label: 'Scan lines', flow: sliding(3, 1, 0.8, false),
    strokes: [[[-1, -0.5], [1, -0.5]], [[-1, 0], [1, 0]], [[-1, 0.5], [1, 0.5]]],
  },
  { key: 'dots', group: 'graphics', label: 'Dot field', rate: 0.5, strokes: beams(DOTS), flow: dotFlow },
  { key: 'text', group: 'graphics', label: 'Text', text: true },
];

for (const p of PATTERNS) if (!p.strokes && p.flow) p.strokes = still(p.flow); // the still picture, where it isn't drawn by hand

export const PATTERN_BY_KEY = Object.fromEntries(PATTERNS.map((p) => [p.key, p]));

// ------------------------------------------------- imported (per show) registry
const imported = [];
const listeners = new Set();

/** Built-ins followed by the show's imported patterns. */
export function allPatterns() { return imported.length ? [...PATTERNS, ...imported] : PATTERNS; }
export function importedPatterns() { return imported; }
export function patternByKey(key) { return PATTERN_BY_KEY[key] || imported.find((p) => p.key === key) || null; }
export function onPatternsChanged(fn) { listeners.add(fn); return () => listeners.delete(fn); }
function emit() { for (const fn of listeners) fn(); }

/** Replace the imported list (open / undo). Only notifies when it changed. */
export function setImported(list) {
  const same = list.length === imported.length && list.every((p, i) => p === imported[i] || (p.key === imported[i].key && p.data === imported[i].data && p.label === imported[i].label));
  if (same) return;
  imported.length = 0;
  imported.push(...list);
  emit();
}
export function addImported(p) { imported.push(p); emit(); }
export function removeImported(key) {
  const i = imported.findIndex((p) => p.key === key);
  if (i >= 0) { imported.splice(i, 1); emit(); }
}
/** A key no other imported pattern uses, from a file name. */
export function newImportKey(name) {
  const base = 'ild:' + (String(name).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 24) || 'pattern');
  let key = base, n = 2;
  while (patternByKey(key)) key = `${base}-${n++}`;
  return key;
}

/** Frame count of an animated pattern (1 for everything else). */
export function frameCount(pattern) { return pattern.frames ? pattern.frames.length : 1; }

/** Does this pattern move by itself (so the cue's Flow does something)? */
export function hasFlow(pattern) { return !!pattern?.flow; }

/**
 * The strokes to draw right now. opts: { text, frame, phase } — `text` for the
 * Text pattern, `frame` (an integer, wraps) for an animated import, `phase`
 * (cycles) for a pattern on the move. open: the Size, for a pattern that opens
 * with it instead of growing. A moving pattern reuses its arrays: read the
 * result before asking for the next one.
 */
export function patternStrokes(pattern, opts = {}, open = 1) {
  if (pattern.opens) return pattern.flow(Number.isFinite(opts.phase) ? opts.phase : 0, open);
  if (pattern.text) return textStrokes(opts.text ?? DEFAULT_TEXT);
  if (pattern.frames) {
    const n = pattern.frames.length;
    return n ? pattern.frames[(((opts.frame | 0) % n) + n) % n] : [];
  }
  return pattern.flow && Number.isFinite(opts.phase) ? pattern.flow(opts.phase) : pattern.strokes;
}

/**
 * Draw a pattern into a thumbnail canvas. Beams and sheets are drawn the way
 * they look in the air — light fanning out of the projector — because their
 * flat picture (a row of dots, one line) says nothing. Everything else shows
 * its picture: a soft glow, then a crisp core, so it reads as a laser rather
 * than a line drawing. Imported patterns show their own colours (first frame).
 * phase: a moment of a moving pattern (the library plays it on hover).
 */
export function drawPatternThumb(c, pat, { color = [0.37, 0.88, 0.67], phase = null, text = DEFAULT_TEXT } = {}) {
  const ctx = c.getContext('2d');
  const w = c.width, h = c.height;
  ctx.globalCompositeOperation = 'source-over';
  ctx.fillStyle = '#050608';
  ctx.fillRect(0, 0, w, h);
  if (!pat) return;
  const strokes = patternStrokes(pat, { frame: 0, phase, text });
  const rgb = (r, g, b, a) => `rgba(${(r * 255) | 0},${(g * 255) | 0},${(b * 255) | 0},${a})`;
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.globalCompositeOperation = 'lighter';
  if (pat.group === 'beams') { aerialThumb(ctx, w, h, strokes, (a) => rgb(...color, a)); ctx.restore(); return; }
  if (pat.group === 'rays') { frontThumb(ctx, w, h, strokes, (a) => rgb(...color, a)); ctx.restore(); return; }
  const s = Math.min(w, h) * 0.42;
  ctx.translate(w / 2, h / 2);
  for (const [width, alpha] of [[6, 0.18], [2.2, 1]]) {
    ctx.lineWidth = width;
    for (const stroke of strokes) {
      const a = alpha * (stroke.w ?? 1);
      if (a <= 0.01) continue;
      if (stroke.length === 1) {
        const [x, y] = stroke[0];
        ctx.fillStyle = rgb(...color, a);
        ctx.beginPath(); ctx.arc(x * s, -y * s, width * 0.9, 0, TAU); ctx.fill();
        continue;
      }
      if (!pat.colored) {
        ctx.strokeStyle = rgb(...color, a);
        ctx.beginPath();
        stroke.forEach(([x, y], i) => (i ? ctx.lineTo(x * s, -y * s) : ctx.moveTo(x * s, -y * s)));
        ctx.stroke();
        continue;
      }
      for (let i = 1; i < stroke.length; i++) {
        const p = stroke[i - 1], q = stroke[i];
        ctx.strokeStyle = rgb(q[2] ?? 1, q[3] ?? 1, q[4] ?? 1, a);
        ctx.beginPath(); ctx.moveTo(p[0] * s, -p[1] * s); ctx.lineTo(q[0] * s, -q[1] * s); ctx.stroke();
      }
    }
  }
  ctx.restore();
}

/** The projector in the middle, its beams coming at you: from there to the edge of the picture. */
function frontThumb(ctx, w, h, strokes, col) {
  const cx = w / 2, cy = h / 2, far = Math.hypot(w, h);
  for (const s of strokes) {
    const a = s.w ?? 1, d = Math.hypot(...s[0]) || 1, x = cx + (s[0][0] / d) * far, y = cy - (s[0][1] / d) * far;
    if (a <= 0.01) continue;
    if (s.length > 1) { // a sheet: the wedge it fills
      ctx.globalAlpha = a * 0.5; ctx.fillStyle = col(0.8);
      ctx.beginPath(); ctx.moveTo(cx, cy); for (const p of s) ctx.lineTo(cx + p[0] * far, cy - p[1] * far); ctx.closePath(); ctx.fill();
      continue;
    }
    ctx.globalAlpha = a;
    for (const [width, alpha] of [[5, 0.16], [1.8, 0.9]]) { ctx.lineWidth = width; ctx.strokeStyle = col(alpha); ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(x, y); ctx.stroke(); }
  }
  ctx.globalAlpha = 1;
  const glow = ctx.createRadialGradient(cx, cy, 0, cx, cy, h * 0.3);
  glow.addColorStop(0, col(0.9)); glow.addColorStop(0.25, col(0.3)); glow.addColorStop(1, col(0));
  ctx.fillStyle = glow; ctx.beginPath(); ctx.arc(cx, cy, h * 0.3, 0, TAU); ctx.fill();
}

/** Light leaving a projector at the top, landing in front of you. */
function aerialThumb(ctx, w, h, strokes, col) {
  const ox = w / 2, oy = h * 0.1;
  const X = (x) => w / 2 + x * w * 0.43, Y = (y) => h * 0.63 - y * h * 0.27;
  const glow = ctx.createRadialGradient(ox, oy, 0, ox, oy, h);
  glow.addColorStop(0, col(0.55)); glow.addColorStop(1, col(0.1));
  for (const s of strokes) {
    const a = s.w ?? 1;
    if (a <= 0.01) continue;
    ctx.globalAlpha = a;
    if (s.length === 1) {
      const x = X(s[0][0]), y = Y(s[0][1]);
      for (const [width, alpha] of [[7, 0.16], [2.4, 0.9]]) { ctx.lineWidth = width; ctx.strokeStyle = col(alpha); ctx.beginPath(); ctx.moveTo(ox, oy); ctx.lineTo(x, y); ctx.stroke(); }
      ctx.fillStyle = col(1); ctx.beginPath(); ctx.arc(x, y, 3.2, 0, TAU); ctx.fill();
      continue;
    }
    ctx.fillStyle = glow;
    ctx.beginPath(); ctx.moveTo(ox, oy);
    for (const [x, y] of s) ctx.lineTo(X(x), Y(y));
    ctx.closePath(); ctx.globalAlpha = a * 0.5; ctx.fill(); ctx.globalAlpha = a;
    for (const [width, alpha] of [[6, 0.18], [2.2, 1]]) {
      ctx.lineWidth = width; ctx.strokeStyle = col(alpha);
      ctx.beginPath(); s.forEach(([x, y], i) => (i ? ctx.lineTo(X(x), Y(y)) : ctx.moveTo(X(x), Y(y)))); ctx.stroke();
    }
  }
  ctx.globalAlpha = 1;
  ctx.fillStyle = col(1); ctx.beginPath(); ctx.arc(ox, oy, 3, 0, TAU); ctx.fill();
}
