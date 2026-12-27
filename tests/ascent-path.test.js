import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PANELS, PROFILE, altitudeAt, climbAt, panelAt, progressForPanel } from '../src/js/ascent-path.js';

test('висота йде від Заросляка 1263 м до Говерли 2061 м і не виходить за межі', () => {
  assert.equal(altitudeAt(climbAt(0)), 1263);
  assert.equal(altitudeAt(climbAt(1)), 2061);
  assert.equal(altitudeAt(climbAt(-1)), 1263);
  assert.equal(altitudeAt(climbAt(5)), 2061);
});

test('кнопка шкали прокручує саме до своєї панелі', () => {
  PANELS.forEach((_, i) => assert.equal(panelAt(climbAt(progressForPanel(i))), i));
});

test('висотомір рахує за тими самими висотами, що й 3D-стежка, і ніде не спускається', () => {
  const home = JSON.parse(readFileSync(new URL('../data/relief/home.json', import.meta.url)));
  assert.deepEqual(PROFILE, home.profile);
  PROFILE.slice(1).forEach((height, i) => assert.ok(height > PROFILE[i]));
});
