# Lightshow Studio — context for Claude Code

**The goal, in the user's words: "an intuitive, easy for beginners, lightshow maker
primarily for lasers that play to music."** Judge every change by that.

3D lightshow designer / DMX previsualizer, built with **Electron + Three.js in
plain JavaScript (ES modules, no build step, no framework)**. Users install it
from a **GitHub Release** (`LightshowStudio-Setup-x.y.z.exe`). It opens with a start
screen over a running demo show (78 s, hand-written, with a song composed in code);
the main button makes a whole laser show from a song. Moving heads and other lights are
real DMX flowing through universe buffers and out as Art-Net/sACN at 40 Hz, or to a USB
adapter. Laser clips are drawn in the room and by **real lasers** connected to it (v0.19.0:
Ether Dream, IDN, LaserCube, Helios). **No real device has been tried with any of it yet**:
it is written from the makers' documents and tested against made-up ones. Say so, and read
DESIGN_DECISIONS "Real lasers and real lights" before touching it: eyes are at stake.

**Words:** what lies on the timeline is a **clip** in the app and the guide, a *cue* in
the code and in show files. Never show "cue", "Pregenerate", "envelope" or "Position Y"
to the user (DESIGN_DECISIONS "One word for each thing").

> **Read the Docs/ before making non-trivial changes.** The code is easy to pick
> up with a read; the *reasoning* is not. In order:
> - **Docs/DESIGN_DECISIONS.md** — the WHY behind the choices. Read this before
>   "simplifying" anything; several obvious-looking refactors re-break bugs we
>   already fixed (the beam shader especially).
> - **Docs/ARCHITECTURE.md** — data flow, module map, the UI layout, the
>   cue/effect/laser model.
> - **Docs/Roadmap.md** — what's done, and where we're going (UI remake stages,
>   BEYOND-style laser).
> - **Docs/DEV_WORKFLOW.md** — how to run, *verify* and *release* changes (this
>   app is visual; there's a specific verification loop and some real gotchas).

## Hard constraints — do not violate without asking

1. **No build step, no framework, no TypeScript build, no bundler.** Plain ES
   modules loaded via an importmap in `src/index.html`; Three.js comes from
   `node_modules` directly. Users get a one-click installer (electron-builder
   NSIS); developers double-click `Start Lightshow.bat`. Do **not** add
   React/Vue, a bundler, a TS toolchain, or anything that needs a compile step.
2. **Runs on mid-range hardware; stylized-fast over photoreal.** Beams are an
   analytic cone shader, not raymarching. Keep per-frame cost proportional to
   what's on screen.
3. **DMX addresses are 1-based** (1..512), like real fixtures. `UniverseHub` is
   the single source of truth; everything reads from it.
4. **External dependencies stay minimal.** Only `three` (runtime) +
   `electron`/`electron-builder` (dev). No icon fonts or UI kits — icons are
   hand-drawn SVG in `src/ui/icons.js`. Audio decode uses the browser's Web
   Audio API specifically to avoid bundling FFmpeg. Don't add native modules.

## Architecture in one breath

```
Show engine (timeline cues)            External console
        |                                    |  (Art-Net in, UDP 6454)
        v                                    v
     UniverseHub  (1-based Uint8Array(512) per universe) <-----
     /         \
    v           v
 3D fixtures   Electron main process ---> Art-Net / sACN out (steady 40 Hz tick)
 (beams, sparks) \-> worker ---------> USB-DMX adapter (Web Serial)

laser cue -> LaserFrame (frame.js) -> the room (LaserRig)
                                \--> scan.js -> laser-io.js / helios.js -> real laser
```

- **`src/dmx/UniverseHub.js`** — single source of truth for all DMX channel
  state. Writers: the show engine (internal mode) or incoming Art-Net (external
  mode). Readers: every fixture + the IPC pump to the main process.
- **Fixtures (`src/fixtures/`)** extend `Fixture.js` and only know their patch
  address; they react to channel values **by attribute name** (`attr('Pan')`),
  resolved through a `FixtureProfile`. This is why External-console mode drives
  the 3D scene with zero extra code — same read path for internal and external.
- **`main.js` + `dmx-io.js`** — Art-Net/sACN out + Art-Net in on a **steady
  40 Hz tick in the main process**, independent of the renderer frame rate, so a
  render hitch never strobes the rig. **`show-files.js`** reads and writes shows (and
  the safety copy, recent shows, where songs are), **`video-file.js`** writes videos,
  **`updater.js`** checks GitHub releases and downloads/runs the installer (no
  electron-updater; see DESIGN_DECISIONS "Updates"). All bridged via `preload.js`
  (`dmxBridge`, `laserBridge`, `appBridge`, `showBridge`, `videoBridge`), none of them
  required, so the page also runs in a plain browser. Renderer entry / composition root is `src/app.js`.
- **Real devices:** `src/dmx/RealLights.js` decides what goes out (nothing behind the start
  screen, no real sparks unasked), `UsbOutput` + `usb-dmx-worker` + `usb-dmx.js` are the USB
  adapters. `src/laser/RealLasers.js` links lasers with interfaces and keeps the safety
  settings (on this PC, never in a show file); `galvo.js` (what mirrors can do, the line
  nothing goes below), `scan.js` (the way through a picture), `stream.js` (the endless row of
  points, the last check), `laser-io.js` (main process: network), `helios.js` (USB).
- **`src/core/`** — `Rig` (fixtures + patch: spawn/place/remove, auto-patching,
  labels), `rigs.js` (ready-made laser rigs: across the stage, or close together in the
  middle; which lasers are left and right, or draw together),
  `project.js` (JSON shows + whole-snapshot undo `History`) and `ShowFiles` (the show as
  a document: save, open, never lose work).
- **Show engine (`src/show/`)** — `ShowEngine` plays timeline **cues** and merges
  them into the hub each frame. Two cue kinds: **`fixture`** — a *look*: up to
  three layers (intensity / colour / movement), each a waveform effect, see
  `show/looks.js` — and **`laser`** (BEYOND-style vector pattern + "Key Effect"
  values, optional keyframes, **moves** with the music, Flow). Both can fade. The show is
  a pure function of the song's time: keep it that way (the video export needs it).
- **Timeline (`src/timeline/`, `src/audio/`)** — audio clock (`Transport`, by what the
  speakers play *now*), Web-Audio decode, auto-BPM (`bpm.js`), beat by ear (`BeatEar`),
  the slow passes over a song on other threads (`listening.js`, kept in `heard.js`),
  `TimelinePanel` (DAW-style: ruler + markers, waveform, **named tracks**, clips you
  select, trim, fade, copy, split, loop; curve lanes in Pro) and `CueInspector` /
  `LaserCueView` (edit the selected clips). Cues belong to tracks;
  `engine.syncTracks()` derives each cue's priority (`lane`) and fixture target.
- **`src/laser/`** — vector `patterns.js` (+ the imported-pattern registry),
  `frame.js` (what a projector draws, as plain numbers; the 3D view and the flat preview
  share it), `moves.js` (Move with the music), `envelopes.js` (parameter spec + pure
  keyframe math), `ilda.js`, `palettes.js` and `LaserRig.js` (one projector's light; each
  Laser projector fixture owns one, plus a default one when the rig has none).
- **`src/viz/`** — `laserLight.js` (sheets, beams, traces in haze), `beam.js`
  (moving-head cones), `Bloom`, `SpotPool` (shared spotlights), `Views`, `Sharpness`.
- **`src/auto/`** — Auto: `analyze.js` (beats, bars, drops, sections, moods, sweeps,
  one-sided sounds, notes; `applySongMap` for the user's section edits) and `director.js`
  (`generateShow` writes clips; `LiveDirector` runs that show, or improvises by ear). Two
  styles: **Stage** (pictures; restraint first) and **From the middle** (`burst.js`, by ear
  `liverays.js`: rays only, note by note, the default for a new song). Read "Auto: one
  director" and "From the middle" before touching them. Pure, Node-testable.
- **`src/demo/`** — the demo show and its song, both written in code; the song is also the
  tests' material. **`src/media/mp4.js`** — our MP4 writer for `ui/VideoExport.js`.
- **`src/import/`** — file imports: `zip.js` + `xml.js` (our own readers, no
  dependency), `rig.js` (shared: type guess, placement, addressing),
  `mvr.js` (MVR rig), `qlc.js` (QLC+ rig + shows → cues) and `xlights.js`
  (xLights sequence → cues + markers on the current rig). Pure,
  Node-testable. The dialog is `ui/ImportRigDialog.js` (works on a source adapter).
- **UI (`src/ui/`)** — the window is *top bar / [library | 3D view | inspector] /
  bottom area*. `Welcome` (the start screen), `ShowMaker` (the bar for trying versions
  of an Auto show), `Shell` (Build / Program / Live workspaces, resizable panels,
  Simple/Pro), `TopBar`, `ViewportOverlay`, `Stage` (full screen), `Inspector`,
  `FixtureLibrary`, `ContentLibrary`, `PatchSheet`, `CommandPalette` (Ctrl+K, in everyday
  words), `LaserDialog` / `LightsDialog` / `ChannelsDialog` (real lasers, real lights, the
  channel list of a real light), `GuideReader` (F1: the user guide from `guide/*.md`, rendered by `markdown.js`),
  `LivePanel`, `AutoPanel` / `AutoShowDialog`, `VideoExport`, `Tour`,
  `SettingsDialog` (gear / Ctrl+,: theme, start-up, interface, sound, updates),
  `theme.js` (Dark / Blackout / Light / Custom token sets; canvases use
  `tc('--token')`) and `Updates` (weekly check + update popup), plus `icons.js`,
  `logo.js`, `dom.js`, `overlays.js`. The approved design is in
  DESIGN_DECISIONS "The interface".

## Current strategic direction (important)

Three tracks, all from the user:

1. **The UI remake** (Oct 2026) — "as user friendly and simple as possible with
   advanced things, pros and beginner friendly". Five stages: **1 new layout +
   look ✔ (v0.3.0)**, **2 named-track timeline with curves under the cue ✔
   (v0.4.0)**, **3 fixture "Looks" with layers ✔ (v0.5.0)**, **4 Live workspace ✔
   (v0.6.0)**, **5 welcome screen + tour ✔ (v0.7.0)** — the remake is done.
   The design choices were made by the user via multiple-choice — don't
   re-litigate them; see DESIGN_DECISIONS "The interface".
2. **The laser pivot** — a **Pangolin BEYOND-style laser-show designer**. The
   user runs **primarily laser shows**. Laser Stage 1 (patterns + values) and
   Stage 2 (keyframe envelopes) are done; Stage 3 is split: **3a projectors +
   palettes ✔ (v0.8.0)**, **3b more patterns + ILDA import ✔ (v0.9.0)**,
   **3c Auto — live + pregenerated ✔ (v0.10.0)**. Imports: **4a MVR rig ✔ (v0.11.0)**,
   **4b QLC+ `.qxw` ✔ (v0.12.0)**, **4c xLights `.xsq` ✔ (v0.13.0)**. Then **content-aware Auto**:
   **5a smarter listening + director ✔ (v0.14.0)**, **5b song map in the
   Pregenerate dialog ✔ (v0.15.0)**, then the **user guide ✔ (v0.16.0)**, then
   **tuning on the user's songs ✔ (v0.17.0: new tempo detector, sweeps,
   one-sided sounds)**, then **Settings + themes + in-app updater ✔
   (v0.18.0)**. More songs help Auto (they live in `../songs/`, outside the repo —
   never commit audio). Shows are **primarily pre-programmed**, with Auto for live
   song visualizing. **Fixture cues stay for hybrid shows — don't rip them out.**
3. **Easy for beginners** (Dec 2026: "review my code, make improvements to the core
   app … just make everything you want to be better") — **✔ v0.19.0**: a show from a song
   in one click, the style "From the middle" (the user's own wish, from a video: **flow** is
   the goal), real-looking lasers, **real devices "1 to 1"** (the user's words), moves with the music, a timeline that works like a
   music program's, new Auto, safe saving, video export, a new demo, one word for each
   thing, a rewritten guide. The approved design above was refined, not replaced.

See Docs/Roadmap.md.

## Working with this user

- **Before coding: confirm the app runs, then propose a short plan and wait for
  an okay.** When they say "you decide", "keep going" or "begin", state the plan
  in a few lines and proceed.
- **Real forks → ask as a multiple-choice question** with a recommended option
  (and a visual mockup when it's about looks). Don't guess on product
  direction — the laser pivot and the UI remake both came from asking.
- **Find root causes; don't iterate on symptoms.** The invisible-beam bug was
  "fixed" by tuning intensity several times before the real cause (see the beam
  trap in DESIGN_DECISIONS) was found — the user had to call out the loop.
- **Be honest about what you verified.** Say what you tested and how (Node
  check, boot, preview, packaged-app probe), and what you didn't. Visual
  quality matters to them — look at it in the preview before calling a visual
  change done.
- **Every finished stage ships:** bump the version, add a CHANGELOG section,
  commit, push to GitHub, and tag it so CI publishes a Release with the
  installer (the user asked for this). Don't commit half-finished stages.

## Run, verify & release

```bash
npm install      # once
npm start        # launch the Electron app
npm test         # node --test: DMX loopback, Auto, tempo, patterns, moves, show files, MP4
npm run dist     # build the Windows installer into dist/
npm run icons    # regenerate app/installer icons from src/ui/logo.js
```

- **This is a visual app.** `npm test` covers the logic (add to it: `test/*.test.mjs`,
  Three.js runs headless in Node for non-render use). For everything you can see or
  click, drive the real app over CDP and look at pictures of it. **Read
  Docs/DEV_WORKFLOW.md before verifying** — it has the recipe and the gotchas that will
  waste an hour otherwise.
- **Releasing:** see DEV_WORKFLOW "Releasing" — tag `vX.Y.Z` matching
  `package.json`, push the tag, GitHub Actions does the rest.

## Conventions

- Match the surrounding file's comment density and naming; files lead with a
  short comment explaining the module's job and *why* it exists.
- Effects never write to the hub directly — they write to the engine's **sink**
  (`c.out.dimmer/rgb/panTilt/...`); the engine flushes once per fixture so the
  HTP/LTP merge can apply. See DESIGN_DECISIONS.
- Each fixture carries a `typeKey` (for save/load) and a `dispose()` that frees
  per-instance GPU resources but **not** shared module-level materials.
- **UI:** views render HTML strings and wire events by delegation. Mark
  advanced controls `.pro` (hidden in Simple) or wrap them in `more()` (a "More"
  disclosure, Pro only); tag workspace-specific UI `data-ws-only="build|program"`.
  Colours come from the CSS tokens in `style.css` — never hard-code UI colours in
  JS except show content (beams, curves); canvases read tokens with
  `tc('--token', alpha)` from `ui/theme.js` so every theme works. The 3D view,
  laser preview and pattern thumbnails stay dark (show content). Every
  committed edit calls `history.record()` (via the `onCommit`/`onEdit` callbacks).
- **Keep the user guide (`guide/*.md`) in step with the UI.** A changed control,
  label or workflow means updating its page; the app shows the same files (F1).
  `how-do-i.md` holds the questions the search box answers.
- **Files use LF** (`.gitattributes` keeps them so in git). Windows tools (`git apply`, some
  editors) write CRLF; check before committing.
- **What comes from a show file is a stranger's text:** check it on load (`applyProject` and
  the module it belongs to), `esc()` it in a view, and never loosen the script rule in
  `src/index.html`. **Never wait for a disk in the main process:** the lights run there.
- **A control doesn't redraw itself on `input`**, or its `change` (the undo step) is lost.
- **Never use `closest('[data-ws]')`-style lookups for attributes that `<body>`
  also carries** — `body[data-ws]` matched every click once and silently broke
  the whole top bar. Tabs use `data-tab`.
