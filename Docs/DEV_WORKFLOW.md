# Dev workflow & verification

This app is **visual and stateful**. Tests cover the logic; everything you can see, hear
or click has to be looked at in the running app. Here's the verification loop that
actually works, plus the gotchas that will burn an hour if you don't know them.

## The verification tiers

1. **Pure logic → a test.** `npm test` = `node --test`, no dependency. Three.js runs headless in
   Node for non-render use, and most modules are pure on purpose (`auto/`, `audio/` except
   the engine, `laser/` except `LaserRig`, `media/`, `import/`, `show/`, `core/project.js`).
   - `test/lib/show.mjs` builds a show without a window (engine, rig, undo, save → open).
   - `test/lib/song.mjs` gives the demo's song as an AudioBuffer look-alike: its tempo, beats,
     sections, bells and drops are known exactly. Use it for anything that listens.
   - `node --test test/auto.test.mjs` runs one file. **Run `npm test` as a whole with no copy of
     the app open:** the DMX test uses Art-Net's port (UDP 6454).
   - `test/lib/lasers.mjs` and `adapters.mjs` are made-up laser interfaces and USB-DMX
     adapters: they check what they are sent the way the real thing would (buffers that run dry,
     a pause cut short). Extend *them* when a document says something they don't check yet.
   - For a quick question a throwaway script is fine; keep it outside the repo and import the
     modules by `file:///` URL.

2. **Everything else → drive the real app.** `tools/drive.mjs` starts Electron with a profile of
   its own, off-screen and silent, and gives you clicks, drags, keys, files and pictures over
   the DevTools protocol:
   ```js
   // _check.mjs, outside the repo:  node _check.mjs
   import { withApp } from 'file:///C:/…/lightshow-studio/tools/drive.mjs';
   await withApp({ expose: ['engine', 'transport', 'audio', 'timeline'], shots: 'C:/…/scratch' }, async (a) => {
     await a.waitFor(() => !!T.audio.buffer, 20000);   // the demo's song is ready (its arrival stops the clock)
     await a.key('2', 2);                              // Ctrl+2
     await a.click('.tl-cue');
     await a.shot('clip');                             // then look at the picture
     console.log(await a.js(() => T.timeline.selected.pattern));
   });
   ```
   - **`expose`** puts variables of `app.js` on `window.T` without a line of test code in the app.
   - **Links and dialogs are caught** (`tools/hook.cjs`): nothing opens in the browser, "Save as"
     answers what `LSS_T_SAVE` says. Never test links or the installer for real.
   - **Two or three windows at a time at most,** or they slow each other down and time-outs lie.
   - To see many moments at once, copy `#view` into a contact sheet in the page. Send a big
     picture back in pieces of about 1 MB: one huge answer closes the debugging socket.
   - **Look at the picture.** Half of what was wrong with v0.19.0's lasers (grey fog in white
     drops, beams cut off in mid-air, heads lighting the back wall) passed every check.

