// What laser light looks like in a hazy room. Four materials, shared by every
// projector (LaserRig builds the meshes):
//
//   sheets — a line the scanner draws is a thin plane of light in the air. Like
//            a real one it is faint when you look through it and blazing when
//            you look along its edge, gets thinner further out, is far
//            brighter when it comes towards you than from behind the projector
//            (haze scatters light forwards), and shows the smoke drifting by.
//   beams  — a point that stands still is one solid ray.
//   traces — where the light lands on the walls, floor and ceiling: a sharp
//            bright line. (The room stops the light, so beams end where they
//            would in the venue.)
//   spots  — where a beam lands, and the glare in the projector's own lens.
//   aura   — the haze around a projector that is hard at work glows in its colour:
//            light bounces from drop to drop there. It is what a dark room fills with.
//
// No raymarching: every piece is one triangle or quad, placed on the GPU from
// a few numbers per piece (laser/frame.js), so the cost is the pixels it
// covers. Colours go into an HDR buffer; bloom and tone mapping do the rest.

import * as THREE from 'three';
import { hazeUniform, roomUniform } from './beam.js';
import { SPAN, THROW } from '../laser/frame.js';

/** A block of random values that tiles; smoothed when read, it is the smoke's texture. */
function smokeTexture(n = 32) {
  const data = new Uint8Array(n * n * n);
  let s = 1234567;
  for (let i = 0; i < data.length; i++) { s = (Math.imul(s, 1103515245) + 12345) & 0x7fffffff; data[i] = s >> 16; }
  const t = new THREE.Data3DTexture(data, n, n, n);
  t.format = THREE.RedFormat;
  t.minFilter = t.magFilter = THREE.LinearFilter;
  t.wrapS = t.wrapT = t.wrapR = THREE.RepeatWrapping;
  t.unpackAlignment = 1;
  t.needsUpdate = true;
  return t;
}

/** Shared by every laser: the haze, the clock the smoke drifts on, the room, the view. */
const env = {
  uSmoke: { value: smokeTexture() },
  uHaze: hazeUniform,
  uTime: { value: 0 },
  uRoom: roomUniform,                             // width, depth, height
  uWall: { value: 1e6 },                          // a wall across the room that stops the light (viz/Views.js "Wall")
  uPx: { value: 0.001 },                          // metres one screen pixel covers, one metre away
};

/** The room changed size: the light (lasers and beams alike) lands somewhere else. */
export function setLaserRoom(w, d, h) { env.uRoom.value.set(w, d, h); }
/** …and at a wall that stands across it at z, or not (null). */
export function setLaserWall(z) { env.uWall.value = z ?? 1e6; }

/** Once a frame, before drawing. heightPx: the 3D view's height in device pixels. */
export function updateLaserLight(dt, camera, heightPx) {
  env.uTime.value = (env.uTime.value + dt) % 3600;
  env.uPx.value = (2 * Math.tan((camera.fov * Math.PI) / 360)) / Math.max(1, heightPx);
}

