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
//   - built-in, rays     `opens: true` — made for standing in front of the
//     and figures:        lasers. From there a beam shows where it points, not
//                         how far out (that is what it draws on the wall), so
//                         these don't grow with Size: they open (flow(u, open)).
//                         `runs`: light on its way along a path; standing still
//                         (Flow off: u is null) Size says how far it has come
//   `part(i)` says which strokes go together: they get the same colour of a mix.
//   `tail(i)`: whether stroke i leaves a trail (in a file, only the last one does).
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

// ---- rays: beams that open around the middle like a flower (see `opens` at the top).
// Which way they point is all you see from the front; how far out is what they draw on
// the wall behind you, and there it had better not be the same circle every time.
const OUT = 0.9;                  // how far from the middle they point at most
const DEG = Math.PI / 180;
// outlines to land on: the direction, from straight up -> how far out
const ring = () => OUT;
const polygonal = (sides, near) => (a) => { const w = TAU / sides, d = a - Math.round(a / w) * w; return Math.min(OUT, near / Math.cos(d)); }; // (a flat side on top)
const oval = (wide, high) => (a) => (wide * high) / Math.hypot(high * Math.sin(a), wide * Math.cos(a));
const twoRows = (near) => (a) => Math.min(OUT, near / Math.max(0.01, Math.abs(Math.cos(a))));
/** count beams; where(i, u, open, stroke) -> the direction beam i points in, from straight up to the right; reach(direction, i) -> how far out. */
function rays(count, where, reach = ring) {
  const st = beams(reuse(count));
  return (u, open = 1) => {
    st.forEach((s, i) => { const a = where(i, u, open, s), r = reach(a, i); s[0][0] = Math.sin(a) * r; s[0][1] = Math.cos(a) * r; });
    return st;
  };
}
/** Opens and closes with the flow: all the way at 0, a third of it half a cycle later. */
const bloom = (u) => 0.67 + 0.33 * Math.cos(TAU * u);
/**
 * `arms` bundles of `n` beams around the middle. Shut (Size 0) each is one line, at
 * Size 2 they have opened so far that all the beams stand evenly around: a star.
 */
const arms = (count, n, reach = ring, full = (TAU / count) * ((n - 1) / n)) => rays(count * n, (i, u, open) => {
  const across = n > 1 ? (i % n) / (n - 1) - 0.5 : 0; // −0.5 .. 0.5, over the bundle
  return (Math.floor(i / n) / count) * TAU + across * full * Math.min(1, (open * bloom(u)) / 2);
}, reach);
const archFlow = arms(1, 9, oval(0.68, 0.88), 180 * DEG);
// two bundles that part to the left and the right (on the wall: a bird)
const wingsFlow = rays(10, (i, u, open) => { const o = open * bloom(u); return (i < 5 ? -1 : 1) * (55 * DEG * o + ((i % 5) / 4 - 0.5) * 34 * DEG * o); }, (a, i) => 0.48 + 0.42 * ((i % 5) / 4));
// 8 pairs whose halves keep swapping places: they weave through each other, one half on an outer ring, the other on an inner one
const starFlow = rays(16, (i, u, open) => (Math.floor(i / 2) / 8) * TAU + ((i % 2) - 0.5) * (TAU / 16) * Math.min(1.6, open) * Math.cos(TAU * u), (a, i) => (i % 2 ? 0.56 : OUT));
// pairs that rise in the middle and fall to both sides, one after the other
const fountainFlow = rays(16, (i, u, open, s) => {
  const q = frac(u + (i >> 2) / 4), side = i & 1 ? 1 : -1, o = 1 - (1 - q) ** 2.2;
  s.w = edgeFade(q, 0.12);
  return side * (4 + 84 * o * Math.min(2, open) + (i & 2 ? 7 * o : 0)) * DEG;
}, (a) => 0.42 + 0.48 * Math.abs(Math.cos(a * 0.8 - 0.5 * Math.sign(a))));
// filled with light instead of single beams: one wide wedge; four blades of a windmill
const blades = (count, full, reach, n = 24) => {
  const st = reuseStrokes(count, n + 1);
  return (u, open = 1) => {
    const wide = full * Math.min(1, (open * bloom(u)) / 2);
    st.forEach((s, k) => { for (let i = 0; i <= n; i++) { const a = (k / count) * TAU + (i / n - 0.5) * wide, r = reach(a, i / n); s[i][0] = Math.sin(a) * r; s[i][1] = Math.cos(a) * r; } });
    return st;
  };
};
// a light that runs round: bright in front, with a tail (Size: how long)
const chaseFlow = rays(16, (i, u, open, s) => { const behind = frac(u - i / 16); s.w = Math.max(0, 1 - behind / (0.12 + 0.3 * open)) ** 1.6; return (i / 16) * TAU; });
// a cloud of beams, no two the same way apart, that light up one here, one there (Size: how many at once)
const twinkleFlow = rays(26, (i, u, open, s) => { const v = 0.5 + 0.5 * Math.sin(TAU * (u + frac(Math.sin(i * 12.9898) * 43758.5453))); s.w = v ** (2.4 / (0.4 + open)); return (i * 0.61803 + 0.045 * Math.sin(i * 7.3)) * TAU; }, (a, i) => 0.24 + 0.66 * Math.sqrt(frac(i * 0.75488 + 0.31)));

