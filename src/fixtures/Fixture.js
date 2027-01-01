// Base class for anything driven by DMX. A fixture only knows its patch
// (universe + start address) and reads channels from the hub - exactly like
// a real fixture listening on the wire. This is why external-console mode
// drives the 3D scene with zero extra code.

import { ownProfile } from './FixtureProfile.js';

// what a light does that has no channel for it
const WITHOUT = { Dimmer: 1, Red: 1, Green: 1, Blue: 1, Strobe: 0, Zoom: 0, Speed: 0, Spread: 0.45, Pan: 0.5, Tilt: 0.5, Trigger: 0, Height: 0.8 };

export class Fixture {
  constructor(hub, universe = 1, startAddress = 1, profile = null) {
    this.hub = hub;
    this.universe = universe;
    this.startAddress = startAddress;
    this.profile = profile;
    this.stock = profile; // the app's own channels for it…
    this.own = null;      // …and those of the real one, when somebody has said them (FixtureProfile.js normalizeChannels)
    this.mirror = null;   // linked symmetric twin, if placed as a mirror pair
    this.pickRoot = null; // Object3D raycast against to grab this fixture
  }

  /** The channels of the real light (null: back to the app's own). */
  useChannels(own) {
    this.own = own;
    this.profile = own ? ownProfile(own) : this.stock;
    this.aimed = false; // (what was on the wire for it means something else now: the engine aims it again)
    if (this.panRange) { this.panRange = own?.pan ?? 540; this.tiltRange = own?.tilt ?? 270; }
  }

  // Position in world space. Subclasses back these with their root object;
  // the placement controller uses them to move fixtures (and their mirrors).
  getPosition(target) {
    return target.set(0, 0, 0);
  }

  setPosition(_v) {}

  // Mounting rotation as a full Euler [x, y, z] in radians. Subclasses return
  // the Object3D whose rotation is the mount orientation; the Rotate gizmo
  // drives all three axes (snapped to 15°).
  _rotObject() { return null; }

  getRotation() {
    const o = this._rotObject();
    return o ? [o.rotation.x, o.rotation.y, o.rotation.z] : [0, 0, 0];
  }

  setRotation(e) {
    const o = this._rotObject();
    if (o) o.rotation.set(e[0] || 0, e[1] || 0, e[2] || 0);
  }

  /** Channel footprint, from the profile (1 if profile-less). */
  get channelCount() {
    return this.profile ? this.profile.channelCount : 1;
  }

  /** 8-bit channel read. Offset is 0-based from the start address. */
  ch(offset) {
    const index = this.startAddress - 1 + offset;
    if (index < 0 || index > 511) return 0;
    return this.hub.getUniverse(this.universe)[index];
  }

  /** Normalized 0..1 read. */
  ch01(offset) {
    return this.ch(offset) / 255;
  }

  // --- Profile-aware reads: address channels by attribute name, not number ---

  /** Normalized 0..1 read of a named profile attribute (8 or 16 bits, whichever it has). */
  attr01(name) {
    const c = this.profile?.get(name);
    if (!c) {
      if (/^[RGB]\d+$/.test(name)) return 0; // (a cell this one hasn't got)
      if (!(name in WITHOUT)) throw new Error(`${this.constructor.name}: no '${name}' channel in profile`);
      return WITHOUT[name];
    }
    const v = c.bits === 16 ? ((this.ch(c.offset) << 8) | this.ch(c.fine)) / 65535 : this.ch01(c.offset);
    return c.back ? 1 - v : v;
  }

  /** The same as an 8-bit value. */
  attr(name) {
    return Math.round(this.attr01(name) * 255);
  }

  /** Called every rendered frame. dt in seconds. */
  update(dt) {}
}
