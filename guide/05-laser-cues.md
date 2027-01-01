# Laser clips

A laser clip is a **pattern**, in a **colour**, that **moves with the music**.
Click one on the timeline to edit it.

![A laser clip in the inspector](img/clip.webp)

If you select several laser clips, every change goes to all of them.

## The pattern

Choose it in the menu at the top. In the library the patterns are pictures,
sorted into groups; point at one to see it move.

| Group | What it looks like in the room |
| --- | --- |
| **Beams & sheets** | Single beams, fans, rings and walls of beams, and flat sheets of light over the crowd |
| **Rays from the middle** | Beams from one point in every direction: arches, wings, stars. **Size** opens and closes them. Made for lasers close together in front of you |
| **Figures of beams** | Bows, rings, loops, columns, a frame, an eye: figures of single beams that run, turn and open. On a wall you see what they draw (the **Wall** view) |
| **Shapes** | Cones and tunnels to look into, squares, stars, hearts |
| **Waves & curves** | Sheets that roll and curl |
| **Graphics & text** | Grids, lines, dots and **Text** (type the words in the clip) |
| **Imported** | ILDA files you brought in (see [Importing](09-importing.md)) |

Few beams leave the room dark and look sharp. Big shapes fill the whole room
with light. A show needs both: keep the big ones for the big moments.

**Flow** is how fast the pattern moves by itself: how a tunnel turns, a wave
rolls. 0 makes it stand still, and the arrow runs it the other way.

## Colour

Click a colour, or the last box for any colour you like. The menu above
offers more:

- **One colour**: the clip's own.
- **Several at once**: a mixture. The beams of the pattern share the colours you
  tick, and with **Move on** the colours walk from beam to beam with the music.
- **From a palette**: one colour out of a palette, a short list of colours that
  belong together. Change the palette (**Edit palette**) and every clip that
  uses it changes along, so you can recolour a whole show in one place.
- **One into another**: it starts as one colour and turns into a second one while
  the clip lasts.
- **Palette, on the beat**: the colours take turns, in time with the music.

## Move with the music

Click a button to switch a move on, click it again to switch it off. Two at a
time is usually plenty.

| Move | What it does |
| --- | --- |
| **Pulse** | Jumps bigger on the beat, then settles back |
| **Flash** | Bright on the beat, then fades |
| **Spin** | Turns round and round |
| **Swing** | Turns left and right like a pendulum, furthest out on the beat |
| **Sway** | Moves from side to side |
| **Bounce** | Hops up and lands on the beat |
| **Breathe** | Slowly grows and shrinks |
| **Turn over** | Turns the picture in 3D, like a card |
| **Draw** | Draws itself, again and again |
| **Strobe** | Fast on and off |
| **Follow the sound** | Brighter and bigger when the bass, the mids or the highs are louder |
| **Burst** | Bursts open when the clip starts, white-hot, then glides to a stop |
| **Swish** | Sweeps in from the side when the clip starts |

Each one has a slider for **how much** and a menu for **how often**: every
beat, every bar and so on. They count along with the song, so they stay on the
beat wherever you move the clip. **Burst** and **Swish** happen once, when the
clip starts: put a clip on a drum hit or a note, and the light jumps with it.

**Trail**, under the moves, is how long everything that moves leaves its way
behind it, fading, like a light you wave in the dark.

## Size and place

**Size**, **Brightness**, **Rotation**, **Left / right** and **Up / down**.
Double-click a slider to put it back.

## Timing

**Length** in bars, **Fade in** and **Fade out** in seconds, the track it's on,
and buttons to duplicate or delete the clip.

## Keyframes (Pro)

A keyframe is a value at a moment. Between two of them the value glides from
one to the other. Use them for what no move can do, like a beam that climbs
through a whole build.

1. Put the playhead where it should begin and press the **◆** next to a value,
   such as **Up / down**.
2. Move the playhead to where it should end and change the value.

Now it moves between the two. From then on every change to that value makes a
keyframe at the playhead. **Auto-key** does the same for all of them.

![Keyframe curves under a track](img/curves.png)

The arrow on a track's name opens the **curves** under the track:

- **click** in one to add a keyframe,
- **drag** a keyframe to change its time and value (**Shift**: without
  snapping),
- **double-click** it, or press **Del**, to remove it.

The menu under the sliders sets how the value gets from one to the next: evenly
(**Linear**), softly (**Smooth**), in jumps (**Step**), or **Fast, then slow** and
**Slow, then fast**. **Clear** removes a value's keyframes.

In Simple, a value with keyframes shows where it is now, and moving its slider
moves the whole curve along.

**More** has four values for special effects: **Tilt X / Y** tips the picture in
3D, **Visible points** draws only the first part of it, and a low **Scan rate**
breaks its lines up into dashes.

## The small picture

The picture at the bottom right of the 3D view shows what a projector draws, flat, as it
would look on a wall. Choose the projector in its menu.

> The picture shows what one laser projector can really draw: one beam makes all of
> it, so the more there is in it, the less light each part gets. A
> [real laser](real-lasers.md) draws the same.
