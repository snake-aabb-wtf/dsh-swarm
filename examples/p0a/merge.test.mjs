import test from 'node:test';
import assert from 'node:assert/strict';
import { merge } from './merge.mjs';

test('empty input yields empty output', () => {
  assert.deepEqual(merge([]), []);
});

test('sorts unsorted intervals and merges nested overlaps', () => {
  assert.deepEqual(merge([[8, 10], [2, 6], [3, 4], [1, 3], [12, 14]]), [[1, 6], [8, 10], [12, 14]]);
});

test('merges closed intervals that touch at endpoints', () => {
  assert.deepEqual(merge([[5, 7], [1, 3], [3, 5]]), [[1, 7]]);
});

test('does not mutate the input array or its intervals', () => {
  const intervals = [[5, 7], [1, 4], [3, 6]];
  const original = intervals.map(interval => [...interval]);
  const references = [...intervals];
  merge(intervals);
  assert.deepEqual(intervals, original);
  intervals.forEach((interval, index) => assert.strictEqual(interval, references[index]));
});
