import test from 'node:test';
import assert from 'node:assert/strict';
import { merge } from './merge.mjs';

test('merges overlapping negative intervals', () => {
  assert.deepEqual(merge([[-4, -1], [-9, -6], [-7, -3]]), [[-9, -1]]);
});

test('merges duplicate intervals', () => {
  assert.deepEqual(merge([[1, 3], [5, 7], [1, 3], [5, 7]]), [[1, 3], [5, 7]]);
});

test('handles zero-length intervals', () => {
  assert.deepEqual(merge([[4, 4], [1, 1], [1, 3], [3, 3]]), [[1, 3], [4, 4]]);
});
