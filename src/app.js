// Renderer entry and composition root: builds the 3D scene, the DMX core, the
// rig, the show engine and the UI, wires them together, and runs the frame
// loop. Behaviour lives in the modules; this file only connects them.
//
//   top bar ─ workspaces (Build / Program), transport, Simple/Pro, output
//   left    ─ Build: fixture library · Program: pattern + effect library
//   centre  ─ the 3D view + floating tools / atmosphere / laser preview
//   right   ─ inspector (selected fixture or cue, else venue / show)
//   bottom  ─ Build: patch sheet · Program: timeline
//   first run ─ welcome screen (demo / empty venue / open + Simple or Pro) and
//               an optional 5-step tour; both reopen from Help and Ctrl+K
//   settings ─ the gear (Ctrl+,): theme, start-up, Simple/Pro, updates; the
//              weekly update check pops up when a new version is out

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';

import { UniverseHub } from './dmx/UniverseHub.js';
import { hazeUniform } from './viz/beam.js';
import { SpotPool } from './viz/SpotPool.js';
import { Bloom, Finish } from './viz/Bloom.js';
import { Sharpness } from './viz/Sharpness.js';
import { updateLaserLight } from './viz/laserLight.js';
import { Room } from './viz/Room.js';
import { HouseLight } from './viz/HouseLight.js';
import { Truss } from './viz/Truss.js';
import { Atmosphere } from './viz/Atmosphere.js';
import { Views } from './viz/Views.js';
import { ShowEngine, GROUPS } from './show/ShowEngine.js';
import { EFFECTS } from './show/effects.js';
import { LOOKS, makeLayer } from './show/looks.js';
import { Patch } from './patch/Patch.js';
import { FIXTURE_TYPES, fixtureType } from './fixtures/registry.js';
import { PlacementController } from './placement/PlacementController.js';
import { EditTools } from './placement/EditTools.js';
import { AudioEngine } from './audio/AudioEngine.js';
import { BeatEar } from './audio/BeatEar.js';
import { analyzeTempo, beatOffsetAt } from './audio/bpm.js';
import { listenTo } from './audio/listening.js';
import { Transport } from './timeline/Transport.js';
import { TimelinePanel } from './timeline/TimelinePanel.js';
import { snapTime } from './timeline/snap.js';
import { readDrop, DND_TYPE } from './timeline/dnd.js';
import { CueInspector, effectShortName } from './timeline/CueInspector.js';
import { LaserRig } from './laser/LaserRig.js';
import { allPatterns, addImported, removeImported, patternByKey } from './laser/patterns.js';
import { importIlda, MAX_FILE_BYTES } from './laser/ilda.js';
import { RealLasers } from './laser/RealLasers.js';
import { UsbLasers } from './laser/usb.js';
import { LaserDialog } from './ui/LaserDialog.js';
import { ChannelsDialog } from './ui/ChannelsDialog.js';
import { LightsDialog } from './ui/LightsDialog.js';
import { RealLights } from './dmx/RealLights.js';
import { UsbOutput } from './dmx/UsbOutput.js';
import { Rig } from './core/Rig.js';
import { LASER_COUNTS, laserSpots, middleSpots, matchSpots, middleOf, rayTracks, stageSides, voicesOf } from './core/rigs.js';
import { serializeProject, applyProject, History, Blobs } from './core/project.js';
import { ShowFiles } from './core/ShowFiles.js';
import { DEMO_SHOW, HIGHLIGHT, SONG_NAME as DEMO_SONG, demoSong, forgetDemoSong } from './demo/demo.js';
import { Shell, WORKSPACES } from './ui/Shell.js';
import { TopBar } from './ui/TopBar.js';
import { ViewportOverlay } from './ui/ViewportOverlay.js';
import { Inspector } from './ui/Inspector.js';
import { FixtureLibrary } from './ui/FixtureLibrary.js';
import { ContentLibrary } from './ui/ContentLibrary.js';
import { PatchSheet } from './ui/PatchSheet.js';
import { CommandPalette } from './ui/CommandPalette.js';
import { Stage } from './ui/Stage.js';
import { VideoExport } from './ui/VideoExport.js';
import { MOVES } from './laser/moves.js';
import { LASER_COLORS } from './laser/palettes.js';
import { LivePanel } from './ui/LivePanel.js';
import { AutoPanel } from './ui/AutoPanel.js';
import { AutoShowDialog } from './ui/AutoShowDialog.js';
import { ShowMaker } from './ui/ShowMaker.js';
import { ImportRigDialog } from './ui/ImportRigDialog.js';
import { readMvr, mvrSource } from './import/mvr.js';
import { readQlc, qlcSource } from './import/qlc.js';
import { readXsq, xsqSource } from './import/xlights.js';
import { analyzeSong, applySongMap, songMapFits, editAt } from './auto/analyze.js';
import { LiveDirector, generateShow, normalizeAutoSettings } from './auto/director.js';
import { Welcome } from './ui/Welcome.js';
import { Tour } from './ui/Tour.js';
import { GuideReader } from './ui/GuideReader.js';
import { toast, ask, isAsking, isMenuOpen } from './ui/overlays.js';
import { isTypingTarget, prefs, fmtTime } from './ui/dom.js';
import { applyTheme, onThemeChange, tc } from './ui/theme.js';
import { SettingsDialog } from './ui/SettingsDialog.js';
import { Updates } from './ui/Updates.js';

// The theme goes on first, so nothing is drawn in the wrong colours. The
// window's own background follows it (seen while resizing).
const syncWindowBackground = () => {
  const [r, g, b] = (tc('--bg-0').match(/[\d.]+/g) || []).map(Number);
  window.appBridge?.setBackground('#' + [r, g, b].map((n) => Math.round(n || 0).toString(16).padStart(2, '0')).join(''));
};
onThemeChange(syncWindowBackground);
applyTheme();

// ---------- Renderer / scene ----------
const canvas = document.getElementById('view');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.toneMappingExposure = 1.1;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x050506);
// Haze drives this: more haze => thicker air, so beam cones read as volume.
// Beam materials don't sample fog, so cones stay bright while the room behind
// them fades — the "light scattering through haze" look.
scene.fog = new THREE.FogExp2(0x15151f, 0);

const camera = new THREE.PerspectiveCamera(55, 1, 0.1, 400);
const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true;
controls.dampingFactor = 0.08;
controls.maxPolarAngle = Math.PI * 0.62; // (you can look up from the floor; Views keeps you above it)

// Room fill light — the Room light control drives its intensity so a dark
// venue can be lit enough to see geometry without flooding the beams.
const ambient = new THREE.AmbientLight(0x6a6a78, 0.9);
scene.add(ambient);

// ---------- DMX core + venue ----------
const hub = new UniverseHub();
const room = new Room(scene);
room.build(14, 18, 6);
const views = new Views(camera, controls, room, () => middleOf(standing()), scene);
const houseLight = new HouseLight(scene);
const atmosphere = new Atmosphere({ scene, renderer, ambient, houseLight, hazeUniform });

// ---------- Rig ----------
const patch = new Patch();
const rig = new Rig({ hub, scene, patch, room });
const fixtures = rig.fixtures;
/** Where the lasers stand and which way they look: [{ pos, rot }]. */
const standing = () => fixtures.filter((f) => f.laser).map((f) => ({ pos: f.getPosition(new THREE.Vector3()).toArray(), rot: f.getRotation() }));
const spots = new SpotPool(scene); // the light they throw on the floor and walls
const truss = new Truss(scene, room); // what they hang from
const hangs = (f) => !!fixtureType(f.typeKey)?.onTruss;
// a channel no fixture owns is dark: a removed or re-patched light goes out
patch.onChange(() => { if (hub.mode === 'internal') hub.clearUnowned(patch.entries); });

// ---------- Show engine ----------
const engine = new ShowEngine(hub, fixtures);
// ---------- Post-processing ----------
// HDR (so bright light can bloom) and multisampled: thin beams and rig edges
// stay smooth. (The renderer's own antialiasing doesn't reach a composer.)
const composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 }));
composer.addPass(new RenderPass(scene, camera));
composer.addPass(new Bloom({ strength: 0.75, threshold: 0.4, spread: 0.8 }));
composer.addPass(new Finish()); // exposure, tone curve, sRGB

const sharp = new Sharpness(prefs.get('view.sharpness', 'auto')); // fewer pixels when the computer can't keep up
let held = null; // { w, h }: the view is drawn at just this many pixels (it is being recorded)
let lastW = 0, lastH = 0, lastRatio = 0;
function resize() {
  const w = held?.w ?? canvas.clientWidth, h = held?.h ?? canvas.clientHeight;
  if (!w || !h) return;
  if (w !== lastW || h !== lastH) sharp.reset();
  const ratio = held ? 1 : Math.min(window.devicePixelRatio, 2) * sharp.scale;
  if (w === lastW && h === lastH && ratio === lastRatio) return;
  lastW = w; lastH = h; lastRatio = ratio;
  renderer.setPixelRatio(ratio);
  composer.setPixelRatio(ratio);
  renderer.setSize(w, h, false);
  composer.setSize(w, h);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}

// ---------- DMX output (bridge to the main process) ----------
const bridge = window.dmxBridge ?? null;
const output = {
  mode: 'internal',
  artnetIp: prefs.get('output.ip', '127.0.0.1'),
  sacn: prefs.get('output.sacn', false),
};
function pushConfig() {
  hub.mode = output.mode;
  bridge?.setConfig({ mode: output.mode, artnetIp: output.artnetIp, sacn: output.sacn });
}
function setOutput(change) {
  Object.assign(output, change);
  prefs.set('output.ip', output.artnetIp);
  prefs.set('output.sacn', output.sacn);
  pushConfig();
}
if (bridge) {
  bridge.onArtNetIn(({ universe, data }) => hub.applyExternal(universe, data));
}
pushConfig();
// What real lights get (the network through the main process, or a USB adapter): dmx/RealLights.js
const realLights = new RealLights({ hub, fixtures, bridge, usb: UsbOutput.possible ? new UsbOutput(prefs) : null });

// ---------- Real lasers ----------
// Each laser in the room can have a real one (laser/RealLasers.js): it draws the same.
const real = new RealLasers({ engine, net: window.laserBridge ?? null, usb: UsbLasers.possible ? new UsbLasers() : null, store: prefs });

// ---------- Audio / transport ----------
const audio = new AudioEngine();
const transport = new Transport(audio);

// ---------- UI ----------
const shell = new Shell();
let history = null; // assigned in the Project section below
const commit = () => history?.record();
// The show on screen, as a document: its name, its file (null = never saved) and
// the song it was made for ({ name, length }), loaded or not.
const DEMO_NAME = 'Demo show';
const project = { name: DEMO_NAME, path: null, song: { name: DEMO_SONG, length: DEMO_SHOW.audioLength } };

const editTools = new EditTools({
  canvas, camera, controls, scene, fixtures, grid: 0.5,
  onChange: commit,
  onSelect: (fx) => onFixtureSelected(fx),
});
rig.onRemoved = (fx) => editTools.onFixtureRemoved(fx);

