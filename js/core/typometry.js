// Pixel-only typography measurement.
// No OCR, no network: everything here is computed from the ink mask that the
// detector already produced, so it runs in a phone browser.
//
// Gives: ink height, x-height, stroke width (px and /inkheight), weight class,
// ink colour, stroke contrast, component stats, a printed-vs-handwritten
// reading, and a rough suggestion among the fonts the app can actually render.

const MIN_AREA = 5;

function labelComponents(mask, w, box) {
  const x0 = box.x, y0 = box.y, x1 = box.x + box.w, y1 = box.y + box.h;
  const seen = new Uint8Array(box.w * box.h);
  const comps = [];
  const stack = [];
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      if (!mask[y * w + x]) continue;
      const li = (y - y0) * box.w + (x - x0);
      if (seen[li]) continue;
      let minX = x, maxX = x, minY = y, maxY = y, area = 0;
      stack.length = 0;
      stack.push(x, y);
      seen[li] = 1;
      while (stack.length) {
        const cy = stack.pop(), cx = stack.pop();
        area++;
        if (cx < minX) minX = cx; if (cx > maxX) maxX = cx;
        if (cy < minY) minY = cy; if (cy > maxY) maxY = cy;
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            if (!dx && !dy) continue;
            const nx = cx + dx, ny = cy + dy;
            if (nx < x0 || nx >= x1 || ny < y0 || ny >= y1) continue;
            if (!mask[ny * w + nx]) continue;
            const ni = (ny - y0) * box.w + (nx - x0);
            if (seen[ni]) continue;
            seen[ni] = 1;
            stack.push(nx, ny);
          }
        }
      }
      comps.push({ x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1, area });
    }
  }
  return comps;
}

// Chamfer distance to the nearest non-ink pixel, inside the box only.
function distanceMap(mask, w, box) {
  const bw = box.w, bh = box.h;
  const d = new Float32Array(bw * bh);
  const BIG = 1e6;
  for (let y = 0; y < bh; y++) {
    for (let x = 0; x < bw; x++) {
      d[y * bw + x] = mask[(y + box.y) * w + (x + box.x)] ? BIG : 0;
    }
  }
  for (let y = 0; y < bh; y++) {
    for (let x = 0; x < bw; x++) {
      const i = y * bw + x;
      if (!d[i]) continue;
      let m = d[i];
      if (x > 0) m = Math.min(m, d[i - 1] + 1);
      if (y > 0) {
        m = Math.min(m, d[i - bw] + 1);
        if (x > 0) m = Math.min(m, d[i - bw - 1] + 1.414);
        if (x < bw - 1) m = Math.min(m, d[i - bw + 1] + 1.414);
      }
      d[i] = m;
    }
  }
  for (let y = bh - 1; y >= 0; y--) {
    for (let x = bw - 1; x >= 0; x--) {
      const i = y * bw + x;
      if (!d[i]) continue;
      let m = d[i];
      if (x < bw - 1) m = Math.min(m, d[i + 1] + 1);
      if (y < bh - 1) {
        m = Math.min(m, d[i + bw] + 1);
        if (x < bw - 1) m = Math.min(m, d[i + bw + 1] + 1.414);
        if (x > 0) m = Math.min(m, d[i + bw - 1] + 1.414);
      }
      d[i] = m;
    }
  }
  return d;
}

function median(a) {
  if (!a.length) return 0;
  const s = a.slice().sort((p, q) => p - q);
  return s[s.length >> 1];
}
function pct(a, p) {
  if (!a.length) return 0;
  const s = a.slice().sort((x, y) => x - y);
  const i = Math.min(s.length - 1, Math.max(0, Math.round(p * (s.length - 1))));
  return s[i];
}

