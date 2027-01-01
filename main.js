// Electron main process: opens the window and runs DMX hardware I/O on a
// steady 40 Hz tick, independent from the renderer's frame rate (mirrors the
// dedicated-thread design from the Unity version). "Check for updates" lives
// in updater.js; opening, saving and looking after show files in show-files.js;
// writing a recorded show to a video file in video-file.js; real lasers in laser-io.js.

'use strict';

process.env.UV_THREADPOOL_SIZE ??= '12'; // file work and host names share these threads: a server that doesn't answer keeps some of them

const { app, BrowserWindow, ipcMain, powerSaveBlocker, shell } = require('electron');
const os = require('os');
const path = require('path');
const { ArtNetSender, ArtNetReceiver, SacnSender } = require('./dmx-io.js');
const { registerUpdater } = require('./updater.js');
const { registerShowFiles, guardWindow } = require('./show-files.js');
const { registerVideoFile, dropVideo, videoState } = require('./video-file.js');
const { LaserIO } = require('./laser-io.js');

// Only one at a time: two of them would share one safety copy, send two shows to
// the same lights and fight over the Art-Net port. A second start shows the first.
if (!app.requestSingleInstanceLock()) { app.quit(); return; }
app.on('second-instance', () => {
  if (!win) return;
  if (win.isMinimized()) win.restore();
  win.focus();
});
app.on('will-quit', () => app.releaseSingleInstanceLock()); // (a file thread can keep us in memory a while: the next start mustn't wait for it)

let win = null;
let artnetIn = null;
let outputTick = null;

// Latest universe buffers pushed from the renderer (the source of truth
// lives in the renderer's UniverseHub; this is the output-side mirror).
const universes = new Map(); // id -> Uint8Array(512)
const DARK = new Uint8Array(512);

const config = {
  mode: 'internal',        // 'internal' = we generate DMX, 'external' = console drives us
  artnetIp: '127.0.0.1',
  sacn: false,
  output: true,
};

const artnetOut = new ArtNetSender(config.artnetIp);
const sacnOut = new SacnSender();

// ---- real lasers: made when the window first asks for them
let lasers = null, lasersComing = null, awake = null;
const laserIO = () => (lasersComing ??= import('./src/laser/stream.js').then(({ PointStream }) => (lasers = new LaserIO({ PointStream, changed: tellLasers }))));
function tellLasers() {
  if (lasers && win && !win.isDestroyed()) win.webContents.send('laser:state', { list: lasers.list(), states: lasers.states(), armed: lasers.armed });
}
/** Lasers on or off. While they are on the PC doesn't go to sleep: a laser mustn't be left alone with half a picture. */
function armLasers(on) {
  if (!lasers || lasers.armed === !!on) return;
  lasers.arm(on);
  tellLasers(); // (so that the window knows from when on "off" means: switched off again)
  if (on) awake = powerSaveBlocker.start('prevent-display-sleep');
  else if (awake != null) { powerSaveBlocker.stop(awake); awake = null; }
}
setInterval(() => { if (lasers?.armed) tellLasers(); }, 250); // (which of them shine)

/** The window is about to go: real lights and lasers go dark first. */
async function goDark() {
  armLasers(false);
  const page = win?.webContents;
  if (!page || page.isCrashed()) return;
  await Promise.race([new Promise((r) => { ipcMain.once('app:gone', r); page.send('app:bye'); }), new Promise((r) => { setTimeout(r, 600); })]);
}