const placement = new PlacementController({
  canvas, camera, controls, scene, fixtures, fixtureType, room,
  onPlace: placeFixtures,
  grid: 0.5,
  trussY: 5.4,
  getMirror: () => fixtureLibrary.mirror,
});

const cueInspector = new CueInspector({
  transport, engine,
  isPro: () => shell.pro,
  levels: (t) => audio.levels(t),
  fixturesOf: (cue) => engine.groupFixtures(cue.groupId).length,
  onChange: () => timeline.render(),
  onTint: () => timeline.refreshClips(),
  onCommit: commit,
  onDelete: () => timeline.deleteSelected(),
  onDuplicate: () => timeline.duplicate(),
  onPickParam: (cue, key) => timeline.focusCurve(cue, key),
  onSelectTrack: (track) => timeline.selectTrack(track),
  onToFront: (cue) => timeline.bringToFront(cue),
  onGoBuild: () => shell.setWorkspace('build'),
});

const timeline = new TimelinePanel(transport, audio, engine, document.getElementById('timeline'), {
  isPro: () => shell.pro,
  onLoadAudio: takeSong,
  onAutoShow: () => autoShow(),
  onEdit: commit,
  onSelect: (kind, obj) => onTimelineSelected(kind, obj),
  onCueMoved: () => cueInspector.refreshMeta(),
  onCurveChange: (cue) => { if (cue === cueInspector.cue) cueInspector.refresh(); },
  onCurvePick: (key) => cueInspector.setFocus(key),
  // "Laser 1 + Laser 2" under a laser track that targets chosen projectors.
  laserTargetLabel: (t) => {
    if (!t.target) return '';
    const on = engine.trackProjectors(t);
    return on.length ? on.map((p) => rig.labelOf(p)).join(' + ') : 'no projector';
  },
});

const overlay = new ViewportOverlay(document.getElementById('overlay'), {
  atmosphere,
  onTool: setTool,
  views,
  onSpark: (on) => { engine.manualSpark = on; },
  onAtmosphereCommit: commit,
  hasSparks: () => fixtures.some((f) => f.stock?.has('Trigger')),
  fixtureCount: () => fixtures.length,
  workspace: () => shell.workspace,
  labelOf: (fx) => rig.labelOf(fx),
});
controls.addEventListener('start', () => overlay.cameraMoved());

// The default laser projector: draws laser cues when the rig has no Laser
// fixtures of its own (each Laser fixture carries its own projector).
const fallbackLaser = new LaserRig(scene);
engine.fallbackLaser = fallbackLaser;

const fixtureLibrary = new FixtureLibrary(document.getElementById('lib-build'), {
  types: FIXTURE_TYPES,
  shell,
  onAdd: addFixture,
  onDragStart: (key) => placement.setPendingType(key),
  onDragEnd: () => placement.setPendingType(null),
  onImportRig: () => importRigFile(),
});

new ContentLibrary(document.getElementById('lib-program'), {
  shell,
  onAddPattern: (key) => timeline.addLaserCueAt(key),
  onAddEffect: (key) => timeline.addFixtureCueAt(key),
  onAddLook: (key) => timeline.addLookAt(key),
  onImportIlda: () => importIldaFile(),
  onRemovePattern: (key) => removeImportedPattern(key),
});

const patchSheet = new PatchSheet(document.getElementById('patchsheet'), {
  patch, rig, shell, fixtureType,
  onSelect: (fx) => editTools.select(fx),
  onRemove: removeFixture,
  onCommit: commit,
});

const inspector = new Inspector(document.getElementById('inspector'), {
  shell, patch, rig, room, editTools, cueInspector, transport, audio, engine, fixtureType,
  getProjectName: () => project.name,
  real: real.possible ? real : null,
  onRealLasers: () => laserDialog.open(),
  onRealLights: () => lightsDialog.open(),
  onChannels: (fx) => channelsDialog.open(fx),
  onCommit: commit,
  onRoomChange: setRoom,
  onRemoveFixture: removeFixture,
  onSelectFixture: (fx) => editTools.select(fx),
  onRenamed: (fx) => { if (fx.laser) timeline.render(); }, // laser track headers name their projectors
  onLoadSong: () => timeline.pickAudio(),
  onVideo: VideoExport.possible ? openVideo : null,
  groups: GROUPS,
  onTrackChange: () => { engine.syncTracks(); timeline.render(); commit(); },
  onMoveTrack: (track, delta) => timeline.moveTrack(track, delta),
  onDeleteTrack: (track) => timeline.deleteTrack(track),
  onMarkerChange: () => { engine.markers.sort((a, b) => a.t - b.t); commit(); },
  onDeleteMarker: (m) => timeline.deleteMarker(m),
});

const topBar = new TopBar(document.getElementById('topbar'), {
  transport, shell,
  getDuration: () => timeline.length,
  actions: {
    open: () => files.open(),
    save: () => files.save(),
    undo: () => history.undo(),
    redo: () => history.redo(),
    search: () => palette.open(),
    setBpm,
    tempoHalf: () => scaleTempo(0.5),
    tempoDouble: () => scaleTempo(2),
    playPause: () => transport.toggle(),
    stop: () => transport.stop(),
    welcome: () => openWelcome(),
    tour: () => tour.start(),
    guide: () => guide.open(),
    settings: () => settings.open(),
  },
  output: { get: () => output, set: setOutput, usb: realLights.usb, open: () => lightsDialog.open() },
  lasers: { possible: real.possible, state: () => real.state, toggle: () => switchLasers(!real.armed), open: () => laserDialog.open() },
});

realLights.usb?.onChange(() => topBar.syncOutput());
// The window closes: nothing real stays lit.
window.appBridge?.onBye?.(async () => { real.stop(); closing = true; realLights.send(0, { rest: true, force: true }); await realLights.usb?.dark(); });
let closing = false;

/** Real lasers on (the first time the question whether it is safe comes first) or off. */
let sureAboutLasers = null; // (and which of them hung differently when that was said)
async function switchLasers(on) {
  const off = real.connected().filter((pr) => real.offBy(pr)).map((pr) => rig.labelOf(pr)).join(' and ');
  if (on && sureAboutLasers !== off) {
    const n = real.connected().length;
    const a = await ask({ firm: true, title: `Switch ${n === 1 ? 'the real laser' : `${n} real lasers`} on?`, text: 'Light comes out as soon as the show draws something. Is nobody where it can get into their eyes, and nothing that throws it back, like mirrors and glass? Esc switches the lasers off at any time.' + (off ? ` (${off} ${off.includes(' and ') ? 'hang' : 'hangs'} differently in this show than for real: see “Real lasers”.)` : ''),
      buttons: [{ id: 'no', label: 'Not yet', primary: true }, { id: 'yes', label: 'Lasers on', danger: true }] });
    if (a !== 'yes') { real.testing = null; return; }
    sureAboutLasers = off;
  }
  real.arm(on);
}
real.onChange(() => {
  topBar.syncLasers();
  if (real.stopped) { real.stopped = false; toast('Real lasers off.', { ms: 2500 }); }
});

const guide = new GuideReader(); // the user guide (guide/*.md): Help, F1, Ctrl+K
const palette = new CommandPalette(commands, (q) => guide.find(q).map((g) => ({ title: g.title, run: () => guide.open(g.file, g.hash) })));
const stage = new Stage(() => shell.workspace); // the 3D view alone, full screen
let masters = null; // Live's masters, put aside while a video is made
const video = new VideoExport({ // the show as a video file
  canvas, audio, transport, bridge: window.videoBridge,
  arriving: () => arriving(),
  name: () => project.name,
  length: () => (audio.buffer ? audio.duration : transport.loopEnd),
  begin: (size) => {
    deselectAll();
    if (engine.autoSettings.source === 'input') setAuto(false); // (nobody is playing for it)
    real.arm(false); // (the lasers don't draw what goes into a file)
    realLights.send(0, { rest: true, force: true }); // real lights rest meanwhile
    held = size;
    resize();
    masters = { ...engine.masters };
    Object.assign(engine.masters, { dimmer: 1, speed: 1, size: 1, blackout: false }); // (what was set in Live isn't part of the show; a video all black would be a surprise)
    transport.held = 0;
    for (let i = 0; i < 120; i++) { step(1 / 60); for (const f of fixtures) f.update(1 / 60); } // (moving heads need time to get to where the show starts)
  },
  picture: (t, dt) => { transport.held = t; step(dt); draw(dt); },
  end: () => { if (masters) Object.assign(engine.masters, masters); masters = null; transport.held = null; held = null; resize(); last = drawn = performance.now(); },
});
/** Is a show or a song still on its way? */
const arriving = () => reading > 0 || files.arriving;
function openVideo() {
  if (shell.workspace === 'build') shell.setWorkspace('program'); // the show is seen from there
  video.open();
}
audio.lights = prefs.get('sound.lights', 0) / 1000;
const updates = new Updates({ shell, transport, isDirty: () => history.dirty, save: () => files.save(), busy: () => tour.isOpen || video.busy });
const settings = new SettingsDialog({
  shell, updates, resetLayout: () => shell.resetLayout(),
  sharpness: () => sharp.mode, setSharpness: (mode) => { prefs.set('view.sharpness', mode); sharp.set(mode); },
  lights: () => Math.round(audio.lights * 1000), setLights: (ms) => { prefs.set('sound.lights', ms); audio.lights = ms / 1000; },
});

const laserDialog = new LaserDialog({
  real, shell, labelOf: (pr) => rig.labelOf(pr),
  onSwitch: switchLasers,
  canFit: (n) => !!readyLasers() && LASER_COUNTS.includes(n),
  onFit: (n) => changeLasers({ n }),
  canLift: () => readyLasers()?.above === false,
  onLift: () => changeLasers({ above: true }),
  onHang: (list) => { for (const pr of list) rig.hangLike(pr, real.setOf(real.linkOf(pr).id).hang); editTools.refresh(); views.refresh(); commit(); },
  onGuide: () => guide.open('real-lasers.md'),
});

const channelsDialog = new ChannelsDialog({
  labelOf: (fx) => rig.labelOf(fx),
  same: (fx) => fixtures.filter((f) => f.typeKey === fx.typeKey),
  onApply: (list, own) => {
    patch.batch(() => { for (const fx of list) { fx.useChannels(own && structuredClone(own)); patch.refresh(fx); } });
    const moved = patch.collisions().some(Boolean); // longer than before: they don't fit where they were
    if (moved) patch.line(list);
    commit();
    toast(moved ? `Done. They need more room, so they have new addresses: ${list.map((fx) => fx.startAddress).join(', ')}. Set the same ones at the lights.` : 'Done. The light in the room listens to the same channels as the real one now.', { ms: moved ? 9000 : 4000 });
  },
});

const lightsDialog = new LightsDialog({
  real: realLights, shell, patch, labelOf: (fx) => rig.labelOf(fx),
  output: { get: () => output, set: (o) => { setOutput(o); topBar.syncOutput(); } },
  showIt: (fx) => { engine.showing = fx; },
  onChannels: (fx) => channelsDialog.open(fx, () => lightsDialog.open()),
  onGuide: () => guide.open('real-lights.md'),
});

