// Text-removal engine v1: structure-aware directional fill + seam smoothing +
// table-rule repair + paper grain re-synthesis. Pure JS (no DOM).
import { detectRules, dilate, toGray, sauvola } from './imgproc.js';

function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Average colour of up to n pixels ending at index i (dir = -1 left, +1 right)
function sampleRun(src, base, stride, i, dir, n, mask) {
  let r = 0, g = 0, b = 0, c = 0;
  for (let k = 1; k <= n; k++) {
    const p = i + dir * k;
    if (p < 0) break;
    const o = base + p * stride;
    if (mask[p]) break;
    r += src[o]; g += src[o + 1]; b += src[o + 2]; c++;
  }
  if (!c) return null;
  return [r / c, g / c, b / c, c];
}

// Step 1: directional (horizontal + vertical) interpolation over masked pixels.
function directionalFill(src, dst, w, h, mask, maxGap) {
  const resolved = new Uint8Array(w * h);
  const W4 = w * 4;
  for (let y = 0; y < h; y++) {
    const rowBase = y * W4;
    let x = 0;
    while (x < w) {
      if (!mask[y * w + x]) { x++; continue; }
      let e = x;
      while (e + 1 < w && mask[y * w + e + 1]) e++;
      const left = x > 0 ? sampleRunRow(src, rowBase, w, mask, x - 1, -1, 3) : null;
      const right = e + 1 < w ? sampleRunRow(src, rowBase, w, mask, e + 1, +1, 3) : null;
      const span = e - x + 1;
      if (left && right && span <= maxGap) {
        for (let i = x; i <= e; i++) {
          const t = (i - x + 1) / (span + 1);
          const o = rowBase + i * 4;
          dst[o] = left[0] + (right[0] - left[0]) * t;
          dst[o + 1] = left[1] + (right[1] - left[1]) * t;
          dst[o + 2] = left[2] + (right[2] - left[2]) * t;
          resolved[y * w + i] = 1;
        }
      }
      x = e + 1;
    }
  }
  // vertical
  for (let x = 0; x < w; x++) {
    let y = 0;
    while (y < h) {
      if (!mask[y * w + x]) { y++; continue; }
      let e = y;
      while (e + 1 < h && mask[(e + 1) * w + x]) e++;
      const top = y > 0 ? sampleRunCol(src, w, mask, x, y - 1, -1, 3) : null;
      const bot = e + 1 < h ? sampleRunCol(src, w, mask, x, e + 1, +1, 3) : null;
      const span = e - y + 1;
      if (top && bot && span <= maxGap) {
        for (let j = y; j <= e; j++) {
          const t = (j - y + 1) / (span + 1);
          const o = (j * w + x) * 4;
          const r = top[0] + (bot[0] - top[0]) * t;
          const g = top[1] + (bot[1] - top[1]) * t;
          const b = top[2] + (bot[2] - top[2]) * t;
          if (resolved[j * w + x]) {
            // combine: prefer the direction whose two ends agree (structure continuity)
            const dH = Math.abs(dst[o] - r) + Math.abs(dst[o + 1] - g) + Math.abs(dst[o + 2] - b);
            const dV = Math.abs(top[0] - bot[0]) + Math.abs(top[1] - bot[1]) + Math.abs(top[2] - bot[2]);
            const wV = 1 / (1 + dV * dV * 0.02);
            const wH = 1 / (1 + dH * dH * 0.002);
            const a = wV / (wV + wH);
            dst[o] = dst[o] * (1 - a) + r * a;
            dst[o + 1] = dst[o + 1] * (1 - a) + g * a;
            dst[o + 2] = dst[o + 2] * (1 - a) + b * a;
          } else {
            dst[o] = r; dst[o + 1] = g; dst[o + 2] = b;
            resolved[j * w + x] = 1;
          }
        }
      }
      y = e + 1;
    }
  }
  return resolved;
}

function sampleRunRow(src, rowBase, w, mask, start, dir, n) {
  let r = 0, g = 0, b = 0, c = 0;
  let x = start;
  while (c < n && x >= 0 && x < w && !mask[x]) {
    const o = rowBase + x * 4;
    r += src[o]; g += src[o + 1]; b += src[o + 2]; c++; x += dir;
  }
  return c ? [r / c, g / c, b / c] : null;
}

