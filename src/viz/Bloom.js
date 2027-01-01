// The glow around bright light. three's own bloom blurs a few very small
// copies of the picture, so a pin-sharp source — a laser's lens — gets a square
// halo. This one shrinks the picture step by step with a wide, soft filter and
// adds the steps back up the same way: round glows of every size, no flicker
// when a beam is thinner than a pixel, and fewer, cheaper passes.
// (The usual "dual filter" bloom; an ordinary three.js post-processing pass.)

import * as THREE from 'three';
import { Pass, FullScreenQuad } from 'three/addons/postprocessing/Pass.js';

const VERT = /* glsl */ `varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

// 13 taps in five overlapping boxes. On the first step each box is weighted
// down by its own brightness, so one blazing pixel can't dominate; what is
// darker than the threshold stays out (with a soft knee).
const DOWN = /* glsl */ `
  uniform sampler2D tMap; uniform vec2 uTexel; uniform float uFirst; uniform float uThreshold; uniform float uKnee;
  varying vec2 vUv;
  vec3 at(float x, float y) { return min(texture2D(tMap, vUv + uTexel * vec2(x, y)).rgb, vec3(24.0)); }
  float even(vec3 c) { return 1.0 / (1.0 + max(c.r, max(c.g, c.b))); }
  void main() {
    vec3 a = at(-2.0, 2.0), b = at(0.0, 2.0), c = at(2.0, 2.0), d = at(-2.0, 0.0), e = at(0.0, 0.0), f = at(2.0, 0.0);
    vec3 g = at(-2.0, -2.0), h = at(0.0, -2.0), i = at(2.0, -2.0), j = at(-1.0, 1.0), k = at(1.0, 1.0), l = at(-1.0, -1.0), m = at(1.0, -1.0);
    vec3 col;
    if (uFirst > 0.5) {
      vec3 b0 = (j + k + l + m) * 0.25, b1 = (a + b + d + e) * 0.25, b2 = (b + c + e + f) * 0.25, b3 = (d + e + g + h) * 0.25, b4 = (e + f + h + i) * 0.25;
      float w0 = 0.5 * even(b0), w1 = 0.125 * even(b1), w2 = 0.125 * even(b2), w3 = 0.125 * even(b3), w4 = 0.125 * even(b4);
      col = (b0 * w0 + b1 * w1 + b2 * w2 + b3 * w3 + b4 * w4) / (w0 + w1 + w2 + w3 + w4);
      float v = max(col.r, max(col.g, col.b));
      float s = clamp(v - uThreshold + uKnee, 0.0, 2.0 * uKnee);
      col *= max(s * s / (4.0 * uKnee + 1e-4), v - uThreshold) / max(v, 1e-4);
    } else col = (j + k + l + m) * 0.125 + (a + c + g + i) * 0.03125 + (b + d + f + h) * 0.0625 + e * 0.125;
    gl_FragColor = vec4(col, 1.0);
  }
`;

// a 3 × 3 tent
const UP = /* glsl */ `
  uniform sampler2D tMap; uniform vec2 uTexel; uniform float uGain;
  varying vec2 vUv;
  void main() {
    vec3 c = texture2D(tMap, vUv).rgb * 4.0;
    c += (texture2D(tMap, vUv + uTexel * vec2(-1, 0)).rgb + texture2D(tMap, vUv + uTexel * vec2(1, 0)).rgb + texture2D(tMap, vUv + uTexel * vec2(0, -1)).rgb + texture2D(tMap, vUv + uTexel * vec2(0, 1)).rgb) * 2.0;
    c += texture2D(tMap, vUv + uTexel * vec2(-1, -1)).rgb + texture2D(tMap, vUv + uTexel * vec2(1, -1)).rgb + texture2D(tMap, vUv + uTexel * vec2(-1, 1)).rgb + texture2D(tMap, vUv + uTexel * vec2(1, 1)).rgb;
    // a whisper of noise: big dark glows would show bands
    float n = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5;
    gl_FragColor = vec4(max(c * uGain / 16.0 * (1.0 + 0.05 * n), 0.0), 1.0);
  }