const live = new LivePanel({
  sections: document.getElementById('live-sections'),
  masters: document.getElementById('live-masters'),
  bar: document.getElementById('livebar'),
}, {
  transport, engine, shell,
  getLength: () => timeline.length,
  onSpark: (on) => { engine.manualSpark = on; },
  onFullscreen: () => stage.toggle(),
});

// ---------- Auto (Stage 3c) ----------
// Two modes share one set of settings (engine.autoSettings, saved with the show):
//   live        — LiveDirector picks patterns from what it hears right now
//                 (the song, or a mic / line-in) and overrides the laser tracks
//                 while it's on. A performance control: on/off isn't undoable.
//   pregenerate — analyse the whole song, then write editable laser cues onto
//                 "Auto" tracks at the top of the timeline (an undo step).
engine.autoSettings = normalizeAutoSettings(null);
let autoBeat = 0; // live Auto's beat clock: the song's beat while playing, the one it hears in a sound input, else free-running
const ear = new BeatEar(); // finds the beat in a sound input
let autoSeed = 1; // each pregenerated take uses the next seed
let analysisCache = null; // { buffer, bpm, offset, an }

async function setAuto(on) {
  if (on === !!engine.auto) return;
  if (!on) {
    engine.auto = null;
    audio.stopInput();
    autoPanel.sync();
    return;
  }
  autoBeat = transport.beat;
  engine.auto = new LiveDirector(engine.autoSettings, (Date.now() & 0xffff) + 1, engine.palettes);
  autoPanel.sync();
  if (engine.autoSettings.source === 'input') await startSoundInput();
}
async function startSoundInput() {
  try {
    await audio.startInput();
    ear.start(transport.bpm);
    toast(`Auto is listening to ${audio.inputLabel || 'the sound input'}.`, { kind: 'ok' });
  } catch (e) {
    console.warn('Sound input failed:', e);
    toast(`Couldn't open a sound input: ${e.message}. Auto follows the beat instead.`, { kind: 'error', ms: 6000 });
  }
}
/**
 * What live Auto goes by. With a loaded song: that song's own show, the one
 * Pregenerate would write next, so it knows what is coming. With a sound input:
 * only its ears. Called every frame; it works only when something changed.
 */
let autoFrom = []; // what the show it runs was made from
function feedAuto(sides) {
  const song = engine.autoSettings.source === 'input' ? null : audio.buffer;
  const now = [engine.auto, song, transport.bpm, transport.beatOffset, engine.autoSettings, engine.songMap, autoSeed, sides.lanes.join(), sides.tracks.join('|'), sides.leanSign, engine.palettes, engine.palettes.length];
  if (now.every((x, i) => x === autoFrom[i])) return;
  autoFrom = now;
  engine.auto.follow(song && generateShow(songAnalysis(), engine.autoSettings, { palettes: engine.palettes, rig: sides, seed: autoSeed, leanSign: sides.leanSign }), engine.palettes, sides.tracks);
}
function setAutoSettings(next, { record = true } = {}) {
  const prev = engine.autoSettings;
  engine.autoSettings = normalizeAutoSettings(next);
  engine.auto?.setSettings(engine.autoSettings);
  if (engine.auto && prev.source !== engine.autoSettings.source) {
    if (engine.autoSettings.source === 'input') startSoundInput();
    else audio.stopInput();
  }
  if (record) history.record();
  autoPanel.sync();
}
const projectorCount = () => Math.max(1, engine.projectors().length);

/**
 * Where the projectors stand, for Auto (core/rigs.js stageSides), and leanSign:
 * −1 when the first projector's picture runs right-to-left for the audience
 * (it hangs facing them from upstage, say), so "lean left" is right.
 */
function projectorSides() {
  const projs = engine.projectors();
  const rig = projs[0]?.laser || fallbackLaser;
  rig.group.updateWorldMatrix(true, false);
  const xs = projs.map((p) => p.root.position.x);
  return { projs, ...stageSides(xs), tracks: rayTracks(xs), voices: voicesOf(xs).length, leanSign: rig.group.matrixWorld.elements[0] < 0 ? -1 : 1 };
}

/** What the analysis heard (cached per song + grid). */
function rawAnalysis() {
  const c = analysisCache;
  if (c && c.buffer === audio.buffer && c.bpm === transport.bpm && c.offset === transport.beatOffset) return c.an;
  const an = analyzeSong(audio.buffer, { bpm: transport.bpm, offset: transport.beatOffset || 0 });
  analysisCache = { buffer: audio.buffer, bpm: transport.bpm, offset: transport.beatOffset, an };
  return an;
}
/** The song map for the loaded song, or null (a map saved for another song is ignored). */
const songMap = () => (audio.buffer && songMapFits(engine.songMap, audio.name, audio.duration) ? engine.songMap : null);
/** The analysis with the user's song-map edits on top: what Pregenerate uses. */
const songAnalysis = () => applySongMap(rawAnalysis(), songMap());
/**
 * Change one section on the song map (patch: { kind, mood }; null = back to
 * what the music says). Undoable; saved with the show.
 */
function editSection(t, patch) {
  const an = rawAnalysis();
  const sec = an.sections.find((s) => Math.abs(s.t - t) < an.barLen / 2);
  if (!sec) return;
  const map = songMap() || { song: { name: audio.name, duration: Math.round(audio.duration * 100) / 100 }, edits: [] };
  const edits = map.edits.filter((e) => e !== editAt(map, sec.t, an.barLen));
  const e = { ...(editAt(map, sec.t, an.barLen) || {}), t: Math.round(sec.t * 1000) / 1000, ...patch };
  if (!e.kind || e.kind === sec.kind) delete e.kind; // the same as heard = no edit
  if (!e.mood) delete e.mood;
  if (e.kind || e.mood) edits.push(e);
  edits.sort((x, y) => x.t - y.t);
  engine.songMap = edits.length ? { song: map.song, edits } : null;
  history.record();
}
function resetSongMap() {
  if (!songMap()) return;
  engine.songMap = null;
  history.record();
}
const autoTracks = () => engine.tracks.filter((t) => t.auto);
/** The loaded song, as the Auto tracks written for it remember it. */
const autoSong = () => `${audio.name}|${Math.round(audio.duration)}`;
/** Was this Auto track written for that song ({ name, length })? A second more or less is the same one, saved anew. (Before v0.19 they didn't say.) */
const writtenFor = (t, song) => t.auto === true || (t.auto.startsWith(`${song.name}|`) && Math.abs(Number(t.auto.slice(song.name.length + 1)) - song.length) <= 1);
/** Is there an Auto show for the song that's loaded? */
const hasAutoShow = () => { const t = autoTracks(); return t.length > 0 && t.every((x) => writtenFor(x, { name: audio.name, length: audio.duration })); };

/**
 * The Auto show for the loaded song, on the timeline, in place of the one before.
 * (Recorded by whoever asked for it.) Returns what was heard and what was made of it.
 */
function writeAuto() {
  const an = songAnalysis(), rig = projectorSides();
  const show = generateShow(an, engine.autoSettings, { palettes: engine.palettes, rig, seed: autoSeed++, leanSign: rig.leanSign });
  for (const t of autoTracks()) engine.removeTrack(t.id);
  engine.markers = engine.markers.filter((m) => !m.auto);
  // mood palettes the show doesn't have yet (Sunrise, Deep…) join it, editable like any palette
  for (const p of show.palettes) if (!engine.palettes.some((x) => x.id === p.id)) engine.palettes.push(p);
  // "Auto" carries the show on every laser. The sides' tracks sit above it: while
  // one of their clips lasts it wins that side's lasers, then the main one is back.
  // (From the middle: four tracks, each for its own group of lasers as far as there are enough.)
  const lane = {}, side = (k) => rig.projs.filter((_, i) => rig.lanes[i] === k), rays = (k) => rig.projs.filter((_, i) => rig.tracks[k].includes(i));
  const TRACKS = { left: [rig.apart ? 'Auto left' : 'Auto odd', () => side(0)], right: [rig.apart ? 'Auto right' : 'Auto even', () => side(1)], all: ['Auto', () => null],
    v0: ['Auto 1', () => rays(0)], v1: ['Auto 2', () => rays(1)], v2: ['Auto 3', () => rays(2)], v3: ['Auto 4', () => rays(3)] };
  let index = 0;
  for (const key of show.lanes) {
    if (!show.cues.some((c) => c.lane === key)) continue;
    const [name, on] = TRACKS[key], target = on();
    lane[key] = engine.addTrack({ name, kind: 'laser', index: index++, auto: autoSong(), target: target?.length ? target : null });
  }
  for (const c of show.cues) {
    const track = lane[c.lane];
    if (!track) continue;
    const cue = engine.addLaserCue({ pattern: c.pattern, start: c.start, duration: c.duration, track: track.id });
    Object.assign(cue.params, c.params);
    if (c.moves) cue.moves = c.moves;
    if (c.anim) cue.anim = c.anim;
    if (c.colorRef) cue.colorRef = c.colorRef;
    if (c.fadeIn) cue.fadeIn = c.fadeIn;
    if (c.fadeOut) cue.fadeOut = c.fadeOut;
  }
  for (const m of show.markers) {
    if (engine.markers.some((x) => Math.abs(x.t - m.t) < 0.25)) continue;
    engine.markers.push({ t: m.t, name: m.name, auto: true });
  }
  engine.markers.sort((a, b) => a.t - b.t);
  engine.syncTracks();
  timeline.selectCue(null);
  timeline.render();
  return { an, show };
}
/** Write an Auto show: replaces earlier Auto tracks + markers (one undo step). quiet: say nothing. */
function pregenerate({ quiet = false } = {}) {
  if (!audio.buffer) return;
  setAuto(false);
  fitLasers();
  shell.setWorkspace('program');
  const { an, show } = writeAuto();
  history.record();
  if (quiet) return;
  if (!transport.playing) { transport.seek(0); transport.play(); } // watch it
  const n = show.cues.length;
  const count = (k, word) => `${k} ${word}${k === 1 ? '' : 's'}`;
  const followed = [];
  if (show.followed.sweeps) followed.push(count(show.followed.sweeps, 'sweep'));
  if (show.followed.sides) followed.push(count(show.followed.sides, 'one-sided sound'));
  toast(`Auto show: ${count(n, 'laser clip')} over ${count(an.sections.length, 'section')}${followed.length ? `, following ${followed.join(' and ')}` : ''}. Edit anything; Ctrl+Z undoes it.`, { kind: 'ok', ms: 6000 });
}

/**
 * The Auto show button. Without a song: pick one first. Simple: make the show
 * and bring up the bar. Pro: the window with every setting and the song map.
 */
function autoShow() {
  if (!audio.buffer) { timeline.pickAudio(async (file) => { if (await takeSong(file) && !showMaker.isOpen) autoShow(); }); return; }
  if (shell.pro) { autoDialog.open(); return; }
  const had = hasAutoShow();
  if (!had) pregenerate({ quiet: true });
  showMaker.show(had ? 'Your Auto show' : undefined);
  if (!transport.playing) transport.play();
}