function sampleRunCol(src, w, mask, x, start, dir, n) {
  let r = 0, g = 0, b = 0, c = 0;
  let y = start;
  const h = mask.length / w;
  while (c < n && y >= 0 && y < h && !mask[y * w + x]) {
    const o = (y * w + x) * 4;
    r += src[o]; g += src[o + 1]; b += src[o + 2]; c++; y += dir;
  }
  return c ? [r / c, g / c, b / c] : null;
}

// Step 2: fill anything still unresolved by iterative neighbour averaging.
function floodFill(src, dst, w, h, mask, resolved) {
  let remaining = 0;
  for (let i = 0; i < mask.length; i++) if (mask[i] && !resolved[i]) remaining++;
  let guard = 0;
  while (remaining > 0 && guard++ < 4000) {
    const newly = [];
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        if (!mask[i] || resolved[i]) continue;
        let r = 0, g = 0, b = 0, c = 0;
        for (let dy = -1; dy <= 1; dy++) {
          const yy = y + dy; if (yy < 0 || yy >= h) continue;
          for (let dx = -1; dx <= 1; dx++) {
            const xx = x + dx; if (xx < 0 || xx >= w || (!dx && !dy)) continue;
            const j = yy * w + xx;
            if (mask[j] && !resolved[j]) continue;
            const o = j * 4;
            r += dst[o]; g += dst[o + 1]; b += dst[o + 2]; c++;
          }
        }
        if (c) newly.push([i, r / c, g / c, b / c]);
      }
    }
    if (!newly.length) break;
    for (const [i, r, g, b] of newly) {
      const o = i * 4;
      dst[o] = r; dst[o + 1] = g; dst[o + 2] = b;
      resolved[i] = 1; remaining--;
    }
  }
}

// Step 3: light smoothing inside the mask to kill seams (keeps strong structure).
function smoothMasked(dst, w, h, mask, iters, strength) {
  const W4 = w * 4;
  const tmp = new Float32Array(dst.length);
  for (let it = 0; it < iters; it++) {
    tmp.set(dst);
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        const i = y * w + x;
        if (!mask[i]) continue;
        const o = i * 4;
        let r = 0, g = 0, b = 0;
        const nb = [o - 4, o + 4, o - W4, o + W4];
        for (const n of nb) { r += tmp[n]; g += tmp[n + 1]; b += tmp[n + 2]; }
        r /= 4; g /= 4; b /= 4;
        const d = Math.abs(tmp[o] - r) + Math.abs(tmp[o + 1] - g) + Math.abs(tmp[o + 2] - b);
        const a = strength * (d > 40 ? 0.35 : 1); // keep strong edges (rules) crisp
        dst[o] = tmp[o] * (1 - a) + r * a;
        dst[o + 1] = tmp[o + 1] * (1 - a) + g * a;
        dst[o + 2] = tmp[o + 2] * (1 - a) + b * a;
      }
    }
  }
}

// Step 4: re-draw table rules / underlines that were covered by a wide mask.
function repairRules(src, dst, w, h, mask, rules, reach) {
  const W4 = w * 4;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (!mask[i] || rules[i]) continue;
      // horizontal continuation: rule pixels on both sides within reach
      let l = -1, r = -1;
      for (let k = 1; k <= reach; k++) {
        const xx = x - k; if (xx < 0) break;
        if (!mask[y * w + xx]) { if (rules[y * w + xx]) l = xx; break; }
      }
      for (let k = 1; k <= reach; k++) {
        const xx = x + k; if (xx >= w) break;
        if (!mask[y * w + xx]) { if (rules[y * w + xx]) r = xx; break; }
      }
      if (l >= 0 && r >= 0) {
        const o = i * 4, a = (l * 4) + y * W4, b = (r * 4) + y * W4;
        dst[o] = (src[a] + src[b]) / 2;
        dst[o + 1] = (src[a + 1] + src[b + 1]) / 2;
        dst[o + 2] = (src[a + 2] + src[b + 2]) / 2;
        continue;
      }
      let t = -1, bo = -1;
      for (let k = 1; k <= reach; k++) {
        const yy = y - k; if (yy < 0) break;
        if (!mask[yy * w + x]) { if (rules[yy * w + x]) t = yy; break; }
      }
      for (let k = 1; k <= reach; k++) {
        const yy = y + k; if (yy >= h) break;
        if (!mask[yy * w + x]) { if (rules[yy * w + x]) bo = yy; break; }
      }
      if (t >= 0 && bo >= 0) {
        const o = i * 4, a = (t * w + x) * 4, b = (bo * w + x) * 4;
        dst[o] = (src[a] + src[b]) / 2;
        dst[o + 1] = (src[a + 1] + src[b + 1]) / 2;
        dst[o + 2] = (src[a + 2] + src[b + 2]) / 2;
      }
    }
  }
}

