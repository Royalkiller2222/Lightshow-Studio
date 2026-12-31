# Looks for lights

Laser clips are for lasers. **Looks** are for everything else: moving heads,
LED PARs, pixel bars, battens and spark machines. Many shows use both.

A look is a clip on a **lights track**. The track says *which* lights it drives
(click its name to choose), the look says *what they do*.

![A look in the inspector](img/look.webp)

## Ready-made looks

Drag one from the library onto a lights track, or below the tracks:

| Look | What it does |
| --- | --- |
| **Rainbow wave** | Full brightness, a rainbow across the lights, slow sweeps |
| **Bass hits** | Deep red flashes on the kick |
| **Circle chase** | One light after the other, two colours, circling |
| **Pulse sweep** | A beat pulse that runs across the lights, cyan |
| **Warm wash** | Steady amber, pointing down |
| **White strobe** | Fast white flashes |
| **Spark burst** | Fires the spark machines |

Then click it to change it.

## The three parts of a look

| Part | Effects |
| --- | --- |
| **Intensity** (how bright) | Flat, Wave, Audio band, Chase, Cold sparks |
| **Colour** | Static, Rainbow, Two-colour |
| **Movement** (moving heads) | Static, Circle, Wave |

Each part can also be **None**. A look with only a colour, for example, leaves
brightness and movement to the tracks below it.

The library lists every **single effect** under the looks. Drop one on a look
to swap that part.

## The controls

You only see the ones an effect uses:

| Control | Meaning |
| --- | --- |
| **Amount** | How bright, or how far the heads swing. 20 % already sweeps the whole room |
| **Beat-sync** | On: in time with the music. Off: at a speed of its own |
| **Speed** | From once in four bars to four times a beat |
| **Follows** (Audio band) | The bass, the mids or the highs |
| **Pan**, **Tilt** | Where the heads point |
| **Fade in**, **Fade out** | At the start and the end of the clip |

Under **More** (Pro):

| Control | Meaning |
| --- | --- |
| **Wave shape** | Sine, Triangle, Ramp up, Ramp down, Square or Random |
| **Floor** | The darkest it gets |
| **Spread** | Each light a little later than the one before, so it runs across the rig |
| **Spread mode** | **Tail**: from one end to the other. **Symmetric**: from the middle outwards |
| **Direction** | Forward or Reverse |
| **Duty** | For square waves: how much of the time it's on |

## When looks overlap

- **Brightness**: the brightest wins.
- **Colour and movement**: the higher track wins.

So you can keep a calm look on one track and lay a strobe on a track above it
for the drop.

## Cold sparks

Spark machines fire with the **Spark burst** look (**Amount** is the height), or
by hand with **Hold for sparks** in the 3D view and in Live.
