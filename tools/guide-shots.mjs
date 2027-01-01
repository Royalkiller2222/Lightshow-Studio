// Takes every picture of the user guide from the running app, so they can be
// taken again whenever something on screen changes:
//
//   node tools/guide-shots.mjs              all of them (about a minute)
//   node tools/guide-shots.mjs build live   only these groups (see SHOTS)
//
// Pictures with light in them are WebP (a sixth of the size), windows full of
// text are PNG. The song in them is the demo's own, under another name: never
// use a real one, the guide is public. The lasers in `real` are made up
// (test/lib/lasers.mjs), and so is the USB adapter: nothing real is switched on.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { makeSong } from '../src/demo/song.js';
import { etherDream, idnProjector, laserCube } from '../test/lib/lasers.mjs';
import { APP, sleep, withApp } from './drive.mjs';

const OUT = path.join(APP, 'guide/img'), WEBP = 90;
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'lightshow-guide-'));
const SONG = path.join(TMP, 'My song.wav'), QLC = path.join(APP, 'test/lib/club-rig.qxw');
const OPTS = { shots: OUT, expose: ['engine', 'transport', 'audio', 'shell', 'timeline', 'showMaker', 'updates', 'fixtures', 'real', 'laserDialog', 'realLights', 'lightsDialog', 'channelsDialog', 'changeLasers'] };

// ---------------------------------------------------------------- material
function writeSong() {
  const { left: l, right: r, sampleRate: rate } = makeSong(), n = l.length, b = Buffer.alloc(44 + n * 4);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 4, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(2, 22);
  b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * 4, 28); b.writeUInt16LE(4, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 4, 40);
  for (let i = 0; i < n; i++) { b.writeInt16LE(Math.round(l[i] * 32767), 44 + i * 4); b.writeInt16LE(Math.round(r[i] * 32767), 46 + i * 4); }
  fs.writeFileSync(SONG, b);
}

// ------------------------------------------------------------------ helpers
/** Play up to a bar and stop there (moving heads need time to get where they point). */
const at = async (a, bar) => {
  await a.js(async (bar) => {
    const t = (bar * 240) / T.transport.bpm, t0 = performance.now();
    T.transport.seek(Math.max(0, t - 1.4));
    T.transport.play();
    while (T.transport.time < t && performance.now() - t0 < 6000) await new Promise((r) => requestAnimationFrame(r));
    T.transport.pause();
  }, bar);
  await sleep(500);
  await a.js(() => document.querySelectorAll('.toast').forEach((t) => t.remove()));
};
const demo = async (a, workspace = 'program') => {
  await a.waitFor(() => !!T.audio.buffer, 20000);
  await a.js((w) => { T.transport.pause(); T.shell.setWorkspace(w); }, workspace);
  await sleep(900);
};
const ownSong = async (a) => {
  await demo(a);
  await a.dropFiles(700, 300, SONG);
  await a.waitFor(() => T.showMaker.isOpen, 40000);
  await sleep(500);
  await a.js(() => T.transport.pause());
};
const select = (a, what) => a.js((w) => T.timeline.selectCue(T.engine.cues.find((c) => c.pattern === w || c.name === w)), what);
/** The inspector and a strip of the 3D view beside it. */
const inspector = async (a, name, strip) => { const r = await a.rect('#right'); await a.shot(name, { clip: [r.x - strip, r.y, r.w + strip, r.h], webp: WEBP }); };
/** The 3D view alone, as full screen shows it (a window that is off the screen can't have the real thing). */
const alone = async (a, name) => {
  const view = (on) => a.js((on) => { for (const c of ['stage', 'stage-rest']) document.body.classList.toggle(c, on); window.dispatchEvent(new Event('resize')); }, on);
  await view(true);
  await sleep(700);
  await a.shot(name, { webp: 82 });
  await view(false);
  await sleep(200);
};
const dialog = (a, name) => a.shot(name, { clip: '.ad:not([hidden])', pad: 8 });

