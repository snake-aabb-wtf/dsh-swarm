import test from 'node:test';
import assert from 'node:assert/strict';
import { clamp } from './clamp.mjs';

test('clamps values below zero to zero', () => {
  assert.equal(clamp(-2), 0);
});

test('preserves values within the range', () => {
  assert.equal(clamp(5), 5);
});

test('clamps values above ten to ten', () => {
  assert.equal(clamp(15), 10);
});