// ---- figures: beams that draw something on the wall, and move along it.
// Where they are on their way they follow a leader, each a little later than the one
// before it. So a streak begins as a point, strings out while it is fast, and gathers
// in a point again where it lands. (Measured in the reference show: DESIGN_DECISIONS.)
const once = (o) => Math.min(1, Math.max(0, o));
const softly = (q) => 0.5 - 0.5 * Math.cos(Math.PI * once(q));
/** A figure of single beams, and lines along them. at(i, u, open, point, stroke) puts point i of all of them where it belongs. */
const lineAndBeads = (n, lines = 1) => [...Array.from({ length: lines }, () => reuse(n)), ...beams(reuse(n * lines))];
/** The arch: −1 at the foot on the left, 0 on top, 1 at the foot on the right. */
const onArch = (s, p) => { p[0] = 0.72 * s; p[1] = 0.8 - 1.32 * s * s; };
// grows from the top down to both feet, a line of light with beams along it
const bowFlow = (() => {
  const N = 13, st = lineAndBeads(N);
  return (u, open = 1) => { const wide = once(open * bloom(u)); for (let i = 0; i < N; i++) { const s = ((2 * i) / (N - 1) - 1) * wide; onArch(s, st[0][i]); onArch(s, st[1 + i][0]); } return st; };
})();
// runs over the arch from one foot to the other; with Flow back and forth
const swooshFlow = (() => {
  const N = 8, LAG = 0.055, st = lineAndBeads(N);
  return (u, open = 1) => {
    for (let i = 0; i < N; i++) {
      const s = u == null ? 2 * softly((open / 2) * (1 + LAG * (N - 1)) - i * LAG) - 1 : -Math.cos(TAU * (u - i * 0.03)) * once(open);
      onArch(s, st[0][i]); onArch(s, st[1 + i][0]);
    }
    return st;
  };
})();
// two that part on top, run down both sides and meet at the bottom
const runnersFlow = (() => {
  const N = 4, LAG = 0.05, st = lineAndBeads(N, 2);
  return (u, open = 1) => {
    for (let k = 0; k < 2; k++) for (let i = 0; i < N; i++) {
      const q = u == null ? softly((open / 2) * (1 + LAG * (N - 1)) - i * LAG) : softly(1 - Math.abs(1 - 2 * frac(u - i * 0.025))) * once(open), a = (k ? 1 : -1) * Math.PI * q;
      for (const p of [st[k][i], st[2 + k * N + i][0]]) { p[0] = 0.78 * Math.sin(a) * (0.72 + 0.34 * Math.cos(a)); p[1] = 0.84 * Math.cos(a); } // (a shield, not one more circle)
    }
    return st;
  };
})();
// four chains of beams that climb and lean towards each other on top, two and two
const columnsFlow = (() => {
  const X = [-0.64, -0.2, 0.2, 0.64], N = 5, st = beams(reuse(X.length * N));
  return (u, open = 1) => {
    st.forEach((s, i) => {
      const x = X[Math.floor(i / N)], c = Math.sign(x) * 0.42, v = frac(u + (i % N) / N), lean = softly((v - 0.55) / 0.45) * 0.8;
      s[0][0] = c + (x - c) * (1 - lean); s[0][1] = -0.72 + 1.5 * v * once(open); s.w = edgeFade(v, 0.1);
    });
    return st;
  };
})();
const rowFlow = (() => { const N = 9, st = beams(reuse(N)); return (u, open = 1) => { const h = 0.74 * once(open * bloom(u)); st.forEach(([p], i) => { p[0] = -h + (2 * h * i) / (N - 1); p[1] = 0.52; }); return st; }; })();
// five little rings in a circle, each turning
const smallRingsFlow = (() => {
  const st = beams(reuse(30));
  return (u, open = 1) => { const r = 0.2 * Math.min(1.25, open); st.forEach(([p], i) => { const a = (Math.floor(i / 6) / 5) * TAU, b = ((i % 6) / 6) * TAU + TAU * u; p[0] = 0.6 * Math.sin(a) + r * Math.sin(b); p[1] = 0.6 * Math.cos(a) + r * Math.cos(b); }); return st; };
})();
// beams that go round in little circles while they go round the big one (with a Trail: a coil)
const loopsFlow = (() => {
  const st = beams(reuse(8));
  return (u, open = 1) => { const r = 0.24 * Math.min(1.2, open); st.forEach(([p], i) => { const a = (i / 8 + u / 8) * TAU, b = TAU * (u + i / 4); p[0] = 0.6 * Math.sin(a) + r * Math.sin(b); p[1] = 0.6 * Math.cos(a) + r * Math.cos(b); }); return st; };
})();
// two arcs that cross above and below, with beams along them
const eyeFlow = (() => {
  const n = 28, B = 7, st = [...reuseStrokes(2, n + 1), ...beams(reuse(2 * B))], R = 0.72, C = 0.22, FAR = 80 * DEG;
  const put = (p, side, b) => { p[0] = side * (R * Math.cos(b) - C); p[1] = R * Math.sin(b); };
  return (u, open = 1) => {
    const far = FAR * once(open * bloom(u));
    for (let k = 0; k < 2; k++) {
      for (let i = 0; i <= n; i++) put(st[k][i], k ? 1 : -1, ((2 * i) / n - 1) * far);
      for (let i = 0; i < B; i++) put(st[2 + k * B + i][0], k ? 1 : -1, ((2 * i) / (B - 1) - 1) * far);
    }
    return st;
  };
})();
// two ellipses side by side, in pieces that run round against each other
const ellipsesFlow = (() => {
  const n = 9, PIECES = 5, st = reuseStrokes(PIECES * 2, n + 1);
  return (u, open = 1) => {
    const part = Math.max(0.02, 0.74 * Math.min(1.35, open));
    st.forEach((s, k) => { const side = k < PIECES ? -1 : 1; for (let i = 0; i <= n; i++) { const a = (((k % PIECES) + (i / n) * part) / PIECES + (u * side) / 4) * TAU; s[i][0] = side * 0.2 + 0.62 * Math.cos(a); s[i][1] = 0.46 * Math.sin(a); } });
    return st;
  };
})();
// four lines that grow from the middle of each side, a beam at every end
const frameFlow = (() => {
  const st = [...reuseStrokes(4, 2), ...beams(reuse(8))], H = 0.56;
  return (u, open = 1) => {
    const h = H * Math.min(1.4, open * bloom(u));
    for (let k = 0; k < 4; k++) for (let e = 0; e < 2; e++) {
      const along = e ? h : -h, off = k < 2 ? H : -H;
      for (const p of [st[k][e], st[4 + k * 2 + e][0]]) { p[0] = k % 2 ? off : along; p[1] = k % 2 ? along : off; }
    }
    return st;
  };
})();
// beams that follow each other round a curve that slowly turns over
const carouselFlow = (() => {
  const N = 12, st = beams(reuse(N));
  return (u, open = 1) => { st.forEach(([p], i) => { const a = TAU * u - (i / N) * TAU * once(open), tilt = (TAU * u) / 5; p[0] = 0.78 * Math.sin(a); p[1] = 0.46 * Math.cos(a + tilt) + 0.3 * Math.cos(2 * a); }); return st; };
})();
const helixFlow = (() => { const N = 9, st = beams(reuse(N * 2)); return (u, open = 1) => { st.forEach(([p], i) => { const y = ((i % N) / (N - 1)) * 2 - 1, side = i < N ? 1 : -1; p[0] = side * 0.4 * Math.min(1.6, open) * Math.sin(TAU * u + y * 3.4); p[1] = 0.78 * y; }); return st; }; })();
// beams that follow each other along a lying eight
const infinityFlow = (() => { const N = 9, st = beams(reuse(N)); return (u, open = 1) => { st.forEach(([p], i) => { const a = TAU * u + 0.6 - i * 0.17 * Math.min(1.6, open); p[0] = 0.84 * Math.sin(a); p[1] = 0.46 * Math.sin(2 * a); }); return st; }; })();
const crossesFlow = (() => {
  const st = beams(reuse(20));
  return (u, open = 1) => {
    const r = 0.24 * Math.min(1.3, open * bloom(u));
    st.forEach(([p], i) => { const k = Math.floor(i / 5), e = i % 5, a = (e / 4) * TAU; p[0] = (k % 2 ? 0.5 : -0.5) + (e < 4 ? r * Math.sin(a) : 0); p[1] = (k < 2 ? 0.46 : -0.46) + (e < 4 ? r * Math.cos(a) : 0); });
    return st;
  };
})();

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
  { key: 'figures', label: 'Figures of beams' },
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
  { key: 'wings', group: 'rays', label: 'Wings', rate: 0.5, opens: true, flow: wingsFlow, part: (i) => i % 5 },
  { key: 'hourglass', group: 'rays', label: 'Hourglass', rate: 0.5, opens: true, flow: arms(2, 8, twoRows(0.5)), part: (i) => i >> 3 },
  { key: 'propeller', group: 'rays', label: 'Propeller', rate: 0.5, opens: true, flow: arms(3, 5, polygonal(3, 0.45)), part: (i) => Math.floor(i / 5) },
  { key: 'clover', group: 'rays', label: 'Clover', rate: 0.5, opens: true, flow: arms(4, 4, polygonal(4, 0.62)), part: (i) => i >> 2 },
  { key: 'beam-star', group: 'rays', label: 'Beam star', rate: 0.25, opens: true, flow: starFlow },
  { key: 'wedge', group: 'rays', label: 'Wedge of light', rate: 0.5, opens: true, flow: blades(1, 200 * DEG, oval(0.68, 0.88), 40) },
  { key: 'windmill', group: 'rays', label: 'Windmill', rate: 0.5, opens: true, flow: blades(4, 80 * DEG, (a, q) => OUT - 0.42 * q) },
  { key: 'fountain', group: 'rays', label: 'Fountain', rate: 0.5, opens: true, flow: fountainFlow, part: (i) => i >> 2 },
  { key: 'chase', group: 'rays', label: 'Chase', opens: true, flow: chaseFlow },
  { key: 'twinkle', group: 'rays', label: 'Twinkle', opens: true, flow: twinkleFlow },

  // Figures — beams that draw something on the wall and move along it
  { key: 'bow', group: 'figures', label: 'Bow of light', rate: 0.5, opens: true, flow: bowFlow, part: (i) => (i ? i - 1 : 0), tail: (i) => i === 0 },
  { key: 'swoosh', group: 'figures', label: 'Swoosh', rate: 1, opens: true, runs: true, look: 0.2, flow: swooshFlow, part: (i) => (i ? i - 1 : 0), tail: (i) => i === 8 },
  { key: 'runners', group: 'figures', label: 'Two runners', rate: 0.5, opens: true, runs: true, look: 0.17, flow: runnersFlow, part: (i) => (i < 2 ? 0 : (i - 2) % 4), tail: (i) => i === 5 || i === 9 },
  { key: 'columns', group: 'figures', label: 'Columns', rate: 0.5, opens: true, flow: columnsFlow, part: (i) => (i % 5) + (Math.floor(i / 5) % 3 ? 1 : 0) },
  { key: 'beam-row', group: 'figures', label: 'Row of beams', rate: 0.5, opens: true, flow: rowFlow },
  { key: 'small-rings', group: 'figures', label: 'Small rings', rate: 0.5, opens: true, flow: smallRingsFlow, part: (i) => Math.floor(i / 6) },
  { key: 'loops', group: 'figures', label: 'Loops', rate: 0.5, opens: true, flow: loopsFlow },
  { key: 'eye', group: 'figures', label: 'Eye', rate: 0.5, opens: true, flow: eyeFlow, part: (i) => (i < 2 ? i : (i - 2) % 7), tail: (i) => i < 2 },
  { key: 'ellipses', group: 'figures', label: 'Two ellipses', rate: 0.5, opens: true, flow: ellipsesFlow, part: (i) => Math.floor(i / 5) },
  { key: 'frame', group: 'figures', label: 'Frame', rate: 0.5, opens: true, flow: frameFlow, part: (i) => (i < 4 ? i : (i - 4) >> 1), tail: (i) => i < 4 },
  { key: 'crosses', group: 'figures', label: 'Four crosses', rate: 0.5, opens: true, flow: crossesFlow, part: (i) => [0, 1, 1, 0][Math.floor(i / 5)] },
  { key: 'carousel', group: 'figures', label: 'Carousel', rate: 0.25, opens: true, flow: carouselFlow },
  { key: 'helix', group: 'figures', label: 'Helix', rate: 0.5, opens: true, flow: helixFlow, part: (i) => Math.floor(i / 9) },
  { key: 'infinity', group: 'figures', label: 'Lying eight', rate: 0.5, opens: true, flow: infinityFlow },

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
  if (pattern.opens) return pattern.flow(Number.isFinite(opts.phase) ? opts.phase : pattern.runs ? null : 0, open);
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
 * flat picture (a row of dots, one line) says nothing; rays and figures as they
 * come at you, with what they draw on the wall. Everything else shows
 * its picture: a soft glow, then a crisp core, so it reads as a laser rather
 * than a line drawing. Imported patterns show their own colours (first frame).
 * colors: several at once, dealt out as in the show. phase: a moment of a moving
 * pattern (the library plays it on hover).
 */
