import { detectText, dilate, boxInkColor } from './core/imgproc.js?v=12';
import { measureLine } from './core/typometry.js?v=12';
import { levelMatch } from './core/inpaint2.js?v=12';
import { removeText } from './core/inpaint.js?v=12';
import { buildPdf } from './core/pdf.js?v=12';

const $ = s => document.querySelector(s);
const canvas = $('#view');
const ctx = canvas.getContext('2d', { willReadFrequently: true });

const S = {
  img: null,          // {w,h,data}
  imgCanvas: null,    // offscreen canvas mirror of img
  boxes: [],
  detectMask: null,
  inkMask: null,
  rules: null,
  brushMask: null,    // Uint8Array at image scale
  maskCanvas: null,
  texts: [],
  sel: null,
  tool: null,
  view: { s: 1, x: 0, y: 0 },
  undo: [],
  lastErased: null,
  brushSize: 24,
  style: { family: 'Scheherazade New', size: 28, color: '#151515', bold: false, align: 'right' },
  dpr: Math.min(2, window.devicePixelRatio || 1),
  zoomed: false,
};

// every family is SIL OFL 1.1, bundled locally; regular + bold are registered
// as two faces so the bold button really changes the drawn text
const FONTS = ['Scheherazade New', 'Noto Sans Arabic', 'Noto Sans'];

/* ---------- text size: image pixels, but judged by what the eye sees ---------- */
// a new text smaller than this on screen reads as a faint or "transparent" line
const MIN_SCREEN_PX = 12;
const viewScale = () => (S.view && S.view.s) || 1;
const screenPx = imgPx => imgPx * viewScale();
const toImgPx = cssPx => cssPx / Math.max(0.05, viewScale());
// the smallest image-pixel size that still shows up at 12 CSS px on this screen
const minImageSize = () => Math.max(6, Math.ceil(MIN_SCREEN_PX / Math.max(0.05, viewScale())));

// default size comes from the picture, never from a fixed number: the body of
// the line that was just erased, else 2.5% of the image height
function defaultTextSize() {
  const e = S.lastErased;
  const body = e && (e.bodyH || (e.ink && e.ink.medCompH));
  const px = body ? Math.round(body * 1.8) : (S.img ? Math.round(S.img.h * 0.025) : 28);
  return Math.max(6, px);
}

// grow a text until it is readable on screen; returns true when it changed
function ensureReadable(t, warn) {
  if (!t) return false;
  const minPx = minImageSize();
  if (t.size >= minPx) return false;
  t.size = minPx;
  if (warn) toast(`كبّرت الخط تلقائيًا: ${Math.round(screenPx(t.size))} بكسل على الشاشة`);
  return true;
}

/* ---------- helpers ---------- */
function toast(msg, ms = 2200) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.remove('hidden');
  clearTimeout(t._h);
  t._h = setTimeout(() => t.classList.add('hidden'), ms);
}
function busy(on, text = 'جاري المعالجة…') {
  $('#busyText').textContent = text;
  $('#busy').classList.toggle('hidden', !on);
}
const nextFrame = () => new Promise(r => requestAnimationFrame(() => setTimeout(r, 0)));

async function loadFonts() {
  // [family, regular file, bold file] — the bold file is optional
  const list = [
    ['Scheherazade New', 'fonts/ScheherazadeNew-Regular.woff2', 'fonts/ScheherazadeNew-Bold.woff2'],
    ['Noto Sans Arabic', 'fonts/NotoSansArabic.ttf', null],
    ['Noto Sans', 'fonts/NotoSans.ttf', null],
  ];
  await Promise.all(list.map(async ([name, url, bold]) => {
    const faces = [[url, '400'], [bold, '700']].filter(([u]) => u);
    await Promise.all(faces.map(async ([u, weight]) => {
      try {
        const f = new FontFace(name, `url(${u})`, { weight, style: 'normal' });
        await f.load();
        document.fonts.add(f);
      } catch (e) { console.warn('font failed', name, weight, e); }
    }));
  }));
}

/* ---------- image plumbing ---------- */
function imageToCanvas(img) {
  const c = document.createElement('canvas');
  c.width = img.w; c.height = img.h;
  c.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(img.data), img.w, img.h), 0, 0);
  return c;
}
function refreshImageCanvas() { S.imgCanvas = imageToCanvas(S.img); }

function downscaleImage(img, maxDim) {
  const f = Math.min(1, maxDim / Math.max(img.w, img.h));
  if (f >= 1) return img;
  const w = Math.round(img.w * f), h = Math.round(img.h * f);
  const src = imageToCanvas(img);
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const cx = c.getContext('2d');
  cx.imageSmoothingQuality = 'high';
  cx.drawImage(src, 0, 0, w, h);
  return { w, h, data: cx.getImageData(0, 0, w, h).data };
}

async function decodeToCanvas(blob) {
  if (typeof createImageBitmap === 'function') {
    const bmp = await createImageBitmap(blob);
    const c = document.createElement('canvas');
    c.width = bmp.width; c.height = bmp.height;
    c.getContext('2d').drawImage(bmp, 0, 0);
    return c;
  }
  const url = URL.createObjectURL(blob);
  try {
    const im = await new Promise((res, rej) => {
      const i = new Image();
      i.onload = () => res(i); i.onerror = rej; i.src = url;
    });
    const c = document.createElement('canvas');
    c.width = im.naturalWidth; c.height = im.naturalHeight;
    c.getContext('2d').drawImage(im, 0, 0);
    return c;
  } finally { setTimeout(() => URL.revokeObjectURL(url), 4000); }
}