const autoDialog = new AutoShowDialog({
  hasSong: () => !!audio.buffer,
  onLoadSong: () => autoShow(),
  analysis: songAnalysis,
  editSection,
  resetSongMap,
  getSettings: () => engine.autoSettings,
  setSettings: setAutoSettings,
  palettes: () => engine.palettes,
  projectors: projectorCount,
  sides: projectorSides,
  autoTrackCount: () => autoTracks().length,
  onGenerate: pregenerate,
});

// ---------- A show from a song: the whole way in one go ----------
// Pick a song and get a finished laser show, playing: a ready-made laser rig,
// the song's tempo and sections, an Auto show on the timeline — and a bar over
// the 3D view to change its mood while you watch.
const LASER_NAMES = { 1: ['Laser'], 2: ['Laser left', 'Laser right'], 3: ['Laser left', 'Laser middle', 'Laser right'],
  4: ['Laser far left', 'Laser left', 'Laser right', 'Laser far right'],
  6: ['Laser far left', 'Laser left', 'Laser middle left', 'Laser middle right', 'Laser right', 'Laser far right'] };
const MIDDLE_NAMES = { 1: ['Laser'], 2: ['Laser lower', 'Laser upper'], 3: ['Laser left', 'Laser middle', 'Laser right'], 4: ['Laser left', 'Laser middle lower', 'Laser middle upper', 'Laser right'],
  6: ['Left lower', 'Left upper', 'Middle lower', 'Middle upper', 'Right lower', 'Right upper'].map((x) => `Laser ${x.toLowerCase()}`) };
/** A ready-made rig ({ n, middle, above }: core/rigs.js) as show-file fixtures, placed for a room of that size. */
const laserRig = ({ n, middle, above }, size = room.size) => (middle ? middleSpots(size, { n, above }) : laserSpots(n, size, above)).map((s, i) => ({
  type: 'laser', universe: 1, startAddress: null, label: (middle ? MIDDLE_NAMES : LASER_NAMES)[n][i], pos: s.pos, rot: s.rot, laser: s.flip || s.tall !== 1 ? { flipX: s.flip, tall: s.tall } : undefined,
}));
/** Which ready-made rig the lasers stand like: { n, middle, above }; null for a rig of the user's own. */
const readyLasers = () => matchSpots(standing(), room.size);
/** The ready-made rig a style gets, as it was last chosen: how many lasers, and whether they shine above people. */
const usualLasers = (middle) => { const n = prefs.get(middle ? 'make.middle' : 'make.lasers', middle ? 6 : 3); return { n: LASER_COUNTS.includes(n) ? n : middle ? 6 : 3, middle, above: prefs.get('make.above', false) === true }; };
/** Swap the ready-made lasers for others (recorded with the show that's made next); change: { n, middle, above }, or some of it. Without any lasers: put them there. */
function setLasers(change) {
  const now = readyLasers();
  if (!now && engine.projectors().length) return; // (a rig of the user's own)
  const want = { ...(now || usualLasers(engine.autoSettings.style === 'middle')), ...change };
  if (change.n) prefs.set(want.middle ? 'make.middle' : 'make.lasers', want.n);
  if (change.above != null) prefs.set('make.above', want.above);
  for (const p of engine.projectors()) rig.remove(p);
  for (const f of laserRig(want)) rig.restore(f);
  for (const t of engine.tracks) if (t.kind === 'laser') t.target = null; // (its projectors are gone)
  views.refresh();
}
/**
 * A ready-made rig stands the way the show's style wants it. (One of the user's own stays
 * as it is. A show without lasers gets those in the middle, which that style is about;
 * across the stage the stand-in plays, as it always did.) Returns whether they changed.
 */
function fitLasers() {
  const now = readyLasers(), middle = engine.autoSettings.style === 'middle', none = !engine.projectors().length;
  const change = middle ? (now ? !now.middle : none) : !!now?.middle;
  if (change) setLasers({ ...usualLasers(middle), ...(now && { above: now.above }) });
  return change;
}
/**
 * Auto's settings, changed in Live. Another style moves the lasers right away, and an
 * Auto show on the timeline was written for the ones before: it is written again.
 */
function setLiveAuto(next) {
  const was = engine.autoSettings.style;
  setAutoSettings(next, { record: false });
  if (engine.autoSettings.style !== was) {
    const again = !!audio.buffer && hasAutoShow();
    if (fitLasers() && again) { writeAuto(); toast('The Auto show on the timeline was made again for these lasers. Ctrl+Z brings the other one back.', { kind: 'ok', ms: 5000 }); }
  }
  history.record();
}

const showMaker = new ShowMaker(document.getElementById('overlay'), {
  getSettings: () => engine.autoSettings,
  setSettings: (s) => { prefs.set('make.style', s.style); setAutoSettings(s, { record: false }); },
  remake: () => { if (audio.buffer) pregenerate({ quiet: true }); else { fitLasers(); commit(); } },
  lasers: readyLasers,
  setLasers,
  onMore: () => autoDialog.open(),
});

/** Other ready-made lasers, and the Auto show for the song made again for them. */
function changeLasers(change) { setLasers(change); if (audio.buffer && hasAutoShow()) pregenerate({ quiet: true }); else commit(); }

/** From a sound file to a playing laser show. */
async function makeSongShow(file) {
  if (!(await files.mayLeave())) return false;
  const was = history.present;
  const mayUse = async () => history.present === was || files.mayLeave(); // (changed while the song was being read: that isn't lost without asking either)
  const onRead = () => { // it is a song: now the show on screen may go
    const style = prefs.get('make.style', 'middle') === 'stage' ? 'stage' : 'middle', r = EMPTY_SHOW.room; // (not the room that is on screen now)
    const title = file.name.replace(/\.[a-z0-9]+$/i, '').trim() || 'My show';
    files.replace({ ...structuredClone(EMPTY_SHOW), tracks: [], fixtures: laserRig(usualLasers(style === 'middle'), { width: r.w, depth: r.d, height: r.h }), settings: { ...EMPTY_SHOW.settings, house: false }, auto: { style } }, { name: title });
    shell.setWorkspace('program');
    views.reset('program');
  };
  if (!(await loadSong(file, { quiet: true, mayUse, onRead }))) return false;
  pregenerate({ quiet: true });
  timeline.fit();
  showMaker.show();
  transport.play();
  return true;
}

/** Is this the demo, just as it came? (Then a song can simply take its place.) */
const untouchedDemo = () => project.name === DEMO_NAME && !project.path && !history.dirty;

/** The user has a song: from the Load button, or dropped on the window. */
async function takeSong(file) {
  if (untouchedDemo()) return makeSongShow(file);
  if (engine.cues.length && (!project.song || project.song.name === DEMO_SONG)) {
    const a = await ask({ title: `What should happen with "${file.name}"?`, text: `You can play it under "${project.name}", or let the app make a new laser show from it.`,
      buttons: [{ id: 'cancel', label: 'Cancel' }, { id: 'new', label: 'Make a new show' }, { id: 'add', label: 'Use it in this show', primary: true }] });
    if (a === 'new') return makeSongShow(file);
    if (a !== 'add') return false;
  }
  return loadSong(file);
}

const autoPanel = new AutoPanel(live.autoRoot, {
  getSettings: () => engine.autoSettings,
  setSettings: setLiveAuto,
  isOn: () => !!engine.auto,
  toggle: () => setAuto(!engine.auto),
  onPregenerate: () => { shell.setWorkspace('program'); autoShow(); },
  palettes: () => engine.palettes,
  projectors: projectorCount,
  director: () => engine.auto,
  hasSong: () => !!audio.buffer,
  heardTempo: () => (audio.inputOn && ear.sure > 0.3 ? Math.round(ear.bpm) : 0),
});
// Auto is a Live control: leaving Live hands the lasers back to the timeline.
// And a loop is one for programming: a show would never get out of it.
shell.onChange(() => {
  if (shell.workspace !== 'live' && engine.auto) setAuto(false);
  if (shell.workspace === 'live' && transport.loop) timeline.stopLoop();
});

// ---------- Selection -> inspector ----------
// The inspector follows the most recent pick: a timeline item (cue, track or
// marker) or a fixture; with nothing selected it shows the workspace's default
// (venue in Build, show in Program).
let lastPicked = null; // 'fixture' | 'timeline'
function timelinePick() {
  if (shell.workspace !== 'program') return null;
  if (timeline.selected) return { kind: 'cue', cue: timeline.selected, others: [...timeline.selection] };
  if (timeline.selectedTrack) return { kind: 'track', track: timeline.selectedTrack };
  if (timeline.selectedMarker) return { kind: 'marker', marker: timeline.selectedMarker };
  return null;
}
function updateInspector() {
  const tl = timelinePick();
  const fx = editTools.selected;
  if (tl && (lastPicked === 'timeline' || !fx)) inspector.show(tl);
  else if (fx) inspector.show({ kind: 'fixture', fx });
  else inspector.show(null);
}
function onFixtureSelected(fx) {
  if (fx) lastPicked = 'fixture';
  patchSheet.setSelected(fx);
  updateInspector();
}
function onTimelineSelected(kind) {
  if (kind) lastPicked = 'timeline';
  updateInspector();
}
let wasPro = shell.pro;
atmosphere.setBuilding(shell.workspace === 'build');
shell.onChange(() => {
  atmosphere.setBuilding(shell.workspace === 'build');
  if (shell.pro !== wasPro) { wasPro = shell.pro; timeline.render(); } // (keyframes show in Pro only)
  updateInspector();
});

// ---------- Actions ----------
function setTool(mode) {
  editTools.setMode(mode);
  overlay.setTool(mode);
}

function setBpm(v) {
  transport.bpm = v;
  transport.byHand = true;
  topBar.syncBpm();
  commit();
}

/**
 * ÷2 / ×2 next to the tempo: the detector can't always tell 82 from 164 —
 * both fit the music, it's how you count it. With a song loaded the beat and
 * bar 1 are found again for the new tempo.
 */
function scaleTempo(f) {
  const bpm = Math.round(transport.bpm * f * 100) / 100;
  if (bpm < 20 || bpm > 300) { toast(`${bpm} BPM is outside what the grid supports (20 – 300).`, { kind: 'error' }); return; }
  transport.bpm = bpm;
  transport.byHand = true;
  if (audio.buffer) {
    transport.beatOffset = beatOffsetAt(audio.buffer, bpm);
    alignBars();
  }
  topBar.syncBpm();
  commit();
  toast(`Tempo ${f < 1 ? 'halved' : 'doubled'}: ${bpm} BPM.`, { kind: 'ok' });
}

/**
 * Put bar 1 on the music's first downbeat. The tempo detector finds the beat;
 * the song analysis hears which beat is "one" (drops land on it). With both,
 * the ruler's bar lines are the music's bars and Auto's sections sit on them.
 */
