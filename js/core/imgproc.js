// Core image processing for invoice text removal. Pure JS, no DOM.
// Works on {w,h,data:Uint8ClampedArray RGBA}.

export function toGray(rgba, w, h) {
  const g = new Uint8Array(w * h);
  for (let i = 0, j = 0; i < g.length; i++, j += 4) {
    g[i] = (rgba[j] * 0.299 + rgba[j + 1] * 0.587 + rgba[j + 2] * 0.114) | 0;
  }
  return g;
}

function integral(g, w, h) {
  const W = w + 1;
  const S = new Float64Array(W * (h + 1));
  const S2 = new Float64Array(W * (h + 1));
  for (let y = 0; y < h; y++) {
    let rs = 0, rs2 = 0;
    for (let x = 0; x < w; x++) {
      const v = g[y * w + x];
      rs += v; rs2 += v * v;
      S[(y + 1) * W + x + 1] = S[y * W + x + 1] + rs;
      S2[(y + 1) * W + x + 1] = S2[y * W + x + 1] + rs2;
    }
  }
  return { S, S2, W };
}

function rectSum(S, W, x0, y0, x1, y1) {
  return S[(y1 + 1) * W + x1 + 1] - S[y0 * W + x1 + 1] - S[(y1 + 1) * W + x0] + S[y0 * W + x0];
}

// Sauvola local binarization: returns 1 for ink (dark) pixels.
export function sauvola(g, w, h, win = 31, k = 0.2, invert = false) {
  const { S, S2, W } = integral(g, w, h);
  const r = win >> 1;
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - r), y1 = Math.min(h - 1, y + r);
    for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - r), x1 = Math.min(w - 1, x + r);
      const area = (x1 - x0 + 1) * (y1 - y0 + 1);
      const s = rectSum(S, W, x0, y0, x1, y1);
      const s2 = rectSum(S2, W, x0, y0, x1, y1);
      const mean = s / area;
      let varr = s2 / area - mean * mean;
      if (varr < 0) varr = 0;
      const std = Math.sqrt(varr);
      const t = mean * (1 + k * (std / 128 - 1));
      out[y * w + x] = invert ? (g[y * w + x] > t ? 1 : 0) : (g[y * w + x] < t ? 1 : 0);
    }
  }
  return out;
}

export function dilate(m, w, h, r) {
  if (r <= 0) return m.slice();
  const tmp = new Uint8Array(w * h), out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    let acc = 0;
    for (let x = -r; x < w; x++) {
      const xa = x + r, xd = x - r - 1;
      if (xa >= 0 && xa < w) acc += m[y * w + xa];
      if (xd >= 0 && xd < w) acc -= m[y * w + xd];
      if (x >= 0) tmp[y * w + x] = acc > 0 ? 1 : 0;
    }
  }
  for (let x = 0; x < w; x++) {
    let acc = 0;
    for (let y = -r; y < h; y++) {
      const ya = y + r, yd = y - r - 1;
      if (ya >= 0 && ya < h) acc += tmp[ya * w + x];
      if (yd >= 0 && yd < h) acc -= tmp[yd * w + x];
      if (y >= 0) out[y * w + x] = acc > 0 ? 1 : 0;
    }
  }
  return out;
}

export function erode(m, w, h, r) {
  const inv = new Uint8Array(w * h);
  for (let i = 0; i < m.length; i++) inv[i] = m[i] ? 0 : 1;
  const d = dilate(inv, w, h, r);
  for (let i = 0; i < d.length; i++) d[i] = d[i] ? 0 : 1;
  return d;
}

