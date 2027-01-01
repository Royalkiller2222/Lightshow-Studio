# Roadmap — status & direction

Status as of the hand-off. `✔` done · `~` partial · `✗` not started · `⊘` dropped
on purpose. See DESIGN_DECISIONS.md for why things were built the way they were.

## Where we are right now

**Just finished: v0.19.0, "pick a song, get a laser show"** (Dec 2026). The user asked for
"an intuitive, easy for beginners, lightshow maker primarily for lasers that play to
music" and left the choices to us: review everything, make the core app better.

- **From a song to a show:** a start screen with one big button; a ready-made laser rig;
  a bar for trying moods, energy and takes while it plays.
- **From the middle:** the user's own wish, after a video: six lasers close together right
  in front of you, and a show of nothing but rays, written note by note: 25 figures that take
  turns, trails, two to four colours at once. The default for a new song. (DESIGN_DECISIONS
  "From the middle".) Tuned on six songs of the user's.
- **Real lasers and real lights:** Ether Dream, LaserCube, Helios and IDN projectors draw what
  the room shows, with a line under which no light goes, a switch and Esc. USB-DMX adapters
  (Enttec Pro and Open kind) besides Art-Net and sACN, and the channel list of the real light.
  And the room shows only what a 30K scanner can draw. **Not yet tried on real devices.**
  (DESIGN_DECISIONS "Real lasers and real lights".)
- **Lasers that look like lasers:** sheets, solid beams, traces and drifting smoke, seen
  from the audience; our own bloom. 31 new patterns; patterns that move (**Flow**).
- **Move with the music:** thirteen one-click moves on the beat, instead of keyframes (which
  are Pro now). Fades on every clip.
- **Auto rewritten:** restraint first, moves instead of curves, colours per section; it
  follows live bands and songs in three. Live Auto runs the loaded song's own show, and
  finds the beat by ear for a microphone or line-in.
- **A timeline like in a music program:** clips in colour with pictures, multi-select,
  copy / paste / split / loop / fade handles / right-click menus, hidden clips striped.
- **Save as a video:** drawn picture by picture (WebCodecs), our own MP4 writer.
- **Nobody loses work:** real files, Save as, recent shows, a question before changes go, a
  safety copy after a crash, songs that load with their show.
- **A demo with its own song,** both written in code.
- **DMX:** several universes work (packets were overwriting each other, sACN sequence per
  universe), a true 40 Hz, and the show runs on while minimised.
- **Also:** views and full screen, search in everyday words, sharpness for slow computers,
  sound delay for Bluetooth, one word for each thing, a rewritten guide with pictures a
  script can retake (`tools/guide-shots.mjs`), and real tests (`npm test`).

**Good next steps** (nothing promised to the user yet):
- **A first evening with real hardware.** Everything for it is there, and nothing of it has met
  a real device. What to watch: the scan angle and the 130 µs of light delay, whether LaserCube's
  x runs the way we think, how far the Open kind of USB adapter keeps its rhythm.
- **More of real lights:** a colour wheel and gobos for moving heads (now: a fixed value), and
  sending the sides of a stage to different adapters.
- **ILDA files out,** for shows on other laser software.
- **Rays on more kinds of music,** by watching whole songs with the user; and Live Auto with
  a real microphone in a real room.
- **A crowd** in the 3D room, to give it scale.

