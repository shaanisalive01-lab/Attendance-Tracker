// Image preprocessing for OCR: grayscale -> contrast stretch -> deskew. Pixel maths is pure and testable.

export function toGray(rgba) {
  const n = rgba.length / 4;
  const g = new Uint8ClampedArray(n);
  for (let i = 0; i < n; i++) g[i] = 0.299 * rgba[i * 4] + 0.587 * rgba[i * 4 + 1] + 0.114 * rgba[i * 4 + 2];
  return g;
}

/** Stretch the 2nd..98th percentile to 0..255. */
export function autoContrast(gray) {
  const hist = new Array(256).fill(0);
  for (const v of gray) hist[v]++;
  const pick = (frac) => { let acc = 0; for (let i = 0; i < 256; i++) { acc += hist[i]; if (acc >= gray.length * frac) return i; } return 255; };
  const lo = pick(0.02), hi = pick(0.98);
  if (hi - lo < 8) return Uint8ClampedArray.from(gray);
  const out = new Uint8ClampedArray(gray.length);
  for (let i = 0; i < gray.length; i++) out[i] = ((gray[i] - lo) * 255) / (hi - lo);
  return out;
}

export function otsu(gray) {
  const hist = new Array(256).fill(0);
  for (const v of gray) hist[v]++;
  const total = gray.length;
  let sum = 0;
  for (let i = 0; i < 256; i++) sum += i * hist[i];
  let wB = 0, sumB = 0, best = 0, thr = 128;
  for (let t = 0; t < 256; t++) {
    wB += hist[t];
    if (!wB) continue;
    const wF = total - wB;
    if (!wF) break;
    sumB += t * hist[t];
    const mB = sumB / wB, mF = (sum - sumB) / wF;
    const between = wB * wF * (mB - mF) ** 2;
    if (between > best) { best = between; thr = t; }
  }
  return thr;
}

/**
 * Estimate text-line tilt in degrees (positive = lines descend to the right in image coordinates)
 * using a projection-profile search over dark pixels. Returns 0 when there is no clear winner.
 */
export function estimateSkew(gray, w, h, { maxDeg = 8, step = 0.25 } = {}) {
  const thr = otsu(gray);
  const pts = [];
  const stride = Math.max(1, Math.floor(Math.max(w, h) / 700)); // sample for speed
  for (let y = 0; y < h; y += stride) for (let x = 0; x < w; x += stride) if (gray[y * w + x] <= thr) pts.push(x, y);
  if (pts.length < 200) return 0;
  const score = (deg) => {
    const a = (deg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
    const bins = new Map();
    for (let i = 0; i < pts.length; i += 2) {
      const y = Math.round((pts[i + 1] * c - pts[i] * s) / stride);
      bins.set(y, (bins.get(y) || 0) + 1);
    }
    let sq = 0;
    for (const v of bins.values()) sq += v * v;
    return sq;
  };
  const base = score(0);
  let best = 0, bestScore = base;
  for (let d = -maxDeg; d <= maxDeg + 1e-9; d += step) {
    const sc = score(d);
    if (sc > bestScore) { bestScore = sc; best = d; }
  }
  return bestScore > base * 1.03 ? Math.round(best * 100) / 100 : 0;
}

/** Browser only: returns a canvas ready for OCR. */
export function preprocessImage(source, { targetWidth = 2200 } = {}) {
  const sw = source.naturalWidth || source.width, sh = source.naturalHeight || source.height;
  const scale = Math.min(2.5, Math.max(0.5, targetWidth / sw));
  const w = Math.round(sw * scale), h = Math.round(sh * scale);
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h);
  ctx.drawImage(source, 0, 0, w, h);
  const img = ctx.getImageData(0, 0, w, h);
  const gray = autoContrast(toGray(img.data));
  const skew = estimateSkew(gray, w, h);
  for (let i = 0; i < gray.length; i++) { const v = gray[i]; img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = v; img.data[i * 4 + 3] = 255; }
  ctx.putImageData(img, 0, 0);
  if (!skew) return { canvas: c, skew: 0 };
  const out = document.createElement('canvas');
  out.width = w; out.height = h;
  const o = out.getContext('2d');
  o.fillStyle = '#fff'; o.fillRect(0, 0, w, h);
  o.translate(w / 2, h / 2);
  o.rotate((-skew * Math.PI) / 180);
  o.drawImage(c, -w / 2, -h / 2);
  return { canvas: out, skew };
}