async function loadFile(file) {
  busy(true, 'جاري تحميل الصورة…');
  try {
    const c = await decodeToCanvas(file);
    const data = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
    setImage({ w: c.width, h: c.height, data });
    $('#fileName').textContent = file.name || '';
  } catch (e) {
    toast('مش قادر أفتح الصورة');
    console.error(e);
  } finally { busy(false); }
}

function setImage(img) {
  S.img = downscaleImage(img, 2200);
  refreshImageCanvas();
  S.origCanvas = S.imgCanvas;
  S.showOrig = false;
  $('#btnOrig').disabled = false;
  $('#btnOrig').classList.remove('on');
  S.boxes = []; S.detectMask = null; S.brushMask = null; S.maskCanvas = null;
  S.texts = []; S.sel = null; S.undo = []; S.lastErased = null;
  $('#empty').classList.add('hidden');
  $('#btnExport').disabled = false;
  resize();
  fitView();
  S.style.size = defaultTextSize();
  setTool('text');
  render();
  setTool(S.pendingMode === 'text' ? 'text' : 'detect');
  startDetect(true);
}

function resize() {
  const r = canvas.getBoundingClientRect();
  const w = Math.max(1, Math.round(r.width * (S.dpr || 1)));
  const h = Math.max(1, Math.round(r.height * (S.dpr || 1)));
  if (canvas.width !== w) canvas.width = w;
  if (canvas.height !== h) canvas.height = h;
  render();
}

// keep the backing store exactly the size of the element: a stale height makes
// the browser squash the bitmap, which shifts every touch coordinate
function syncCanvasSize() {
  const r = canvas.getBoundingClientRect();
  const w = Math.max(1, Math.round(r.width * (S.dpr || 1)));
  const h = Math.max(1, Math.round(r.height * (S.dpr || 1)));
  if (canvas.width === w && canvas.height === h) return false;
  // resize the bitmap only: the scale and the offset stay exactly as they were,
  // so a point on screen keeps meaning the same point on the image
  canvas.width = w;
  canvas.height = h;
  return true;
}
window.addEventListener('resize', () => { resize(); if (S.img) fitView(); render(); refreshSizeLabel(); });
window.addEventListener('orientationchange', () => { setTimeout(() => { resize(); if (S.img) fitView(); render(); refreshSizeLabel(); }, 250); });
if (window.visualViewport) {
  // the keyboard only shifts the text panel; the canvas and the view must not move
  window.visualViewport.addEventListener('resize', () => { render(); });
}
if (typeof ResizeObserver !== 'undefined') {
  const ro = new ResizeObserver(() => { resize(); if (S.img) fitView(); render(); });
  const stageEl = document.getElementById('stage');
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
  $('#btnZoom').classList.remove('on');
}

function toImage(px, py) {
  return { x: (px - S.view.x) / S.view.s, y: (py - S.view.y) / S.view.s };
}

/* ---------- rendering ---------- */
function render() {
  try {
    renderInner();
  } catch (err) {
    console.error('render failed', err);
    try { toast('حصلت مشكلة في العرض — جرّب تلمس الصورة تاني'); } catch (e) { /* ignore */ }
  }
}

function renderInner() {
  syncCanvasSize();
  if (!S.img) { ctx.clearRect(0, 0, canvas.width, canvas.height); return; }
  if (!canvas.width || !canvas.height) { resize(); return; }
  if (!isFinite(S.view.s) || S.view.s <= 0) { S.view.s = 1; }
  if (!isFinite(S.view.x) || !isFinite(S.view.y)) { S.view.x = 0; S.view.y = 0; }
  ctx.save();
  ctx.setTransform(S.dpr, 0, 0, S.dpr, 0, 0);
  ctx.fillStyle = '#0a0d11';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.translate(S.view.x, S.view.y);
  ctx.scale(S.view.s, S.view.s);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(S.showOrig ? S.origCanvas : S.imgCanvas, 0, 0);
  if (S.showOrig) { ctx.restore(); return; }

  // brush mask overlay
  if (S.brushMask) {
    if (!S.maskCanvas) S.maskCanvas = maskToCanvas(S.brushMask);
    ctx.globalAlpha = 0.55;
    ctx.drawImage(S.maskCanvas, 0, 0);
    ctx.globalAlpha = 1;
  }

  // no boxes are drawn for detection: the screen stays clean and only the word
  // the user actually tapped gets an outline

  drawWordSelection();
  updateDiag();

  // text objects
  for (const t of S.texts) {
    drawTextObject(t, t === S.sel);
  }
  ctx.restore();
}

function maskToCanvas(mask) {
  const c = document.createElement('canvas');
  c.width = S.img.w; c.height = S.img.h;
  const cx = c.getContext('2d');
  const id = cx.createImageData(S.img.w, S.img.h);
  for (let i = 0; i < mask.length; i++) {
    if (mask[i]) { id.data[i * 4] = 255; id.data[i * 4 + 1] = 60; id.data[i * 4 + 2] = 60; id.data[i * 4 + 3] = 255; }
  }
  cx.putImageData(id, 0, 0);
  return c;
}

function textFont(t) {
  return `${t.bold ? '700' : '400'} ${t.size}px "${t.family}"`;
}
// A tap selects a word only when it really lands on one: inside the box, or
// with its centre under 12 CSS px away. Otherwise the user gets an empty box
// they can drag and resize themselves.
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
  const maxDist = 12 / (S.view.s || 1);   // 12 CSS px, never a long jump
  let best = null, bestD = Infinity;
  for (const b of words) {
    const cx = b.x + b.w / 2, cy = b.y + b.h / 2;
    const d = Math.hypot(ip.x - cx, ip.y - cy);
    if (d > maxDist) continue;
    if (d < bestD) { bestD = d; best = b; }
  }
  return best;
}

