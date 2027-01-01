# The rig (Build)

The **Build** workspace (Ctrl+1) is where you put lasers and lights in the
room.

![The Build workspace](img/build.webp)

## Adding fixtures

- **Drag** one from the library into the room, or click its **+**: the app
  finds a free place for it.
- With **Place mirrored pairs** on (the usual), a drag gives you two, left and
  right of the middle. Move or turn one and its twin follows. Lasers also draw
  mirrored, so the two sides answer each other.
- Lasers and lights hang from the truss; spark machines and the podium stand on
  the floor. The truss builds itself above them, and a light you put low (under
  2 metres or so) stands on a pole.

| Type | What it does |
| --- | --- |
| **Laser projector** | Draws your laser clips |
| **Moving head** | A bright beam that turns, tilts and changes colour |
| **LED PAR** | A fixed colour wash, pointing where it hangs |
| **Pixel bar** | A bar of 8 colour cells: chases run along it |
| **Wash batten** | A long bar that throws one wide, soft colour |
| **Cold spark** | A fountain of sparks |
| **Podium (prop)** | A riser for the DJ; no light |

> A show made from a song comes with its own lasers. Pick where they stand in the bar
> over the 3D view, or move them around here.

## Moving and turning

Click a fixture to select it, then:

| Tool | Key | Use |
| --- | --- | --- |
| Select | V | Click a fixture |
| Move | X | Drag it through the room |
| Rotate | C | Turn it, in steps of 15° |

**Del** removes the selected fixture and **Esc** deselects it.

**A selected laser shows where it points**: a green frame marks the edges of
what it can reach, with a cross in the middle and an arrow at the top. Turn or
move it until the frame is where you want your pictures, over people's heads
for example.

## The fixture inspector

Click a fixture to edit it on the right:

- **Name.**
- **Position** in metres: **X** is left and right (0 is the middle), **Y** is
  height, **Z** is front and back (below 0 is towards the back).
- **Facing** and **Tilt** in degrees. **Roll** is under **More rotation**
  (Pro).
- **Mirror** (Pro): which fixture is its twin, and a button to unlink them.
- **Real laser** or **Real light**: connect the one it stands for. See
  [Real lasers](real-lasers.md) and [Real lights](real-lights.md).
- **DMX** (Pro): universe, start address and channels.

### Laser output (laser projectors only)

Each projector has settings of its own, on top of whatever clip it plays. So
one show fits projectors of different kinds in different places.

- **Size** makes everything it draws bigger or smaller, and **Height** flatter.
  Flat pictures are for light that goes just over people's heads.
- **Brightness limit** is the brightest it ever gets.
- **Flip left–right** and **Flip up–down** are for projectors that hang
  backwards or upside down.
- **Left / right** and **Up / down** (under **More output**) shift everything
  it draws.
- **Reset** puts it all back.

## The list of fixtures

The bottom panel lists everything in the room. Click a row to select the
fixture. In Pro it is the **patch**: universe, address and channels, which you
can edit right there. **Enter** goes to the next one down.

![The patch in Pro](img/patch.png)

- New fixtures get the next free addresses by themselves.
- If two fixtures share channels, the panel says so. Move one of them to a free
  address. (Two of the same type on the same address on purpose is fine: they
  then always do the same thing.)

You only need addresses for real lights; see [Real lights](real-lights.md).

## The room

With nothing selected, the inspector shows the **venue**: its width, depth and
height in metres.

The 3D view's toolbar sets the air and the light: **haze**, **room light** and
the **house light**. They're saved with the show.

While you build, a dim work light shows you the rig. It isn't part of the show.

## Importing a rig

**Import** at the bottom of the library brings in a rig from an MVR file, a
QLC+ workspace or an xLights sequence. See [Importing](09-importing.md).