### Before that: the UI remake
(User-approved Oct 2026 — "user friendly and
simple, with advanced things; pros and beginner friendly".) Each stage ships as
a GitHub Release with an installer. Design choices: DESIGN_DECISIONS "The
interface".

- **Remake Stage 1 — new layout + look — ✔ v0.3.0.** Build / Program
  workspaces, top bar (transport, Simple/Pro, output pill, Ctrl+K search, help),
  resizable/collapsible panels, Studio graphite theme + icon set, floating tools
  and atmosphere on the 3D view, one selection-driven inspector (fixture / cue /
  venue / show), fixture library + patch sheet, pattern/effect library with
  drag-and-drop to the timeline, numeric fixture editing, toasts, "Edited"
  flag. Logo + app icons, NSIS installer, release workflow.
- **Remake Stage 2 — named-track timeline — ✔ v0.4.0.** Named laser / fixture
  tracks (target fixtures per track, mute/solo, rename, reorder, delete);
  clips move between tracks; keyframe curve lanes under open laser tracks,
  aligned to the music; section markers on a bar ruler; zoom / scroll / fit /
  follow-playhead; zoomable waveform; show-file v2 with automatic v1
  migration.
- **Remake Stage 3 — fixture Looks — ✔ v0.5.0.** One clip = a complete look with
  Intensity / Colour / Movement layers, a per-slot look editor, seven
  ready-made presets, effect-onto-look layer swap, show-file v3 (older files
  convert to one-layer looks).
- **Remake Stage 4 — Live workspace — ✔ v0.6.0.** Section pads from timeline
  markers (1–9, ←/→), quantised jumps, brightness/speed/size masters, blackout
  (B), sparks, fullscreen (F), now/next strip with song overview.
- **Remake Stage 5 — first run — ✔ v0.7.0.** Welcome screen (Demo / Empty venue /
  Open + Simple or Pro, reopenable; Demo/Empty are undoable), a skippable
  5-step spotlight tour (reopen from Help / Ctrl+K), a workspace-aware
  empty-venue note and a "three steps" card on an empty timeline.

**The remake is complete.** Laser Stage 3 is complete too; the imports stage is complete too (4a MVR, 4b QLC+, 4c xLights). Content-aware Auto is complete too (5a ✔ v0.14.0, 5b ✔ v0.15.0), and so is the user guide (✔ v0.16.0). Auto was then tuned on a real song (✔ v0.17.0: new tempo detector, sweeps, one-sided sounds). Settings, themes and an in-app updater followed (✔ v0.18.0).

**The laser track** (BEYOND-style designer) continues after the remake. The
user runs primarily laser shows. The cue system pivoted from per-attribute
fixture cues (found unintuitive) to **laser cues = a vector pattern + 7 "Key
Effect" parameters**. Fixture cues stay for hybrid shows.

- **V2.1 Stage 1 — laser patterns + 7 params as values — ✔ DONE.**
- **V2.1 Stage 2 — per-parameter keyframe envelopes — ✔ DONE.** Laser inspector
  built from one parameter spec (Size to 2×, rotation in degrees, live
  readouts), ◆ key buttons, AE-style keying + Auto-key, an envelope editor
  (add/drag/delete keys, half-beat snapping, linear/smooth/step ease, colour
  strip), key ticks on cue blocks, save/load/undo. The demo laser cue ships
  with a keyframed spin + size swell. See ARCHITECTURE.md "Keyframe envelopes".
- **V2.1 Stage 3** — split into three releases (approved 2026-11-14):
  - **3a — projectors + palettes — ✔ v0.8.0.** Every Laser projector fixture
    draws cues itself; laser tracks target all or some projectors; per-projector
    output (size, position, flip, brightness limit); preview switcher; a default
    projector when the rig has none; named palettes (pick / beat cycle with
    fade). File version 4.
  - **3b — patterns + ILDA import — ✔ v0.9.0.** 25 built-in patterns in
    groups (Beams, Shapes, Waves, Graphics), a Text pattern (14-segment font),
    ILDA `.ild` import (formats 0/1/2/4/5, colours, animation, per-cue frame
    rate) stored in the show file. File version 5.
  - **3c — Auto — ✔ v0.10.0.** Two modes sharing one set of settings (saved
    with the show). **Live:** an Auto pad in Live (A) that picks patterns by
    energy from the song or a sound input (mic / line-in), changes on bars,
    jumps on drops, pulses with the bass, spins with the highs, cycles a
    palette. **Pregenerate:** analyses the whole song (sections, per-beat kick)
    and writes editable cues onto Auto tracks + section markers (builds ramp,
    blackout before drops, beat pulses); regenerating replaces them.
- **Imports (stage 4):**
  - **4a — MVR rig import — ✔ v0.11.0.** `.mvr` (grandMA3, Vectorworks,
    Capture…): fixture positions, aim, names and patch → our fixture types,
    guessed from the embedded GDTF (pan + tilt = moving head) or the name and
    changeable in a dialog; replace / add, fit the room, centre, keep the
    plot's addresses or re-patch. Undoable. Our own zip + XML readers in
    `src/import/` (shared with 4b/4c).
  - **4b — QLC+ workspace import — ✔ v0.12.0.** `.qxw`: fixtures + patch
    (positions from the 2D Monitor, else rows by type), and one Show turned
    into timeline tracks/cues with exact timing — scenes → level + colour,
    chasers/sequences → chases, EFX → movement, RGB Matrix → colour chase,
    collections merged, lasers → laser cues, audio → "load this song". Same
    dialog as MVR (`ImportRigDialog` on a source adapter).
  - **4c — xLights sequence import — ✔ v0.13.0.** `.xsq` onto the current
    rig: each model mapped to one of our fixture types (guessed from its
    name, or left out), each effect a cue at its exact time in its palette
    colours (chase / flicker / fade / rainbow / audio / movement by effect
    name); one timing track → markers, a "Beats" track → BPM.
- **Content-aware Auto (stage 5, approved 2026-11-16):** make Pregenerate
  understand the song — drops, when to change, emotion. Audio analysis +
  rules, no machine learning, no new dependencies. Live Auto is unchanged.
  - **5a — smarter listening + director — ✔ v0.14.0.** FFT features
    (5 bands, brightness, low/high flux, noise), per-bar tension; drops from
    bass + energy lifts; the bar grid follows the drops; sections from how the
    sound changes (snapped to 4 bars), builds found by rising tension; repeat
    groups; a mood per section; fills. The director changes looks on phrase
    boundaries and after fills, builds one rising cue into a dark gap,
    opens drops in unison with a flash, saves its best for the biggest drop,
    reuses looks on repeats; an optional overall Mood (Euphoric / Dark /
    Dreamy / Aggressive) with four mood palettes.
  - **5b — song map — ✔ v0.15.0.** Click a section in the Pregenerate
    dialog (chip or chart) to change its type or mood; names, drop hits and
    markers follow; a section mood beats the overall Mood. Saved with the
    show (`songMap`, tied to the song), undoable.
- **Final phase — user documentation — ✔ v0.16.0.** A 13-page guide in
  `guide/*.md` with screenshots, readable on GitHub and inside the app
  (F1 / ? / Ctrl+K: contents, search, links, Back). Keep it in step with UI
  changes.
- **Tuning on the user's songs — ✔ v0.17.0.** One real track so far
  ("songs/" next to the repo, never committed). What it took:
  - **Tempo:** a new detector (third-octave onsets against a 100 ms
    reference, a period scored by how the song repeats over 1–16 beats,
    folding for 0.01 BPM, half/double chosen by beat energy, whole tempi
    preferred); bar 1 = the first downbeat; ÷2 / ×2 buttons; a hand-set
    tempo is kept for its song.
  - **Sweeps:** the sound's brightness gliding up or down → every picture
    glides up or down (Position Y keys when pregenerated, a live glide in
    Live Auto).
  - **One-sided sounds:** a sound clearly left or right → only that side's
    projectors show an accent (two lanes by stage side: Auto Left / Auto
    Right), or the picture leans (one lane). Live Auto does it for the song.
  - The dialog shows both under the energy chart; two switches (Follow
    sweeps, Follow sides); tempo-aware look length; drops that sound
    different stay separate sections.
- **Settings, themes and updates — ✔ v0.18.0.** A Settings dialog (gear,
  Ctrl+,) with four themes (Dark default, Blackout, Light, Custom with 14
  colours), the start-up welcome switch, Simple/Pro and Reset panels; and
  an in-app updater: a weekly check (and a button) that pops up what's new,
  downloads the installer with progress, checks it and installs on restart.
- **Easy for beginners — ✔ v0.19.0.** See the top of this page.

### Stage 2 follow-ups (small, pick any)
- **Waveform mode per parameter** — BEYOND's "effect based on waveform": largely
  covered by the moves (v0.19.0), which are ready-made LFOs on the beat.
- **Rotation centre point** — rotate about an offset, not the frame centre.
- **Per-key easing / bezier handles**; HSV colour interpolation as an option.
- **Multi-key editing** — box-select, move several keys, copy/paste envelopes
  between cues.
- ~~Laser output~~ ✔ v0.19.0: laser cues play on real lasers.

## V1 milestones (the original plan) — status

### M1 — DMX core + visualization — ✔
Universe buffers (single source of truth), Art-Net out/in, sACN out, analytic
volumetric beams + haze, moving head, cold spark, parametric room, orbit camera,
playback engine. (The old `DemoShow` generator was replaced by `ShowEngine`.)

### M2 — Patch & fixture library — ~
- FixtureProfile (channel layout as data) — ✔
- Patch view UI (editable universe/address, collision warnings) — ✔
- Drag-and-drop placement (raycast, mirror, snap) + move/rotate gizmo — ✔
- Fixture library (moving head, LED PAR, pixel bar, wash batten, laser, cold
  spark, podium prop) + type registry + dispose — ✔
- Fixture groups — ~ (type-based groups in the engine; no user-defined groups UI)
- GDTF importer — ✗ (deferred; `FixtureProfile` + `registry` are the seam for it)
- Truss & rigging prefabs — ✔ a truss that builds itself (v0.19.0); a podium prop

### M3 — Audio + timeline + cues — ✔ (mostly)
- Audio import (Web Audio decode, not FFmpeg) + waveform — ✔
- Auto BPM/onset detection + beat grid + snapping — ✔
- Multi-lane timeline + editable cues (add/drag/resize/inspector) — ✔
- Playback engine with waveform effect generators + HTP/LTP merge — ✔
- Frequency-band (bass/mid/high) reactive effects — ✔
- Cue presets/looks + crossfades — ✔ looks (v0.5.0), fade in / out (v0.19.0)

### M4 — More fixture types — ~
- Lasers — ✔, and now being made first-class (the pivot above)
- Projector/video object — ⊘ **built then removed** on request (audio-only now)
- Pixel/LED tape & matrices — ✗
- Hazer fixture (drives global haze via DMX) — ✗

### M5 — Show modes — ~
- Project file format + load — ✔ (JSON; **no** zip-with-media bundle yet)
- Autosave — ✔ as a safety copy (v0.19.0); the show's own file only changes on Save
- Saved cameras + camera keyframes — ✗ (three ready-made views since v0.19.0)
- Fullscreen perform mode — ✔ (v0.6.0; from every workspace since v0.19.0)

### M6 — Deliverables & polish — ✗
- Offline video (MP4) export — ✔ v0.19.0
- Paperwork export (patch sheet, fixture schedule, power) — ✗
- Beam LODs / quality presets — ✔ automatic sharpness (v0.19.0)
- Installer + releases — ✔ (NSIS one-click installer; tag → GitHub Actions →
  GitHub Release, since v0.3.0). Code signing — ✗ (needs a certificate).

## Added this cycle (beyond the original milestones)

Undo/redo (whole-project snapshots) · keyboard shortcuts (V/X/C tools, Ctrl+S,
Ctrl+Z/Y, Space, Del, Esc) · full 3-axis rotate gizmo · toggleable house light ·
room-brightness (exposure) control · the shutdown-crash fix · the beam-shader
fix (fresnel cone; cones were invisible before) · load-result status line.

With laser Stage 2: free-running clock loops at the show end (the demo used to
go dark after 16 s) · undo/redo keep the playhead and the open cue · laser
Size/Position 3D-vs-preview mismatch fixed · Space/Ctrl+Z work right after
dragging a slider.

With remake Stage 1 (v0.3.0): `app.js` split into `core/` + `ui/` modules ·
undo also keeps the selected fixture · "Edited" flag + window title · house
light re-hung when a show opens · Ctrl+O open, Ctrl+K search, Ctrl+1/2
workspaces, ? help.

## V2 roadmap (the broader plan the laser work sits inside)

Mostly independent; pick any subset. The laser Stages above are the live part of
V2.1. Leans: **(P)** pre-programmed, **(L)** live/busking.

- **V2.1 — Effect engine (P).** Waveform-driven per-attribute fixture effects —
  ✔ done. Laser cue system (BEYOND) — Stages 1–2 ✔, 3a ✔, 3b ✔, 3c ✔.
- **V2.2 — Groups, palettes & presets.** User-defined groups/selection sets;
  colour/position/beam palettes referenced by name; saveable effect presets.
- **V2.3 — Cue & cuelist parity (P).** Per-cue fade in/out + crossfade + delay;
  follow/auto-go; cuelists with tracking.
- **V2.4 — Live control / busking (L).** On-screen executors (faders + flash),
  a programmer (manual overrides, record-to-cue), rate/size masters, MIDI/OSC.
- **V2.5 — Timeline & automation (P).** Timeline zoom/scroll ✔, markers ✔
  (remake Stage 2), parameter keyframes/automation curves (✔ for laser cues;
  fixture cues still static), timecode (SMPTE LTC/MTC) sync.
- **V2.6 — Fixture realism.** Gobo (+rotation), prism, iris, focus/frost, colour
  wheel, CMY/CTO, shutter/strobe; GDTF/MVR import.
- **V2.7 — Output & I/O.** Multi-universe management, sACN priorities, ~~Enttec USB
  Pro~~ ✔ v0.19.0 (Web Serial), paperwork export.
- **V2.8 — Platform & polish.** ~~Autosave + recent files~~ ✔; **zipped project-with-
  media** (embed audio); ~~refactor `app.js`~~ (✔ split into core/ + ui/ in the
  remake); ~~a real engine/effects test suite~~ ✔; perf pass for pixel tape/matrices;
  ~~video export~~ ✔; ~~auto-update from GitHub Releases~~ ✔ v0.18.0; code signing.

## Deferred on purpose (don't re-propose without reason)

- **No build step / framework / TypeScript build** — breaks one-click install.
- **FFmpeg** — Web Audio covers the common formats; FFmpeg is a heavy native dep.
- **Video projector object** — removed on request; the show is audio-only.
