// Startanimation: CLYDS-Logo wird zum Bücherregal (nach dem Ablauf der Buchwerkstatt-Intro). Reine Canvas-Zeichnung. Tippen überspringt.
const PINK = '#ff1f8f', VIOLETT = '#7a2cf0', BG = '#0b0d14', PAPER = '#1b1f38', MUTED = '#8d96b3';
const W = 560, H = 340;
const ARCS = [[60, 50], [42, 42], [24, 30]];
const seg = (t, a, b) => { const x = Math.min(1, Math.max(0, (t - a) / (b - a))); return x * x * (3 - 2 * x); };
const lerp = (a, b, x) => a + (b - a) * x;
const rad = d => d * Math.PI / 180;
const FONT = 'system-ui, "Segoe UI", Roboto, Arial, sans-serif';

function grad(c, x1, x2) {
  const g = c.createLinearGradient(x1, 0, x2, 0);
  g.addColorStop(0, PINK); g.addColorStop(1, VIOLETT);
  return g;
}

function drawArcs(c, cx, cy, k, alpha = 1) {
  if (alpha <= 0) return;
  c.save();
  c.translate(cx, cy);
  c.globalAlpha = alpha;
  c.strokeStyle = grad(c, -65 * k, 75 * k);
  c.lineWidth = 11 * k; c.lineCap = 'round';
  for (const [r, a] of ARCS) { c.beginPath(); c.arc(0, 0, r * k, -rad(a), rad(a), true); c.stroke(); }
  c.restore();
}

// Buchrücken im Regal: Höhe wächst mit p (0..1)
const BOOKS = [[11, .78], [9, .92], [13, .66], [10, .84], [12, .95], [9, .7], [11, .88]];

function drawShelf(c, cx, cy, build, alpha) {
  if (alpha <= 0) return;
  const w = 150, h = 170, x0 = cx - w / 2, y0 = cy - h / 2;
  c.save();
  c.globalAlpha = alpha;
  c.lineWidth = 3; c.lineJoin = 'round';
  c.strokeStyle = grad(c, x0, x0 + w);
  c.fillStyle = PAPER;
  c.beginPath(); c.roundRect(x0, y0, w, h, 6); c.fill(); c.stroke();
  const rows = 3, rh = h / rows;
  for (let r = 0; r < rows; r++) {
    const by = y0 + (r + 1) * rh; // Brett-Unterkante
    // Bücher der Reihe
    let x = x0 + 10;
    BOOKS.forEach(([bw, bh], i) => {
      const idx = r * BOOKS.length + i;
      const p = seg(build, 0.05 + idx * 0.035, 0.45 + idx * 0.035);
      const bhh = (rh - 14) * bh * p;
      if (x + bw > x0 + w - 8) return;
      if (bhh > 1) {
        const g = c.createLinearGradient(0, by - bhh, 0, by);
        g.addColorStop(0, PINK); g.addColorStop(1, VIOLETT);
        c.fillStyle = g;
        c.globalAlpha = alpha * (0.55 + 0.45 * ((i + r) % 3) / 2);
        c.beginPath(); c.roundRect(x, by - 3 - bhh, bw, bhh, 2); c.fill();
      }
      x += bw + 3;
    });
    c.globalAlpha = alpha;
    // Brett
    if (r < rows - 1) { c.fillStyle = grad(c, x0, x0 + w); c.fillRect(x0 + 3, by - 3, w - 6, 3); }
  }
  c.restore();
}

export function paintFrame(c, t, version = '') {
  c.clearRect(0, 0, W, H);
  c.fillStyle = BG;
  c.beginPath(); c.roundRect(0, 0, W, H, 18); c.fill();
  const cx = W / 2, cy = 140;
  c.font = `bold 58px ${FONT}`;
  const word = 'LYDS', gap = 5;
  const wordW = [...word].reduce((s, ch) => s + c.measureText(ch).width + gap, 0) - gap;
  const total = 131 + 26 + wordW;
  const c0x = cx - total / 2 + 66;
  const move = seg(t, 0.12, 0.45);
  const k = lerp(1, 0.5, move), ax = lerp(c0x, cx, move);
  // Schriftzug LYDS blendet aus
  const la = 1 - seg(t, 0.06, 0.26);
  if (la > 0) {
    c.save();
    c.globalAlpha = la;
    c.font = `bold 58px ${FONT}`;
    c.fillStyle = grad(c, c0x - 66, c0x + 66 + 26 + wordW);
    let tx = c0x + 66 + 26;
    const ty = cy + 21;
    for (const ch of word) { c.fillText(ch, tx, ty); tx += c.measureText(ch).width + gap; }
    c.restore();
  }
  // Regal erscheint, dann füllt es sich mit Büchern
  drawShelf(c, cx, cy, seg(t, 0.50, 0.90), seg(t, 0.32, 0.52));
  // C (Emblem) wandert in die Mitte und blendet in das Regal über
  drawArcs(c, ax, cy, k, 1 - seg(t, 0.40, 0.56));
  // Titel: großes C-Emblem + „LYDS Bücherregal“ wie im Logo
  const ta = seg(t, 0.86, 1);
  if (ta > 0) {
    c.save();
    c.globalAlpha = ta;
    c.font = `bold 28px ${FONT}`;
    const txt = 'LYDS Bücherregal', tw = c.measureText(txt).width;
    const k2 = 0.5, ew = 58 * k2 + 14, total = ew + 10 + tw, xs = cx - total / 2;
    const ay = 292 - (1 - ta) * 6;
    drawArcs(c, xs + 32 * k2 + 4, ay, k2, 1);
    c.fillStyle = grad(c, xs, xs + total);
    c.fillText(txt, xs + ew + 10, ay + 10);
    c.restore();
  }
  if (version) { c.font = `12px ${FONT}`; c.fillStyle = MUTED; c.fillText(version, W - 16 - c.measureText(version).width, H - 14); }
}

export function playIntro(version = '', duration = 3000) {
  return new Promise(resolve => {
    const ov = document.createElement('div');
    ov.className = 'intro-ov';
    const cv = document.createElement('canvas');
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    cv.width = W * dpr; cv.height = H * dpr;
    ov.append(cv);
    document.body.append(ov);
    const c = cv.getContext('2d');
    c.scale(dpr, dpr);
    let done = false;
    const t0 = performance.now();
    const end = () => {
      if (done) return;
      done = true;
      paintFrame(c, 1, version);
      ov.classList.add('out');
      setTimeout(() => { ov.remove(); resolve(); }, 300);
    };
    ov.addEventListener('pointerdown', end);
    const step = now => {
      if (done) return;
      const t = Math.min(1, (now - t0) / duration);
      paintFrame(c, t, version);
      if (t >= 1) setTimeout(end, 2200); else requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  });
}