3. **Startup sanity → hidden Electron boot.** Launch the app hidden, wait, grep
   the logs for uncaught errors, kill it.
   ```powershell
   $p = Start-Process -FilePath "node_modules\.bin\electron.cmd" -ArgumentList ".","--enable-logging" `
        -PassThru -RedirectStandardError "be.log" -RedirectStandardOutput "bo.log" -WindowStyle Hidden
   Start-Sleep -Seconds 8
   if (-not $p.HasExited) { Stop-Process -Id $p.Id -Force; Get-Process electron -EA SilentlyContinue | Stop-Process -Force -EA SilentlyContinue }
   Get-Content be.log,bo.log | Select-String "Uncaught|SyntaxError|TypeError|ReferenceError"
   Remove-Item be.log,bo.log
   ```
   A clean renderer load (the module graph parsed, `animate()` ran) shows **no**
   such lines. The one benign line you'll always see is the Chromium
   "Network service crashed, restarting service" notice on Windows — ignore it.
   **Caveat:** this only catches what reaches the log. A *packaged* app that
   can't load a module logs nothing here — use the CDP probe below instead.
   (`tools/drive.mjs` prints errors from the page too, and is quicker.)

4. **Packaged app → CDP probe.** After any packaging or dependency change, build
   the unpacked app (`npx electron-builder --win dir --x64`), start
   `dist\win-unpacked\Lightshow Studio.exe --remote-debugging-port=9333`
   hidden, then from Node: `fetch('http://127.0.0.1:9333/json')`, open the
   page's `webSocketDebuggerUrl` and `Runtime.evaluate` something only a fully
   loaded app has (e.g. `document.querySelectorAll('#topbar button').length`,
   the canvas size, the clock text advancing). The UI is built by `app.js`, so
   an empty top bar means the module graph failed. This is how the missing
   `three/examples` folder was caught (see below). **A hidden launch pauses
   the page** (`document.visibilityState === 'hidden'`, zero rAF ticks), so a
   "stuck clock" there is the harness, not the app — make the page active over
   CDP (`Page.setWebLifecycleState {state:'active'}`) before judging animation.

### The guide's pictures
`node tools/guide-shots.mjs` retakes all of them in about a minute (or only some groups:
`node tools/guide-shots.mjs build live`). Run it after any visible change and *look at
them* before committing. The song in them is the demo's under another name; never use a
real one.

### How a show from the middle moves

`node tools/ray-picture.mjs out.png song.mp3` draws a whole Auto show in the style "From the
middle" as one picture: time to the right, the direction of the light upwards, what was heard
below. (`demo` instead of a file: the demo's song; a third argument like `0-40,60-75`: only
those seconds.) Look at it before and after every change to `auto/burst.js`, and on several
kinds of music: holes, twenty times the same thing, and hits beside the sound are plain to
see there and in no number.

### Real devices, without any
There is no laser or light here. What has been checked, and how to do it again:
- **Protocols:** `test/real.test.mjs`, `test/lights.test.mjs`, against made-up devices on the
  loopback. In the running app: start `etherDream({ tcp: 7765, udp: 7654 })` and the others from
  `test/lib/lasers.mjs` in the script, type 127.0.0.1 under "It isn't in the list?", connect,
  switch on, and compare what they were sent with `projector.laser.frame`.
- **USB-DMX in the app:** a copy of the app whose worker imports a made-up `navigator.serial`
  first (a `proAdapter()` with a `getInfo`). Art-Net: listen on 127.0.0.2, the app itself has
  the port on the others.
- **Never open a serial port nobody has chosen,** also not to test: you don't know what hangs on
  it.
- **Say what wasn't tried:** everything that needs the real thing.

### Measuring sound and light
- **Is a video in sync?** Play it in a bare Electron window and compare the moments the
  picture flashes with the moments the sound clicks. A constant offset of half a picture is
  right; an offset that changes from run to run is a real-time recorder's.
- **Is the beat right?** Feed `BeatEar` the bands of a song frame by frame and compare its
  `beat` with the known one; `analyzeTempo` the same.
- **A frame's cost:** measure without the frame limiter, full screen. About 2 ms of processor
  and under 2 ms of graphics card a frame on an RTX 2080.

## The browser preview loop (when Electron isn't an option)

The whole app renders in a plain browser (the Electron-only bridges are
guarded, so the scene + show still run; saving downloads a file, no video). Serve the **app folder** (the one with
`src/` and `node_modules/`) and open **`/src/index.html`** — the importmap's
`../node_modules/...` paths resolve from `src/`. (If you serve one level up,
as in the old nested layout, the page is `/lightshow-studio/src/index.html`.)

- **Where `launch.json` goes:** the preview tool reads `.claude/launch.json` from
  the *session's* project folder, which may be a parent of the app folder. If
  `preview_start` can't find it, the error names the exact path it expects.
  Point the config at a server script kept outside the repo and pass the folder
  to serve as an argument (the server below takes `port` and `root`).
- **Size the viewport first:** the preview pane defaults to ~800×600, below the
  app's 1100×680 minimum window. Emulate 1280×800 (readable screenshots) or
  1100×680 (the tightest real layout) before judging layout; reset to desktop
  afterwards. Screenshots come back scaled to ~800 px wide — click coordinates
  are in that scaled frame.
- **Drive the UI with real clicks, read state from the DOM.** App objects are
  module-scoped (no globals), so verify via what's rendered: `body[data-ws]` /
  `body.simple`, the inspector's fields (`[data-fx="px"]`, `[data-lpval]`),
  `.lp-row.anim` / `.cur`, patch rows (`.ps-table tr.sel`), cue blocks
  (`.tl-cue`, `.sel`, the `.tl-kf` ticks — `style.left` = key time %), the top
  bar's `[data-role="dirty"]` and `document.title`.
- **Drag and drop can be scripted:** create a `DataTransfer`, dispatch
  `dragstart` on the library item, then `dragover` + `drop` (with `clientX/Y`)
  on the cue lane or the `#view` canvas, all with that same `dataTransfer`.
  The `find` tool often misses this app's elements; compute coordinates from
  `getBoundingClientRect()` instead.