function emptyBoxAt(ip) {
  const s = S.view.s || 1;
  const w = 80 / s, h = 40 / s;   // 80x40 CSS px to start from
  return { x: ip.x - w / 2, y: ip.y - h / 2, w, h };
}

function handlePoints(r) {
  const cx = r.x + r.w / 2, cy = r.y + r.h / 2;
  return [
    ['nw', r.x, r.y], ['n', cx, r.y], ['ne', r.x + r.w, r.y],
    ['w', r.x, cy], ['e', r.x + r.w, cy],
    ['sw', r.x, r.y + r.h], ['s', cx, r.y + r.h], ['se', r.x + r.w, r.y + r.h],
  ];
}

function updateDiag() {
  const el = document.getElementById('diag');
  if (!el) return;
  if (!S.img) { el.textContent = ''; return; }
  const t = S.lastTap ? ` · دوسة ${S.lastTap.cssY}/${S.lastTap.rectTop}/${S.lastTap.ipY}` : '';
  el.textContent = `صورة ${S.img.w}×${S.img.h} · كلمات ${(S.words || []).length} · محددة ${S.selRect ? 'أيوه' : 'لأ'}${t}`;
}

function drawWordSelection() {
  const r = S.selRect;
  if (!r || S.tool !== 'detect') return;
  ctx.save();
  ctx.setLineDash([]);
  ctx.fillStyle = 'rgba(255,92,92,0.18)';
  ctx.fillRect(r.x, r.y, r.w, r.h);
  ctx.strokeStyle = '#ff5c5c';
  ctx.lineWidth = 2 / S.view.s;
  ctx.strokeRect(r.x, r.y, r.w, r.h);
  // grab handles: four corners and four edges, big enough for a finger
  const hr = 9 / S.view.s;
  for (const [, hx, hy] of handlePoints(r)) {
    ctx.beginPath();
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#ff5c5c';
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
  ctx.textAlign = t.align || 'right';
  ctx.textBaseline = 'alphabetic';
  ctx.direction = 'rtl';
  const lines = String(t.text).split('\n');
  const lh = t.size * 1.28;
  if (t.outline > 0) {
    ctx.strokeStyle = t.color;
    ctx.lineJoin = 'round';
    ctx.miterLimit = 2;
    ctx.lineWidth = t.outline;
    lines.forEach((ln, i) => ctx.strokeText(ln, t.x, t.y + i * lh));
  }
  lines.forEach((ln, i) => ctx.fillText(ln, t.x, t.y + i * lh));
  if (selected) {
    const m = ctx.measureText(lines[0] || ' ');
    const w = Math.max(20, m.width) + 10;
    const h = lh * lines.length + 8;
    const x = t.align === 'right' ? t.x - w + 4 : t.x - 4;
    ctx.strokeStyle = '#3ecf8e';
    ctx.setLineDash([6 / S.view.s, 4 / S.view.s]);
    ctx.lineWidth = 1.6 / S.view.s;
    ctx.strokeRect(x, t.y - t.size + 2, w, h);
    ctx.setLineDash([]);
  }
  ctx.restore();
}

/* ---------- detection ---------- */
async function startDetect(silent = false) {
  busy(true, 'جاري كشف النص…');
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
    const empty = 'مفيش كلمات اتكشفت في الصورة دي — جرّب صورة أوضح أو زوّم على النص';
    if (silent) {
      if (nWords) toast(`لقيت ${nWords} كلمة — اضغط «كشف النص» ودوس على اللي عايز تمسحها`);
    } else {
      setTool('detect');
      $('#detectInfo').textContent = nWords ? `${nWords} كلمة — دوس على أي كلمة تحددها` : empty;
      if (!nWords) toast(empty);
    }
  } catch (e) {
    console.error(e);
    toast('حصلت مشكلة في الكشف');
  } finally { busy(false); render(); }
}

/* ---------- editing ---------- */
function pushUndo() {
  S.undo.push({
    data: new Uint8ClampedArray(S.img.data),
    w: S.img.w, h: S.img.h,
    texts: JSON.parse(JSON.stringify(S.texts)),
    boxes: S.boxes.slice(),
  });
  if (S.undo.length > 2) S.undo.shift();
  $('#btnUndo').disabled = false;
}

function undo() {
  const u = S.undo.pop();
  if (!u) return;
  S.img = { w: u.w, h: u.h, data: u.data };
  refreshImageCanvas();
  S.texts = u.texts;
  S.boxes = u.boxes;
  S.sel = null;
  S.brushMask = null; S.maskCanvas = null;
  $('#btnUndo').disabled = S.undo.length === 0;
  render();
}

async function applyErase(mask, boxInfo) {
  busy(true, 'جاري مسح النص…');
  await nextFrame();
  try {
    pushUndo();
    const t0 = performance.now();
    let out = removeText(S.img, mask, { ink: S.inkMask, rules: S.rules });
    // keep the erased area at the paper brightness of its own column, so a long
    // line does not read as a band and a small patch does not read as a box
    const cap = (typeof S.levelCap === 'number') ? S.levelCap : 0;
    if (cap > 0) out = levelMatch({ w: S.img.w, h: S.img.h, data: out }, mask, { cap });
    S.img = { w: S.img.w, h: S.img.h, data: out };
    refreshImageCanvas();
    if (boxInfo) {
      S.lastErased = boxInfo;
      S.boxes = S.boxes.filter(b => b !== boxInfo.box);
      S.matchStyle = null;
      $('#askMatch').classList.remove('hidden');
    }
    S.brushMask = null; S.maskCanvas = null;
    const dt = Math.round(performance.now() - t0);
    console.log('erase ms', dt);
  } catch (e) {
    console.error(e);
    toast('المسح فشل');
  } finally { busy(false); render(); }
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
    box, h: box.h, color, x: box.x, y: box.y, w: box.w,
    ink: m || null,
    // the deepest 12% of the ink: the colour the printed text really reads as
    inkColor: m ? m.colorDeep : color,
    strokePx: m ? m.strokePx : 0,
    weight: m ? m.weight : 'regular',
    printed: m ? m.printed : true,
    xHeight: m ? m.xHeight : Math.round(box.h * 0.55),
  };
  applyErase(maskFromBoxes([box]), info);
}