`;

const LEVELS = 6;

export class Bloom extends Pass {
  /** strength: how much glow is added; threshold: how bright light has to be to glow; spread: how far it reaches (0..1) */
  constructor({ strength = 0.7, threshold = 0.6, knee = 0.4, spread = 0.72 } = {}) {
    super();
    this.needsSwap = false; // the glow is added onto the picture in place
    this.strength = strength;
    this.spread = spread;
    this.targets = Array.from({ length: LEVELS }, () => new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false }));
    const mat = (fragmentShader, uniforms, extra) => new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader, uniforms, depthTest: false, depthWrite: false, ...extra });
    this.down = mat(DOWN, { tMap: { value: null }, uTexel: { value: new THREE.Vector2() }, uFirst: { value: 0 }, uThreshold: { value: threshold }, uKnee: { value: knee } });
    this.up = mat(UP, { tMap: { value: null }, uTexel: { value: new THREE.Vector2() }, uGain: { value: 1 } }, { blending: THREE.AdditiveBlending, transparent: true });
    this.quad = new FullScreenQuad(this.down);
  }

  setSize(w, h) {
    for (const t of this.targets) { w = Math.max(1, Math.round(w / 2)); h = Math.max(1, Math.round(h / 2)); t.setSize(w, h); }
  }

  render(renderer, writeBuffer, readBuffer) {
    const auto = renderer.autoClear;
    renderer.autoClear = false;
    let from = readBuffer;
    this.quad.material = this.down;
    this.targets.forEach((to, i) => {
      const u = this.down.uniforms;
      u.tMap.value = from.texture; u.uTexel.value.set(1 / from.width, 1 / from.height); u.uFirst.value = i ? 0 : 1;
      renderer.setRenderTarget(to);
      this.quad.render(renderer);
      from = to;
    });
    this.quad.material = this.up;
    const add = (src, to, gain) => {
      const u = this.up.uniforms;
      u.tMap.value = src.texture; u.uTexel.value.set(1 / src.width, 1 / src.height); u.uGain.value = gain;
      renderer.setRenderTarget(to);
      this.quad.render(renderer);
    };
    for (let i = LEVELS - 1; i > 0; i--) add(this.targets[i], this.targets[i - 1], this.spread);
    add(this.targets[0], this.renderToScreen ? null : readBuffer, this.strength / 2);
    renderer.autoClear = auto;
  }

  dispose() {
    for (const t of this.targets) t.dispose();
    this.down.dispose(); this.up.dispose(); this.quad.dispose();
  }
}

// The last step: exposure, then bright light is rolled off by its strongest
// channel, so red stays red however bright it gets (film curves like ACES turn
// a laser's red into salmon and its green into mint). Only what is far over the
// top pales towards white, and late: a fifth of white in a blue already makes it
// lavender, and next to a yellow it has to stay blue. Dark tones are left alone. Then sRGB, and a grain
// too fine to see that keeps slow gradients in the haze from showing bands.
const FINISH = /* glsl */ `
  uniform sampler2D tDiffuse; uniform float uExposure;
  varying vec2 vUv;
  void main() {
    vec3 c = texture2D(tDiffuse, vUv).rgb * uExposure;
    float p = max(c.r, max(c.g, c.b));
    const float S = 0.72, D = 1.0 - S;
    if (p > S) {
      float q = 1.0 - D * D / (p + D - S);
      c *= q / p;
      c = mix(vec3(q), c, 1.0 / (0.035 * (p - q) + 1.0));
    }
    c = mix(c * 12.92, 1.055 * pow(max(c, 1e-6), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
    float n = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5;
    gl_FragColor = vec4(c + n / 255.0, 1.0);
  }
`;

export class Finish extends Pass {
  constructor() {
    super();
    this.uniforms = { tDiffuse: { value: null }, uExposure: { value: 1 } };
    this.quad = new FullScreenQuad(new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FINISH, uniforms: this.uniforms, depthTest: false, depthWrite: false }));
  }

  render(renderer, writeBuffer, readBuffer) {
    this.uniforms.tDiffuse.value = readBuffer.texture;
    this.uniforms.uExposure.value = renderer.toneMappingExposure; // (the Room light slider)
    renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer);
    this.quad.render(renderer);
  }

  dispose() { this.quad.material.dispose(); this.quad.dispose(); }
}
