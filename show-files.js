// Electron main process: show files on disk, so nobody loses a show.
//
//   Save / Save as / Open   real files: Save writes back to the same one. A
//                           file is written next to the old one first and then
//                           swapped in, so a crash can't leave half a show.
//   Recent shows            the last few, for the start screen.
//   Safety copy             while a show has unsaved changes a copy is kept in
//                           the app's own folder; if the app or the PC dies it
//                           is offered back at the next start.
//   Closing                 with unsaved changes asks: Save, Don't save, Cancel.
//                           If the page has crashed: start it again, nothing lost.
//   Songs                   a show file holds the song's name and length, not
//                           the song. This PC remembers where each song was
//                           loaded from (outside the show file, so sharing a
//                           show doesn't share your folders) and reads it again
//                           on opening; a song next to the show file works too.
//
// The page can't touch the disk itself, and doesn't get to name files freely
// either: it can only write to a path the user chose in a dialog (or opened),
// and only read shows from there and songs the user has picked before.
//
// The lights run from this process too (main.js), 40 times a second. So nothing
// here makes it wait for a disk: a stick that has to wake up, or a server that is
// switched off, can take many seconds to answer.

'use strict';

const { app, dialog, ipcMain } = require('electron');
const fs = require('fs');
const path = require('path');

const disk = fs.promises;
const FILTER = [{ name: 'Lightshow Studio show', extensions: ['json'] }];
const SONG = /\.(mp3|wav|ogg|oga|opus|m4a|aac|flac|webm|mp4|weba)$/i;
const MAX_SONG = 1024 * 1048576;
const MAX_SHOW = 256 * 1048576;
const MAX_RECENT = 8;
const MAX_SONGS = 500;

let win = null;
const allowed = new Set();   // show files the user picked in this session, or that are in the recent list
let state = { dirty: false, name: 'Untitled show' }; // told by the page
let leaving = false;         // the user said yes to closing
let saving = null;           // { heard(), done(ok) } while we wait for the page to save before closing

const inUser = (name) => path.join(app.getPath('userData'), name);
const RECENT = () => inUser('recent-shows.json');
const COPY = () => inUser('unsaved-show.json'); // this run's safety copy…
const LOST = /^lost-show.*\.json$/;             // …and the ones earlier runs left behind
const SONGS = () => inUser('songs.json');

const key = (p) => path.resolve(p).toLowerCase();
const nameOf = (file) => path.basename(file).replace(/\.json$/i, '');
/** A whole path to a file: C:\… or, on a network, \\server\share\… (but no \\?\ or \\.\ devices). */
const isPath = (p) => typeof p === 'string' && path.isAbsolute(p) && !/^[\\/]{2}[?.]/.test(p) && !p.includes('\0');
const sleep = (ms, v) => new Promise((r) => { setTimeout(r, ms, v); });

const QUICK = 700;       // ms a disk gets to say whether a file is there, when somebody waits for a list
const asked = new Map(); // drive or server -> { last (the question before), silent (it hasn't answered in time) }
/**
 * Is it there? null when the disk hasn't answered after `ms`. The question goes
 * on in the background then, for half a minute with a server that is off, and
 * keeps one of the few threads all file work shares. So each drive or server gets
 * one question at a time. While it is silent a quick question isn't even asked;
 * whoever has the time (ms) waits for its last answer first: it may be a disk
 * that is only waking up.
 */
async function there(p, ms = QUICK) {
  const root = path.parse(path.resolve(p)).root.toLowerCase(), r = asked.get(root) ?? { last: Promise.resolve(), silent: false };
  asked.set(root, r);
  if (r.silent && ms > QUICK) { const t = Date.now(); await Promise.race([r.last, sleep(ms)]); ms = Math.max(QUICK, ms - (Date.now() - t)); }
  if (r.silent) return null;
  let done = false;
  const answer = r.last = r.last.then(() => disk.access(p)).then(() => true, () => false).then((v) => { done = true; r.silent = false; return v; });
  return Promise.race([answer, sleep(ms, null).then(() => { if (!done) r.silent = true; return null; })]);
}