function alignBars() {
  const an = rawAnalysis();
  if (an.phase) transport.beatOffset = an.first; // (the analysis re-reads on the new grid when next asked — cheap, the listening is cached)
}

/** The room in another size, and what goes by it. */
function sizeRoom(w, d, h) {
  room.build(w, d, h);
  const { width, depth, height } = room.size; // (what it could have)
  houseLight.setRoom(width, depth, height);
  placement.setTrussY(height - 0.6); // hang drag-placed fixtures just below the ceiling
}
function setRoom(w, d, h) { sizeRoom(w, d, h); commit(); }

/** The + in the library: into the next free spot, as a mirrored pair when that's switched on. */
function addFixture(key) {
  const pair = fixtureLibrary.mirror && key !== 'podium', p = rig.freeSpot(key, pair);
  placeFixtures(key, pair ? [p, { x: -p.x, y: p.y, z: p.z }] : [p]);
}
function placeFixtures(key, points) {
  const made = rig.place(key, points);
  if (!made.length) return;
  if (made[0].laser) timeline.render(); // laser track headers name their projectors
  editTools.select(made[0]);
  commit();
}

function removeFixture(fx) {
  rig.remove(fx);
  if (fx.laser) timeline.render(); // laser track headers name their projectors
  commit();
}

/** Del: whatever the inspector shows (cue / track / marker), else the selected fixture. */
function deleteSelection() {
  const t = inspector.target;
  if (t?.kind === 'cue' && timeline.curves.sel) timeline.curves.remove(); // a keyframe is picked out in its curve
  else if (t?.kind === 'cue') timeline.deleteSelected();
  else if (t?.kind === 'track') timeline.deleteTrack(t.track);
  else if (t?.kind === 'marker') timeline.deleteMarker(t.marker);
  else if (editTools.selected) removeFixture(editTools.selected);
}

function deselectAll() {
  editTools.deselect();
  timeline.selectedTrack = null;
  timeline.selectedMarker = null;
  timeline.selectCue(null);
}

let songTurn = 0; // two songs picked in a row: the last one wins
let reading = 0;  // songs being read right now

/**
 * Load a song: a File the user picked or dropped, or { name, data } read from
 * disk (or { name, buffer }: the demo's) for a show that was opened (forShow).
 * Finds the tempo and bar 1 — except for a show's own song, whose clips already
 * sit on the saved grid; found: the user says this file is that song. quiet: only
 * speak up about problems. It is a sound file, and has been read: mayUse() has
 * the last word (false: leave it), onRead(): it is about to be used.
 * True when it is loaded, null when another one came in between (or mayUse said no).
 */
async function loadSong(src, { forShow = false, found = false, quiet = false, mayUse = null, onRead = null } = {}) {
  let turn = ++songTurn;
  // (decoding and listening take a few seconds, on other threads: what's on screen goes on)
  const listening = src.buffer ? () => {} : toast(`Listening to "${src.name}"…`, { ms: 600000 }); // (the demo's is ready)
  reading++;
  try {
    const buffer = src.buffer || await audio.decode(src.data ? new Uint8Array(src.data).buffer : await src.arrayBuffer());
    if (turn === songTurn) await listenTo(buffer);
    if (turn !== songTurn) return null;
    if (mayUse) { listening(); if (!(await mayUse()) || turn !== songTurn) return null; }
    if (onRead) { onRead(); turn = ++songTurn; } // (it may have put another show on screen, which sends the song away)
    const none = !audio.buffer;
    transport.pause();
    audio.setBuffer(buffer, src.name);
    if (src.name !== DEMO_SONG) forgetDemoSong();
    transport.seek(0);
    // The tempo stays when it was made for this very song: an opened show's own
    // song (which may have got another file name since), or one whose tempo the
    // user set by hand and loads again. A show whose song is missing gets one of
    // just that length: that will be it, also from the Load song button.
    const own = project.song, off = own?.length ? Math.abs(own.length - audio.duration) : 0;
    if (own?.length && none && off < 0.5 && own.name !== DEMO_SONG) found = true;
    const kept = !!own && (forShow || (off < 1 && (found || (transport.byHand && own.name === src.name))));
    let tempo = null;
    if (kept) { for (const t of autoTracks()) if (t.auto !== true && writtenFor(t, own)) t.auto = autoSong(); } // (still that song's Auto show)
    else {
      tempo = analyzeTempo(audio.buffer);
      transport.bpm = tempo.bpm;
      transport.beatOffset = tempo.offset;
      transport.byHand = false;
      alignBars();
    }
    rawAnalysis(); // (quick now, and Auto in Live wants it in the middle of a show)
    project.song = { name: src.name, length: Math.round(audio.duration * 100) / 100 };
    if (src instanceof File) window.showBridge?.rememberSong(src, audio.duration);
    topBar.syncBpm();
    timeline.onAudioLoaded();
    if (forShow) { if (!history.dirty) history.reset(); return true; } // opening a show isn't an edit
    commit();
    const bpm = transport.bpm;
    if (found && kept) { toast(`"${src.name}" fits this show.`, { kind: 'ok' }); return true; }
    if (quiet && !(tempo && tempo.confidence < 0.1)) return true;
    let note = `${found && own ? `it is ${fmtTime(audio.duration, false)} long, the show's song was ${fmtTime(own.length, false)}. New tempo: ` : ''}${bpm} BPM`;
    if (kept) note += ' (the tempo you set)';
    else if (tempo.confidence < 0.1) note = `no steady beat found, so the grid is a guess (${bpm} BPM). Set the tempo by hand if you need the grid`;
    toast(`Loaded "${audio.name}": ${note}.`, { kind: 'ok', ms: 9000, action: quiet ? null : { label: 'Make a show from it', run: () => autoShow() } });
    // both ways of counting fit the music: offer the other one
    const f = tempo?.alt && tempo.confidence >= 0.1 && tempo.margin < 1.25 && [2, 0.5].find((x) => Math.abs(tempo.alt / bpm - x) < 0.02);
    if (f && !quiet) toast(`You might count this song ${f === 2 ? 'twice' : 'half'} as fast.`, { ms: 12000, action: { label: `Use ${Math.round(bpm * f * 100) / 100} BPM`, run: () => scaleTempo(f) } });
    return true;
  } catch (e) {
    if (turn !== songTurn) return null;
    console.warn('Audio load failed:', e.message);
    const why = e.name === 'EncodingError' ? "it isn't a sound file this app can read (mp3, wav, ogg, m4a and flac work)" : e.message;
    toast(`Couldn't load "${src.name}": ${why}.`, { kind: 'error', ms: 6000 });
    return false;
  } finally { reading--; listening(); }
}

/** No song (another show is on screen). */
function clearSong() {
  songTurn++;
  if (!audio.buffer) return;
  audio.setBuffer(null);
  analysisCache = null;
  timeline.onAudioLoaded();
}

// ---------- Project: save / open / undo ----------
const ctx = { room, houseLight, placement, rig, patch, engine, transport, project, atmosphere, timeline, editTools };

const blobs = new Blobs();
history = new History({
  snapshot: () => JSON.stringify(serializeProject(ctx, blobs)),
  // Keep the playhead and what is selected across undo/redo — edits happen at
  // the playhead / on the selection, so jumping to 0 or clearing the inspector
  // would lose the user's place. Cues and tracks come back under their ids; what
  // the undo removed is simply not selected any more.
  restore: (json) => {
    const data = blobs.unpack(JSON.parse(json));
    const ids = [...timeline.selection].map((c) => c.id), main = timeline.selected?.id, trk = timeline.selectedTrack?.id;
    const mk = timeline.selectedMarker && { ...timeline.selectedMarker };
    const at = patch.entries.findIndex((e) => e.fixture === editTools.selected), was = patch.entries[at];
    const fx = was && { label: was.label, type: was.fixture.typeKey };
    // The song itself can't be undone. When the snapshot belongs to another one
    // (or none), the tempo stays the loaded song's.
    const other = audio.buffer && data.audioName !== project.song?.name;
    const tempo = other && { bpm: transport.bpm, beatOffset: transport.beatOffset, byHand: transport.byHand };
    const picked = lastPicked;
    applyProject(ctx, data, { undo: true });
    if (tempo) Object.assign(transport, tempo);
    if (fx) {
      const same = (e) => e && e.label === fx.label && e.fixture.typeKey === fx.type;
      const again = same(patch.entries[at]) ? patch.entries[at] : patch.entries.find(same);
      if (again) editTools.select(again.fixture); else editTools.deselect();
    }
    const again = engine.cues.filter((c) => ids.includes(c.id));
    const track = engine.tracks.find((t) => t.id === trk), marker = mk && engine.markers.find((m) => m.name === mk.name && Math.abs(m.t - mk.t) < 1e-6);
    if (again.length) timeline._select(again, again.find((c) => c.id === main) || again[0]);
    else if (track) timeline.selectTrack(track);
    else if (marker) timeline.selectMarker(marker);
    lastPicked = picked;
    updateInspector();
    topBar.syncBpm();
    engine.auto?.setSettings(engine.autoSettings);
    autoPanel.sync();
  },
});
history.onChange(() => {
  topBar.setHistory(history.canUndo, history.canRedo);
  topBar.setDirty(history.dirty);
  document.title = `${history.dirty ? '• ' : ''}${project.name} — Lightshow Studio`;
  showMaker.render(); // (undo may have brought other lasers or another mood back)
  patchSheet.render(); // mirror links aren't patch events; keep the twin column current
  editTools.refresh(); // re-glow the twin and re-seat the gizmo after inspector edits / undo
  // (the inspector re-renders itself when what it shows changes — see Inspector.frame)
});
applyProject(ctx, structuredClone(DEMO_SHOW));
transport.play(); // it plays behind the start screen, without its song until someone wants to watch
history.reset();
topBar.setProject(project.name);

const files = new ShowFiles({
  project, history,
  apply: (data) => applyProject(ctx, data),
  toFile: (snap) => JSON.stringify(blobs.unpack(JSON.parse(snap)), null, 1),
  loadSong: (song) => loadSong(song, { forShow: true }),
  builtInSong: async (name) => (name === DEMO_SONG ? { name, buffer: await demoSong(audio.ctx) } : null),
  clearSong,
  pickSong: () => timeline.pickAudio((file) => loadSong(file, { found: true })),
  onRenamed: () => showName(),
  onReplaced: () => {
    welcome.hide(); // (its song may still take a while)
    real.stop(); // (another show: somebody has to say that it may shine, too)
    views.reset(shell.workspace); // (its room has another size)
    setAuto(false);
    showMaker.hide(); // (it belongs to the show before; makeSongShow brings it back)
    for (const d of [autoDialog, importRigDialog, video, palette]) if (d.isOpen) d.close(); // (what they show was about that one too)
    timeline.stopLoop();
    showName();
    topBar.syncBpm();
    autoPanel.sync();
    updateInspector();
  },
});
/** The name in the top bar and the window title. */
function showName() {
  topBar.setProject(project.name);
  document.title = `${history.dirty ? '• ' : ''}${project.name} — Lightshow Studio`;
}