export function drawPatternThumb(c, pat, { color = [0.37, 0.88, 0.67], colors = null, phase = null, text = DEFAULT_TEXT } = {}) {
  const ctx = c.getContext('2d');
  const w = c.width, h = c.height;
  ctx.globalCompositeOperation = 'source-over';
  ctx.fillStyle = '#050608';
  ctx.fillRect(0, 0, w, h);
  if (!pat) return;
  const strokes = patternStrokes(pat, { frame: 0, phase: phase ?? pat.look ?? null, text });
  const rgb = (r, g, b, a) => `rgba(${(r * 255) | 0},${(g * 255) | 0},${(b * 255) | 0},${a})`;
  const col = (a, i = 0) => rgb(...(colors?.length ? colors[(pat.part ? pat.part(i) : i) % colors.length] : color), a);
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.globalCompositeOperation = 'lighter';
  if (pat.group === 'beams') { aerialThumb(ctx, w, h, strokes, col); ctx.restore(); return; }
  if (pat.opens) { frontThumb(ctx, w, h, strokes, col); ctx.restore(); return; }
  const s = Math.min(w, h) * 0.42;
  ctx.translate(w / 2, h / 2);
  for (const [width, alpha] of [[6, 0.18], [2.2, 1]]) {
    ctx.lineWidth = width;
    strokes.forEach((stroke, k) => {
      const a = alpha * (stroke.w ?? 1);
      if (a <= 0.01) return;
      if (stroke.length === 1) {
        const [x, y] = stroke[0];
        ctx.fillStyle = col(a, k);
        ctx.beginPath(); ctx.arc(x * s, -y * s, width * 0.9, 0, TAU); ctx.fill();
        return;
      }
      if (!pat.colored) {
        ctx.strokeStyle = col(a, k);
        ctx.beginPath();
        stroke.forEach(([x, y], i) => (i ? ctx.lineTo(x * s, -y * s) : ctx.moveTo(x * s, -y * s)));
        ctx.stroke();
        return;
      }
      for (let i = 1; i < stroke.length; i++) {
        const p = stroke[i - 1], q = stroke[i];
        ctx.strokeStyle = rgb(q[2] ?? 1, q[3] ?? 1, q[4] ?? 1, a);
        ctx.beginPath(); ctx.moveTo(p[0] * s, -p[1] * s); ctx.lineTo(q[0] * s, -q[1] * s); ctx.stroke();
      }
    });
  }
  ctx.restore();
}