// Find long straight runs (table rules, underlines). Returns mask of those pixels.
export function detectRules(ink, w, h, minLen) {
  const rules = new Uint8Array(w * h);
  // horizontal
  for (let y = 0; y < h; y++) {
    let x = 0;
    while (x < w) {
      if (!ink[y * w + x]) { x++; continue; }
      let e = x;
      while (e + 1 < w && ink[y * w + e + 1]) e++;
      const len = e - x + 1;
      if (len >= minLen) {
        // thickness check: keep only thin bands (<= 8 rows mostly ink)
        let thick = 0;
        for (let yy = y; yy < Math.min(h, y + 12); yy++) {
          let c = 0;
          for (let xx = x; xx <= e; xx++) if (ink[yy * w + xx]) c++;
          if (c > len * 0.7) thick++; else break;
        }
        if (thick <= 8) for (let xx = x; xx <= e; xx++) rules[y * w + xx] = 1;
      }
      x = e + 1;
    }
  }
  // vertical
  for (let x = 0; x < w; x++) {
    let y = 0;
    while (y < h) {
      if (!ink[y * w + x]) { y++; continue; }
      let e = y;
      while (e + 1 < h && ink[(e + 1) * w + x]) e++;
      const len = e - y + 1;
      if (len >= minLen) {
        let thick = 0;
        for (let xx = x; xx < Math.min(w, x + 12); xx++) {
          let c = 0;
          for (let yy = y; yy <= e; yy++) if (ink[yy * w + xx]) c++;
          if (c > len * 0.7) thick++; else break;
        }
        if (thick <= 8) for (let yy = y; yy <= e; yy++) rules[yy * w + x] = 1;
      }
      y = e + 1;
    }
  }
  return rules;
}

// Connected components (4-neighbour) over a binary mask.
export function components(m, w, h, minArea = 4) {
  const lab = new Int32Array(w * h).fill(-1);
  const comps = [];
  const stack = new Int32Array(w * h);
  for (let i = 0; i < m.length; i++) {
    if (!m[i] || lab[i] !== -1) continue;
    const id = comps.length;
    let sp = 0;
    stack[sp++] = i;
    lab[i] = id;
    let minX = w, minY = h, maxX = 0, maxY = 0, area = 0;
    while (sp) {
      const p = stack[--sp];
      const y = (p / w) | 0, x = p - y * w;
      area++;
      if (x < minX) minX = x; if (x > maxX) maxX = x;
      if (y < minY) minY = y; if (y > maxY) maxY = y;
      if (x > 0 && m[p - 1] && lab[p - 1] === -1) { lab[p - 1] = id; stack[sp++] = p - 1; }
      if (x + 1 < w && m[p + 1] && lab[p + 1] === -1) { lab[p + 1] = id; stack[sp++] = p + 1; }
      if (y > 0 && m[p - w] && lab[p - w] === -1) { lab[p - w] = id; stack[sp++] = p - w; }
      if (y + 1 < h && m[p + w] && lab[p + w] === -1) { lab[p + w] = id; stack[sp++] = p + w; }
    }
    comps.push({ id, minX, minY, maxX, maxY, area });
  }
  return { lab, comps: comps.filter(c => c.area >= minArea) };
}

function overlapV(a, b) {
  const t = Math.max(a.minY, b.minY), bo = Math.min(a.maxY, b.maxY);
  return Math.max(0, bo - t + 1);
}

