# Architecture

Companion to **DESIGN_DECISIONS.md** (which covers *why*). This is *what* and
*how*: the window layout, the module map, the per-frame data flow, and the cue
model. (A *cue* in the code is a **clip** in the app and the guide.)

## The window

```
┌ top bar: name · open/save · undo/redo · [Build|Program|Live] · ▶ ■ 0:12.4 · BPM · Simple|Pro · output (Pro) · search · ⚙ · ? ┐
├──────────────┬──────────────────────────────────────────┬──────────────────┤
│ #left        │ #center: <canvas id="view"> + #overlay    │ #right           │
│ library      │  views · tools · haze/room/house light    │ Inspector        │
│ (Build:      │  laser preview (Program) · sparks · hint  │ fixture / cue /  │
│  fixtures;   │                                           │ venue / show     │
│  Program:    │                                           │ (Live: masters)  │
│  patterns +  │                                           │                  │
│  looks; Live:│                                           │                  │
│  sections)   │                                           │                  │
├──────────────┴──────────────────────────────────────────┴──────────────────┤
│ #bottom: Build → PatchSheet · Program → TimelinePanel · Live → now/next bar │
└─────────────────────────────────────────────────────────────────────────────┘
```

- `body` is a CSS grid (`46px | 1fr | 5px splitter | --bottom-h`); `#workspace`
  is a grid (`--left-w | 5px | 1fr | 5px | --right-w`). `Shell` sets those
  variables (per workspace, remembered in localStorage) and `body[data-ws]` +
  `body.simple/.pro-mode`. Everything is mounted once; CSS hides what doesn't
  belong to the current workspace (`[data-ws-only]`) or mode (`.pro`, `.more`).
- **Selection drives the inspector** (`app.js` `updateInspector()`): the most
  recent pick wins — a timeline item: cue, track or marker
  (`TimelinePanel.onSelect(kind, obj)`) — or a fixture
  (`EditTools.onSelect`, also from patch-sheet rows); nothing selected shows the
  workspace default (Venue in Build, Show in Program). The cue editor is one
  persistent `CueInspector` element the Inspector re-parents.
- **Drag & drop:** fixture cards → the canvas (`PlacementController`, which knows the type
  from the dragstart); patterns/looks/effects → a track of the matching kind, a clip
  (swaps its pattern / that layer), or anywhere else for a new track (`timeline/dnd.js`,
  MIME type `application/x-lightshow`, JSON `{kind: 'pattern'|'look'|'effect', key}`).
  Each target ignores the other's drags. A song or a show file dropped on the window
  loads (`app.js`).
- **Commits:** every finished edit calls `commit()` → `History.record()`
  (snapshot, no-op if unchanged) → listeners update the top bar's undo/redo +
  "Edited", the window title, the patch sheet and the gizmo.

## Process model

- **Main process** (`main.js`): opens the `BrowserWindow`, owns hardware DMX I/O
  on a steady 40 Hz tick. Mirrors universe buffers pushed from the
  renderer and sends Art-Net/sACN; also runs the Art-Net receiver for External
  mode and forwards incoming DMX to the renderer. It also keeps the window on
  the app: `window.open` and link navigations are denied, and http(s) URLs go
  to the system browser (`shell.openExternal`), and follows the theme's
  background colour (`app:background`). Only one runs at a time (single-instance lock).
- **Show files** (`show-files.js`, main process): open / save dialogs, atomic writes,
  recent shows, the safety copy, asking before the window closes with unsaved changes or in
  the middle of a video, starting again after the page crashed, and where this PC keeps
  each show's song. The page can only reach files the user picked. Everything but the
  app's own small lists is asynchronous: the 40 Hz tick runs in the same process.
- **Video file** (`video-file.js`, main process): the file "Save as a video" writes, piece by
  piece, as `name.mp4.part` until it's finished; cleans up after a crash.