function createWindow() {
  win = new BrowserWindow({
    width: 1500,
    height: 950,
    minWidth: 1100,  // below this the top bar and three panels can't all fit
    minHeight: 680,
    backgroundColor: '#0d0f12',
    title: 'Lightshow Studio',
    icon: path.join(__dirname, 'src', 'assets', 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      backgroundThrottling: false, // the show runs on (and drives real lights) while the window is minimised
    },
  });
  win.removeMenu();
  // What the window may open without asking: a Helios laser interface on USB (src/laser/helios.js), and serial
  // ports for a USB-DMX adapter (src/dmx/usb-dmx.js; the user picks it from a list, no other port is touched).
  win.webContents.session.setDevicePermissionHandler(({ deviceType, device }) => deviceType === 'serial' || (deviceType === 'usb' && device.vendorId === 0x1209 && device.productId === 0xe500));
  guardWindow(win, videoState, goDark); // asks before closing with unsaved changes, or in the middle of a video
  win.webContents.on('render-process-gone', () => { dropVideo(); armLasers(false); });
  // Real lasers go off with Esc, whatever the window is busy with, and with every window that is loaded anew.
  win.webContents.on('before-input-event', (_e, input) => { if (input.type === 'keyDown' && input.key === 'Escape') armLasers(false); });
  win.webContents.on('did-start-navigation', (_e, _url, inPlace, main) => { if (main && !inPlace) armLasers(false); });
  // Web links (the user guide's, say) open in the system browser, never in an
  // app window; the app window itself never navigates away from the app.
  const isWeb = (url) => /^https?:\/\//i.test(url);
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (isWeb(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => {
    if (url === win.webContents.getURL()) return;
    e.preventDefault();
    if (isWeb(url)) shell.openExternal(url);
  });
  win.loadFile(path.join(__dirname, 'src', 'index.html'));
}

app.whenReady().then(() => {
  registerUpdater();
  registerShowFiles();
  registerVideoFile(() => win);
  createWindow();

  // Art-Net input: lets any console drive the visualizer (External mode).
  try {
    artnetIn = new ArtNetReceiver((universe, data) => {
      if (config.mode !== 'external') return;
      if (win && !win.isDestroyed()) {
        win.webContents.send('dmx:artnet-in', { universe, data });
      }
    });
  } catch (e) {
    console.warn('Art-Net input unavailable (port 6454 busy?):', e.message);
  }

  // A PC that is busy with something else (a render, a virus scan) must not make the lights
  // stutter: this process, which feeds them and does next to nothing besides, goes before
  // ordinary programs. The window's own processes stay ordinary ones.
  try { os.setPriority(os.constants.priority.PRIORITY_HIGH); } catch { /* not allowed to: then it runs like the others */ }

  // 40 Hz hardware output tick. Windows timers are coarse (a plain 25 ms
  // interval fires every 31), so each one is set to when it is due. (By a clock
  // that only runs forward: setting the PC's clock back must not stop the lights.)
  let due = performance.now();
  const tick = () => {
    due += 25;
    const now = performance.now();
    if (due < now - 100) due = now; // (the PC slept)
    outputTick = setTimeout(tick, Math.max(1, due - now));
    if (!config.output || config.mode !== 'internal') return;
    for (const [id, data] of universes) {
      artnetOut.send(id, data);
      if (config.sacn) sacnOut.send(id, data);
    }
  };
  outputTick = setTimeout(tick, 25);
});

ipcMain.on('dmx:universes', (_e, list) => {
  for (const u of list) universes.set(u.id, u.data);
});

ipcMain.on('dmx:config', (_e, cfg) => {
  Object.assign(config, cfg);
  if (cfg.artnetIp) artnetOut.setTarget(cfg.artnetIp);
});

ipcMain.on('laser:look', (_e, on) => laserIO().then((io) => { io.look(!!on); tellLasers(); }));
ipcMain.on('laser:ask', (_e, address) => laserIO().then((io) => io.ask(String(address))));
ipcMain.on('laser:use', (_e, links) => laserIO().then((io) => io.use(links)));
ipcMain.on('laser:arm', (_e, on) => laserIO().then(() => armLasers(on)));
ipcMain.on('laser:pictures', (_e, list) => lasers?.pictures(list));

// The theme's background colour, so a resize or reload doesn't flash dark.
ipcMain.on('app:background', (_e, hex) => {
  if (win && !win.isDestroyed() && /^#[0-9a-f]{6}$/i.test(hex)) win.setBackgroundColor(hex);
});

app.on('window-all-closed', () => {
  // Stop the output tick before closing sockets, or the next tick would call
  // send() on a closed dgram socket and crash the main process on the way out.
  if (outputTick) { clearTimeout(outputTick); outputTick = null; }
  if (config.output && config.mode === 'internal') for (const id of universes.keys()) { artnetOut.send(id, DARK); if (config.sacn) sacnOut.end(id); } // (a node holds what it got last)
  if (artnetIn) artnetIn.close();
  lasers?.close();
  setTimeout(() => { artnetOut.close(); sacnOut.close(); app.quit(); }, 120); // ("off" still has to get to them)
});