// Merge glyph boxes into text lines.
function groupLines(boxes, w, text, refH) {
  const sorted = boxes.slice().sort((a, b) => (a.minY - b.minY) || (a.minX - b.minX));
  const lines = [];
  for (const b of sorted) {
    const bh = b.maxY - b.minY + 1;
    let best = null, bestScore = Infinity;
    for (const L of lines) {
      const ov = overlapV(L, b);
      const lh = L.maxY - L.minY + 1;
      if (ov < 0.3 * Math.min(bh, lh)) continue;
      const gap = b.minX > L.maxX ? b.minX - L.maxX : (L.minX > b.maxX ? L.minX - b.maxX : 0);
      if (gap > Math.max(2.6 * Math.max(bh, lh), 30)) continue;
      const score = gap + Math.abs((b.minY + b.maxY) / 2 - (L.minY + L.maxY) / 2);
      if (score < bestScore) { bestScore = score; best = L; }
    }
    if (best) {
      best.minX = Math.min(best.minX, b.minX); best.maxX = Math.max(best.maxX, b.maxX);
      best.minY = Math.min(best.minY, b.minY); best.maxY = Math.max(best.maxY, b.maxY);
      best.area += b.area; best.n++;
    } else {
      lines.push({ minX: b.minX, maxX: b.maxX, minY: b.minY, maxY: b.maxY, area: b.area, n: 1 });
    }
  }
  // second pass: join fragments on the same baseline
  let merged = true;
  while (merged) {
    merged = false;
    for (let i = 0; i < lines.length; i++) {
      for (let j = i + 1; j < lines.length; j++) {
        const a = lines[i], b = lines[j];
        const ov = overlapV(a, b);
        const ha = a.maxY - a.minY + 1, hb = b.maxY - b.minY + 1;
        if (ov < 0.35 * Math.min(ha, hb)) continue;
        const gap = b.minX > a.maxX ? b.minX - a.maxX : (a.minX > b.maxX ? a.minX - b.maxX : 0);
        if (gap > 1.6 * Math.max(ha, hb)) continue;
        const cya = (a.minY + a.maxY) / 2, cyb = (b.minY + b.maxY) / 2;
        if (Math.abs(cya - cyb) > 0.45 * Math.max(ha, hb)) continue;
        a.minX = Math.min(a.minX, b.minX); a.maxX = Math.max(a.maxX, b.maxX);
        a.minY = Math.min(a.minY, b.minY); a.maxY = Math.max(a.maxY, b.maxY);
        a.area += b.area; a.n += b.n;
        lines.splice(j, 1);
        merged = true;
        break;
      }
      if (merged) break;
    }
  }
  // split boxes that chain several lines together (cursive / dense pages)
  if (lines.length) {
    const hs = lines.map(L => L.maxY - L.minY + 1).sort((a, b) => a - b);
    const medH = Math.max(6, Math.min(hs[hs.length >> 1] || 10, (refH || 10) * 2.2));
    const split = [];
    for (const L of lines) {
      const H = L.maxY - L.minY + 1;
      if (H < medH * 1.9) { split.push(L); continue; }
      const prof = new Int32Array(H);
      for (let y = L.minY; y <= L.maxY; y++) {
        let c = 0;
        for (let x = L.minX; x <= L.maxX; x++) if (text[y * w + x]) c++;
        prof[y - L.minY] = c;
      }
      let mx = 0; for (const v of prof) if (v > mx) mx = v;
      const th = Math.max(1, mx * 0.05);
      let start = -1;
      for (let i = 0; i <= H; i++) {
        const on = i < H && prof[i] > th;
        if (on && start < 0) start = i;
        if (!on && start >= 0) {
          if (i - start >= Math.max(4, medH * 0.35)) {
            split.push({ minX: L.minX, maxX: L.maxX, minY: L.minY + start, maxY: L.minY + i - 1, area: L.area, n: L.n });
          }
          start = -1;
        }
      }
    }
    lines.length = 0;
    lines.push(...split);
  }
  // split lines that grew too wide (two columns merged)
  const out = [];
  const maxW = w * 0.62;
  for (const L of lines) {
    if (L.maxX - L.minX + 1 > maxW) {
      const mid = (L.minX + L.maxX) >> 1;
      out.push({ ...L, maxX: mid }, { ...L, minX: mid + 1 });
    } else out.push(L);
  }
  return out;
}

// Detect text: returns { mask (ink-only, 1=text), boxes, rules }
// Is the text darker than its background, or lighter? Sample the image and
// look at which side of the brightness distribution the ink sits on.
export function inkPolarity(gray, w, h) {
  const step = Math.max(1, Math.round(Math.sqrt((w * h) / 20000)));
  const vals = [];
  for (let y = 0; y < h; y += step) for (let x = 0; x < w; x += step) vals.push(gray[y * w + x]);
  vals.sort((a, b) => a - b);
  const med = vals[vals.length >> 1] || 0;
  const p10 = vals[Math.floor(vals.length * 0.1)] || 0;
  const p90 = vals[Math.floor(vals.length * 0.9)] || 0;
  return { median: med, p10, p90, lightText: med < 118 };
}