/** The projector in the middle, its beams coming at you, and the figure they draw on the wall. */
function frontThumb(ctx, w, h, strokes, col) {
  const cx = w / 2, cy = h / 2, wall = h * 0.52, far = Math.hypot(w, h);
  strokes.forEach((s, i) => {
    const a = s.w ?? 1;
    if (a <= 0.01) return;
    if (s.length > 1) { // a line: the sheet it fills, and itself
      ctx.globalAlpha = a; ctx.fillStyle = col(0.2, i);
      ctx.beginPath(); ctx.moveTo(cx, cy); for (const p of s) ctx.lineTo(cx + p[0] * far, cy - p[1] * far); ctx.closePath(); ctx.fill();
      ctx.lineWidth = 2; ctx.strokeStyle = col(1, i);
      ctx.beginPath(); s.forEach(([x, y], k) => (k ? ctx.lineTo(cx + x * wall, cy - y * wall) : ctx.moveTo(cx + x * wall, cy - y * wall))); ctx.stroke();
      return;
    }
    const d = Math.hypot(...s[0]) || 1, x = cx + s[0][0] * wall, y = cy - s[0][1] * wall;
    ctx.globalAlpha = a; ctx.lineWidth = 1.2; ctx.strokeStyle = col(0.38, i);
    ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx + (s[0][0] / d) * far, cy - (s[0][1] / d) * far); ctx.stroke();
    for (const [r, alpha] of [[4.2, 0.22], [2, 1]]) { ctx.fillStyle = col(alpha, i); ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill(); }
  });
  ctx.globalAlpha = 1;
}