// ------------------------------------------------------------------- GLSL
const COMMON = /* glsl */ `
  uniform vec3 uRoom;
  uniform float uWall;
  uniform float uPx;
  #define SPAN ${SPAN.toFixed(3)}
  #define THROW ${THROW.toFixed(3)}
  // a point of the frame -> the direction its light leaves in (world space)
  vec3 rayOf(vec2 g) { return normalize(mat3(modelMatrix) * vec3(g * SPAN, THROW)); }
  // how far light from o runs in direction d before a wall, the floor or the ceiling stops it
  float throwOf(vec3 o, vec3 d) {
    vec3 lo = vec3(-0.5 * uRoom.x, 0.0, -0.5 * uRoom.y), hi = vec3(0.5 * uRoom.x, uRoom.z, min(0.5 * uRoom.y, uWall));
    if (any(lessThan(o, lo - 0.02)) || any(greaterThan(o, hi + 0.02))) return 24.0; // a projector outside the room
    vec3 dd = mix(d, vec3(1e-5), vec3(lessThan(abs(d), vec3(1e-5))));
    vec3 t = max((lo - o) / dd, (hi - o) / dd);
    return clamp(min(t.x, min(t.y, t.z)), 0.05, 80.0);
  }
  // The colour someone picked, as light: screen colours are gamma-coded (without
  // this every mixed colour comes out pale). Deep blues and reds get a little
  // more, because the eye sees them so much darker than green.
  vec3 lightOf(vec3 c) {
    vec3 l = pow(max(c, 0.0), vec3(2.2));
    float y = dot(l, vec3(0.2126, 0.7152, 0.0722));
    return l * clamp(pow(0.42 / max(y, 0.02), 0.3), 1.0, 1.7);
  }
  // the near walls aren't drawn (you look into the room through them): what lands there is fainter
  float seenOn(vec3 p) {
    vec3 lo = vec3(-0.5 * uRoom.x, 0.0, -0.5 * uRoom.y), hi = vec3(0.5 * uRoom.x, uRoom.z, 0.5 * uRoom.y);
    vec3 c = cameraPosition;
    bool away = (p.x > hi.x - 0.1 && c.x > hi.x) || (p.x < lo.x + 0.1 && c.x < lo.x)
             || (p.z > hi.z - 0.1 && c.z > hi.z) || (p.z < lo.z + 0.1 && c.z < lo.z)
             || (p.y > hi.y - 0.1 && c.y > hi.y);
    return away ? 0.3 : 1.0;
  }
`;

const AIR = /* glsl */ `
  uniform float uHaze;
  uniform float uTime;
  uniform mediump sampler3D uSmoke;
  float noise(vec3 x) {
    vec3 i = floor(x), f = fract(x);
    return texture(uSmoke, (i + f * f * (3.0 - 2.0 * f) + 0.5) / 32.0).r;
  }
  // drifting smoke: about 1 on average, thinner and thicker in slow wisps
  float smoke(vec3 p) {
    vec3 q = p * vec3(0.55, 0.8, 0.55) + vec3(uTime * 0.09, -uTime * 0.035, uTime * 0.06);
    float n = noise(q) * 0.62 + noise(q * 2.7 + 11.3) * 0.38;
    return 0.35 + 1.3 * n * n * 1.6;
  }
  // haze sends light on in roughly the direction it was going: bright towards you, dim from behind
  float scatter(float c) { return 0.42 + 0.33 / pow(1.23 - 0.96 * c, 1.5); }
  float dither(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
`;

const SHEET_VERT = /* glsl */ `
  attribute vec4 aSeg;
  attribute vec4 aTan;
  attribute vec4 aCol;
  varying vec3 vPos;
  varying vec3 vNorm;
  varying vec4 vCol;
  flat varying vec3 vFrom;
  ${COMMON}
  void main() {
    // (a tangent shorter than 1 says how much of the light shows in the air: laser/frame.js)
    // position.x: 0 = the projector, 1 = one end of the piece, 2 = the other
    vec3 o = modelMatrix[3].xyz;
    vec3 da = rayOf(aSeg.xy), db = rayOf(aSeg.zw);
    mat3 M = mat3(modelMatrix);
    vec3 na = normalize(cross(da, M * vec3(aTan.xy, 0.0)) + 1e-9), nb = normalize(cross(db, M * vec3(aTan.zw, 0.0)) + 1e-9);
    if (position.x < 0.5) { vPos = o; vNorm = na + nb; }
    else if (position.x < 1.5) { vPos = o + da * throwOf(o, da); vNorm = na; }
    else { vPos = o + db * throwOf(o, db); vNorm = nb; }
    vFrom = o;
    vCol = vec4(lightOf(aCol.rgb), aCol.a * min(1.0, length(aTan.xy)));
    gl_Position = projectionMatrix * viewMatrix * vec4(vPos, 1.0);
  }
`;