// ---------- Library items dropped on the 3D view ----------
// "Put that laser in the room" — it goes onto the timeline at the playhead.
canvas.addEventListener('dragover', (e) => { if (shell.workspace === 'program' && e.dataTransfer?.types.includes(DND_TYPE)) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; } });
canvas.addEventListener('drop', (e) => { const item = shell.workspace === 'program' && readDrop(e); if (item) { e.preventDefault(); timeline.addItem(item); } });

// ---------- Files dropped on the window ----------
// A song, a show or anything the app can import: just drop it anywhere.
const dropHint = document.createElement('div');
dropHint.className = 'drop-hint';
dropHint.hidden = true;
dropHint.innerHTML = '<div><b>Drop it here</b><span>A song (mp3, wav, m4a…), a show, or a file to import (ILDA, MVR, QLC+, xLights)</span></div>';
document.body.appendChild(dropHint);
const hasFiles = (e) => !!e.dataTransfer?.types.includes('Files');
let dropDepth = 0;
window.addEventListener('dragenter', (e) => { if (!hasFiles(e)) return; e.preventDefault(); dropDepth++; dropHint.hidden = video.busy; });
window.addEventListener('dragleave', (e) => { if (hasFiles(e) && --dropDepth <= 0) { dropDepth = 0; dropHint.hidden = true; } });
window.addEventListener('dragover', (e) => { if (hasFiles(e)) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; } });
window.addEventListener('drop', (e) => {
  if (!hasFiles(e)) return;
  e.preventDefault();
  dropDepth = 0;
  dropHint.hidden = true;
  if (!video.busy) takeFiles([...e.dataTransfer.files]);
}, true);
async function takeFiles(list) {
  const kind = (f) => (/\.json$/i.test(f.name) ? 'show' : /\.ilda?$/i.test(f.name) ? 'ilda' : /\.(mvr|qxw|xsq)$/i.test(f.name) ? 'rig' : f.type.startsWith('audio/') || /\.(mp3|wav|ogg|oga|opus|m4a|aac|flac|weba)$/i.test(f.name) ? 'song' : null);
  const of = (k) => list.filter((f) => kind(f) === k);
  if (of('show').length) return files.openDropped(of('show')[0]);
  if (of('ilda').length) await importIlda_(of('ilda'));
  if (of('rig').length) return readRigFile(of('rig')[0]);
  if (of('song').length) return takeSong(of('song')[0]);
  if (!of('ilda').length) toast(`"${list[0]?.name}" isn't something this app can open.`, { kind: 'error', ms: 5000 });
}

// ---------- ILDA import (laser frames from other laser software) ----------
// Imported patterns belong to the show: they're saved inside its file and
// undo/redo like any edit (see project.js / ilda.js).
const ildFile = document.createElement('input');
ildFile.type = 'file';
ildFile.accept = '.ild,.ilda';
ildFile.multiple = true;
ildFile.hidden = true;
document.body.appendChild(ildFile);
function importIldaFile() { ildFile.click(); }
ildFile.addEventListener('change', () => {
  const list = [...ildFile.files];
  ildFile.value = '';
  importIlda_(list);
});
async function importIlda_(list) {
  const done = [];
  for (const file of list) {
    try {
      if (file.size > MAX_FILE_BYTES) throw new Error(`it's over ${MAX_FILE_BYTES / 1048576} MB`);
      const { pattern, notes } = importIlda(await file.arrayBuffer(), file.name);
      addImported(pattern);
      done.push(pattern);
      const n = pattern.frames.length;
      toast(`Imported "${pattern.label}": ${n} frame${n === 1 ? '' : 's'}. Find it under Laser patterns → Imported.${notes.length ? ` Note: ${notes.join('; ')}.` : ''}`, { kind: 'ok', ms: 6000 });
    } catch (e) {
      console.warn('ILDA import failed:', e);
      toast(`Couldn't import "${file.name}": ${e.message}`, { kind: 'error', ms: 6000 });
    }
  }
  if (done.length) {
    shell.setWorkspace('program');
    history.record();
  }
}
function removeImportedPattern(key) {
  const pat = patternByKey(key);
  if (!pat) return;
  const n = engine.patternUsers(key).length;
  if (n) {
    toast(`"${pat.label}" is used by ${n} laser clip${n === 1 ? '' : 's'}. Change or delete ${n === 1 ? 'it' : 'them'} first.`, { kind: 'error', ms: 5000 });
    return;
  }
  removeImported(key);
  history.record();
  toast(`Removed "${pat.label}" from this show. Ctrl+Z brings it back.`, { kind: 'ok' });
}

// ---------- Rig / show import (MVR from grandMA3, Vectorworks, Capture…; QLC+; xLights) ----------
// The file is read (import/mvr.js, import/qlc.js), the dialog shows what it
// found and the options, then the rig (and a QLC+ show's cues) are rebuilt as
// one undoable edit.
const MAX_RIG_BYTES = 300 * 1048576; // MVRs carry 3D models inside their GDTFs
const rigFile = document.createElement('input');
rigFile.type = 'file';
rigFile.accept = '.mvr,.qxw,.xsq';
rigFile.hidden = true;
document.body.appendChild(rigFile);
function importRigFile() { rigFile.click(); }
const importRigDialog = new ImportRigDialog({
  types: FIXTURE_TYPES,
  chOf: (key) => fixtureType(key)?.profile?.channelCount ?? 0,
  rigCount: () => rig.fixtures.length,
  rigSpans: () => rig.patch.entries.map((e) => ({ universe: e.universe, startAddress: e.startAddress, channelCount: e.channelCount })),
  room: () => ({ ...room.size }),
  onImport: applyRigImport,
});
rigFile.addEventListener('change', () => {
  const file = rigFile.files[0];
  rigFile.value = '';
  if (file) readRigFile(file);
});
async function readRigFile(file) {
  try {
    if (file.size > MAX_RIG_BYTES) throw new Error(`it's over ${MAX_RIG_BYTES / 1048576} MB`);
    if (/\.qxw$/i.test(file.name)) importRigDialog.open(qlcSource(readQlc(await file.text()), file.name));
    else if (/\.xsq$/i.test(file.name)) importRigDialog.open(xsqSource(readXsq(await file.text()), file.name));
    else importRigDialog.open(mvrSource(await readMvr(await file.arrayBuffer()), file.name));
  } catch (e) {
    console.warn('Rig import failed:', e);
    toast(`Couldn't read "${file.name}": ${e.message}`, { kind: 'error', ms: 6000 });
  }
}
function applyRigImport({ entries, room: size, replace, fit, show = null, replaceCues = true }) {
  deselectAll();
  if (replace) rig.clear();
  if (fit) sizeRoom(size.width, size.depth, size.height);
  let made = 0;
  for (const e of entries) if (rig.restore(e)) made++;
  if (show) addImportedShow(show, replaceCues);
  timeline.render(); // laser track headers name their projectors
  shell.setWorkspace(show && !entries.length ? 'program' : 'build');
  history.record();
  const clashes = entries.length ? rig.patch.collisions().filter(Boolean).length : 0; // only news when we patched
  const parts = [entries.length && `${made} fixture${made === 1 ? '' : 's'}`, show && `"${show.name}" (${show.cues} clip${show.cues === 1 ? '' : 's'})`].filter(Boolean);
  const song = show?.audio.length ? ` Load the song (${show.audio.join(', ')}) to hear it.` : '';
  toast(`Imported ${parts.join(' and ')}.${clashes ? ` ${clashes} overlap in the patch — see the Patch sheet.` : ''}${song} Ctrl+Z undoes it.`, { kind: clashes ? 'info' : 'ok', ms: 7000 });
}

/** A converted show (qlc.js convertShow, xlights.js convertSequence) -> timeline tracks, cues and markers. */
function addImportedShow(show, replaceCues) {
  if (replaceCues) {
    for (const t of [...engine.tracks]) engine.removeTrack(t.id);
    engine.cues.length = 0;
    engine.markers = [];
  }
  for (const t of show.tracks) {
    if (t.groupId === 'lasers') {
      // A DMX laser in QLC+ -> a laser track: beams in the cue's colour, a
      // tunnel when the QLC+ function moved it
      const track = engine.addTrack({ name: t.name, kind: 'laser', mute: t.mute });
      for (const c of t.cues) {
        const moving = c.layers.some(([k]) => k.startsWith('p-'));
        const cue = engine.addLaserCue({ pattern: moving ? 'tunnel' : 'beam-fan', start: c.start, duration: c.duration, track: track.id });
        const col = c.layers.find(([k]) => k === 'c-static' || k === 'c-two');
        if (col) cue.params.color = [...col[1].color];
      }
    } else {
      const track = engine.addTrack({ name: t.name, kind: 'fixture', groupId: t.groupId, mute: t.mute });
      for (const c of t.cues) engine.addCue({ layers: c.layers.map(([k, p]) => makeLayer(k, p)), name: c.name, start: c.start, duration: c.duration, track: track.id });
    }
  }
  if (show.markers?.length) {
    for (const m of show.markers) if (!engine.markers.some((x) => Math.abs(x.t - m.t) < 0.05)) engine.markers.push({ t: m.t, name: m.name });
    engine.markers.sort((a, b) => a.t - b.t);
  }
  if (show.bpm && !audio.buffer) { transport.bpm = show.bpm; topBar.syncBpm(); } // (recorded with the import)
}

