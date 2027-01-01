# Design decisions — the WHY (read before refactoring)

This file exists because the code reads fine on its own, but several choices look
"wrong" or "over-complicated" until you know what they're protecting against.
Each entry is **Decision → Why → Don't undo it because…**. If you're about to
simplify something and it's listed here, that simplification probably re-breaks a
bug or a constraint we already dealt with.

(In these notes and in the code, a thing on the timeline is a *cue*. The user knows it
as a **clip**: see "One word for each thing".)

---

## Platform & constraints

### No build step / no framework / no bundler
- **Decision:** Plain ES modules via an importmap in `src/index.html`; Three from
  `node_modules/three/build/three.module.js`; addons from
  `node_modules/three/examples/jsm/`. No React, no TS build, no Webpack/Vite.
- **Why:** The product ships to non-developers who double-click
  `Start Lightshow.bat`. First run does `npm install` + fetches the Electron
  runtime and just works. A build toolchain would break the one-click promise and
  add maintenance.
- **Don't undo:** Adding a bundler/framework is the single biggest way to make
  this app un-shippable to its actual users. If you need a dev convenience, find
  one that doesn't require an install-time compile.

### Audio decode uses Web Audio, not FFmpeg
- **Decision:** `AudioEngine` decodes with `AudioContext.decodeAudioData`.
- **Why:** Chromium (Electron) decodes mp3/wav/ogg/m4a natively. FFmpeg would be a
  heavy native dependency that complicates the one-click install (same reason
  Enttec USB / `serialport` is deferred).
- **Don't undo:** Only reach for FFmpeg if the user explicitly needs a format
  Chromium can't decode, and even then keep it optional.

---

## DMX core

### UniverseHub is the single source of truth; fixtures read by address
- **Decision:** All channel state lives in `UniverseHub` (1-based, `Uint8Array(512)`
  per universe). Fixtures only know their `universe`+`startAddress` and read
  channel values; they resolve attributes by **name** via `FixtureProfile`
  (`attr('Pan')`), not by magic offset numbers.
- **Why:** Mirrors a real DMX wire. The payoff: **External-console mode drives the
  3D scene with zero extra code** — whether the bytes came from our show engine
  or from QLC+/grandMA over Art-Net, fixtures read them the same way. And decoupling
  channel layout into `FixtureProfile` is what lets a future GDTF importer, the
  patch UI, and paperwork export all read one source.
- **Don't undo:** Don't let fixtures hold their own copy of state or write DMX
  back "for convenience"; don't hardcode channel offsets in fixture scripts again.

### Main process runs a steady 40 Hz output tick, separate from render
- **Decision:** `main.js` mirrors the universe buffers and sends Art-Net/sACN on
  its own 25 ms tick, independent of the renderer's `requestAnimationFrame`.
- **Why:** A render stall (GC, a heavy frame) must **not** cause gaps in DMX
  output — that would strobe real fixtures. The renderer pushes buffers over IPC;
  the main process paces the wire.
- **Each tick is set to when it is due** (v0.19.0). Windows timers are coarse: a plain
  `setInterval(25)` fired every 31 ms, 32 times a second instead of 40.
- **The main process runs at high priority** (v0.19.0). With the processor full (Blender
  rendering), packets came in gaps of up to 205 ms now and then; at high priority, over the
  same minutes and taking turns, never more than 32 ms. (Later runs had 38 and once 47: one step
  of the Windows clock late, nothing to hunt for.) "Above normal" made no difference. It can
  have it because it does next to nothing: **keep heavy work out of the main process**, now
  more than ever. Its child processes (page, graphics) don't inherit it.
- **Every packet is a copy.** `socket.send` reads its buffer later; with one shared packet
  buffer, all universes of a tick could go out with the last one's data. And sACN counts
  its sequence *per universe*: with one counter, receivers drop packets as out of order.
- **The show goes on while minimised:** `backgroundThrottling: false`, and a timer in
  `app.js` moves the show on when no frames come. Before, a minimised window froze the
  lights on stage.
- **Don't undo:** Don't move DMX output into the renderer loop.

### Shutdown: clear the tick before closing sockets (+ guarded sends)
- **Decision:** `window-all-closed` stops the output tick **before**
  `artnetOut.close()`. Senders set `ready=false` in `close()` and wrap
  `socket.send` in try/catch. In between, every universe is sent once more, dark (v0.19.0):
  a node holds what it got last, and lights that stay on after the app has gone look broken.
- **Why:** The 40 Hz tick was firing once more after the dgram socket closed →
  `ERR_SOCKET_DGRAM_NOT_RUNNING` → an Electron error dialog on exit (reported by
  the user). Three layers of defense so it can't recur.
- **Don't undo:** Keep the ordering and the guards.

---

## Fixtures & placement

### FixtureProfile: channel layout is data, not code
- **Decision:** `FixtureProfile` is `{ name, channels:[{name, offset, bits}] }`.
  Fixtures resolve `attr('Dimmer')` etc. through it; the base `Fixture` exposes
  `attr/attr01`.
- **Why:** See UniverseHub above — one source of channel truth, GDTF-ready.
- **A light can have the channel list of a real one** (v0.19.0): see "Real lights".
- **Don't undo:** This is the seam GDTF import plugs into. Keep it.

### Fixture type registry (`registry.js`)
- **Decision:** `FIXTURE_TYPES` maps a type key → `{ label, onTruss, create(hub, scene, opts) }`.
- **Why:** The "Add fixture" UI, drag-placement, and save/load all go through this
  one seam, so nothing special-cases where a fixture came from. GDTF import will
  register types here too. Every fixture also gets a `typeKey` for serialization.

### dispose() frees per-instance resources but not shared materials
- **Decision:** Each fixture's `dispose()` removes its scene objects and disposes
  geometries/per-instance materials, but **skips module-level shared materials**
  (e.g. `bodyMaterial` shared across all moving heads).
- **Why:** Disposing a shared material would break every other fixture of that
  type. Needed so add/remove doesn't leak *or* corrupt.
- **Don't undo:** Don't "tidy up" by disposing everything in a blanket traverse.

### Selection highlight = material swap, not emissive mutation
- **Decision:** On select, `EditTools` swaps each body mesh's `.material` to a
  shared blue `HILITE` material and restores the originals on deselect. Beams and
  spark points carry `userData.ignorePick`.
- **Why:** Mutating `bodyMaterial.emissive` would light up **all** fixtures that
  share that material. Swapping the per-mesh reference is isolated. `ignorePick`
  means you grab the fixture body, not its (large, invisible-ish) beam cone.
- **Don't undo:** Don't set emissive on shared materials to highlight.

### Placement: mirror-by-default across x=0, snap to 0.5 m
- **Decision:** Drag-in placement mirrors across the venue centre (x=0) by
  default; snaps to a 0.5 m grid. Mirror pairs are linked (`fx.mirror`) so moving
  or rotating one moves/reflects the twin.
- **Why:** The venue is centred on the origin, so x=0 is the natural symmetry
  axis — a standard lighting convention. 0.5 m matches the room floor grid.
  Mirror-rotation reflects as **(pitch, -yaw, -roll)** across the YZ plane.
- **Don't undo:** The room is centred on origin on purpose; keep it.

### Move/Rotate use a Three.js TransformControls gizmo, rotation is full 3-axis
- **Decision:** `EditTools` uses `TransformControls` for Move (X/Y/Z) and Rotate
  (X/Y/Z rings, snapped to 15°), driven through a proxy object. Rotation is a full
  Euler `[x,y,z]` on every fixture (`_rotObject()` in the base class).
- **Why:** Standard 3D-editor feel, discoverable. It started yaw-only (the ask was
  "rotate at 45°"; 15° since v0.19.0, lasers need finer aim) and was widened to 3 axes
  when the user wanted it. The
  pointerdown listener is **window capture-phase** so grabbing a fixture pre-empts
  OrbitControls before it starts an orbit.
- **Gotcha:** `scene.add(transformControls)` is valid in three r0.165 (the helper
  split came later). Project files store rotation as `rot:[x,y,z]` (old `yaw`
  number still loads via back-compat).

### Light on the floor comes from a pool of spotlights (v0.19.0)
- **Decision:** fixtures don't own a `SpotLight`; they describe the light they give
  (`fx.pool`) and `viz/SpotPool.js` hands a fixed set of at most 16 to the brightest.
- **Why:** three.js pays for every spotlight at every pixel, builds a new shader whenever
  the number of *visible* lights changes (each light that went on or off stalled the
  picture), and past a couple of hundred the shader doesn't compile at all: big rigs
  showed a black room. The set grows in fours and lights are dimmed to zero, never hidden.
- **Don't undo:** don't give a fixture a light of its own, and don't toggle `.visible` on one.

---

## The beam shader (the trap)

### Beams are a fresnel cone shell, and the fragment must NOT read distance-from-axis
- **Decision:** `src/viz/beam.js` renders a unit **cone shell** (lateral surface,
  apex ring + end ring) with a **fresnel** fragment (bright toward the silhouette)
  and `computeVertexNormals()` on the geometry.
- **Why / the trap:** The original shader computed `radial = f(length(vPosOS.xy)/radiusAtZ)`.
  On a cone *shell*, every fragment sits exactly at the cone radius → `r ≡ 1` →
  `radial ≡ 0` → **the beams multiplied to zero and never rendered at all.** This
  was the actual cause of the "haze does nothing / no cones" bug. There is no
  per-fragment "distance from the beam axis" available on a shell, so the
  brightness comes from a fresnel term instead.
- **Don't undo:** If you "simplify" the beam shader back to reading radial distance
  from `position.xy`, the cones go invisible again. The geometry is a shell; you
  cannot sample interior radius. Keep the normals + fresnel.
- Intensity values were tuned against ACES tonemapping + bloom and the
  Room-brightness exposure control; big changes there wash the cones out.
- **They melt away before a wall** (v0.19.0): the walls you look in through aren't drawn,
  so a cone that ran on past them, or was cut off at them, looked broken. The shader fades
  it over the last stretch before the room's box (`roomUniform`, shared with the lasers).
- **Movement sizes are small on purpose:** a head pans 540°, so a size of 1 swings it
  ±270°, twice round the room. The ready-made looks use 0.15–0.22; the old defaults of
  0.6–0.7 spent most of the time lighting the back wall. Imports keep the file's swing.

---

## Audio / timeline / clock

### Transport is the master clock; one BPM source of truth
- **Decision:** `Transport.time` follows the song when a track is loaded, else
  free-runs. BPM lives on the transport; the one BPM field (top bar) writes
  `transport.bpm`, and the engine and beat grid read it.
- **Why:** The demo is alive on launch before its song is ready; the show locks to
  the song when loaded. Two BPM inputs (sidebar + timeline) diverging was a real
  bug — single source fixes it, and the remake reduced it to a single field.

### The lights go by what you hear, not by what was sent to the sound card (v0.19.0)
- **Decision:** `AudioEngine` has two clocks. `position` is the sound card's: how far
  the song has been handed over. `currentTime` is what the speakers play *now*: that,
  minus `ctx.outputLatency` (smoothed; about 40 ms on the test PC), minus the user's
  own offset (Settings → Sound, pref `sound.lights`). Everything you see reads
  `currentTime`; a loop jumps by `position`, or it would play a bit past its end.