function eraseAllBoxes() {
  if (!S.boxes.length) return;
  const last = S.boxes[S.boxes.length - 1];
  applyErase(maskFromBoxes(S.boxes), { box: last, h: last.h, color: boxInkColor(S.img.data, S.img.w, S.detectMask, last), x: last.x, y: last.y, w: last.w });
  S.boxes = [];
}

/* ---------- tools ---------- */
function setTool(name) {
  S.tool = name;
  document.querySelectorAll('.tool[data-tool]').forEach(b => b.classList.toggle('on', b.dataset.tool === name));
  $('#panelDetect').classList.toggle('hidden', name !== 'detect');
  $('#panelText').classList.toggle('hidden', name !== 'text');
  render();
}

/* ---------- text objects ---------- */
function measureBox(t) {
  const c = document.createElement('canvas').getContext('2d');
  c.font = textFont(t);
  const lines = String(t.text).split('\n');
  let wmax = 0;
  for (const ln of lines) wmax = Math.max(wmax, c.measureText(ln || ' ').width);
  const lh = t.size * 1.28;
  const h = lh * lines.length;
  const x = t.align === 'right' ? t.x - wmax : t.x;
  return { x: x - 6, y: t.y - t.size, w: wmax + 12, h: h + 6 };
}

// Match the new text to the line that was just erased: same ink colour, same
// ink height, same stroke weight. The weight is found by rendering and
// measuring, then nudged with a thin outline stroke, so it lands on the real
// number instead of a guess.
// Render one text object on its own and measure it, so the numbers are not
// polluted by whatever else is on the page.
function measureTextInk(t) {
  const lines = String(t.text || '').split('\n');
  if (!lines.length || !lines[0]) return null;
  const c0 = document.createElement('canvas').getContext('2d');
  c0.font = textFont(t);
  let wmax = 0;
  for (const ln of lines) wmax = Math.max(wmax, c0.measureText(ln || ' ').width);
  const cw = Math.ceil(wmax) + 40, ch = Math.ceil(t.size * 1.8 * lines.length) + 40;
  const cv = document.createElement('canvas');
  cv.width = cw; cv.height = ch;
  const g = cv.getContext('2d');
  g.font = textFont(t);
  g.fillStyle = '#000';
  g.textBaseline = 'alphabetic';
  if (t.outline > 0) { g.strokeStyle = '#000'; g.lineWidth = t.outline; g.lineJoin = 'round'; }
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
      if (x < minX) minX = x; if (x > maxX) maxX = x;
      if (y < minY) minY = y; if (y > maxY) maxY = y;
    }
  }
  if (maxX < 0) return null;
  const m = measureLine(d.data, cw, mask, { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 });
  if (!m) return null;
  return { ...m, renderW: maxX - minX + 1, renderH: maxY - minY + 1 };
}

function fitTextToLine(t, target) {
  if (!t || !target || !String(t.text).trim()) return;
  const rect = t.boundRect || target.rect || null;
  if (target.inkColor) t.color = `rgb(${target.inkColor.join(',')})`;
  if (target.weight) t.bold = target.weight === 'bold';
  const inkH = target.ink ? target.ink.inkH : (target.h || 20);
  const strokeTarget = target.strokePx || 0;
  // Match the height of what is actually drawn, not a median component height:
  // Arabic components are mostly dots and small pieces, so a component median
  // reads ~1/8 of the line at every size and makes the new text come out
  // 12-43% too tall. Measured on 6 printed lines: ink matching lands within 6%.
  const probe = { ...t, size: 40, outline: 0 };
  const pm = measureTextInk(probe);
  const probeInk = pm && pm.inkH ? pm.inkH : 40;
  let size = Math.round(40 * inkH / probeInk);
  size = Math.max(Math.round(inkH * 0.45), Math.min(Math.round(inkH * 2.2), size));

  // stroke weight: nudge with a thin outline until it matches
  let outline = 0;
  for (let it = 0; it < 3 && strokeTarget > 0; it++) {
    const m2 = measureTextInk({ ...t, size, outline });
    if (!m2) break;
    const diff = strokeTarget - m2.strokePx;
    if (Math.abs(diff) < 0.25) break;
    outline = Math.max(0, Math.min(4, outline + diff * 0.9));
  }

  // stay inside the erased rectangle: shrink until the text fits its width
  if (rect) {
    for (let k = 0; k < 5; k++) {
      const m3 = measureTextInk({ ...t, size, outline });
      if (!m3) break;
      if (m3.renderW <= rect.w) break;
      size = Math.max(6, Math.floor(size * (rect.w / m3.renderW)));
    }
    t.align = 'right';
    t.x = rect.x + rect.w;
    t.y = (target.baselineY || Math.round(rect.y + rect.h * 0.82));
  }
  t.size = size;
  t.outline = +outline.toFixed(2);
}

