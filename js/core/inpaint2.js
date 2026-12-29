// Stronger text removal: port of the reference engine (clean.py) to plain JS.
// Works on the bounding box of the mask only, so a long text line costs
// milliseconds, not seconds.
//
// Steps, in the order that matters:
//   1. paper estimate: grey closing with a kernel wider than a stroke, which
//      removes ink and rules and keeps the paper's own shading
//   2. ink-free boundary: the closing, de-biased by the offset measured on
//      clean paper around the mask
//   3. fill: start from the boundary, relax coarse-to-fine inside the mask
//   4. Poisson correction: Laplacian of the fill matched to the paper, so the
//      lighting gradient carries across a long erased line instead of a band
//   5. grain: high frequencies copied from clean paper nearby

function boxBlur(src, w, h, r, out) {
  const tmp = out || new Float32Array(w * h);
  const dst = new Float32Array(w * h);
  const win = 2 * r + 1;
  // horizontal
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
  // vertical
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

// grey closing with a square kernel (separable: max pass then min pass)
function greyClose(src, w, h, k) {
  const r = Math.max(1, Math.floor(k / 2));
  const a = new Float32Array(w * h);
  const b = new Float32Array(w * h);
  const c = new Float32Array(w * h);
  // dilate H
  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      let m = -1e9;
      const x0 = Math.max(0, x - r), x1 = Math.min(w - 1, x + r);
      for (let xx = x0; xx <= x1; xx++) if (src[row + xx] > m) m = src[row + xx];
      a[row + x] = m;
    }
  }
  // dilate V
  for (let x = 0; x < w; x++) {
    for (let y = 0; y < h; y++) {
      let m = -1e9;
      const y0 = Math.max(0, y - r), y1 = Math.min(h - 1, y + r);
      for (let yy = y0; yy <= y1; yy++) { const v = a[yy * w + x]; if (v > m) m = v; }
      b[y * w + x] = m;
    }
  }
  // erode H
  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      let m = 1e9;
      const x0 = Math.max(0, x - r), x1 = Math.min(w - 1, x + r);
      for (let xx = x0; xx <= x1; xx++) if (b[row + xx] < m) m = b[row + xx];
      c[row + x] = m;
    }
  }
  // erode V
  for (let x = 0; x < w; x++) {
    for (let y = 0; y < h; y++) {
      let m = 1e9;
      const y0 = Math.max(0, y - r), y1 = Math.min(h - 1, y + r);
      for (let yy = y0; yy <= y1; yy++) { const v = c[yy * w + x]; if (v < m) m = v; }
      a[y * w + x] = m;
    }
  }
  return a;
}

function downsample(src, w, h, nw, nh) {
  const out = new Float32Array(nw * nh);
  for (let y = 0; y < nh; y++) {
    const sy0 = Math.floor(y * h / nh), sy1 = Math.max(sy0 + 1, Math.floor((y + 1) * h / nh));
    for (let x = 0; x < nw; x++) {
      const sx0 = Math.floor(x * w / nw), sx1 = Math.max(sx0 + 1, Math.floor((x + 1) * w / nw));
      let s = 0, n = 0;
      for (let yy = sy0; yy < sy1; yy++) for (let xx = sx0; xx < sx1; xx++) { s += src[yy * w + xx]; n++; }
      out[y * nw + x] = n ? s / n : 0;
    }
  }
  return out;
}

function upsample(src, sw, sh, w, h) {
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const fy = (y + 0.5) * sh / h - 0.5;
    const y0 = Math.max(0, Math.min(sh - 1, Math.floor(fy)));
    const y1 = Math.max(0, Math.min(sh - 1, y0 + 1));
    const ty = Math.max(0, Math.min(1, fy - y0));
    for (let x = 0; x < w; x++) {
      const fx = (x + 0.5) * sw / w - 0.5;
      const x0 = Math.max(0, Math.min(sw - 1, Math.floor(fx)));
      const x1 = Math.max(0, Math.min(sw - 1, x0 + 1));
      const tx = Math.max(0, Math.min(1, fx - x0));
      const a = src[y0 * sw + x0], b = src[y0 * sw + x1];
      const c = src[y1 * sw + x0], d = src[y1 * sw + x1];
      out[y * w + x] = (a * (1 - tx) + b * tx) * (1 - ty) + (c * (1 - tx) + d * tx) * ty;
    }
  }
  return out;
}