export function detectText(rgba, w, h, opts = {}) {
  const win = opts.win || Math.max(15, Math.round(Math.min(w, h) / 60) * 2 + 1);
  const k = opts.k ?? 0.18;
  const g = toGray(rgba, w, h);
  const pol = inkPolarity(g, w, h);
  const invert = opts.invert ?? pol.lightText;
  // ink is not always darker than paper: run the threshold on every colour
  // channel as well as on brightness, and keep pixels most channels agree on
  const chans = [g];
  for (let c = 0; c < 3; c++) {
    const plane = new Uint8Array(w * h);
    for (let i = 0; i < w * h; i++) plane[i] = rgba[i * 4 + c];
    chans.push(plane);
  }
  const need = opts.vote ?? 2;
  // build both polarities and let the picture decide which one looks like text
  const build = (inv) => {
    const votes = new Uint8Array(w * h);
    for (const plane of chans) {
      const m = sauvola(plane, w, h, win, k, inv);
      for (let i = 0; i < votes.length; i++) votes[i] += m[i];
    }
    const out = new Uint8Array(w * h);
    let cov = 0;
    for (let i = 0; i < votes.length; i++) { if (votes[i] >= need) { out[i] = 1; cov++; } }
    return { mask: out, coverage: cov / (w * h) };
  };
  const dark = build(false), light = build(true);
  const sane = (c) => c > 0.004 && c < 0.35;
  let ink;
  if (sane(dark.coverage) && sane(light.coverage)) {
    ink = dark.coverage <= light.coverage ? dark.mask : light.mask;
  } else if (sane(dark.coverage)) {
    ink = dark.mask;
  } else if (sane(light.coverage)) {
    ink = light.mask;
  } else {
    ink = dark.coverage <= light.coverage ? dark.mask : light.mask;
  }
  const rules = detectRules(ink, w, h, Math.max(30, Math.round(w * 0.06)));
  const rulesD = dilate(rules, w, h, 1);
  const text = new Uint8Array(w * h);
  for (let i = 0; i < text.length; i++) text[i] = ink[i] && !rulesD[i] ? 1 : 0;
  const { comps } = components(text, w, h, 5);
  const glyphs = comps.filter(c => {
    const bh = c.maxY - c.minY + 1, bw = c.maxX - c.minX + 1;
    if (bh < 4 || bw < 1) return false;
    if (bh > h * 0.3) return false;
    if (c.area > w * h * 0.02) return false;
    return true;
  });
  const gh = glyphs.map(g => g.maxY - g.minY + 1).sort((a, b) => a - b);
  const refH = gh.length ? gh[gh.length >> 1] : 10;
  const lines = groupLines(glyphs, w, text, refH).filter(L => {
    const bh = L.maxY - L.minY + 1, bw = L.maxX - L.minX + 1;
    if (bh < 5 || bw < 6) return false;
    if (bh > h * 0.32) return false;
    return L.area >= Math.max(8, bh * 0.6);
  });
  // refine boxes: shrink to actual ink columns/rows inside the line
  const boxes = lines.map(L => {
    let minX = L.maxX, maxX = L.minX, minY = L.maxY, maxY = L.minY, area = 0;
    for (let y = L.minY; y <= L.maxY; y++) {
      for (let x = L.minX; x <= L.maxX; x++) {
        if (text[y * w + x]) {
          area++;
          if (x < minX) minX = x; if (x > maxX) maxX = x;
          if (y < minY) minY = y; if (y > maxY) maxY = y;
        }
      }
    }
    if (area === 0) return null;
    return { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1, area };
  }).filter(Boolean);
  boxes.sort((a, b) => (a.y - b.y) || (a.x - b.x));
  // words straight from the glyphs: tight boxes that hug the text, so a tap
  // picks exactly the word under the finger
  const words = [];
  for (const L of lines) {
    const lh = L.maxY - L.minY + 1;
    const inLine = glyphs.filter(g => {
      const cy = (g.minY + g.maxY) / 2;
      return cy >= L.minY && cy <= L.maxY;
    });
    inLine.sort((a, b) => a.minX - b.minX);
    // a real word gap, measured from the letters themselves, not the line box
    const gh2 = inLine.map(g => g.maxY - g.minY + 1).sort((a, b) => a - b);
    const medG = gh2.length ? gh2[gh2.length >> 1] : lh;
    const gap = Math.max(4, Math.round(medG * 0.45));
    let cur = null;
    for (const g of inLine) {
      if (cur && g.minX - cur.maxX <= gap) {
        cur.maxX = Math.max(cur.maxX, g.maxX);
        cur.minY = Math.min(cur.minY, g.minY);
        cur.maxY = Math.max(cur.maxY, g.maxY);
      } else {
        if (cur) words.push(cur);
        cur = { minX: g.minX, maxX: g.maxX, minY: g.minY, maxY: g.maxY };
      }
    }
    if (cur) words.push(cur);
  }
  const wordBoxes = [];
  for (const w of words) {
    const h = w.maxY - w.minY + 1;
    let x0 = w.minX;
    const maxW = Math.max(12, h * 3);
    while (w.maxX - x0 + 1 > maxW) {
      wordBoxes.push({ x: x0, y: w.minY, w: maxW, h });
      x0 += maxW;
    }
    wordBoxes.push({ x: x0, y: w.minY, w: w.maxX - x0 + 1, h });
  }
  let wordBoxes2 = wordBoxes.filter(b => b.w >= 4 && b.h >= 5);
  // Arabic dots and hamza sit beside their word as tiny separate blobs: fold
  // them into the nearest real word so a tap target is a word, not a dot
  const lineH = (() => {
    const hs = wordBoxes2.map(b => b.h).sort((a, b) => a - b);
    return hs.length ? hs[hs.length >> 1] : 12;
  })();
  const big = wordBoxes2.filter(b => b.w >= lineH * 0.35 || b.h >= lineH * 0.7);
  const tiny = wordBoxes2.filter(b => !(b.w >= lineH * 0.35 || b.h >= lineH * 0.7));
  for (const t of tiny) {
    let best = null, bestD = Infinity;
    for (const b of big) {
      const dy = Math.abs((t.y + t.h / 2) - (b.y + b.h / 2));
      const dx = Math.max(b.x - (t.x + t.w), 0, t.x - (b.x + b.w));
      if (dy > lineH * 1.2 || dx > lineH * 0.9) continue;
      const d = dx + dy;
      if (d < bestD) { bestD = d; best = b; }
    }
    if (best) {
      const x0 = Math.min(best.x, t.x), y0 = Math.min(best.y, t.y);
      const x1 = Math.max(best.x + best.w, t.x + t.w), y1 = Math.max(best.y + best.h, t.y + t.h);
      best.x = x0; best.y = y0; best.w = x1 - x0; best.h = y1 - y0;
    }
  }
  wordBoxes2 = big;

  return { mask: text, ink, rules, boxes, words: wordBoxes2, gray: g };
}

// Median ink colour for a box (sampled from the original image).
export function boxInkColor(rgba, w, mask, box) {
  const rs = [], gs = [], bs = [];
  for (let y = box.y; y < box.y + box.h; y++) {
    for (let x = box.x; x < box.x + box.w; x++) {
      if (mask[y * w + x]) {
        const j = (y * w + x) * 4;
        rs.push(rgba[j]); gs.push(rgba[j + 1]); bs.push(rgba[j + 2]);
      }
    }
  }
  if (!rs.length) return [40, 40, 40];
  const med = a => { a.sort((p, q) => p - q); return a[a.length >> 1]; };
  return [med(rs), med(gs), med(bs)];
}
