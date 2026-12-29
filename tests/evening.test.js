import test from 'node:test';
import assert from 'node:assert/strict';
import { darknessAt, stepAfter } from '../src/js/evening.js';

test('вечір біля ватри: кожне поліно — наступний крок, далі лиса нічого немає', () => {
  assert.deepEqual([0, 1, 2, 3, 4, 9].map((logs) => stepAfter(logs, false)), [0, 1, 2, 3, 4, 4]);
  assert.deepEqual([0, 1, 2, 9].map((logs) => stepAfter(logs, true)), [0, 3, 4, 4]);
});

test('вечір біля ватри: у світлій темі темнішає поступово, у нічній завжди ніч', () => {
  assert.deepEqual([0, 1, 2, 4].map((step) => darknessAt(step, false)), [0, 0.25, 1, 1]);
  assert.equal(darknessAt(0, true), 1);
});
