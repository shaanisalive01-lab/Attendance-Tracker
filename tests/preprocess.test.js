import test from 'node:test';
import assert from 'node:assert/strict';
import { toGray, autoContrast, otsu, estimateSkew } from '../js/preprocess.js';

test('toGray uses luminance weights', () => {
  const g = toGray(new Uint8ClampedArray([255, 0, 0, 255, 0, 255, 0, 255, 255, 255, 255, 255]));
  assert.deepEqual([...g], [76, 150, 255]);
});

test('autoContrast stretches a washed-out image', () => {
  const g = new Uint8ClampedArray(1000);
  for (let i = 0; i < 1000; i++) g[i] = i % 2 ? 120 : 180; // narrow range
  const out = autoContrast(g);
  assert.ok(Math.min(...out) <= 5 && Math.max(...out) >= 250);
});

test('otsu separates dark text from light paper', () => {
  const g = new Uint8ClampedArray(1000).fill(220);
  for (let i = 0; i < 200; i++) g[i] = 30;
  const t = otsu(g);
  assert.ok(t >= 30 && t < 220);
});

function tiltedLines(deg, w = 600, h = 400) {
  const g = new Uint8ClampedArray(w * h).fill(255);
  const k = Math.tan((deg * Math.PI) / 180);
  for (let y0 = 40; y0 < h - 40; y0 += 30) {
    for (let x = 20; x < w - 20; x++) {
      const y = Math.round(y0 + (x - w / 2) * k);
      for (let t = 0; t < 3; t++) if (y + t >= 0 && y + t < h) g[(y + t) * w + x] = 0;
    }
  }
  return { g, w, h };
}

test('estimateSkew recovers a small tilt in both directions', () => {
  for (const deg of [3, -2.5, 5]) {
    const { g, w, h } = tiltedLines(deg);
    const est = estimateSkew(g, w, h);
    assert.ok(Math.abs(est - deg) <= 0.75, `expected ~${deg}, got ${est}`);
  }
});

test('estimateSkew returns 0 for straight text and for blank pages', () => {
  const { g, w, h } = tiltedLines(0);
  assert.equal(estimateSkew(g, w, h), 0);
  assert.equal(estimateSkew(new Uint8ClampedArray(100 * 100).fill(255), 100, 100), 0);
});
