// Loaded into Electron's main process before the app, when tools/drive.mjs runs
// it: the window opens off-screen and never takes the focus, web links and
// native dialogs are answered by the script, downloads go to a scratch folder.
// The app's own code is untouched.
//
// Dialogs are answered from the environment (JSON; a list is used up in order):
//   LSS_T_SAVE  path(s) for "save as"      LSS_T_OPEN  path(s) for "open"
//   LSS_T_MSG   button number(s) for message boxes
// Without an answer they are cancelled.
'use strict';

const fs = require('fs');
const path = require('path');
const Module = require('module');
const real = require('electron');

const { app, BrowserWindow, shell, dialog } = real;
const OUT = process.env.LSS_T_DOWNLOADS || require('os').tmpdir();
const log = (...a) => console.log('[hook]', ...a);

function Win(o = {}) {
  const left = Math.min(...real.screen.getAllDisplays().map((d) => d.bounds.x));
  const w = new BrowserWindow({
    ...o, show: false, skipTaskbar: true, x: left - (o.width || 1500) - 500, y: 0,
    webPreferences: { ...o.webPreferences, backgroundThrottling: false },
  });
  if (o.show !== false) w.showInactive();
  return w;
}
Object.setPrototypeOf(Win, BrowserWindow);
Win.prototype = BrowserWindow.prototype;

const used = {};
/** The next answer from an environment variable, or undefined. */
function answer(name) {
  let v;
  try { v = JSON.parse(process.env[name] || 'null'); } catch { v = null; }
  if (!Array.isArray(v)) return v ?? undefined;
  used[name] = (used[name] ?? -1) + 1;
  return v[Math.min(used[name], v.length - 1)];
}
const fakeDialog = {
  ...dialog,
  showSaveDialog: async () => { const p = answer('LSS_T_SAVE'); log('save dialog ->', p); return p ? { canceled: false, filePath: p } : { canceled: true, filePath: '' }; },
  showOpenDialog: async () => { const p = answer('LSS_T_OPEN'); log('open dialog ->', p); return p ? { canceled: false, filePaths: [p] } : { canceled: true, filePaths: [] }; },
  showMessageBox: async (...a) => { const n = answer('LSS_T_MSG') ?? 0; log('message box', a.at(-1)?.message, '->', n); return { response: n, checkboxChecked: false }; },
};
const fakeShell = new Proxy(shell, { get: (t, k) => (k === 'openExternal' ? async (url) => log('would open', url) : t[k]) });

const patched = new Proxy(real, { get: (t, k) => ({ BrowserWindow: Win, shell: fakeShell, dialog: fakeDialog })[k] ?? t[k] });
const load = Module._load;
Module._load = function hooked(name, ...rest) { return name === 'electron' ? patched : load.call(this, name, ...rest); };

app.whenReady().then(() => {
  real.session.defaultSession.on('will-download', (_e, item) => item.setSavePath(path.join(OUT, item.getFilename())));
});

// what a person does to the window itself, asked for through a small file
const ctl = path.join(OUT, 'ctl');
setInterval(() => {
  let what;
  try { what = fs.readFileSync(ctl, 'utf8'); fs.rmSync(ctl); } catch { return; }
  if (['close', 'minimize', 'restore'].includes(what)) { log(what); BrowserWindow.getAllWindows()[0]?.[what](); }
}, 100).unref();
