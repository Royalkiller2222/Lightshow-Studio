# The timeline (Program)

The **Program** workspace (Ctrl+2) is where the show is made. The song runs
from left to right along the bottom, and your **clips** lie on tracks under it.
Whatever is under the playhead is what you see.

![The timeline](img/timeline.png)

## The parts

- **Ruler**: bars, your markers and the playhead. Click it to go there.
- **Song**: the waveform. The slider next to the song's name is the volume.
- **Tracks**: one row each. The coloured blocks are clips.
- The buttons above: **Load song**, **Auto show**, **Marker**, **Loop** and the
  zoom (**−**, **+**, **Fit**).

## Clips

A clip is one laser pattern, or one look for the lights, from its start to its
end.

- **Add**: drag a pattern or a look from the library onto a track. Drop it
  below the tracks for a new track. Or double-click it in the library to add it
  at the playhead.
- **Swap the pattern**: drop another pattern on a laser clip. The rest stays
  as it was.
- **Move**: drag it, also to another track. It snaps to the beat; hold
  **Shift** to place it anywhere.
- **Change its length**: drag either end.
- **Fade**: point at the clip and drag the handle in its upper corner inwards.
- **Copy**: hold **Alt** while you drag, or press **Ctrl+D** for a copy right
  behind it.
- **Cut in two**: put the playhead there and press **S**. It cuts the selected
  clips, or with nothing selected every clip under the playhead.
- **Delete**: press **Del**.

**Right-click** a clip, a track, the ruler or an empty spot for everything you
can do there.

### Several at once

Drag a box around clips, or hold **Ctrl** (or **Shift**) and click them one by one.
**Ctrl+A** takes all of them. Then move, copy, cut, paste or delete them
together, or change them together in the inspector: a colour you pick goes to
every selected laser clip.

**Ctrl+C** copies, **Ctrl+V** pastes at the playhead, also in another show. The
clips go to a track for the same lasers or lights; if there isn't one, or it has
no room, they get a new one.

### A clip with stripes

A striped clip can't be seen: another laser clip plays over it on the same
projectors. Move one of them, or change the order of the tracks.

## Playing

- **Space** plays and pauses. **Home** goes to the start.
- **← / →** move the playhead a beat, with **Shift** a bar.
- **L** plays one part over and over: the selected clips, or the section you're
  in. Handy while you work on something. Press **L** again to stop. In Live
  nothing loops.
- While it plays you can scroll away and look around; the view stays where you
  put it until you jump or press play again.

## The song

**Load song** takes mp3, wav, ogg, m4a and flac. The app listens to it and
finds the tempo and the first beat of the bar, so the bar lines sit on the
music.

If the count is off:

- **Twice too fast or too slow** (82 instead of 164, say): in Pro, press
  **÷2** or **×2** next to the BPM in the top bar, or type the right number.
- **Bar 1 is on the wrong beat**: in Pro, click an empty spot on the timeline
  and set **Bar 1 starts at** on the right.

A tempo you set by hand is kept with the show.

## Tracks

There are two kinds: **laser tracks** for laser clips and **lights tracks** for
looks. Click a track's name to edit it, double-click it to rename it.

| Setting | What it does |
| --- | --- |
| **Projectors** (laser tracks) | Which lasers it plays on: all of them, or the ones you tick |
| **Fixtures** (lights tracks) | Which lights it drives: Movers, LED PARs, Bars, Cold sparks, All fixtures… |
| **Mute** (M) | Don't play it |
| **Solo** (S, Pro) | Play only the tracks marked S |
| **Move up / Move down** | Which one wins (see below) |

### Which track wins

- **Laser clips**: each projector draws one clip at a time. Where clips
  overlap, the higher track wins.
- **Looks**: the higher track wins colour and movement. For brightness, the
  brightest wins.

So put the show for all lasers on a lower track, and a part for only the left
one on a track above it.

## Markers

Markers name the parts of the song: Intro, Build, Drop. They become the pads in
[Live](08-live.md), and **L** loops from one to the next.

- **Add**: press **M**, or double-click the ruler.
- **Move**: drag it.
- **Rename** or **delete**: click it and use the inspector.

An [Auto show](07-auto.md) adds them for you.

## Zoom and scroll

**Ctrl + wheel** zooms and **Shift + wheel** scrolls. **Fit** shows the whole
song.
