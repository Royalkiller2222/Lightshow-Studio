// Drives the real app from a script: clicks, keys, drags, files, pictures. For
// checking what tests can't see, and for the guide's pictures (guide-shots.mjs).
//
//   import { withApp } from './drive.mjs';
//   await withApp({ expose: ['engine', 'transport'] }, async (a) => {
//     await a.click('[data-act="play"]');
//     console.log(await a.js(() => T.engine.cues.length)); // runs in the page
//     await a.shot('playing');
//   });
//
// It starts Electron with a profile of its own and talks to the page over the
// DevTools protocol, so nothing in the app knows about it. The window is
// off-screen and silent, links and dialogs are caught (see hook.cjs). `expose`
// serves app.js with one line added that puts its own variables on window.T.

import { execSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const APP = path.dirname(HERE);
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const KEYS = { Enter: 13, Escape: 27, Delete: 46, Backspace: 8, ' ': 32, ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40, Tab: 9, F1: 112, Home: 36, End: 35, ',': 188 };
const CODES = { ' ': 'Space', ',': 'Comma' };

const freePort = () => new Promise((res, rej) => {
  const s = net.createServer();
  s.on('error', rej);
  s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => res(port)); });
});

/**
 * Start the app. Options:
 *   size    [w, h] of the page            fresh   true: the very first start
 *   prefs   { 'pro': true, … } settings   expose  variables of app.js for window.T
 *   env     for hook.cjs (dialogs)        shots   folder for the pictures
 *   mute    false: let it be heard        profile a folder to keep (else a new one)
 */