/** Light leaving a projector at the top, landing in front of you. */
function aerialThumb(ctx, w, h, strokes, col) {
  const ox = w / 2, oy = h * 0.1;
  const X = (x) => w / 2 + x * w * 0.43, Y = (y) => h * 0.63 - y * h * 0.27;
  strokes.forEach((s, k) => {
    const a = s.w ?? 1;
    if (a <= 0.01) return;
    ctx.globalAlpha = a;
    if (s.length === 1) {
      const x = X(s[0][0]), y = Y(s[0][1]);
      for (const [width, alpha] of [[7, 0.16], [2.4, 0.9]]) { ctx.lineWidth = width; ctx.strokeStyle = col(alpha, k); ctx.beginPath(); ctx.moveTo(ox, oy); ctx.lineTo(x, y); ctx.stroke(); }
      ctx.fillStyle = col(1, k); ctx.beginPath(); ctx.arc(x, y, 3.2, 0, TAU); ctx.fill();
      return;
    }
    const glow = ctx.createRadialGradient(ox, oy, 0, ox, oy, h);
    glow.addColorStop(0, col(0.55, k)); glow.addColorStop(1, col(0.1, k));
    ctx.fillStyle = glow;
    ctx.beginPath(); ctx.moveTo(ox, oy);
    for (const [x, y] of s) ctx.lineTo(X(x), Y(y));
    ctx.closePath(); ctx.globalAlpha = a * 0.5; ctx.fill(); ctx.globalAlpha = a;
    for (const [width, alpha] of [[6, 0.18], [2.2, 1]]) {
      ctx.lineWidth = width; ctx.strokeStyle = col(alpha, k);
      ctx.beginPath(); s.forEach(([x, y], i) => (i ? ctx.lineTo(X(x), Y(y)) : ctx.moveTo(X(x), Y(y)))); ctx.stroke();
    }
  });
  ctx.globalAlpha = 1;
  ctx.fillStyle = col(1); ctx.beginPath(); ctx.arc(ox, oy, 3, 0, TAU); ctx.fill();
}
