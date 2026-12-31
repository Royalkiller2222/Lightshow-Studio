// A whole show without a window: hub, rig (Three.js objects need no graphics
// card), engine and clock, wired like app.js does it.

import * as THREE from 'three';
import { UniverseHub } from '../../src/dmx/UniverseHub.js';
import { Patch } from '../../src/patch/Patch.js';
import { Rig } from '../../src/core/Rig.js';
import { ShowEngine } from '../../src/show/ShowEngine.js';
import { Transport } from '../../src/timeline/Transport.js';
import { applyProject, serializeProject, History, Blobs } from '../../src/core/project.js';
import { normalizeAutoSettings } from '../../src/auto/director.js';

export const SHOW = {
  app: 'lightshow-studio', version: 5, room: { w: 14, d: 18, h: 6 },
  settings: { bpm: 120, beatOffset: 0, haze: 0.6, brightness: 0.9, house: false },
  fixtures: [
    { type: 'moving-head', universe: 1, startAddress: 1, label: 'Moving head 1', pos: [-3, 5.4, -3], rot: [0, 0, 0], mirror: 1 },
    { type: 'moving-head', universe: 1, startAddress: 10, label: 'Moving head 2', pos: [3, 5.4, -3], rot: [0, 0, 0], mirror: 0 },
    { type: 'laser', universe: 1, startAddress: 19, label: 'Laser left', pos: [-4, 5.2, -7.5], rot: [0, 0.2, 0], mirror: null },
    { type: 'laser', universe: 1, startAddress: 25, label: 'Laser right', pos: [4, 5.2, -7.5], rot: [0, -0.2, 0], mirror: null, laser: { size: 1, posX: 0, posY: 0, flipX: true, flipY: false, limit: 1 } },
  ],
  tracks: [{ name: 'Lasers', kind: 'laser' }, { name: 'Left only', kind: 'laser', target: [2] }, { name: 'Movers', kind: 'fixture', groupId: 'movers' }],
  cues: [
    { kind: 'laser', pattern: 'beam-fan', start: 0, duration: 4, track: 0, params: { flow: 1, color: [1, 0, 0] }, moves: { pulse: { amount: 0.5, every: 1 } }, fadeIn: 1 },
    { kind: 'laser', pattern: 'tunnel', start: 4, duration: 4, track: 0, params: { flow: 0, color: [0, 1, 0] }, anim: { size: { ease: 'linear', keys: [{ t: 0, v: 0.5 }, { t: 1, v: 1.5 }] } } },
    { kind: 'fixture', name: 'Wash', start: 0, duration: 8, track: 2, layers: [{ effectKey: 'i-flat', params: { size: 1 } }, { effectKey: 'c-static', params: { color: [0, 0, 1] } }] },
  ],
  markers: [{ t: 0, name: 'Intro' }, { t: 4, name: 'Drop' }],
};

export function makeShow(data = SHOW) {
  const hub = new UniverseHub(), scene = new THREE.Scene(), patch = new Patch();
  const room = { size: { width: 0, depth: 0, height: 0 }, built: 0, build(w, d, h) { this.size = { width: w, depth: d, height: h }; this.built++; } };
  room.build(14, 18, 6);
  const rig = new Rig({ hub, scene, patch, room });
  patch.onChange(() => hub.clearUnowned(patch.entries));
  const engine = new ShowEngine(hub, rig.fixtures);
  engine.markers = [];
  engine.autoSettings = normalizeAutoSettings(null);
  const transport = new Transport(null);
  const atmosphere = { haze: 0.6, brightness: 0.9, house: false, setHaze(v) { this.haze = v; }, setBrightness(v) { this.brightness = v; }, setHouse(v) { this.house = v; } };
  const none = () => {};
  const ctx = {
    room, rig, patch, engine, transport, atmosphere, project: { song: null },
    houseLight: { setRoom: none }, placement: { setTrussY: none },
    timeline: { selectedTrack: null, selectedMarker: null, selectCue: none, renderCues: none }, editTools: { deselect: none },
  };
  const blobs = new Blobs();
  const history = new History({ snapshot: () => JSON.stringify(serializeProject(ctx, blobs)), restore: (json) => applyProject(ctx, blobs.unpack(JSON.parse(json)), { undo: true }) });
  if (data) { applyProject(ctx, structuredClone(data)); history.reset(); }
  return { ...ctx, ctx, hub, scene, blobs, history, serialize: () => serializeProject(ctx) };
}