// Step 5: put paper grain back so the patch doesn't look airbrushed.
function addGrain(src, dst, w, h, mask, seed = 7) {
  const rand = mulberry32(seed);
  // estimate noise from a band around the mask
  let sum = 0, n = 0;
  const band = dilate(mask, w, h, 3);
  const g = toGray(src, w, h);
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      if (band[i] || mask[i]) continue;
      const v = g[i] - (g[i - 1] + g[i + 1] + g[i - w] + g[i + w]) / 4;
      sum += Math.abs(v); n++;
    }
  }
  const sigma = n ? Math.min(9, Math.max(1.2, (sum / n) * 0.9)) : 2;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (!mask[i]) continue;
      const nz = (rand() + rand() + rand() - 1.5) * sigma * 1.1;
      const o = i * 4;
      dst[o] = Math.max(0, Math.min(255, dst[o] + nz));
      dst[o + 1] = Math.max(0, Math.min(255, dst[o + 1] + nz));
      dst[o + 2] = Math.max(0, Math.min(255, dst[o + 2] + nz));
    }
  }
}

// Step 6: after filling, catch faint leftovers (light ink, halo) and fill again.
function residualMask(dst, w, h, mask, t) {
  const g = toGray(dst, w, h);
  const W = w + 1;
  const S = new Float64Array(W * (h + 1));
  for (let y = 0; y < h; y++) {
    let rs = 0;
    for (let x = 0; x < w; x++) { rs += g[y * w + x]; S[(y + 1) * W + x + 1] = S[y * W + x + 1] + rs; }
  }
  const r = 14, extra = new Uint8Array(w * h);
  let count = 0;
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - r), y1 = Math.min(h - 1, y + r);
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (!mask[i]) continue;
      const x0 = Math.max(0, x - r), x1 = Math.min(w - 1, x + r);
      const area = (x1 - x0 + 1) * (y1 - y0 + 1);
      const sum = S[(y1 + 1) * W + x1 + 1] - S[y0 * W + x1 + 1] - S[(y1 + 1) * W + x0] + S[y0 * W + x0];
      const bg = sum / area;
      if (g[i] < bg - t) { extra[i] = 1; count++; }
    }
  }
  return { extra, count };
}

// Public API: image {w,h,data} + mask (Uint8Array, 1 = remove) -> new RGBA data
export function removeText(img, mask, opts = {}) {
  const { w, h, data: src } = img;
  const dst = new Uint8ClampedArray(src);
  const m = new Uint8Array(w * h);
  for (let i = 0; i < m.length; i++) m[i] = mask[i] ? 1 : 0;
  if (!m.some(v => v)) return dst;
  const g = toGray(src, w, h);
  const ink = opts.ink || sauvola(g, w, h, Math.max(15, Math.round(Math.min(w, h) / 60) * 2 + 1), 0.18);
  const rules = opts.rules || detectRules(ink, w, h, Math.max(30, Math.round(w * 0.06)));
  const maxGap = opts.maxGap || Math.max(60, Math.round(Math.min(w, h) * 0.18));
  const resolved = directionalFill(src, dst, w, h, m, maxGap);
  floodFill(src, dst, w, h, m, resolved);
  smoothMasked(dst, w, h, m, opts.smoothIters ?? 2, opts.smooth ?? 0.55);
  repairRules(src, dst, w, h, m, rules, opts.ruleReach || 40);
  // ghost pass: faint ink the mask missed
  const zone = dilate(m, w, h, 3);
  for (let pass = 0; pass < (opts.ghostPasses ?? 3); pass++) {
    const { extra, count } = residualMask(dst, w, h, zone, opts.ghostT ?? 8);
    if (!count) break;
    const m2 = new Uint8Array(w * h);
    for (let i = 0; i < m2.length; i++) m2[i] = m[i] || extra[i] ? 1 : 0;
    const res2 = directionalFill(dst, dst, w, h, extra, maxGap);
    floodFill(dst, dst, w, h, extra, res2);
    smoothMasked(dst, w, h, extra, 1, 0.6);
    repairRules(src, dst, w, h, extra, rules, opts.ruleReach || 40);
    m.set(m2);
  }
  addGrain(src, dst, w, h, m, 7);
  return dst;
}
