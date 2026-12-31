// Electron main process: the file a recorded show goes into ("Save as a video").
//
// The page draws the video itself (src/ui/VideoExport.js) and hands it over in
// pieces, about a second each, so even an hour-long show never sits in memory.
// The user picks the file in a dialog; the page doesn't get to name one. Until it
// is finished the video is "name.mp4.part" next to it: cancelling, a full disk or
// a crash can't leave half a video under the real name, or ruin the one it was
// going to replace. What a crash leaves behind is cleared away at the next start.
// A finished one is never thrown away: when the old video can't be replaced (it is
// playing somewhere), the new one gets a name of its own, "name (2).mp4".

'use strict';

const { app, dialog, ipcMain, shell } = require('electron');
const fs = require('fs');
const path = require('path');

const sleep = (ms) => new Promise((r) => { setTimeout(r, ms); });
const FILTERS = { mp4: 'MP4 video', webm: 'WebM video' };
const PART = '.part';
const note = () => path.join(app.getPath('userData'), 'recording.json'); // { pid, part }: which one is being written, and by whom

let win = null;
let now = null;   // { file (its real name), part, fd, bytes }
let last = null;  // the last finished video, for "Show in folder"
let ending = null; // while a finished one gets its name: a promise

/** Close the unfinished video and throw it away. */
function drop() {
  if (!now) return;
  try { fs.closeSync(now.fd); } catch { /* it was closed */ }
  try { fs.rmSync(now.part, { force: true }); } catch { /* it wasn't there */ }
  try { fs.rmSync(note(), { force: true }); } catch { /* nothing noted */ }
  now = null;
}

async function begin({ name, ext } = {}) {
  drop();
  const kind = FILTERS[ext] ? ext : 'mp4';
  const clean = String(name || 'My show').replace(/[\\/:*?"<>|\0-\x1f]+/g, '-').slice(0, 120);
  const folder = path.dirname(last || path.join(app.getPath('videos'), 'x'));
  const { canceled, filePath } = await dialog.showSaveDialog(win(), {
    title: 'Save the show as a video', defaultPath: path.join(folder, `${clean}.${kind}`), filters: [{ name: FILTERS[kind], extensions: [kind] }],
  });
  if (canceled || !filePath) return { cancelled: true };
  const file = path.extname(filePath).toLowerCase() === `.${kind}` ? filePath : `${filePath}.${kind}`, part = file + PART;
  fs.writeFileSync(note(), JSON.stringify({ pid: process.pid, part }));
  now = { file, part, fd: fs.openSync(part, 'w'), bytes: 0 };
  return { name: path.basename(file) };
}

function write(piece) {
  if (!now) return { error: 'nothing is being recorded' };
  const b = Buffer.from(piece);
  fs.writeSync(now.fd, b, 0, b.length);
  now.bytes += b.length;
  return true;
}

/** "My show.mp4" -> "My show (2).mp4", the first that is free. */
function freeName(file) {
  const { dir, name, ext } = path.parse(file);
  for (let n = 2; ; n++) { const p = path.join(dir, `${name} (${n})${ext}`); if (!fs.existsSync(p)) return p; }
}

function end({ keep } = {}) {
  if (!now) return { error: 'nothing is being recorded' };
  if (!keep || !now.bytes) { drop(); return { cancelled: true }; }
  const p = finish(now);
  ending = p.catch(() => {}).then(() => { ending = null; });
  return p;
}

async function finish({ file, part, fd, bytes }) {
  now = null; // (from here on nothing deletes it any more)
  fs.closeSync(fd);
  fs.rmSync(note(), { force: true });
  for (let i = 0; i < 12; i++) { // (a virus scanner may be looking at either of them: a few more tries)
    const to = i < 6 ? file : freeName(file);
    try {
      fs.renameSync(part, to);
      last = to;
      return { name: path.basename(to), bytes, moved: to !== file };
    } catch (e) { console.warn('[video]', e.message); }
    await sleep(150);
  }
  last = part;
  return { error: `it is finished, but couldn't be given its name. It's called "${path.basename(part)}": take the ${PART} off by hand` };
}

/** What a crash in the middle of a recording left behind. */
function tidy() {
  let was;
  try { was = JSON.parse(fs.readFileSync(note(), 'utf8')); } catch { return; }
  try { process.kill(was.pid, 0); return; } catch { /* that run is over */ } // (another window of the app may be recording right now)
  const part = String(was.part || '');
  if (path.isAbsolute(part) && part.endsWith(PART)) { try { fs.rmSync(part, { force: true }); } catch { /* in use, or the disk is gone */ } }
  try { fs.rmSync(note(), { force: true }); } catch { /* next time */ }
}

const WHY = { ENOSPC: 'the disk is full', EACCES: "this folder can't be written to", EPERM: "this folder can't be written to, or the file is open in another program", EBUSY: 'the file is open in another program', EROFS: 'this disk is read-only' };

/** getWindow: the main window, for the dialog. */
function registerVideoFile(getWindow) {
  win = getWindow;
  tidy();
  const safe = (fn) => async (_e, arg) => {
    try { return await fn(arg); } catch (e) { drop(); return { error: WHY[e.code] || e.message }; }
  };
  ipcMain.handle('video:begin', safe(begin));
  ipcMain.handle('video:write', safe(write));
  ipcMain.handle('video:end', safe(end));
  ipcMain.on('video:show', () => { if (last && fs.existsSync(last)) shell.showItemInFolder(last); });
  app.on('will-quit', drop);
}

module.exports = { registerVideoFile, dropVideo: drop, videoState: { isMaking: () => !!now, ending: () => ending } };