function addTextAt(ix, iy) {
  const t = {
    text: '', family: S.style.family, size: Math.max(S.style.size || 0, defaultTextSize()), color: S.style.color,
    bold: S.style.bold, align: 'right', x: ix, y: iy,
  };
  const e = S.lastErased;
  const near = e && Math.abs(e.y + e.h - iy) < e.h * 2.5;
  if (S.matchStyle && e && e.rect) {
    // the text belongs to the rectangle that was erased: same place, same size
    t.boundRect = { ...e.rect };
    t.align = 'right';
    t.x = e.rect.x + e.rect.w;
    t.y = e.baselineY || (e.rect.y + e.rect.h * 0.82);
    t.size = Math.max(9, Math.round((e.bodyH || e.rect.h * 0.5) * 1.8));
    t.color = `rgb(${(e.inkColor || e.color).join(',')})`;
    t.bold = e.weight === 'bold';
    t.outline = 0;
  } else if (near && S.matchStyle) {
    // the user said yes to "same style as the line I erased"
    t.size = Math.max(9, Math.round((e.ink ? e.ink.inkH : e.h) * 0.8));
    t.color = `rgb(${(e.inkColor || e.color).join(',')})`;
    t.bold = e.weight === 'bold';
    t.outline = 0;
    t.x = e.x + e.w;
    t.y = e.y + e.h * 0.92;
  } else if (near) {
    t.x = e.x + e.w;
    t.y = e.y + e.h * 0.92;
  }
  // whatever the source of the size, it has to be visible on this screen
  ensureReadable(t, true);
  S.texts.push(t);
  S.sel = t;
  syncTextPanel();
  $('#txtInput').focus();
  render();
}

// the size number on the panel is a screen number, so a zoom changes it
function refreshSizeLabel() {
  if (!S.sel) return;
  const shown = Math.max(1, Math.round(screenPx(S.sel.size)));
  $('#fontSize').value = Math.min(+$('#fontSize').max, shown);
  $('#fontSizeVal').textContent = shown;
}

function syncTextPanel() {
  const t = S.sel;
  if (!t) return;
  $('#txtInput').value = t.text;
  $('#fontSel').value = t.family;
  // the slider speaks screen pixels: the same number the user sees drawn
  const shown = Math.max(1, Math.round(screenPx(t.size)));
  $('#fontSize').value = shown;
  $('#fontSizeVal').textContent = shown;
  $('#boldChk').checked = t.bold;
  document.querySelectorAll('.swatch').forEach(s => s.classList.toggle('on', s.dataset.c === t.color));
}

/* ---------- pointer handling ---------- */
const pointers = new Map();
let drag = null;

function pos(e) {
  const r = canvas.getBoundingClientRect();
  return { x: e.clientX - r.left, y: e.clientY - r.top };
}

// stop the browser from turning a finger drag into a page gesture, which
// cancels the pointer stream mid-drag
for (const ev of ['touchstart', 'touchmove']) {
  canvas.addEventListener(ev, (e) => { if (e.cancelable) e.preventDefault(); }, { passive: false });
}

canvas.addEventListener('pointerdown', e => {
  if (!S.img) return;
  canvas.setPointerCapture(e.pointerId);
  pointers.set(e.pointerId, pos(e));
  if (pointers.size === 2) {
    const [a, b] = [...pointers.values()];
    drag = { mode: 'pinch', d0: Math.hypot(a.x - b.x, a.y - b.y), s0: S.view.s, mid0: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, v0: { ...S.view } };
    return;
  }
  const p = pos(e);
  const ip = toImage(p.x, p.y);
  if (S.tool === 'brush') {
    drag = { mode: 'paint', last: ip };
    paintAt(ip);
    return;
  }
  if (S.tool === 'detect') {
    const r = S.selRect;
    if (r) {
      const grab = 14 / S.view.s;
      for (const [name, hx, hy] of handlePoints(r)) {
        if (Math.abs(ip.x - hx) <= grab && Math.abs(ip.y - hy) <= grab) {
          drag = { mode: 'resize', handle: name, r0: { ...r }, start: ip, moved: false };
          return;
        }
      }
      if (ip.x >= r.x && ip.x <= r.x + r.w && ip.y >= r.y && ip.y <= r.y + r.h) {
        drag = { mode: 'moveRect', r0: { ...r }, start: ip, moved: false };
        return;
      }
    }
    drag = { mode: 'pan', start: p, v0: { ...S.view }, moved: false, ip, ip0: ip, client: { x: e.clientX, y: e.clientY }, t0: Date.now(), wordCandidate: nearestWord(ip) };
    return;
  }
  if (S.tool === 'text') {
    const hit = [...S.texts].reverse().find(t => {
      const b = measureBox(t);
      return ip.x >= b.x && ip.x <= b.x + b.w && ip.y >= b.y && ip.y <= b.y + b.h;
    });
    if (hit) {
      S.sel = hit; syncTextPanel();
      drag = { mode: 'moveText', t: hit, dx: ip.x - hit.x, dy: ip.y - hit.y, start: p, moved: false };
      render();
      return;
    }
  }
  {
    const r0 = canvas.getBoundingClientRect();
    S.lastTap = { cssY: Math.round(e.clientY), rectTop: Math.round(r0.top), rectH: Math.round(r0.height), ipY: Math.round(ip.y), viewY: Math.round(S.view.y) };
  }
  drag = { mode: 'pan', start: p, v0: { ...S.view }, moved: false, ip, ip0: ip, client: { x: e.clientX, y: e.clientY }, t0: Date.now() };
});

