import test from 'node:test';
import assert from 'node:assert/strict';
import { indexAt } from '../js/slide.js';

const rects = [{ left: 0, right: 90 }, { left: 100, right: 190 }, { left: 200, right: 290 }];

test('indexAt returns the item the finger is over', () => {
  assert.equal(indexAt(rects, 10), 0);
  assert.equal(indexAt(rects, 150), 1);
  assert.equal(indexAt(rects, 289), 2);
});

test('indexAt picks the nearer item when the finger is in a gap', () => {
  assert.equal(indexAt(rects, 94), 0);
  assert.equal(indexAt(rects, 96), 1);
});

test('indexAt clamps to the first or last item when the finger leaves the row', () => {
  assert.equal(indexAt(rects, -80), 0);
  assert.equal(indexAt(rects, 900), 2);
});

test('indexAt returns -1 with nothing to slide over', () => {
  assert.equal(indexAt([], 5), -1);
});
