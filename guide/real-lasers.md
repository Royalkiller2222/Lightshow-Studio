# Real lasers

Connect a laser projector, and it draws what the laser in the 3D room draws: the
same beams and figures, in the same colours, at the same moment.

> **New, and not yet tried on real devices.** This was written from the makers'
> own documents and tested with simulated lasers. Take the first steps with low
> brightness and nobody in front of the laser, and please
> [tell us](https://github.com/Royalkiller2222/Lightshow-Studio/issues) how it
> went.

## Safety first

A show laser can damage eyes faster than anyone can blink. That goes for small
ones too, and for light that bounces off a mirror, a window or a bottle.

- **Shine over people, not at them.** Hang the lasers high. The rule in the USA is
  a good one anywhere: no light lower than 3 metres above the floor people stand
  on, and none closer than 2.5 metres to the side of them.
- **Light into the audience is work for a specialist** with a laser made for it
  and a meter. Dimming an ordinary one isn't enough: in the centre of the beam
  it is still many times too strong. ILDA, the laser show association, puts it
  like this: [if you're unsure, don't](https://ilda.com/audiencescanningtips.htm).
- **Ask what is allowed.** In many countries a show needs a permit or somebody
  with a certificate. In the USA that starts at 5 milliwatts.
- **Keep somebody next to the emergency stop**, and never leave a laser on
  alone.

The app helps with all this, but it can't know where people really stand. You
are the one who checks.

## What you need

A laser projector, and a way to send it pictures. Many have one built in;
otherwise a small box goes between the PC and the **ILDA** socket of the
projector.

| Interface | How it connects |
| --- | --- |
| **Ether Dream** | Network; a box with an ILDA socket, or built in |
| **IDN** (ILDA Digital Network) | Network; built into many newer projectors |
| **LaserCube** | Network, in LaserOS mode |
| **Helios** | USB; a box with an ILDA socket |

- **Use a network cable, not Wi-Fi.** With Wi-Fi the picture can stall.
- A laser that is played **by DMX only** has its own built-in pictures. It can't
  draw yours.

## Connect it

1. Open your show. Click an empty spot on the timeline and then **Real
   lasers…** on the right. (Or search "real lasers" with Ctrl+K.)
2. Switch the laser on. After a few seconds it's in the list.
3. Next to each laser of the show, choose the real one. The app remembers this
   by place, from left to right, for every show you open.

![The window for real lasers](img/real-lasers.png)

4. Open it with the arrow, and say **how the real one hangs**: how many metres up,
   and how many degrees it looks down. The laser in the room moves along, so the
   room shows where the light really goes.
5. Point the laser at a wall with nobody near it, and press **Test**. It draws
   the test picture with a quarter of its light. The laser in the room draws it
   too. Compare the two:
   - The **small square** is in the same corner? If not, switch on **Left and
     right swapped** or **Upside down**.
   - The frame is **76 cm wide for every metre** to the wall? If not, change
     **Widest angle** (Pro, **From its data sheet**).
   - The **line across it** is the lowest light there will be. Measure it at the
     wall: for a laser that hangs 3 metres up or higher, it has to be as high as
     the laser itself.
6. Say where it may shine (next section), and press **Lasers on**.

## Where it may shine

Open a laser in the window with the arrow.

- **Only above people** is how it starts. No light goes lower than the line you
  set, whatever the show does. The app works the line out from how high the real
  laser hangs, so that the light passes 3 metres up.
- **Dimmed among people** lets a small part of the light below the line, and
  never a beam that stands still. Only for somebody who can measure it: the
  limit is 2.5 mW per cm² for a beam that stands still.
- **Everywhere** is for a room without people, or beams that end at a wall
  nobody can reach.

What the line takes away is missing in the 3D room as well. If much of the show
is, use a rig that is made for it: **Auto show → Above people** hangs the
lasers high and lets them look up. See [Auto](07-auto.md#into-the-audience-or-above-people).

All this stays on your PC. A show from somebody else can't change it or switch
anything on, and can't move the line either, wherever its lasers hang. If they hang
differently from your real ones, the window says so and can put them right.

## On and off

- The switch in the top bar reads **Lasers off** or, in red, **Lasers ON**.
- **Esc** switches them off at any time, even when the app hangs.
- They also go dark when you close the app, when it stops sending pictures, and
  while you save a video.
- They're off every time the app starts, and when you open another show.

Blackout (**B**) and **Brightness** in Live work on them too.

## As many as you have

A show is written for the number of lasers in the room. With two real ones, make
it for two, and nothing of it gets lost: choose the number in the bar of the
[Auto show](07-auto.md), or click **Make it for 2** in this window.

## From its data sheet (Pro)

| Setting | What it is |
| --- | --- |
| **Speed** | What the data sheet calls 20K, 30K or 40K. Too fast rounds off the corners |
| **Widest angle** | How far the mirrors throw the beam, edge to edge |
| **Light waits for the mirrors** | Turn it until the lines of the test picture end cleanly |
| **Red, Green, Blue** | Take away a little of the strongest until white is white |

## What to expect

One beam draws everything, so the more there is in a picture, the less light
each part gets, and the more it flickers. The 3D room counts that in, for an
ordinary 30K projector.

And it needs haze: without it you only see dots on the wall.
