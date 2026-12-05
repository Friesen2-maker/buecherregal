// Reine Rechenfunktionen (ohne DOM): perspektivischer Zuschnitt und Buch-Erkennung.
// Läuft im Browser und in Node (für Tests).

// Abbildung vom Einheitsquadrat (0,0),(1,0),(1,1),(0,1) auf ein Viereck q = [TL,TR,BR,BL] (Heckbert)
export function squareToQuad(q) {
  const [x0, y0] = q[0], [x1, y1] = q[1], [x2, y2] = q[2], [x3, y3] = q[3];
  const dx1 = x1 - x2, dx2 = x3 - x2, dx3 = x0 - x1 + x2 - x3;
  const dy1 = y1 - y2, dy2 = y3 - y2, dy3 = y0 - y1 + y2 - y3;
  let g, hh, a, b, c, d, e, f;
  if (Math.abs(dx3) < 1e-9 && Math.abs(dy3) < 1e-9) {
    a = x1 - x0; b = x3 - x0; c = x0; d = y1 - y0; e = y3 - y0; f = y0; g = 0; hh = 0;
  } else {
    const den = dx1 * dy2 - dx2 * dy1;
    g = (dx3 * dy2 - dx2 * dy3) / den;
    hh = (dx1 * dy3 - dx3 * dy1) / den;
    a = x1 - x0 + g * x1; b = x3 - x0 + hh * x3; c = x0;
    d = y1 - y0 + g * y1; e = y3 - y0 + hh * y3; f = y0;
  }
  return { a, b, c, d, e, f, g, h: hh };
}

export function mapPoint(M, u, v) {
  const den = M.g * u + M.h * v + 1;
  return [(M.a * u + M.b * v + M.c) / den, (M.d * u + M.e * v + M.f) / den];
}

export function quadSize(q) {
  const dist = (p, r) => Math.hypot(p[0] - r[0], p[1] - r[1]);
  return [(dist(q[0], q[1]) + dist(q[3], q[2])) / 2, (dist(q[0], q[3]) + dist(q[1], q[2])) / 2];
}

// Entzerrt das Viereck quad aus dem RGBA-Bild src (sw x sh) auf ein Rechteck; längste Seite <= maxSide
export function warpRGBA(src, sw, sh, quad, maxSide = 1000) {
  let [W, H] = quadSize(quad);
  const sc = Math.min(1, maxSide / Math.max(W, H, 1));
  W = Math.max(2, Math.round(W * sc));
  H = Math.max(2, Math.round(H * sc));
  const M = squareToQuad(quad);
  const out = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) {
    const v = (y + 0.5) / H;
    for (let x = 0; x < W; x++) {
      const u = (x + 0.5) / W;
      const den = M.g * u + M.h * v + 1;
      let sx = (M.a * u + M.b * v + M.c) / den - 0.5;
      let sy = (M.d * u + M.e * v + M.f) / den - 0.5;
      if (sx < 0) sx = 0; else if (sx > sw - 1) sx = sw - 1;
      if (sy < 0) sy = 0; else if (sy > sh - 1) sy = sh - 1;
      const x0 = sx | 0, y0 = sy | 0;
      const x1 = Math.min(x0 + 1, sw - 1), y1 = Math.min(y0 + 1, sh - 1);
      const fx = sx - x0, fy = sy - y0;
      const i00 = (y0 * sw + x0) * 4, i10 = (y0 * sw + x1) * 4, i01 = (y1 * sw + x0) * 4, i11 = (y1 * sw + x1) * 4;
      const o = (y * W + x) * 4;
      for (let k = 0; k < 4; k++) {
        const top = src[i00 + k] * (1 - fx) + src[i10 + k] * fx;
        const bot = src[i01 + k] * (1 - fx) + src[i11 + k] * fx;
        out[o + k] = top * (1 - fy) + bot * fy;
      }
    }
  }
  return { data: out, w: W, h: H };
}

