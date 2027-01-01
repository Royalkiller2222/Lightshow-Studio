// The thread that feeds a USB-DMX adapter (usb-dmx.js): whatever the window is busy with,
// the lights get their values. Talks to dmx/UsbOutput.js.

import { UsbDmx } from './usb-dmx.js';

const MAKERS = { 0x0403: 'FTDI', 0x1a86: 'CH340', 0x10c4: 'CP210x', 0x067b: 'Prolific' }; // the chips inside
let seen = [], wanted = null, now = null, data = new Uint8Array(512), busy = false;
const hex = (v) => v.toString(16).padStart(4, '0');

/** Everything on USB that is a serial port: [{ id, name, port }]. */
async function ports() {
  const count = new Map(), out = [];
  for (const port of await navigator.serial.getPorts()) {
    const { usbVendorId: v, usbProductId: p } = port.getInfo();
    if (!v) continue; // (a socket on the mainboard)
    const key = `${hex(v)}:${hex(p || 0)}`, n = (count.get(key) || 0) + 1;
    count.set(key, n);
    out.push({ id: n > 1 ? `${key}:${n}` : key, name: `USB adapter (${MAKERS[v] || key})${n > 1 ? ` no. ${n}` : ''}`, port });
  }
  return out;
}

const report = () => postMessage({ list: seen.map(({ id, name }) => ({ id, name })), now: wanted && { id: wanted, state: now?.dmx.state || 'looking', note: now?.dmx.note || '', kind: now?.dmx.kind || null, version: now?.dmx.version || '' } });

/** See what is plugged in, and use the one that is wanted: also when it turns up later, or again. */
async function look() {
  if (busy) return;
  busy = true;
  try {
    seen = await ports().catch(() => []);
    if (now && (now.id !== wanted || !now.dmx.alive)) { const old = now; now = null; await old.dmx.close(); }
    const it = wanted && !now && seen.find((s) => s.id === wanted);
    if (it) { now = { id: it.id, dmx: new UsbDmx(it.port, report) }; now.dmx.put(data); await now.dmx.open(); }
  } finally { busy = false; }
  report();
}

onmessage = async ({ data: m }) => {
  if (m.data) { data = m.data; now?.dmx.put(data); }
  if (m.look) look();
  if ('use' in m) { wanted = m.use; while (busy) await new Promise((r) => { setTimeout(r, 20); }); look(); }
  if (m.dark) { data = new Uint8Array(512); await now?.dmx.dark(); postMessage({ dark: true }); }
};
navigator.serial?.addEventListener('connect', look);
navigator.serial?.addEventListener('disconnect', ({ target }) => { if (now?.dmx.port === target) now.dmx.gone(); look(); });
setInterval(() => { if (wanted && !now?.dmx.alive) look(); }, 2000);