// ---------- Commands (Ctrl+K) ----------
function commands() {
  const list = [];
  // words: what else someone might type to find it
  const add = (group, title, run, { keys = '', when = null, words = '' } = {}) => list.push({ group, title, run, keys, when, words });
  const inProgram = (fn) => () => { shell.setWorkspace('program'); fn(); };
  const picked = () => shell.workspace === 'program' && timeline.selection.size > 0;
  // "make it red" means the selected laser clip, or else the lasers you see right now
  const clip = timeline.selected?.kind === 'laser';
  const showing = () => (shell.workspace === 'program' ? timeline.lasersNow() : []);
  const lasers = () => clip ? shell.workspace === 'program' : showing().length > 0;
  const onLasers = (fn) => () => { // (selected again too: the inspector may be showing a light instead)
    if (clip) timeline.selectCues([...timeline.selection], timeline.selected); else timeline.selectCues(showing());
    fn(cueInspector.laser);
  };
  const them = clip ? 'Selected laser clip' : 'Lasers on screen';

  add('Show', 'Play / pause', () => transport.toggle(), { keys: 'Space', words: 'start stop watch' });
  add('Show', 'Stop and go to the start', () => transport.stop(), { words: 'rewind beginning' });
  add('Show', 'Make a show from a song…', () => timeline.pickAudio(makeSongShow), { words: 'music mp3 auto new laser show automatic generate' });
  add('Show', 'Load a song…', () => timeline.pickAudio(), { words: 'music mp3 wav audio import open track' });
  add('Show', 'Make an Auto show from the song', inProgram(autoShow), { words: 'automatic generate pregenerate program lasers' });
  add('Show', 'Auto show: every setting…', () => autoDialog.open(), { when: () => !!audio.buffer, words: 'song map sections mood intensity' });
  for (const [style, where, words] of [['middle', 'in the middle', 'rays beams flow front'], ['stage', 'across the stage', 'sheets shapes tunnels left right']]) add('Show', `Auto show with the lasers ${where}`, inProgram(() => {
    prefs.set('make.style', style);
    setAutoSettings({ ...engine.autoSettings, style }, { record: false });
    pregenerate({ quiet: true });
    showMaker.show('Your Auto show');
  }), { when: () => !!audio.buffer && engine.autoSettings.style !== style, words: `style ${words}` });
  if (VideoExport.possible) add('Show', 'Save as a video…', openVideo, { words: 'export record movie film mp4 youtube share render' });
  add('Show', 'Watch full screen', () => stage.toggle(), { keys: 'F', words: 'fullscreen projector big' });
  for (const m of MOVES) add(them, `${m.label}: ${m.hint.toLowerCase()}`, onLasers((v) => v.toggleMove(m.key)), { when: lasers, words: 'move music beat effect animate' });
  add(them, 'Trail: leave the way it came behind it, or not', onLasers((v) => v.toggleTrail()), { when: lasers, words: 'tail comet streak afterglow fade' });
  add(them, 'Colour: several at once', onLasers((v) => v.mixColours()), { when: lasers, words: 'color mix multicolour multicolor rainbow two different' });
  LASER_COLORS.forEach((c, i) => add(them, `Colour: ${c.name.toLowerCase()}`, onLasers((v) => v.pickColor(i)), { when: lasers, words: 'color change' }));
  add('Edit', 'Undo', () => history.undo(), { keys: 'Ctrl+Z', words: 'back mistake' });
  add('Edit', 'Redo', () => history.redo(), { keys: 'Ctrl+Y' });
  add('Edit', 'Copy the clips', () => timeline.copy(), { keys: 'Ctrl+C', when: picked });
  add('Edit', 'Paste at the playhead', inProgram(() => timeline.paste()), { keys: 'Ctrl+V', when: () => !!timeline.clipboard });
  add('Edit', 'Duplicate the clips', () => timeline.duplicate(), { keys: 'Ctrl+D', when: picked, words: 'copy again repeat' });
  add('Edit', 'Split at the playhead', inProgram(() => timeline.split()), { keys: 'S', words: 'cut slice' });
  add('Edit', 'Select every clip', inProgram(() => timeline.selectAll()), { keys: 'Ctrl+A' });
  add('Edit', 'Delete the selection', deleteSelection, { keys: 'Del', words: 'remove clip cue fixture track marker keyframe' });
  add('Edit', 'Deselect', deselectAll, { keys: 'Esc' });
  add('File', 'Save the show', () => files.save(), { keys: 'Ctrl+S' });
  add('File', 'Save the show as…', () => files.save({ as: true }), { keys: 'Ctrl+Shift+S', words: 'copy' });
  add('File', 'Open a show…', () => files.open(), { keys: 'Ctrl+O', words: 'load file' });
  add('File', 'New show (empty venue)', () => startShow('empty'), { words: 'start blank' });
  add('File', 'Load the demo show', () => startShow('demo'), { words: 'example' });
  add('File', 'Import an ILDA laser file…', importIldaFile, { words: 'ild animation logo' });
  add('File', 'Import a rig (MVR)…', importRigFile, { words: 'grandma vectorworks' });
  add('File', 'Import a QLC+ workspace…', importRigFile, { words: 'qxw' });
  add('File', 'Import an xLights sequence…', importRigFile, { words: 'xsq' });
  for (const w of WORKSPACES) add('Go to', `${w.label} workspace`, () => shell.setWorkspace(w.id), { keys: w.keys, words: w.hint });
  for (const p of allPatterns()) add('Add laser clip', p.label, inProgram(() => timeline.addLaserCueAt(p.key)), { words: 'pattern cue effect' });
  for (const l of LOOKS) add('Add look', l.name, inProgram(() => timeline.addLookAt(l.key)), { words: `${l.hint} lights` });
  for (const e of EFFECTS) add('Add effect', effectShortName(e) + (e.attr === 'color' ? ' (colour)' : e.attr === 'position' ? ' (movement)' : ''), inProgram(() => timeline.addFixtureCueAt(e.key)), { words: 'lights' });
  for (const x of FIXTURE_TYPES) add('Add fixture', x.label, () => { shell.setWorkspace('build'); addFixture(x.key); }, { words: 'light new' });
  add('Timeline', 'Loop the selection or this section', inProgram(() => timeline.toggleLoop()), { keys: 'L', words: 'repeat over again' });
  add('Timeline', 'Add a marker at the playhead', inProgram(() => timeline.addMarker()), { keys: 'M', words: 'section name intro drop' });
  add('Timeline', 'Add a laser track', inProgram(() => timeline.addTrack('laser')));
  add('Timeline', 'Add a lights track', inProgram(() => timeline.addTrack('fixture')), { words: 'fixture' });
  add('Timeline', 'Zoom in', () => timeline.zoom(1.5), { keys: 'Ctrl+wheel', words: 'bigger closer' });
  add('Timeline', 'Zoom out', () => timeline.zoom(1 / 1.5), { words: 'smaller' });
  add('Timeline', 'Fit the whole show', () => timeline.fit(), { words: 'zoom all' });
  add('Timeline', 'Tempo: half as fast', () => scaleTempo(0.5), { words: 'bpm slower halve' });
  add('Timeline', 'Tempo: twice as fast', () => scaleTempo(2), { words: 'bpm faster double' });
  for (const m of engine.markers) add('Go to marker', m.name, () => transport.seek(m.t), { words: 'section jump' });
  add('Tools', 'Select tool', () => setTool('select'), { keys: 'V' });
  add('Tools', 'Move tool', () => setTool('move'), { keys: 'X', words: 'position fixture' });
  add('Tools', 'Rotate tool', () => setTool('rotate'), { keys: 'C', words: 'turn aim fixture' });
  add('View', 'Stand in the audience', () => views.pick('audience'), { words: 'camera crowd' });
  add('View', 'See the figures on a wall', () => views.pick('wall'), { words: 'camera wall shapes patterns what the lasers draw' });
  add('View', 'Look at the room from outside (overview)', () => views.pick('overview'), { words: 'camera' });
  add('View', 'Look from above (plan)', () => views.pick('top'), { words: 'camera top' });
  const haze = (d) => () => { atmosphere.setHaze(atmosphere.haze + d); commit(); };
  add('View', 'More haze', haze(0.2), { words: 'fog smoke beams visible thicker' });
  add('View', 'Less haze', haze(-0.2), { words: 'fog smoke thinner' });
  add('View', 'House light on', () => { atmosphere.setHouse(true); commit(); }, { when: () => !atmosphere.house, words: 'bright room see' });
  add('View', 'House light off', () => { atmosphere.setHouse(false); commit(); }, { when: () => atmosphere.house, words: 'dark room' });
  add('View', 'Show / hide the library', () => shell.togglePanel('left'), { words: 'panel' });
  add('View', 'Show / hide the inspector', () => shell.togglePanel('right'), { words: 'panel' });
  add('View', 'Show / hide the timeline or patch sheet', () => shell.togglePanel('bottom'), { words: 'panel' });
  add('View', 'Switch to Simple mode', () => shell.setPro(false), { when: () => shell.pro, words: 'easy beginner' });
  add('View', 'Switch to Pro mode', () => shell.setPro(true), { when: () => !shell.pro, words: 'advanced keyframes dmx' });
  add('Output', 'Real lights…', () => lightsDialog.open(), { words: 'connect hardware usb dmx adapter enttec open dmxking cable moving head par fixture address channels plug in device art-net node' });
  add('Output', 'Output settings…', () => topBar.openOutput(), { words: 'art-net sacn dmx ip console follow' });
  if (real.possible) {
    add('Output', 'Real lasers…', () => laserDialog.open(), { words: 'connect hardware projector ilda ether dream helios lasercube idn plug in device safety' });
    add('Output', 'Real lasers on', () => switchLasers(true), { when: () => real.state === 'off', words: 'arm output' });
    add('Output', 'Real lasers off', () => switchLasers(false), { keys: 'Esc', when: () => real.armed, words: 'stop emergency disarm' });
  }
  add('Live', 'Blackout on / off', () => live.toggleBlackout(), { keys: 'B', words: 'dark all off' });
  add('Live', 'Auto (live) on', () => { shell.setWorkspace('live'); setAuto(true); }, { keys: 'A', when: () => !engine.auto, words: 'microphone listen dj automatic' });
  add('Live', 'Auto (live) off', () => setAuto(false), { keys: 'A', when: () => !!engine.auto });
  add('Live', 'Reset masters', () => { Object.assign(engine.masters, { dimmer: 1, speed: 1, size: 1 }); live.syncMasters(); }, { words: 'brightness speed size' });
  add('Help', 'Open the user guide', () => guide.open(), { keys: 'F1', words: 'manual how documentation' });
  add('Help', 'Keyboard shortcuts', () => topBar.openHelp(), { keys: '?', words: 'keys' });
  add('Help', 'Take the tour', () => tour.start(), { words: 'tutorial learn' });
  add('Help', 'Show the start screen', () => openWelcome(), { words: 'welcome recent' });
  add('App', 'Settings…', () => settings.open(), { keys: 'Ctrl+,', words: 'preferences options' });
  add('App', 'Theme and colours…', () => settings.open(), { words: 'dark light blackout skin' });
  add('App', 'Check for updates', () => updates.check(), { when: () => updates.available, words: 'version' });
  return list;
}

// ---------- Keyboard shortcuts ----------
/** Keys that work on the timeline (Program). True when it took one. */
function timelineKey(e, k, ctrl) {
  if (ctrl) {
    if (k === 'c') timeline.copy();
    else if (k === 'x') timeline.cut();
    else if (k === 'v') timeline.paste();
    else if (k === 'd') timeline.duplicate();
    else if (k === 'a') timeline.selectAll();
    else return false;
    return true;
  }
  const by = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
  if (by && e.target.type !== 'range') { // Alt: move the clips; else the playhead (Shift: by a bar)
    const beats = by * (e.shiftKey ? 4 : 1), step = 60 / (transport.bpm || 120);
    if (e.altKey) timeline.nudge(beats);
    else transport.seek(snapTime(transport, transport.time + beats * step));
    return true;
  }
  if (e.altKey) return false;
  if (e.key === 'Home') transport.seek(0);
  else if (e.key === 'End') transport.seek(timeline.length);
  else if (k === 's') timeline.split();
  else if (k === 'l') timeline.toggleLoop();
  else return false;
  return true;
}