- **Updater** (`updater.js`, main process): `update:check` asks the GitHub API
  for the latest release; `update:download` streams its
  `LightshowStudio-Setup-x.y.z.exe` to `%TEMP%\LightshowStudio-update\` (progress
  events, size + SHA-256 check); `update:install` runs it detached and quits.
  The renderer never passes a URL or path. `ui/Updates.js` decides when.
- **Real lasers on the network** (`laser-io.js`, main process): finds Ether Dream, IDN and
  LaserCube, and keeps those in use fed with points out of `src/laser/stream.js`, which it
  imports (the one ES module the main process uses). Started when the page first asks.
- **Preload** (`preload.js`): `contextBridge` exposes `window.dmxBridge`
  (`pushUniverses`, `setConfig`, `onArtNetIn`), `window.laserBridge` (`look`, `ask`, `use`,
  `arm`, `pictures`, `onState`), `window.appBridge`
  (`version`, `checkForUpdates`, `downloadUpdate`, `cancelDownload`,
  `onUpdateProgress`, `installUpdate`, `onBye`, `setBackground`), `window.showBridge` (open,
  save, recent, safety copy, songs) and `window.videoBridge` (`begin`, `write`, `end`,
  `show`). The only renderer↔main channels. Every one is optional in the page, so it also
  runs in a plain browser.
- **Two workers for USB:** `laser/usb-worker.js` (WebUSB, Helios) and
  `dmx/usb-dmx-worker.js` (Web Serial, USB-DMX adapters). Each starts when it is needed;
  which devices the page may open is decided in `main.js`.
- **Renderer** (`src/app.js` + modules): the 3D scene, show engine, timeline,
  placement tools, UI. This is where almost everything lives.
- **`dmx-io.js`**: pure Node `dgram` Art-Net/sACN senders + Art-Net receiver.
  Covered by `npm test` (loopback round-trip of several universes + sACN packets).

## Renderer per-frame loop (`src/app.js`)

Three steps, so the show can also run without pictures (a minimised window) and be drawn
at any moment (a video):

```
animate()                     // every display frame; does nothing while a video is made
  tick()                      // real time passed
    real.sync()               //   what the real lasers ask for (guard line, speed) → projectors
    step(dt)                  //   the show moves on:
      transport.loopEnd = last clip end      // no track: free-run loops over the show
      transport.update(dt)                   // the clock (audio.currentTime, or free)
      engine.setSelection(editTools.selected)
      engine.auto?.update(…)                 // live Auto: the song's time, or BeatEar's beat
      engine.update(time, bpm, audio.levels(time))
        ├─ fixture cues → sink → _flush() merges into the UniverseHub
        └─ laser cues   → _renderLaser(): moment(cue) = envelopes + moves + flow + fades
                          → buildFrame() → each projector's LaserRig
    real.send(now)            //   the picture each real laser shows in a moment: engine.ahead()
                              //   → tracePath() → pack() → laserBridge / the USB worker
    realLights.send(now)      //   the universes → main process, one of them → the USB adapter
  sharp.frame(ms)             // how sharp to draw (viz/Sharpness.js)
  timeline / inspectors / top bar / overlay / live .frame()   // only touch the DOM on change
  views.update(dt); resize()
  draw(dt)                    // the room as it is now:
      houseLight.updateWork; fixtures.update(dt)  // fixtures READ the hub
      spots.update(fixtures)  // real light on the floor, from the pool
      updateLaserLight(…); composer.render()      // scene → Bloom → Finish (ACES, sRGB)

setInterval(20 ms)            // no frame for 100 ms (minimised)? tick() anyway: the song is
                              // playing and real lights may be listening
VideoExport                   // for each picture: transport.held = t; step(1/60); draw(1/60)
```

## Module map

```
main.js                  Electron main process: the window, DMX output, IPC.
show-files.js            Show files, recent shows, safety copy, closing, songs.
video-file.js            The file a video is written to.
updater.js               Update check, download, install.
dmx-io.js                Art-Net / sACN over UDP.
preload.js               The bridges between main and page.