const SHEET_FRAG = /* glsl */ `
  varying vec3 vPos;
  varying vec3 vNorm;
  varying vec4 vCol;
  flat varying vec3 vFrom;
  ${AIR}
  void main() {
    vec3 toCam = cameraPosition - vPos;
    float cd = length(toCam);
    vec3 V = toCam / max(cd, 1e-4);
    vec3 ray = vPos - vFrom;
    float r = length(ray);
    vec3 L = ray / max(r, 1e-4);
    float edge = 1.0 / (abs(dot(normalize(vNorm), V)) + 0.085);    // looking along the sheet: more lit haze in line
    float spread = 1.0 / (0.55 + 0.17 * r);                        // the same light over a wider arc
    float near = smoothstep(0.05, 0.9, r) * smoothstep(0.2, 1.6, cd);
    float e = 0.075 * vCol.a * edge * spread * scatter(dot(L, V)) * smoke(vPos) * uHaze * 1.65 * near;
    e *= 0.96 + 0.08 * dither(gl_FragCoord.xy);
    gl_FragColor = vec4(vCol.rgb * e, 1.0);
  }
`;

const BEAM_VERT = /* glsl */ `
  attribute vec2 aDot;
  attribute vec4 aCol;
  varying vec3 vPos;
  varying vec4 vCol;
  varying float vX;
  flat varying vec3 vFrom;
  ${COMMON}
  void main() {
    // position.x: −1..1 across the beam, position.y: 0 = the projector, 1 = where it lands
    vec3 o = modelMatrix[3].xyz, d = rayOf(aDot);
    float len = throwOf(o, d) * position.y;
    vec3 p = o + d * len;
    vec3 V = cameraPosition - p;
    float cd = length(V);
    vec3 s = cross(d, V / max(cd, 1e-4));
    float sl = length(s);
    s = sl > 1e-4 ? s / sl : vec3(0.0);
    float w = 0.011 + 0.0011 * len;          // a pencil-thin beam that widens a little
    float wide = max(w, 1.15 * uPx * cd);    // never thinner than a pixel or so: it would break up
    vX = position.x * 3.0;
    vPos = p + s * vX * wide;
    vFrom = o;
    vCol = vec4(lightOf(aCol.rgb), aCol.a * mix(1.0, w / wide, 0.45));
    gl_Position = projectionMatrix * viewMatrix * vec4(vPos, 1.0);
  }
`;

const BEAM_FRAG = /* glsl */ `
  varying vec3 vPos;
  varying vec4 vCol;
  varying float vX;
  flat varying vec3 vFrom;
  ${AIR}
  void main() {
    vec3 toCam = cameraPosition - vPos;
    float cd = length(toCam);
    vec3 ray = vPos - vFrom;
    float r = length(ray);
    float core = exp(-vX * vX * 1.9), halo = exp(-abs(vX) * 1.7) * 0.16;
    float air = (0.8 + 0.2 * smoke(vPos)) * min(1.0, uHaze * 1.65);
    float near = mix(0.5, 1.0, smoothstep(0.0, 1.5, r)) * smoothstep(0.15, 1.2, cd); // (they all start in one spot)
    float e = 1.15 * vCol.a * scatter(dot(ray / max(r, 1e-4), toCam / max(cd, 1e-4))) * air * near * exp(-r * 0.022);
    e = e * (core + halo);
    e /= 1.0 + 0.3 * e;                                       // soft limit: laser light keeps its colour
    vec3 c = mix(vCol.rgb, vec3(1.0), 0.04 * core * core);    // only the hot middle pales a little
    gl_FragColor = vec4(c * e, 1.0);
  }
`;