// Dreht ein RGBA-Bild im Uhrzeigersinn um 90/180/270 Grad
export function rotateRGBA(img, deg) {
  deg = ((deg % 360) + 360) % 360;
  if (deg === 0) return img;
  const { data, w, h } = img;
  if (deg === 180) {
    const out = new Uint8ClampedArray(data.length);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4, o = ((h - 1 - y) * w + (w - 1 - x)) * 4;
      out[o] = data[i]; out[o + 1] = data[i + 1]; out[o + 2] = data[i + 2]; out[o + 3] = data[i + 3];
    }
    return { data: out, w, h };
  }
  const out = new Uint8ClampedArray(data.length);
  const nw = h, nh = w;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4;
    let nx, ny;
    if (deg === 90) { nx = h - 1 - y; ny = x; } else { nx = y; ny = w - 1 - x; }
    const o = (ny * nw + nx) * 4;
    out[o] = data[i]; out[o + 1] = data[i + 1]; out[o + 2] = data[i + 2]; out[o + 3] = data[i + 3];
  }
  return { data: out, w: nw, h: nh };
}

// ---------- Automatische Buch-Erkennung auf einfarbiger Unterlage ----------

function otsu(hist, total) {
  let sum = 0;
  for (let i = 0; i < 256; i++) sum += i * hist[i];
  let sumB = 0, wB = 0, best = 0, thr = 0;
  for (let i = 0; i < 256; i++) {
    wB += hist[i];
    if (!wB) continue;
    const wF = total - wB;
    if (!wF) break;
    sumB += i * hist[i];
    const mB = sumB / wB, mF = (sum - sumB) / wF;
    const between = wB * wF * (mB - mF) * (mB - mF);
    if (between > best) { best = between; thr = i; }
  }
  return thr;
}

function convexHull(pts) {
  pts.sort((p, q) => p[0] - q[0] || p[1] - q[1]);
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower = [];
  for (const p of pts) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) lower.pop();
    lower.push(p);
  }
  const upper = [];
  for (let i = pts.length - 1; i >= 0; i--) {
    const p = pts[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) upper.pop();
    upper.push(p);
  }
  lower.pop(); upper.pop();
  return lower.concat(upper);
}

function minAreaRect(hull) {
  const evalAt = deg => {
    const t = deg * Math.PI / 180, c = Math.cos(t), s = Math.sin(t);
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const [x, y] of hull) {
      const xr = x * c + y * s, yr = -x * s + y * c;
      if (xr < minX) minX = xr; if (xr > maxX) maxX = xr;
      if (yr < minY) minY = yr; if (yr > maxY) maxY = yr;
    }
    return { area: (maxX - minX) * (maxY - minY), minX, maxX, minY, maxY, c, s };
  };
  let best = null, bestDeg = 0;
  for (let d = 0; d < 90; d += 1) { const r = evalAt(d); if (!best || r.area < best.area) { best = r; bestDeg = d; } }
  for (let d = bestDeg - 1; d <= bestDeg + 1; d += 0.1) { const r = evalAt(d); if (r.area < best.area) { best = r; } }
  const { minX, maxX, minY, maxY, c, s } = best;
  const back = (x, y) => [x * c - y * s, x * s + y * c];
  return [back(minX, minY), back(maxX, minY), back(maxX, maxY), back(minX, maxY)];
}

const CAP = 120;