src/
  app.js                 Composition root: scene + renderer, DMX bridge/output
                         config, builds every module and wires their callbacks,
                         selection → inspector, actions, commands, shortcuts,
                         the main loop. Behaviour lives in the modules.
  index.html             importmap (three, three/addons) + the layout skeleton.
  style.css              The "Studio graphite" theme: tokens, controls, layout.
  assets/icon.png        Window/taskbar icon (generated by npm run icons).
  package.json           {"type": "module"}: lets Node's tests import these files.

  core/
    Rig.js               Fixtures + patch: spawn (free spot, free addresses, name),
                         place (mirror pairs), remove, restore, labelOf, clear.
    rigs.js              Ready-made laser rigs for 1, 2, 3, 4 or 6: laserSpots(n, room, above)
                         across the stage, middleSpots(room, {n, above}) close together in
                         front of you, into the audience or above people; matchSpots()
                         tells which one it is ({ n, middle, above }); voicesOf() / rayTracks(): which lasers
                         draw together in Auto's rays
                         (is this one of ours?), stageSides(xs) → which lasers
                         are left, right and middle. Pure.
    project.js           serializeProject / applyProject (JSON show files) and
                         History (whole-snapshot undo/redo, dirty tracking).
    ShowFiles.js         The show as a document: save, open, start anew, ask first,
                         safety copy, find its song. Talks to show-files.js.

  demo/
    show.js              The demo show, by hand (DEMO_SHOW, HIGHLIGHT).
    song.js              Its song, composed in code. Pure; also the tests' song.
    songWorker.js        …on a thread of its own.
    demo.js              Puts the two together (demoSong()).

  ui/
    Shell.js             Workspaces (Build/Program/Live), splitters, panel collapse,
                         Simple/Pro, "More" open-state memory.
    TopBar.js            Brand + project name, file/undo, workspace tabs,
                         transport + BPM, Simple/Pro, output popover, help.
    Welcome.js           The start screen: a song, recent shows, demo, empty,
                         open; Simple or Pro. Calls back; app.js does the work.
    ShowMaker.js         The bar over the 3D view after "Make a show from a song":
                         where the lasers stand, how many, into the audience or above
                         people, mood, energy, new take.
    ViewportOverlay.js   Views, tools, atmosphere sliders, flat laser preview,
                         sparks button, camera hint, empty-room note.
    Stage.js             Full screen: only the show, with a hint that fades.
    VideoExport.js       "Save as a video": draws the show picture by picture into
                         an H.264 encoder and Mp4.
    Inspector.js         Right panel: fixture / track / marker / venue / show
                         views; hosts the CueInspector for clips.
    FixtureLibrary.js    Build library: fixture cards (drag / + / double-click),
                         "Place mirrored pairs", "Import (MVR, QLC+, xLights)…".
    ImportRigDialog.js   MVR / QLC+ / xLights import, on a *source* adapter
                         (mvrSource / qlcSource / xsqSource: kinds, plan(),
                         shows, buildShow(), optional markerTracks): one row
                         per kind of fixture (count, guessed type + why, type
                         select), the options (replace/add, fit room, centre,
                         keep addresses/re-patch) with an overlap warning, and
                         (QLC+, xLights) a Show / Sequence picker, a markers
                         timing track, replace/add the timeline.
                         app.js applyRigImport() / addImportedShow() apply it.
    ContentLibrary.js    Program library: patterns (moving pictures), looks and
                         single effects, search, drag / double-click to add.
    PatchSheet.js        Build bottom panel: fixture list + DMX columns (Pro).
    CommandPalette.js    Ctrl+K: every command by everyday words, then the
                         guide's best answers (GuideReader.find()).
    GuideReader.js       The user guide dialog (F1, ? → User guide, Ctrl+K):
                         fetches guide/*.md (page order = the links in
                         guide/README.md), contents + section search, keeps
                         .md links inside with a Back stack; web links go to
                         window.open → main.js → system browser.
    markdown.js          Small Markdown → HTML renderer for the guide (headings
                         with GitHub-style ids, lists, tables, quotes, code,
                         images); escapes raw HTML. Pure, Node-testable.
    LivePanel.js         Live workspace: section pads (left), masters (right),
                         now/next strip + song overview (bottom); quantised
                         jumps; writes engine.masters. Hosts the AutoPanel
                         above the pads (live.autoRoot).
    AutoPanel.js         Live Auto pad (A) + status/meter/tempo heard, and
                         autoForm / bindAutoForm: the settings form shared with
                         the dialog.
    AutoShowDialog.js    The Auto show window: energy + sections + drops chart
                         with the sweep line and side ticks under the bars,
                         the song-map editor (click a section: type, mood),
                         settings, Generate (app.js pregenerate() writes the
                         clips; editSection() / resetSongMap() keep
                         engine.songMap).
    Tour.js              5-step spotlight tour (TOUR_STEPS: target selector,
                         workspace, panel to open); restores the workspace.
    LaserDialog.js       "Real lasers": interfaces found, which laser of the show is which,
                         where each may shine, test picture, on / off. Works on RealLasers.
    LightsDialog.js      "Real lights": the USB adapter, Art-Net, every light with its address
                         (and switches), Flash, sparks allowed. Works on RealLights.
    ChannelsDialog.js    "The channels of your light": the DMX table of a real one.
    SettingsDialog.js    Settings (gear, Ctrl+,): Theme cards + Custom colour
                         pickers (live), start screen, Simple/Pro + Reset panels,
                         Sharpness, Sound delay, Updates.
    theme.js             Themes: THEMES, CUSTOM_KEYS (14 pickable tokens),
                         setTheme/applyTheme (data-theme + data-tone on <html>),
                         tc(token, alpha) — a token as a canvas colour, cached
                         until the theme changes.
    Updates.js           The update popup + weekly check (prefs updates.auto /
                         .last / .skip): info → downloading → ready (save
                         first if dirty) → install; waits while a song plays
                         or Live is open. Talks to updater.js via appBridge.
    icons.js / logo.js   Hand-drawn SVG icon set; the logo generator.
    dom.js / overlays.js Helpers (esc, fmtTime, colour, prefs, more()); popovers,
                         right-click menus (menu()), questions (ask()), toasts.

  dmx/
    UniverseHub.js       Single source of truth. get/setChannel, applyExternal,
                         snapshotForIpc, clearUnowned. 1-based addresses.
    RealLights.js        What real lights get of it: nothing while they rest, no sparks
                         nobody allowed; switches(address). Pure.
    UsbOutput.js         The USB adapter in use, as the page sees it (prefs output.usb).
      + usb-dmx-worker.js  …its thread: what is plugged in, the chosen one opened again.
    usb-dmx.js           UsbDmx: asks an adapter who it is, then speaks Pro (messages) or
                         makes the signal itself (Open). Pure; `port` is a SerialPort.

  fixtures/
    Fixture.js           Base: hub read helpers (ch/attr by name), position/rotation
                         get/set (_rotObject), mirror link, pickRoot.
    FixtureProfile.js    Channel layout as data + built-in profiles
                         (MovingHeadRGB, ColdSpark2, LedParRGB, BattenRGB,
                         PixelBarRGB, LaserRGB, PodiumProp). And a real light's own:
                         channelJobs(), normalizeChannels(), ownProfile().
    registry.js          type key -> factory (the add/place/load seam).
    MovingHead / LedPar / Batten / PixelBar / LaserProjector / ColdSpark / Podium
                         Each builds its own geometry, reads attrs, has dispose().
                         Those that light the floor describe it in `pool`.
                         LaserProjector: `laser` (draws clips) + `ring` (the DMX
                         laser), both LaserRigs.

  viz/
    laserLight.js        Laser light in haze: materials + geometries for sheets,
                         beams, traces, spots, lens. (DESIGN_DECISIONS "Laser
                         light".)
    beam.js              Moving-head beams: analytic fresnel cone shell +
                         shared hazeUniform, roomUniform. (See "beam trap".)
    SpotPool.js          Real spotlights, shared by the fixtures (at most 16).
    Bloom.js             Bloom + Finish: the glow, tone mapping, sRGB.
    Views.js             Audience / Overview / Top, following the task; Wall: the figures
                         of lasers that stand together.
    Sharpness.js         Fewer pixels on a slow computer. Pure.
    Room.js              Parametric venue (back-face box + floor grid at 0.5 m).
    HouseLight.js        Toggleable flood + the work light in Build.
    Truss.js             What the lights hang from: builds itself above every row of
                         them (trussLines()), poles for low ones. Not in the show.
    Atmosphere.js        Haze / room light / house light state + setters
                         (shared by the overlay sliders, show files and undo).
    strobe.js            Pure strobe gate helper.

  show/
    ShowEngine.js        Owns tracks, cues, markers + groups. update(): orders cues
                         by lane (track order), applies each look's layers via
                         the sink, _flush() (HTP intensity / LTP colour+position),
                         _renderLaser(). moment(cue, …): a laser cue's values at
                         one instant (also for the inspector's preview).
                         coveredBy(cue), lookName(), fadeAt().
    looks.js             Look layers: SLOTS, slotOf, makeLayer, setLayer,
                         removeSlot, normalizeLayers; the LOOKS presets.
    effects.js           Per-attribute fixture effect registry (intensity/colour/
                         position) + waveform-driven apply + sink writers
                         (writeAttr/writeRGB) + paramsFor().
    waveforms.js         wave(shape,phase,duty), SHAPES/DIVISIONS/FANS, fanPhase.

  audio/
    AudioEngine.js       Web-Audio decode, play/pause/seek, volume (after the
                         analyser), peaksRange() for the waveform. Two clocks:
                         position (sent) and currentTime (heard). levels(t):
                         bass/mid/high of the song at a time. For live Auto:
                         bands() (even dB steps + `bright`), lean() (left/right
                         balance), startInput()/stopInput()/inputBands()/
                         inputSound() (a mic or line-in, never played back).
    levels.js            songLevels(buffer): those levels, worked out once at
                         load. Pure.
    heard.js             What was worked out about a song, kept with its buffer:
                         once(buffer, part, make), keep(buffer, parts).
    listening.js         listenTo(buffer): has all of that made on other threads
      + listenWorker.js  (levels, envelopes, tempo, features), so loading a song
                         doesn't stop the window.
    fft.js               fftTables(n), fft(re, im): our radix-2 FFT, shared by
                         bpm.js and auto/analyze.js. Pure.
    bpm.js               analyzeTempo(buffer) -> { bpm, offset, confidence,
                         alt, margin }; beatOffsetAt(buffer, bpm) for ÷2 / ×2;
                         trackBeats(buffer, bpm): the beats of music that
                         doesn't keep one tempo (null when it does). Pure.
    BeatEar.js           Tempo and beat of live sound: take(samples, rate) →
                         bpm, sure; run(dt) → the beat for the next picture. Pure.

  media/mp4.js           Mp4: writes H.264 + AAC/Opus into an MP4, front to back
                         (head, piece, tail). Pure bytes.

  import/                File imports. Pure; no DOM, no Three.js; Node-testable.
    zip.js               readZip(): read-only zip (central directory by hand,
                         deflate via DecompressionStream). No dependency.
    xml.js               parseXml(): small non-validating XML -> plain tree
                         {tag, attrs, children, text} + child/children/
                         descendants/childText helpers (namespace-agnostic).
    rig.js               What every rig importer shares: guessType() from names
                         (+ GDTF attrs), GROUP_OF_TYPE, finishPlacement()
                         (centre, floor, fit room), assignAddresses() (keep /
                         re-patch for our channel counts), kindsOf().
    qlc.js               readQlc() (.qxw: fixtures, functions, groups, 2D
                         Monitor, shows), planRig() (Monitor positions or rows
                         by type), convertShow() (Show tracks -> our tracks per
                         group; Scene/Chaser/Sequence/EFX/RGBMatrix/Collection
                         -> layers with exact timing), qlcSource().
    xlights.js           readXsq() (.xsq: song, palettes, EffectDB, timing
                         tracks, model effects), guessModel(), effectLayers()
                         (xLights effect name + palette -> our layers),
                         bpmFromTiming(), convertSequence(), xsqSource().
                         No rig: models map onto the current rig's groups.
    mvr.js               readMvr() (scene + per-spec GDTF info), guessType(),
                         placeFixture() (MVR Z-up mm -> scene Y-up m, rotation
                         via C·R·Cᵀ -> Euler XYZ, laser/floor corrections),
                         planRig() (centre, floor, fit room) and
                         mvrSource() for the dialog.

  auto/                  Auto. Pure; no DOM, no Three.js; Node-testable.
    analyze.js           analyzeSong(buffer, {bpm, offset}) → { meter, drift, first,
                         bars, beats, drops, sections, sweeps, glide, sides, notes }.
                         frameFeatures() (one FFT per 23 ms) → beats (plain grid or
                         trackBeats) → beatsPerBar(), downbeatPhase() → bars →
                         findDrops(), findSections() (sectionCuts, builds, the big
                         moments, repeats, moods) → findSweeps(), findSides().
                         Song map: normalizeSongMap / songMapFits / editAt and
                         applySongMap(an, map): the user's kind / mood edits on top.
    director.js          LOOKS (what each pattern is good for), MOODS,
                         MOOD_PALETTES, AUTO_DEFAULTS, normalizeAutoSettings();
                         generateShow(an, settings, { palettes, rig, seed,
                         leanSign }) → { cues (lane: all | left | right, or v0 … v3),
                         lanes, markers, palettes, sections, followed }. LiveDirector:
                         follow(show) runs that show with its song; update()
                         improvises by ear; cueFor(i) = what projector i draws.
    burst.js             The style "From the middle": riff(an, section) (which moments
                         of a bar come back) and burstShow() (the whole song in rays,
                         on four tracks); hands() are the gestures.
    liverays.js          The same style by ear: RiffEar learns the riff, LiveRays
                         plays it.

  timeline/
    Transport.js         Master clock (audio time or free-run, looping at
                         loopEnd), bpm, beatOffset (where bar 1 starts),
                         byHand (the user set the tempo), loop {a, b}, held (the
                         clock stands at a given time: making a video).
    TimelinePanel.js     The timeline: ruler (bars, markers, loop), song waveform,
                         named track rows, clips (move/trim/fade/select), zoom,
                         scroll, follow, drop target, add/delete, menus.
    clipArt.js           How a clip looks: its colours, its pattern's picture.
    clipEdit.js          Copy, paste, duplicate, split. Pure.
    CurveLanes.js        Keyframe curves under an open laser track (Pro).
    CueInspector.js      Edits the selected clips; looks here, lasers in…
    LaserCueView.js      …the laser editor: preview, pattern, colour, moves, size
                         and place, keyframes (Pro).
    cueTiming.js         The Timing block both share (length, fades, track).
    dnd.js               What is being dragged from the library.
    snap.js              snapTime (beat grid) / snapKeyU (half-beats + cue ends).

  laser/
    patterns.js          Vector pattern library (strokes in -1..1 galvo space, some
                         with `flow`: strokes as a function of a running phase; the
                         rays also take how far they are `open`, which is their Size),
                         PATTERN_GROUPS, the Text font (14-segment), the
                         imported-pattern registry (allPatterns, patternByKey,
                         setImported/addImported/removeImported,
                         onPatternsChanged), patternStrokes(), drawPatternThumb().
    frame.js             LaserFrame + buildFrame(f, pattern, values, output): what a
                         projector draws, as pieces and dots, its trail, and how bright one
                         scanner can make all that (cost, thin); galvoMap();
                         drawFrame() (flat) / drawAerial() (as seen in haze) /
                         drawFront() (rays, seen from in front) on a canvas. Pure.
    moves.js             MOVES: "Move with the music"; applyMoves(), newMove(),
                         normalizeMoves(). Pure.
    ilda.js              ILDA .ild reader (formats 0/1/2/4/5) -> frames of
                         coloured strokes; compact base64 encode/decode for the
                         show file; importIlda / serializeImported /
                         loadImported. Pure data; Node-testable.
    envelopes.js         LASER_PARAMS (ranges/labels/formats — single source of
                         truth) + pure keyframe math: evalEnvelope, valueAt,
                         resolveLaserParams, setKey/removeKey/clearKeys,
                         keyTimes, loadAnim. No Three.js; Node-testable.
    LaserRig.js          One projector's output from its frame: light in the room
                         (viz/laserLight.js meshes) and the flat preview. One per
                         Laser projector fixture (fx.laser), plus the engine's
                         fallbackLaser.
    palettes.js          Preset palettes, LASER_COLORS (the ready colours),
                         colorRef normalising, paletteColor() (pick / beat cycle
                         + fade / blend from one into another through the clip / mix:
                         several at once), projector output defaults. Pure.
    galvo.js             What mirrors can do: the price of a ray, a line, a jump in points;
                         angles (mirrorsFor, placeOf); guardLine() / lift(): the line no
                         light goes below; route(): which thing next. Pure.
    scan.js              tracePath(): the way one beam takes through a frame; pack(): the
                         same for one projector (angles, colours, limits). Pure.
    stream.js            PointStream: the endless row of points, and the last check of what
                         may shine. Used by the main process and the USB worker. Pure.
    RealLasers.js        Which real laser draws what which one in the room does, its
                         settings (prefs lasers.links / .sets), on / off, sending.
    usb.js               The Helios interfaces, as RealLasers wants them
      + usb-worker.js    …on a thread of their own, with helios.js (the protocol).

  placement/
    PlacementController.js  Drag-in placement (HTML5 DnD) + ghost preview + snap +
                            mirror, always inside the room.
    EditTools.js            Select/Move/Rotate via TransformControls, blue highlight,
                            mirror transforms.
    placement.js            Pure snap/mirror/placementPoints helpers.

  patch/
    Patch.js             Patch registry (entries, rename, repatch, collisions,
                         nextFree across universes, line (new addresses in a row),
                         refresh, batch, clear).

test/                    `npm test` (= node --test).
  artnet-roundtrip.js    DMX over the loopback, several universes; sACN packets.
  real.test.mjs          Real lasers: the way through a picture, the guard line, every
                         protocol against made-up projectors (lib/lasers.mjs).
  lights.test.mjs        USB-DMX against made-up adapters (lib/adapters.mjs), what goes out.
  auto / rays / lasers / song / show / view / mp4 / import / guide / updater .test.mjs
                         Auto on songs with known answers, patterns + frames +
                         moves, tempo, show files + undo + clip editing,
                         sharpness, the MP4's boxes, QLC+ and xLights files, the
                         search box and every link in the guide.
  lib/                   A show without a window; the demo song as a buffer; a small
                         QLC+ workspace.

tools/                   For working on the app; not in the installer.
  drive.mjs, hook.cjs    Drives the real app from a script (DEV_WORKFLOW).
  guide-shots.mjs        Retakes every picture of the guide.
  ray-picture.mjs        An Auto show "from the middle" as one picture of its movement.

guide/
  README.md, 01-…13-*.md, how-do-i.md, video.md, real-lasers.md, real-lights.md
                         The user guide (shown on GitHub and by ui/GuideReader.js).
                         README's links set the page order; img/ holds the
                         screenshots. Shipped in the installer (package.json
                         build.files).

scripts/
  make-icons.js          npm run icons: renders logo.js → build/icon.ico (16–256),
                         build/icon.png, build/icon.svg, src/assets/icon.png.
  builder-include.js     electron-builder onNodeModuleFile hook (keeps
                         three/examples/jsm in the package — see DEV_WORKFLOW).
.github/workflows/
  release.yml            On a vX.Y.Z tag: test, build the NSIS installer,
                         publish a GitHub Release with the CHANGELOG section.
```

## The cue model

All cues live in `ShowEngine.cues`; each cue has
`{ id, kind, start, duration, track, lane, params, fadeIn?, fadeOut? }`. `track` is the
id of its track in `ShowEngine.tracks` (`{ id, name, kind: 'laser'|'fixture', groupId,
target, mute, solo, open, auto }`, top first). `engine.syncTracks()` derives `lane` (=
track index; 0 = top = highest priority) and, for fixture cues, `groupId` from the
track. `engine.audible(cue)` applies mute/solo. `engine.markers` holds the
section markers `{ t, name, auto? }` (sorted).

### Fixture cue (`kind: 'fixture'`) — a look
`{ name, groupId (from the track), layers: [{ effectKey, params }] }`, at most
one layer per slot — intensity / colour / position ("Movement") — kept in slot
order by `looks.js`. The engine runs every layer on the track's fixtures. Each
layer is one per-attribute effect from `effects.js`:
- **Intensity:** `i-flat`, `i-wave`, `i-audio`, `i-chase`
- **Colour:** `c-static`, `c-rainbow`, `c-two`
- **Position:** `p-static`, `p-circle`, `p-wave`
- (plus `sparks`)

Shared params (effects use a subset, declared in each effect's `controls`):
`shape, rate, sync, division, size, base, phase, spread, fan, dir, duty, band,
color, color2, pan, tilt`. Effects write via `c.out`; merge is HTP intensity /
LTP colour+position (see DESIGN_DECISIONS).

### Laser cue (`kind: 'laser'`)
`{ pattern, params, anim?, moves?, colorRef?, text?, fps? }`. `params` are BEYOND's **7 Key
Effects as static values** plus Flow and Trail: `{ size, rotX, rotY, rotZ, posX, posY,
color[3], brightness, points, scan, flow, trail }` (rotation in radians). Ranges/labels live in
`LASER_PARAMS` (`envelopes.js`).

What it looks like at one instant (`engine.moment()`), in this order:
1. **Values:** `resolveLaserParams(cue, u)` — `params`, with keyframes over them.
2. **Colour:** `colorRef` — `null` (own colour) or `{palette, mode:'pick'|'cycle'|'blend'|
   'mix', index, every, fade, to?, of?}`; a cycle steps on song beats, a mix gives the parts of
   the pattern the colours `of`.
3. **Moves:** `applyMoves(cue.moves, values, beat, levels)` —
   `{ pulse: { amount, every }, spin: { every, dir }, follow: { amount, to }, … }`, on the
   song's beat (`(time − beatOffset)·bpm/60`).
4. **Fades** (`fadeAt`) and the masters scale the brightness (and size).
5. **The pattern's strokes** at `flow × beats`, or an imported pattern's frame at
   `(t − start)·fps`.
6. **The trail:** the same, at a few instants before.

Then `buildFrame()` applies visible points, spin, size, tilt and position, and the
projector's own output (flip/size, then offset; `limit`), and cuts it into pieces and dots
for `LaserRig`. Imported patterns carry a colour per point, multiplied by the cue's.

- `pattern` → `patterns.js`: 56 built-ins `{key,label,group,strokes,flow?,opens?,part?}` in six
  groups, each a list of **strokes** (polylines; a stroke of one point is a beam) in
  -1..1. `text` (`text:true`) draws `cue.text` in a 14-segment font. **Imported** ILDA
  patterns (`group:'imported'`, `colored:true`) have `frames`, `fps` and `data` (base64);
  they live in a module-level registry the show owns (`setImported` on load).
  `engine.patternUsers(key)` guards removing a pattern cues still use.
- **Projectors.** Every fixture with `.laser` is one (`fx.laser` = its LaserRig,
  `fx.laserOut` = `{size,tall,posX,posY,flipX,flipY,limit}`; `fx.real` = what the real laser
  behind it asks for, never saved). A laser track's `target` is `null`
  (all projectors) or an array of fixtures. `_renderLaser` gives each projector the **top
  active audible cue among the tracks targeting it** (lane 0 wins; within a track the one
  that started later). With no projectors in the rig, `engine.fallbackLaser` (standalone,
  over the stage) plays every laser cue; otherwise it's hidden.
- **Palettes.** `engine.palettes = [{id,name,colors:[[r,g,b]…]}]`. `removePalette` bakes the
  current pick colour into its cues first.
- `ViewportOverlay.drawLaser(engine)` composites the selected projector (or all) into the
  preview canvas.

### Keyframe envelopes
```
cue.anim = {
  rotZ: { ease: 'linear', keys: [ { t: 0, v: 0 }, { t: 1, v: 6.283 } ] },
  color:{ ease: 'smooth', keys: [ { t: 0.25, v: [1,0,0.25] }, { t: 0.75, v: [0.1,0.25,1] } ] },
}
```
- `t` is **cue-local, 0..1**; `v` is in the param's stored units (colour = RGB
  0..1 array). Keys are kept sorted; one key per time (`keyEps`).
- Evaluation: before the first / after the last key the value holds; between
  keys `ease` is `linear`, `smooth` (smoothstep) or `step` (hold previous).
- Editing (Pro): in the inspector (`LaserCueView`) ◆ keys the current value at the
  playhead; edits to an animated param (or any param with **Auto-key** on) write
  a key at the playhead — exact when paused, half-beat-quantised while playing;
  Ease and Clear act on the focused parameter. In the timeline, an open laser
  track shows one **curve lane** per animated param (+ the focused one): click
  inside a cue's span = add key, drag = move (half-beat snap, Shift = free),
  double-click / Del = remove. In Simple a slider moves the whole curve.

## Save/load shape (`core/project.js`)
```
{ app:'lightshow-studio', version:5,
  room:{w,d,h},
  settings:{ bpm, beatOffset, tempoByHand?, haze, brightness, house: true|false|'task' },
  fixtures:[ { type, universe, startAddress, label, pos:[x,y,z], rot:[x,y,z], mirror:index|null, laser?:output,
              channels?:{ name, list:[[job]|['fixed',value]…], pan?, tilt?, panBack?, tiltBack? } } ],
  tracks:[ { id, name, kind, groupId, mute, solo, open, target?:[fixtureIndex…]|null, auto?:'song|seconds'|true } ],
  palettes:[ { id, name, colors:[[r,g,b]…] } ],
  patterns:[ { key:'ild:…', name, fps, data:base64 } ],
  cues:[ { id, kind:'laser', pattern, start, duration, track:index, params, anim?, moves?, colorRef?, text?, fps?, fadeIn?, fadeOut? }
       | { id, kind:'fixture', name, groupId, start, duration, track:index, layers:[{effectKey, params}], fadeIn?, fadeOut? } ],
  markers:[ { t, name, auto?:true } ],
  auto:{ intensity, every, palette, groups, imported, alternate, sweeps, stereo, markers, source, mood },
  songMap?:{ song:{ name, duration }, edits:[ { t, kind?, mood? } ] },
  audioName, audioLength }
```
Version 1 (≤ v0.3.0) had no `tracks`/`markers` and a `lane` per cue;
`tracksFromLanes()` converts it on open. Versions 1–2 stored a fixture cue as a
single `effectKey` + `params`; it opens as a one-layer look. Versions ≤ 3 have
no targets / palettes / laser output: tracks play on all projectors, the preset
palettes load, cues keep their own colour. Versions ≤ 4 have no imported
patterns (the registry is cleared). Files without `auto` (any version) get
the default Auto settings; `auto` marks tracks/markers an Auto show made
(they're replaced when it runs again; tracks name the song it was for); `songMap` holds the user's section
edits for the song it names (ignored for any other song). A laser cue without
`params.flow` (before v0.19.0) opens with 0: its pattern stands still, as it did. All of
these are optional fields, so the version stayed 5; older apps ignore what they don't
know.

`applyProject` rebuilds the room and the fixtures (relinking mirror pairs by index) —
unless they are the same as what's standing —, the tracks and markers, re-adds cues by
kind onto their tracks (`loadAnim`, `normalizeMoves`, `normalizeColorRef`), applies the
settings, and stops the transport. It is also where a file's values are checked: what
gets past it is a number in range, a known choice or a text (DESIGN_DECISIONS "A show file
is a stranger's text"). Undo/redo snapshot this same JSON but pass
`{ undo: true }`: the playhead stays and tracks and cues get their ids back, so the
selection and the open inspector survive Ctrl+Z. Output settings (Art-Net IP, sACN, the USB
adapter, **everything about real lasers**), the theme, sharpness and sound delay are
per-computer preferences, not part of the show file.
Where each song lives on this PC is kept by `show-files.js`, outside the show.