const TRACE_VERT = /* glsl */ `
  attribute vec4 aSeg;
  attribute vec4 aCol;
  varying vec4 vCol;
  varying float vX;
  ${COMMON}
  void main() {
    // position.x: −1..1 across the line, position.y: which end
    vec3 o = modelMatrix[3].xyz, da = rayOf(aSeg.xy), db = rayOf(aSeg.zw);
    vec3 a = o + da * (throwOf(o, da) - 0.015), b = o + db * (throwOf(o, db) - 0.015);
    vec3 p = position.y < 0.5 ? a : b;
    vec3 V = cameraPosition - p;
    float cd = length(V);
    vec3 s = cross(b - a, V / max(cd, 1e-4));
    float sl = length(s);
    s = sl > 1e-6 ? s / sl : vec3(0.0);
    float w = 0.016, wide = max(w, 1.0 * uPx * cd);
    vX = position.x * 2.6;
    vCol = vec4(lightOf(aCol.rgb), aCol.a * mix(1.0, w / wide, 0.4) * seenOn(p));
    gl_Position = projectionMatrix * viewMatrix * vec4(p + s * vX * wide, 1.0);
  }
`;

const TRACE_FRAG = /* glsl */ `
  varying vec4 vCol;
  varying float vX;
  void main() {
    float core = exp(-vX * vX * 1.5);
    vec3 c = mix(vCol.rgb, vec3(1.0), 0.12 * core * core);
    gl_FragColor = vec4(c * vCol.a * 1.1 * core, 1.0);
  }
`;

const SPOT_VERT = /* glsl */ `
  attribute vec2 aDot;
  attribute vec4 aCol;
  varying vec4 vCol;
  varying vec2 vQ;
  ${COMMON}
  void main() {
    vec3 o = modelMatrix[3].xyz, d = rayOf(aDot);
    vec3 p = o + d * (throwOf(o, d) - 0.03);
    float cd = distance(cameraPosition, p);
    float r = max(0.05, 2.2 * uPx * cd) * 2.4;
    vQ = position.xy * 2.4;
    vCol = vec4(lightOf(aCol.rgb), aCol.a * seenOn(p));
    vec4 mv = viewMatrix * vec4(p, 1.0);
    mv.xy += position.xy * r;
    gl_Position = projectionMatrix * mv;
  }
`;

const LENS_VERT = /* glsl */ `
  uniform vec3 uColor;
  uniform float uLevel;
  varying vec4 vCol;
  varying vec2 vQ;
  void main() {
    // the lens: a small glow, a glare when you look towards the beams
    vec3 o = modelMatrix[3].xyz, ahead = normalize(mat3(modelMatrix) * vec3(0.0, 0.0, 1.0));
    vec3 V = normalize(cameraPosition - o);
    float into = smoothstep(0.55, 1.0, dot(V, ahead));
    vQ = position.xy * 2.4;
    vCol = vec4(uColor, uLevel * (0.5 + 1.5 * into));
    vec4 mv = viewMatrix * vec4(o + ahead * 0.06, 1.0);
    mv.xy += position.xy * min(0.2 + 0.28 * into, 0.03 * distance(cameraPosition, o)); // (from close by it is a point too, not a ball)
    gl_Position = projectionMatrix * mv;
  }
`;

const AURA_VERT = /* glsl */ `
  uniform float uWall;
  uniform float uGlow;
  uniform float uHaze;
  uniform vec3 uColor;
  varying vec3 vCol;
  varying vec2 vQ;
  void main() {
    vec3 o = modelMatrix[3].xyz;
    vQ = position.xy;
    vCol = uColor * uGlow * min(1.0, uHaze * 1.65);
    bool wall = uWall < 1.0e5; // (with a wall in front of the lasers it is the wall that glows)
    vec4 mv = viewMatrix * vec4(wall ? vec3(position.x * 3.4, o.y + position.y * 3.4, uWall - 0.05) : o, 1.0);
    if (!wall) mv.xy += position.xy * min(3.6, 0.8 * distance(cameraPosition, o)); // (never more than a good part of the picture)
    gl_Position = projectionMatrix * mv;
  }
`;

