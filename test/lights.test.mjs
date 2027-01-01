// Real lights on a USB-DMX adapter (dmx/usb-dmx.js), against made-up ones.
import test from 'node:test';
import assert from 'node:assert/strict';
import { UsbDmx, Messages, message } from '../src/dmx/usb-dmx.js';
import { RealLights, switches } from '../src/dmx/RealLights.js';
import { makeShow, SHOW } from './lib/show.mjs';
import { proAdapter, openAdapter } from './lib/adapters.mjs';

const sleep = (ms) => new Promise((r) => { setTimeout(r, ms); });
const until = async (fn, ms = 8000) => { for (const t = performance.now(); performance.now() - t < ms; await sleep(5)) if (fn()) return true; return false; }; // (a slow computer may take its time)
const same = (a, b) => !!a && a.length === b.length && a.every((v, i) => v === b[i]);
const values = (n) => Uint8Array.from({ length: 512 }, (_, i) => (i * 7 + n) & 255);

test('messages of a Pro: put together and taken apart, in pieces and with noise between', () => {
  assert.deepEqual([...message(6, [0, 1, 2])], [0x7e, 6, 3, 0, 0, 1, 2, 0xe7]);
  assert.deepEqual([...message(6, new Uint8Array(513))].slice(0, 4), [0x7e, 6, 1, 2]);
  const m = new Messages(), a = message(3, [44, 1, 9, 1, 40]), b = message(10, [1, 2, 3, 0x7e]);
  const all = [5, 5, 0x7e, 9, 255, 255, ...a, 0x7e, 1, 2, 0, 3, ...b], got = [];
  for (let i = 0; i < all.length; i += 3) got.push(...m.push(all.slice(i, i + 3)));
  assert.deepEqual(got, [{ label: 3, data: [44, 1, 9, 1, 40] }, { label: 10, data: [1, 2, 3, 0x7e] }]);
});

test('a Pro is recognised, gets the values when they change, and is dark in the end', async () => {
  for (const chatter of [false, true]) {
    const p = proAdapter({ chatter }), said = [], d = new UsbDmx(p, () => said.push(d.state));
    d.put(values(1));
    assert.ok(await d.open());
    assert.deepEqual([d.kind, d.version], ['pro', '1.44']);
    assert.ok(await until(() => same(p.values, values(1))));
    let n = p.packets, t = performance.now();
    await sleep(200);
    assert.ok(p.packets - n <= Math.floor((performance.now() - t) / 900) + (performance.now() - t > 700 ? 1 : 0), 'the same values: it repeats them by itself');
    n = p.packets; t = performance.now();
    for (let i = 0; i < 20; i++) { d.put(values(i)); await sleep(8); }
    assert.ok(await until(() => same(p.values, values(19))));
    assert.ok(p.packets - n <= (performance.now() - t) / 20 + 2, `not more than 40 a second or so: ${p.packets - n}`);
    await d.close();
    assert.ok(p.values.every((v) => v === 0) && p.closed === 1);
    assert.deepEqual([p.wrong, said], [[], ['on']]);
    assert.equal(p.signals.requestToSend, false);
  }
});

test('an Open one: pause, 0, 512 values, round after round, never one into the other', async () => {
  for (const opts of [{}, { echo: true }, { slow: 15 }]) {
    const p = openAdapter(opts), d = new UsbDmx(p);
    d.put(values(3));
    assert.ok(await d.open());
    assert.equal(d.kind, 'open');
    const n = p.rounds, t = performance.now();
    await sleep(700);
    const hz = ((p.rounds - n) * 1000) / (performance.now() - t);
    assert.ok(hz > 3 && hz < 40, `${hz.toFixed(1)} rounds a second`);
    assert.deepEqual(p.values, values(3));
    d.put(values(4));
    assert.ok(await until(() => same(p.values, values(4))));
    await d.close();
    assert.ok(p.values.every((v) => v === 0) && p.closed === 1);
    assert.deepEqual(p.wrong, []);
  }
});

test('an adapter that is taken, unplugged, or takes nothing any more: said, and let go of', async () => {
  const busy = openAdapter(); busy.busy = true;
  const a = new UsbDmx(busy);
  assert.equal(await a.open(), false);
  assert.ok(a.state === 'lost' && /another program/.test(a.note));
  for (const make of [proAdapter, openAdapter]) {
    const p = make(), d = new UsbDmx(p);
    await d.open(); await until(() => d.state === 'on');
    p.unplug(); d.put(values(9)); await until(() => !d.alive);
    assert.deepEqual([d.state, d.note, d.alive], ['lost', 'It has been unplugged.', false]);
    await d.close(); // (again: nothing happens)
  }
  const stuck = proAdapter(), d = new UsbDmx(stuck);
  await d.open(); await until(() => d.state === 'on');
  stuck.take = () => new Promise(() => {}); d.put(values(5));
  assert.ok(await until(() => d.state === 'lost') && /takes nothing/.test(d.note));
});

