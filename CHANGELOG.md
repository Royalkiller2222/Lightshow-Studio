# Changelog

Each `## vX.Y.Z` section below becomes the notes of that version's GitHub
Release (see `.github/workflows/release.yml`). Newest first.

## v0.19.0 — 2026-12-31

**Pick a song, get a laser show.** The app now opens with one big button:
choose a song, and a few seconds later a finished laser show plays to it,
ready for you to change. The lasers look like real laser light in haze, they
move with the music at the click of a button, and you can save the whole
thing as a video. And for the first time you can plug in **real lasers**: they
draw what you see on the screen.

**Install:** download `LightshowStudio-Setup-0.19.0.exe` below and run it, or
let the app do it (Settings → Check for updates). It updates an existing
install. Windows may say "Windows protected your PC" (the installer isn't
code-signed yet); click **More info → Run anyway**.

### From a song to a show
- **Make a show from a song** on the new start screen: the app finds the beat,
  the builds and the drops, sets up the lasers and writes the show. You can
  also drop a song on the window.
- A bar over the 3D view changes the whole show while it plays: **where the
  lasers stand**, **how many** there are, whether they shine **into the audience
  or above people**, **mood**, **energy**, or simply a **new take**.
- The start screen also has your recent shows, the demo and an empty room.
- **Auto is rewritten.** It holds back: a beam or two in quiet parts, beams
  that close in and climb through a build, a moment of darkness, one big hit,
  and only then the full room. Each part has its colours, and a part that
  comes back looks like itself again. It keeps better time too, also with
  live bands and songs in three.
- What it writes is easy to change: ordinary clips with moves you can click
  on and off, instead of curves.
- The window no longer stands still while the app listens to a song.
- A logo or another pattern you imported gets its moment, in its own colours.

### A new style: From the middle
- **The lasers stand close together, right in front of you.** Every beam runs from
  one point to the edge of what you see, so all of the show is movement. New shows
  start this way; **Stage** in the bar puts the lasers across the stage instead.
- **Always another figure:** bows, runners, loops, rings, columns, an eye in a
  frame. They take turns, many leave a **trail** behind them, and nearly all of
  them mix two or three colours. The new view **Wall** shows them drawn on a wall.
- **It plays the song note by note.** Auto finds out which sounds come back in
  every bar and gives each one a gesture. On the snare all lasers light up at
  once, the notes in between are thrown up, down and to the sides, and it is
  black in between.
- **It flows.** Every throw bursts open and glides to a soft stop, and the next
  one starts where it ended. Quiet parts have slow stars turning against each
  other, a build turns faster and faster and closes into one point.
- **It listens closely.** When a sound rises, two arms of light rise with it.
  A sound on the left is thrown to the left. When a part of the song comes back,
  so do its gestures, mirrored and in swapped colours.
- Everything is made of things you can use yourself: **25 new patterns** (Rays from
  the middle, Figures of beams), the moves **Burst**, **Swish** and **Swing**, and
  clips whose colour turns **one into another**.

### The lasers
- **They look real.** Lines become sheets of light with smoke drifting
  through, points become solid beams, and both end where they hit the wall.
  The camera stands in the audience, where a laser show is meant to be seen.
- **Move with the music**: Pulse, Flash, Spin, Swing, Sway, Bounce, Breathe,
  Turn over, Draw, Strobe, Follow the sound, Burst and Swish. One click each,
  always on the beat.
- **Flow**: patterns move by themselves. Waves roll, tunnels turn, fans open
  and close.
- **Trail**: whatever moves leaves its way behind it, fading.
- **Several colours at once** in one clip, which can walk from beam to beam with
  the music.
- **Six more patterns** made of beams: Beam ring, Beam wall, Crossed beams,
  Twin beams, Single beam and Curtain. There are 56 in all now.
- **Honest light:** one real beam has to draw everything, so the more there is in a
  picture, the less light each part gets. The room shows only what an ordinary
  laser projector can really do.
- **Fade in and Fade out** for every clip.
- Colours to click right in the inspector.
- Click a laser in Build and a green frame shows where it points.

### Real lasers (new, please try carefully)
- **Connect a laser projector and it draws the show**, the same picture at the same
  moment. It works with **Ether Dream**, **LaserCube**, **Helios** (USB) and
  projectors with the **ILDA Digital Network**.
- **Safety first:** no light goes lower than a line over people's heads, worked out
  from how your laser hangs. No show file can change that. They're off at every
  start, **Esc** switches them off at any time, and they go dark by themselves when
  the app stops or hangs.
- **A test picture** shows in one look whether a laser is mirrored, upside down or
  set too wide.
- **Above people**: ready-made rigs that hang high and look up. And a show can be
  written for exactly as many lasers as you have.