export async function launch({ size = [1440, 860], fresh = false, prefs = {}, env = {}, expose = null, shots = '.', mute = true, profile = null } = {}) {
  const port = await freePort(), own = !profile;
  profile ??= fs.mkdtempSync(path.join(os.tmpdir(), 'lightshow-tool-'));
  const downloads = path.join(profile, 'downloads');
  fs.mkdirSync(downloads, { recursive: true });
  fs.mkdirSync(shots, { recursive: true });

  const child = spawn(path.join(APP, 'node_modules/electron/dist/electron.exe'), [
    '-r', path.join(HERE, 'hook.cjs'), APP, `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`,
    '--disable-features=CalculateNativeWinOcclusion', '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', ...(mute ? ['--mute-audio'] : []),
  ], { env: { ...process.env, ELECTRON_DISABLE_SECURITY_WARNINGS: '1', LSS_T_DOWNLOADS: downloads, ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
  const output = [];
  for (const s of [child.stdout, child.stderr]) s.on('data', (b) => output.push(...String(b).split(/\r?\n/).filter(Boolean)));

  let page = null;
  for (let i = 0; i < 100 && !page; i++) {
    await sleep(100);
    try { page = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((t) => t.type === 'page' && t.url.includes('index.html')); } catch { /* not up yet */ }
  }
  if (!page) { child.kill(); throw new Error(`the app did not start:\n${output.join('\n')}`); }

  // ---- the DevTools protocol
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no; });
  let id = 0;
  const waiting = new Map(), on = {}, errors = [];
  const send = (method, params = {}) => new Promise((ok, no) => { waiting.set(++id, { ok, no, method }); ws.send(JSON.stringify({ id, method, params })); });
  ws.onmessage = ({ data }) => {
    const m = JSON.parse(data);
    if (!m.id) { on[m.method]?.(m.params); return; }
    const w = waiting.get(m.id);
    waiting.delete(m.id);
    if (m.error) w.no(new Error(`${w.method}: ${m.error.message}`)); else w.ok(m.result);
  };
  on['Runtime.exceptionThrown'] = (p) => errors.push(p.exceptionDetails.exception?.description || p.exceptionDetails.text);
  on['Runtime.consoleAPICalled'] = (p) => { if (p.type === 'error') errors.push(p.args.map((a) => a.value ?? a.description ?? '').join(' ')); };
  for (const d of ['Runtime', 'Page', 'DOM']) await send(`${d}.enable`);
  await send('Emulation.setDeviceMetricsOverride', { width: size[0], height: size[1], deviceScaleFactor: 1, mobile: false });
  if (expose) {
    on['Fetch.requestPaused'] = async ({ requestId, request }) => {
      const src = fs.readFileSync(fileURLToPath(request.url.split('?')[0]), 'utf8') + `\n;window.T = { ${expose.map((n) => `get ${n}() { return ${n}; }`).join(', ')} };\n`;
      await send('Fetch.fulfillRequest', { requestId, responseCode: 200, responseHeaders: [{ name: 'Content-Type', value: 'text/javascript' }], body: Buffer.from(src).toString('base64') });
    };
    await send('Fetch.enable', { patterns: [{ urlPattern: '*/src/app.js*' }] });
  }

  // ---- what a script can do
  /** Run a function (with arguments) in the page, and give back what it returns. */
  const js = async (fn, ...args) => {
    const r = await send('Runtime.evaluate', { expression: `(${fn})(...${JSON.stringify(args)})`, awaitPromise: true, returnByValue: true, userGesture: true });
    if (r.exceptionDetails) throw new Error(`in the page: ${r.exceptionDetails.exception?.description || r.exceptionDetails.text}`);
    return r.result.value;
  };
  const waitFor = async (fn, ms = 10000) => {
    for (const t0 = Date.now(); ;) {
      const v = await js(fn).catch(() => null); // (it may be reloading)
      if (v) return v;
      if (Date.now() - t0 > ms) throw new Error(`waited too long for ${String(fn).slice(0, 120)} ${errors.join(' | ')}`);
      await sleep(100);
    }
  };
  const reload = async () => { await send('Page.reload'); await sleep(300); await waitFor(expose ? () => !!document.querySelector('#topbar button') && !!window.T : () => !!document.querySelector('#topbar button'), 15000); await sleep(300); };
  const rect = (sel, nth = 0) => js((s, n) => {
    const e = document.querySelectorAll(s)[n];
    if (!e) return null;
    e.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    const r = e.getBoundingClientRect();
    return r.width || r.height ? { x: r.left, y: r.top, w: r.width, h: r.height } : null;
  }, sel, nth);
  /** A selector's middle (or dx, dy from its corner), or a point as it is. */
  const spot = async (where, { nth, dx, dy } = {}) => {
    if (Array.isArray(where)) return where;
    const r = await rect(where, nth);
    if (!r) throw new Error(`not there, or not visible: ${where}`);
    return [r.x + (dx ?? r.w / 2), r.y + (dy ?? r.h / 2)];
  };
  const mouse = (type, x, y, more = {}) => send('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons: type === 'mousePressed' || type === 'mouseMoved' ? 1 : 0, clickCount: 1, ...more });

  const a = {
    js, waitFor, reload, rect, errors, output, downloads, send,
    /** o: nth, dx, dy, count (2 = double-click), button, mods (1 Alt, 2 Ctrl, 8 Shift) */
    click: async (where, o = {}) => {
      const [x, y] = await spot(where, o);
      await mouse('mouseMoved', x, y, { buttons: 0 });
      for (let n = 1; n <= (o.count || 1); n++) for (const type of ['mousePressed', 'mouseReleased']) await mouse(type, x, y, { clickCount: n, button: o.button || 'left', modifiers: o.mods || 0 });
      await sleep(60);
    },
    /** to: a selector, a point, or { by: [dx, dy] } */
    drag: async (from, to, o = {}) => {
      const [x, y] = await spot(from, o), [X, Y] = to.by ? [x + to.by[0], y + to.by[1]] : await spot(to), more = { modifiers: o.mods || 0 };
      await mouse('mouseMoved', x, y, { buttons: 0 });
      await mouse('mousePressed', x, y, more);
      for (let i = 1; i <= 8; i++) { await mouse('mouseMoved', x + ((X - x) * i) / 8, y + ((Y - y) * i) / 8, more); await sleep(12); }
      await mouse('mouseReleased', X, Y, more);
      await sleep(60);
    },
    /** key('z', 2) = Ctrl+Z */
    key: async (key, mods = 0) => {
      const code = CODES[key] || (/^[a-z]$/i.test(key) ? `Key${key.toUpperCase()}` : /^\d$/.test(key) ? `Digit${key}` : key);
      const base = { key, code, windowsVirtualKeyCode: KEYS[key] ?? key.toUpperCase().charCodeAt(0), modifiers: mods };
      const typed = key.length === 1 && !(mods & 3) ? { type: 'keyDown', text: key } : { type: 'rawKeyDown' };
      await send('Input.dispatchKeyEvent', { ...base, ...typed });
      await send('Input.dispatchKeyEvent', { ...base, type: 'keyUp' });
      await sleep(60);
    },
    type: (text) => send('Input.insertText', { text }),
    /** Give files to an <input type=file>. */
    file: async (sel, ...files) => {
      const { result } = await send('Runtime.evaluate', { expression: `document.querySelector(${JSON.stringify(sel)})` });
      await send('DOM.setFileInputFiles', { files: files.map((f) => path.resolve(f)), objectId: result.objectId });
    },
    /** Drop files on the window. */
    dropFiles: async (x, y, ...files) => {
      const data = { items: [], files: files.map((f) => path.resolve(f)), dragOperationsMask: 1 };
      for (const type of ['dragEnter', 'dragOver', 'drop']) { await send('Input.dispatchDragEvent', { type, x, y, data }); await sleep(60); }
    },
    /** A picture. clip: a selector or [x, y, w, h]; pad: more around it; webp: quality (else PNG). */
    shot: async (name, { clip = null, pad = 0, webp = 0 } = {}) => {
      const p = webp ? { format: 'webp', quality: webp } : { format: 'png' };
      if (clip) {
        const r = Array.isArray(clip) ? { x: clip[0], y: clip[1], w: clip[2], h: clip[3] } : await rect(clip);
        p.clip = { x: Math.max(0, r.x - pad), y: Math.max(0, r.y - pad), width: r.w + pad * 2, height: r.h + pad * 2, scale: 1 };
      }
      const { data } = await send('Page.captureScreenshot', p), file = path.join(shots, `${name}.${webp ? 'webp' : 'png'}`);
      fs.writeFileSync(file, Buffer.from(data, 'base64'));
      return file;
    },
    /** 'close' (its ×), 'minimize' or 'restore' the window. */
    window: async (what) => { fs.writeFileSync(path.join(downloads, 'ctl'), what); await sleep(600); },
    close: async () => {
      ws.close();
      try { execSync(`taskkill /pid ${child.pid} /T /F`, { stdio: 'ignore' }); } catch { /* it's gone */ }
      await sleep(200);
      if (own) try { fs.rmSync(profile, { recursive: true, force: true, maxRetries: 3 }); } catch { /* still locked: a temp folder, harmless */ }
    },
  };

  // settings live in the page's storage: write them, then start over with them
  await waitFor(() => !!document.querySelector('#topbar button'), 15000);
  const all = fresh ? prefs : { welcomed: true, toured: true, 'startup.welcome': false, 'updates.auto': false, ...prefs };
  await js((p) => { for (const k in p) localStorage.setItem(`lss.${k}`, JSON.stringify(p[k])); }, all);
  await reload();
  return a;
}

/** Start the app, run `body` with it, and always close it. Prints errors from the page. */
export async function withApp(options, body) {
  const a = await launch(options);
  try { return await body(a); } finally {
    if (a.errors.length) console.log('errors in the page:', a.errors);
    await a.close();
  }
}