// ----------------------------------------------------------------- pictures
const SHOTS = {
  async start() {
    await withApp({ ...OPTS, fresh: true }, async (a) => {
      await sleep(3500);
      await a.shot('start', { webp: WEBP });
      await a.click('[data-start="song"]');
      await a.file('[data-role="audio-file"]', SONG);
      await a.waitFor(() => T.showMaker.isOpen, 40000);
      await at(a, 14.8);
      await a.shot('maker', { webp: WEBP });
      await a.shot('maker-bar', { clip: '.vo-make', pad: 14 });
      // the same song in both styles, over the whole window
      await at(a, 21.1);
      await alone(a, 'middle');
      await a.js(() => [...document.querySelectorAll('.vo-make button')].find((b) => b.textContent.trim() === 'Stage').click());
      await at(a, 14.55);
      await alone(a, 'stage');
    });
  },
  async program() {
    await withApp(OPTS, async (a) => {
      await demo(a);
      await at(a, 34.05);
      await a.shot('program', { webp: WEBP });
      await at(a, 14.05);
      await a.shot('timeline', { clip: '#bottom' });
      await a.key('k', 2);
      await a.type('make it spin');
      await sleep(400);
      await a.shot('search', { webp: WEBP });
      await a.key('Escape');
      await at(a, 13.05); // the parts of the window, with their names over them
      await a.js(() => {
        document.head.insertAdjacentHTML('beforeend', '<style>.gd{position:fixed;z-index:9999;pointer-events:none;border:2px solid #ffd23f;border-radius:10px;box-shadow:0 0 0 1px rgba(0,0,0,.6)}.gd b{position:absolute;background:#ffd23f;color:#111;font:600 17px "Segoe UI",sans-serif;padding:5px 14px 6px;border-radius:8px;left:50%;top:50%;transform:translate(-50%,-50%);white-space:nowrap;box-shadow:0 2px 10px rgba(0,0,0,.6)}</style>');
        for (const [sel, name, left = '50%'] of [['#topbar', 'Top bar', '69%'], ['#left', 'Library'], ['#center', '3D view'], ['#right', 'Inspector'], ['#bottom', 'Timeline', '30%']]) {
          const r = document.querySelector(sel).getBoundingClientRect();
          document.body.insertAdjacentHTML('beforeend', `<div class="gd" style="left:${r.left + 3}px;top:${r.top + 3}px;width:${r.width - 6}px;height:${r.height - 6}px"><b style="left:${left}">${name}</b></div>`);
        }
      });
      await a.shot('window', { webp: WEBP });
    });
  },
  async clips() {
    await withApp({ ...OPTS, size: [1440, 1330] }, async (a) => {
      await demo(a);
      await select(a, 'tunnel');
      await at(a, 14.05);
      await inspector(a, 'clip', 460);
      await select(a, 'Fast sweep');
      await at(a, 33.1);
      await inspector(a, 'look', 620);
    });
  },
  async curves() {
    await withApp({ ...OPTS, prefs: { pro: true } }, async (a) => {
      await demo(a);
      const row = await a.js(() => { const c = T.engine.cues.find((x) => x.pattern === 'beam-ring' && x.anim?.size); T.timeline.selectCue(c); return T.engine.tracks.findIndex((t) => t.id === c.track); });
      await a.click('[data-act-trk="open"]', { nth: row });
      await a.js(() => T.timeline.zoom(5));
      await at(a, 9.5);
      await a.js(() => { T.timeline.t0 = (6.6 * 240) / T.transport.bpm; T.timeline._viewChanged(); });
      await sleep(300);
      await a.shot('curves', { clip: '#bottom' });
    });
  },
  async build() {
    await withApp(OPTS, async (a) => {
      await demo(a, 'build');
      await at(a, 14.05);
      await a.click('#patchsheet tr[data-i="1"] td');
      await sleep(500);
      await a.shot('build', { webp: WEBP });
      await a.js(() => T.shell.setPro(true));
      await sleep(600);
      await a.shot('patch', { clip: '#bottom' });
    });
  },
  async live() {
    await withApp(OPTS, async (a) => {
      await ownSong(a);
      await a.js(() => T.showMaker.hide());
      await a.click('[data-act="video"]');
      await sleep(300);
      await dialog(a, 'video');
      await a.key('Escape');
      await a.js(() => T.shell.setWorkspace('live'));
      await sleep(500);
      await a.click('[data-act="auto"]');
      await at(a, 14.7);
      await a.js(() => T.transport.play());
      await sleep(250);
      await a.shot('live', { webp: WEBP });
    });
  },
  async auto() {
    await withApp({ ...OPTS, size: [1440, 1000] }, async (a) => {
      await ownSong(a);
      await a.click('.vo-make [data-act="more"]');
      await sleep(400);
      await a.js(() => [...document.querySelectorAll('.ad-sec')].find((b) => /Drop/.test(b.textContent)).click());
      await sleep(300);
      await dialog(a, 'auto');
    });
  },
  async dialogs() {
    const prefs = { 'startup.welcome': true, 'updates.auto': true, 'updates.last': Date.now() - 2 * 864e5 };
    await withApp({ ...OPTS, size: [1440, 1000], prefs }, async (a) => {
      await a.key('Escape');
      await demo(a, 'build');
      await a.file('input[type=file][accept*="qxw"]', QLC);
      await sleep(700);
      await dialog(a, 'import');
      await a.key('Escape');
      await a.js(() => T.shell.setPro(true));
      await sleep(300);
      await a.click('#topbar [data-role="output"]');
      await a.js(() => document.activeElement.blur());
      await sleep(300);
      await a.shot('output', { clip: [700, 0, 740, 296] });
      await a.key('Escape');
      await a.js(() => T.shell.setPro(false));
      await a.key(',', 2);
      await sleep(400);
      await dialog(a, 'settings');
      await a.click('[data-theme-id="custom"]');
      await sleep(300);
      const r = await a.rect('.ad:not([hidden])');
      await a.shot('theme-custom', { clip: [r.x - 8, r.y - 8, r.w + 16, 494] });
      await a.click('[data-theme-id="dark"]');
      await a.key('Escape');
      // the update window, with this version's own notes
      const [now, before] = fs.readFileSync(path.join(APP, 'CHANGELOG.md'), 'utf8').split(/^## v/m).slice(1);
      const [, version, date] = /^(\S+) — (\S+)/.exec(now);
      await a.js((info) => T.updates.open(info), { newer: true, version, current: before.split(' ')[0], date: `${date}T12:00:00`, notes: now.slice(now.indexOf('\n')), size: 80.9 * 1048576, page: '#' });
      await sleep(300);
      await dialog(a, 'update');
    });
  },
  async real() {
    const made = await Promise.all([etherDream({ tcp: 7765, udp: 7654 }), idnProjector({ port: 7255 }), laserCube({ cmd: 45457, data: 45458 })]);
    try {
      await withApp({ ...OPTS, size: [1440, 1000] }, async (a) => {
        await demo(a);
        await a.js(() => T.changeLasers({ above: true })); // (the way it is meant with real ones)
        await at(a, 14.05);
        await a.js(() => { T.laserDialog.open(); T.real.ask('127.0.0.1'); });
        await a.waitFor(() => T.real.devices.length === 3, 8000);
        await a.js(() => { const d = T.real.devices; T.real.places().forEach((p, i) => T.real.connect(p, d[i])); T.laserDialog.openId = d[0].id; T.laserDialog.render(true); });
        await a.waitFor(() => T.real.states.size === 3 && [...T.real.states.values()].every((s) => s.state === 'ready'), 8000);
        await sleep(400);
        await a.js(() => { document.querySelectorAll('.rl-found span').forEach((s, i) => { s.textContent = s.textContent.replace('127.0.0.1', `192.168.1.${40 + i}`); }); document.activeElement.blur(); });
        await dialog(a, 'real-lasers');
        await a.js(() => {
          T.laserDialog.close();
          const { usb } = T.realLights;
          Object.assign(usb, { look() {}, _send() {}, link: { id: 'x', name: 'USB adapter (FTDI)' }, list: [{ id: 'x', name: 'USB adapter (FTDI)' }], now: { state: 'on', kind: 'pro' } });
          T.lightsDialog.open();
          document.activeElement.blur();
        });
        await sleep(300);
        await dialog(a, 'real-lights');
        await a.js(() => {
          T.lightsDialog.close();
          const d = T.channelsDialog, head = T.fixtures.find((f) => f.typeKey === 'moving-head');
          d.open(head);
          d.now = { name: 'Spot 110, 14 channels', list: [['Pan'], ['Pan fine'], ['Tilt'], ['Tilt fine'], ['fixed', 0], ['Dimmer'], ['fixed', 255], ['Red'], ['Green'], ['Blue'], ['White'], ['Zoom'], ['fixed', 0], ['fixed', 0]], pan: 540, tilt: 210, panBack: false, tiltBack: true };
          d.render();
          document.activeElement.blur();
        });
        await sleep(200);
        await dialog(a, 'channels');
      });
    } finally { for (const m of made) await m.close?.(); }
  },
  async light() {
    await withApp({ ...OPTS, prefs: { theme: 'light' } }, async (a) => {
      await demo(a);
      await select(a, 'tunnel');
      await at(a, 14.05);
      await a.shot('theme-light', { webp: WEBP });
    });
  },
};

writeSong();
const wanted = process.argv.slice(2), todo = Object.keys(SHOTS).filter((k) => !wanted.length || wanted.includes(k));
let failed = 0;
// two windows at a time: more would only slow each other down (GUIDE_JOBS=1 on a busy computer)
await Promise.all(Array.from({ length: Number(process.env.GUIDE_JOBS) || 2 }, async () => {
  for (let k; (k = todo.shift());) {
    try { await SHOTS[k](); console.log(k, 'ok'); } catch (e) { failed++; console.log(k, 'FAILED:', e.message); }
  }
}));
fs.rmSync(TMP, { recursive: true, force: true });
process.exitCode = failed ? 1 : 0;