canvas.addEventListener('pointermove', e => {
  if (!S.img || !drag) return;
  const p = pos(e);
  if (pointers.has(e.pointerId)) pointers.set(e.pointerId, p);
  if (drag.mode === 'pinch' && pointers.size === 2) {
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
  if (drag.mode === 'paint') {
    const ip = toImage(p.x, p.y);
    paintLine(drag.last, ip);
    drag.last = ip;
    return;
  }
  if (drag.mode === 'resize' || drag.mode === 'moveRect') {
    const ip2 = toImage(p.x, p.y);
    const dx = ip2.x - drag.start.x, dy = ip2.y - drag.start.y;
    if (Math.abs(dx) + Math.abs(dy) > 2) drag.moved = true;
    const r0 = drag.r0;
    if (drag.mode === 'moveRect') {
      S.selRect = { x: r0.x + dx, y: r0.y + dy, w: r0.w, h: r0.h };
    } else {
      let { x, y, w, h } = r0;
      const hd = drag.handle;
      if (hd.includes('w')) { x = r0.x + dx; w = r0.w - dx; }
      if (hd.includes('e')) { w = r0.w + dx; }
      if (hd.includes('n')) { y = r0.y + dy; h = r0.h - dy; }
      if (hd.includes('s')) { h = r0.h + dy; }
      S.selRect = { x, y, w: Math.max(8, w), h: Math.max(8, h) };
    }
    render();
    return;
  }
  if (drag.mode === 'moveText') {
    const ip = toImage(p.x, p.y);
    drag.t.x = ip.x - drag.dx;
    drag.t.y = ip.y - drag.dy;
    drag.moved = true;
    render();
    return;
  }
  if (drag.mode === 'pan') {
    if (!S.zoomed) return;   // the image does not move unless the user zoomed in
    const dx = p.x - drag.start.x, dy = p.y - drag.start.y;
    // a real finger wobbles a lot; under 24 CSS px is still a tap, not a pan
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
  if (d.mode === 'pinch') return;
  // judge the tap from where the finger landed, not from the wobble along the way
  const movedFar = d.start ? Math.hypot((d.ip ? d.ip.x - toImage(d.start.x, d.start.y).x : 0), (d.ip ? d.ip.y - toImage(d.start.x, d.start.y).y : 0)) > 26 / (S.view.s || 1) : false;
  const isTap = !movedFar && (!d.t0 || Date.now() - d.t0 < 500);
  if (d.mode === 'pan' && isTap) {
    const ip = d.ip;
    if (S.tool === 'detect') {
      // a finger tap wobbles a few pixels; anything under this still counts as a tap
      const startIp = d.start ? toImage(d.start.x, d.start.y) : ip;
      S.lastTap = { ip: { x: Math.round(startIp.x), y: Math.round(startIp.y) }, moved: !!movedFar, ms: d.t0 ? Date.now() - d.t0 : -1 };
      const w = ('wordCandidate' in d && d.wordCandidate) ? d.wordCandidate : nearestWord(startIp);
      if (w) {
        const pad = Math.max(2, Math.round(w.h * 0.06));
        S.selRect = { x: w.x - pad, y: w.y - pad, w: w.w + pad * 2, h: w.h + pad * 2 };
        S.selWordRef = w;
      } else {
        // nothing under the finger: hand over a box they can shape themselves
        S.selRect = emptyBoxAt(startIp);
        S.selWordRef = null;
      }
      const btn = $('#btnEraseSel');
      if (btn) btn.disabled = !S.selRect;
      const info = $('#detectInfo');
      if (info) info.textContent = S.selRect
        ? 'حددت مساحة — اسحب من جواها أو من المقابض عشان تظبطها، وبعدين «امسح المساحة»'
        : 'دوس على أي كلمة تحددها، أو اسحب إصبعك على الصورة';
      render();
    } else if (S.tool === 'text') {
      // convert the touch-down screen point with the CURRENT geometry, so a
      // layout shift between down and up cannot move the text
      let p0 = d.ip0 || ip;
      if (d.client) {
        const r = canvas.getBoundingClientRect();
        p0 = toImage(d.client.x - r.left, d.client.y - r.top);
      }
      addTextAt(p0.x, p0.y);
    }
  }
}
canvas.addEventListener('pointerup', endPointer);
canvas.addEventListener('pointercancel', endPointer);

function paintAt(ip) {
  const cx = S.maskCanvas.getContext('2d');
  cx.fillStyle = '#ff3c3c';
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

/* ---------- export ---------- */
function flatten() {
  const c = document.createElement('canvas');
  c.width = S.img.w; c.height = S.img.h;
  const cx = c.getContext('2d');
  cx.drawImage(S.imgCanvas, 0, 0);
  for (const t of S.texts) {
    if (!t.text) continue;
    cx.save();
    cx.font = textFont(t);
    cx.fillStyle = t.color;
    cx.textAlign = t.align || 'right';
    cx.textBaseline = 'alphabetic';
    cx.direction = 'rtl';
    const lines = String(t.text).split('\n');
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
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob); a.download = name; a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 8000);
    });
    return;
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 8000);
}

