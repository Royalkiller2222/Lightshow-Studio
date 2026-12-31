// Loopback self-test: starts the real Art-Net receiver, sends a known
// universe through the real sender on 127.0.0.1, and verifies the bytes
// arrive intact. Also sanity-checks the sACN packet structure.
// Run with: npm test

'use strict';

const { ArtNetSender, ArtNetReceiver, SacnSender } = require('../dmx-io.js');

let failed = false;
function check(name, cond) {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}`);
  if (!cond) failed = true;
}

// --- sACN packet structure (no listener needed; inspect the buffer) ---
const sacn = new SacnSender('Test');
sacn.packet[111] = 1;
sacn.packet.writeUInt16BE(7, 113);
check('sACN packet is 638 bytes', sacn.packet.length === 638);
check('sACN ACN identifier', sacn.packet.toString('ascii', 4, 13) === 'ASC-E1.17');
check('sACN root flags/length', sacn.packet.readUInt16BE(16) === (0x7000 | 622));
check('sACN framing flags/length', sacn.packet.readUInt16BE(38) === (0x7000 | 600));
check('sACN DMP flags/length', sacn.packet.readUInt16BE(115) === (0x7000 | 523));
check('sACN property count 513', sacn.packet.readUInt16BE(123) === 513);

// --- Art-Net round trip over localhost: three universes in one go, like the
// app's output tick sends them, each with its own data ---
const UNIVERSES = [1, 2, 300];
const payloads = new Map(UNIVERSES.map((u, k) => [u, Uint8Array.from({ length: 512 }, (_, i) => (i * 7 + 13 + k * 50) & 0xff)]));
const seen = new Map();

const timeout = setTimeout(() => {
  check(`Art-Net round trip (timed out; got ${[...seen.keys()].join(', ') || 'nothing'} — is the app running? It uses the same port)`, false);
  finish();
}, 3000);

let receiver, done = false;
try {
  receiver = new ArtNetReceiver((universe, data) => {
    if (done || seen.has(universe)) return;
    seen.set(universe, Uint8Array.from(data));
    if (seen.size < UNIVERSES.length && [...seen.keys()].every((u) => payloads.has(u))) return;
    clearTimeout(timeout);
    check('Art-Net: every universe arrives', UNIVERSES.every((u) => seen.has(u)));
    check('Art-Net: each with its own 512 channels', UNIVERSES.every((u) => seen.get(u)?.length === 512 && seen.get(u).every((v, i) => v === payloads.get(u)[i])));
    finish();
  });
} catch (e) {
  check(`Art-Net receiver bind (${e.message})`, false);
  finish();
}

const sender = new ArtNetSender('127.0.0.1');
const sendTimer = setInterval(() => { for (const [u, data] of payloads) sender.send(u, data); }, 50);

function finish() {
  done = true;
  clearInterval(sendTimer);
  sender.close();
  sacn.close();
  if (receiver) receiver.close();
  setTimeout(() => process.exit(failed ? 1 : 0), 100);
}