### Gotcha 1 — ES-module caching (the big one)
Python's `http.server` sends no `Cache-Control`, so the browser caches each ES
module as "fresh" from the file's *original* mtime and **never re-fetches your
edits** — even across reloads and HTML cache-busting (the relative import URL is
unchanged). Symptoms: your change to `beam.js`/`effects.js` "does nothing."

Fix: serve with a **threaded, no-cache** server (single-threaded stalls serving
the many module files → chrome-error):
```python
# nocache_server.py  (keep outside the repo; usage: py -3 nocache_server.py 8099 <app folder>)
import sys
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
class H(SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header('Cache-Control','no-store, no-cache, must-revalidate, max-age=0')
        self.send_header('Pragma','no-cache'); self.send_header('Expires','0'); super().end_headers()
    def log_message(self,*a): pass
port = int(sys.argv[1]) if len(sys.argv) > 1 else 8099
root = sys.argv[2] if len(sys.argv) > 2 else '.'
ThreadingHTTPServer(('127.0.0.1', port), partial(H, directory=root)).serve_forever()
```
If a specific module *still* serves stale (its cache entry predates the no-cache
server), temporarily append `?v=x` to **every** import of it (e.g. all importers
of `beam.js`, so they stay one module instance and share `hazeUniform`), verify,
then revert the `?v=`.

### Gotcha 2 — the demo pulses, so single screenshots are unreliable
The show animates; a random frame may catch a beat trough or beams pointed away.
Easiest: pause (Space, or the ⏸ button) and click the waveform to seek to a good
instant — the whole show is a pure function of transport time (only moving heads need a
second to get where they point: play up to the moment instead of jumping there). For raw fixture rendering, expose a temporary debug hook
(`window.hub`, `window.__dbg`), switch Mode to **external** to freeze the
engine, and inject a known bright frame with `hub.setChannel/setChannel16`.
**Remove every `window.__*` hook before finishing** (grep for `window.__` /
`window.hub`).

### Gotcha 2b — shortcuts are ignored while a text field has focus
The global shortcuts (Space, Ctrl+Z/Y, Del, V/X/C) skip keys while a text-like
`<input>`, `<select>` or `<textarea>` (or a checkbox) is focused, so fields keep
native editing/undo. Sliders and colour swatches don't count — Space and Ctrl+Z
work right after dragging one. If a scripted test's keypress "does nothing",
check `document.activeElement` first.

### Gotcha 3 — the preview screenshot tool is flaky
It intermittently times out (30 s) even when the page is fine. When it does,
verify via `preview_eval` instead: read DOM state, or read the laser preview
canvas pixels (`getImageData`) to confirm something is drawing, or read DMX from
an exposed `hub`. Restarting the preview server sometimes unsticks it.

### Gotcha 4 — `closest()` and attributes on `<body>`
`<body>` carries `data-ws` (and classes like `simple`). Delegated click handlers
that do `e.target.closest('[data-ws]')` match the **body** for every click —
that silently swallowed every top-bar button once. Use attribute names the body
doesn't have (`data-tab`, `data-act`, `data-mode`, …).

### Gotcha 4b — the start screen
The app opens with the start screen over it, and global shortcuts are ignored while it (or
the tour, or any dialog) is open. Scripted checks should switch it off
(`localStorage['lss.startup.welcome'] = 'false'`, which `tools/drive.mjs` does) or close it
with Esc. To test the very first run, start with an empty profile (`fresh: true`).

### Gotcha 5 — don't run `python` on this machine
`python` is the Windows Store stub and hangs waiting for the Store. Use `py -3`
(or Node) for scripts.

### Gotcha 6 — line endings
The repo is LF, and `.gitattributes` keeps it so in every checkout, also on GitHub's Windows
machines (the installer is built there). `git apply` and some editors still write CRLF on this
PC, and Git Bash's grep doesn't show it: look for `\r` with Node before committing.

### Gotcha 7 — timers and sleeping windows
Windows rounds `setInterval` up to its 15.6 ms clock: 25 ms becomes 31. And a minimised
window gets no frames, so anything that must go on (DMX, live Auto) can't hang on
`requestAnimationFrame` alone.