function readJson(file, fallback) { // (the app's own small files)
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return fallback; }
}

const queues = new Map();
/** One thing after the other, per file: two writes can't meet, and a copy can't come back after it was dropped. */
function inTurn(file, fn) {
  const k = key(file), p = (queues.get(k) ?? Promise.resolve()).then(fn), quiet = p.catch(() => {});
  queues.set(k, quiet);
  quiet.then(() => { if (queues.get(k) === quiet) queues.delete(k); });
  return p;
}

const BUSY = ['EPERM', 'EACCES', 'EBUSY'];
/** Write-protected: trying again won't help. */
const isLocked = (file) => disk.access(file, fs.constants.W_OK).then(() => false, (e) => e.code !== 'ENOENT');
/**
 * Write a file in one step: never leaves a half-written one behind. It is really
 * on the disk before it takes the old one's place, so a power cut can't swap in
 * an empty file. make: () => its text, asked for when it is this write's turn
 * (null: never mind).
 */
function writeSafely(file, make) {
  return inTurn(file, async () => {
    const text = make(), tmp = `${file}.${process.pid}.tmp`;
    if (text == null) return;
    try {
      const f = await disk.open(tmp, 'w');
      try { await f.writeFile(text); await f.sync(); } finally { await f.close(); }
      for (let i = 0; ; i++) {
        try { await disk.rename(tmp, file); return; } catch (e) { if (i > 9 || !BUSY.includes(e.code) || await isLocked(file)) throw e; }
        await sleep(80); // a virus scanner or a cloud folder has the old one open, only ever for a moment
      }
    } catch (e) {
      await disk.rm(tmp, { force: true }).catch(() => {});
      throw e;
    }
  });
}
const drop = (file) => inTurn(file, () => disk.rm(file, { force: true })).catch(() => { /* nothing to drop */ });

// ---------------------------------------------------------------- recent
function recent() {
  const list = readJson(RECENT(), []);
  return (Array.isArray(list) ? list : []).filter((r) => r && isPath(r.path)).slice(0, MAX_RECENT);
}
const setRecent = (change) => writeSafely(RECENT(), () => JSON.stringify(change(recent()))).catch((e) => console.warn('[shows] recent list:', e.message));
function remember(file, song) {
  allowed.add(key(file));
  const one = { path: file, name: nameOf(file), at: Date.now(), song: typeof song === 'string' ? song : null };
  return setRecent((list) => [one, ...list.filter((r) => key(r.path) !== key(file))].slice(0, MAX_RECENT));
}
const forget = (file) => setRecent((list) => list.filter((r) => key(r.path) !== key(file)));

/** The recent shows, and which are missing (on a disk that doesn't answer they stay on offer). */
async function recentNow() {
  const out = [];
  for (const r of recent()) out.push({ ...r, missing: await there(r.path) === false });
  return out;
}

/** Where the file dialogs start: next to the last show. */
async function lastFolder() {
  const last = recent()[0], dir = last && path.dirname(last.path);
  return dir && await there(dir) ? dir : app.getPath('documents');
}

// ------------------------------------------------------------- open / save
async function read(file) {
  if ((await disk.stat(file)).size > MAX_SHOW) throw new Error('the file is too big to be a show');
  const text = (await disk.readFile(file, 'utf8')).replace(/^\uFEFF/, ''); // (some editors put a mark in front)
  return { path: file, name: nameOf(file), text };
}

async function openShow() {
  const r = await dialog.showOpenDialog(win, { title: 'Open a show', defaultPath: await lastFolder(), filters: FILTER, properties: ['openFile'] });
  if (r.canceled || !r.filePaths.length) return { cancelled: true };
  allowed.add(key(r.filePaths[0]));
  return read(r.filePaths[0]);
}

