# Troubleshooting

## Seeing the show

**I can't see any beams.**
Beams need haze. Turn it up with the first slider in the 3D view's toolbar. If
the room is too bright, switch the house light (the lamp) off.

**A clip doesn't play.**
Check, in this order:
- Is it striped? Then another laser clip plays over it. Move one of them, or
  move its track up.
- Is its track muted (**M**)? In Pro: is another track on solo (**S**)?
- Does its track play on a laser that's in the room? Click the track's name to
  see.
- Is **Blackout** on (**B**), or **Brightness** down in Live?
- Is live **Auto** on? It plays instead of the laser tracks.

**The 3D view is slow.**
Leave **Settings → Sharpness of the 3D view** on **Automatic**, or set it to
**Light**. A smaller 3D view helps too.

## Songs and timing

**The lights come before the sound.**
Bluetooth speakers do that. See [Settings → Sound](11-settings.md#sound).

**I opened a show and there's no music.**
The song isn't inside the show file. If it isn't where it was, the app offers
**Find the song…**. Songs that lie next to the show file are found by
themselves.

**"It isn't a sound file this app can read."**
mp3, wav, ogg, m4a and flac work. Songs from a streaming service don't: they're
protected.

**The bars don't match the beat.**
Switch to **Pro**. If the grid counts twice or half as fast as you do, press
**×2** or **÷2** next to the BPM, or type the right number. If only bar 1 is in
the wrong place, click an empty spot on the timeline and set **Bar 1 starts
at**.

## Auto

**It got a part of the song wrong.**
Check the tempo first (above). Then open **Auto show → More…**, click the part
and change its type or mood.

**It replaced my changes.**
A new Auto show replaces the Auto tracks. **Ctrl+Z** brings the last version
back. To keep a track for yourself, put your clips on a track of your own.

**It answers sounds on the wrong side, or not at all.**
Left and right are the audience's. The song has to be stereo, **Follow sides**
has to be on, and the sound has to sit clearly on one side.

**"No sound from the input".**
Windows has to let the app use the microphone (Windows Settings → Privacy →
Microphone), and the right input has to be the default one. Until it hears
something, Auto plays on by itself.

## Saving

**The app closed and my work is gone.**
Start it again: it offers what you were working on. A copy is kept from the
moment you change something.

**The app says it has crashed.**
Click **Start again**. It offers what you were working on.

**The video wasn't saved.**
The message says why. Often the disk is full. If the old video is still open in
a player, the new one gets a name of its own, such as "My show (2)".

## Real lasers

**My laser isn't in the list.**
- Is it on, and connected to the same network as the PC, or by USB? Does it have
  one of the [interfaces](real-lasers.md#what-you-need) the app knows?
- Close other laser programs: most lasers listen to one program only.
- Windows Firewall has to let the app through. It asks at the first start; if
  you said no, allow "Lightshow Studio" in the firewall's settings.
- If you know its network address, type it under **It isn't in the list?** and
  press **Ask**.

**It says "Ready" but stays dark.**
- Press **Lasers on**. They are off each time the app starts.
- Is there a clip at this moment, and is Blackout off?
- Does the picture lie below the line under which no light may go? The window says
  how much of it does.
- The laser's own key, interlock and shutter have to be set too.

**The picture is mirrored, or stands on its head.**
Open the laser in the window and switch on **Left and right swapped** or **Upside
down**. Use the test picture to check.

**It flickers.**
There is a lot in the picture. Choose a pattern with fewer beams, or a shorter
**Trail**. If the data sheet of your laser
says 40K or more, set its **Speed** to that (Pro).

**It stops for a moment now and then.**
Use a network cable instead of Wi-Fi.

## Real lights

**My USB-DMX adapter isn't in the list.**
Give Windows a minute after plugging it in for the first time. Then it has to
show up in the Windows Device Manager under **Ports (COM & LPT)**. If it doesn't,
it needs the driver of its maker.

**The adapter works, but a light does nothing or something odd.**
- Its address has to be the one in the **Real lights** window, and its display has
  to show the mode you filled in.
- Every make has [channels of its own](real-lights.md#mine-has-other-channels). A
  closed shutter is the most common reason for a dark light.
- Swap the DMX cable, and check the order: out of one light, into the next.

**No DMX reaches my lights over the network, or QLC+.**
- Windows Firewall has to let the app through. It asks at the first start; if
  you said no, allow "Lightshow Studio" in the firewall's settings.
- Check the address in the **Real lights** window. In Pro, click the output pill
  and check that the app **plays the show** and doesn't follow a console.
- The universe and address of each fixture have to be the same as on the real
  one.
- While the start screen is open, real lights stay dark.

**"… fixtures share DMX channels."**
Two of them overlap. Give one a free address in the patch.

## Installing and updating

**"Windows protected your PC".**
The installer isn't code-signed yet. Click **More info → Run anyway**.

**"Couldn't check for updates".**
The app couldn't reach GitHub. Check the internet connection and try again.
"GitHub is limiting requests" means too many checks from your network; wait an
hour.

**"The download was damaged".**
What arrived wasn't what was published, so the app threw it away. Press **Try
again**, or get the installer with the link in the window.

## Still stuck?

Report a problem on the
[project's GitHub page](https://github.com/Royalkiller2222/Lightshow-Studio/issues).
