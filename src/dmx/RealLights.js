// What real lights get: the same as those in the room (UniverseHub), on its way to a USB
// adapter (UsbOutput) and, through the main process, to the network. With three differences:
//
// - they rest while the demo plays behind the start screen and while a video is made:
//   that would be a show nobody in the room has asked for;
// - spark machines don't fire before somebody has allowed it, each time the app runs;
// - and they stay as they are while a console is in charge (it has lights of its own).

const DARK = new Uint8Array(512);

export class RealLights {
  /** fixtures: the live list. bridge: window.dmxBridge or null, usb: UsbOutput or null. */
  constructor({ hub, fixtures, bridge = null, usb = null }) {
    Object.assign(this, { hub, fixtures, bridge, usb });
    this.sparks = false; // real spark machines may fire
    this._sent = 0;
  }

  /** The universes as they go out: [{ id, data }]. */
  out(rest = false) {
    const list = this.hub.snapshotForIpc();
    if (rest) return list.map(({ id }) => ({ id, data: DARK }));
    if (this.sparks) return list;
    const own = new Set();
    for (const fx of this.fixtures) {
      const c = fx.stock?.has('Trigger') && fx.profile.get('Trigger'), u = c && list.find((x) => x.id === fx.universe);
      if (!u) continue;
      if (!own.has(u)) { own.add(u); u.data = u.data.slice(); } // (the room keeps its sparks)
      for (const o of [c.offset, ...c.also]) if (fx.startAddress + o <= 512) u.data[fx.startAddress - 1 + o] = 0;
    }
    return list;
  }

  /** Called with every picture; the adapter and the main process keep their own, steady time. */
  send(now, { rest = false, force = false } = {}) {
    if (this.hub.mode !== 'internal' || (!force && now - this._sent < 15)) return;
    this._sent = now;
    if (!this.bridge && !this.usb?.link) return;
    const list = this.out(rest);
    this.bridge?.pushUniverses(list);
    if (this.usb?.link) this.usb.send(list.find((u) => u.id === this.usb.universe)?.data || DARK);
  }

  /** Does anything listen that could be a real light? (127.0.0.1 is this PC.) */
  reaches(ip) { return !!this.usb?.link || (ip !== '127.0.0.1' && ip !== 'localhost'); }
}

/** The little switches of a light without a display, for an address: [1, 2, 5] for 19. */
export const switches = (address) => [1, 2, 3, 4, 5, 6, 7, 8, 9].filter((n) => address & (1 << (n - 1)));
