# DMX output

Lightshow Studio sends your show to real lights as **Art-Net**, and if you like
as **sACN (E1.31)**, a steady 40 times a second. It also works the other way
round: it can **follow a lighting console**, so the 3D view shows a show you run
from the desk.

> **Laser clips are for the screen only.** Looks (moving heads, PARs, bars,
> battens, sparks) go out over DMX. Laser clips aren't sent to real lasers yet.

You find all of this in **Pro**: the pill in the top bar shows where DMX is
going, for example **Art-Net 127.0.0.1**. Click it to change that, or search
"Output" with Ctrl+K.

![Output settings](img/output.png)

- **Send Art-Net to**: the address to send to.
  - `127.0.0.1` is this computer, for example for QLC+ running here.
  - Your Art-Net node's address sends to a real rig.
  - An address ending in `.255` (such as `192.168.1.255`) sends to the whole
    network.
- **This app**:
  - **Plays the show (sends DMX)** is the usual.
  - **Follows a console (previz)**: see below.
- **sACN (E1.31)**: sends that as well.

Every universe in your patch goes out under its own number. Windows Firewall
must let the app use the network.

The show keeps going out when the window is minimised. While you
[save a video](video.md), the lights stay dark.

## Check it with QLC+

[QLC+](https://qlcplus.org) is free and shows DMX values live.

1. Set **Send Art-Net to** to `127.0.0.1`.
2. In QLC+, switch on Art-Net input for universe 1 and open the **DMX
   Monitor**.
3. Play the show and watch the channels move.

In the demo show, the moving heads are at addresses 19, 28, 37 and 46 of
universe 1.

## Follow a console

Set **This app** to **Follows a console (previz)**. The app then listens for
Art-Net, and your console drives the 3D fixtures directly. Patch them at the
same universes and addresses as on the desk.

While it follows, the timeline rests and the pill reads **Following console**.

## Fixture channels

| Fixture | Channels, in order from its start address |
| --- | --- |
| Moving head | Pan, Pan fine, Tilt, Tilt fine, Dimmer, Red, Green, Blue, Zoom |
| LED PAR | Dimmer, Red, Green, Blue, Strobe |
| Pixel bar | Dimmer, then Red, Green, Blue for each of 8 cells |
| Wash batten | Dimmer, Red, Green, Blue |
| Laser projector | Dimmer, Red, Green, Blue, Speed, Spread (a turning ring of beams) |
| Cold spark | Trigger (above 127 fires), Height |

The patch in Build (Pro) shows every fixture's universe and address.

## USB DMX interfaces

USB interfaces such as the Enttec USB Pro aren't supported yet. Use an Art-Net
node, or an Art-Net to DMX gateway, to reach DMX fixtures.