- **Why:** 40 ms is a visible gap between a kick and its flash, and Bluetooth is far
  worse *and* misreports itself — hence the slider, "until the lights hit on it".
- **Don't undo:** don't read `ctx.currentTime` for anything on screen. Smooth the
  reported latency: it jumps when the device changes, and the clock with it.

### With no track, the free-running clock loops at the show's end
- **Decision:** `app.js` sets `transport.loopEnd` = the last clip's end every
  frame; with no audio loaded, `Transport.update` wraps to 0 there.
- **Why:** The free-run clock used to run forever: the app went dark after the last
  clip and the playhead walked off the timeline. "It launches with a working show" is
  a core promise. With a track loaded the audio clock rules and stops at the
  track's end as before.

### Auto-BPM: band onsets, repetition, folding (rebuilt in v0.17.0)
- **Decision:** `src/audio/bpm.js` `analyzeTempo()` works in five steps (the
  file's header has the detail): onsets per third-octave band, each compared
  with the last 100 ms; a beat period (70–180 BPM) scored by how well the
  song repeats after 1, 2, 4, 8 and 16 of it; the song folded onto that
  period to sharpen it to about 0.01 BPM; half / double / other relatives
  chosen by the energy on the beats; whole tempi preferred when they fold
  just as sharply. It returns `{ bpm, offset, confidence, alt, margin }`.
- **Why it replaced the old one** (energy-onset autocorrelation + parabolic
  interpolation, ~±1 BPM): tuning Auto on a real track showed that
  everything else stands on the grid. One BPM off drifts a bar within a
  minute, and a full-band energy envelope takes a wobbling synth or a
  tremolo for a drum roll. Comparing each band with a 100 ms window instead
  of the previous frame is what stops that.
- **Half/double is a judgement call, so the user gets buttons.** 82 and 164
  both fit the same music. The detector picks one and reports the runner-up
  (`alt`, `margin`); when it's close, the "Loaded" message says so, and
  **÷2 / ×2** sit next to the BPM. They find the beat again for the new
  tempo (`beatOffsetAt`).
- **Bar 1 = the first downbeat.** After detection, `alignBars()` moves
  `beatOffset` to the analysis's drop-anchored bar start, so the ruler's bar
  numbers match the music and Auto's bars. The inspector field is called
  "Bar 1 starts at" for the same reason.
- **A hand-set tempo wins for its song.** Typing a BPM, ÷2 / ×2 or editing
  "Bar 1 starts at" sets `transport.byHand` (saved as `tempoByHand`).
  Loading the same song again (opening a show, then its song) keeps it;
  another song is detected fresh.
- **Music played by people** doesn't keep one tempo. `trackBeats()` follows the
  real beats, but only Auto uses them; the timeline's grid stays a plain BPM, because a
  ruler with bars of different lengths would be harder to work with than one that is a
  little off.
- **The window blocks for a second or two** while it listens, so a
  "Listening to…" message is shown and painted first. No worker: the
  analysis is pure and fast enough, and a worker would need the samples
  copied or transferred.
- **Don't undo:** the 100 ms reference window, and trying the relatives
  (step 4). Both were added for failures on real music.

### Timeline window grows to fit cues (so resize grips stay reachable)
- **Decision:** With no audio, the timeline window = `max(30, longestCueEnd + 4)`.
  Seeded cues have **finite** durations (16 s), not 3600 s.
- **Why:** A 3600 s seed cue put its right-edge resize grip off-screen (reported
  bug). Finite durations + a growing window keep every cue's grip reachable and
  let you drag-extend a cue past the default window without a track loaded.

### Canvases sit absolutely inside a sized wrapper
- **Decision:** Every timeline canvas — ruler, waveform, curve lanes
  (`.tl-cv`, `.crv-body`) — is `position:absolute; inset:0` inside a wrapper
  whose size comes from layout.
- **Why:** A canvas in a flex column feeds its backing-store size (which we set
  from its CSS size × devicePixelRatio) back into layout and grows every frame;
  before the remake that squeezed the waveform to 0 px and ballooned the curve
  editor to 350 px.
- **Don't undo:** Keep canvases out of the flex/grid size calculation.

---

## The cue & effect model (this is where the design is still moving)

### Why the fixture-cue model is "per-attribute" — and why the user found it unintuitive
- **What it is:** A fixture cue runs **one** per-attribute effect — Intensity
  *or* Colour *or* Position (`effects.js`, grouped by `attr`). Effects are
  waveform-driven (shape / rate / beat-sync division / size / base / phase / fan /
  direction / duty). You build a "look" by **stacking** an intensity + colour +
  position cue on different lanes.
- **Why it was built this way:** It's the console-correct attribute model and it's
  powerful (independent per-attribute automation, clean HTP/LTP merge).
- **Why the user pushed back:** A single cue is never a complete look — a lone
  Colour cue shows nothing (no brightness), so you must mentally compose 2–3 cues.
  Too steep a mental model for this user's workflow. **This is the friction that
  triggered the laser pivot.** Keep this context: don't "fix" it by collapsing
  effects back into monolithic looks — that was the *old* model we moved away from
  for a different reason (it couldn't layer).

### Merge: intensity = HTP, colour/position = LTP (automatic, per attribute)
- **Decision:** Effects write to the engine **sink** (`c.out.dimmer/rgb/panTilt`).
  The engine accumulates per fixture and flushes once: **intensity takes the max
  across cues (HTP)**, colour/position take the last writer in lane order (LTP,
  lane 0 = top wins).
- **Why:** Standard console behaviour — a base wash at 40% plus a beat-pulse layer
  should ride to 100% on the beat and stay at 40% between (HTP), not get replaced
  down to 0. Colour/position want a single owner (LTP). This replaced an earlier
  per-cue HTP toggle; making it automatic-per-attribute is more correct and less
  for the user to think about.
- **Don't undo:** Effects must not write the hub directly; they go through the
  sink so the merge can apply. The flush is also the per-frame blackout (a fixture
  no cue touched reads 0).

### Groups are resolved by fixture type (for now)
- **Decision:** `ShowEngine.groupFixtures('movers'|'pars'|'bars'|'lasers'|'sparks'|'selection'|'all')`.
- **Why:** Good enough until user-defined groups land (a V2 item). "Selection" =
  the current viewport selection (fed in each frame).

### The laser pivot — cue = pattern, effects = BEYOND's 7 "Key Effects"
- **Decision:** A `kind:'laser'` cue is a **vector pattern** (`src/laser/patterns.js`)
  plus seven parameters as values: **Size, Rotation X/Y/Z, Position X/Y, Colour,
  Brightness, Visible Points, Scan Rate**. `LaserRig` renders the top active laser
  cue as **both** 3D beams-into-the-venue **and** a flat 2D galvo preview canvas.
- **Why:** The user wants parity with **Pangolin BEYOND** (they shared a
  screenshot). In BEYOND, a cue is laser *content* and effects are modifiers you
  keyframe. That model is far more intuitive for a laser show than stacking
  per-attribute fixture cues: one cue = one complete pattern you tune in place.
  The 7 parameters are exactly BEYOND's "Key effect" list.
- **Rendering choice — "Both":** the user explicitly chose both the 3D volumetric
  beams (fits our venue + haze) and the flat galvo preview (BEYOND's projector
  windows). Not either/or.
- **For a beginner the order is another one** (v0.19.0): what it looks like (pattern,
  colour), how it moves with the music, size and place, timing. The Key Effects are
  still all there; `LaserCueView.js` no longer leads with them.
- **Don't undo:** Fixture cues stay for hybrid shows. The laser system is the
  strategic focus; build toward BEYOND, don't collapse the two cue kinds together
  prematurely.
- **Real lasers draw laser cues** since v0.19.0 (see "Real lasers"). The `LaserProjector`
  fixture's DMX channels drive something else, a ring of beams straight down, for lasers
  that only know DMX; a connected laser doesn't draw that.

### Laser light: planes and rays from one frame, not lines (v0.19.0)
- **Decision:** `laser/frame.js` turns a pattern + its values into one frame of plain
  numbers: *pieces* (short lines) and *dots* (standing points). In the room every
  piece is a thin triangle of light from the projector's lens to the wall, every dot
  a solid ray (`viz/laserLight.js`); the flat preview, the clip pictures and the
  library thumbnails draw the same frame. Nothing is raymarched: one instanced
  triangle or quad per piece, placed on the GPU.
- **Why:** The first version drew the picture as bright lines hanging in the air, with
  faint lines back to the projector. It looked like a wireframe, not like a laser.
  What people know from shows is *sheets* you stand under and *beams* you could
  touch, and that is what scanning a line or a point in haze makes.
- **What makes it look right,** in order of how much it matters:
  1. a sheet blazes when you look along its edge and is faint when you look through it;
  2. haze scatters forwards: light coming at you is far brighter than light seen from
     behind the projector. So the default view is the **audience**, not the overview;
  3. light ends at the walls, floor and ceiling and leaves a sharp bright trace there;
  4. slow smoke in the haze, so a still picture lives;
  5. picked colours are decoded from gamma (without it every mixed colour is pale), and
     deep blue and red get a little extra, because the eye sees them darker.
- **Both views agree by construction:** Size and Position are independent, tilt, flip
  and output settings are applied in `galvoMap`/`buildFrame` once. (Stage 1 computed
  3D and 2D separately and they disagreed.) A corner of a shape gets a faint ray, as a
  real scanner slows down there.
- **Don't undo:** the picture must stay finite: limits `MAX_SEGS` / `MAX_DOTS`, and the
  shaders clamp what goes into the HDR buffer, or one pixel floods the bloom.

### The room shows what a 30K scanner can draw (v0.19.0)
- **Asked for by the user:** *"Make sure this is all realistic to real life, I want to go from
  this program to plugging in real devices and it should be 1 to 1."*
- **Decision:** `laser/galvo.js` knows what mirrors can do (the price of a ray, a line, a
  corner, a jump, in points at 30,000 a second), and `buildFrame` adds up what a picture
  costs. All its light is shared: `f.thin = √(FULL / cost)`, between 0.42 and 1.4. Trails
  only get what is left at 30 pictures a second. So a single beam is strong, a full picture
  is paler, and nothing is on the screen that one real beam couldn't draw.
- **Why share the light:** each part used to have its own brightness, whatever else was
  there. That is the one thing everybody who owns a laser notices: with forty beams each of
  them is weak. The square root is a compromise: real light would go down linearly, but an
  eye and a screen don't judge it so.
- **Checked in `test/real.test.mjs`:** every pattern is drawn at least 24 times a second, all of
  it is drawn, and nothing that isn't in it.

### Our own bloom (v0.19.0)
- **Decision:** `viz/Bloom.js` (a "dual filter" bloom + a finishing pass) replaces
  three's `UnrealBloomPass` + `OutputPass`.
- **Why:** three's blurs a few very small copies with a narrow filter: a pin-sharp
  source like a laser's lens got a *square* halo, and thin beams flickered as they
  crossed pixels. Ours is round, steady and cheaper.

### Flow and moves: movement you switch on, not draw (v0.19.0)
- **Decision:** two things move a laser clip without a keyframe. **Flow**
  (`params.flow`) runs the pattern itself: waves roll, tunnels turn. **Moves**
  (`cue.moves`, `laser/moves.js`) are ten ready-made movements — pulse, flash, spin,
  sway, bounce, breathe, turn, draw, strobe, follow — each with *how much* and *how
  often*. They count the song's beats, not the clip's own time, and run on top of set
  values or keyframes.
- **Why:** "Make it pulse on the beat" used to mean drawing a keyframe per beat. It is
  the first thing a beginner wants and the last thing they should have to build. Beat
  time means every clip stays in step, and moving a clip keeps it on the beat.
- **Moves are pure functions** of the beat and the sound's level at that moment, so the
  same time always looks the same: scrubbing, pausing, exporting a video. "Follow the
  sound" therefore reads levels worked out when the song loads (`audio/levels.js`), not
  the analyser, which only knows what is coming out of the speakers right now.
- **At most one of a kind, at most two at a time** is what Auto writes: with three,
  nobody can say what a clip is doing.
- **A trail is the clip a moment earlier** (`params.trail`, v0.19.0): `buildFrame` is given the
  same clip at a few instants in the past (`opts.past`) and draws those fainter and fainter. So
  it works for everything that moves, whatever moves it, and stays a pure function of time.
- **A mixture of colours** (`colorRef.mode: 'mix'`, `of`: which colours of the palette): the
  parts of a figure take turns with them. Asked for by the user: *"mixtures of lights instead
  of single light colors"*. Auto mixes two to four in nearly every gesture.
- **Keyframes stay, in Pro,** for what no move can do.
- **Old shows stand still:** a file without `flow` opens with 0, or v0.18 shows would
  start to move by themselves.

### Fades belong to the clip (v0.19.0)
- `fadeIn` / `fadeOut` in seconds on every clip (`fadeAt`), dragged at its corners. A
  fade is where the clip meets the dark, not an effect to add; cutting a clip in two
  gives each half its own end of it.

### Keyframe envelopes are an overlay on static params (`cue.anim`)
- **Decision:** `cue.params` keeps a plain static value for every parameter;
  `cue.anim[key] = { ease, keys:[{t, v}] }` (optional) overrides it while the cue
  plays. `resolveLaserParams(cue, u)` returns `cue.params` itself when nothing is
  animated.
- **Why:** The earlier plan was polymorphic params (a scalar *or* a keys object).
  That would make every consumer type-check (`LaserRig`, the inspector, the
  `{...params}` copies in save/undo). With an overlay, old saves load unchanged,
  `LaserRig` still only sees numbers, an un-animated cue costs nothing per frame,
  and removing an envelope just freezes its current value back into `params`.
- **Don't undo:** Don't fold envelopes into `params`.

### Key time is normalised 0..1 across the cue
- **Decision:** `t` = fraction of the cue (BEYOND's 0–100% "effect based on
  time" strip), not seconds.
- **Why:** Moving a cue carries its animation with it, and resizing a cue to fit
  the music stretches the animation to fit too — the common case when you extend
  a cue. Trade-off: after a resize, keys no longer sit exactly on the beats they
  were snapped to. Snapping is done against the absolute beat grid at edit time.

### Keying works like After Effects, plus BEYOND's auto-key
- **Decision:** Once a parameter is animated, changing it in the inspector writes
  a key at the playhead; it never silently edits the hidden base value. The ◆
  button keys the current value explicitly (the "start animating" gesture). The
  **Auto-key** toggle (BEYOND's "Enable auto-keying") makes edits to static
  parameters key too. Animated parameters' sliders follow the playhead live.
- **Why:** Without this, moving the slider of an animated parameter would change
  `params` while the envelope keeps overriding it — "I moved it and nothing
  happened". Paused edits key *exactly* at the playhead so the control keeps the
  value you set; edits and ◆ presses **during playback** quantise to the
  half-beat grid, so tapping ◆ lands on the beat and a slider drag records at
  most one key per half-beat instead of one per frame.
- **Not in Simple (v0.19.0):** there no ◆ and no curves show, so quietly adding a key
  would change something the user can't see. A slider moves the *whole* curve instead.

### Envelope editing details
(Since v0.4.0 keys are edited in the timeline's curve lanes — see "Keyframe
curves live under the track"; these rules carried over unchanged.)
- **One key per time:** `setKey` updates a key within `KEY_EPS` (0.3% of the cue)
  rather than inserting; dropping a dragged key onto another replaces it (AE).
- **Snapping:** keys snap to the half-beat grid aligned to the detected downbeat
  (`beatOffset`), and to the cue's ends; **Shift** = free. Laser hits land on
  beats and half-beats, and this matches cue snapping to beats.
- **Seek on key:** while paused, pressing or releasing a key moves the playhead
  to it, so the inspector shows and edits that key's value.
- **Ease is per envelope** (`linear` / `smooth` / `step`), not per key. That covers
  the BEYOND basics; per-key bezier handles are a later refinement.
- **Colour interpolates in RGB** (simple, predictable). HSV interpolation sweeps
  through hues, which could become an option.
- **Del on a focused curve lane never reaches the global handler**, which would
  otherwise delete the selected cue, track or fixture.

### `LASER_PARAMS` is the single source of truth for laser parameters
- **Decision:** `src/laser/envelopes.js` declares each parameter's key, label,
  range, step and display format. The inspector rows, the envelope editor's
  value axis and `loadAnim` (save-file sanitising) are all built from it.
- **Why:** In Stage 1 the laser inspector reused the fixture sliders: Size was
  capped at 1 (a laser zooms *up*, so the range is now 0–2), and rotation showed
  raw radians with no readout. Rotation is **stored in radians** (what `LaserRig`
  consumes, so saves need no migration) and **displayed in degrees**.

### Projectors are fixtures; tracks target them (Stage 3a, v0.8.0)
- **Decision:** a Laser projector fixture *is* the projector — it owns a
  `LaserRig` mounted on its body. Laser tracks (not cues) choose projectors:
  `target = null` means "all", which is the default.
- **Why:** BEYOND's zones map to physical projectors, and users already place
  fixtures in Build — a separate "projector list" would duplicate the rig.
  Targeting per track (not per cue) matches how fixture tracks already drive a
  group, and a new projector automatically picks up every "all" track, so
  adding hardware never silently leaves it dark.
- **Each projector shows one cue** — the top active audible one among its
  tracks — like a real projector playing one frame. Layering is done with tracks.
- **Default projector:** with no Laser fixtures the old standalone rig plays
  everything, so v3 shows and empty venues still show their lasers.
- **Output settings live on the projector**, applied *after* the cue transform
  (flip/size, then offset) so one show adapts to different mounts — the
  BEYOND "projection zone" idea. A mirrored placement flips the twin's X.
- **Renamed the type to "Laser projector"** because default names "Laser 1"
  collided with the demo's laser track "Laser 1" and hid the "plays on" label.

### Palettes are referenced, not copied (Stage 3a)
- **Decision:** a cue stores `colorRef` (palette id + pick/cycle) instead of
  copying colours; editing a palette changes every cue using it. Deleting a
  palette **bakes** the cue's current pick colour into `params.color` so nothing
  turns white.
- **Cycle runs on song beats** (aligned to `beatOffset`), not cue-local time,
  so several cues cycling the same palette stay in step. Beat rates are a small
  fixed set (½–8 beats) — enough for shows, nothing to type.
- The palette colour replaces `params.color` (and any colour envelope) while a
  palette is in use. The row of ready colours above it always gives the clip a colour
  of its own (v0.19.0): "make it red" is one click, whatever it wore before.

### ILDA imports live in the show file (Stage 3b, v0.9.0)
- **Decision:** an imported `.ild` is decoded once and stored **inside the show
  JSON** as compact base64 (8 bytes/point), not as a path to the original file.
  A show stays one self-contained file that opens on another PC, and undo
  (whole-JSON snapshots) carries imports for free. Decoded strokes are cached
  per data string so undo/redo doesn't re-decode.
- **Colours tint, not replace:** imported points keep their own colours and the
  cue colour multiplies them; new cues on an imported pattern start white. That
  keeps palettes/envelopes useful on imported art without destroying it.
- **Removal is guarded:** an imported pattern used by any cue can't be removed
  (the toast says how many use it) — deleting it would leave cues drawing
  nothing. Unused ones remove with undo.
- **Limits** (20 MB, 600 frames, 4000 points/frame) keep the show file and the
  renderer (≤ 2048 segments) sane; what got cut is reported.
- **Black = blank:** many exporters blank by colour instead of the status bit,
  so black points are treated as blanked.

### Text uses a 14-segment font (Stage 3b)
- Laser text is drawn as straight segments (like a scanner font), not
  outlines from a system font: no font files, no canvas text measuring, fast
  to draw, and it looks like laser lettering. Up to 12 characters, upper case.

### Auto: one director, two ways to use it (rewritten in v0.19.0)
Auto came in v0.10.0, listened properly since v0.14.0 and followed sweeps and sides
since v0.17.0. What it *wrote* was still a string of keyframed cues that lit the
whole room most of the time. v0.19.0 replaced the director and rebuilt the
listening; the rules below are the current ones.

- **An Auto show knows the whole song, live Auto may not.** `generateShow()` writes
  ordinary clips for a loaded song. `LiveDirector` runs *that same show* when the song
  it hears is the loaded one (`follow`), and only improvises for a sound input. Before,
  live Auto reacted to a song the app could have known by heart, and was always a beat
  late for the drop.
- **It writes ordinary clips**, not a special object: editable with every tool, saved,
  undone, played without the analyser. Its tracks and markers carry `auto: true`, so a
  new take replaces exactly what Auto made and nothing else. Edits to its clips are
  lost with the next take; the dialog says so and Ctrl+Z brings them back. The tracks also
  remember *which song* they are for (`auto: 'name|seconds'`): with another song loaded,
  "Auto show" writes a new one instead of showing the old one off.
- **Repeatable:** same song + settings + seed = same show (mulberry32).
- **Rules, not machine learning.** A model would need a runtime (hard constraint 4) and
  couldn't be tuned by reading it. Every rule can be explained and tested on a song
  with known answers (`test/auto.test.mjs`, `demo/song.js`).

**How it directs**
- **Restraint first.** A drop only feels big if what came before was small. Each
  pattern has a `light` (0 a beam or two, 1 a picture of beams or one sheet, 2 haze
  everywhere), measured from the audience: a 2 gives 3–20 times the light of a 0. Quiet
  parts get 0, verses 1, drops 2.
- **A build closes in and climbs:** many beams → few, from under the middle to over
  everyone's heads, then a strobe. Then half a second or a beat of **darkness**, then
  one bar where every laser hits the same picture and dies away, and only then the full
  rig.
- **Moves, not keyframes.** What Auto writes is what a beginner can click on and off.
  Keyframes are left for a build's climb, following a sweep, and leaning to a side.
- **The sides differ only where they should.** The main track plays on all lasers;
  "Auto left" and "Auto right" lie above it and only hold clips where the outer lasers
  frame the picture, answer each other, or follow a sound on their side.
- **What the user brought along gets its moment:** an imported pattern (a logo, mostly) is
  in about two of three shows, once or twice, in a drop, in its own colours. The first
  version of the new director used it in 3 % of them.
- **Colour tells the story:** one colour a section, two in a drop, the same ones when a
  part returns; a build already wears the drop's second colour. Rules learned by
  looking: white never fills the room (it turns to grey fog; it is for beams and
  strobes), red never meets green.
- **Changes land on phrases,** neighbours never look alike, and one look per picture for
  one-sided sounds: a new picture for each bell looked nervous.
- **It holds a look in seconds, not bars** (`BAR_REF`, `LONGEST`): "4 bars" is twice as
  long at 82 BPM as at 164.
- **No drums, no hits:** a section whose drums don't stand out breathes instead of
  pulsing, and gets no darkness before it.

**From the middle: a show of nothing but rays** (`auto/burst.js`; asked for by the user)
- *"I like our current one touch solution, but I want something more similar to this
  video … It has great flow, and that's what I want to capture in the automatic
  solutions."* The two videos (youtube UVaobBtZU2w and, the newer version of that show and
  our main reference, SsWqrsJT1ng) show a tight group of lasers filmed from straight in
  front. We took the style, never the show itself.
- **Seen from there a beam is only a direction.** Distance, height and shape in the room
  are gone; a "picture" is which directions are lit, and how that changes. So the rig, the
  patterns, the moves and the camera belong together: six lasers in 80 cm at eye height
  (`core/rigs.js` `middleSpots`), patterns that are sets of directions (group `rays`;
  Size opens them), a camera 5 m in front (`viz/Views.js`). One without the others looks
  like nothing much.
- **What makes it flow,** measured frame by frame in the reference, in order of importance:
  1. *A hit is a throw.* It is there at once, bright and nearly white, and then glides to
     a stop on an exponential, cooling down in colour (moves `burst` / `swish`, colour
     mode `blend`). The glide overlaps the next hit; that overlap is the flow.
  2. *Gestures sit on the sounds, not on the grid* (`analyze.js` `findNotes`,
     `burst.js` `riff`): what comes back every bar gets a gesture, the same one each
     time, so the light seems to play the song. In quiet parts, too: a throw on the bar
     line, a bar away from a soft hit you can hear, looked broken.
  3. *One look hands over to the next:* each gesture starts in the direction the last one
     ended in, beds melt, and between two phrases the light swings over to where the next
     one begins.
  4. *Black between the hits of a drop.* Without it nothing is a hit.
- **Variety of figures** (v0.19.0, after the user saw that "only circle shapes" came out): the
  group `figures` has fourteen that were counted in the reference, filmed on a wall: bows,
  runners, columns, loops, small rings, an eye, a frame… `burst.js` draws them from a bag:
  none comes again before the others have had their turn. Hits open them, runners leave
  trails, and the view **Wall** (`Views.js`) shows what is drawn.
- **Same music, same light.** A part that returns draws its chance from the same seed: same
  gestures, mirrored and with the colours swapped. Within a part it goes A B A C over four
  bars, with new ideas after eight, and a long verse moves on to another way of throwing
  (`WAYS`), or a 75-second verse is one idea twenty times.
- **Only a real beat is hit.** With drums under 0.6 a big moment flows like a verse, unless
  its loud sounds come back just as surely (`RIFF`): one of the user's songs has its drops
  made of noise, not drums.
- **Four tracks, always** (`RAY_GROUPS`): two for the bed, two that take turns throwing.
  Fewer than four groups of lasers share some, and the upper track wins, so a throw
  interrupts the bed. Everything works from one laser up; it is made for six. The bar
  offers 1, 2, 3, 4 or 6, because with real lasers the number is what somebody owns.
- **The left and the right pair mirror each other,** which is what makes it look like one
  thing. So a sound on one side is thrown by a single laser of the middle, and "left calls,
  right answers" can't exist: we had it, and it was both sides, twenty times in a row.
- **It is the default for a new song,** because it is what the user asked for and it makes
  the most of the first ten seconds. *Stage* is one click away and unchanged. An existing
  show keeps its style, and a rig of the user's own is never replaced.
- **How to judge a change to it:** not by reading the clips. Draw the directions over time
  as a picture (time to the right, angle upwards) and look at whole songs: repetition,
  holes and broken hand-overs jump out that no number shows.

**How it listens** (`auto/analyze.js`; the header lists every step)
- **On other threads** (`audio/listening.js`). The slow passes over a song took 1.4 s for a
  short one on a fast PC, with the window standing still; on a laptop that is long enough
  for Windows to write "Not responding" over the first thing a beginner tries. Copying the
  sound for another thread takes 20 ms. What was heard is kept with the song
  (`audio/heard.js`), so whoever needs it asks as before and gets it at once, and Auto can be
  switched on in the middle of a show without a hitch.
- One 1024-point FFT per 23 ms (our own, no dependency), averaged on the song's beats,
  normalised to the song's loud bars, so a quiet master gives the same show.
- **Which beat is "one"** is voted on by four witnesses: the sub coming in, chords
  changing, the kick, the snare. No single one is right for all music.
- **Three or four to a bar** is measured, so a waltz isn't cut in fours.
- **A band doesn't keep one tempo.** `trackBeats()` (bpm.js) finds the beats where they
  really fall, but only when they clearly beat the plain grid (it has to prove three
  things). Then `an.drift` is set and the clips *follow the sound* instead of counting.
- **Drops are where the sub comes back,** not "the bass": a snare roll has plenty of
  bass and hides the hole before a drop.
- **Sections** come from the set of cuts that together explain the song best (dynamic
  programming over novelty and a liking for 8 and 16 bars). Greedy cuts put every phrase
  after one odd two-bar tag off by two.
- **"Drop" means the big moment of this song:** the sections above the widest gap in its
  energies. A fixed threshold called half of a loud song a drop.
- **Mood = energy × brightness** (euphoric / aggressive / dreamy / dark), one for the
  big moments and one for the rest, so a show has two palettes, not four.

**Sweeps and one-sided sounds** (asked for by the user in v0.17.0)
- *"Analyze when audio sweeps, and copy that in laser sweeping."* A sweep is the
  sound's brightness (log-frequency centroid) gliding ≥ 0.7 octave in 0.4–12 s. The
  pictures' height follows it (`posY`), as a leaky integral: they return when it stops.
  Where sweeps come thick and fast it is the tune, not a sweep, and nothing follows.
- *"If one sound is mainly happening on one side, change only one laser until it
  returns to normal stereo."* Left and right per band above 250 Hz (bass is mono in
  practice), against the mix's own slow lean, with hysteresis. That side's lasers get an
  accent clip for as long as it lasts; with one laser the picture leans instead.
- **Left is the audience's left, and the left channel** (they stand on +z looking at the
  rig). `leanSign` covers projectors that face the other way.
- **Which lasers are "the sides"** comes from where they stand (`core/rigs.js`
  `stageSides`): with three or more the outer ones are the sides, the inner ones carry
  the main picture. Projectors all in one line front to back have no sides.

**Live Auto by ear** (`LiveDirector` + `audio/BeatEar.js`)
- **Loudness is judged against itself.** Each band has an `Ear`: how many decibels it is
  below its *own* loud level. Bands come in even dB steps from −95 to −15 dB
  (`AudioEngine.bands()`). With the old linear levels, loud music pinned the bands at the
  top and Auto went *calm* in it, because nothing rose any more.
- **It finds the beat** (`BeatEar`): ten seconds of onsets, which beat length makes them
  repeat, where the bass lands. Its own clock runs on between answers and is only nudged.
  In a simulation over 15 songs it was on the beat 94–100 % of the time for 12 of them;
  drum and bass it counts half as fast; a ballad and a waltz defeat it. Switched on in the
  middle of a song it used to take one and a half beats for one (174 → 116) in half of the
  cases; asking whether *half* a beat repeats as well cut that in two.
- **It listens to the sound, not once per picture.** The first version read an
  `AnalyserNode` in every frame. At 60 pictures a second that was fine; at 15 it was on
  the beat less than half the time, because kicks fell between two looks. Now the raw
  sound since the last frame (`audio.inputSound()`) goes through our own FFT 60 times a
  second *of sound*, which costs about 1 % of a processor core. The beat the pictures use
  (`run(dt)`) moves on evenly with them and only leans towards what was heard, so nothing
  stutters or runs backwards.
- **Rays learn the riff** (`liverays.js`): which sixteenths of the bar bring a hit, over
  the last few bars. It then throws on those, right on the beat, with the gestures of a
  written show. Reacting to each hit was always a moment late, and in loud masters, where
  the bass never lets go, there was hardly a hit to react to: four seconds of dark in a
  drop. Without a riff it still answers every hit, and is never dark for more than two beats.
- **Full power needs a clear beat** and gets a 15 s rest after 70 s, or it stops meaning
  anything. In silence it plays on along the beat, at a medium level.
- **Sound input is never played back**, and browser "improvements" (echo cancelling,
  noise suppression) are off: they treat music as noise.
- It overrides the laser tracks while on (`engine.auto`), is performance state (not
  saved, not undoable), and leaving Live switches it off, so Program never shows a
  timeline that isn't what's playing.
- **Not tested with a real microphone in a real room yet**: only with a stand-in input.

### The song map (Stage 5b, v0.15.0)
- **Correct the analysis, don't replace it.** Rules get real songs wrong
  sometimes: a drop with no bass lift, a quiet verse heard as a break. The
  user picks a section and changes its type or mood. Everything else
  (bars, energy, fills, the rest of the sections) still comes from the audio.
- **Edits are keyed by start time** (matched within half a bar), not by
  index. Re-analysing the same song lands the same cuts, so the edits
  survive; if the BPM changes and the cuts move, unmatched edits just don't
  apply.
- **Tied to the song** by its name + length (`songMapFits`). Loading another
  track starts with a clean map, without deleting the saved one.
- **Kept as edits, applied late:** `applySongMap` is a pure layer over the
  cached analysis, so the expensive pass never reruns for an edit. Names,
  drop hits (a relabelled drop "hits" unless it continues a drop) and repeat
  groups are worked out again. Relabelled sections of one kind share a motif.
- **A section's own mood beats the overall Mood**: the more specific choice
  wins, so "Dreamy show, Aggressive last drop" is possible.
- Edits are show data, so they save, undo and redo like any other edit.

### Importing an MVR rig (Stage 4a, v0.11.0)
- **Rig only, mapped to our types.** We don't simulate GDTF fixtures channel
  by channel; each MVR fixture becomes one of our fixture types, so it works
  with looks, effects, Live and Auto at once. The 3D view matches the plot,
  but the DMX layout is ours — the dialog says so.
- **The guess is explainable and overridable.** Rules in order: laser/Kvant
  in the name → laser; spark/flame → cold spark; GDTF has Pan and Tilt →
  moving head; batten/cyc → batten; pixel/tube/strip/bar → pixel bar; no GDTF
  but a mover-ish name → moving head; else LED PAR. The dialog shows the
  reason ("pan + tilt") per kind of fixture, and the user can change it.
- **Addresses: keep or re-patch.** Plots pack real fixtures by their real
  footprints, and ours differ (a 3-channel PAR is 5 channels here), so
  keeping the plot's addresses can overlap. The dialog counts the overlaps
  and defaults to Re-patch when there are any; Re-patch starts each fixture
  in its own universe and moves on when it's full.
- **Orientation:** MVR is Z-up in millimetres with +Y upstage; the scene is
  Y-up in metres with the stage back at -Z, so position = (x, z, -y)/1000
  and rotation R' = C·R·Cᵀ. GDTF fixtures rest hanging, beam down — the same
  as our truss fixtures at rotation 0 — so those copy R' directly. Our laser
  rests aiming forward, so it gets R'·Rx(90°); if that still points at the
  floor (plots often leave the symbol un-rotated), it keeps our default aim.
  Spark machines and podiums stand on the floor.
- **No dependencies:** MVR and GDTF are zips of XML. A ~70-line zip reader
  (DecompressionStream does the inflating) and a ~100-line XML parser run in
  both Electron and Node, so the importer is tested headless. DOMParser was
  avoided because Node doesn't have it.

### Importing a QLC+ workspace (Stage 4b, v0.12.0)
- **One dialog, many sources.** Each importer hands `ImportRigDialog` a
  source adapter (kinds of fixture, `plan(opts)`, shows, `buildShow()`);
  the shared pieces (type guess, placement finish, addressing) live in
  `import/rig.js`. xLights (4c) plugs in the same way.
- **Shows become looks, not channel data.** A `.qxw` has no fixture
  definitions, so we can't know what channel 7 of a "Martin MAC" means. We
  read values only where the layout is certain (generic RGB / RGBW / dimmer)
  and otherwise take colour from the function's name. Each QLC+ function
  becomes a look in our effects with the **exact** start, length and speed
  (`sync: false`, rate in Hz from QLC+'s milliseconds), because timing is
  what a programmer cares about most and what we can carry over faithfully.
- **Tracks per group.** Our cues target a fixture group, so a QLC+ track that
  drives PARs and movers splits into "Wash · PARs" and "Wash · Movers".
- **Lasers get laser cues.** A DMX laser in QLC+ becomes a laser track (beams
  in the cue's colour, a tunnel when it moved), since our projectors are
  driven by laser cues, not fixture looks.
- **Positions:** the 2D Monitor is read as a top view (mm from the grid's
  upstage-left), at our truss height; without it, fixtures hang in rows by
  type, each row centred.
- **Replace the timeline** clears tracks, cues and markers; the show's BPM
  is taken only when no song is loaded (a loaded song's detected tempo wins).
  The whole import is one `history.record()`.

### Importing an xLights sequence (Stage 4c, v0.13.0)
- **A sequence onto the current rig.** An `.xsq` names models but doesn't
  define them (that's `xlights_rgbeffects.xml` in the show folder), so we
  don't build a rig: each model is mapped to one of our fixture types — and
  so a group — guessed from its name (most xLights models are pixels, so the
  default is pixel bars) or left out. The dialog's kind rows are the models,
  with "Not imported" as an extra choice (`allowSkip` on the source).
- **A track per model,** not per group: xLights users think in models, and
  it keeps a model's layered effects together. Cues on several tracks that
  share a group merge as usual (HTP / LTP).
- **Effects by name.** Pixel effects can't be reproduced on our fixtures, so
  each effect name maps to the closest look: chases are beat-synced (they
  follow the song you load), Color Wash fades over the cue (`ramp` at
  1/duration Hz, cue-local time), flickers use the `random` wave, VU Meter
  uses the audio band. Colours come from the palette's *checked* colours
  (the first stop of a gradient); brightness from `C_SLIDER_Brightness`.
- **Markers from one timing track,** chosen in the dialog; the default is the
  track with the most labels and at most 200 marks (beat tracks would bury
  the ruler). A track named "Beats" gives the BPM (median gap, folded into
  70–180) when no song is loaded.

---

## Project persistence & undo

### Save/load = a JSON file on disk; the song is NOT embedded
- **Decision:** a show is a document with a file (`core/ShowFiles.js` in the page,
  `show-files.js` in the main process). Ctrl+S writes back to it, Ctrl+Shift+S asks for
  another name, the start screen lists the last ones. `serializeProject()` /
  `applyProject()` (`core/project.js`) round-trip everything as JSON, the same shape undo
  uses. The song's *name and length* are stored, not the song.
- **Why real files (v0.19.0):** saving used to be a browser download: every Ctrl+S made
  another `lightshow-project (N).json` in Downloads, and people opened the wrong one.
- **Written next to the old one, then swapped in,** so a crash or a full disk can't leave
  half a show. It is really on the disk (`fsync`) before the swap: after a power cut
  Windows can otherwise hold the new name and none of the content.
- **The page can't name paths.** It can only write where the user pointed in a dialog, and
  only read shows from there and songs the user picked before. The page renders other
  people's files; it shouldn't be able to touch the disk freely.
- **Nothing waits for a disk.** The 40 Hz output runs in the same process. A server that is
  switched off took 27 s to say so when we measured; the first version asked for every
  recent show with a blocking call. File work is asynchronous, one thing after the other
  per file, and the start screen's list doesn't wait longer than 0.7 s for any one disk.
- **Songs come back by themselves:** each PC remembers where a song was loaded from
  (`songs.json` in the app's own folder, *not* in the show: sharing a show shouldn't share
  your folder names). Else a file of that name next to the show; else "Find the song…".
  Length is stored too, because two songs can share a name.
- **Opening something that isn't a show** puts the old one back and says why. All of it or
  nothing: name, path, clips and undo change together, or Ctrl+S could write one show over
  another. Bad values in one that is are set right or left out.
- **"Find the song…" means "this is that song"**, whatever its file is called now: the tempo
  and bar 1 the show was made with stay. Only a song of another length gets its own.
- Output settings (Art-Net IP, sACN) are **not** in the show file — they belong to the
  computer/network, so they're remembered per machine instead.

### A show file is a stranger's text (v0.19.0)
- People will send each other shows, so a file must be safe whatever is in it. The views are
  HTML strings, and before v0.19.0 was released a review showed that a universe number of
  `"><img onerror=…>` ran as code, with the page's right to save files.
- **Checked at the door:** `applyProject()` and the module each value belongs to
  (`cleanParams`, `cleanLaserParams`, `loadAnim`, `normalize…`, `Rig.restore`) let only
  numbers in their range, known choices and texts in. Past that point nobody has to
  wonder. A new field needs its check there: `test/show.test.mjs` puts nonsense into every
  value of a full show, one at a time, and looks at what comes out.
- **Escaped in the views** (`esc()`), names and numbers from a show alike.
- **And no code but ours:** the page's rules (CSP in `src/index.html`) allow the app's own
  files and the import map, named by its hash. No `'unsafe-inline'` for scripts, ever. The
  test says the new hash when the map changes.

### Nobody loses work (v0.19.0)
- **A question before changes go** (closing, opening, starting anew): Save / Don't save /
  Cancel. A field somebody is still typing in is finished first, so what is asked about is
  what they see.
- **One thing at a time with files:** a save, an open and "Make a show" wait for each other
  (`ShowFiles`). A disk can take seconds, and a show opened in the middle of a save once
  got the other one's name. The last thing asked for wins; closing waits for what is being
  written, half a minute at most.
- **A safety copy** in the app's folder from a few seconds after the first change, and
  after that while changes go on (not pushed back by further edits: someone working
  non-stop is covered too). Saving, or closing on purpose, removes it. If it is still
  there at the next start, the last run ended badly, and it is offered back. Copies that
  nobody has answered for are kept side by side: a second crash must not eat the first one.
- **Why not autosave into the file:** a show file only changes when you say so. People try
  things out.
- **Never wait for a disk where the lights run.** Everything goes through promises, and each
  drive or server is asked one question at a time (`there()` in show-files.js): questions to
  a server that is off hang for half a minute each and take up the few threads all file work
  shares. A list of recent shows doesn't wait for a silent drive; opening one does, because a
  disk that sleeps needs a few seconds to wake up.
- **One app at a time.** Two would share one safety copy (the second one took the first
  one's for a crashed run's), send two shows to the same lights and fight over the Art-Net
  port. A second start brings the first window to the front.
- **When the page crashes** the window offers to start again, and the work comes back. When
  it hangs, closing says so instead of waiting for an answer forever.
- **A song that turns out not to be one** leaves the show on screen alone: "Make a show from
  a song" clears it only when the sound has been read.

### Undo/redo = whole-project snapshots (not a command pattern)
- **Decision:** `history` snapshots the full serialized project on each committed
  edit; undo/redo re-applies a snapshot (100 deep).
- **Why:** Reuses the serializer, so it covers everything (fixtures, clips, room, BPM,
  haze, envelopes) with a one-line `history.record()` per action.
- **What keeps it quick:** a rig that didn't change is left standing (building it again
  takes time, and its moving heads would swing in from rest at every Ctrl+Z), and the
  bulky data of imported patterns is kept once beside the snapshots (`Blobs`).
- **Undo keeps your place:** the playhead stays, and tracks and clips keep their ids, so
  the selection finds them again.
- **"Edited" flag:** `History` remembers the snapshot at the last save/open; undoing back
  to the saved state clears it, which a "changed since save" boolean wouldn't.
- **The same thing must always be written the same way**, or undoing to the saved state still
  says "Edited" (it compares text): moves and palette references are put in one order when
  they are written, whatever order they were switched on in.
- **A control never draws itself again on `input`.** Its `change`, which makes the undo step,
  would fire on an element that isn't in the page any more and get lost, and with it the
  question to save. What has to be redrawn is redrawn on `change`.
- Saved envelopes, moves and palettes go through `loadAnim()` / `normalizeMoves()` /
  `normalizePalettes()` on both load and undo, so a hand-edited file can't break playback.

---

## The interface (V2 remake, Oct 2026)

The user asked for the app to be "as user friendly and simple as possible with
advanced things — pros and beginner friendly". Every choice below was made by
the user from multiple-choice options after seeing a mockup; the recommended
option won each time. **Don't re-litigate these** — refine within them.

### Workspaces: Build / Program (Live later), one shared 3D view
- **Decision:** Tabs in the top bar switch the *task*: Build (fixture library,
  fixture/venue inspector, patch sheet) and Program (pattern + effect library,
  cue inspector, timeline). The 3D view never changes. Live arrives in remake
  Stage 4 ("perform the programmed show": section pads from markers, masters,
  blackout, sparks, fullscreen); the auto-preset joins it in laser Stage 3.
- **Why:** Beginners follow the tabs left to right; pros jump straight to the
  one they need. Each screen only shows what that task needs, instead of one
  sidebar holding everything. The tab doesn't exist until its content does — no
  "coming soon" UI.
- **How:** all panels are mounted once; CSS hides `[data-ws-only]` content for
  other workspaces. Panel sizes are remembered *per workspace* (Build wants a
  wide library; Program a tall timeline).

### Simple / Pro = a global switch *and* "More" rows
- **Decision:** Simple shows the essentials only; Pro shows everything, with
  rarely-used controls inside collapsible "More" rows that remember being open.
  `.pro` = only in Pro; `more()` = a "More" disclosure (Pro only).
- **What counts as Pro today:** DMX in every form (universe, address, channels, the
  output pill, sACN, following a console; fixtures are auto-patched, so beginners never
  need it), keyframes in every form (◆, Auto-key, easing, the curve lanes), solo, extra
  rotation axes, laser tilt X/Y, visible points, scan rate, waveform details, the
  bar-1 field and ÷2 / ×2, quantised jumps, 4K video.
- **Why:** The user chose "Both". A switch alone hides features people later
  can't find; More rows alone still crowd beginners. The first run starts in Simple
  (v0.19.0), and the start screen shows the choice.
- **Simple must never hide a cause.** If something Pro is at work (a value with keyframes,
  a console in charge), Simple still has to show it or do the right thing with it.

### Look: "Studio graphite"
- **Decision:** Neutral dark greys with a single blue accent (`--accent`).
  Colour is reserved for show content — beams, laser green, fixture-cue blue,
  keyframe amber, the pink playhead.
- **Why:** Chosen over "Neon club" and "Laser green": the UI must never compete
  with the show being designed, and it reads as a calm pro tool.
- **Themes (v0.18.0):** graphite stays the default ("Dark"). The user asked
  for **Blackout** (near-black, dim text, for dark venues), **Light** and
  **Custom** (14 pickable colours) in a new Settings dialog. All four are
  token sets: `data-theme` on `<html>` switches a `:root[data-theme=…]` block
  in `style.css`; Custom writes its 14 picked tokens inline on `<html>` and
  the `:root[data-theme="custom"]` block derives the rest (hover shades,
  `-soft`/`-hi` variants, dim text) with `color-mix`, so a user can't pick an
  inconsistent half-theme. `data-tone` (light/dark, from the
  luminance of the panel colour) picks scrims, shadows and dark cue-clip labels for a light
  custom theme. `ui/theme.js` owns it; the choice is a per-computer pref
  (`lss.theme`, `lss.theme.custom`), never in the show file.
- **What stays dark:** the 3D view, the galvo preview and the pattern
  thumbnails are *show content* — they keep the room's look in every theme
  so a laser looks the way it will in the venue.
- **Canvases read tokens too.** Every hard-coded UI colour (timeline canvas,
  Auto chart, cue clips) became a token (`--tl-*`, `--on-accent`, `--scrim`,
  …). Canvas code calls `tc('--name', alpha)` (`theme.js`), which resolves a
  token through a probe element and caches it until the theme changes —
  canvases can't use `var()` directly. `main.js` gets the theme's background
  (`app:background` IPC) so a resize or reload doesn't flash the old colour.

### One inspector, driven by selection
- **Decision:** The right panel edits whatever was picked most recently — a
  cue or a fixture (from the 3D view or a patch-sheet row). With nothing
  selected it shows the workspace default: Venue (room size, rig summary) in
  Build, Show (song, tempo, cue counts) in Program.
- **Why:** "One place to edit" is the core beginner affordance; the old UI
  split settings between a long sidebar and a strip under the timeline. The
  cue editor is a single persistent element the inspector re-parents, so its
  state (curve parameter, auto-key) survives switching selections.

### Libraries + drag and drop everywhere
- **Decision:** Build's library is fixture cards (drag into the venue, `+`, or
  double-click). Program's library is laser patterns drawn as real thumbnails
  from the pattern data, plus fixture effects; drag onto a timeline lane (drop
  position snaps to the beat, lane under the cursor), or double-click / Enter
  to add at the playhead in the first free lane.
- **Why:** Direct manipulation is the most learnable interaction; thumbnails
  beat names for picking a pattern. Each drop target ignores the other kind of
  drag (patterns can't land in the venue).

### Ctrl+K command search
- **Why:** Beginners find features by describing them ("add tunnel", "house
  light"); pros get keyboard access to everything without menus. Every command
  shows its shortcut, which teaches the shortcuts.
- **In their own words** (v0.19.0): filler words are dropped ("how do I make it pulse" →
  pulse), everyday words map to ours (color, fog, louder…), whole words beat beginnings
  ("red" is the colour before it is "Redo"), and the guide's best answers follow under
  the commands.
- **"It" is what you see.** With no clip selected, "make it spin" selects the laser clips
  playing at the playhead and changes those.

### Output settings live behind the status pill
- **Decision:** In Pro the top bar shows a status pill ("Art-Net 127.0.0.1", amber when
  following a console); clicking it opens the settings. In Simple it is gone
  (v0.19.0): nobody making their first show needs an IP address. Ctrl+K still finds it, and
  it comes back when a USB adapter is in use. Connecting things is done in two windows of
  their own, **Real lasers** and **Real lights**; the switch for lasers is next to the pill.
- **Why:** Set once per venue, glanced at constantly — status in view, settings
  out of the way. Remembered per computer, not per show.

### Atmosphere and tools float on the 3D view
- **Decision:** The views and, in Build, Select/Move/Rotate (top-left), haze / room light /
  house light (top-right), "Hold for sparks" + a mouse hint (bottom-left), the
  laser preview (bottom-right).
- **Why:** These change how you *see* or *touch* the venue, so they sit on it.
  The camera hint disappears for good after the first orbit; the sparks button
  only appears when the rig has spark machines.

### Where you stand: views (v0.19.0)
- `viz/Views.js`: **Audience**, **Overview**, **Top**. Until you move the camera yourself it
  follows the task: Build looks in from outside, Program and Live stand in the crowd. After
  that it stays where you put it, until a new show.
- **Build has a dim work light** (`HouseLight.updateWork`), because black fixtures in a
  black room can't be placed. It isn't part of the show: not saved, not in a video, gone
  in full screen. The house light stays the user's own switch.
- **An empty venue's house light follows the task** (`house: 'task'` in the show file): on
  while you build, off for the show, until somebody switches it.

### Named tracks (remake Stage 2, v0.4.0)
- **Decision:** The timeline is a list of tracks (`engine.tracks`, top first).
  A cue belongs to one track (`cue.track` = track id). A track has a kind
  (laser / fixture), a name, and — for fixture tracks — the fixtures it drives
  (`groupId`), plus mute / solo / open.
- **The target lives on the track**, not the cue: "drop it on the Movers track"
  is how beginners think, and it's DAW-familiar for pros. The engine still reads
  `cue.groupId` and `cue.lane`; `engine.syncTracks()` derives both from the
  track (lane = track index), so the HTP/LTP merge and "top laser wins" didn't
  have to change. **Call `syncTracks()` after any track/cue reassignment.**
- **Tracks are layers, so several may drive the same fixtures.** Higher track
  wins colour/position; brightness is still HTP. (Before Looks, a mover look
  needed three tracks; since v0.5.0 one look clip covers all three.)
- **Clips may overlap within a track** (later-starting wins, as lanes did) —
  not forbidden, so moving things around never fails.
- **Mute / solo:** any solo means only soloed tracks play (`engine.audible()`).
- **Why:** The anonymous 5 lanes made every cue pick its own target and gave
  no way to name, mute or reorder parts of a show.

### Keyframe curves live under the track, lined up with the music
- **Decision:** In Pro, a laser track opens into one curve lane per animated Key
  Effect (+ the parameter you last focused). Lanes span the whole timeline; each
  laser cue on the track draws its own envelope inside its time range. Keys are
  edited in place (click to add, drag, double-click / Del). The inspector keeps
  the ◆ buttons, values, ease and Clear; clicking a parameter name or ◆ opens
  its lane (`timeline.focusCurve`).
- **Why:** The user chose "curves under the cue, aligned to the music" — hitting
  a beat or a drop is the whole point of keyframing, and the narrow inspector
  canvas couldn't show that. Key times are still cue-normalised (0..1), so the
  envelope model and snapping (`timeline/snap.js`) didn't change.

### The timeline behaves like a music program's (v0.19.0)
- **You can read the show off it.** A laser clip wears its own colours and a small picture
  of its pattern (`clipArt.js`), with its moves written underneath.
- **What everyone tries works:** several clips at once (box, Ctrl+click, Ctrl+A), copy /
  cut / paste / duplicate / split, Alt-drag to copy, both ends to trim, corners to fade,
  right-click for everything (`clipEdit.js`, `overlays.js` `menu()`). Edits in the
  inspector go to all selected clips.
- **The view is yours while it plays.** Scroll away and it stays there until you jump or
  press play; before, it was pulled back to the playhead in the middle of an edit.
- **Loop (L)** plays the selected clips or the current section over and over, because that
  is how a clip gets tuned. It holds the playhead only when it runs into the loop's end from
  inside: whoever jumps past it hears the rest. Going to Live ends it, or a pad would jump
  back into the loop with nothing on screen to say why.
- **Copies keep playing on what the original did:** the clipboard remembers each track's
  lights and projectors. A look goes where lamps can show it, a spark burst to spark
  machines. Pasted into another show, a palette or an imported pattern of the same id but
  other content comes along under a new id.
- **Shift-click selects, Shift-drag moves without snapping:** which one it is shows when the
  mouse moves, so the selection only changes on a click.
- **A clip you can't see is striped** (`engine.coveredBy`): another one plays over it on
  every projector it has, for most of its length. "I added it and nothing happened" was
  the most confusing thing about tracks.
- **Nothing you add is refused or lost:** a drop below the tracks, or on one of the other
  kind, makes a new track; a pattern dropped on a laser clip swaps its pattern and keeps
  the rest; a double-click looks for a track with room, never under a clip that would hide
  it, and never on one of Auto's (the next take would delete it).

### Zoom, scroll and follow
- **Decision:** The timeline view is `t0` (left-edge time) + `pps` (px/s).
  Ctrl+wheel zooms about the cursor, Shift+wheel / the scrollbar / the wheel over
  the ruler scroll, Fit shows everything; while playing the view pages forward
  when the playhead leaves it. The waveform asks `AudioEngine.peaksRange()` for
  only the visible slice (cached per view), so zooming in shows detail.
- Clip positions are recomputed from the view on every change (`_layoutClips`);
  rows are rebuilt only when data changes (`render`). Cheap at show sizes.

### Section markers
- **Decision:** `engine.markers = [{t, name}]` (kept sorted), drawn as flags on
  the ruler; add with M / the Marker button / double-click the ruler; drag to
  move (beat snap, Shift free); edit in the inspector.
- **Why:** Songs have sections; naming them is how both beginners and pros
  navigate a show — and they become the Live workspace's section pads (Stage 4).

### Show file version 2
- **Decision:** `version: 2` adds `tracks` and `markers`; each cue stores its
  track index. Opening a v1 file runs `tracksFromLanes()`: one track per (old
  lane, laser | fixture group), named from its content ("Laser 1",
  "Movers · Colour"), in lane order so priorities are unchanged. A cue whose
  track is missing or the wrong kind gets a fresh track instead of failing.
- **Don't undo:** Never drop v1 support silently — users have v0.3.0 files.

### Looks: a fixture cue is a complete look made of layers (remake Stage 3, v0.5.0)
- **Decision:** A fixture cue is `{ kind:'fixture', name, layers:[{effectKey,
  params}] }` with at most one layer per slot — Intensity, Colour, Movement
  (`show/looks.js`: `SLOTS`, `slotOf`, `makeLayer`, `setLayer`,
  `normalizeLayers`). The engine applies every layer of an active look to the
  track's fixtures through the same sink, so the HTP/LTP merge across tracks is
  unchanged. Seven ready-made presets (`LOOKS`) sit in the library.
- **Why:** The user found the per-attribute model unintuitive ("a lone Colour
  cue shows nothing") and chose "Looks with layers" over keeping separate cues.
  This is **not** a return to the old monolithic looks: each layer is still an
  independent waveform effect, and looks on different tracks still layer
  (brightest intensity wins; the higher track wins colour/movement).
- **Editing:** the inspector shows one section per slot (effect picker incl.
  "None" + that effect's controls; advanced under More). Dropping a single
  effect onto a look replaces that slot. A look named automatically
  ("Flat · Rainbow · Wave") keeps following its layers until the user renames it.
- **Files:** version 3 stores `layers` + `name`; v1/v2 fixture cues
  (`effectKey` + `params`) open as one-layer looks.
- **Placement:** double-clicked library items go to a track with room at the
  playhead, else onto a **new** track — a clip stacked exactly on another is
  invisible and confusing.

### Live workspace (remake Stage 4, v0.6.0)
- **Decision:** A third workspace for performing the pre-programmed show
  (`ui/LivePanel.js`): section pads from the timeline markers (+ Start),
  quantised jumps (Now / Next beat / Next bar, Pro), masters (brightness, speed,
  size), blackout, sparks, fullscreen, and a now/next strip with a song overview.
- **Why:** The user chose "perform the programmed show" for Live before the
  auto-preset exists; markers double as the song's sections, so nothing new has
  to be authored to perform. Quantised jumps keep cuts on the music.
- **Masters live on `engine.masters`** and are applied at output: dimmer scales
  the HTP intensity in `_flush()` and the laser brightness; size scales the
  laser and movement layers' swing; blackout zeroes intensity, blanks the laser
  and blocks spark triggers. They are **performance state** — not saved with
  the show, not undoable (a show file shouldn't open blacked out).
- **Speed uses a warped clock:** `engine._warp` accumulates (speed − 1) × dt, so
  effect time = cue-local time + warp. Changing the fader changes the *rate*
  smoothly instead of jumping every effect's phase (as `t × speed` would); a
  seek resets it, and so does the first beat after the fader is back at 100 %. (It used to
  stay: one touch of the fader and every laser was off the beat until the next jump.)
  Because the warped time drives both Hz and beat-synced
  effects, the bpm passed to effects is **not** also scaled.
- **Keys:** B (blackout) and F (full screen, `ui/Stage.js`) work in every workspace; 1–9
  and ←/→ as section keys only in Live.
- `[data-ws-only]` takes a space-separated list (`"program live"`) — CSS uses
  `~=` so one element can belong to several workspaces.

### The start screen: one big button (v0.7.0, remade in v0.19.0)
- **Decision:** the app opens with a start screen: **Make a show from a song** large on
  top; under it the recent shows, the demo, an empty room, open a file; and Simple or Pro.
  It comes at every start until switched off in Settings (it used to come once).
  *Show me around* starts the 5-step tour (`ui/Tour.js`).
- **Why:** the user's goal in their words: "an intuitive, easy for beginners, lightshow
  maker primarily for lasers that play to music". Choosing a song is the one thing a
  beginner already knows how to do, and the result is a whole show that moves with it.
  Everything else is learned by changing that show.
- **It plays right away,** with a bar over the 3D view (`ui/ShowMaker.js`): mood, energy,
  how many lasers, a new take. You choose by watching. "More…" opens the full window.
- **It brings its lasers** (`core/rigs.js`): 1, 2, 3, 4 or 6 along the back, turned a little
  inwards, the right half mirrored. The *Lasers* choice only shows for a rig the app
  made; it never touches one you placed.
- **New here = Simple.** The first run starts in Simple; people who had the app before keep
  what they had.
- **The demo runs behind it,** so the first thing anyone sees is lasers, not a form.
- **The tour blocks clicks and owns the keyboard** (capture-phase listener) so
  a stray shortcut or click can't change the show half-way. It opens any
  collapsed panel it points at and returns to the starting workspace.
- **Empty states say the next step where you are.** (Drops go through them:
  `pointer-events: none`.)

### The truss builds itself (v0.19.0)
- `viz/Truss.js` draws a truss above every row of hanging lights, wires to the ceiling, and
  a pole under anything mounted low. It follows the rig, is never saved and can't be
  clicked. Lights used to float in the air, and "hangs from the truss" meant nothing.
- **Why not a truss to place:** one more thing to know and to line up, for a picture.
- Seen from straight above it's hidden, or it would cover what hangs under it.

### One word for each thing (v0.19.0)
- **In the UI, on the timeline lie *clips*,** on *tracks*: laser clips and looks. In the
  code they are still cues (`engine.cues`, show files), because renaming those would only
  break old files. **Never show the word "cue"** (or "Pregenerate", "Welcome", "envelope",
  "Position Y") to the user: it's clip, Auto show, start screen, curve, Up / down.
- **Why:** the same thing had three names (cue, clip, effect) in the panels, tooltips and
  guide. Lighting words help the few who know them and stop everyone else.

### The user guide: Markdown in guide/, read in the app and on GitHub (v0.16.0)
- **Decision:** The guide is plain Markdown in `guide/` (one file per topic,
  `README.md` as the contents) with screenshots in `guide/img/`. The app shows
  the same files in a reader dialog (`ui/GuideReader.js`): F1, ? → User guide,
  Ctrl+K "guide". Contents on the left, the open page's sections under it,
  search over every section, links kept inside with Back.
- **Why:** The user chose "in the app + on GitHub". One source means the two
  can't drift apart, and the guide works offline in the installed app.
- **Our own renderer (`ui/markdown.js`), no dependency:** the guide only uses
  a small part of Markdown, and hard constraint 4 keeps dependencies minimal.
  Headings get GitHub's anchor ids, so `page.md#a-heading` links work in both
  places. Raw HTML is escaped, never passed through.
- **The page order comes from README's links,** so adding a page is one line
  in the contents. Pages are fetched relative to `src/` (`../guide/`), which
  works from `file://` in Electron and from the dev server.
- **Web links open in the system browser.** `main.js` denies `window.open`
  and blocks navigations off the app page, handing http(s) URLs to
  `shell.openExternal`. Before this, a clicked web link could have replaced
  the app in its own window. Save (an `<a download>` blob) is a download, not a
  navigation, and is unaffected (checked over CDP before and after).
- **Writing style:** short sentences, the UI's own words in **bold**, Pro-only
  controls marked "(Pro)". Every claim was checked against the code. When the
  UI changes, update the matching page (and its screenshot if it shows the
  change).
- **"How do I…?" is written for the search box** (v0.19.0): each heading is a question as
  someone would type it, with a two-line answer. `GuideReader.find()` ranks it first.
- **Big screenshots are WebP** (quality 90, about a sixth of the PNG): they show glowing
  light, which PNG can't compress, and each release adds them to the repository again.

---

## Real lasers and real lights (v0.19.0)

The user wants to "go from this program to plugging in real devices and it should be 1 to 1".
**None of this has been tried on a real device:** it was written from the makers' own
documents (sources below) and tested against made-up devices that were written from the same
documents (`test/lib/lasers.mjs`, `adapters.mjs`). Say so wherever it comes up, and treat the
first report from somebody with hardware as worth more than anything here.

### Real lasers: one picture, one beam, three languages
- **The same frame, further on.** `frame.js` says what there is to see; `scan.js` turns it into
  the way one beam takes through it (rest at a ray, small steps along a line, dark between
  them, the nearest thing next); `stream.js` makes an endless row of points of that; and
  `laser-io.js` (main process: Ether Dream, IDN, LaserCube) or `helios.js` (USB, in a worker)
  sends it. Nothing is computed twice, so what the room shows is what comes out.
- **Why these four interfaces:** they are what hobby and club lasers have or can be given for
  little money, their protocols are published by the makers, and none needs a native module:
  TCP and UDP in Node, WebUSB in the browser.
  - Ether Dream: ether-dream.com/protocol.html. IDN: ILDA's IDN-Hello draft 2022-03 and
    IDN-Stream rev. 002. LaserCube: "UDP DAC Streaming Protocol v1.0" (Wicked Lasers).
    Helios: github.com/Grix/helios_dac.
- **Mirrors are late.** Light is switched about 130 µs after the point it belongs to, or every
  ray has a tail. Found with a model of two mirrors; Pangolin's advice is the same.
- **The next picture is the one that will be seen.** Buffers hold 50 ms, so the picture sent
  is the show's 20–55 ms from now (`engine.ahead`).
- **Which laser is which goes by place,** left to right, and stays on the PC (`lasers.links`):
  the rig at home is the same whatever show is open.
- **The test picture** has one small square in a corner: one look says whether it is mirrored
  or upside down, and its width per metre gives the scan angle.

### Real lasers: safety comes before everything else
- **Off at every start;** switched on by hand, after a question the first time; **Esc** is off,
  heard by the page *and* by the main process, so it works while the page hangs.
- **The switch never lies.** The main process says every moment whether it has the lasers on.
  A message from before it heard of "on" counts for nothing, its "off" after that does (Esc),
  and if it is on there while it is off here, it is told off again. (Without this the window
  could read "off" while the interfaces were on.)
- **Dark by itself** 300 ms after the last picture. It rises over a second when switched on.
- **Nothing below the line.** Each laser has one (`galvo.js guardLine`), worked out from how
  high it hangs: over people is 3 m. It is applied to the picture, so the room shows what is
  missing, and checked once more on the last stretch (`stream.js`), whoever sends. Only
  "above" is the default; light among people is dimmed, and never stands still.
- **Nothing of it comes from a show file,** and that includes how the laser hangs. At first the
  line went by the laser in the room, and a show whose lasers hang at five metres or look up
  would have pulled it down for a real one at two. Now height and tilt of the *real* laser are
  kept on the PC (`set.hang`); when the open show has it otherwise, the window says so and
  offers to hang it like the real one. Opening a show also switches the lasers off.
- **A flip turns the line, too.** What is sent to a laser that is mounted upside down is turned
  round, so the line for the last check has to be (`RealLasers.sync`). Before, such a laser
  stayed dark.
- **Over people or into them?** The user hasn't decided. Both stay possible, per laser, with
  ready-made rigs for both (`rigs.js`, `above`). Our advice is above: "low power" isn't safe by
  itself, and light into the audience needs somebody who measures it.
  ([ILDA](https://ilda.com/audiencescanningtips.htm),
  [limits](https://ilda.com/audiencescanningsafety.htm))
- **We help, we don't promise.** The app can't know where people stand; every text says so.

### Real lights: USB adapters without a native module
- **Decision:** `dmx/usb-dmx.js` speaks to USB-DMX adapters through the browser's own **Web
  Serial**, in a worker. (Until v0.18 this was "deferred: needs the `serialport` module".)
- **Two kinds, and nobody knows which they have.** The Enttec "Pro" kind has a processor and
  is sent messages; the "Open" kind is a bare wire and the PC makes the signal. They look
  alike and have the same USB chip, so the app asks: only a Pro answers.
- **The Open kind's timing:** pause, then 513 values at 250,000 baud, which take 23 ms. The next
  pause must not come while the last values are still in the adapter, or lights flicker; so we
  wait until Windows says they are out *and* as long as the wire needs. About 30 rounds a
  second. A wait is measured, because on a busy PC a timer can also come too early.
- **The page may open serial ports without asking** (`main.js`), but touches only the one the
  user picked. Asking a port "are you a Pro?" writes to it, so we never do that to one nobody
  has chosen: it could be a 3D printer.

### A real light has its own channels
- **Decision:** in "The channels of your light" somebody copies the DMX table of the manual.
  From then on the light in the room *listens to that layout as well* (`ownProfile`), instead
  of a translation on the way out. So a console, the patch and the real light all agree.
- **Why not a library of fixtures:** thousands of makes, GDTF is a project of its own, and the
  cheap lights of our users are mostly not in it. Ten rows of a manual take two minutes, and are
  remembered.
- **Groups go by what a light is** (`fixture.stock`), not by its channels: a moving head whose
  pan channel nobody has filled in is still a mover.
- **Lights without a dimmer** dim with their colours; white is what red, green and blue have in
  common.
- **Longer lists move the addresses** (`Patch.line`), and the app says to which.

### What real lights never do by surprise
- **They rest behind the start screen** and while a video is made (`dmx/RealLights.js`). The demo
  starts by itself; nobody has asked for it in their living room.
- **Real spark machines fire only when that was switched on since the app started.** In the room
  they always do. Until v0.18 a spark clip went straight out.
- **When the window closes they go dark,** before it is gone (`app:bye`): a Pro adapter repeats
  its last values for as long as it has power.

---

## Video export (v0.19.0)

### The video is drawn, not filmed
- **Decision:** `ui/VideoExport.js` takes over the main loop and draws the show picture by
  picture at exactly 60 a second and the video's own size, encodes each with the
  browser's H.264 encoder (WebCodecs) and writes the MP4 itself (`media/mp4.js`). The song
  is encoded straight from the decoded file (AAC, Opus where a PC has no AAC encoder).
- **Why not `MediaRecorder`:** it was built first and thrown away. It films in real time,
  so a slow PC makes a jerky video, and sound against picture was off by 53–120 ms, *a
  different amount every run*. Drawn, light and sound agree to the millisecond and every
  PC makes the same video.
- **Why not FFmpeg:** the same reason as everywhere: a heavy native dependency.
- **The show is a function of time,** which is what makes this possible. Whatever is added
  to the engine must stay one: no `performance.now()`, and `Math.random()` only for sparks
  flying. (Heads
  move at a real head's speed, so pictures must be drawn in order, from the start.)
- **Bitrates are generous** (HD 14, Full HD 28, 4K 70 Mbit/s): a dark room that fills with
  light in one picture is about the hardest thing to compress, and fell apart into blocks
  at 12. Constant-quality mode isn't offered by the encoder here.
- **AAC starts with no silence, Opus with 312 samples** — measured with clicks, not taken
  from the standard; a wrong value is a constant sync error.
- **It goes to disk while it grows,** as `name.mp4.part`; cancelling, a full disk or a crash
  can't ruin the video it was going to replace (`video-file.js`). A finished one is never
  thrown away: if the old one is open in a player, the new one becomes `name (2).mp4`.
- **Everything else stands still meanwhile:** keyboard, mouse and dropped files are locked
  out, DMX outputs rest, and closing the window asks first.

---

## The demo (v0.19.0)

### A hand-written show with a song made of code
- **Decision:** `demo/show.js` is an ordinary show file, written by hand in bars;
  `demo/song.js` composes its song (78 s of house at 126 BPM) when the app starts.
- **Why:** The demo is the first thing anyone sees, and a laser show without music says
  nothing. A sound file would need a licence and 10 MB; code needs neither, and gives the
  tests a song whose tempo, beats, sections and one-sided sounds are known exactly.
- **On a worker** (`songWorker.js`, a module worker, with slices on the main thread as the
  fallback): composing takes a couple of seconds and must not make the start screen
  stutter. It starts at once, so it is usually ready before you've read the screen.
- **It opens at its best moment** behind the start screen (`HIGHLIGHT`).
- **Written by the same rules as Auto,** so it doubles as an example of them.

---

## Shipping

### Releases: tag → GitHub Actions → installer on a GitHub Release
- **Decision:** Every finished stage bumps `package.json`'s version, adds a
  `## vX.Y.Z` section to `CHANGELOG.md`, and pushes a `vX.Y.Z` tag. The
  `release.yml` workflow (windows-latest) runs `npm test`, builds the NSIS
  installer and publishes it with `gh release create` — the notes are that
  CHANGELOG section.
- **Why:** The user wants every update as "an exe they install". Building in CI
  needs no tokens or extra tools on the developer's machine (the workflow's own
  `GITHUB_TOKEN` publishes) and is reproducible. Only first-party actions
  (`actions/checkout`, `actions/setup-node`) and the preinstalled `gh` CLI.
  The workflow fails fast if the tag doesn't match `package.json`.

### Installer: NSIS one-click, per-user
- **Decision:** `oneClick`, `perMachine: false`, desktop + Start-menu shortcuts,
  launches when done. Artifact `LightshowStudio-Setup-<version>.exe`.
- **Why:** "Just run an exe they install" — no wizard pages, no admin prompt.
- **Known:** it isn't code-signed (a certificate costs money), so SmartScreen
  warns on first run; README and release notes explain "More info → Run anyway".

### Updates: our own small updater, weekly, download + install in-app (v0.18.0)
- **Decision:** `updater.js` (main process) asks the GitHub API for the
  latest release, compares versions, and on request downloads that release's
  `LightshowStudio-Setup-x.y.z.exe` to `%TEMP%\LightshowStudio-update\` with
  progress, then runs it detached and quits; the one-click installer replaces
  the app and opens the new version. `ui/Updates.js` (renderer) checks at
  start-up when a week has passed (the "once a week" switch in Settings,
  default on) and when you press **Check for updates**, and shows the popup:
  what's new (the release notes = the CHANGELOG section) → Download and
  install / Later / Skip this version.
- **Why not electron-updater:** hard constraint 4 (no new dependencies), and
  it needs `latest.yml` + blockmaps published by CI. Ours needs only what
  `release.yml` already publishes: the installer and its GitHub-listed size
  and SHA-256 `digest`. The user chose "download + install in-app" over
  "open the download page".
- **Safety:** the renderer never passes a URL or path. Main only downloads
  the asset of the release *it* found, only from
  `https://github.com/Royalkiller2222/Lightshow-Studio/releases/download/`,
  checks size and SHA-256 (a mismatch deletes it), and only runs the file it
  downloaded. The User-Agent is the generic `LightshowStudio-updater`;
  nothing about the user or their shows is sent.
- **Never interrupts a show:** a weekly result waits while a loaded song is
  playing or Live is open (the demo running silently behind the start screen doesn't
  count). A dirty show gets "Save the show" / "Install without
  saving" before installing. Skip only silences the *weekly* check for that
  version; the button always shows the newest.
- **Testing:** `LSS_UPDATE_FAKE_VERSION=0.1.0` makes the app think it's old.
  Unpackaged (`npm start`), install is a dry run (a toast with the file's
  path) unless `LSS_UPDATE_RUN=1`. The installer is unsigned, so SmartScreen
  warns; the popup says "More info → Run anyway".

### electron-builder drops `three/examples` unless told not to
- **Decision:** `build.onNodeModuleFile` points at `scripts/builder-include.js`,
  which force-includes `node_modules/three/examples/jsm`.
- **Why:** electron-builder hard-codes skipping every dependency's top-level
  `examples` folder — and three ships its addons (OrbitControls,
  TransformControls, bloom passes) there. Without the hook the packaged app
  opens to a blank window. A `files` pattern does **not** override this.
- **Don't undo:** Keep the hook (and check the packaged app after any
  dependency change — see DEV_WORKFLOW "Verify the packaged app").

### The logo
- **Decision:** A fan of coloured beams fired from a white diamond emitter (the
  ◆ keyframe symbol) on a graphite tile. `src/ui/logo.js` generates it: the full
  5-beam mark, and a bolder 3-beam cut for 16–32 px where thin beams smear.
  `npm run icons` rasterises it with Electron's own Chromium into
  `build/icon.ico` (BMP entries ≤128 px + PNG 256, the layout every Windows
  tool incl. NSIS accepts), `build/icon.png`, `build/icon.svg` and the window
  icon `src/assets/icon.png`.
- **Why:** Laser show identity (beams + keyframes), readable at taskbar size,
  and one source of truth so the top-bar mark, window icon and installer icon
  never drift apart. No image libraries needed.

---

## Smaller but non-obvious choices

- **House light** (`src/viz/HouseLight.js`) is a viewport aid, **not** a DMX
  fixture — a toggleable flood (hemisphere + point + bulb) so you can see the rig.
  It doesn't touch the hub. Opening a show re-hangs it for the show's room. Its dim work
  light in Build is described under "Where you stand".
- **Room brightness** drives tone-mapping **exposure** + ambient, not just ambient
  — the room shell material is near-black, so ambient alone barely changes it.
- **Haze** drives the beam shader's `uHaze` (shared uniform across all beam
  materials) **and** a gentle scene fog. The shared-uniform trick means one slider
  moves every beam.
- **Two fixtures of one type on one address** are a pair on purpose, as on a real rig:
  the patch sheet doesn't warn about them. Any other overlap it flags. (The demo's sparks
  used to share address 37 and showed a warning in the very first show.)
- **Sharpness** (`viz/Sharpness.js`): on a computer that can't keep up, the 3D view is drawn
  with fewer pixels, one step at a time, and only while that helps; if a step brings
  nothing, the pixels weren't the problem: it goes back, and tries again after 30 s, then
  60, 120… It judges by the second of two slow seconds, because a show has light and heavy
  parts, and a second that is half of each says nothing. No detail settings: nobody
  knows what to pick, and it can be measured.
- **Atmosphere** (haze, room light, house light) is one `Atmosphere` object so
  the viewport sliders, show files and undo all go through the same setters.
- **Shortcuts stand down only in text fields.** Space / Ctrl+Z / V-X-C still
  work right after dragging a slider or picking a colour (the laser inspector is
  mostly sliders); Del never deletes from a focused slider. Esc deselects only
  when you're not typing (it used to clear a fixture mid-rename).