async function openPath(file) {
  if (!isPath(file) || !(allowed.has(key(file)) || recent().some((x) => key(x.path) === key(file)))) throw new Error('that file was not picked here');
  allowed.add(key(file));
  const found = await there(file, 8000);
  if (found) return read(file);
  if (found === false && await there(path.dirname(file))) { forget(file); throw new Error('the file is not there any more'); }
  throw new Error("its folder can't be reached. Is it on a stick or a network drive that isn't connected?");
}

/** A show file the user dropped on the window (the preload only sends real files' paths). */
function openDropped(file) {
  if (!isPath(file) || !/\.json$/i.test(file)) throw new Error('that is not a show file');
  allowed.add(key(file));
  return read(file);
}

/** { path (null = ask), name, text, song } -> { path, name } | { cancelled } */
async function saveShow({ path: file, name, text, song } = {}) {
  if (typeof text !== 'string' || text.length > MAX_SHOW) throw new Error('nothing to save');
  let to = isPath(file) && allowed.has(key(file)) ? file : null;
  if (!to) {
    const clean = String(name || 'Untitled show').replace(/[\\/:*?"<>|\x00-\x1f]+/g, '-').replace(/[. ]+$/, '').slice(0, 120) || 'Untitled show';
    const r = await dialog.showSaveDialog(win, { title: 'Save the show', defaultPath: path.join(await lastFolder(), `${clean}.json`), filters: FILTER });
    if (r.canceled || !r.filePath) return { cancelled: true };
    to = /\.json$/i.test(r.filePath) ? r.filePath : `${r.filePath}.json`;
  }
  await writeSafely(to, () => text);
  remember(to, song);
  dropCopy();
  return { path: to, name: nameOf(to) };
}

// ------------------------------------------------------------- safety copy
async function keepCopy(copy) {
  if (!copy || typeof copy.text !== 'string' || copy.text.length > MAX_SHOW) return;
  const text = JSON.stringify({ name: String(copy.name || 'Untitled show'), path: isPath(copy.path) ? copy.path : null, at: Date.now(), text: copy.text });
  await writeSafely(COPY(), () => (leaving ? null : text));
}
const dropCopy = () => drop(COPY());
/**
 * At start-up: a copy still lying there means the last run ended badly. It moves
 * out of the way (this run writes its own) and stays until the user decides.
 */
function setAsideCopy() { try { if (fs.existsSync(COPY())) fs.renameSync(COPY(), inUser(`lost-show-${Date.now()}.json`)); } catch (e) { console.warn('[shows] safety copy:', e.message); } }
let offered = null; // the file findLost() last told the page about
/** The newest copy a run left behind: { name, path, at, text }, or null. */
async function findLost() {
  const all = fs.readdirSync(app.getPath('userData')).filter((f) => LOST.test(f)).map((f) => ({ f: inUser(f), c: readJson(inUser(f), null) })).filter((x) => typeof x.c?.text === 'string');
  if (!all.length) return null;
  const { f, c } = all.reduce((a, b) => (Number(b.c.at) > Number(a.c.at) ? b : a));
  offered = f;
  if (isPath(c.path) && await there(c.path) !== false) allowed.add(key(c.path)); // it was saved there before
  return c;
}
/** The user has decided on that one. */
const dropLost = () => (offered ? drop(offered) : null);

// ------------------------------------------------------------------- songs
const songKey = (name, duration) => `${String(name).toLowerCase()}|${Math.round(Number(duration) || 0)}`;
function songs() {
  const list = readJson(SONGS(), []);
  return (Array.isArray(list) ? list : []).filter((s) => s && typeof s.k === 'string' && isPath(s.path));
}

/** The user loaded a song from `path`: remember where it lives. */
async function rememberSong({ path: file, name, duration } = {}) {
  if (!isPath(file) || !SONG.test(file) || !name) return false;
  const k = songKey(name, duration);
  await writeSafely(SONGS(), () => JSON.stringify([{ k, path: file }, ...songs().filter((s) => s.k !== k)].slice(0, MAX_SONGS)));
  return true;
}

/** A show's song: where it was loaded from last time, else a file of that name next to the show. */
async function readSong({ name, duration, show } = {}) {
  if (!name) return { missing: true };
  // the same name and length, give or take a second (both were rounded on the way); an older show file has no length
  const start = `${String(name).toLowerCase()}|`, off = (s) => (duration ? Math.abs(Number(s.k.slice(start.length)) - duration) : 0);
  const tries = songs().filter((s) => s.k.startsWith(start) && off(s) <= 1).sort((a, b) => off(a) - off(b)).map((s) => s.path);
  if (isPath(show) && allowed.has(key(show))) tries.push(path.join(path.dirname(show), path.basename(String(name))));
  for (const p of tries) {
    if (!SONG.test(p) || !(await there(p, 12000))) continue; // (a sleeping disk needs its time)
    try {
      const st = await disk.stat(p);
      if (st.isFile() && st.size <= MAX_SONG) return { path: p, name: path.basename(p), data: await disk.readFile(p) };
    } catch { /* the next one */ }
  }
  return { missing: true };
}

// ----------------------------------------------------------------- closing
/** Ask in a window of its own: the number of the button. */
const box = async (o) => (win ? (await dialog.showMessageBox(win, { title: 'Lightshow Studio', noLink: true, ...o })).response : null);

/**
 * Called with every window: asks before unsaved work is thrown away.
 * video: { isMaking() (is one being made?), ending() (a promise while a finished one gets its name) }.
 */
function guardWindow(w, video, bye = async () => {}) {
  win = w;
  let said = false;
  w.on('close', async (e) => {
    if (said) return;
    e.preventDefault();
    if (!leaving) { askToLeave(video); return; }
    said = true;
    await bye();
    if (!w.isDestroyed()) w.close();
  });
  w.on('closed', () => { if (win === w) win = null; });
  w.webContents.on('render-process-gone', (_e, { reason }) => { if (reason !== 'clean-exit') afterCrash(); });
}

let settle = null;
/**
 * Have the page finish what is still being typed, and say where it stands (state):
 * a field only counts once it is left. A page that doesn't answer: what it said last holds.
 */
async function settled() {
  const page = win?.webContents;
  if (!page || page.isCrashed()) return;
  await Promise.race([new Promise((r) => { settle = r; page.send('show:settle'); }), sleep(1200)]);
}
/** Everything that is being written right now, to its end (a disk that never answers gets half a minute). */
async function written(video) {
  const open = [...queues.values(), video.ending()].filter(Boolean);
  if (!open.length) return;
  await Promise.race([Promise.all(open), sleep(30000)]);
  await sleep(60); // (the page hears of it…)
  await settled(); // (…and tells us)
}

/** Have the page save. True or false is what it says; null: it doesn't answer any more. */
function saveNow() {
  return new Promise((resolve) => {
    const page = win.webContents;
    const done = (v) => { clearTimeout(timer); page.off('render-process-gone', gone); saving = null; resolve(v); };
    const gone = () => done(null), timer = setTimeout(gone, 15000);
    if (page.isCrashed()) { gone(); return; }
    saving = { heard: () => clearTimeout(timer), done };
    page.once('render-process-gone', gone);
    page.send('show:save-now');
  });
}

let asking = false;
async function askToLeave(video) {
  if (asking || !win) return;
  asking = true;
  try {
    await settled();
    await written(video);
    if (video.isMaking() && await box({
      type: 'question', message: 'Stop making the video?', detail: "It isn't finished. If you close the app now, there will be no video.",
      buttons: ['Keep making it', 'Stop and close'], defaultId: 0, cancelId: 0,
    }) !== 1) return;
    if (state.dirty) {
      const answer = await box({
        type: 'warning', message: `Save the changes to "${state.name}"?`, detail: "If you don't, everything since the last save is lost.",
        buttons: ['Save', "Don't save", 'Cancel'], defaultId: 0, cancelId: 2,
      });
      if (answer !== 0 && answer !== 1) return;
      const saved = answer === 1 || await saveNow();
      if (saved === false) return; // cancelled in the file dialog, or it failed (the page says why)
      if (saved === null) { // the page is dead. The safety copy stays, for the next start
        if (await box({
          type: 'error', message: "It can't be saved now: the app has stopped working.", detail: 'Close it and start it again: it then offers your changes back, up to the last few seconds.',
          buttons: ['Close', 'Wait'], defaultId: 0, cancelId: 1,
        }) !== 0) return;
        leaving = true;
        win?.destroy();
        return;
      }
      await dropCopy();
    }
    leaving = true;
    const w = win;
    w?.close();
    setTimeout(() => { if (w && !w.isDestroyed()) w.destroy(); }, 3000); // (a page that hangs doesn't close by itself)
  } finally {
    asking = false;
    if (!leaving && win?.webContents.isCrashed()) afterCrash();
  }
}

/** The page has crashed and the window is empty: start it again, with what was on screen. */
async function afterCrash() {
  if (asking || leaving) return;
  asking = true;
  try {
    const again = await box({
      type: 'error', message: 'Sorry, Lightshow Studio has crashed.',
      detail: state.dirty ? 'Your changes are safe, up to the last few seconds: start it again and it offers them back.' : 'Your show is saved. You can start again right away.',
      buttons: ['Start again', 'Close'], defaultId: 0, cancelId: 1,
    });
    if (again !== 0) { leaving = true; win?.destroy(); return; }
    await queues.get(key(COPY()));
    setAsideCopy();
    state = { ...state, dirty: false };
    win?.webContents.reload();
  } finally { asking = false; }
}

/** The updater is about to restart the app and has asked about unsaved changes itself. */
function leaveWithoutAsking() {
  leaving = true;
  try { fs.rmSync(COPY(), { force: true }); } catch { /* nothing to drop */ }
}

/** Wrap a handler so errors come back as { error } instead of a rejected invoke. */
const safe = (fn) => async (_e, arg) => {
  try { return await fn(arg); } catch (err) {
    const why = { EACCES: 'Windows won\'t let the app write there', EPERM: 'Windows won\'t let the app write there', EBUSY: 'another program has the file open', ENOSPC: 'the disk is full', EROFS: 'the disk is read-only', ENOENT: 'the folder is not there any more' }[err?.code];
    return { error: why || err?.message || String(err) };
  }
};

function registerShowFiles() {
  setAsideCopy();
  for (const r of recent()) allowed.add(key(r.path));
  ipcMain.handle('show:open', safe(() => openShow()));
  ipcMain.handle('show:open-path', safe((p) => openPath(p)));
  ipcMain.handle('show:open-dropped', safe((p) => openDropped(p)));
  ipcMain.handle('show:save', safe((s) => saveShow(s)));
  ipcMain.handle('show:opened', safe(({ path: p, song } = {}) => { if (isPath(p) && allowed.has(key(p))) remember(p, song); }));
  ipcMain.handle('show:recent', safe(() => recentNow()));
  ipcMain.handle('show:forget', safe((p) => { if (isPath(p)) forget(p); }));
  ipcMain.handle('show:copy', safe((c) => keepCopy(c)));
  ipcMain.handle('show:find-lost', safe(() => findLost()));
  ipcMain.handle('show:drop-lost', safe(() => dropLost()));
  ipcMain.handle('show:drop-copy', safe(() => dropCopy()));
  ipcMain.handle('song:read', safe((s) => readSong(s)));
  ipcMain.handle('song:remember', safe((s) => rememberSong(s)));
  ipcMain.on('show:state', (_e, s) => { state = { dirty: !!s?.dirty, name: String(s?.name || 'Untitled show') }; });
  ipcMain.on('show:settled', () => settle?.());
  ipcMain.on('show:save-heard', () => saving?.heard());
  ipcMain.on('show:saved-now', (_e, ok) => saving?.done(!!ok));
}

module.exports = { registerShowFiles, guardWindow, leaveWithoutAsking };