### Gotcha 9 — the Node that builds the releases
GitHub runs `npm test` with Node 20. Electron's own Node (`ELECTRON_RUN_AS_NODE=1`) says 20 as
well but has a newer engine: `Map.groupBy` passed here and stopped the v0.19.0 release there.
In tests, and in modules tests import, use nothing newer than Node 20. When a test fails there,
the run's annotations say which (readable without a login).

### Gotcha 8 — native encoders
WebCodecs says what it can do with `isConfigSupported`, and it differs per PC: ask, then
fall back. Constant-quality video isn't offered here. How much silence an audio encoder puts
in front has to be measured (AAC 0, Opus 312 samples in this Electron), not looked up.

## Packaging & releasing

### Build the installer locally
`npm run dist` → `dist/LightshowStudio-Setup-<version>.exe` (+ `dist/win-unpacked`).
`npx electron-builder --win dir --x64` builds only the unpacked app (faster) for
a CDP probe. `dist/` is gitignored; delete it when done (it's ~300 MB).

### electron-builder drops three's addons unless the hook is in place
electron-builder skips every dependency's top-level `examples` folder, and
three keeps OrbitControls / TransformControls / the post passes in
`examples/jsm`. `package.json` → `build.onNodeModuleFile` →
`scripts/builder-include.js` force-includes it; a `files` pattern does not.
Check after dependency changes:
```bash
node -e "const l=require('@electron/asar').listPackage('dist/win-unpacked/resources/app.asar'); console.log(l.some(f=>f.replace(/\\\\/g,'/').endsWith('three/examples/jsm/controls/OrbitControls.js')))"
```

### Icons
The logo lives in `src/ui/logo.js`. After changing it run `npm run icons`
(Electron renders it): `build/icon.ico` (16–256 px), `build/icon.png`,
`build/icon.svg`, `src/assets/icon.png`. Commit the outputs.

### Releasing (every finished stage)
1. Bump `version` in `package.json` **and** the two root `version` fields at the
   top of `package-lock.json` (only those two — other packages in the lock may
   coincidentally share the number).
2. Add a `## vX.Y.Z — YYYY-MM-DD` section at the top of `CHANGELOG.md`, written
   for users (it becomes the release notes).
3. Verify (tests, boot, preview, ideally a local `npm run dist` + CDP probe),
   commit, `git push`.
4. `git tag vX.Y.Z && git push origin vX.Y.Z`. `.github/workflows/release.yml`
   checks the tag matches `package.json`, runs `npm test`, builds the installer
   and publishes the release.
5. Watch it: `https://api.github.com/repos/Royalkiller2222/lightshow-studio/actions/runs?per_page=1`
   (public repo, no auth needed) or the Actions tab; then confirm the release
   page lists the `.exe`.

**A test build** (something to try before the version is finished): on a branch
(`next`), set the version to `X.Y.Z-beta.N` in both files, commit, push, and tag
`vX.Y.Z-beta.N`. The same workflow makes a *pre-release* of it, with the notes of
`## vX.Y.Z`. The updater never offers it (`releases/latest` leaves pre-releases
out), and whoever runs it is offered X.Y.Z when that comes. `main` only gets
finished versions: merge the branch when it is one.

If a release run fails, fix, delete the tag (`git push --delete origin vX.Y.Z`,
`git tag -d vX.Y.Z`) and re-tag the fixed commit.

## Cleanup discipline (every session)

Before you consider work done:
- Remove temp debug hooks: `grep -rn "window.__\|window.T\b" src/` must be empty.
- Remove the preview scaffolding: the `.claude/launch.json` you created (wherever
  the preview tool wanted it — don't delete other files in that `.claude/`) and
  any server script you put inside a project folder.
- Remove any `?v=` cache-bust tags you added to imports.
- Remove stray `*.log` from boot checks, and `dist/` after packaging.
- Re-run `npm test` and one boot check on the clean tree.

## Memory files (Claude Code persistent memory)

Memory notes carry the same lessons; keep them in sync with this doc:
- **project-root-nested** — the app is in `lightshow-studio/`, not the working-dir
  root. (Moot if the new repo root *is* `lightshow-studio/`.)
- **preview-module-caching** — launch.json location, no-cache server, viewport
  size, DOM-based checks.
- **ui-redesign-decisions** — the user's choices for the UI remake.