// Esc switches real lasers off, whatever else it does. (The main process listens for it as well, in case this window hangs.)
window.addEventListener('keydown', (e) => { if (e.key === 'Escape') real.stop(); }, true);
window.addEventListener('keydown', (e) => { // while a video is recorded, nothing but its own buttons
  if (video.busy && !e.target.closest?.('.rec-bar')) { e.preventDefault(); e.stopImmediatePropagation(); }
}, true);
const dialogs = [guide, autoDialog, settings, updates, importRigDialog, video, laserDialog, lightsDialog, channelsDialog];
window.addEventListener('keydown', (e) => {
  if (e.key === 'F1') { e.preventDefault(); if (!guide.isOpen) guide.open(); return; }
  if (e.key === 'Escape') { // (they do this themselves too, but not when the focus has got lost)
    const open = dialogs.find((d) => d.isOpen && d.state !== 'downloading');
    if (open) { e.preventDefault(); open.close(); return; }
  }
  if (palette.isOpen || welcome.isOpen || tour.isOpen || dialogs.some((d) => d.isOpen) || isAsking() || isMenuOpen()) return; // they handle their own keys
  const typing = isTypingTarget(e.target);
  const ctrl = e.ctrlKey || e.metaKey;
  const k = e.key.toLowerCase();

  if (ctrl && k === 's') { e.preventDefault(); if (!e.repeat) files.save({ as: e.shiftKey }); return; }
  if (ctrl && k === 'o') { e.preventDefault(); if (!e.repeat) files.open(); return; }
  if (ctrl && k === 'k') { e.preventDefault(); palette.open(); return; }
  if (ctrl && e.key === ',') { e.preventDefault(); settings.open(); return; }
  if (typing) return; // let text fields keep their keys (incl. native text undo)
  if (e.target.tagName === 'SELECT' && !ctrl && !['Delete', 'Escape'].includes(e.key)) return; // a list just used: letters and arrows are for choosing
  // holding a key down does its thing once (only stepping and undoing go on)
  if (e.repeat && !/^Arrow/.test(e.key) && !(ctrl && (k === 'z' || k === 'y'))) { if (k === ' ') e.preventDefault(); return; }

  if (ctrl && k === 'z' && !e.shiftKey) { e.preventDefault(); history.undo(); return; }
  if (ctrl && (k === 'y' || (k === 'z' && e.shiftKey))) { e.preventDefault(); history.redo(); return; }
  const ws = ctrl && WORKSPACES[Number(k) - 1];
  if (ws) { e.preventDefault(); shell.setWorkspace(ws.id); return; }
  if (shell.workspace === 'program' && timelineKey(e, k, ctrl)) { e.preventDefault(); return; }
  if (ctrl || e.altKey) return;

  // Live workspace: pads on 1–9, ← / → sections, B blackout, F fullscreen.
  if (shell.workspace === 'live') {
    if (/^[1-9]$/.test(e.key)) { live.jump(Number(e.key) - 1); return; }
    if (e.key === 'ArrowLeft') { e.preventDefault(); live.step(-1); return; }
    if (e.key === 'ArrowRight') { e.preventDefault(); live.step(1); return; }
    if (k === 'a') { setAuto(!engine.auto); return; }
  }
  if (k === 'b') { live.toggleBlackout(); return; }
  if (k === 'f') { stage.toggle(); return; }

  switch (k) {
    case 'v': setTool('select'); break;
    case 'x': setTool('move'); break;
    case 'c': setTool('rotate'); break;
    case ' ': e.preventDefault(); transport.toggle(); break; // also stops a focused button re-clicking
    case 'escape': deselectAll(); break;
    case 'm': if (shell.workspace === 'program') timeline.addMarker(); else return; break;
    case '?': topBar.openHelp(); break;
    case '/': if (e.shiftKey) topBar.openHelp(); else return; break; // '?' on layouts that report the base key
    // (not Backspace: right after typing a name it's meant for the text)
    case 'delete': deleteSelection(); break;
    default: return;
  }
});

// ---------- First run: welcome screen + tour ----------
const EMPTY_SHOW = {
  app: 'lightshow-studio', version: DEMO_SHOW.version,
  room: { w: 14, d: 18, h: 6 },
  settings: { bpm: 120, beatOffset: 0, haze: 0.6, brightness: 0.9, house: 'task' },
  fixtures: [],
  tracks: [{ name: 'Laser 1', kind: 'laser', open: true }, { name: 'Lights', kind: 'fixture', groupId: 'all' }],
  cues: [], markers: [], audioName: null,
};

/**
 * Start anew: the demo show or an empty venue, as a fresh document. The show on
 * screen is offered to be saved first (not on first run: it's the demo).
 */
async function startShow(id, { firstRun = false } = {}) {
  if (id === 'open') return files.open();
  if (!firstRun && !(await files.mayLeave())) return false;
  const empty = id === 'empty';
  files.replace(structuredClone(empty ? EMPTY_SHOW : DEMO_SHOW), { name: empty ? 'Untitled show' : DEMO_NAME });
  shell.setWorkspace(empty ? 'build' : 'program');
  views.reset(shell.workspace);
  if (!empty) await demoSongOn(true);
  return true;
}

/** The demo's song, made and listened to (in the background from the start, so "Watch the demo" doesn't wait). */
const demoReady = async () => { const b = await demoSong(audio.ctx); await listenTo(b); return b; };

/** The demo on screen gets its song (if it is still the demo by the time that's ready, and nobody picked another). */
async function demoSongOn(play) {
  if (reading && !play) return; // (the user's own song is on its way)
  const making = play ? toast('Making the demo song…', { ms: 60000 }) : () => {}, turn = songTurn; // (in the background nobody waits for it)
  const buffer = await demoReady();
  making();
  if (turn !== songTurn || project.song?.name !== DEMO_SONG || audio.buffer || video.busy) return; // (the user's own song came first)
  await loadSong({ name: DEMO_SONG, buffer }, { forShow: true });
  if (play) transport.play();
}

const tour = new Tour({ shell, onEnd: () => { prefs.set('toured', true); updates.nudge(); } });
const welcome = new Welcome({
  shell,
  recent: () => window.showBridge?.recent(),
  onRecent: (path) => files.openPath(path),
  onStart: async (id) => {
    prefs.set('welcomed', true);
    if (id === 'song') timeline.pickAudio(makeSongShow);
    else if (id === 'tour') { if (untouchedDemo()) demoSongOn(false); tour.start(); }
    else if (id === 'guide') guide.open();
    else startShow(id);
  },
  onClose: () => { prefs.set('welcomed', true); if (untouchedDemo()) demoSongOn(false); },
});
function openWelcome() {
  if (tour.isOpen) tour.end(false);
  palette.close?.();
  welcome.open();
}

/** What the app opens with: work a crash left behind, else the start screen. */
async function begin() {
  for (let lost; (lost = await files.lost());) { // (several, when it went wrong more than once: the newest first)
    const when = new Date(lost.at).toLocaleString(undefined, { weekday: 'long', hour: '2-digit', minute: '2-digit' });
    const a = await ask({ firm: true, title: `Bring back "${lost.name}"?`, text: `The app closed before your last changes were saved (${when}). Nothing is lost: they were kept for you.`,
      buttons: [{ id: 'no', label: 'Throw them away', danger: true }, { id: 'yes', label: 'Bring them back', primary: true }] });
    if (a === 'yes' && await files.restore(lost)) return;
    if (a !== 'no') break; // (asked again next time)
    await files.forgetLost();
  }
  const first = !prefs.get('welcomed', false);
  if (first && prefs.get('pro', null) === null) shell.setPro(false); // new here: start simple
  if (first || prefs.get('startup.welcome', true)) { transport.seek(HIGHLIGHT); welcome.open(); demoReady(); }
  else demoSongOn(false);
}
views.reset(shell.workspace, { now: true });
shell.onChange(() => views.follow(shell.workspace));
begin();

// Once a week (Settings → Updates), a few seconds after start-up.
updates.startWeekly();

// ---------- Main loop ----------
let last = performance.now(), drawn = last;
/** Real time passed: the show moves on, and what it does goes out to the lights. */
function tick() {
  const now = performance.now(), dt = Math.min((now - last) / 1000, 0.1);
  last = now;
  if (real.testing && !engine.projectors().includes(real.testing)) real.testing = null; // (it has been removed)
  real.sync();
  step(dt);
  real.send(now, { playing: transport.running, dark: welcome.isOpen });
  realLights.send(now, { rest: welcome.isOpen || closing }); // (the demo behind the start screen is for the eyes only)
  return dt;
}

/** Building, not watching: help is drawn into the room (a work light, where a laser points). */
const building = () => shell.workspace === 'build' && !stage.on && !video.busy;

/** The show moves on by dt seconds: clock, Auto, engine. */
function step(dt) {
  // No track loaded: the free-running clock loops over the show (last cue end).
  let last = 0;
  for (const c of engine.cues) last = Math.max(last, c.start + c.duration);
  transport.loopEnd = last;
  transport.update(dt);
  // Feed the current viewport selection to the "Selection" cue group.
  const sel = editTools.selected;
  engine.setSelection(sel ? (sel.mirror ? [sel, sel.mirror] : [sel]) : []);
  engine.aim = real.testing ? [real.testing] : sel?.laser && building() ? [sel, sel.mirror] : null; // the selected laser shows where it points
  engine.beatOffset = transport.beatOffset || 0;
  if (engine.auto) {
    // live Auto: hear the song or the sound input; follow the song's beat while it plays
    const input = engine.autoSettings.source === 'input' && audio.inputOn;
    const bands = input ? audio.inputBands() : audio.bands();
    if (input) { const s = audio.inputSound(); ear.take(s.samples, s.rate, s.lost); }
    autoBeat = input ? ear.run(dt) : transport.running ? transport.beat : autoBeat + (dt * transport.bpm) / 60;
    const sides = projectorSides();
    engine.auto.lanes = sides.lanes;
    engine.auto.tracks = sides.tracks;
    engine.auto.voices = sides.voices;
    engine.auto.leanSign = sides.leanSign;
    feedAuto(sides);
    engine.auto.update({ beat: autoBeat, time: transport.running && !input ? transport.time : null, bands, lean: input ? 0 : audio.lean(), pulse: input ? ear.sure : null, dt, palettes: engine.palettes });
  }
  engine.update(transport.time, transport.bpm, audio.levels(transport.time));
}

/** The room as it is now, dt after the last picture. */
function draw(dt) {
  houseLight.updateWork(building(), video.busy ? 1 : dt);
  for (const f of fixtures) f.update(dt);
  truss.update(fixtures, hangs, camera);
  spots.update(fixtures);
  updateLaserLight(dt, camera, renderer.domElement.height);
  composer.render();
}
// No frames come while the window is minimised, but the show must go on: the
// song is playing and real lights may be listening.
setInterval(() => { if (performance.now() - drawn > 100 && !video.busy) tick(); }, 20);

function animate() {
  requestAnimationFrame(animate);
  if (video.busy) return; // it draws the show itself, picture by picture
  const before = drawn, dt = tick();
  drawn = last;
  sharp.frame(drawn - before);

  timeline.frame();
  cueInspector.frame();
  inspector.frame();
  topBar.frame();
  overlay.frame();
  live.frame();
  autoPanel.frame();
  overlay.drawLaser(engine);

  views.update(dt);
  resize();
  draw(dt);
}
animate();