- **Not tried on real devices yet.** We built this from the makers' documents and
  tested it with simulated lasers. Start with low brightness and nobody in front of
  it, read [Real lasers](https://github.com/Royalkiller2222/Lightshow-Studio/blob/main/guide/real-lasers.md)
  in the guide first, and please tell us how it goes.

### The timeline
- Clips wear their colour and a small picture of their pattern, so you can
  read the show without playing it.
- Select several (drag a box, Ctrl+click, Ctrl+A) and move, copy, cut, paste,
  duplicate or change them together.
- **S** cuts a clip in two, **L** plays one part over and over, Alt-drag
  copies, and right-click shows what you can do.
- Drag a clip's corner to fade it.
- A striped clip is one you can't see, because another plays over it.
- Swap a clip's pattern by dropping another one on it.

### Save as a video
- Your show with its song as an MP4 (HD, Full HD or 4K), smooth on any
  computer and exactly in time. Click an empty spot on the timeline, then
  **Save as a video…**.

### Your work is safe
- **Save** writes to your file instead of making a new download each time.
  There's also **Save as**, recent shows, and a question before you lose
  changes.
- If the app or the PC goes down, it offers your work back at the next start.
- **Your song loads with the show**, as long as it's still where it was, or
  lies next to the show file.
- Shows from other people are safe to open: nothing in a show file can do
  anything but be a show.

### Live
- **Auto with a microphone or line-in finds the beat by ear**, holds back in
  quiet parts and opens up when the music drops. After a few bars it knows the
  riff and is right on it. With a loaded song it plays the show it would have
  written for it.
- **F** shows the show over the whole screen, from anywhere in the app.

### Easier to find your way
- **Search (Ctrl+K) understands plain words**: "make it spin" or "red"
  changes the lasers you see right now, and questions bring up the guide.
- **Simple** is really simple now: no keyframes, no DMX, no output settings.
  Everything is still there in **Pro**.
- The words are the same everywhere: the things on the timeline are **clips**,
  and "Pregenerate" is now **Auto show**.
- The user guide is rewritten, with short answers in **How do I…?**. Click a
  picture in it to enlarge it.
- **Build** has a dim work light, so you can see the lights you're placing, and
  they hang from a truss that builds itself.

### A new demo
- 77 seconds with its own song: three lasers, four moving heads and cold
  sparks. Open it, look at how it's made, and change it.

### Settings
- **Sharpness of the 3D view** keeps it smooth on slower computers.
- **Lights against the sound** makes up for Bluetooth speakers that play late.

### Real lights over DMX
- **USB-DMX adapters work now:** Enttec DMX USB Pro and Open DMX USB, DMXking, and
  most cables with an FTDI or CH340 chip. (Like the lasers: tested with simulated
  ones. Tell us if yours doesn't.)
- **Your light has other channels?** Copy the table from its manual once, and the
  light in the room and the real one do the same.
- A new window, **Real lights**, lists which number to set on every light, also for
  those with little switches, and **Flash** shows which one is which.
- Real spark machines only fire after you have allowed it, each time the app runs.
- Real lights stay dark behind the start screen, and go dark when you close the app.
- More than one universe works properly now: before, some receivers got
  mixed-up or missing data.
- The show keeps running, and the DMX with it, when the window is minimised. And
  the lights don't stutter any more when the PC is busy with something else.
- New lights get free addresses in the next universe when one is full.
- The ready-made looks for moving heads aim at the room instead of swinging
  to the back wall.

### Shows from earlier versions
- They open as before, with the new light. Their patterns stand still until
  you turn up **Flow**.

## v0.18.0 — 2026-11-16

**Settings, themes and updates.** A new **Settings** window (the gear in the
top bar, or Ctrl+,) with four themes, and the app now checks for updates
itself and can install them for you.

**Install:** download `LightshowStudio-Setup-0.18.0.exe` below and run it. It
updates an existing install. Windows may say "Windows protected your PC" (the
installer isn't code-signed yet); click **More info → Run anyway**. From this
version on, the app finds the next update itself.

### Updates
- Once a week, a few seconds after the app starts, it asks GitHub whether a
  newer version is out. If there is one, a window shows what's new.
- **Download and install** downloads the installer with a progress bar,
  checks it isn't damaged, and **Install and restart** closes the app and
  runs it. The new version opens when it's done.
- **Later** asks again next week; **Skip this version** stops the weekly
  check telling you about that version.
- It never interrupts a show: while a song is playing or Live is open, the
  window waits.
- If the show has unsaved changes, you get **Save the show** first.
- **Check for updates** in Settings asks straight away. The weekly check can
  be turned off there.

### Themes
- **Dark** (the default, as before), **Blackout** (almost black, for dark
  rooms and shows), **Light**, and **Custom**: pick 14 colours (background,
  panels, text, accent, timeline, playhead, clip colours…) and the app
  changes as you drag. Start again from Dark or Light at any time.
- The timeline, the Auto chart and every dialog follow the theme. The 3D
  view, the laser preview and the pattern pictures stay dark, so the lasers
  look the way they will in the room.

### Also in Settings
- **Show the welcome screen every time the app starts.**
- The **Simple / Pro** switch, and **Reset panels** to put every
  workspace's panels back to their first sizes.

### User guide
- New page: **Settings and updates**. Troubleshooting has an Updates
  section; the shortcuts list has Ctrl+,.

## v0.17.0 — 2026-11-16

**Auto follows sweeps and stereo**, and the tempo detection is rebuilt. Tuned
on a real track: the lasers glide up and down with the sound's filter
sweeps, and a sound that plays on one side changes only that side's lasers.

**Install:** download `LightshowStudio-Setup-0.17.0.exe` below and run it. It
updates an existing install. Windows may say "Windows protected your PC" (the
installer isn't code-signed yet); click **More info → Run anyway**.

### The lasers follow sweeps
- When the sound sweeps brighter (a filter opening, a riser), every picture
  glides **up**. When it sweeps duller (a note sliding away, a filter
  closing), the pictures glide **down**. They settle back to the middle when
  the sweep is over.
- **Pregenerate** writes this as a **Position Y** curve on each cue, which
  you can reshape or delete like any other curve.
- **Live Auto** does the same from what it hears, for the song and for a
  sound input.
- How far the pictures travel follows **Intensity**. The **Follow sweeps**
  switch turns it off.

### A sound on one side changes only that side
- When a sound plays mostly on the left or the right, only the lasers on
  that side change: a short, brighter accent, then their look comes back when
  the sound returns to the middle. The other side carries on untouched.
- **Pairs** now splits the projectors by where they stand. Pregenerate
  writes **Auto Left** and **Auto Right** tracks (they were Auto A and B, odd
  and even). Left and right are the audience's; the song's left channel is
  the audience's left.
- With one projector, or with Pairs off, the picture **leans** towards the
  sound instead (a **Position X** curve).
- **Live Auto** follows sides for the loaded song. A microphone or line-in
  is followed for sweeps only.
- The **Follow sides** switch turns it off. It needs a stereo song.

### See what Auto heard
- The Pregenerate chart has a strip under the bars: a **line** for the
  sweeps (up = brighter) and **ticks** for sounds on one side (upper = left,
  lower = right). The summary counts both.
- The message after generating says how many sweeps and one-sided sounds
  the show follows.

### Tempo
- **A new tempo detector.** It listens for drum hits in many frequency
  bands, so a wobbling synth or tremolo no longer passes for a drum roll,
  and it pins the tempo to two decimals. It also finds the **first
  downbeat**, so bar 1 starts where the music does.
- **÷2 and ×2** next to the BPM, for songs the grid counts twice as fast or
  slow as you do (82 against 164). When a song could go either way, the
  "Loaded" message points at the button.
- The BPM box keeps decimals (127.95).
- Loading a song says "Listening to…" while it works.
- The show inspector's "First beat at" is now **Bar 1 starts at**.
- A tempo you set by hand is saved with the show and kept when you load the
  same song again.

### Also
- With **Change** on "With the music", a look's length follows the song's
  pace: a slow song gets fewer bars per look.
- Two drops that follow each other and sound different are now separate
  sections (Drop 2, Drop 3), each with its own look.
- The user guide covers all of the above (F1).

## v0.16.0 — 2026-11-16

**A user guide**, in the app and on GitHub. Thirteen pages with
screenshots: getting started, a first show from an empty venue, then a
reference for the rig, the timeline, laser cues, fixture looks, Auto, Live,
importing, DMX output, keyboard shortcuts and troubleshooting.

**Install:** download `LightshowStudio-Setup-0.16.0.exe` below and run it. It
updates an existing install. Windows may say "Windows protected your PC" (the
installer isn't code-signed yet); click **More info → Run anyway**.

### Open the guide
- Press **F1**, click **? → User guide**, or search "guide" with **Ctrl+K**.
- The contents are on the left; the open page lists its sections.
- **Search** finds every section that mentions your words. Enter opens the
  first result.
- Links between pages stay in the guide; **Back** (Alt+←) returns. Web links
  open in your browser.
- The guide reopens on the page you read last.
- The same pages are on GitHub, in the
  [`guide`](https://github.com/Royalkiller2222/Lightshow-Studio/tree/main/guide) folder.

### Under the hood
- The app window never navigates away from the app: web links go to the
  system browser.

## v0.15.0 — 2026-11-16

Content-aware Auto, part 2: **the song map.** Before you generate, you can
correct what Pregenerate heard: change any section's type or mood.

**Install:** download `LightshowStudio-Setup-0.15.0.exe` below and run it. It
updates an existing install. Windows may say "Windows protected your PC" (the
installer isn't code-signed yet); click **More info → Run anyway**.

### Change a section
- In **Auto show → Pregenerate**, click a section: its chip under the
  chart, or its part of the chart. An editor row opens for it.
- **Type:** Intro, Verse, Build, Drop, Break or Outro. What the music said
  is marked "(heard)".
  - Turn a section into a **Drop** and it opens like one: a dark beat
    before it, then unison, a flash and a pop.
  - Turn it into a **Build** and it becomes one rising cue.
  - Section names and markers renumber themselves (Drop 1, Drop 2…).
- **Mood:** Euphoric, Aggressive, Dreamy or Dark, or "From the music". A
  mood set on a section wins over the show's overall Mood, so you can make a
  whole show Dreamy except for one Aggressive drop.
- Changed sections get a dot. **Reset** puts one back the way the music
  says, and **Undo all section changes** resets them all.
- Changes are **saved with the show** and are undoable. They belong to the
  loaded song: a different song starts with a clean map.

## v0.14.0 — 2026-11-16

Content-aware Auto, part 1: **Pregenerate now listens to the song properly.**
It finds the drops and the builds, changes looks where the music changes,
and gives each section a mood.

**Install:** download `LightshowStudio-Setup-0.14.0.exe` below and run it. It
updates an existing install. Windows may say "Windows protected your PC" (the
installer isn't code-signed yet); click **More info → Run anyway**.

### Hearing the song
- **Drops** are found where the bass and the energy jump together. They are
  marked ▲ on the song overview in the Pregenerate dialog.
- **The bar grid follows the drops.** If the detected downbeat is a beat off,
  the sections are shifted so that the drops start a phrase.
- **Sections** come from how the sound changes: loudness, bass, brightness
  and busyness. Cuts snap to 4-bar phrases.
- **Builds** are found by rising tension: snare rolls speeding up, noise
  risers, the highs climbing while the bass drops out.
- **Repeats:** a second chorus or drop that sounds like the first is
  recognised as a repeat.
- **Fills:** a drum fill closing a phrase is detected.
- **Mood:** each section gets a mood from its energy and brightness:
  Euphoric, Aggressive, Dreamy or Dark. Hover a section chip to see it.

### Directing the show
- **Looks change on phrase boundaries,** and right after a fill. Calm
  sections hold longer than drops.
- **A build is one rising cue.** The shape tightens, the spin speeds up and
  the brightness pulses with the snare roll. The build then goes dark for
  just under a beat before the drop.
- **A drop opens big.** Both lanes play the same pattern in unison (mirrored
  spin), with a flash and a size pop.
- **The biggest drop gets the best.** Two strong patterns are held back for
  it, and earlier drops stay a little smaller. Each repeat grows a little.
- **Repeats reuse their looks,** so the second chorus feels like the first.
- **Fills** get a 16th-note strobe.
- **New Mood setting** in the Pregenerate dialog:
  - **From the music** (the default) reads each section's mood.
  - **Euphoric, Dark, Dreamy or Aggressive** colours the whole show. It also
    changes how fast the show moves and which patterns it picks.
- **Four mood palettes:** Sunrise, Acid, Dream and Deep. They are added to
  the show when used, and you can edit them like any palette.
- Live Auto is unchanged.

## v0.13.0 — 2026-11-16

Imports, part 3: **bring in an xLights sequence** (`.xsq`) as timeline
cues and markers. This completes the imports stage.

**Install:** download `LightshowStudio-Setup-0.13.0.exe` below and run it. It
updates an existing install. Windows may say "Windows protected your PC" (the
installer isn't code-signed yet); click **More info → Run anyway**.

### Import an xLights sequence
- **Import (MVR, QLC+, xLights)…** at the bottom of the Build library, or
  **Import an xLights sequence…** in Ctrl+K.
- A sequence doesn't include its models (xLights keeps them in the show
  folder), so the effects land on **your current rig**. The dialog lists
  each model with its number of effects and the fixtures it will play on,
  guessed from its name: "MH" / moving head → movers, flood / PAR → PARs,
  laser → lasers, spark → sparks, anything else → pixel bars. Change any of
  them, or choose **Not imported** (for a house outline, say).
- Each model becomes a timeline track, and every effect a cue at its exact
  start and length, in the effect's palette colours and brightness:
  - **On / Color Wash:** a level and the colour (a Color Wash fades between
    its colours over the effect).
  - **Bars, Single Strand, Marquee, Meteors, Spirals, Curtain, Wave…:** a
    beat-synced chase.
  - **Twinkle, Shimmer, Lightning, Snowflakes…:** a flicker. **Strobe:** a
    strobe.
  - **Fire:** a red-orange flicker. **Plasma, Butterfly, Kaleidoscope** (and
    any 4+ colour palette): a rainbow.
  - **VU Meter:** follows the song's bass. **Moving Head:** a movement.
  - **Lasers:** laser cues. **Off** is skipped.
  - Other effects (Pictures, Text, Video…): lit in the palette colour.
- **Markers:** pick a timing track (the one with the most labels is chosen
  for you, e.g. sections or lyrics). A "Beats" timing track also sets the
  BPM when no song is loaded.
- The toast names the song file to load. Ctrl+Z undoes the import.

## v0.12.0 — 2026-11-16

Imports, part 2: **bring in a QLC+ workspace** (`.qxw`): the rig, and a
show from its Show Manager as timeline cues.

**Install:** download `LightshowStudio-Setup-0.12.0.exe` below and run it. It
updates an existing install. Windows may say "Windows protected your PC" (the
installer isn't code-signed yet); click **More info → Run anyway**.

### Import a QLC+ workspace
- **Import a rig (MVR, QLC+)…** at the bottom of the Build library, or
  **Import a QLC+ workspace…** in Ctrl+K. The same dialog as MVR import.
- **The rig:** every fixture with its name, universe and address. Positions
  come from QLC+'s 2D Monitor when you laid the rig out there; otherwise the
  fixtures hang in rows by type. Each kind of fixture is matched to one of
  our types (changeable), as for MVR.
- **A show:** pick one of the workspace's Shows (or none) and choose whether
  it replaces the timeline or is added to it. Each QLC+ track becomes a
  timeline track per fixture group (PARs, movers…), and every item lands at
  its exact start time and length:
  - **Scene:** a level and a colour. The colour is read from the channel
    values for generic RGB / RGBW / dimmer fixtures, otherwise from the
    scene's name ("Red wash" is red).
  - **Chaser / Sequence:** a chase at the real step time, or a two-colour
    flip when the steps change colour.
  - **EFX:** a circle or a wave movement at the real speed.
  - **RGB Matrix:** a chase in its colours, or a rainbow.
  - **Collection:** its parts merged into one look.
  - **Laser fixtures:** a laser track with beams in the cue's colour.
  - **Audio:** the toast names the song file to load. The show's BPM is used
    when no song is loaded.
- A workspace doesn't include its fixture definitions, so the cues are an
  approximation in our own effects — the timing is exact. Blackouts are
  skipped. The import is one edit: Ctrl+Z undoes it.

## v0.11.0 — 2026-11-16

Imports, part 1: **bring in a rig from an MVR file**. MVR (My Virtual Rig) is
the open plot-exchange format written by grandMA3, Vectorworks Spotlight,
Capture, Depence and others.

**Install:** download `LightshowStudio-Setup-0.11.0.exe` below and run it. It
updates an existing install. Windows may say "Windows protected your PC" (the
installer isn't code-signed yet); click **More info → Run anyway**.

### Import a rig (MVR)
- **Import a rig (MVR)…** at the bottom of the Build library (or Ctrl+K). It
  reads each fixture's position, aim, name and DMX patch (universe and
  address), including fixtures inside groups.
- Each kind of fixture becomes one of our fixture types. The type is guessed
  from the fixture file inside the MVR (pan + tilt makes a moving head) or
  from the name (laser, spark, batten, bar…). The dialog shows one row per
  kind with its count and the reason for the guess, and you can change any of
  them.
- **Options:**
  - **Replace** the rig or **add to it**.
  - **Fit the room** around the rig.
  - **Centre** the rig.
  - **Keep the plot's addresses** or **re-patch**. Our fixture models have
    their own channel counts, so the plot's addresses can overlap; the dialog
    warns you and picks Re-patch when they would. Fixtures with no address
    get the next free one.
- Lasers that the plot points straight at the floor (an un-rotated symbol)
  face the audience instead, and spark machines stand on the floor. Trusses
  and other scene objects are counted but not imported.
- The import is one edit: Ctrl+Z undoes it.

## v0.10.0 — 2026-11-15

Laser Stage 3c: **Auto**. The music can drive the lasers in two ways: live in
the Live workspace, or as a pregenerated show written onto the timeline that
you can then edit.

**Install:** download `LightshowStudio-Setup-0.10.0.exe` below and run it. It
updates an existing install. Windows may say "Windows protected your PC" (the
installer isn't code-signed yet); click **More info → Run anyway**.

### Live Auto (Live workspace)
- A big **Auto** pad at the top of the Sections panel (or press **A**). While
  it's on, Auto drives every laser projector from what it hears; turning it
  off hands the lasers back to the timeline. Leaving Live turns it off.
- It picks patterns by energy (calm / medium / high), changes them on the
  bar, jumps straight to a high-energy pattern when a drop hits, and calms
  down when the music breaks down. The bass pulses size and brightness, the
  highs drive the spin, and colours cycle through a palette on the beat.
- **Listen to** the song loaded in Program, or a **sound input** (a
  microphone or line-in) for music playing from somewhere else. The input is
  only listened to; it isn't played through the speakers. With no sound it
  keeps going on the beat.
- A level meter and a status line show what Auto is doing ("High · Beam fan").
- With two or more projectors, **Pairs** gives odd and even projectors
  different patterns spinning opposite ways.

### Pregenerated Auto show
- **Auto show** in the timeline toolbar (or "Pregenerate a show…" in Live, or
  Ctrl+K) reads the **whole song** first, so it can plan ahead: it finds the
  sections (Intro, Verse, Build, Drop, Break, Outro) and shows them over the
  song's energy before you generate.
- It writes ordinary, editable laser cues onto an **Auto** track (or **Auto A**
  / **Auto B** for projector pairs) at the top of the timeline: builds ramp up
  in size, brightness and spin; there's a short blackout right before each
  drop; drops change pattern every couple of bars, and the brightness pulses
  on every kick; calm parts get slow, long looks.
- A marker is added for each section, so the sections become pads in Live.
- Generating again makes a **new take** and replaces the earlier Auto tracks.
  Ctrl+Z undoes it.

### Settings (shared by both modes, saved with the show)
- Intensity (Calm / Balanced / Wild), how often to change (with the music, or
  every 1–8 bars), colours (by mood or one palette), which pattern groups to
  use (plus your imported ILDA patterns), Pairs, and section markers.
- Older show files open with the default settings. The file version stays 5;
  the new fields are optional.

## v0.9.0 — 2026-11-14

Laser Stage 3b: a much bigger pattern library, a Text pattern, and import of
ILDA laser files from other laser programs.

**Install:** download `LightshowStudio-Setup-0.9.0.exe` below and run it. It
updates an existing install. Windows may say "Windows protected your PC" (the
installer isn't code-signed yet); click **More info → Run anyway**.

### More patterns, in groups
- **25 built-in patterns** (was 10). New: split fan, ray burst, cross, light
  sheet, liquid sky, double tunnel, hexagon, star, heart, double wave, wave
  stack, zigzag, figure 8, Lissajous and Text.
- The Program library shows them in **groups**: Beams & sheets, Shapes,
  Waves & curves, Graphics & text, and Imported. Click a group to fold it;
  the app remembers which are open. Searching looks inside every group.
- The inspector's pattern list uses the same groups.

### Text pattern
- Drag **Text** onto the timeline and type a word in the inspector (up to 12
  characters: letters, numbers and simple punctuation). It's drawn in a
  laser-style segment font, and the clip reads "Text: YOUR WORD".

### ILDA import
- **Import ILDA file…** (in the Imported group, or Ctrl+K) loads `.ild` files
  exported by BEYOND, QuickShow, LaserOS and most other laser software.
  Formats 0, 1, 2, 4 and 5 are read: 2D and 3D frames, palette and true colour.
- Imported patterns keep **their own colours** and **animation**. The cue's
  colour tints them; white leaves them unchanged. Set the **Frame rate** in the
  inspector (it shows the frame count and loop length).
- Imports are **saved inside the show file**, so a show stays one file. An
  imported pattern that cues still use can't be removed (you're told how many
  use it); removing an unused one can be undone with Ctrl+Z.
- Limits: 20 MB per file, 600 frames, 4000 points per frame. Anything cut is
  listed in the import message.

### Under the hood
- Show files are now **version 5** (adds the imported patterns and each cue's
  text and frame rate). Older files open as before.

## v0.8.0 — 2026-11-14

Laser Stage 3a: real laser projectors you can aim tracks at, per-projector
output settings, and colour palettes that can cycle on the beat.

**Install:** download `LightshowStudio-Setup-0.8.0.exe` below and run it. It
updates an existing install. Windows may say "Windows protected your PC" (the
installer isn't code-signed yet); click **More info → Run anyway**.

### Laser projectors
- Every **Laser projector** fixture you place in Build now draws laser cues
  itself: its own beams, from where it hangs. The demo show has one.
- **Tracks choose their projectors.** Select a laser track: **Projectors**
  in the inspector plays it on all of them (the default) or only the ones you
  tick. The timeline header says where it plays ("plays on Laser projector 2").
  Each projector shows the top active cue among the tracks aimed at it.
- **Output settings per projector** (select the fixture): **Size**,
  **Brightness limit**, **Flip left–right / up–down**, and in Pro, **Position**.
  **Reset** puts them back. Placing a mirrored pair flips the twin for you.
- The **laser preview** on the 3D view now has a switcher: **All projectors**
  or one at a time.
- A show with no laser projectors still plays its laser cues from a **default
  projector** over the stage, so nothing goes dark.
- The fixture type is now called **Laser projector** (new ones are named
  "Laser projector 1", 2, …) so it doesn't get mixed up with laser tracks.

### Colour palettes
- A laser cue's colour can come from a **palette**: **Its own colour**,
  **Pick from a palette** (click a swatch) or **Cycle through a palette** on the
  beat — every ½, 1, 2, 4 or 8 beats, with an optional fade between colours.
  The swatch playing right now has a ring.
- Starts with three palettes (Ice, Fire, Club RGB). **New palette…** copies
  the current one; **Edit palette** renames it, changes, adds or removes
  colours (up to 8) or deletes it. Editing a palette updates every cue that
  uses it. Deleting one keeps each cue's current colour.
- Works in Simple mode too. Everything is undoable.

### Files
- Show files are now version 4 (projector targets, output settings, palettes).
  Older shows open as before: tracks play on all projectors, cues keep their
  own colours.

## v0.7.0 — 2026-11-14

A friendlier first start: a welcome screen, a short tour, and hints that say
what to do next. This finishes the interface remake.

**Install:** download `LightshowStudio-Setup-0.7.0.exe` below and run it. It
updates an existing install. Windows may say "Windows protected your PC" (the
installer isn't code-signed yet); click **More info → Run anyway**.

### Welcome screen
- Shows the first time you open the app (existing users see it once after
  updating).
- **How to start:** the **Demo show**, an **Empty venue** (a bare room, an
  empty timeline with a laser track and a lights track, house light on), or
  **Open a show…**.
- **Simple or Pro:** pick how much of the interface you see. You can still
  switch any time in the top bar.
- **Show me around** starts the tour when you begin.
- Reopen it any time from **Help (?) → Welcome screen** or **Ctrl+K**. From
  there, Demo and Empty replace the current show, and **Ctrl+Z** brings the
  old one back.

### The tour
- Five short steps that each light up one part of the window — the
  workspaces, adding fixtures, the timeline, the inspector and Live — and
  switch workspace as they go. At the end it puts you back where you were.
- **Next / Back**, the arrow keys or **Enter**; **Esc** skips. Restart it from
  **Help (?) → Take the tour** or **Ctrl+K**.

### Hints when things are empty
- **Timeline:** with no cues, a "Program your show in three steps" card floats
  over the empty tracks: load a song (with a button), drag a pattern or look
  onto a track, press Space and add markers. Drops go straight through the card
  to the track underneath.
- **3D view:** an empty venue says what to do in the workspace you're in. In
  Program and Live it explains that laser cues still draw, with a **Go to
  Build** button.
- New **Ctrl+K** commands: *New show (empty venue)*, *Load the demo show*,
  *Take the tour*, *Show the welcome screen*.

## v0.6.0 — 2026-10-22

The Live workspace: perform the show you programmed.

**Install:** download `LightshowStudio-Setup-0.6.0.exe` below and run it. It
updates an existing install. Windows may say "Windows protected your PC" (the
installer isn't code-signed yet); click **More info → Run anyway**.

### Live workspace (Ctrl+3)
- **Section pads:** one pad for each timeline marker, plus Start. Click a pad
  or press **1–9** to jump there; **← / →** step between sections. The playing
  section is highlighted.
- **Jump on the music (Pro):** set jumps to happen *Now*, on the *Next beat*
  or on the *Next bar*. A queued pad blinks until the jump lands.
- **Masters:**
  - **Brightness** scales every light and the laser.
  - **Speed** speeds effects up or slows them down smoothly, without jumps.
  - **Size** scales the laser and how far moving heads swing.
  - Double-click a master to reset it.
- **Blackout** (**B**, anywhere in the app) kills all light, laser and spark
  output, with a clear BLACKOUT banner on the view.
- **Hold for sparks** and **Fullscreen** (**F**).
- **Now / next strip:** big play/pause and previous/next buttons, the current
  section, a countdown to the next one, and a song overview with the section
  marks (click to jump).

Masters are performance controls: they aren't saved in the show and don't go
through undo.

## v0.5.0 — 2026-10-22

Looks: one clip is now a complete look for your fixtures.

**Install:** download `LightshowStudio-Setup-0.5.0.exe` below and run it. It
updates an existing install. Windows may say "Windows protected your PC" (the
installer isn't code-signed yet); click **More info → Run anyway**.

### Looks
- A fixture cue is now a **look** with up to three layers: **Intensity**,
  **Colour** and **Movement**. Each layer has its own effect and settings, and
  can be set to None.
- Click a look to edit it on the right: rename it, then pick and tune each
  layer. Advanced waveform settings sit under "More" in Pro mode.
- The **Looks** section of the library has seven ready-made looks: Rainbow
  wave, Bass hits, Circle chase, Pulse sweep, Warm wash, White strobe and
  Spark burst. Drag one onto a fixture track, or double-click it.
- Drop a **single effect onto a look** to swap that layer (for example, drop
  Two-colour onto a look to replace its colour).
- Coloured dots on each clip show which layers a look uses.
- The demo's three "Movers · …" tracks are now one Movers track playing a
  single look.

### Also
- When no track has room at the playhead, a new clip goes onto a new track
  instead of hiding on top of another clip.
- New fixture tracks are named after their fixtures ("Movers", "Movers 2").
- Show files are now version 3. Older files open automatically: each old
  fixture cue becomes a one-layer look.

## v0.4.0 — 2026-10-22

A new timeline built like a music app: named tracks, keyframe curves under
the music, section markers, and zoom.

**Install:** download `LightshowStudio-Setup-0.4.0.exe` below and run it. It
updates an existing install. Windows may say "Windows protected your PC" (the
installer isn't code-signed yet); click **More info → Run anyway**.

### Named tracks
- The timeline is now a list of **tracks** ("Laser 1", "Movers · Colour"…).
  Each track has a name, a kind (laser or fixture) and, for fixture tracks,
  the fixtures it drives.
- **Mute (M) and solo (S)** on every track. With any track soloed, only the
  soloed tracks play.
- Click a track's name to edit it in the inspector: rename it, change its
  fixtures, move it up or down (higher tracks win), or delete it.
  Double-click the name to rename it right there.
- Drag a pattern or effect onto a track to add a cue, or below the tracks to
  start a new track. Double-clicking a library item picks a sensible track
  for you.
- Drag clips between tracks of the same kind. Clips snap to beats; hold
  Shift for free placement.

### Keyframe curves under the music
- Laser tracks open (the ▸ arrow) to show a curve lane for every animated
  Key Effect, lined up with the song.
- In a lane: click to add a keyframe, drag to move it (half-beat snapping,
  Shift for free), double-click or press Del to remove it. Clicking a lane
  selects the cue under the pointer.
- Pressing ◆ or clicking a Key Effect's name in the inspector opens its
  lane.

### Markers, zoom and scrolling
- **Section markers** on the ruler (Intro, Drop…). Press M or use the Marker
  button to add one at the playhead, or double-click the ruler. Drag a marker
  to move it; click it to rename or delete it in the inspector. They'll
  become pads in the Live workspace.
- **Zoom** with Ctrl+wheel or the − / + buttons; **Fit** shows the whole show.
  Scroll with Shift+wheel, the scrollbar, or the wheel over the ruler. The
  view follows the playhead while playing.
- The ruler shows bar numbers. The waveform keeps its detail as you zoom in.
- Click empty space on a track to move the playhead there.

### Show files
- Show files are now version 2 (tracks and markers). Files from v0.3.0 and
  earlier open automatically: each old lane becomes a named track.

## v0.3.0 — 2026-10-21

The first installable release: a redesigned interface, laser keyframes, and a
new logo.

**Install:** download `LightshowStudio-Setup-0.3.0.exe` below and run it. It
installs for your Windows user (no admin needed), adds Start-menu and desktop
shortcuts, and opens the app. Windows may show "Windows protected your PC"
because the installer isn't code-signed yet; click **More info → Run anyway**.

### New interface
- **Workspaces.** *Build* is for setting up the venue, fixtures and patch.
  *Program* is for the timeline and cues. Switch with the tabs in the top bar
  or Ctrl+1 / Ctrl+2.
- **One inspector.** Whatever you select (a fixture, a cue, or nothing) is
  edited in the panel on the right. With nothing selected it shows the venue
  (Build) or the show (Program).
- **Libraries you drag from.**
  - Fixtures drag into the venue (as mirrored pairs by default).
  - Laser patterns (with real thumbnails) and fixture effects drag onto the
    timeline.
  - Double-click any library item to add it at the playhead.
- **Simple and Pro.** Simple shows just the essentials. Pro adds DMX
  addresses, extra rotation and effect details, with advanced controls under
  "More".
- **Ctrl+K command search.** Find any action by name ("add tunnel", "house
  light", "save").
- **Transport in the top bar.** Play/pause, stop, the clock and the tempo are
  always visible, along with the output status (click it for the Art-Net and
  sACN settings).
- **Tools on the 3D view.** Select, Move and Rotate float on the view, next to
  haze, room light, house light, a camera reset, the laser preview and the
  cold-spark button.
- **Edit fixtures by number.** Name, position, facing, rotation, mirror twin
  and DMX patch are all editable in the inspector.
- **Resizable panels.** Drag the dividers to resize; double-click one to hide
  its panel. Sizes are remembered per workspace.
- **Small comforts.**
  - "Edited" appears in the top bar when you have unsaved changes.
  - Notifications confirm when a show is saved or opened.
  - The window title shows the show's name.
  - Undo keeps your playhead, selected cue and selected fixture.

### Laser keyframes
- Every laser Key Effect (size, rotation, position, colour, brightness,
  tilt, visible points, scan rate) can be animated across a cue. Press ◆ to set
  a keyframe at the playhead, or turn on Auto-key.
- A curve editor for each effect:
  - Click to add a keyframe, drag to move it (snaps to half-beats; hold Shift
    for free placement).
  - Double-click or press Del to remove a keyframe.
  - Choose linear, smooth or step easing.
- The demo laser now spins and swells.

### Fixes
- The demo no longer goes dark after 16 seconds: without a song, the show
  loops.
- Laser Position no longer moves with Size in the 3D view (it already didn't
  in the preview).
- Space and Ctrl+Z work right after dragging a slider.
- Opening a show with a different room size now moves the house light up to
  the new ceiling.

### Under the hood
- Logo and app icons. The colourful beam fan is the window, taskbar and
  installer icon.
- Releases are built and published automatically when a version tag is
  pushed.
