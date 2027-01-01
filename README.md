<p align="center"><img src="build/icon.png" width="112" alt="Lightshow Studio logo"></p>

# Lightshow Studio

Laser shows that move with your music. Pick a song and the app writes a show
for it. Change anything you like on a timeline, watch it in a hazy 3D room,
save it as a video, or perform it live. Connect real laser projectors, moving
heads, PARs and other lights, and they do what you see on the screen.

![The demo show in Lightshow Studio](guide/img/program.webp)

> **Using the app?** Read the [user guide](guide/README.md). It's also inside
> the app: press **F1**.

> **Working on the code?** Start with [`CLAUDE.md`](CLAUDE.md) and the
> [`Docs/`](Docs/) folder — especially [`Docs/DESIGN_DECISIONS.md`](Docs/DESIGN_DECISIONS.md)
> (the *why* behind the choices) and [`Docs/Roadmap.md`](Docs/Roadmap.md)
> (what's done and where it's going).

## Install

1. Download **`LightshowStudio-Setup-x.y.z.exe`** from the
   [latest release](https://github.com/Royalkiller2222/lightshow-studio/releases/latest).
2. Run it. It installs for your Windows user (no admin needed), adds Start-menu
   and desktop shortcuts, and opens the app.

After that the app checks for updates once a week and can download and install
them itself (Settings → Updates, or **Check for updates** any time).

Windows may say *"Windows protected your PC"* because the installer isn't
code-signed yet — click **More info → Run anyway**. On first launch Windows
Firewall asks about network access: allow it, or no DMX leaves the computer.

## What it does

- **A show from a song.** Auto listens to the whole song, finds its beat, its
  builds, drops and breaks, and writes a show of ordinary clips onto the
  timeline. Try other moods or a new take while it plays, and correct it where
  it heard a part wrong.
- **Two ways to stand the lasers.** *From the middle*: close together right in front
  of you, playing the song note by note, all movement and flow. *Across the stage*: a
  laser show as you know it, with sheets, tunnels and shapes. For as many lasers as
  you have, into the audience or above people.
- **Lasers that look like lasers.** Sheets, beams, fans and tunnels of light in
  drifting haze: 56 patterns, your own text, and ILDA `.ild` files from other
  laser software. They only show what one real scanner could draw.
- **Move with the music.** Pulse, spin, sway, strobe… one click each, always on
  the beat. In **Pro**, every value can also be keyframed, with its curve right
  under the music.
- **A timeline like in a music program.** Named tracks, clips you drag, trim,
  fade, copy and split, markers for the parts of the song, loops, undo.
- **Save as a video**, with the song, in HD, Full HD or 4K.
- **Live.** A pad for each part of the song, masters, blackout and full screen.
  Auto can take over the lasers, also with a DJ or a band: it finds the beat
  through a microphone.
- **Real lasers.** Ether Dream, LaserCube, Helios (USB) and projectors with the ILDA
  Digital Network draw the show, with a line under which no light may go and one key
  that switches them off. New, and not yet tried on real devices:
  [read this first](guide/real-lasers.md).
- **Other lights.** Moving heads, LED PARs, pixel bars, battens and cold sparks
  play ready-made or home-made looks, and go out as real DMX: through a USB adapter,
  Art-Net or sACN, in the channel order of your lights.
- **Your own room and rig.** Drag lasers and lights where you want them, or
  import a rig from an MVR file, a QLC+ workspace or an xLights sequence.
- **Simple or Pro.** Simple shows what you need for a good show. Pro adds
  keyframes, DMX addresses and every other control. Switch any time.

**Ctrl+K** finds every command in plain words ("make it red", "save video"), and
**?** shows the shortcuts.

## Check the DMX output

Install [QLC+](https://qlcplus.org) (free). With the output set to
`127.0.0.1`, open QLC+'s DMX monitor on Art-Net universe 1 to watch the
channels move 40 times a second. Switch the app to *Follows a console* (Pro →
output settings) and QLC+'s faders drive the 3D fixtures instead.

The demo's patch (universe 1): lasers at 1 / 7 / 13, moving heads at
19 / 28 / 37 / 46 (Pan, Pan fine, Tilt, Tilt fine, Dimmer, R, G, B, Zoom), cold
sparks at 55 / 57 (Trigger: above 127 fires, Height).

## Run from source

1. Install **Node.js LTS** from https://nodejs.org.
2. Double-click **`Start Lightshow.bat`** (first run downloads dependencies),
   or in a terminal: `npm install`, then `npm start`.

`npm test` runs the tests: Art-Net / sACN over the loopback, and the parts that
need no window (Auto, tempo, patterns, moves, show files, the MP4 writer).
`npm run dist` builds the installer into `dist/`; `npm run icons` regenerates
the icons from the logo in `src/ui/logo.js`.

## Releases

Every finished update becomes a GitHub Release with the installer attached:
bump `version` in `package.json`, add a `## vX.Y.Z` section to
[`CHANGELOG.md`](CHANGELOG.md), commit, then push a tag (`git tag v0.3.0`,
`git push origin v0.3.0`). GitHub Actions builds the installer on Windows and
publishes the release with that changelog section as its notes.

## How it works

Plain JavaScript in Electron, with Three.js for the 3D view. No build step.

The renderer owns the **UniverseHub** — the single source of truth for all DMX
channel state. Writers: the show engine (playing the timeline's clips) in
internal mode, or incoming Art-Net when following a console. Readers: every
fixture (they only know their patch address and react to channel values, like
real fixtures on the wire) and the Electron **main process**, which mirrors the
buffers and sends them on its own steady 40 Hz tick — so a render hitch never
strobes your rig.

```
Show engine (timeline clips)                External console
            |                                     |
            v                                     v  (Art-Net in, port 6454)
        UniverseHub  <----------------------------
        /         \
       v           v
 3D fixtures    Main process ---> Art-Net / sACN out ---> nodes & rig
                (and a worker ---> USB-DMX adapter)
```

Laser clips take another way: each projector's picture is worked out once, drawn in
the room, and sent as points to the real laser behind it, if there is one.

Light in haze is drawn as thin planes and cones, not raymarched: laser sheets
that blaze along their edge, solid beams, and cone shells for the moving heads,
added up in an HDR picture with bloom. The cost is the pixels the light covers,
so big shows run on mid-range graphics cards; on a slower computer the view gets
a little softer to stay smooth.

## Notes

- Real lasers and USB-DMX adapters are driven without native modules: TCP and UDP
  from Node, WebUSB and Web Serial from the browser inside Electron.
- The installer isn't code-signed (a certificate costs money); that's why
  SmartScreen warns on first run.