export function measureLine(rgba, w, mask, box) {
  const comps = labelComponents(mask, w, box);
  const ink = [];
  let minX = 1e9, maxX = -1, minY = 1e9, maxY = -1, count = 0;
  for (let y = box.y; y < box.y + box.h; y++) {
    for (let x = box.x; x < box.x + box.w; x++) {
      if (!mask[y * w + x]) continue;
      count++;
      if (x < minX) minX = x; if (x > maxX) maxX = x;
      if (y < minY) minY = y; if (y > maxY) maxY = y;
      ink.push(y * w + x);
    }
  }
  if (!count) return null;
  const inkH = maxY - minY + 1;
  const inkW = maxX - minX + 1;

  // stroke width from the distance map: 2 * a high percentile of the distance
  const d = distanceMap(mask, w, { x: minX, y: minY, w: inkW, h: inkH });
  const ds = [];
  for (let y = 0; y < inkH; y++) {
    for (let x = 0; x < inkW; x++) {
      const v = d[y * inkW + x];
      if (v > 0) ds.push(v);
    }
  }
  // a stroke of width t gives distances up to t/2, and the 80th percentile of
  // those sits near 0.4t: 2*p80 reads ~20% thin, so scale it back up
  const K = 2.5;
  const strokePx = K * pct(ds, 0.80);
  const strokeThin = K * pct(ds, 0.35);
  const strokeThick = K * pct(ds, 0.92);
  const strokeContrast = strokeThin > 0.6 ? strokeThick / strokeThin : 1;

  // component stats (letters / letter groups)
  const big = comps.filter(c => c.area >= MIN_AREA);
  const heights = big.map(c => c.h);
  const aspects = big.map(c => c.w / c.h);
  const medH = median(heights) || inkH;
  const xHeight = pct(heights, 0.55) || medH;
  const bottoms = big.map(c => c.y + c.h);
  const medBottom = median(bottoms);
  const baselineY = Math.round(medBottom);
  const onBaseline = big.length
    ? big.filter(c => Math.abs(c.y + c.h - medBottom) <= Math.max(2, medH * 0.18)).length / big.length
    : 0;
  const meanH = heights.reduce((s, v) => s + v, 0) / (heights.length || 1);
  const sdH = Math.sqrt(heights.reduce((s, v) => s + (v - meanH) * (v - meanH), 0) / (heights.length || 1));
  const heightCV = meanH > 0 ? sdH / meanH : 1;

  // ink colour: median of the darkest half of the ink pixels
  const lum = [];
  for (const idx of ink) {
    const j = idx * 4;
    lum.push([rgba[j], rgba[j + 1], rgba[j + 2], rgba[j] * 0.3 + rgba[j + 1] * 0.59 + rgba[j + 2] * 0.11]);
  }
  lum.sort((a, b) => a[3] - b[3]);
  const dark = lum.slice(0, Math.max(1, Math.round(lum.length * 0.5)));
  const color = [0, 1, 2].map(k => Math.round(median(dark.map(v => v[k]))));
  // the deepest 12% of the ink: what the printed text reads as, without the
  // anti-aliased rim that would make the colour look washed out
  const deepest = lum.slice(0, Math.max(1, Math.round(lum.length * 0.05)));
  const colorDeep = [0, 1, 2].map(k => Math.round(median(deepest.map(v => v[k]))));
  const uniformity = (() => {
    const l = lum.map(v => v[3]);
    const m = l.reduce((s, v) => s + v, 0) / l.length;
    const sd = Math.sqrt(l.reduce((s, v) => s + (v - m) * (v - m), 0) / l.length);
    return Math.max(0, 1 - sd / 80);
  })();

  const strokeToInk = strokePx / inkH;

  // printed vs handwritten: printed type has consistent component heights,
  // sits on one baseline and has even stroke contrast.
  const printedScore =
    (1 - Math.min(1, Math.max(0, (heightCV - 0.25) / 0.5))) * 0.4 +
    Math.min(1, onBaseline / 0.75) * 0.35 +
    (1 - Math.min(1, Math.max(0, (strokeContrast - 1.6) / 1.4))) * 0.25;

  return {
    box: { x: minX, y: minY, w: inkW, h: inkH },
    inkH, inkW, count,
    xHeight, medCompH: medH, baselineY, compCount: big.length,
    strokePx, strokeThin, strokeThick, strokeContrast, strokeToInk,
    weight: strokeToInk >= 0.135 ? 'bold' : (strokeToInk <= 0.065 ? 'light' : 'regular'),
    color, colorDeep, uniformity, inkDensity: count / (inkW * inkH),
    aspect: median(aspects) || 0,
    heightCV, onBaseline, printedScore,
    printed: printedScore >= 0.55,
  };
}

// --- font suggestion -------------------------------------------------------
// Profiles are built offline from the fonts the app bundles
// (tests/node/build-font-profiles.mjs). Features are text-independent, so a
// line can be compared without knowing what it says.
const FEATURES = [
  ['strokeToInk', 0.06, 0.9],
  ['strokeContrast', 1.0, 3.2],
  ['aspect', 0.3, 1.6],
  ['inkDensity', 0.15, 0.75],
  ['xHeightRatio', 0.4, 0.85],
];

export function suggestFonts(m, profiles, topK = 3) {
  if (!m || !profiles || !profiles.length) return [];
  const v = {
    strokeToInk: m.strokeToInk,
    strokeContrast: m.strokeContrast,
    aspect: m.aspect,
    inkDensity: m.inkDensity,
    xHeightRatio: m.xHeight / Math.max(1, m.inkH),
  };
  const scored = profiles.map(p => {
    let d2 = 0;
    for (const [k, lo, hi] of FEATURES) {
      const a = (v[k] - lo) / (hi - lo);
      const b = (p[k] - lo) / (hi - lo);
      d2 += (a - b) * (a - b);
    }
    return { family: p.family, dist: Math.sqrt(d2) };
  });
  scored.sort((a, b) => a.dist - b.dist);
  const best = scored[0]?.dist || 1;
  return scored.slice(0, topK).map(s => ({
    family: s.family,
    // 0..1, purely relative to the other bundled fonts
    fit: Math.max(0, Math.min(1, 1 - (s.dist - best) / 1.2)),
  }));
}
