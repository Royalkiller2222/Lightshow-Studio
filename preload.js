// Secure bridge between the renderer and the main process: DMX I/O
// (window.dmxBridge), the app itself — version, updates (window.appBridge) —,
// show files and songs on disk (window.showBridge, see show-files.js) and the file
// a show is recorded into (window.videoBridge, see video-file.js) and real lasers on the
// network (window.laserBridge, see laser-io.js).
'use strict';

const { contextBridge, ipcRenderer, webUtils } = require('electron');

contextBridge.exposeInMainWorld('dmxBridge', {
  /** Push the latest universe buffers for hardware output. */
  pushUniverses: (list) => ipcRenderer.send('dmx:universes', list),

  /** Update I/O config: { mode, artnetIp, sacn, output } */
  setConfig: (cfg) => ipcRenderer.send('dmx:config', cfg),

  /** Subscribe to incoming Art-Net (External console mode). */
  onArtNetIn: (callback) =>
    ipcRenderer.on('dmx:artnet-in', (_event, msg) => callback(msg)),
});

contextBridge.exposeInMainWorld('laserBridge', {
  /** Look for laser interfaces on the network, or stop looking; ask at one address as well. */
  look: (on) => ipcRenderer.send('laser:look', on),
  ask: (address) => ipcRenderer.send('laser:ask', address),
  /** Which of them are used, and how: [{ id, kind, address, set }]. */
  use: (links) => ipcRenderer.send('laser:use', links),
  /** Lasers on / off. */
  arm: (on) => ipcRenderer.send('laser:arm', on),
  /** What they draw now: [{ id, pts: Int16Array }]. */
  pictures: (list) => ipcRenderer.send('laser:pictures', list),
  /** { list: interfaces found, states: how those in use are, armed }. */
  onState: (callback) => ipcRenderer.on('laser:state', (_event, s) => callback(s)),
});

contextBridge.exposeInMainWorld('appBridge', {
  /** This app's version, e.g. "0.18.0". */
  version: () => ipcRenderer.invoke('app:version'),

  /** Ask GitHub for the latest release: { current, version, newer, notes, date, size, page } or { error }. */
  checkForUpdates: () => ipcRenderer.invoke('update:check'),

  /** Download the newer release found by the last check: { path, version } | { cancelled } | { error }. */
  downloadUpdate: () => ipcRenderer.invoke('update:download'),
  cancelDownload: () => ipcRenderer.send('update:cancel'),
  onUpdateProgress: (callback) =>
    ipcRenderer.on('update:progress', (_event, p) => callback(p)),

  /** Run the downloaded installer and quit: { ok } | { dryRun, path } | { error }. */
  installUpdate: () => ipcRenderer.invoke('update:install'),

  /** The window is about to close: what has to happen before (real lights go dark). */
  onBye: (callback) => ipcRenderer.on('app:bye', async () => { try { await callback(); } finally { ipcRenderer.send('app:gone'); } }),

  /** The window's background colour (follows the theme). */
  setBackground: (hex) => ipcRenderer.send('app:background', hex),
});

// The video file being written. Answers: what it did, { cancelled } or { error: 'why' }.
contextBridge.exposeInMainWorld('videoBridge', {
  /** Ask where the video goes ({ name, ext }) and start the file: { name }. */
  begin: (video) => ipcRenderer.invoke('video:begin', video),
  /** The next piece of it (an ArrayBuffer). */
  write: (piece) => ipcRenderer.invoke('video:write', piece),
  /** Done: { keep: true } finishes the file ({ name, bytes }), else it is thrown away. */
  end: (how) => ipcRenderer.invoke('video:end', how),
  /** Show the last video in its folder. */
  show: () => ipcRenderer.send('video:show'),
});

// Where a picked or dropped file is on disk ('' when it isn't a real file). Only
// a File from the user has a path, so the page can't make one up.
const pathOf = (file) => { try { return webUtils.getPathForFile(file); } catch { return ''; } };

// Every call answers with what it did, { cancelled }, or { error: 'why' }.
contextBridge.exposeInMainWorld('showBridge', {
  /** Ask for a show file: { path, name, text }. */
  open: () => ipcRenderer.invoke('show:open'),
  /** Open one of the recent shows: { path, name, text }. */
  openPath: (path) => ipcRenderer.invoke('show:open-path', path),
  /** Save { path (null = ask where), name, text, song }: { path, name }. */
  save: (show) => ipcRenderer.invoke('show:save', show),
  /** A show was opened and works: put it at the top of the recent list. */
  opened: (show) => ipcRenderer.invoke('show:opened', show),
  /** [{ path, name, at, song, missing }], newest first. */
  recent: () => ipcRenderer.invoke('show:recent'),
  forget: (path) => ipcRenderer.invoke('show:forget', path),

  /** Keep a safety copy of a show with unsaved changes ({ name, path, text }), or drop it. */
  keepCopy: (copy) => ipcRenderer.invoke('show:copy', copy),
  dropCopy: () => ipcRenderer.invoke('show:drop-copy'),
  /** Unsaved work a crashed run left behind: { name, path, at, text } or null. */
  findLost: () => ipcRenderer.invoke('show:find-lost'),
  dropLost: () => ipcRenderer.invoke('show:drop-lost'),

  /** Tell the window whether closing it would lose something. */
  setState: (state) => ipcRenderer.send('show:state', state),
  /** The window is about to close: finish what is being typed (and say so with setState). */
  onSettle: (callback) => ipcRenderer.on('show:settle', () => { callback(); ipcRenderer.send('show:settled'); }),
  /** The user chose "Save" while closing: save, then answer savedNow(true / false). */
  onSaveNow: (callback) => ipcRenderer.on('show:save-now', () => { ipcRenderer.send('show:save-heard'); callback(); }),
  savedNow: (ok) => ipcRenderer.send('show:saved-now', ok),

  /** Open a show file dropped on the window (a File): { path, name, text }. */
  openDropped: (file) => ipcRenderer.invoke('show:open-dropped', pathOf(file)),
  /** Remember where the song in this File lives, so its shows can load it again. */
  rememberSong: (file, duration) => ipcRenderer.invoke('song:remember', { path: pathOf(file), name: file.name, duration }),
  /** A show's song { name, duration, show (the show file) }: { path, name, data } or { missing }. */
  readSong: (song) => ipcRenderer.invoke('song:read', song),
});
