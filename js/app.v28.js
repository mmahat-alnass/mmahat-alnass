(() => {
  var __defProp = Object.defineProperty;
  var __defProps = Object.defineProperties;
  var __getOwnPropDescs = Object.getOwnPropertyDescriptors;
  var __getOwnPropSymbols = Object.getOwnPropertySymbols;
  var __hasOwnProp = Object.prototype.hasOwnProperty;
  var __propIsEnum = Object.prototype.propertyIsEnumerable;
  var __defNormalProp = (obj, key, value) => key in obj ? __defProp(obj, key, { enumerable: true, configurable: true, writable: true, value }) : obj[key] = value;
  var __spreadValues = (a, b) => {
    for (var prop in b || (b = {}))
      if (__hasOwnProp.call(b, prop))
        __defNormalProp(a, prop, b[prop]);
    if (__getOwnPropSymbols)
      for (var prop of __getOwnPropSymbols(b)) {
        if (__propIsEnum.call(b, prop))
          __defNormalProp(a, prop, b[prop]);
      }
    return a;
  };
  var __spreadProps = (a, b) => __defProps(a, __getOwnPropDescs(b));

  // site/js/core/imgproc.js?v=12
  function toGray(rgba, w, h) {
    const g = new Uint8Array(w * h);
    for (let i = 0, j = 0; i < g.length; i++, j += 4) {
      g[i] = rgba[j] * 0.299 + rgba[j + 1] * 0.587 + rgba[j + 2] * 0.114 | 0;
    }
    return g;
  }
  function integral(g, w, h) {
    const W = w + 1;
    const S2 = new Float64Array(W * (h + 1));
    const S22 = new Float64Array(W * (h + 1));
    for (let y = 0; y < h; y++) {
      let rs = 0, rs2 = 0;
      for (let x = 0; x < w; x++) {
        const v = g[y * w + x];
        rs += v;
        rs2 += v * v;
        S2[(y + 1) * W + x + 1] = S2[y * W + x + 1] + rs;
        S22[(y + 1) * W + x + 1] = S22[y * W + x + 1] + rs2;
      }
    }
    return { S: S2, S2: S22, W };
  }
  function rectSum(S2, W, x0, y0, x1, y1) {
    return S2[(y1 + 1) * W + x1 + 1] - S2[y0 * W + x1 + 1] - S2[(y1 + 1) * W + x0] + S2[y0 * W + x0];
  }
  function sauvola(g, w, h, win = 31, k = 0.2, invert = false) {
    const { S: S2, S2: S22, W } = integral(g, w, h);
    const r = win >> 1;
    const out = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) {
      const y0 = Math.max(0, y - r), y1 = Math.min(h - 1, y + r);
      for (let x = 0; x < w; x++) {
        const x0 = Math.max(0, x - r), x1 = Math.min(w - 1, x + r);
        const area = (x1 - x0 + 1) * (y1 - y0 + 1);
        const s = rectSum(S2, W, x0, y0, x1, y1);
        const s2 = rectSum(S22, W, x0, y0, x1, y1);
        const mean = s / area;
        let varr = s2 / area - mean * mean;
        if (varr < 0) varr = 0;
        const std = Math.sqrt(varr);
        const t = mean * (1 + k * (std / 128 - 1));
        out[y * w + x] = invert ? g[y * w + x] > t ? 1 : 0 : g[y * w + x] < t ? 1 : 0;
      }
    }
    return out;
  }
  function dilate(m, w, h, r) {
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
  function detectRules(ink, w, h, minLen) {
    const rules = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) {
      let x = 0;
      while (x < w) {
        if (!ink[y * w + x]) {
          x++;
          continue;
        }
        let e = x;
        while (e + 1 < w && ink[y * w + e + 1]) e++;
        const len = e - x + 1;
        if (len >= minLen) {
          let thick = 0;
          for (let yy = y; yy < Math.min(h, y + 12); yy++) {
            let c = 0;
            for (let xx = x; xx <= e; xx++) if (ink[yy * w + xx]) c++;
            if (c > len * 0.7) thick++;
            else break;
          }
          if (thick <= 8) for (let xx = x; xx <= e; xx++) rules[y * w + xx] = 1;
        }
        x = e + 1;
      }
    }
    for (let x = 0; x < w; x++) {
      let y = 0;
      while (y < h) {
        if (!ink[y * w + x]) {
          y++;
          continue;
        }
        let e = y;
        while (e + 1 < h && ink[(e + 1) * w + x]) e++;
        const len = e - y + 1;
        if (len >= minLen) {
          let thick = 0;
          for (let xx = x; xx < Math.min(w, x + 12); xx++) {
            let c = 0;
            for (let yy = y; yy <= e; yy++) if (ink[yy * w + xx]) c++;
            if (c > len * 0.7) thick++;
            else break;
          }
          if (thick <= 8) for (let yy = y; yy <= e; yy++) rules[yy * w + x] = 1;
        }
        y = e + 1;
      }
    }
    return rules;
  }
  function components(m, w, h, minArea = 4) {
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
        const y = p / w | 0, x = p - y * w;
        area++;
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
        if (x > 0 && m[p - 1] && lab[p - 1] === -1) {
          lab[p - 1] = id;
          stack[sp++] = p - 1;
        }
        if (x + 1 < w && m[p + 1] && lab[p + 1] === -1) {
          lab[p + 1] = id;
          stack[sp++] = p + 1;
        }
        if (y > 0 && m[p - w] && lab[p - w] === -1) {
          lab[p - w] = id;
          stack[sp++] = p - w;
        }
        if (y + 1 < h && m[p + w] && lab[p + w] === -1) {
          lab[p + w] = id;
          stack[sp++] = p + w;
        }
      }
      comps.push({ id, minX, minY, maxX, maxY, area });
    }
    return { lab, comps: comps.filter((c) => c.area >= minArea) };
  }
  function overlapV(a, b) {
    const t = Math.max(a.minY, b.minY), bo = Math.min(a.maxY, b.maxY);
    return Math.max(0, bo - t + 1);
  }
  function groupLines(boxes, w, text, refH) {
    const sorted = boxes.slice().sort((a, b) => a.minY - b.minY || a.minX - b.minX);
    const lines = [];
    for (const b of sorted) {
      const bh = b.maxY - b.minY + 1;
      let best = null, bestScore = Infinity;
      for (const L of lines) {
        const ov = overlapV(L, b);
        const lh = L.maxY - L.minY + 1;
        if (ov < 0.3 * Math.min(bh, lh)) continue;
        const gap = b.minX > L.maxX ? b.minX - L.maxX : L.minX > b.maxX ? L.minX - b.maxX : 0;
        if (gap > Math.max(2.6 * Math.max(bh, lh), 30)) continue;
        const score = gap + Math.abs((b.minY + b.maxY) / 2 - (L.minY + L.maxY) / 2);
        if (score < bestScore) {
          bestScore = score;
          best = L;
        }
      }
      if (best) {
        best.minX = Math.min(best.minX, b.minX);
        best.maxX = Math.max(best.maxX, b.maxX);
        best.minY = Math.min(best.minY, b.minY);
        best.maxY = Math.max(best.maxY, b.maxY);
        best.area += b.area;
        best.n++;
      } else {
        lines.push({ minX: b.minX, maxX: b.maxX, minY: b.minY, maxY: b.maxY, area: b.area, n: 1 });
      }
    }
    let merged = true;
    while (merged) {
      merged = false;
      for (let i = 0; i < lines.length; i++) {
        for (let j = i + 1; j < lines.length; j++) {
          const a = lines[i], b = lines[j];
          const ov = overlapV(a, b);
          const ha = a.maxY - a.minY + 1, hb = b.maxY - b.minY + 1;
          if (ov < 0.35 * Math.min(ha, hb)) continue;
          const gap = b.minX > a.maxX ? b.minX - a.maxX : a.minX > b.maxX ? a.minX - b.maxX : 0;
          if (gap > 1.6 * Math.max(ha, hb)) continue;
          const cya = (a.minY + a.maxY) / 2, cyb = (b.minY + b.maxY) / 2;
          if (Math.abs(cya - cyb) > 0.45 * Math.max(ha, hb)) continue;
          a.minX = Math.min(a.minX, b.minX);
          a.maxX = Math.max(a.maxX, b.maxX);
          a.minY = Math.min(a.minY, b.minY);
          a.maxY = Math.max(a.maxY, b.maxY);
          a.area += b.area;
          a.n += b.n;
          lines.splice(j, 1);
          merged = true;
          break;
        }
        if (merged) break;
      }
    }
    if (lines.length) {
      const hs = lines.map((L) => L.maxY - L.minY + 1).sort((a, b) => a - b);
      const medH = Math.max(6, Math.min(hs[hs.length >> 1] || 10, (refH || 10) * 2.2));
      const split = [];
      for (const L of lines) {
        const H = L.maxY - L.minY + 1;
        if (H < medH * 1.9) {
          split.push(L);
          continue;
        }
        const prof = new Int32Array(H);
        for (let y = L.minY; y <= L.maxY; y++) {
          let c = 0;
          for (let x = L.minX; x <= L.maxX; x++) if (text[y * w + x]) c++;
          prof[y - L.minY] = c;
        }
        let mx = 0;
        for (const v of prof) if (v > mx) mx = v;
        const th = Math.max(1, mx * 0.05);
        let start = -1;
        for (let i = 0; i <= H; i++) {
          const on2 = i < H && prof[i] > th;
          if (on2 && start < 0) start = i;
          if (!on2 && start >= 0) {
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
    const out = [];
    const maxW = w * 0.62;
    for (const L of lines) {
      if (L.maxX - L.minX + 1 > maxW) {
        const mid = L.minX + L.maxX >> 1;
        out.push(__spreadProps(__spreadValues({}, L), { maxX: mid }), __spreadProps(__spreadValues({}, L), { minX: mid + 1 }));
      } else out.push(L);
    }
    return out;
  }
  function inkPolarity(gray, w, h) {
    const step = Math.max(1, Math.round(Math.sqrt(w * h / 2e4)));
    const vals = [];
    for (let y = 0; y < h; y += step) for (let x = 0; x < w; x += step) vals.push(gray[y * w + x]);
    vals.sort((a, b) => a - b);
    const med = vals[vals.length >> 1] || 0;
    const p10 = vals[Math.floor(vals.length * 0.1)] || 0;
    const p90 = vals[Math.floor(vals.length * 0.9)] || 0;
    return { median: med, p10, p90, lightText: med < 118 };
  }
  function detectText(rgba, w, h, opts = {}) {
    var _a, _b, _c;
    const win = opts.win || Math.max(15, Math.round(Math.min(w, h) / 60) * 2 + 1);
    const k = (_a = opts.k) != null ? _a : 0.18;
    const g = toGray(rgba, w, h);
    const pol = inkPolarity(g, w, h);
    const invert = (_b = opts.invert) != null ? _b : pol.lightText;
    const chans = [g];
    for (let c = 0; c < 3; c++) {
      const plane = new Uint8Array(w * h);
      for (let i = 0; i < w * h; i++) plane[i] = rgba[i * 4 + c];
      chans.push(plane);
    }
    const need = (_c = opts.vote) != null ? _c : 2;
    const build = (inv) => {
      const votes = new Uint8Array(w * h);
      for (const plane of chans) {
        const m = sauvola(plane, w, h, win, k, inv);
        for (let i = 0; i < votes.length; i++) votes[i] += m[i];
      }
      const out = new Uint8Array(w * h);
      let cov = 0;
      for (let i = 0; i < votes.length; i++) {
        if (votes[i] >= need) {
          out[i] = 1;
          cov++;
        }
      }
      return { mask: out, coverage: cov / (w * h) };
    };
    const dark = build(false), light = build(true);
    const sane = (c) => c > 4e-3 && c < 0.35;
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
    const glyphs = comps.filter((c) => {
      const bh = c.maxY - c.minY + 1, bw = c.maxX - c.minX + 1;
      if (bh < 4 || bw < 1) return false;
      if (bh > h * 0.3) return false;
      if (c.area > w * h * 0.02) return false;
      return true;
    });
    const gh = glyphs.map((g2) => g2.maxY - g2.minY + 1).sort((a, b) => a - b);
    const refH = gh.length ? gh[gh.length >> 1] : 10;
    const lines = groupLines(glyphs, w, text, refH).filter((L) => {
      const bh = L.maxY - L.minY + 1, bw = L.maxX - L.minX + 1;
      if (bh < 5 || bw < 6) return false;
      if (bh > h * 0.32) return false;
      return L.area >= Math.max(8, bh * 0.6);
    });
    const boxes = lines.map((L) => {
      let minX = L.maxX, maxX = L.minX, minY = L.maxY, maxY = L.minY, area = 0;
      for (let y = L.minY; y <= L.maxY; y++) {
        for (let x = L.minX; x <= L.maxX; x++) {
          if (text[y * w + x]) {
            area++;
            if (x < minX) minX = x;
            if (x > maxX) maxX = x;
            if (y < minY) minY = y;
            if (y > maxY) maxY = y;
          }
        }
      }
      if (area === 0) return null;
      return { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1, area };
    }).filter(Boolean);
    boxes.sort((a, b) => a.y - b.y || a.x - b.x);
    const words = [];
    for (const L of lines) {
      const lh = L.maxY - L.minY + 1;
      const inLine = glyphs.filter((g2) => {
        const cy = (g2.minY + g2.maxY) / 2;
        return cy >= L.minY && cy <= L.maxY;
      });
      inLine.sort((a, b) => a.minX - b.minX);
      const gh2 = inLine.map((g2) => g2.maxY - g2.minY + 1).sort((a, b) => a - b);
      const medG = gh2.length ? gh2[gh2.length >> 1] : lh;
      const gap = Math.max(4, Math.round(medG * 0.45));
      let cur = null;
      for (const g2 of inLine) {
        if (cur && g2.minX - cur.maxX <= gap) {
          cur.maxX = Math.max(cur.maxX, g2.maxX);
          cur.minY = Math.min(cur.minY, g2.minY);
          cur.maxY = Math.max(cur.maxY, g2.maxY);
        } else {
          if (cur) words.push(cur);
          cur = { minX: g2.minX, maxX: g2.maxX, minY: g2.minY, maxY: g2.maxY };
        }
      }
      if (cur) words.push(cur);
    }
    const wordBoxes = [];
    for (const w2 of words) {
      const h2 = w2.maxY - w2.minY + 1;
      let x0 = w2.minX;
      const maxW = Math.max(12, h2 * 3);
      while (w2.maxX - x0 + 1 > maxW) {
        wordBoxes.push({ x: x0, y: w2.minY, w: maxW, h: h2 });
        x0 += maxW;
      }
      wordBoxes.push({ x: x0, y: w2.minY, w: w2.maxX - x0 + 1, h: h2 });
    }
    let wordBoxes2 = wordBoxes.filter((b) => b.w >= 4 && b.h >= 5);
    const lineH = (() => {
      const hs = wordBoxes2.map((b) => b.h).sort((a, b) => a - b);
      return hs.length ? hs[hs.length >> 1] : 12;
    })();
    const big = wordBoxes2.filter((b) => b.w >= lineH * 0.35 || b.h >= lineH * 0.7);
    const tiny = wordBoxes2.filter((b) => !(b.w >= lineH * 0.35 || b.h >= lineH * 0.7));
    for (const t of tiny) {
      let best = null, bestD = Infinity;
      for (const b of big) {
        const dy = Math.abs(t.y + t.h / 2 - (b.y + b.h / 2));
        const dx = Math.max(b.x - (t.x + t.w), 0, t.x - (b.x + b.w));
        if (dy > lineH * 1.2 || dx > lineH * 0.9) continue;
        const d = dx + dy;
        if (d < bestD) {
          bestD = d;
          best = b;
        }
      }
      if (best) {
        const x0 = Math.min(best.x, t.x), y0 = Math.min(best.y, t.y);
        const x1 = Math.max(best.x + best.w, t.x + t.w), y1 = Math.max(best.y + best.h, t.y + t.h);
        best.x = x0;
        best.y = y0;
        best.w = x1 - x0;
        best.h = y1 - y0;
      }
    }
    wordBoxes2 = big;
    return { mask: text, ink, rules, boxes, words: wordBoxes2, gray: g };
  }
  function boxInkColor(rgba, w, mask, box) {
    const rs = [], gs = [], bs = [];
    for (let y = box.y; y < box.y + box.h; y++) {
      for (let x = box.x; x < box.x + box.w; x++) {
        if (mask[y * w + x]) {
          const j = (y * w + x) * 4;
          rs.push(rgba[j]);
          gs.push(rgba[j + 1]);
          bs.push(rgba[j + 2]);
        }
      }
    }
    if (!rs.length) return [40, 40, 40];
    const med = (a) => {
      a.sort((p, q) => p - q);
      return a[a.length >> 1];
    };
    return [med(rs), med(gs), med(bs)];
  }

  // site/js/core/typometry.js?v=12
  var MIN_AREA = 5;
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
          if (cx < minX) minX = cx;
          if (cx > maxX) maxX = cx;
          if (cy < minY) minY = cy;
          if (cy > maxY) maxY = cy;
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
  function measureLine(rgba, w, mask, box) {
    const comps = labelComponents(mask, w, box);
    const ink = [];
    let minX = 1e9, maxX = -1, minY = 1e9, maxY = -1, count = 0;
    for (let y = box.y; y < box.y + box.h; y++) {
      for (let x = box.x; x < box.x + box.w; x++) {
        if (!mask[y * w + x]) continue;
        count++;
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
        ink.push(y * w + x);
      }
    }
    if (!count) return null;
    const inkH = maxY - minY + 1;
    const inkW = maxX - minX + 1;
    const d = distanceMap(mask, w, { x: minX, y: minY, w: inkW, h: inkH });
    const ds = [];
    for (let y = 0; y < inkH; y++) {
      for (let x = 0; x < inkW; x++) {
        const v = d[y * inkW + x];
        if (v > 0) ds.push(v);
      }
    }
    const K = 2.5;
    const strokePx = K * pct(ds, 0.8);
    const strokeThin = K * pct(ds, 0.35);
    const strokeThick = K * pct(ds, 0.92);
    const strokeContrast = strokeThin > 0.6 ? strokeThick / strokeThin : 1;
    const big = comps.filter((c) => c.area >= MIN_AREA);
    const heights = big.map((c) => c.h);
    const aspects = big.map((c) => c.w / c.h);
    const medH = median(heights) || inkH;
    const xHeight = pct(heights, 0.55) || medH;
    const bottoms = big.map((c) => c.y + c.h);
    const medBottom = median(bottoms);
    const baselineY = Math.round(medBottom);
    const onBaseline = big.length ? big.filter((c) => Math.abs(c.y + c.h - medBottom) <= Math.max(2, medH * 0.18)).length / big.length : 0;
    const meanH = heights.reduce((s, v) => s + v, 0) / (heights.length || 1);
    const sdH = Math.sqrt(heights.reduce((s, v) => s + (v - meanH) * (v - meanH), 0) / (heights.length || 1));
    const heightCV = meanH > 0 ? sdH / meanH : 1;
    const lum = [];
    for (const idx of ink) {
      const j = idx * 4;
      lum.push([rgba[j], rgba[j + 1], rgba[j + 2], rgba[j] * 0.3 + rgba[j + 1] * 0.59 + rgba[j + 2] * 0.11]);
    }
    lum.sort((a, b) => a[3] - b[3]);
    const dark = lum.slice(0, Math.max(1, Math.round(lum.length * 0.5)));
    const color = [0, 1, 2].map((k) => Math.round(median(dark.map((v) => v[k]))));
    const deepest = lum.slice(0, Math.max(1, Math.round(lum.length * 0.05)));
    const colorDeep = [0, 1, 2].map((k) => Math.round(median(deepest.map((v) => v[k]))));
    const uniformity = (() => {
      const l = lum.map((v) => v[3]);
      const m = l.reduce((s, v) => s + v, 0) / l.length;
      const sd = Math.sqrt(l.reduce((s, v) => s + (v - m) * (v - m), 0) / l.length);
      return Math.max(0, 1 - sd / 80);
    })();
    const strokeToInk = strokePx / inkH;
    const printedScore = (1 - Math.min(1, Math.max(0, (heightCV - 0.25) / 0.5))) * 0.4 + Math.min(1, onBaseline / 0.75) * 0.35 + (1 - Math.min(1, Math.max(0, (strokeContrast - 1.6) / 1.4))) * 0.25;
    return {
      box: { x: minX, y: minY, w: inkW, h: inkH },
      inkH,
      inkW,
      count,
      xHeight,
      medCompH: medH,
      baselineY,
      compCount: big.length,
      strokePx,
      strokeThin,
      strokeThick,
      strokeContrast,
      strokeToInk,
      weight: strokeToInk >= 0.135 ? "bold" : strokeToInk <= 0.065 ? "light" : "regular",
      color,
      colorDeep,
      uniformity,
      inkDensity: count / (inkW * inkH),
      aspect: median(aspects) || 0,
      heightCV,
      onBaseline,
      printedScore,
      printed: printedScore >= 0.55
    };
  }

  // site/js/core/inpaint2.js?v=12
  function boxBlur(src, w, h, r, out) {
    const tmp = out || new Float32Array(w * h);
    const dst = new Float32Array(w * h);
    const win = 2 * r + 1;
    for (let y = 0; y < h; y++) {
      const row = y * w;
      let acc = 0;
      for (let x = -r; x <= r; x++) acc += src[row + Math.min(w - 1, Math.max(0, x))];
      for (let x = 0; x < w; x++) {
        tmp[row + x] = acc / win;
        const add = Math.min(w - 1, x + r + 1), sub = Math.max(0, x - r);
        acc += src[row + add] - src[row + sub];
      }
    }
    for (let x = 0; x < w; x++) {
      let acc = 0;
      for (let y = -r; y <= r; y++) acc += tmp[Math.min(h - 1, Math.max(0, y)) * w + x];
      for (let y = 0; y < h; y++) {
        dst[y * w + x] = acc / win;
        const add = Math.min(h - 1, y + r + 1) * w + x, sub = Math.max(0, y - r) * w + x;
        acc += tmp[add] - tmp[sub];
      }
    }
    return dst;
  }
  function levelMatch(img, mask, opts = {}) {
    var _a;
    const w = img.w, h = img.h, src = img.data;
    let minX = w, maxX = -1, minY = h, maxY = -1;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (!mask[y * w + x]) continue;
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
    if (maxX < 0) return src;
    const margin = Math.max(16, Math.round(0.02 * Math.max(w, h)));
    const cx0 = Math.max(0, minX - margin), cy0 = Math.max(0, minY - margin);
    const cx1 = Math.min(w - 1, maxX + margin), cy1 = Math.min(h - 1, maxY + margin);
    const cw = cx1 - cx0 + 1, ch = cy1 - cy0 + 1;
    const lum = new Float32Array(cw * ch);
    const cm = new Uint8Array(cw * ch);
    for (let y = 0; y < ch; y++) {
      for (let x = 0; x < cw; x++) {
        const si = ((y + cy0) * w + (x + cx0)) * 4, ci = y * cw + x;
        lum[ci] = src[si] * 0.299 + src[si + 1] * 0.587 + src[si + 2] * 0.114;
        cm[ci] = mask[(y + cy0) * w + (x + cx0)];
      }
    }
    const low = boxBlur(lum, cw, ch, 4);
    const colLevel = new Float32Array(cw);
    const known = new Uint8Array(cw);
    for (let x = 0; x < cw; x++) {
      const vals = [];
      for (let y = 0; y < ch; y++) {
        const i = y * cw + x;
        if (cm[i]) continue;
        vals.push(lum[i]);
      }
      if (vals.length >= 5) {
        vals.sort((a, b) => a - b);
        colLevel[x] = vals[Math.floor(vals.length * 0.7)];
        known[x] = 1;
      }
    }
    let last = -1;
    for (let x = 0; x < cw; x++) {
      if (known[x]) last = x;
      else if (last >= 0) colLevel[x] = colLevel[last];
    }
    for (let x = cw - 1; x >= 0; x--) if (!known[x] && x + 1 < cw) colLevel[x] = colLevel[x + 1];
    const colSmooth = boxBlur(colLevel, cw, 1, Math.max(6, Math.round(cw * 0.05)));
    const out = new Uint8ClampedArray(src);
    const cap = (_a = opts.cap) != null ? _a : 22;
    for (let y = 0; y < ch; y++) {
      for (let x = 0; x < cw; x++) {
        const i = y * cw + x;
        if (!cm[i]) continue;
        let d = colSmooth[x] - low[i];
        if (d > cap) d = cap;
        else if (d < -cap) d = -cap;
        const si = ((y + cy0) * w + (x + cx0)) * 4;
        out[si] = src[si] + d;
        out[si + 1] = src[si + 1] + d;
        out[si + 2] = src[si + 2] + d;
      }
    }
    return out;
  }

  // site/js/core/imgproc.js
  function toGray2(rgba, w, h) {
    const g = new Uint8Array(w * h);
    for (let i = 0, j = 0; i < g.length; i++, j += 4) {
      g[i] = rgba[j] * 0.299 + rgba[j + 1] * 0.587 + rgba[j + 2] * 0.114 | 0;
    }
    return g;
  }
  function integral2(g, w, h) {
    const W = w + 1;
    const S2 = new Float64Array(W * (h + 1));
    const S22 = new Float64Array(W * (h + 1));
    for (let y = 0; y < h; y++) {
      let rs = 0, rs2 = 0;
      for (let x = 0; x < w; x++) {
        const v = g[y * w + x];
        rs += v;
        rs2 += v * v;
        S2[(y + 1) * W + x + 1] = S2[y * W + x + 1] + rs;
        S22[(y + 1) * W + x + 1] = S22[y * W + x + 1] + rs2;
      }
    }
    return { S: S2, S2: S22, W };
  }
  function rectSum2(S2, W, x0, y0, x1, y1) {
    return S2[(y1 + 1) * W + x1 + 1] - S2[y0 * W + x1 + 1] - S2[(y1 + 1) * W + x0] + S2[y0 * W + x0];
  }
  function sauvola2(g, w, h, win = 31, k = 0.2, invert = false) {
    const { S: S2, S2: S22, W } = integral2(g, w, h);
    const r = win >> 1;
    const out = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) {
      const y0 = Math.max(0, y - r), y1 = Math.min(h - 1, y + r);
      for (let x = 0; x < w; x++) {
        const x0 = Math.max(0, x - r), x1 = Math.min(w - 1, x + r);
        const area = (x1 - x0 + 1) * (y1 - y0 + 1);
        const s = rectSum2(S2, W, x0, y0, x1, y1);
        const s2 = rectSum2(S22, W, x0, y0, x1, y1);
        const mean = s / area;
        let varr = s2 / area - mean * mean;
        if (varr < 0) varr = 0;
        const std = Math.sqrt(varr);
        const t = mean * (1 + k * (std / 128 - 1));
        out[y * w + x] = invert ? g[y * w + x] > t ? 1 : 0 : g[y * w + x] < t ? 1 : 0;
      }
    }
    return out;
  }
  function dilate2(m, w, h, r) {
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
  function detectRules2(ink, w, h, minLen) {
    const rules = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) {
      let x = 0;
      while (x < w) {
        if (!ink[y * w + x]) {
          x++;
          continue;
        }
        let e = x;
        while (e + 1 < w && ink[y * w + e + 1]) e++;
        const len = e - x + 1;
        if (len >= minLen) {
          let thick = 0;
          for (let yy = y; yy < Math.min(h, y + 12); yy++) {
            let c = 0;
            for (let xx = x; xx <= e; xx++) if (ink[yy * w + xx]) c++;
            if (c > len * 0.7) thick++;
            else break;
          }
          if (thick <= 8) for (let xx = x; xx <= e; xx++) rules[y * w + xx] = 1;
        }
        x = e + 1;
      }
    }
    for (let x = 0; x < w; x++) {
      let y = 0;
      while (y < h) {
        if (!ink[y * w + x]) {
          y++;
          continue;
        }
        let e = y;
        while (e + 1 < h && ink[(e + 1) * w + x]) e++;
        const len = e - y + 1;
        if (len >= minLen) {
          let thick = 0;
          for (let xx = x; xx < Math.min(w, x + 12); xx++) {
            let c = 0;
            for (let yy = y; yy <= e; yy++) if (ink[yy * w + xx]) c++;
            if (c > len * 0.7) thick++;
            else break;
          }
          if (thick <= 8) for (let yy = y; yy <= e; yy++) rules[yy * w + x] = 1;
        }
        y = e + 1;
      }
    }
    return rules;
  }

  // site/js/core/inpaint.js?v=12
  function mulberry32(a) {
    return function() {
      a |= 0;
      a = a + 1831565813 | 0;
      let t = Math.imul(a ^ a >>> 15, 1 | a);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }
  function directionalFill(src, dst, w, h, mask, maxGap) {
    const resolved = new Uint8Array(w * h);
    const W4 = w * 4;
    for (let y = 0; y < h; y++) {
      const rowBase = y * W4;
      let x = 0;
      while (x < w) {
        if (!mask[y * w + x]) {
          x++;
          continue;
        }
        let e = x;
        while (e + 1 < w && mask[y * w + e + 1]) e++;
        const left = x > 0 ? sampleRunRow(src, rowBase, w, mask, x - 1, -1, 3) : null;
        const right = e + 1 < w ? sampleRunRow(src, rowBase, w, mask, e + 1, 1, 3) : null;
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
    for (let x = 0; x < w; x++) {
      let y = 0;
      while (y < h) {
        if (!mask[y * w + x]) {
          y++;
          continue;
        }
        let e = y;
        while (e + 1 < h && mask[(e + 1) * w + x]) e++;
        const top = y > 0 ? sampleRunCol(src, w, mask, x, y - 1, -1, 3) : null;
        const bot = e + 1 < h ? sampleRunCol(src, w, mask, x, e + 1, 1, 3) : null;
        const span = e - y + 1;
        if (top && bot && span <= maxGap) {
          for (let j = y; j <= e; j++) {
            const t = (j - y + 1) / (span + 1);
            const o = (j * w + x) * 4;
            const r = top[0] + (bot[0] - top[0]) * t;
            const g = top[1] + (bot[1] - top[1]) * t;
            const b = top[2] + (bot[2] - top[2]) * t;
            if (resolved[j * w + x]) {
              const dH = Math.abs(dst[o] - r) + Math.abs(dst[o + 1] - g) + Math.abs(dst[o + 2] - b);
              const dV = Math.abs(top[0] - bot[0]) + Math.abs(top[1] - bot[1]) + Math.abs(top[2] - bot[2]);
              const wV = 1 / (1 + dV * dV * 0.02);
              const wH = 1 / (1 + dH * dH * 2e-3);
              const a = wV / (wV + wH);
              dst[o] = dst[o] * (1 - a) + r * a;
              dst[o + 1] = dst[o + 1] * (1 - a) + g * a;
              dst[o + 2] = dst[o + 2] * (1 - a) + b * a;
            } else {
              dst[o] = r;
              dst[o + 1] = g;
              dst[o + 2] = b;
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
      r += src[o];
      g += src[o + 1];
      b += src[o + 2];
      c++;
      x += dir;
    }
    return c ? [r / c, g / c, b / c] : null;
  }
  function sampleRunCol(src, w, mask, x, start, dir, n) {
    let r = 0, g = 0, b = 0, c = 0;
    let y = start;
    const h = mask.length / w;
    while (c < n && y >= 0 && y < h && !mask[y * w + x]) {
      const o = (y * w + x) * 4;
      r += src[o];
      g += src[o + 1];
      b += src[o + 2];
      c++;
      y += dir;
    }
    return c ? [r / c, g / c, b / c] : null;
  }
  function floodFill(src, dst, w, h, mask, resolved) {
    let remaining = 0;
    for (let i = 0; i < mask.length; i++) if (mask[i] && !resolved[i]) remaining++;
    let guard = 0;
    while (remaining > 0 && guard++ < 4e3) {
      const newly = [];
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const i = y * w + x;
          if (!mask[i] || resolved[i]) continue;
          let r = 0, g = 0, b = 0, c = 0;
          for (let dy = -1; dy <= 1; dy++) {
            const yy = y + dy;
            if (yy < 0 || yy >= h) continue;
            for (let dx = -1; dx <= 1; dx++) {
              const xx = x + dx;
              if (xx < 0 || xx >= w || !dx && !dy) continue;
              const j = yy * w + xx;
              if (mask[j] && !resolved[j]) continue;
              const o = j * 4;
              r += dst[o];
              g += dst[o + 1];
              b += dst[o + 2];
              c++;
            }
          }
          if (c) newly.push([i, r / c, g / c, b / c]);
        }
      }
      if (!newly.length) break;
      for (const [i, r, g, b] of newly) {
        const o = i * 4;
        dst[o] = r;
        dst[o + 1] = g;
        dst[o + 2] = b;
        resolved[i] = 1;
        remaining--;
      }
    }
  }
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
          for (const n of nb) {
            r += tmp[n];
            g += tmp[n + 1];
            b += tmp[n + 2];
          }
          r /= 4;
          g /= 4;
          b /= 4;
          const d = Math.abs(tmp[o] - r) + Math.abs(tmp[o + 1] - g) + Math.abs(tmp[o + 2] - b);
          const a = strength * (d > 40 ? 0.35 : 1);
          dst[o] = tmp[o] * (1 - a) + r * a;
          dst[o + 1] = tmp[o + 1] * (1 - a) + g * a;
          dst[o + 2] = tmp[o + 2] * (1 - a) + b * a;
        }
      }
    }
  }
  function repairRules(src, dst, w, h, mask, rules, reach) {
    const W4 = w * 4;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        if (!mask[i] || rules[i]) continue;
        let l = -1, r = -1;
        for (let k = 1; k <= reach; k++) {
          const xx = x - k;
          if (xx < 0) break;
          if (!mask[y * w + xx]) {
            if (rules[y * w + xx]) l = xx;
            break;
          }
        }
        for (let k = 1; k <= reach; k++) {
          const xx = x + k;
          if (xx >= w) break;
          if (!mask[y * w + xx]) {
            if (rules[y * w + xx]) r = xx;
            break;
          }
        }
        if (l >= 0 && r >= 0) {
          const o = i * 4, a = l * 4 + y * W4, b = r * 4 + y * W4;
          dst[o] = (src[a] + src[b]) / 2;
          dst[o + 1] = (src[a + 1] + src[b + 1]) / 2;
          dst[o + 2] = (src[a + 2] + src[b + 2]) / 2;
          continue;
        }
        let t = -1, bo = -1;
        for (let k = 1; k <= reach; k++) {
          const yy = y - k;
          if (yy < 0) break;
          if (!mask[yy * w + x]) {
            if (rules[yy * w + x]) t = yy;
            break;
          }
        }
        for (let k = 1; k <= reach; k++) {
          const yy = y + k;
          if (yy >= h) break;
          if (!mask[yy * w + x]) {
            if (rules[yy * w + x]) bo = yy;
            break;
          }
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
  function addGrain(src, dst, w, h, mask, seed = 7) {
    const rand = mulberry32(seed);
    let sum = 0, n = 0;
    const band = dilate2(mask, w, h, 3);
    const g = toGray2(src, w, h);
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        const i = y * w + x;
        if (band[i] || mask[i]) continue;
        const v = g[i] - (g[i - 1] + g[i + 1] + g[i - w] + g[i + w]) / 4;
        sum += Math.abs(v);
        n++;
      }
    }
    const sigma = n ? Math.min(9, Math.max(1.2, sum / n * 0.9)) : 2;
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
  function residualMask(dst, w, h, mask, t) {
    const g = toGray2(dst, w, h);
    const W = w + 1;
    const S2 = new Float64Array(W * (h + 1));
    for (let y = 0; y < h; y++) {
      let rs = 0;
      for (let x = 0; x < w; x++) {
        rs += g[y * w + x];
        S2[(y + 1) * W + x + 1] = S2[y * W + x + 1] + rs;
      }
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
        const sum = S2[(y1 + 1) * W + x1 + 1] - S2[y0 * W + x1 + 1] - S2[(y1 + 1) * W + x0] + S2[y0 * W + x0];
        const bg = sum / area;
        if (g[i] < bg - t) {
          extra[i] = 1;
          count++;
        }
      }
    }
    return { extra, count };
  }
  function patchFill(src, dst, w, h, mask, opts = {}, restOut = null) {
    var _a;
    const P = opts.patch || 7, R = P >> 1;
    const SEARCH = opts.search || 40;
    const ITERS = opts.iters || 4;
    const known = new Uint8Array(w * h);
    let missingCount = 0;
    for (let i = 0; i < known.length; i++) {
      known[i] = mask[i] ? 0 : 1;
      if (mask[i]) missingCount++;
    }
    if (!missingCount) {
      if (restOut) restOut.fill(0);
      return 0;
    }
    const px = new Int32Array(missingCount), py = new Int32Array(missingCount);
    let k = 0;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (mask[y * w + x]) {
      px[k] = x;
      py[k] = y;
      k++;
    }
    const n = k;
    const ox = new Int32Array(n), oy = new Int32Array(n);
    const offGrid = new Int32Array(w * h * 2);
    const rand = mulberry32(opts.seed || 11);
    for (let i = 0; i < n; i++) {
      let bestD = Infinity, bx = 0, by = 0;
      for (let t = 0; t < 12; t++) {
        const dx = Math.round((rand() * 2 - 1) * SEARCH), dy = Math.round((rand() * 2 - 1) * SEARCH);
        const sx = px[i] + dx, sy = py[i] + dy;
        if (sx < 0 || sy < 0 || sx >= w || sy >= h) continue;
        if (!known[sy * w + sx]) continue;
        const d = dx * dx + dy * dy;
        if (d < bestD) {
          bestD = d;
          bx = dx;
          by = dy;
        }
      }
      ox[i] = bx;
      oy[i] = by;
    }
    const scoreAt = (x, y, dx, dy) => {
      const sx0 = x + dx - R, sy0 = y + dy - R;
      if (sx0 < 0 || sy0 < 0 || sx0 + P > w || sy0 + P > h) return Infinity;
      let ssd = 0, cnt = 0;
      for (let j = 0; j < P; j++) {
        const ty = y - R + j, sy = sy0 + j;
        for (let i2 = 0; i2 < P; i2++) {
          const tx = x - R + i2, sx = sx0 + i2;
          if (!known[ty * w + tx]) continue;
          const si = sy * w + sx;
          if (!known[si]) return Infinity;
          const a2 = (ty * w + tx) * 4, b = si * 4;
          const dr = dst[a2] - src[b], dg = dst[a2 + 1] - src[b + 1], db = dst[a2 + 2] - src[b + 2];
          ssd += dr * dr + dg * dg + db * db;
          cnt++;
        }
      }
      return cnt ? ssd / cnt : Infinity;
    };
    const acc = new Float32Array(w * h * 3);
    const wsum = new Float32Array(w * h);
    for (let it = 0; it < ITERS; it++) {
      const forward = it % 2 === 0;
      const rad = Math.max(4, Math.round(SEARCH * Math.pow(0.5, it)));
      for (let idx = 0; idx < n; idx++) {
        const i = forward ? idx : n - 1 - idx;
        const x = px[i], y = py[i];
        let bestDx = ox[i], bestDy = oy[i], best = scoreAt(x, y, bestDx, bestDy);
        for (const [nx, ny] of [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]]) {
          if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
          const j = ny * w + nx;
          if (!mask[j]) continue;
          const gdx = offGrid[j * 2], gdy = offGrid[j * 2 + 1];
          if (gdx === 0 && gdy === 0) continue;
          const d = scoreAt(x, y, gdx, gdy);
          if (d < best) {
            best = d;
            bestDx = gdx;
            bestDy = gdy;
          }
        }
        for (let t = 0; t < 6; t++) {
          const dx = bestDx + Math.round((rand() * 2 - 1) * rad), dy = bestDy + Math.round((rand() * 2 - 1) * rad);
          const d = scoreAt(x, y, dx, dy);
          if (d < best) {
            best = d;
            bestDx = dx;
            bestDy = dy;
          }
        }
        ox[i] = bestDx;
        oy[i] = bestDy;
        offGrid[x * 2 + y * w * 2] = bestDx;
        offGrid[x * 2 + 1 + y * w * 2] = bestDy;
      }
      acc.fill(0);
      wsum.fill(0);
      for (let i = 0; i < n; i++) {
        const x = px[i], y = py[i], dx = ox[i], dy = oy[i];
        for (let j = 0; j < P; j++) {
          const ty = y - R + j, sy = y + dy - R + j;
          if (ty < 0 || ty >= h || sy < 0 || sy >= h) continue;
          for (let i2 = 0; i2 < P; i2++) {
            const tx = x - R + i2, sx = x + dx - R + i2;
            if (tx < 0 || tx >= w || sx < 0 || sx >= w) continue;
            const ti = ty * w + tx;
            if (!mask[ti]) continue;
            const si = sy * w + sx;
            if (!known[si]) continue;
            const a2 = ti * 3, b = si * 4;
            acc[a2] += src[b];
            acc[a2 + 1] += src[b + 1];
            acc[a2 + 2] += src[b + 2];
            wsum[ti] += 1;
          }
        }
      }
      for (let i = 0; i < n; i++) {
        const ti = py[i] * w + px[i];
        if (!wsum[ti]) continue;
        const a2 = ti * 3, o = ti * 4, s = wsum[ti];
        dst[o] = acc[a2] / s;
        dst[o + 1] = acc[a2 + 1] / s;
        dst[o + 2] = acc[a2 + 2] / s;
      }
    }
    const a = (_a = opts.detail) != null ? _a : 0.65;
    for (let i = 0; i < n; i++) {
      const x = px[i], y = py[i];
      const ti = y * w + x;
      if (!wsum[ti]) continue;
      const sx = x + ox[i], sy = y + oy[i];
      if (sx < 0 || sy < 0 || sx >= w || sy >= h) continue;
      const si = sy * w + sx;
      if (!known[si]) continue;
      const o = ti * 4, b = si * 4;
      dst[o] = dst[o] * (1 - a) + src[b] * a;
      dst[o + 1] = dst[o + 1] * (1 - a) + src[b + 1] * a;
      dst[o + 2] = dst[o + 2] * (1 - a) + src[b + 2] * a;
    }
    let rest = 0;
    if (restOut) for (let i = 0; i < n; i++) {
      const ti = py[i] * w + px[i];
      if (!wsum[ti]) {
        restOut[ti] = 1;
        rest++;
      }
    }
    return rest;
  }
  function removeText(img, mask, opts = {}) {
    var _a, _b, _c, _d;
    const { w, h, data: src } = img;
    const dst = new Uint8ClampedArray(src);
    const m = new Uint8Array(w * h);
    for (let i = 0; i < m.length; i++) m[i] = mask[i] ? 1 : 0;
    if (!m.some((v) => v)) return dst;
    const g = toGray2(src, w, h);
    const ink = opts.ink || sauvola2(g, w, h, Math.max(15, Math.round(Math.min(w, h) / 60) * 2 + 1), 0.18);
    const rules = opts.rules || detectRules2(ink, w, h, Math.max(30, Math.round(w * 0.06)));
    const maxGap = opts.maxGap || Math.max(60, Math.round(Math.min(w, h) * 0.18));
    if (opts.engine === "classic") {
      const resolved = directionalFill(src, dst, w, h, m, maxGap);
      floodFill(src, dst, w, h, m, resolved);
      smoothMasked(dst, w, h, m, (_a = opts.smoothIters) != null ? _a : 2, (_b = opts.smooth) != null ? _b : 0.55);
    } else {
      const rest = new Uint8Array(w * h);
      patchFill(src, dst, w, h, m, { patch: opts.patch || 9, search: opts.search || 64 }, rest);
      const resolved2 = directionalFill(src, dst, w, h, rest, maxGap);
      floodFill(src, dst, w, h, rest, resolved2);
      smoothMasked(dst, w, h, rest, 1, 0.3);
    }
    repairRules(src, dst, w, h, m, rules, opts.ruleReach || 40);
    const zone = dilate2(m, w, h, 3);
    for (let pass = 0; pass < ((_c = opts.ghostPasses) != null ? _c : 3); pass++) {
      const { extra, count } = residualMask(dst, w, h, zone, (_d = opts.ghostT) != null ? _d : 8);
      if (!count) break;
      const m2 = new Uint8Array(w * h);
      for (let i = 0; i < m2.length; i++) m2[i] = m[i] || extra[i] ? 1 : 0;
      const res2 = directionalFill(dst, dst, w, h, extra, maxGap);
      floodFill(dst, dst, w, h, extra, res2);
      smoothMasked(dst, w, h, extra, 1, 0.6);
      repairRules(src, dst, w, h, extra, rules, opts.ruleReach || 40);
      m.set(m2);
    }
    if (opts.engine === "classic") addGrain(src, dst, w, h, m, 7);
    return dst;
  }

  // site/js/core/pdf.js?v=12
  function buildPdf(jpegBytes, imgW, imgH) {
    const enc = new TextEncoder();
    const chunks = [];
    let len = 0;
    const push = (u8) => {
      chunks.push(u8);
      len += u8.length;
    };
    const pushStr = (s2) => push(enc.encode(s2));
    const landscape = imgW > imgH;
    const pageW = landscape ? 842 : 595;
    const pageH = landscape ? 595 : 842;
    const margin = 0;
    const s = Math.min((pageW - margin * 2) / imgW, (pageH - margin * 2) / imgH);
    const dw = imgW * s, dh = imgH * s;
    const dx = (pageW - dw) / 2, dy = (pageH - dh) / 2;
    const offsets = [];
    const obj = (n, body) => {
      offsets[n] = len;
      pushStr(`${n} 0 obj
${body}
endobj
`);
    };
    pushStr("%PDF-1.4\n%\xE2\xE3\xCF\xD3\n");
    obj(1, "<< /Type /Catalog /Pages 2 0 R >>");
    obj(2, "<< /Type /Pages /Kids [3 0 R] /Count 1 >>");
    obj(3, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageW} ${pageH}] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>`);
    offsets[4] = len;
    pushStr(`4 0 obj
<< /Type /XObject /Subtype /Image /Width ${imgW} /Height ${imgH} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpegBytes.length} >>
stream
`);
    push(jpegBytes);
    pushStr("\nendstream\nendobj\n");
    const content = `q ${dw.toFixed(2)} 0 0 ${dh.toFixed(2)} ${dx.toFixed(2)} ${dy.toFixed(2)} cm /Im0 Do Q`;
    obj(5, `<< /Length ${content.length} >>
stream
${content}
endstream`);
    const stamp2 = (/* @__PURE__ */ new Date()).toISOString().replace(/[-:T]/g, "").slice(0, 14);
    obj(6, `<< /Producer (Mmahat Al-Nass) /Creator (Mmahat Al-Nass web app) /CreationDate (D:${stamp2}Z) >>`);
    const xrefPos = len;
    let xref = `xref
0 7
0000000000 65535 f 
`;
    for (let i = 1; i <= 6; i++) xref += String(offsets[i]).padStart(10, "0") + " 00000 n \n";
    pushStr(xref);
    const id = Math.random().toString(16).slice(2, 10) + Math.random().toString(16).slice(2, 10);
    pushStr(`trailer
<< /Size 7 /Root 1 0 R /Info 6 0 R /ID [<${id}> <${id}>] >>
startxref
${xrefPos}
%%EOF
`);
    const out = new Uint8Array(len);
    let p = 0;
    for (const c of chunks) {
      out.set(c, p);
      p += c.length;
    }
    return out;
  }

  // site/js/app.js
  var $ = (s) => document.querySelector(s);
  var canvas = $("#view");
  var ctx = canvas.getContext("2d", { willReadFrequently: true });
  var S = {
    img: null,
    // {w,h,data}
    imgCanvas: null,
    // offscreen canvas mirror of img
    boxes: [],
    detectMask: null,
    inkMask: null,
    rules: null,
    brushMask: null,
    // Uint8Array at image scale
    maskCanvas: null,
    texts: [],
    sel: null,
    tool: null,
    view: { s: 1, x: 0, y: 0 },
    undo: [],
    lastErased: null,
    brushSize: 24,
    style: { family: "Scheherazade New", size: 28, color: "#151515", bold: false, align: "right" },
    dpr: Math.min(2, window.devicePixelRatio || 1),
    zoomed: false
  };
  var MIN_SCREEN_PX = 12;
  var viewScale = () => S.view && S.view.s || 1;
  var screenPx = (imgPx) => imgPx * viewScale();
  var toImgPx = (cssPx) => cssPx / Math.max(0.05, viewScale());
  var minImageSize = () => Math.max(6, Math.ceil(MIN_SCREEN_PX / Math.max(0.05, viewScale())));
  function defaultTextSize() {
    const e = S.lastErased;
    const body = e && (e.bodyH || e.ink && e.ink.medCompH);
    const px = body ? Math.round(body * 1.8) : S.img ? Math.round(S.img.h * 0.025) : 28;
    return Math.max(6, px);
  }
  function ensureReadable(t, warn) {
    if (!t) return false;
    const minPx = minImageSize();
    if (t.size >= minPx) return false;
    if (t.boundRect) {
      if (warn && screenPx(t.size) < MIN_SCREEN_PX - 1) {
        toast(`\u0627\u0644\u0646\u0635 \u0635\u063A\u064A\u0631 \u0639\u0634\u0627\u0646 \u064A\u062F\u062E\u0644 \u0641\u064A \u0627\u0644\u0645\u0633\u0627\u062D\u0629 (${Math.round(screenPx(t.size))} \u0628\u0643\u0633\u0644) \u2014 \u0643\u0628\u0651\u0631 \u0627\u0644\u0645\u0633\u0627\u062D\u0629 \u0623\u0648 \u0642\u0635\u0651\u0631 \u0627\u0644\u0646\u0635`);
      }
      return false;
    }
    t.size = minPx;
    if (warn) toast(`\u0643\u0628\u0651\u0631\u062A \u0627\u0644\u062E\u0637 \u062A\u0644\u0642\u0627\u0626\u064A\u064B\u0627: ${Math.round(screenPx(t.size))} \u0628\u0643\u0633\u0644 \u0639\u0644\u0649 \u0627\u0644\u0634\u0627\u0634\u0629`);
    return true;
  }
  function toast(msg, ms = 2200) {
    const t = $("#toast");
    t.textContent = msg;
    t.classList.remove("hidden");
    clearTimeout(t._h);
    t._h = setTimeout(() => t.classList.add("hidden"), ms);
  }
  function updateBottomStack() {
    let top = window.innerHeight;
    for (const sel of ["#toolbar", "#panelDetect", "#panelText"]) {
      const el = document.querySelector(sel);
      if (!el || el.classList.contains("hidden")) continue;
      const r = el.getBoundingClientRect();
      if (r.height > 0) top = Math.min(top, r.top);
    }
    const h = Math.max(0, Math.round(window.innerHeight - top)) + 14;
    document.documentElement.style.setProperty("--bottom-stack", h + "px");
  }
  function busy(on2, text = "\u062C\u0627\u0631\u064A \u0627\u0644\u0645\u0639\u0627\u0644\u062C\u0629\u2026") {
    $("#busyText").textContent = text;
    $("#busy").classList.toggle("hidden", !on2);
  }
  var nextFrame = () => new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));
  async function loadFonts() {
    const list = [
      ["Scheherazade New", "fonts/scheherazade-regular.woff2", "fonts/scheherazade-bold.woff2"],
      ["Noto Sans Arabic", "fonts/NotoSansArabic.ttf", null],
      ["Noto Sans", "fonts/NotoSans.ttf", null]
    ];
    await Promise.all(list.map(async ([name, url, bold]) => {
      const faces = [[url, "400"], [bold, "700"]].filter(([u]) => u);
      await Promise.all(faces.map(async ([u, weight]) => {
        try {
          const f = new FontFace(name, `url(${u})`, { weight, style: "normal" });
          await f.load();
          document.fonts.add(f);
        } catch (e) {
          console.warn("font failed", name, weight, e);
        }
      }));
    }));
  }
  function imageToCanvas(img) {
    const c = document.createElement("canvas");
    c.width = img.w;
    c.height = img.h;
    c.getContext("2d").putImageData(new ImageData(new Uint8ClampedArray(img.data), img.w, img.h), 0, 0);
    return c;
  }
  function refreshImageCanvas() {
    S.imgCanvas = imageToCanvas(S.img);
  }
  function downscaleImage(img, maxDim) {
    const f = Math.min(1, maxDim / Math.max(img.w, img.h));
    if (f >= 1) return img;
    const w = Math.round(img.w * f), h = Math.round(img.h * f);
    const src = imageToCanvas(img);
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    const cx = c.getContext("2d");
    cx.imageSmoothingQuality = "high";
    cx.drawImage(src, 0, 0, w, h);
    return { w, h, data: cx.getImageData(0, 0, w, h).data };
  }
  async function decodeToCanvas(blob) {
    if (typeof createImageBitmap === "function") {
      const bmp = await createImageBitmap(blob);
      const c = document.createElement("canvas");
      c.width = bmp.width;
      c.height = bmp.height;
      c.getContext("2d").drawImage(bmp, 0, 0);
      return c;
    }
    const url = URL.createObjectURL(blob);
    try {
      const im = await new Promise((res, rej) => {
        const i = new Image();
        i.onload = () => res(i);
        i.onerror = rej;
        i.src = url;
      });
      const c = document.createElement("canvas");
      c.width = im.naturalWidth;
      c.height = im.naturalHeight;
      c.getContext("2d").drawImage(im, 0, 0);
      return c;
    } finally {
      setTimeout(() => URL.revokeObjectURL(url), 4e3);
    }
  }
  async function loadFile(file) {
    busy(true, "\u062C\u0627\u0631\u064A \u062A\u062D\u0645\u064A\u0644 \u0627\u0644\u0635\u0648\u0631\u0629\u2026");
    try {
      const c = await decodeToCanvas(file);
      const data = c.getContext("2d").getImageData(0, 0, c.width, c.height).data;
      setImage({ w: c.width, h: c.height, data });
      $("#fileName").textContent = file.name || "";
    } catch (e) {
      toast("\u0645\u0634 \u0642\u0627\u062F\u0631 \u0623\u0641\u062A\u062D \u0627\u0644\u0635\u0648\u0631\u0629");
      console.error(e);
    } finally {
      busy(false);
    }
  }
  function setImage(img) {
    S.img = downscaleImage(img, 2200);
    refreshImageCanvas();
    S.origCanvas = S.imgCanvas;
    S.showOrig = false;
    $("#btnOrig").disabled = false;
    $("#btnOrig").classList.remove("on");
    S.boxes = [];
    S.detectMask = null;
    S.brushMask = null;
    S.maskCanvas = null;
    S.texts = [];
    S.sel = null;
    S.undo = [];
    S.lastErased = null;
    $("#empty").classList.add("hidden");
    $("#btnExport").disabled = false;
    resize();
    fitView();
    S.style.size = defaultTextSize();
    updateTelemetry();
    setTool("text");
    render();
    setTool(S.pendingMode === "text" ? "text" : "detect");
    startDetect(true);
  }
  function resize() {
    updateBottomStack();
    const r = canvas.getBoundingClientRect();
    const w = Math.max(1, Math.round(r.width * (S.dpr || 1)));
    const h = Math.max(1, Math.round(r.height * (S.dpr || 1)));
    if (canvas.width !== w) canvas.width = w;
    if (canvas.height !== h) canvas.height = h;
    render();
  }
  function syncCanvasSize() {
    const r = canvas.getBoundingClientRect();
    const w = Math.max(1, Math.round(r.width * (S.dpr || 1)));
    const h = Math.max(1, Math.round(r.height * (S.dpr || 1)));
    if (canvas.width === w && canvas.height === h) return false;
    canvas.width = w;
    canvas.height = h;
    return true;
  }
  window.addEventListener("resize", () => {
    resize();
    if (S.img) fitView();
    render();
    refreshSizeLabel();
  });
  window.addEventListener("orientationchange", () => {
    setTimeout(() => {
      resize();
      if (S.img) fitView();
      render();
      refreshSizeLabel();
    }, 250);
  });
  if (window.visualViewport) {
    window.visualViewport.addEventListener("resize", () => {
      render();
    });
  }
  if (typeof ResizeObserver !== "undefined") {
    const ro = new ResizeObserver(() => {
      resize();
      if (S.img) fitView();
      render();
    });
    const stageEl = document.getElementById("stage");
    if (stageEl) ro.observe(stageEl);
  }
  function fitView() {
    if (!S.img) return;
    const r = canvas.getBoundingClientRect();
    const s = Math.min(r.width / S.img.w, r.height / S.img.h) * 0.98;
    S.view.s = s;
    S.view.x = (r.width - S.img.w * s) / 2;
    S.view.y = (r.height - S.img.h * s) / 2;
    S.zoomed = false;
    $("#btnZoom").classList.remove("on");
  }
  function toImage(px, py) {
    return { x: (px - S.view.x) / S.view.s, y: (py - S.view.y) / S.view.s };
  }
  function render() {
    try {
      renderInner();
    } catch (err) {
      console.error("render failed", err);
      try {
        toast("\u062D\u0635\u0644\u062A \u0645\u0634\u0643\u0644\u0629 \u0641\u064A \u0627\u0644\u0639\u0631\u0636 \u2014 \u062C\u0631\u0651\u0628 \u062A\u0644\u0645\u0633 \u0627\u0644\u0635\u0648\u0631\u0629 \u062A\u0627\u0646\u064A");
      } catch (e) {
      }
    }
  }
  function renderInner() {
    syncCanvasSize();
    if (!S.img) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      return;
    }
    if (!canvas.width || !canvas.height) {
      resize();
      return;
    }
    if (!isFinite(S.view.s) || S.view.s <= 0) {
      S.view.s = 1;
    }
    if (!isFinite(S.view.x) || !isFinite(S.view.y)) {
      S.view.x = 0;
      S.view.y = 0;
    }
    ctx.save();
    ctx.setTransform(S.dpr, 0, 0, S.dpr, 0, 0);
    ctx.fillStyle = "#0a0d11";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.translate(S.view.x, S.view.y);
    ctx.scale(S.view.s, S.view.s);
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(S.showOrig ? S.origCanvas : S.imgCanvas, 0, 0);
    if (S.showOrig) {
      ctx.restore();
      return;
    }
    if (S.brushMask) {
      if (!S.maskCanvas) S.maskCanvas = maskToCanvas(S.brushMask);
      ctx.globalAlpha = 0.55;
      ctx.drawImage(S.maskCanvas, 0, 0);
      ctx.globalAlpha = 1;
    }
    drawWordSelection();
    updateDiag();
    for (const t of S.texts) {
      drawTextObject(t, t === S.sel);
    }
    ctx.restore();
  }
  function maskToCanvas(mask) {
    const c = document.createElement("canvas");
    c.width = S.img.w;
    c.height = S.img.h;
    const cx = c.getContext("2d");
    const id = cx.createImageData(S.img.w, S.img.h);
    for (let i = 0; i < mask.length; i++) {
      if (mask[i]) {
        id.data[i * 4] = 255;
        id.data[i * 4 + 1] = 60;
        id.data[i * 4 + 2] = 60;
        id.data[i * 4 + 3] = 255;
      }
    }
    cx.putImageData(id, 0, 0);
    return c;
  }
  function textFont(t) {
    return `${t.bold ? "700" : "400"} ${t.size}px "${t.family}"`;
  }
  function wordAt(ip) {
    const words = S.words || [];
    for (const b of words) {
      if (ip.x >= b.x - 2 && ip.x <= b.x + b.w + 2 && ip.y >= b.y - 2 && ip.y <= b.y + b.h + 2) return b;
    }
    return null;
  }
  function nearestWord(ip) {
    const words = S.words || [];
    if (!words.length) return null;
    const hit = wordAt(ip);
    if (hit) return hit;
    const maxDist = 12 / (S.view.s || 1);
    let best = null, bestD = Infinity;
    for (const b of words) {
      const cx = b.x + b.w / 2, cy = b.y + b.h / 2;
      const d = Math.hypot(ip.x - cx, ip.y - cy);
      if (d > maxDist) continue;
      if (d < bestD) {
        bestD = d;
        best = b;
      }
    }
    return best;
  }
  function emptyBoxAt(ip) {
    const s = S.view.s || 1;
    const w = 80 / s, h = 40 / s;
    return { x: ip.x - w / 2, y: ip.y - h / 2, w, h };
  }
  function handlePoints(r) {
    const cx = r.x + r.w / 2, cy = r.y + r.h / 2;
    return [
      ["nw", r.x, r.y],
      ["n", cx, r.y],
      ["ne", r.x + r.w, r.y],
      ["w", r.x, cy],
      ["e", r.x + r.w, cy],
      ["sw", r.x, r.y + r.h],
      ["s", cx, r.y + r.h],
      ["se", r.x + r.w, r.y + r.h]
    ];
  }
  function updateDiag() {
    const el = document.getElementById("diag");
    if (!el) return;
    if (!S.img) {
      el.textContent = "";
      return;
    }
    const t = S.lastTap ? ` \xB7 \u062F\u0648\u0633\u0629 ${S.lastTap.cssY}/${S.lastTap.rectTop}/${S.lastTap.ipY}` : "";
    el.textContent = `\u0635\u0648\u0631\u0629 ${S.img.w}\xD7${S.img.h} \xB7 \u0643\u0644\u0645\u0627\u062A ${(S.words || []).length} \xB7 \u0645\u062D\u062F\u062F\u0629 ${S.selRect ? "\u0623\u064A\u0648\u0647" : "\u0644\u0623"}${t}`;
  }
  function drawWordSelection() {
    const r = S.selRect;
    if (!r || S.tool !== "detect") return;
    ctx.save();
    ctx.setLineDash([]);
    ctx.fillStyle = "rgba(255,92,92,0.18)";
    ctx.fillRect(r.x, r.y, r.w, r.h);
    ctx.strokeStyle = "#ff5c5c";
    ctx.lineWidth = 2 / S.view.s;
    ctx.strokeRect(r.x, r.y, r.w, r.h);
    const hr = 9 / S.view.s;
    for (const [, hx, hy] of handlePoints(r)) {
      ctx.beginPath();
      ctx.fillStyle = "#ffffff";
      ctx.strokeStyle = "#ff5c5c";
      ctx.lineWidth = 2 / S.view.s;
      ctx.arc(hx, hy, hr, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();
  }
  function drawTextObject(t, selected) {
    ctx.save();
    ctx.font = textFont(t);
    ctx.fillStyle = t.color;
    ctx.textAlign = t.align || "right";
    ctx.textBaseline = "alphabetic";
    ctx.direction = "rtl";
    const lines = String(t.text).split("\n");
    const lh = t.size * 1.28;
    if (t.outline > 0) {
      ctx.strokeStyle = t.color;
      ctx.lineJoin = "round";
      ctx.miterLimit = 2;
      ctx.lineWidth = t.outline;
      lines.forEach((ln, i) => ctx.strokeText(ln, t.x, t.y + i * lh));
    }
    lines.forEach((ln, i) => ctx.fillText(ln, t.x, t.y + i * lh));
    if (selected) {
      const m = ctx.measureText(lines[0] || " ");
      const w = Math.max(20, m.width) + 10;
      const h = lh * lines.length + 8;
      const x = t.align === "right" ? t.x - w + 4 : t.x - 4;
      ctx.strokeStyle = "#3ecf8e";
      ctx.setLineDash([6 / S.view.s, 4 / S.view.s]);
      ctx.lineWidth = 1.6 / S.view.s;
      ctx.strokeRect(x, t.y - t.size + 2, w, h);
      ctx.setLineDash([]);
    }
    ctx.restore();
  }
  function updateTelemetry() {
    const el = $("#telemetry");
    if (!el) return;
    const ver = (document.querySelector(".ver") || {}).textContent || "";
    if (!S.img) {
      el.textContent = "\u0645\u0641\u064A\u0634 \u0635\u0648\u0631\u0629";
      return;
    }
    const words = S.words && S.words.length || 0;
    el.textContent = `${S.img.w}\xD7${S.img.h} \xB7 ${words} \u0643\u0644\u0645\u0629 \xB7 ${ver}`;
  }
  async function startDetect(silent = false) {
    busy(true, "\u062C\u0627\u0631\u064A \u0643\u0634\u0641 \u0627\u0644\u0646\u0635\u2026");
    await nextFrame();
    try {
      const det = detectText(S.img.data, S.img.w, S.img.h);
      S.boxes = det.boxes;
      S.words = det.words || [];
      S.selWord = null;
      S.detectMask = det.mask;
      S.inkMask = det.ink;
      S.rules = det.rules;
      const nWords = (det.words || []).length;
      updateTelemetry();
      const empty = "\u0645\u0641\u064A\u0634 \u0643\u0644\u0645\u0627\u062A \u0627\u062A\u0643\u0634\u0641\u062A \u0641\u064A \u0627\u0644\u0635\u0648\u0631\u0629 \u062F\u064A \u2014 \u062C\u0631\u0651\u0628 \u0635\u0648\u0631\u0629 \u0623\u0648\u0636\u062D \u0623\u0648 \u0632\u0648\u0651\u0645 \u0639\u0644\u0649 \u0627\u0644\u0646\u0635";
      if (silent) {
        if (nWords) toast(`\u0644\u0642\u064A\u062A ${nWords} \u0643\u0644\u0645\u0629 \u2014 \u0627\u0636\u063A\u0637 \xAB\u0643\u0634\u0641 \u0627\u0644\u0646\u0635\xBB \u0648\u062F\u0648\u0633 \u0639\u0644\u0649 \u0627\u0644\u0644\u064A \u0639\u0627\u064A\u0632 \u062A\u0645\u0633\u062D\u0647\u0627`);
      } else {
        setTool("detect");
        $("#detectInfo").textContent = nWords ? `${nWords} \u0643\u0644\u0645\u0629 \u2014 \u062F\u0648\u0633 \u0639\u0644\u0649 \u0623\u064A \u0643\u0644\u0645\u0629 \u062A\u062D\u062F\u062F\u0647\u0627` : empty;
        if (!nWords) toast(empty);
      }
    } catch (e) {
      console.error(e);
      toast("\u062D\u0635\u0644\u062A \u0645\u0634\u0643\u0644\u0629 \u0641\u064A \u0627\u0644\u0643\u0634\u0641");
    } finally {
      busy(false);
      render();
    }
  }
  function pushUndo() {
    S.undo.push({
      data: new Uint8ClampedArray(S.img.data),
      w: S.img.w,
      h: S.img.h,
      texts: JSON.parse(JSON.stringify(S.texts)),
      boxes: S.boxes.slice()
    });
    if (S.undo.length > 2) S.undo.shift();
    $("#btnUndo").disabled = false;
  }
  function undo() {
    const u = S.undo.pop();
    if (!u) return;
    S.img = { w: u.w, h: u.h, data: u.data };
    refreshImageCanvas();
    S.texts = u.texts;
    S.boxes = u.boxes;
    S.sel = null;
    S.brushMask = null;
    S.maskCanvas = null;
    $("#btnUndo").disabled = S.undo.length === 0;
    render();
  }
  async function applyErase(mask, boxInfo) {
    busy(true, "\u062C\u0627\u0631\u064A \u0645\u0633\u062D \u0627\u0644\u0646\u0635\u2026");
    await nextFrame();
    try {
      pushUndo();
      const t0 = performance.now();
      let out = removeText(S.img, mask, { ink: S.inkMask, rules: S.rules });
      const cap = typeof S.levelCap === "number" ? S.levelCap : 0;
      if (cap > 0) out = levelMatch({ w: S.img.w, h: S.img.h, data: out }, mask, { cap });
      S.img = { w: S.img.w, h: S.img.h, data: out };
      refreshImageCanvas();
      if (boxInfo) {
        S.lastErased = boxInfo;
        S.boxes = S.boxes.filter((b) => b !== boxInfo.box);
        S.matchStyle = null;
        $("#askMatch").classList.remove("hidden");
      }
      S.brushMask = null;
      S.maskCanvas = null;
      const dt = Math.round(performance.now() - t0);
      console.log("erase ms", dt);
    } catch (e) {
      console.error(e);
      toast("\u0627\u0644\u0645\u0633\u062D \u0641\u0634\u0644");
    } finally {
      busy(false);
      render();
    }
  }
  function maskFromBoxes(boxes, pad = 2) {
    const { w, h } = S.img;
    const m = new Uint8Array(w * h);
    for (const b of boxes) {
      const x0 = Math.max(0, b.x - pad), x1 = Math.min(w - 1, b.x + b.w + pad);
      const y0 = Math.max(0, b.y - pad), y1 = Math.min(h - 1, b.y + b.h + pad);
      for (let y = y0; y <= y1; y++) {
        for (let x = x0; x <= x1; x++) {
          if (S.detectMask[y * w + x]) m[y * w + x] = 1;
        }
      }
    }
    return dilate(m, w, h, 2);
  }
  function eraseBox(box) {
    const color = boxInkColor(S.img.data, S.img.w, S.detectMask, box);
    const m = measureLine(S.img.data, S.img.w, S.detectMask, box);
    const info = {
      box,
      h: box.h,
      color,
      x: box.x,
      y: box.y,
      w: box.w,
      ink: m || null,
      // the deepest 12% of the ink: the colour the printed text really reads as
      inkColor: m ? m.colorDeep : color,
      strokePx: m ? m.strokePx : 0,
      weight: m ? m.weight : "regular",
      printed: m ? m.printed : true,
      xHeight: m ? m.xHeight : Math.round(box.h * 0.55)
    };
    applyErase(maskFromBoxes([box]), info);
  }
  function eraseAllBoxes() {
    if (!S.boxes.length) return;
    const last = S.boxes[S.boxes.length - 1];
    applyErase(maskFromBoxes(S.boxes), { box: last, h: last.h, color: boxInkColor(S.img.data, S.img.w, S.detectMask, last), x: last.x, y: last.y, w: last.w });
    S.boxes = [];
  }
  function setTool(name) {
    S.tool = name;
    document.querySelectorAll(".tool[data-tool]").forEach((b) => b.classList.toggle("on", b.dataset.tool === name));
    $("#panelDetect").classList.toggle("hidden", name !== "detect");
    $("#panelText").classList.toggle("hidden", name !== "text");
    updateBottomStack();
    render();
  }
  function measureBox(t) {
    const c = document.createElement("canvas").getContext("2d");
    c.font = textFont(t);
    const lines = String(t.text).split("\n");
    let wmax = 0;
    for (const ln of lines) wmax = Math.max(wmax, c.measureText(ln || " ").width);
    const lh = t.size * 1.28;
    const h = lh * lines.length;
    const x = t.align === "right" ? t.x - wmax : t.x;
    return { x: x - 6, y: t.y - t.size, w: wmax + 12, h: h + 6 };
  }
  function measureTextInk(t) {
    const lines = String(t.text || "").split("\n");
    if (!lines.length || !lines[0]) return null;
    const c0 = document.createElement("canvas").getContext("2d");
    c0.font = textFont(t);
    let wmax = 0;
    for (const ln of lines) wmax = Math.max(wmax, c0.measureText(ln || " ").width);
    const cw = Math.ceil(wmax) + 40, ch = Math.ceil(t.size * 1.8 * lines.length) + 40;
    const cv = document.createElement("canvas");
    cv.width = cw;
    cv.height = ch;
    const g = cv.getContext("2d");
    g.font = textFont(t);
    g.fillStyle = "#000";
    g.textBaseline = "alphabetic";
    if (t.outline > 0) {
      g.strokeStyle = "#000";
      g.lineWidth = t.outline;
      g.lineJoin = "round";
    }
    lines.forEach((ln, i) => {
      if (t.outline > 0) g.strokeText(ln, 20, 20 + t.size + i * t.size * 1.28);
      g.fillText(ln, 20, 20 + t.size + i * t.size * 1.28);
    });
    const d = g.getImageData(0, 0, cw, ch);
    const mask = new Uint8Array(cw * ch);
    let minX = cw, maxX = -1, minY = ch, maxY = -1;
    for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) {
      const j = (y * cw + x) * 4;
      const a = d.data[j + 3];
      const lum = d.data[j] * 0.3 + d.data[j + 1] * 0.59 + d.data[j + 2] * 0.11;
      if (a > 40 && lum < 170) {
        mask[y * cw + x] = 1;
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
    if (maxX < 0) return null;
    const m = measureLine(d.data, cw, mask, { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 });
    if (!m) return null;
    return __spreadProps(__spreadValues({}, m), { renderW: maxX - minX + 1, renderH: maxY - minY + 1 });
  }
  function fitTextToLine(t, target) {
    if (!t || !target || !String(t.text).trim()) return;
    const rect = t.boundRect || target.rect || null;
    if (target.inkColor) t.color = `rgb(${target.inkColor.join(",")})`;
    if (target.weight) t.bold = target.weight === "bold";
    const inkH = target.ink ? target.ink.inkH : target.h || 20;
    const strokeTarget = target.strokePx || 0;
    const probe = __spreadProps(__spreadValues({}, t), { size: 40, outline: 0 });
    const pm = measureTextInk(probe);
    const probeInk = pm && pm.inkH ? pm.inkH : 40;
    let size = Math.round(40 * inkH / probeInk);
    size = Math.max(Math.round(inkH * 0.45), Math.min(Math.round(inkH * 2.2), size));
    let outline = 0;
    for (let it = 0; it < 3 && strokeTarget > 0; it++) {
      const m2 = measureTextInk(__spreadProps(__spreadValues({}, t), { size, outline }));
      if (!m2) break;
      const diff = strokeTarget - m2.strokePx;
      if (Math.abs(diff) < 0.25) break;
      outline = Math.max(0, Math.min(4, outline + diff * 0.9));
    }
    if (rect) {
      const floorPx = Math.max(6, Math.round(toImgPx(8)));
      for (let k = 0; k < 8; k++) {
        const m3 = measureTextInk(__spreadProps(__spreadValues({}, t), { size, outline }));
        if (!m3) break;
        if (m3.renderW <= rect.w) break;
        if (size <= floorPx) break;
        size = Math.max(floorPx, Math.floor(size * (rect.w / m3.renderW)));
      }
      t.align = "right";
      t.x = rect.x + rect.w;
      t.y = target.baselineY || Math.round(rect.y + rect.h * 0.82);
    }
    t.size = size;
    t.outline = +outline.toFixed(2);
  }
  function addTextAt(ix, iy) {
    const t = {
      text: "",
      family: S.style.family,
      size: Math.max(S.style.size || 0, defaultTextSize()),
      color: S.style.color,
      bold: S.style.bold,
      align: "right",
      x: ix,
      y: iy
    };
    const e = S.lastErased;
    const near = e && Math.abs(e.y + e.h - iy) < e.h * 2.5;
    if (S.matchStyle && e && e.rect) {
      t.boundRect = __spreadValues({}, e.rect);
      t.align = "right";
      t.x = e.rect.x + e.rect.w;
      t.y = e.baselineY || e.rect.y + e.rect.h * 0.82;
      t.size = Math.max(9, Math.round((e.bodyH || e.rect.h * 0.5) * 1.8));
      t.color = `rgb(${(e.inkColor || e.color).join(",")})`;
      t.bold = e.weight === "bold";
      t.outline = 0;
    } else if (near && S.matchStyle) {
      t.size = Math.max(9, Math.round((e.ink ? e.ink.inkH : e.h) * 0.8));
      t.color = `rgb(${(e.inkColor || e.color).join(",")})`;
      t.bold = e.weight === "bold";
      t.outline = 0;
      t.x = e.x + e.w;
      t.y = e.y + e.h * 0.92;
    } else if (near) {
      t.x = e.x + e.w;
      t.y = e.y + e.h * 0.92;
    }
    ensureReadable(t, true);
    S.texts.push(t);
    S.sel = t;
    syncTextPanel();
    $("#txtInput").focus();
    render();
  }
  function refreshSizeLabel() {
    if (!S.sel) return;
    const shown = Math.max(1, Math.round(screenPx(S.sel.size)));
    $("#fontSize").value = Math.min(+$("#fontSize").max, shown);
    $("#fontSizeVal").textContent = shown;
  }
  function syncTextPanel() {
    const t = S.sel;
    if (!t) return;
    $("#txtInput").value = t.text;
    $("#fontSel").value = t.family;
    const shown = Math.max(1, Math.round(screenPx(t.size)));
    $("#fontSize").value = shown;
    $("#fontSizeVal").textContent = shown;
    $("#boldChk").checked = t.bold;
    document.querySelectorAll(".swatch").forEach((s) => s.classList.toggle("on", s.dataset.c === t.color));
  }
  var pointers = /* @__PURE__ */ new Map();
  var drag = null;
  function pos(e) {
    const r = canvas.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }
  for (const ev of ["touchstart", "touchmove"]) {
    canvas.addEventListener(ev, (e) => {
      if (e.cancelable) e.preventDefault();
    }, { passive: false });
  }
  canvas.addEventListener("pointerdown", (e) => {
    if (!S.img) return;
    canvas.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, pos(e));
    if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      drag = { mode: "pinch", d0: Math.hypot(a.x - b.x, a.y - b.y), s0: S.view.s, mid0: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, v0: __spreadValues({}, S.view) };
      return;
    }
    const p = pos(e);
    const ip = toImage(p.x, p.y);
    if (S.tool === "brush") {
      drag = { mode: "paint", last: ip };
      paintAt(ip);
      return;
    }
    if (S.tool === "detect") {
      const r = S.selRect;
      if (r) {
        const grab = 14 / S.view.s;
        for (const [name, hx, hy] of handlePoints(r)) {
          if (Math.abs(ip.x - hx) <= grab && Math.abs(ip.y - hy) <= grab) {
            drag = { mode: "resize", handle: name, r0: __spreadValues({}, r), start: ip, moved: false };
            return;
          }
        }
        if (ip.x >= r.x && ip.x <= r.x + r.w && ip.y >= r.y && ip.y <= r.y + r.h) {
          drag = { mode: "moveRect", r0: __spreadValues({}, r), start: ip, moved: false };
          return;
        }
      }
      drag = { mode: "pan", start: p, v0: __spreadValues({}, S.view), moved: false, ip, ip0: ip, client: { x: e.clientX, y: e.clientY }, t0: Date.now(), wordCandidate: nearestWord(ip) };
      return;
    }
    if (S.tool === "text") {
      const hit = [...S.texts].reverse().find((t) => {
        const b = measureBox(t);
        return ip.x >= b.x && ip.x <= b.x + b.w && ip.y >= b.y && ip.y <= b.y + b.h;
      });
      if (hit) {
        S.sel = hit;
        syncTextPanel();
        drag = { mode: "moveText", t: hit, dx: ip.x - hit.x, dy: ip.y - hit.y, start: p, moved: false };
        render();
        return;
      }
    }
    {
      const r0 = canvas.getBoundingClientRect();
      S.lastTap = { cssY: Math.round(e.clientY), rectTop: Math.round(r0.top), rectH: Math.round(r0.height), ipY: Math.round(ip.y), viewY: Math.round(S.view.y) };
    }
    drag = { mode: "pan", start: p, v0: __spreadValues({}, S.view), moved: false, ip, ip0: ip, client: { x: e.clientX, y: e.clientY }, t0: Date.now() };
  });
  canvas.addEventListener("pointermove", (e) => {
    if (!S.img || !drag) return;
    const p = pos(e);
    if (pointers.has(e.pointerId)) pointers.set(e.pointerId, p);
    if (drag.mode === "pinch" && pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const k = Math.max(0.2, Math.min(8, d / drag.d0));
      const ns = Math.max(0.05, drag.s0 * k);
      S.view.s = ns;
      S.view.x = mid.x - (drag.mid0.x - drag.v0.x) * (ns / drag.s0);
      S.view.y = mid.y - (drag.mid0.y - drag.v0.y) * (ns / drag.s0);
      render();
      refreshSizeLabel();
      return;
    }
    if (drag.mode === "paint") {
      const ip = toImage(p.x, p.y);
      paintLine(drag.last, ip);
      drag.last = ip;
      return;
    }
    if (drag.mode === "resize" || drag.mode === "moveRect") {
      const ip2 = toImage(p.x, p.y);
      const dx = ip2.x - drag.start.x, dy = ip2.y - drag.start.y;
      if (Math.abs(dx) + Math.abs(dy) > 2) drag.moved = true;
      const r0 = drag.r0;
      if (drag.mode === "moveRect") {
        S.selRect = { x: r0.x + dx, y: r0.y + dy, w: r0.w, h: r0.h };
      } else {
        let { x, y, w, h } = r0;
        const hd = drag.handle;
        if (hd.includes("w")) {
          x = r0.x + dx;
          w = r0.w - dx;
        }
        if (hd.includes("e")) {
          w = r0.w + dx;
        }
        if (hd.includes("n")) {
          y = r0.y + dy;
          h = r0.h - dy;
        }
        if (hd.includes("s")) {
          h = r0.h + dy;
        }
        S.selRect = { x, y, w: Math.max(8, w), h: Math.max(8, h) };
      }
      render();
      return;
    }
    if (drag.mode === "moveText") {
      const ip = toImage(p.x, p.y);
      drag.t.x = ip.x - drag.dx;
      drag.t.y = ip.y - drag.dy;
      drag.moved = true;
      render();
      return;
    }
    if (drag.mode === "pan") {
      if (!S.zoomed) return;
      const dx = p.x - drag.start.x, dy = p.y - drag.start.y;
      if (Math.hypot(dx, dy) > 24) drag.moved = true;
      if (drag.moved) {
        S.view.x = drag.v0.x + dx;
        S.view.y = drag.v0.y + dy;
        render();
      }
    }
  });
  function endPointer(e) {
    pointers.delete(e.pointerId);
    if (!drag) return;
    const d = drag;
    drag = null;
    if (d.mode === "pinch") return;
    const movedFar = d.start ? Math.hypot(d.ip ? d.ip.x - toImage(d.start.x, d.start.y).x : 0, d.ip ? d.ip.y - toImage(d.start.x, d.start.y).y : 0) > 26 / (S.view.s || 1) : false;
    const isTap = !movedFar && (!d.t0 || Date.now() - d.t0 < 500);
    if (d.mode === "pan" && isTap) {
      const ip = d.ip;
      if (S.tool === "detect") {
        const startIp = d.start ? toImage(d.start.x, d.start.y) : ip;
        S.lastTap = { ip: { x: Math.round(startIp.x), y: Math.round(startIp.y) }, moved: !!movedFar, ms: d.t0 ? Date.now() - d.t0 : -1 };
        const w = "wordCandidate" in d && d.wordCandidate ? d.wordCandidate : nearestWord(startIp);
        if (w) {
          const pad = Math.max(2, Math.round(w.h * 0.06));
          S.selRect = { x: w.x - pad, y: w.y - pad, w: w.w + pad * 2, h: w.h + pad * 2 };
          S.selWordRef = w;
        } else {
          S.selRect = emptyBoxAt(startIp);
          S.selWordRef = null;
        }
        const btn = $("#btnEraseSel");
        if (btn) btn.disabled = !S.selRect;
        const info = $("#detectInfo");
        if (info) info.textContent = S.selRect ? "\u062D\u062F\u062F\u062A \u0645\u0633\u0627\u062D\u0629 \u2014 \u0627\u0633\u062D\u0628 \u0645\u0646 \u062C\u0648\u0627\u0647\u0627 \u0623\u0648 \u0645\u0646 \u0627\u0644\u0645\u0642\u0627\u0628\u0636 \u0639\u0634\u0627\u0646 \u062A\u0638\u0628\u0637\u0647\u0627\u060C \u0648\u0628\u0639\u062F\u064A\u0646 \xAB\u0627\u0645\u0633\u062D \u0627\u0644\u0645\u0633\u0627\u062D\u0629\xBB" : "\u062F\u0648\u0633 \u0639\u0644\u0649 \u0623\u064A \u0643\u0644\u0645\u0629 \u062A\u062D\u062F\u062F\u0647\u0627\u060C \u0623\u0648 \u0627\u0633\u062D\u0628 \u0625\u0635\u0628\u0639\u0643 \u0639\u0644\u0649 \u0627\u0644\u0635\u0648\u0631\u0629";
        render();
      } else if (S.tool === "text") {
        let p0 = d.ip0 || ip;
        if (d.client) {
          const r = canvas.getBoundingClientRect();
          p0 = toImage(d.client.x - r.left, d.client.y - r.top);
        }
        addTextAt(p0.x, p0.y);
      }
    }
  }
  canvas.addEventListener("pointerup", endPointer);
  canvas.addEventListener("pointercancel", endPointer);
  function paintAt(ip) {
    const cx = S.maskCanvas.getContext("2d");
    cx.fillStyle = "#ff3c3c";
    cx.beginPath();
    cx.arc(ip.x, ip.y, S.brushSize / 2, 0, Math.PI * 2);
    cx.fill();
    const r = S.brushSize / 2;
    const x0 = Math.max(0, Math.floor(ip.x - r)), x1 = Math.min(S.img.w - 1, Math.ceil(ip.x + r));
    const y0 = Math.max(0, Math.floor(ip.y - r)), y1 = Math.min(S.img.h - 1, Math.ceil(ip.y + r));
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const dx = x - ip.x, dy = y - ip.y;
      if (dx * dx + dy * dy <= r * r) S.brushMask[y * S.img.w + x] = 1;
    }
    render();
  }
  function paintLine(a, b) {
    const dist = Math.hypot(b.x - a.x, b.y - a.y);
    const steps = Math.max(1, Math.ceil(dist / (S.brushSize * 0.3)));
    for (let i = 1; i <= steps; i++) {
      paintAt({ x: a.x + (b.x - a.x) * (i / steps), y: a.y + (b.y - a.y) * (i / steps) });
    }
  }
  function flatten() {
    const c = document.createElement("canvas");
    c.width = S.img.w;
    c.height = S.img.h;
    const cx = c.getContext("2d");
    cx.drawImage(S.imgCanvas, 0, 0);
    for (const t of S.texts) {
      if (!t.text) continue;
      cx.save();
      cx.font = textFont(t);
      cx.fillStyle = t.color;
      cx.textAlign = t.align || "right";
      cx.textBaseline = "alphabetic";
      cx.direction = "rtl";
      const lines = String(t.text).split("\n");
      const lh = t.size * 1.28;
      lines.forEach((ln, i) => cx.fillText(ln, t.x, t.y + i * lh));
      cx.restore();
    }
    return c;
  }
  function download(blob, name) {
    const file = new File([blob], name, { type: blob.type });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      navigator.share({ files: [file], title: name }).catch(() => {
        const a2 = document.createElement("a");
        a2.href = URL.createObjectURL(blob);
        a2.download = name;
        a2.click();
        setTimeout(() => URL.revokeObjectURL(a2.href), 8e3);
      });
      return;
    }
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 8e3);
  }
  function stamp() {
    const d = /* @__PURE__ */ new Date();
    const p = (n) => String(n).padStart(2, "0");
    return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`;
  }
  async function exportImage(kind) {
    if (!S.img) return;
    busy(true, kind === "pdf" ? "\u062C\u0627\u0631\u064A \u062A\u062C\u0647\u064A\u0632 PDF\u2026" : "\u062C\u0627\u0631\u064A \u062A\u062C\u0647\u064A\u0632 \u0627\u0644\u0635\u0648\u0631\u0629\u2026");
    await nextFrame();
    try {
      const c = flatten();
      if (kind === "png") {
        const blob = await new Promise((r) => c.toBlob(r, "image/png"));
        download(blob, `clean-${stamp()}.png`);
      } else {
        const blob = await new Promise((r) => c.toBlob(r, "image/jpeg", 0.93));
        const bytes = new Uint8Array(await blob.arrayBuffer());
        const pdf = buildPdf(bytes, c.width, c.height);
        download(new Blob([pdf], { type: "application/pdf" }), `clean-${stamp()}.pdf`);
      }
      toast(kind === "pdf" ? "\u062A\u0645 \u062A\u062C\u0647\u064A\u0632 PDF" : "\u062A\u0645 \u062A\u062C\u0647\u064A\u0632 \u0627\u0644\u0635\u0648\u0631\u0629");
    } catch (e) {
      console.error(e);
      toast("\u0627\u0644\u062A\u0635\u062F\u064A\u0631 \u0641\u0634\u0644");
    } finally {
      busy(false);
    }
  }
  function buildColors() {
    const cols = ["#151515", "#33475b", "#1a2f6b", "#8b1a1a", "#0f5132", "#6b3fa0"];
    const box = $("#colors");
    box.innerHTML = "";
    for (const c of cols) {
      const b = document.createElement("button");
      b.className = "swatch";
      b.style.background = c;
      b.dataset.c = c;
      b.onclick = () => {
        S.style.color = c;
        if (S.sel) {
          S.sel.color = c;
        }
        document.querySelectorAll(".swatch").forEach((s) => s.classList.toggle("on", s.dataset.c === c));
        render();
      };
      box.appendChild(b);
    }
  }
  function on(id, ev, fn) {
    const el = $("#" + id);
    if (el) el[ev] = fn;
  }
  function wire() {
    const pickFile = (mode) => {
      S.pendingMode = mode;
      $("#fileInput").click();
    };
    on("btnModeDetect", "onclick", () => pickFile("detect"));
    on("btnModeText", "onclick", () => pickFile("text"));
    on("btnPick", "onclick", () => pickFile("detect"));
    $("#btnNew").onclick = () => $("#fileInput").click();
    $("#fileInput").onchange = (e) => {
      const f = e.target.files[0];
      if (f) loadFile(f);
      e.target.value = "";
    };
    $("#btnDemo").onclick = async () => {
      busy(true, "\u062C\u0627\u0631\u064A \u062A\u062D\u0645\u064A\u0644 \u0627\u0644\u0646\u0645\u0648\u0630\u062C\u2026");
      try {
        const c = await decodeToCanvas(await (await fetch("samples/demo-paper.jpg")).blob());
        setImage({ w: c.width, h: c.height, data: c.getContext("2d").getImageData(0, 0, c.width, c.height).data });
        $("#fileName").textContent = "\u0646\u0645\u0648\u0630\u062C";
      } catch (e) {
        toast("\u0627\u0644\u0646\u0645\u0648\u0630\u062C \u0645\u0634 \u0645\u062A\u0627\u062D");
      }
      busy(false);
    };
    document.querySelectorAll(".tool[data-tool]").forEach((b) => {
      b.onclick = () => setTool(b.dataset.tool);
    });
    $("#btnUndo").onclick = undo;
    $("#btnOrig").onclick = () => {
      S.showOrig = !S.showOrig;
      $("#btnOrig").classList.toggle("on", S.showOrig);
      render();
    };
    $("#btnZoom").onclick = () => {
      if (!S.img) return;
      const r = canvas.getBoundingClientRect();
      if (S.zoomed) {
        fitView();
      } else {
        S.view.s = Math.min(8, S.view.s * 2.4);
        S.view.x = r.width / 2 - S.img.w * S.view.s / 2;
        S.view.y = r.height / 2 - S.img.h * S.view.s / 2;
        S.zoomed = true;
      }
      $("#btnZoom").classList.toggle("on", S.zoomed);
      render();
      refreshSizeLabel();
    };
    $("#btnEraseSel").onclick = () => {
      const r = S.selRect;
      if (!r) {
        toast("\u062D\u062F\u062F \u0645\u0633\u0627\u062D\u0629 \u0627\u0644\u0623\u0648\u0644");
        return;
      }
      const x0 = Math.max(0, Math.round(r.x)), y0 = Math.max(0, Math.round(r.y));
      const x1 = Math.min(S.img.w - 1, Math.round(r.x + r.w)), y1 = Math.min(S.img.h - 1, Math.round(r.y + r.h));
      const mask = new Uint8Array(S.img.w * S.img.h);
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) mask[y * S.img.w + x] = 1;
      const box = { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
      const m = measureLine(S.img.data, S.img.w, S.detectMask, box);
      const info = {
        box,
        h: box.h,
        x: box.x,
        y: box.y,
        w: box.w,
        ink: m || null,
        inkColor: m ? m.colorDeep : [30, 30, 30],
        strokePx: m ? m.strokePx : 0,
        weight: m ? m.weight : "regular",
        baselineY: m ? m.baselineY : Math.round(box.y + box.h * 0.8),
        bodyH: m ? m.medCompH : Math.round(box.h * 0.55),
        rect: { x: box.x, y: box.y, w: box.w, h: box.h }
      };
      S.selRect = null;
      $("#btnEraseSel").disabled = true;
      applyErase(mask, info);
    };
    $("#btnEraseAll").onclick = () => {
      if (confirm("\u062A\u0645\u0633\u062D \u0643\u0644 \u0627\u0644\u0646\u0635 \u0627\u0644\u0645\u0643\u0634\u0648\u0641\u061F")) eraseAllBoxes();
    };
    $("#btnDetectOff").onclick = () => {
      S.boxes = [];
      setTool(null);
      render();
    };
    $("#txtInput").oninput = (e) => {
      if (!S.sel) return;
      S.sel.text = e.target.value;
      if (S.matchStyle && S.lastErased && !S.sel.userSized && S.sel.text.trim()) {
        try {
          fitTextToLine(S.sel, S.lastErased);
          S.sel.fitted = true;
        } catch (err) {
          console.warn("fit failed", err);
        }
        ensureReadable(S.sel, true);
        syncTextPanel();
      }
      e.target.style.height = "auto";
      e.target.style.height = Math.min(120, e.target.scrollHeight) + "px";
      render();
    };
    $("#fontSel").onchange = (e) => {
      S.style.family = e.target.value;
      if (S.sel) S.sel.family = e.target.value;
      render();
    };
    $("#fontSize").oninput = (e) => {
      const shown = +e.target.value;
      const px = Math.max(1, Math.round(toImgPx(shown)));
      S.style.size = px;
      $("#fontSizeVal").textContent = shown;
      if (S.sel) {
        S.sel.size = px;
        S.sel.userSized = true;
      }
      render();
    };
    $("#boldChk").onchange = (e) => {
      S.style.bold = e.target.checked;
      if (S.sel) S.sel.bold = e.target.checked;
      render();
    };
    $("#btnDelText").onclick = () => {
      if (!S.sel) return;
      S.texts = S.texts.filter((t) => t !== S.sel);
      S.sel = null;
      render();
    };
    $("#btnDoneText").onclick = () => {
      S.sel = null;
      const active = document.activeElement;
      if (active && active.blur) active.blur();
      const inp = $("#txtInput");
      if (inp) inp.blur();
      setTool(null);
      S.selRect = null;
      if (window.visualViewport) {
        setTimeout(() => {
          resize();
          if (S.img) fitView();
          render();
        }, 60);
      }
      render();
      toast("\u0627\u0644\u0646\u0635 \u0627\u062A\u062B\u0628\u062A \u0639\u0644\u0649 \u0627\u0644\u0635\u0648\u0631\u0629");
    };
    $("#btnMatch").onclick = () => {
      if (!S.lastErased) {
        toast("\u0627\u0645\u0633\u062D \u0633\u0637\u0631 \u0627\u0644\u0623\u0648\u0644 \u0648\u0628\u0639\u062F\u0647\u0627 \u0627\u0643\u062A\u0628 \u0645\u0643\u0627\u0646\u0647");
        return;
      }
      const e = S.lastErased;
      S.style.size = Math.max(9, Math.round((e.ink ? e.ink.inkH : e.h) * 0.92));
      S.style.color = `rgb(${(e.inkColor || e.color).join(",")})`;
      if (!S.sel) addTextAt(e.x + e.w, e.y + e.h * 0.92);
      S.sel.size = S.style.size;
      S.sel.color = S.style.color;
      S.sel.x = e.x + e.w;
      S.sel.y = e.y + e.h * 0.92;
      S.sel.bold = e.weight === "bold";
      fitTextToLine(S.sel, e);
      ensureReadable(S.sel, true);
      S.style.size = S.sel.size;
      $("#boldChk").checked = S.sel.bold;
      const shown = Math.max(1, Math.round(screenPx(S.sel.size)));
      $("#fontSize").value = shown;
      $("#fontSizeVal").textContent = shown;
      render();
    };
    function startTextInErased(match) {
      const e = S.lastErased;
      S.matchStyle = !!match;
      $("#askMatch").classList.add("hidden");
      setTool("text");
      if (!e || !e.rect) {
        toast("\u062F\u0648\u0633 \u0639\u0644\u0649 \u0627\u0644\u0645\u0643\u0627\u0646 \u0627\u0644\u0644\u064A \u0639\u0627\u064A\u0632 \u062A\u0643\u062A\u0628 \u0641\u064A\u0647");
        return;
      }
      const ix = e.rect.x + e.rect.w;
      const iy = e.baselineY || Math.round(e.rect.y + e.rect.h * 0.82);
      addTextAt(ix, iy);
      const t = S.sel;
      if (!t) {
        toast("\u062F\u0648\u0633 \u0639\u0644\u0649 \u0627\u0644\u0645\u0643\u0627\u0646 \u0627\u0644\u0644\u064A \u0639\u0627\u064A\u0632 \u062A\u0643\u062A\u0628 \u0641\u064A\u0647");
        return;
      }
      if (!match) {
        t.size = Math.max(S.style.size || 0, defaultTextSize());
        t.color = S.style.color;
        t.bold = S.style.bold;
        t.outline = 0;
        t.x = ix;
        t.y = iy;
      }
      ensureReadable(t, false);
      S.style.size = t.size;
      syncTextPanel();
      render();
      const inp = $("#txtInput");
      if (inp) {
        try {
          inp.focus();
        } catch (err) {
        }
      }
      toast(match ? "\u0627\u0643\u062A\u0628 \u2014 \u0647\u064A\u0627\u062E\u062F \u0646\u0641\u0633 \u0627\u0644\u0645\u0642\u0627\u0633 \u0648\u0627\u0644\u0644\u0648\u0646" : "\u0627\u0643\u062A\u0628 \u2014 \u0628\u0645\u0642\u0627\u0633 \u0645\u0646 \u0627\u0644\u0635\u0648\u0631\u0629");
    }
    $("#askYes").onclick = () => startTextInErased(true);
    $("#askNo").onclick = () => startTextInErased(false);
    $("#btnExport").onclick = () => {
      const box = document.createElement("div");
      box.className = "toast export-menu";
      box.innerHTML = '<b style="display:block;margin-bottom:8px">\u062A\u0635\u062F\u064A\u0631</b>';
      const mk = (label, fn) => {
        const b = document.createElement("button");
        b.className = "small-btn";
        b.textContent = label;
        b.style.margin = "4px";
        b.onclick = () => {
          box.remove();
          fn();
        };
        box.appendChild(b);
      };
      mk("\u0635\u0648\u0631\u0629 PNG (\u0628\u0623\u0628\u0639\u0627\u062F \u0627\u0644\u0635\u0648\u0631\u0629)", () => exportImage("png"));
      mk("\u0645\u0644\u0641 PDF", () => exportImage("pdf"));
      box.style.cursor = "pointer";
      $("#stage").appendChild(box);
      setTimeout(() => box.remove(), 6e3);
    };
  }
  window.__app = { S, screenPx, minImageSize, defaultTextSize, ensureReadable, refreshSizeLabel, measureBox, measureTextInk, fitTextToLine, dbgDrag: () => drag && { mode: drag.mode, handle: drag.handle, moved: drag.moved }, setLevelCap: (c) => {
    S.levelCap = c;
  }, flatten, setTool, eraseBox, addTextAt, render, applyErase, maskFromBoxes, detectText, removeText, exportImage, fitSelected: () => {
    if (S.sel && S.lastErased) fitTextToLine(S.sel, S.lastErased);
    render();
  }, fitTextToLine, measureLine };
  function keepPanelAboveKeyboard() {
    const vv = window.visualViewport;
    if (!vv) return;
    const apply = () => {
      const hidden = Math.max(0, window.innerHeight - vv.height - vv.offsetTop);
      document.documentElement.style.setProperty("--kb", hidden + "px");
      updateBottomStack();
    };
    vv.addEventListener("resize", apply);
    vv.addEventListener("scroll", apply);
    apply();
  }
  (async function boot() {
    buildColors();
    wire();
    keepPanelAboveKeyboard();
    resize();
    updateBottomStack();
    await loadFonts();
    document.querySelectorAll(".swatch")[0].classList.add("on");
    const q = new URLSearchParams(location.search);
    if (q.get("img")) {
      try {
        const c = await decodeToCanvas(await (await fetch(q.get("img"))).blob());
        setImage({ w: c.width, h: c.height, data: c.getContext("2d").getImageData(0, 0, c.width, c.height).data });
        $("#fileName").textContent = q.get("img").split("/").pop();
      } catch (e) {
        console.warn(e);
      }
    }
  })();
})();