const AURA_FRAG = /* glsl */ `
  varying vec3 vCol;
  varying vec2 vQ;
  void main() {
    float e = max(0.0, 1.0 - length(vQ));
    float n = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))); // (a big dim glow would show bands)
    gl_FragColor = vec4(vCol * (0.085 * e * e * sqrt(e) + 0.02 * exp(-9.0 * (1.0 - e))) * (0.94 + 0.12 * n), 1.0);
  }
`;

const SPOT_FRAG = /* glsl */ `
  varying vec4 vCol;
  varying vec2 vQ;
  void main() {
    float d = dot(vQ, vQ);
    float core = exp(-d * 2.2), halo = exp(-sqrt(d) * 2.6) * 0.2;
    vec3 c = mix(vCol.rgb, vec3(1.0), 0.5 * core);
    float edge = smoothstep(5.76, 3.2, d);
    gl_FragColor = vec4(c * vCol.a * 1.5 * (core + halo) * edge, 1.0);
  }
`;

// ---------------------------------------------------------------- materials
const material = (vertexShader, fragmentShader, uniforms = env) => new THREE.ShaderMaterial({
  vertexShader, fragmentShader, uniforms, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
});

/** Shared by every projector: never dispose these with a fixture. */
export const LASER_MATERIALS = {
  sheet: material(SHEET_VERT, SHEET_FRAG),
  beam: material(BEAM_VERT, BEAM_FRAG),
  trace: material(TRACE_VERT, TRACE_FRAG),
  spot: material(SPOT_VERT, SPOT_FRAG),
};

/** Each projector has its own lens and aura (their colour and level are the picture's): [lens, aura], which share their uniforms. */
export function createLensMaterials() {
  const own = { uColor: { value: new THREE.Color(0, 0, 0) }, uLevel: { value: 0 }, uGlow: { value: 0 }, uHaze: hazeUniform, uWall: env.uWall };
  return [material(LENS_VERT, SPOT_FRAG, own), material(AURA_VERT, AURA_FRAG, own)];
}

// --------------------------------------------------------------- geometries
const corners = (list) => new THREE.BufferAttribute(new Float32Array(list), 3);
const QUAD = [-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 0, 0, 1, 1, 0, -1, 1, 0];       // x across, y along
const SQUARE = [-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, -1, 0, 1, 1, 0, -1, 1, 0];

/** One triangle per piece: projector, a, b. `buf`: the frame's pieces. */
export function sheetGeometry(buf) {
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', corners([0, 0, 0, 1, 0, 0, 2, 0, 0]));
  g.setAttribute('aSeg', new THREE.InterleavedBufferAttribute(buf, 4, 0));
  g.setAttribute('aTan', new THREE.InterleavedBufferAttribute(buf, 4, 4));
  g.setAttribute('aCol', new THREE.InterleavedBufferAttribute(buf, 4, 8));
  return g;
}

/** One camera-facing strip per piece, on the wall. */
export function traceGeometry(buf) {
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', corners(QUAD));
  g.setAttribute('aSeg', new THREE.InterleavedBufferAttribute(buf, 4, 0));
  g.setAttribute('aCol', new THREE.InterleavedBufferAttribute(buf, 4, 8));
  return g;
}

/** One camera-facing strip per beam. `buf`: the frame's dots. */
export function beamGeometry(buf) {
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', corners(QUAD));
  g.setAttribute('aDot', new THREE.InterleavedBufferAttribute(buf, 2, 0));
  g.setAttribute('aCol', new THREE.InterleavedBufferAttribute(buf, 4, 2));
  return g;
}

/** One camera-facing square per beam, where it lands. */
export function spotGeometry(buf) {
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', corners(SQUARE));
  g.setAttribute('aDot', new THREE.InterleavedBufferAttribute(buf, 2, 0));
  g.setAttribute('aCol', new THREE.InterleavedBufferAttribute(buf, 4, 2));
  return g;
}

/** The lens glow's square. */
export function lensGeometry() {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', corners(SQUARE));
  return g;
}