function stamp() {
  const d = new Date();
  const p = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`;
}

async function exportImage(kind) {
  if (!S.img) return;
  busy(true, kind === 'pdf' ? 'جاري تجهيز PDF…' : 'جاري تجهيز الصورة…');
  await nextFrame();
  try {
    const c = flatten();
    if (kind === 'png') {
      const blob = await new Promise(r => c.toBlob(r, 'image/png'));
      download(blob, `clean-${stamp()}.png`);
    } else {
      const blob = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.93));
      const bytes = new Uint8Array(await blob.arrayBuffer());
      const pdf = buildPdf(bytes, c.width, c.height);
      download(new Blob([pdf], { type: 'application/pdf' }), `clean-${stamp()}.pdf`);
    }
    toast(kind === 'pdf' ? 'تم تجهيز PDF' : 'تم تجهيز الصورة');
  } catch (e) {
    console.error(e);
    toast('التصدير فشل');
  } finally { busy(false); }
}

/* ---------- wiring ---------- */
function buildColors() {
  const cols = ['#151515', '#33475b', '#1a2f6b', '#8b1a1a', '#0f5132', '#6b3fa0'];
  const box = $('#colors');
  box.innerHTML = '';
  for (const c of cols) {
    const b = document.createElement('button');
    b.className = 'swatch'; b.style.background = c; b.dataset.c = c;
    b.onclick = () => {
      S.style.color = c;
      if (S.sel) { S.sel.color = c; }
      document.querySelectorAll('.swatch').forEach(s => s.classList.toggle('on', s.dataset.c === c));
      render();
    };
    box.appendChild(b);
  }
}

function on(id, ev, fn) { const el = $('#' + id); if (el) el[ev] = fn; }

function wire() {
  const pickFile = (mode) => { S.pendingMode = mode; $('#fileInput').click(); };
  on('btnModeDetect', 'onclick', () => pickFile('detect'));
  on('btnModeText', 'onclick', () => pickFile('text'));
  on('btnPick', 'onclick', () => pickFile('detect'));
  $('#btnNew').onclick = () => $('#fileInput').click();
  $('#fileInput').onchange = e => { const f = e.target.files[0]; if (f) loadFile(f); e.target.value = ''; };
  $('#btnDemo').onclick = async () => {
    busy(true, 'جاري تحميل النموذج…');
    try {
      const c = await decodeToCanvas(await (await fetch('samples/demo-paper.jpg')).blob());
      setImage({ w: c.width, h: c.height, data: c.getContext('2d').getImageData(0, 0, c.width, c.height).data });
      $('#fileName').textContent = 'نموذج';
    } catch (e) { toast('النموذج مش متاح'); }
    busy(false);
  };

  document.querySelectorAll('.tool[data-tool]').forEach(b => { b.onclick = () => setTool(b.dataset.tool); });
  $('#btnUndo').onclick = undo;
  $('#btnOrig').onclick = () => {
    S.showOrig = !S.showOrig;
    $('#btnOrig').classList.toggle('on', S.showOrig);
    render();
  };
  $('#btnZoom').onclick = () => {
    if (!S.img) return;
    const r = canvas.getBoundingClientRect();
    if (S.zoomed) { fitView(); }
    else {
      S.view.s = Math.min(8, S.view.s * 2.4);
      S.view.x = r.width / 2 - S.img.w * S.view.s / 2;
      S.view.y = r.height / 2 - S.img.h * S.view.s / 2;
      S.zoomed = true;
    }
    $('#btnZoom').classList.toggle('on', S.zoomed);
    render();
    refreshSizeLabel();
  };

  $('#btnEraseSel').onclick = () => {
    const r = S.selRect;
    if (!r) { toast('حدد مساحة الأول'); return; }
    const x0 = Math.max(0, Math.round(r.x)), y0 = Math.max(0, Math.round(r.y));
    const x1 = Math.min(S.img.w - 1, Math.round(r.x + r.w)), y1 = Math.min(S.img.h - 1, Math.round(r.y + r.h));
    // erase the whole area the user framed, not only the ink the detector found
    const mask = new Uint8Array(S.img.w * S.img.h);
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) mask[y * S.img.w + x] = 1;
    const box = { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
    const m = measureLine(S.img.data, S.img.w, S.detectMask, box);
    const info = {
      box, h: box.h, x: box.x, y: box.y, w: box.w, ink: m || null,
      inkColor: m ? m.colorDeep : [30, 30, 30],
      strokePx: m ? m.strokePx : 0,
      weight: m ? m.weight : 'regular',
      baselineY: m ? m.baselineY : Math.round(box.y + box.h * 0.8),
      bodyH: m ? m.medCompH : Math.round(box.h * 0.55),
      rect: { x: box.x, y: box.y, w: box.w, h: box.h },
    };
    S.selRect = null;
    $('#btnEraseSel').disabled = true;
    applyErase(mask, info);
  };
  $('#btnEraseAll').onclick = () => { if (confirm('تمسح كل النص المكشوف؟')) eraseAllBoxes(); };
  $('#btnDetectOff').onclick = () => { S.boxes = []; setTool(null); render(); };


  $('#txtInput').oninput = e => {
    if (!S.sel) return;
    S.sel.text = e.target.value;
    // match once, on the first real character, only if the user asked for it.
    // Guarded: a throw here must never stop the canvas from rendering.
    if (S.matchStyle && S.lastErased && !S.sel.fitted && S.sel.text.trim()) {
      try { fitTextToLine(S.sel, S.lastErased); S.sel.fitted = true; } catch (err) { console.warn('fit failed', err); }
      ensureReadable(S.sel, true);
      syncTextPanel();
    }
    e.target.style.height = 'auto';
    e.target.style.height = Math.min(120, e.target.scrollHeight) + 'px';
    render();
  };
  $('#fontSel').onchange = e => { S.style.family = e.target.value; if (S.sel) S.sel.family = e.target.value; render(); };
  $('#fontSize').oninput = e => {
    const shown = +e.target.value;
    const px = Math.max(1, Math.round(toImgPx(shown)));
    S.style.size = px;
    $('#fontSizeVal').textContent = shown;
    if (S.sel) S.sel.size = px;
    render();
  };
  $('#boldChk').onchange = e => { S.style.bold = e.target.checked; if (S.sel) S.sel.bold = e.target.checked; render(); };
  $('#btnDelText').onclick = () => {
    if (!S.sel) return;
    S.texts = S.texts.filter(t => t !== S.sel);
    S.sel = null;
    render();
  };
  $('#btnDoneText').onclick = () => {
    // done means done: text stays on the image, keyboard goes, panel goes,
    // and the screen is just the picture again
    S.sel = null;
    const active = document.activeElement;
    if (active && active.blur) active.blur();
    const inp = $('#txtInput');
    if (inp) inp.blur();
    setTool(null);
    S.selRect = null;
    if (window.visualViewport) {
      setTimeout(() => { resize(); if (S.img) fitView(); render(); }, 60);
    }
    render();
    toast('النص اتثبت على الصورة');
  };
  $('#btnMatch').onclick = () => {
    if (!S.lastErased) { toast('امسح سطر الأول وبعدها اكتب مكانه'); return; }
    const e = S.lastErased;
    S.style.size = Math.max(9, Math.round((e.ink ? e.ink.inkH : e.h) * 0.92));
    S.style.color = `rgb(${(e.inkColor || e.color).join(',')})`;
    if (!S.sel) addTextAt(e.x + e.w, e.y + e.h * 0.92);
    S.sel.size = S.style.size;
    S.sel.color = S.style.color;
    S.sel.x = e.x + e.w;
    S.sel.y = e.y + e.h * 0.92;
    S.sel.bold = e.weight === 'bold';
    fitTextToLine(S.sel, e);
    ensureReadable(S.sel, true);
    S.style.size = S.sel.size;
    $('#boldChk').checked = S.sel.bold;
    const shown = Math.max(1, Math.round(screenPx(S.sel.size)));
    $('#fontSize').value = shown; $('#fontSizeVal').textContent = shown;
    render();
  };

  // both answers put a text object in the erased space, selected and ready to
  // type into: the only difference is whether it copies the erased line's style
  function startTextInErased(match) {
    const e = S.lastErased;
    S.matchStyle = !!match;
    $('#askMatch').classList.add('hidden');
    setTool('text');
    if (!e || !e.rect) { toast('دوس على المكان اللي عايز تكتب فيه'); return; }
    const ix = e.rect.x + e.rect.w;
    const iy = e.baselineY || Math.round(e.rect.y + e.rect.h * 0.82);
    addTextAt(ix, iy);            // addTextAt picks the style from S.matchStyle
    const t = S.sel;
    if (!t) { toast('دوس على المكان اللي عايز تكتب فيه'); return; }
    if (!match) {
      t.size = Math.max(S.style.size || 0, defaultTextSize());
      t.color = S.style.color;
      t.bold = S.style.bold;
      t.outline = 0;
      t.x = ix; t.y = iy;
    }
    ensureReadable(t, false);
    S.style.size = t.size;
    syncTextPanel();
    render();
    const inp = $('#txtInput');
    if (inp) { try { inp.focus(); } catch (err) { /* the keyboard is optional */ } }
    toast(match ? 'اكتب — هياخد نفس المقاس واللون' : 'اكتب — بمقاس من الصورة');
  }
  $('#askYes').onclick = () => startTextInErased(true);
  $('#askNo').onclick = () => startTextInErased(false);

  $('#btnExport').onclick = () => {
    const box = document.createElement('div');
    box.className = 'toast';
    box.innerHTML = '<b style="display:block;margin-bottom:8px">تصدير</b>';
    const mk = (label, fn) => { const b = document.createElement('button'); b.className = 'small-btn'; b.textContent = label; b.style.margin = '4px'; b.onclick = () => { box.remove(); fn(); }; box.appendChild(b); };
    mk('صورة PNG (بأبعاد الصورة)', () => exportImage('png'));
    mk('ملف PDF', () => exportImage('pdf'));
    box.style.cursor = 'pointer';
    $('#stage').appendChild(box);
    setTimeout(() => box.remove(), 6000);
  };
}

/* ---------- boot ---------- */
window.__app = { S, screenPx, minImageSize, defaultTextSize, ensureReadable, refreshSizeLabel, measureBox, measureTextInk, fitTextToLine, dbgDrag: () => drag && { mode: drag.mode, handle: drag.handle, moved: drag.moved }, setLevelCap: (c) => { S.levelCap = c; }, flatten, setTool, eraseBox, addTextAt, render, applyErase, maskFromBoxes, detectText, removeText, exportImage, fitSelected: () => { if (S.sel && S.lastErased) fitTextToLine(S.sel, S.lastErased); render(); }, fitTextToLine, measureLine };
function keepPanelAboveKeyboard() {
  const vv = window.visualViewport;
  if (!vv) return;
  const apply = () => {
    const hidden = Math.max(0, window.innerHeight - vv.height - vv.offsetTop);
    document.documentElement.style.setProperty('--kb', hidden + 'px');
  };
  vv.addEventListener('resize', apply);
  vv.addEventListener('scroll', apply);
  apply();
}

(async function boot() {
  buildColors();
  wire();
  keepPanelAboveKeyboard();
  resize();
  await loadFonts();
  document.querySelectorAll('.swatch')[0].classList.add('on');
  const q = new URLSearchParams(location.search);
  if (q.get('img')) {
    try {
      const c = await decodeToCanvas(await (await fetch(q.get('img'))).blob());
      setImage({ w: c.width, h: c.height, data: c.getContext('2d').getImageData(0, 0, c.width, c.height).data });
      $('#fileName').textContent = q.get('img').split('/').pop();
    } catch (e) { console.warn(e); }
  }
})();
