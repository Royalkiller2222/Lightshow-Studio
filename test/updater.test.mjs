// Which version is the newer one? The updater (main process) decides by this
// whether to offer a release.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const { compareVersions } = createRequire(import.meta.url)('../updater.js');

test('versions in the right order, a test build before the version it leads to', () => {
  const inOrder = ['0.9.0', '0.18', '0.18.1', '0.19.0-beta.1', '0.19.0-beta.2', '0.19.0-beta.10', '0.19.0', '0.19.1-beta.1', '0.19.1', '1.0.0'];
  inOrder.forEach((a, i) => inOrder.forEach((b, j) => assert.equal(compareVersions(a, b), Math.sign(i - j), `${a} and ${b}`)));
  assert.equal(compareVersions('0.18', '0.18.0'), 0);
});