// rgba: RGBA-Daten eines (kleinen, <= ~320 px) Bildes. Gibt [TL,TR,BR,BL] in Bildpixeln zurück oder null.
export function detectBookQuad(rgba, w, h) {
  const n = w * h;
  const t = Math.max(2, Math.round(Math.min(w, h) * 0.04));
  const rs = [], gs = [], bs = [];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (x < t || y < t || x >= w - t || y >= h - t) {
        const i = (y * w + x) * 4;
        rs.push(rgba[i]); gs.push(rgba[i + 1]); bs.push(rgba[i + 2]);
      }
    }
  }
  const med = a => { a.sort((p, q) => p - q); return a[a.length >> 1]; };
  const br = med(rs), bg = med(gs), bb = med(bs);
  const dist = new Float32Array(n);
  const hist = new Array(256).fill(0);
  for (let i = 0; i < n; i++) {
    const d = Math.hypot(rgba[i * 4] - br, rgba[i * 4 + 1] - bg, rgba[i * 4 + 2] - bb);
    dist[i] = d;
    // Abstände ab CAP werden gleich behandelt, damit kleine, sehr helle Details (Schrift) die Schwelle nicht nach oben ziehen
    hist[Math.min(255, Math.round(Math.min(d, CAP) * 255 / CAP))]++;
  }
  const thrBin = otsu(hist, n);
  const thr = Math.max(thrBin * CAP / 255, 24);
  let mask = new Uint8Array(n);
  let fg = 0;
  for (let i = 0; i < n; i++) if (dist[i] > thr) { mask[i] = 1; fg++; }
  if (fg < n * 0.03) return null;

  // Dilatation (schließt Lücken durch Schrift/Muster), separabel
  const r = Math.max(1, Math.round(Math.min(w, h) / 100));
  const tmp = new Uint8Array(n), dil = new Uint8Array(n);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let v = 0;
    for (let k = -r; k <= r && !v; k++) { const xx = x + k; if (xx >= 0 && xx < w && mask[y * w + xx]) v = 1; }
    tmp[y * w + x] = v;
  }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let v = 0;
    for (let k = -r; k <= r && !v; k++) { const yy = y + k; if (yy >= 0 && yy < h && tmp[yy * w + x]) v = 1; }
    dil[y * w + x] = v;
  }

  // Größte zusammenhängende Fläche
  const label = new Int32Array(n);
  const stack = new Int32Array(n);
  let bestLabel = 0, bestSize = 0, cur = 0;
  for (let s = 0; s < n; s++) {
    if (!dil[s] || label[s]) continue;
    cur++;
    let sp = 0, size = 0;
    stack[sp++] = s; label[s] = cur;
    while (sp) {
      const p = stack[--sp]; size++;
      const x = p % w, y = (p / w) | 0;
      if (x > 0 && dil[p - 1] && !label[p - 1]) { label[p - 1] = cur; stack[sp++] = p - 1; }
      if (x < w - 1 && dil[p + 1] && !label[p + 1]) { label[p + 1] = cur; stack[sp++] = p + 1; }
      if (y > 0 && dil[p - w] && !label[p - w]) { label[p - w] = cur; stack[sp++] = p - w; }
      if (y < h - 1 && dil[p + w] && !label[p + w]) { label[p + w] = cur; stack[sp++] = p + w; }
    }
    if (size > bestSize) { bestSize = size; bestLabel = cur; }
  }
  if (!bestLabel) return null;

  // Randpunkte der Originalmaske innerhalb der Fläche
  const pts = [];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    if (!mask[i] || label[i] !== bestLabel) continue;
    const edge = x === 0 || y === 0 || x === w - 1 || y === h - 1 || !mask[i - 1] || !mask[i + 1] || !mask[i - w] || !mask[i + w];
    if (edge) { pts.push([x + 0.5, y + 0.5]); }
  }
  if (pts.length < 8) return null;
  const hull = convexHull(pts);
  if (hull.length < 3) return null;
  let rect = minAreaRect(hull);

  // Plausibilität
  const sz = Math.hypot(rect[1][0] - rect[0][0], rect[1][1] - rect[0][1]) * Math.hypot(rect[3][0] - rect[0][0], rect[3][1] - rect[0][1]);
  const ratio = sz / n;
  if (ratio < 0.03 || ratio > 0.985) return null;

  // Ecken ordnen: TL, TR, BR, BL
  const cx = rect.reduce((a, p) => a + p[0], 0) / 4, cy = rect.reduce((a, p) => a + p[1], 0) / 4;
  rect.sort((p, q) => Math.atan2(p[1] - cy, p[0] - cx) - Math.atan2(q[1] - cy, q[0] - cx));
  let tl = 0, bestSum = Infinity;
  rect.forEach((p, i) => { if (p[0] + p[1] < bestSum) { bestSum = p[0] + p[1]; tl = i; } });
  rect = [rect[tl], rect[(tl + 1) % 4], rect[(tl + 2) % 4], rect[(tl + 3) % 4]];

  // leicht nach innen ziehen (Schatten/Randunschärfe)
  const inset = 1.2;
  rect = rect.map(p => {
    const dx = cx - p[0], dy = cy - p[1], len = Math.hypot(dx, dy) || 1;
    return [p[0] + dx / len * inset, p[1] + dy / len * inset];
  });
  return rect;
}
