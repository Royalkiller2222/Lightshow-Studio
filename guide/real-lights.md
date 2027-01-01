# Real lights

Moving heads, PARs, bars and spark machines in your show can be real ones. They
listen to **DMX**, and Lightshow Studio sends it 40 times a second, through a
USB adapter or over the network. (Lasers work differently: see
[Real lasers](real-lasers.md).)

> The USB part was written from the makers' documents and tested with simulated
> adapters. If yours doesn't work, please
> [tell us](https://github.com/Royalkiller2222/Lightshow-Studio/issues) which
> one it is.

## Connect them

1. Plug the **USB-DMX adapter** into the PC and run a DMX cable from it to the
   first light, and from each light to the next.
2. Search "real lights" with **Ctrl+K**. (Or click a light in Build and then
   **Connect real lights…**.)
3. Choose the adapter. The dot turns green when it works.
4. Set each real light to the **number** the list shows, its address: on its
   display, or with its little switches. The list says which of those have to be
   on.
5. Press **Flash** to see which one is which.

![The window for real lights](img/real-lights.png)

From then on they do what the lights in the room do. There is no switch: to make
them dark, use Blackout (**B**) or unplug them. They also stay dark while the
start screen is open or you save a video, and go dark when you close the app.

### Which adapters work

Those that show up in Windows as a serial port: **Enttec DMX USB Pro** and
**Open DMX USB**, those of **DMXking**, and most cables with an FTDI or CH340
chip. If you can choose, take one of the Pro kind: it keeps the signal steady by
itself. An adapter that only runs with the program it came with doesn't work.

## Mine has other channels

Every make of light has its channels in an order of its own. The app has to know
that order, or the light does something else than in the room.

1. Find the DMX table in the light's manual, for the mode its display shows.
2. In the window, press **Channels…** next to the light.
3. Go through the table: say for each channel what it does.

![The channels of a light](img/channels.png)

- For things the app doesn't play (gobos, prisms, speed, a program), choose
  **Something else** and give the value it should always have. Look up the value
  for an **open shutter**: without it many lights stay dark.
- Two channels with the same job are fine: they get the same.
- A moving head that turns the wrong way: tick **the other way round**. Its pan
  and tilt range are in the manual too.

The app remembers the lights you have filled in, for other shows. If the longer
list needs more room, the lights get new addresses and the app tells you which.

## Over the network

With an Art-Net box (a "node"), type its address next to **Send Art-Net to**.

- `192.168.1.255` (your own network, ending in 255) reaches everything in it.
- `127.0.0.1` is this PC, for another program running here.

Windows Firewall must let the app use the network. In **Pro** you can also send
**sACN (E1.31)**, and choose which universe the USB adapter plays. Every
universe of your [patch](03-the-rig.md#the-list-of-fixtures) goes out under its
own number.

## Spark machines

They fire only after you have switched on **Real spark machines may fire**, each
time the app runs. In the room you always see them.

In spite of the name, cold sparks can set things on fire. Keep people and
everything that burns as far away as the manual says, and somebody next to the
emergency stop.

## Check it with QLC+

[QLC+](https://qlcplus.org) is free and shows DMX values live.

1. Set **Send Art-Net to** to `127.0.0.1`.
2. In QLC+, switch on Art-Net input for universe 1 and open the **DMX
   Monitor**.
3. Play the show and watch the channels move.

## Follow a console

It also works the other way round: a lighting desk can play the lights in the 3D
room.

In **Pro**, click the pill in the top bar that says where DMX goes, and set
**This app** to **Follows a console (previz)**. The app then listens for
Art-Net. Patch the lights at the same universes and addresses as on the desk.

![Output settings](img/output.png)

While it follows, the timeline rests, nothing is sent out, and the pill reads
**Following console**.

## The app's own channels

What a light listens to when you haven't told the app anything else:

| Fixture | Channels, in order from its address |
| --- | --- |
| Moving head | Pan, Pan fine, Tilt, Tilt fine, Dimmer, Red, Green, Blue, Zoom |
| LED PAR | Dimmer, Red, Green, Blue, Strobe |
| Pixel bar | Dimmer, then Red, Green, Blue for each of 8 cells |
| Wash batten | Dimmer, Red, Green, Blue |
| Laser projector | Dimmer, Red, Green, Blue, Speed, Spread (a turning ring of beams) |
| Cold spark | Trigger (above 127 fires), Height |
