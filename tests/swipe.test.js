import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newSwipe } from '../src/js/swipe.js';

/** Події тачпада що 16 мс, починаючи з моменту start. */
const run = (swipe, deltas, start) => deltas.map((delta, i) => swipe(delta, start + i * 16));

test('Інерція тачпада — не новий змах, навіть якщо одна подія здвоїлася', () => {
  const swipe = newSwipe();
  assert.equal(swipe(80, 0), true);
  assert.ok(run(swipe, [70, 60, 50, 90, 38, 30, 24, 18, 12, 8, 5, 3, 2, 1, 1], 16).every((fresh) => !fresh));
});

test('Новий змах видно ще під час інерції, після паузи й у зворотний бік', () => {
  const swipe = newSwipe();
  run(swipe, [80, 50, 30, 15, 8, 4], 0);
  assert.ok(run(swipe, [10, 25, 50], 96).includes(true));
  run(swipe, [30, 10, 4], 144);
  assert.equal(swipe(-3, 192), true);
  assert.equal(swipe(-3, 208), false);
  assert.equal(swipe(-3, 500), true);
});