test('the thread for it: lists what is plugged in, uses the chosen one, also when it comes later or again, and goes dark when told', async () => {
  const heard = [], a = proAdapter(), b = openAdapter(), board = openAdapter(), ears = {};
  a.getInfo = () => ({ usbVendorId: 0x0403, usbProductId: 0x6001 }); b.getInfo = a.getInfo; board.getInfo = () => ({});
  let plugged = [board];
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { serial: { getPorts: async () => plugged, addEventListener: (k, f) => { ears[k] = f; } } } });
  globalThis.postMessage = (m) => heard.push(m); globalThis.onmessage = null;
  const keep = globalThis.setInterval; let every = null; globalThis.setInterval = (f) => { every = f; };
  await import('../src/dmx/usb-dmx-worker.js');
  globalThis.setInterval = keep;
  const tell = (m) => globalThis.onmessage({ data: m }), now = () => heard.at(-1);
  tell({ look: true }); await until(() => heard.length);
  assert.deepEqual(now(), { list: [], now: null }, 'a socket on the mainboard is none');
  tell({ data: values(1) }); tell({ use: '0403:6001' });
  assert.ok(await until(() => now().now?.state === 'looking'));
  plugged = [board, a, b]; ears.connect(); await until(() => now().now?.state === 'on' && now().list.length === 2);
  assert.deepEqual(now(), { list: [{ id: '0403:6001', name: 'USB adapter (FTDI)' }, { id: '0403:6001:2', name: 'USB adapter (FTDI) no. 2' }], now: { id: '0403:6001', state: 'on', note: '', kind: 'pro', version: '1.44' } });
  assert.deepEqual(a.values, values(1));
  // the other one: the first goes dark and is free again
  tell({ use: '0403:6001:2' }); await until(() => now().now?.id === '0403:6001:2' && now().now.state === 'on' && same(b.values, values(1)));
  assert.ok(a.values.every((v) => v === 0) && a.closed === 1 && !a.opened);
  assert.deepEqual([now().now.kind, now().now.state], ['open', 'on']);
  assert.deepEqual(b.values, values(1));
  // pulled out, and in again
  b.unplug(); plugged = [board, a]; ears.disconnect({ target: b }); await until(() => now().now?.state === 'looking' && now().list.length === 1);
  assert.deepEqual([now().now.state, now().list.length], ['looking', 1]);
  const again = openAdapter(); again.getInfo = a.getInfo; plugged = [board, a, again]; every();
  assert.ok(await until(() => now().now?.state === 'on' && again.rounds > 3));
  tell({ dark: true });
  assert.ok(await until(() => heard.some((m) => m.dark)) && again.values.every((v) => v === 0));
  tell({ use: null });
  assert.ok(await until(() => heard.at(-1).list && now().now === null));
  assert.deepEqual([a.wrong, b.wrong, again.wrong, board.opened], [[], [], [], null]);
});

test('what goes out is what the room shows, but no sparks nobody has allowed, and nothing while it rests', () => {
  const s = makeShow({ ...SHOW, fixtures: [...SHOW.fixtures, { type: 'cold-spark', universe: 1, startAddress: 40, label: 'Spark', pos: [0, 0, 0], rot: [0, 0, 0], mirror: null }, { type: 'led-par', universe: 2, startAddress: 1, label: 'Par', pos: [0, 5, 0], rot: [0, 0, 0], mirror: null }] });
  const net = [], usb = { link: null, universe: 1, got: [], send(d) { this.got.push(Uint8Array.from(d)); } };
  const r = new RealLights({ hub: s.hub, fixtures: s.rig.fixtures, bridge: { pushUniverses: (l) => net.push(l) }, usb });
  s.engine.manualSpark = true; s.engine.update(1, 120, null);
  assert.equal(s.hub.getChannel(1, 40), 255, 'in the room they fire');
  r.send(100);
  const one = net[0].find((u) => u.id === 1).data;
  assert.ok(one[39] === 0 && one[4] === 255, 'outside they don\'t, and the rest is as it is');
  assert.equal(s.hub.getChannel(1, 40), 255, 'and the room still has them');
  r.send(105); assert.equal(net.length, 1, 'not more often than needed');
  r.sparks = true; r.send(200);
  assert.equal(net[1].find((u) => u.id === 1).data[39], 255);
  r.send(300, { rest: true });
  assert.ok(net[2].length === 2 && net[2].every((u) => u.data.every((v) => v === 0)));
  usb.link = { id: 'x' }; r.send(400); usb.universe = 2; r.send(500); usb.universe = 9; r.send(600);
  assert.ok(usb.got[0][4] === 255 && usb.got[1][0] === 0 && usb.got[2].every((v) => v === 0));
  s.hub.mode = 'external'; r.send(700); assert.equal(usb.got.length, 3, 'a console is in charge');
  assert.deepEqual([switches(19), switches(1), switches(512)], [[1, 2, 5], [1], []]);
  // "which one is it?": white and bright, whatever the show does; never a spark machine
  s.hub.mode = 'internal'; s.engine.manualSpark = false; s.engine.masters.blackout = true;
  const [head] = s.rig.fixtures, spark = s.rig.fixtures.find((f) => f.typeKey === 'cold-spark');
  s.engine.showing = head; s.engine.update(1, 120, null);
  assert.deepEqual([4, 5, 6, 7].map((i) => s.hub.getChannel(1, head.startAddress + i)), [255, 255, 255, 255]);
  s.engine.showing = spark; s.engine.update(1.1, 120, null);
  assert.equal(s.hub.getChannel(1, 40), 0);
  assert.equal(s.hub.getChannel(1, head.startAddress + 4), 0);
});