export function removeTextStrong(img, mask, opts = {}) {
  const w = img.w, h = img.h;
  const src = img.data;

  // --- mask bbox, plus room for the paper ring we sample from
  let minX = w, maxX = -1, minY = h, maxY = -1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (!mask[y * w + x]) continue;
      if (x < minX) minX = x; if (x > maxX) maxX = x;
      if (y < minY) minY = y; if (y > maxY) maxY = y;
    }
  }
  if (maxX < 0) return src;

  // keep table rules: never fill a pixel that belongs to a long straight line
  const m2 = new Uint8Array(w * h);
  m2.set(mask);
  if (opts.rules && opts.rules.length) {
    for (const r of opts.rules) {
      if (r.horizontal) {
        for (let x = Math.max(0, r.x); x <= Math.min(w - 1, r.x + r.w); x++) {
          for (let y = Math.max(0, r.y - 1); y <= Math.min(h - 1, r.y + r.h); y++) m2[y * w + x] = 0;
        }
      } else {
        for (let y = Math.max(0, r.y); y <= Math.min(h - 1, r.y + r.h); y++) {
          for (let x = Math.max(0, r.x - 1); x <= Math.min(w - 1, r.x + r.w); x++) m2[y * w + x] = 0;
        }
      }
    }
  }

  const margin = Math.max(18, Math.round(0.02 * Math.max(w, h)));
  const cx0 = Math.max(0, minX - margin), cy0 = Math.max(0, minY - margin);
  const cx1 = Math.min(w - 1, maxX + margin), cy1 = Math.min(h - 1, maxY + margin);
  const cw = cx1 - cx0 + 1, ch = cy1 - cy0 + 1;

  // crop planes
  const R = new Float32Array(cw * ch), G = new Float32Array(cw * ch), B = new Float32Array(cw * ch);
  const cm = new Uint8Array(cw * ch);
  for (let y = 0; y < ch; y++) {
    for (let x = 0; x < cw; x++) {
      const si = ((y + cy0) * w + (x + cx0)) * 4, ci = y * cw + x;
      R[ci] = src[si]; G[ci] = src[si + 1]; B[ci] = src[si + 2];
      cm[ci] = m2[(y + cy0) * w + (x + cx0)];
    }
  }
  // work on ink-free luminance for the structural decisions
  const lum = new Float32Array(cw * ch);
  for (let i = 0; i < lum.length; i++) lum[i] = R[i] * 0.299 + G[i] * 0.587 + B[i] * 0.114;

  // --- 1. paper estimate (closing removes strokes and rules)
  let k = Math.round(0.014 * Math.max(w, h)) | 1;
  k = Math.max(9, Math.min(41, k));
  const paperL = greyClose(lum, cw, ch, k);
  const sigR = Math.max(2, Math.round(0.004 * Math.max(w, h)));
  const paperBlur = boxBlur(paperL, cw, ch, sigR);

  // --- 2. ink-free boundary, de-biased on clean paper
  const valid = new Float32Array(cw * ch);
  for (let i = 0; i < lum.length; i++) valid[i] = (!cm[i] && lum[i] > paperBlur[i] - 8) ? 1 : 0;
  const bR = Math.max(4, Math.round(0.012 * Math.max(cw, ch)));
  const outPlanes = [];
  for (const plane of [R, G, B]) {
    const delta = new Float32Array(cw * ch);
    for (let i = 0; i < delta.length; i++) delta[i] = (plane[i] - paperBlur[i]) * valid[i];
    const num = boxBlur(delta, cw, ch, bR);
    const den = boxBlur(valid, cw, ch, bR);
    const boundary = new Float32Array(cw * ch);
    for (let i = 0; i < boundary.length; i++) boundary[i] = paperBlur[i] + (den[i] > 1e-3 ? num[i] / den[i] : 0);
    outPlanes.push(boundary);
  }

  // --- 3 + 4. relax inside the mask, then Poisson to keep the paper's gradient
  const filled = outPlanes.map((boundary, ch3) => {
    const plane = [R, G, B][ch3];
    const out = new Float32Array(cw * ch);
    out.set(boundary);
    // coarse-to-fine smoothing so the fill has no streaks
    const levels = [4, 2];
    for (const step of levels) {
      const nw = Math.max(4, Math.round(cw / step)), nh = Math.max(4, Math.round(ch / step));
      const small = downsample(out, cw, ch, nw, nh);
      const sm = new Uint8Array(nw * nh);
      for (let y = 0; y < nh; y++) for (let x = 0; x < nw; x++) {
        const sx = Math.min(cw - 1, Math.floor((x + 0.5) * cw / nw));
        const sy = Math.min(ch - 1, Math.floor((y + 0.5) * ch / nh));
        sm[y * nw + x] = cm[sy * cw + sx];
      }
      let cur = small;
      for (let it = 0; it < 12; it++) {
        const bl = boxBlur(cur, nw, nh, 1);
        for (let i = 0; i < cur.length; i++) if (sm[i]) cur[i] = bl[i];
      }
      const up = upsample(cur, nw, nh, cw, ch);
      for (let i = 0; i < out.length; i++) if (cm[i]) out[i] = up[i];
    }
    // Poisson: Laplacian(u) = Laplacian(boundary) inside the mask, u = boundary outside
    const sizes = [];
    let nw0 = cw, nh0 = ch;
    while (Math.max(nw0, nh0) > 96 && sizes.length < 3) {
      nw0 = Math.max(8, Math.round(nw0 / 2)); nh0 = Math.max(8, Math.round(nh0 / 2));
      sizes.push([nw0, nh0]);
    }
    sizes.reverse(); sizes.push([cw, ch]);
    let u = null, prevSize = null;
    for (const [nw, nh] of sizes) {
      const gs = downsample(boundary, cw, ch, nw, nh);
      const mm = new Uint8Array(nw * nh);
      for (let y = 0; y < nh; y++) for (let x = 0; x < nw; x++) {
        const sx = Math.min(cw - 1, Math.floor((x + 0.5) * cw / nw));
        const sy = Math.min(ch - 1, Math.floor((y + 0.5) * ch / nh));
        mm[y * nw + x] = cm[sy * cw + sx];
      }
      let cur = u && prevSize ? upsample(u, prevSize[0], prevSize[1], nw, nh) : Float32Array.from(gs);
      const W2 = nw + 2;
      const up2 = new Float32Array(W2 * (nh + 2));
      const gp = new Float32Array(W2 * (nh + 2));
      for (let y = 0; y < nh; y++) {
        for (let x = 0; x < nw; x++) {
          gp[(y + 1) * W2 + (x + 1)] = gs[y * nw + x];
        }
      }
      const iters = 50;
      for (let it = 0; it < iters; it++) {
        for (let y = 0; y < nh; y++) {
          for (let x = 0; x < nw; x++) up2[(y + 1) * W2 + (x + 1)] = cur[y * nw + x];
        }
        for (let y = 0; y < nh; y++) {
          for (let x = 0; x < nw; x++) {
            const i = y * nw + x;
            if (!mm[i]) continue;
            const p = (y + 1) * W2 + (x + 1);
            const su = up2[p - 1] + up2[p + 1] + up2[p - W2] + up2[p + W2];
            const sg = gp[p - 1] + gp[p + 1] + gp[p - W2] + gp[p + W2];
            cur[i] = (su + 4 * gs[i] - sg) / 4;
          }
        }
      }
      u = cur; prevSize = [nw, nh];
    }
    if (u) {
      const last = sizes[sizes.length - 1];
      const up = upsample(u, last[0], last[1], cw, ch);
      for (let i = 0; i < out.length; i++) if (cm[i]) out[i] = up[i];
    }
    return out;
  });

  // --- 4b. level match: force the erased area to the paper brightness of its
  // own column. This is what kills the light band on long lines and the faint
  // ghost of the old letters: whatever the fill guessed, the paper level wins.
  {
    const lumFill = new Float32Array(cw * ch);
    for (let i = 0; i < lumFill.length; i++) {
      lumFill[i] = filled[0][i] * 0.299 + filled[1][i] * 0.587 + filled[2][i] * 0.114;
    }
    const lowFill = boxBlur(lumFill, cw, ch, 4);
    // per-column paper level from clean pixels in that column
    const colLevel = new Float32Array(cw);
    const colKnown = new Uint8Array(cw);
    for (let x = 0; x < cw; x++) {
      const vals = [];
      for (let y = 0; y < ch; y++) {
        const i = y * cw + x;
        if (cm[i] || !valid[i]) continue;
        vals.push(lum[i]);
      }
      if (vals.length >= 3) {
        vals.sort((a, b) => a - b);
        colLevel[x] = vals[vals.length >> 1];
        colKnown[x] = 1;
      }
    }
    // fill gaps between known columns
    let lastKnown = -1;
    for (let x = 0; x < cw; x++) {
      if (colKnown[x]) lastKnown = x;
      else if (lastKnown >= 0) colLevel[x] = colLevel[lastKnown];
    }
    for (let x = cw - 1; x >= 0; x--) {
      if (!colKnown[x] && x + 1 < cw) colLevel[x] = colLevel[x + 1];
    }
    const colSmooth = boxBlur(colLevel, cw, 1, 10);
    for (let y = 0; y < ch; y++) {
      for (let x = 0; x < cw; x++) {
        const i = y * cw + x;
        if (!cm[i]) continue;
        let d = colSmooth[x] - lowFill[i];
        if (d > 26) d = 26; else if (d < -26) d = -26;
        for (const plane of filled) plane[i] += d;
      }
    }
  }

  // --- 5. grain: real paper texture copied from clean pixels in the same
  // column, so the erased area is not a smooth patch
  {
    const seed = 12345;
    let rnd = seed;
    const rand = () => ((rnd = (rnd * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
    const lumFill = new Float32Array(cw * ch);
    for (let i = 0; i < lumFill.length; i++) {
      lumFill[i] = filled[0][i] * 0.299 + filled[1][i] * 0.587 + filled[2][i] * 0.114;
    }
    const lowFill = boxBlur(lumFill, cw, ch, 2);
    // clean rows per column (paper only, never ink)
    const colRows = [];
    for (let x = 0; x < cw; x++) {
      const rows = [];
      for (let y = 0; y < ch; y++) {
        const i = y * cw + x;
        if (!cm[i] && valid[i]) rows.push(y);
      }
      colRows.push(rows);
    }
    for (let y = 0; y < ch; y++) {
      for (let x = 0; x < cw; x++) {
        const i = y * cw + x;
        if (!cm[i]) continue;
        const rows = colRows[x];
        if (!rows || rows.length < 4) continue;
        // take the high-frequency detail of a nearby clean pixel in this column
        const pick = rows[Math.floor(rand() * rows.length)];
        const hf = lumFill[pick * cw + x] - lowFill[pick * cw + x];
        for (const plane of filled) plane[i] += hf;
      }
    }
  }

  // write back
  const outData = new Uint8ClampedArray(src.length);
  outData.set(src);
  for (let y = 0; y < ch; y++) {
    for (let x = 0; x < cw; x++) {
      const ci = y * cw + x;
      if (!cm[ci]) continue;
      const si = ((y + cy0) * w + (x + cx0)) * 4;
      outData[si] = filled[0][ci];
      outData[si + 1] = filled[1][ci];
      outData[si + 2] = filled[2][ci];
    }
  }
  return outData;
}

// Post-correction for any fill: pull the erased area to the paper brightness of
// its own column, so a long erased line does not read as a band and a small
// patch does not read as a rectangle. Cheap, and safe to run after the main
// engine because it only touches masked pixels.
export function levelMatch(img, mask, opts = {}) {
  const w = img.w, h = img.h, src = img.data;
  let minX = w, maxX = -1, minY = h, maxY = -1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (!mask[y * w + x]) continue;
      if (x < minX) minX = x; if (x > maxX) maxX = x;
      if (y < minY) minY = y; if (y > maxY) maxY = y;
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

  // paper level per column, learned from clean pixels in that column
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
      // upper half only: ink-free paper, never a leftover stroke
      colLevel[x] = vals[Math.floor(vals.length * 0.7)];
      known[x] = 1;
    }
  }
  let last = -1;
  for (let x = 0; x < cw; x++) { if (known[x]) last = x; else if (last >= 0) colLevel[x] = colLevel[last]; }
  for (let x = cw - 1; x >= 0; x--) if (!known[x] && x + 1 < cw) colLevel[x] = colLevel[x + 1];
  const colSmooth = boxBlur(colLevel, cw, 1, Math.max(6, Math.round(cw * 0.05)));

  const out = new Uint8ClampedArray(src);
  const cap = opts.cap ?? 22;
  for (let y = 0; y < ch; y++) {
    for (let x = 0; x < cw; x++) {
      const i = y * cw + x;
      if (!cm[i]) continue;
      let d = colSmooth[x] - low[i];
      if (d > cap) d = cap; else if (d < -cap) d = -cap;
      const si = ((y + cy0) * w + (x + cx0)) * 4;
      out[si] = src[si] + d;
      out[si + 1] = src[si + 1] + d;
      out[si + 2] = src[si + 2] + d;
    }
  }
  return out;
}
