// The thread that feeds laser interfaces on USB (helios.js): whatever the window is busy
// with, they get their points in time. Talks to laser/usb.js.

import { Helios, isHelios } from './helios.js';
import { PointStream } from './stream.js';

const open = new Map(); // id -> Helios
let seen = [], armed = false, wanted = [];
const idOf = (d) => `usb:${d.serialNumber || 'helios'}`;
const lit = (h) => h.armed && h.stream.lit;
const report = () => postMessage({ list: seen.map((d) => ({ id: idOf(d), kind: 'usb', name: open.get(idOf(d))?.name || d.productName || 'Helios', max: 65 })), states: [...open].map(([id, h]) => ({ id, state: h.state || 'looking', note: h.note || '', lit: lit(h), drops: 0 })) });

/** Which ones are plugged in, and the ones that are to be used: opened. */
async function look() {
  try { seen = (await navigator.usb.getDevices()).filter(isHelios); } catch { seen = []; }
  for (const [id, h] of open) if (!wanted.some((w) => w.id === id) || !seen.some((d) => idOf(d) === id)) { open.delete(id); h.close(); }
  for (const w of wanted) {
    const d = seen.find((x) => idOf(x) === w.id);
    if (!d) continue;
    const was = open.get(w.id);
    if (was) { was.stream.set(w.set); continue; }
    const h = new Helios(d, new PointStream(w.set), report);
    open.set(w.id, h);
    h.open().then((ok) => { if (ok && armed) h.arm(true); });
  }
  report();
}

onmessage = ({ data: m }) => {
  if (m.pictures) { const now = performance.now(); for (const { id, pts } of m.pictures) open.get(id)?.stream.put(pts, now); }
  if (m.look) look();
  if (m.use) { wanted = m.use; look(); }
  if ('arm' in m) { armed = m.arm; for (const h of open.values()) h.arm(armed); report(); }
};
navigator.usb?.addEventListener('connect', look);
navigator.usb?.addEventListener('disconnect', ({ device }) => { open.get(idOf(device))?.gone(); look(); });
setInterval(() => { if (armed) report(); }, 250);
