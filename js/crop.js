// Zuschnitt-Editor
// Standard "Rechteck": der Ausschnitt bleibt immer ein Rechteck. Ecken ziehen ändert zwei Seiten, die Seitenmitten (Balken)
// verschieben je eine Seite, Ziehen im Inneren verschiebt alles, "Neigung" dreht fein. Lupe zeigt die Stelle unter dem Finger.
// Modus "Perspektive": vier freie Ecken (für schräg aufgenommene Bücher).
import { h } from './util.js';
import { sheet, toast } from './ui.js';
import { warpRGBA, rotateRGBA, detectBookQuad } from './geom.js';

const TITLES = { spine: 'Rücken', edge: 'Farbschnitt', cover: 'Cover', back: 'Rückseite' };
const HINTS = {
  spine: 'Buch flach auf eine einfarbige, kontrastreiche Unterlage legen (Rücken nach oben) und von oben fotografieren.',
  edge: 'Buch mit der Seitenkante (Farbschnitt) nach oben auf eine einfarbige Unterlage legen und von oben fotografieren.',
  cover: 'Buch flach auf eine einfarbige Unterlage legen, Cover nach oben, von oben fotografieren.',
  back: 'Buch flach auf eine einfarbige Unterlage legen, Rückseite nach oben, von oben fotografieren.',
};
const MINS = 14; // minimale Seitenlänge in Quellpixeln

// ---- Rechteck <-> Viereck (a = Drehwinkel der x-Achse, Bogenmaß)
export function rectToQuad(R) {
  const c = Math.cos(R.a), s = Math.sin(R.a);
  return [[-R.w / 2, -R.h / 2], [R.w / 2, -R.h / 2], [R.w / 2, R.h / 2], [-R.w / 2, R.h / 2]]
    .map(([x, y]) => [R.cx + x * c - y * s, R.cy + x * s + y * c]);
}
export function quadToRect(q) {
  const d = (p, r) => Math.hypot(p[0] - r[0], p[1] - r[1]);
  const a = Math.atan2(q[1][1] - q[0][1] + q[2][1] - q[3][1], q[1][0] - q[0][0] + q[2][0] - q[3][0]);
  return {
    cx: (q[0][0] + q[1][0] + q[2][0] + q[3][0]) / 4, cy: (q[0][1] + q[1][1] + q[2][1] + q[3][1]) / 4,
    w: (d(q[0], q[1]) + d(q[3], q[2])) / 2, h: (d(q[0], q[3]) + d(q[1], q[2])) / 2, a,
  };
}
function defaultRect(w, hh) {
  const m = 0.12;
  return { cx: w / 2, cy: hh / 2, w: w * (1 - 2 * m), h: hh * (1 - 2 * m), a: 0 };
}

// Zieht an einer Ecke (kind 'corner', idx 0..3 = TL,TR,BR,BL) oder Seite (kind 'edge', idx 0..3 = oben,rechts,unten,links) zum Punkt p.
export function dragRect(R, kind, idx, p) {
  const c = Math.cos(R.a), s = Math.sin(R.a);
  const lx = (p[0] - R.cx) * c + (p[1] - R.cy) * s;
  const ly = -(p[0] - R.cx) * s + (p[1] - R.cy) * c;
  const hw = R.w / 2, hh = R.h / 2;
  const shift = (dx, dy) => { R.cx += dx * c - dy * s; R.cy += dx * s + dy * c; };
  if (kind === 'corner') {
    const sx = idx === 1 || idx === 2 ? 1 : -1;
    const sy = idx === 2 || idx === 3 ? 1 : -1;
    const ox = -sx * hw, oy = -sy * hh;
    let nx = lx, ny = ly;
    if ((nx - ox) * sx < MINS) nx = ox + sx * MINS;
    if ((ny - oy) * sy < MINS) ny = oy + sy * MINS;
    R.w = Math.abs(nx - ox); R.h = Math.abs(ny - oy);
    shift((nx + ox) / 2, (ny + oy) / 2);
  } else if (idx === 0) {
    const t = Math.min(ly, hh - MINS); R.h = hh - t; shift(0, (t + hh) / 2);
  } else if (idx === 2) {
    const b = Math.max(ly, -hh + MINS); R.h = b + hh; shift(0, (b - hh) / 2);
  } else if (idx === 3) {
    const l = Math.min(lx, hw - MINS); R.w = hw - l; shift((l + hw) / 2, 0);
  } else if (idx === 1) {
    const r = Math.max(lx, -hw + MINS); R.w = r + hw; shift((r - hw) / 2, 0);
  }
}

// file: Blob/File; side: 'spine'|'edge'|'cover'|'back'. Ergebnis: {blob, w, h} oder null (abgebrochen)
export function openCropper(file, side) {
  return new Promise(async resolve => {
    let bmp;
    try { bmp = await createImageBitmap(file, { imageOrientation: 'from-image' }); }
    catch { try { bmp = await createImageBitmap(file); } catch { toast('Bild konnte nicht gelesen werden.'); resolve(null); return; } }

    const MAXS = 1800;
    const k0 = Math.min(1, MAXS / Math.max(bmp.width, bmp.height));
    const sw = Math.round(bmp.width * k0), sh = Math.round(bmp.height * k0);
    const src = document.createElement('canvas');
    src.width = sw; src.height = sh;
    const sctx = src.getContext('2d', { willReadFrequently: true });
    sctx.drawImage(bmp, 0, 0, sw, sh);
    bmp.close?.();
    const srcData = sctx.getImageData(0, 0, sw, sh);

    let mode = 'rect'; // 'rect' | 'free'
    let R = defaultRect(sw, sh);
    let quad = rectToQuad(R);
    let userRot = 0;
    let done = false;
    const hist = [];
    const snap = () => { hist.push({ mode, R: { ...R }, quad: quad.map(p => [...p]), userRot }); if (hist.length > 40) hist.shift(); };

    const view = h('canvas', { class: 'crop-canvas' });
    const maxW = Math.min(window.innerWidth - 28, 720);
    const maxH = Math.max(220, Math.round(window.innerHeight * 0.46));
    const kd = Math.min(maxW / sw, maxH / sh);
    view.width = Math.round(sw * kd);
    view.height = Math.round(sh * kd);
    view.style.width = view.width + 'px';
    view.style.height = view.height + 'px';
    const loupe = h('canvas', { class: 'crop-loupe', width: 120, height: 120 });
    loupe.style.display = 'none';

    const prev = h('canvas', { class: 'crop-prev' });
    const info = h('div', { class: 'muted small' }, '');
    const modeBtn = h('button', { class: 'btn', onclick: () => { snap(); setMode(mode === 'rect' ? 'free' : 'rect'); } }, '');
    const tilt = h('input', { type: 'range', min: -15, max: 15, step: 0.1, value: 0, 'aria-label': 'Neigung' });

    const handles = () => {
      const hs = quad.map((p, i) => ({ kind: 'corner', idx: i, p }));
      if (mode === 'rect') {
        for (let i = 0; i < 4; i++) {
          const a = quad[i], b = quad[(i + 1) % 4];
          hs.push({ kind: 'edge', idx: i, p: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], a, b });
        }
      }
      return hs;
    };

    function draw() {
      const c = view.getContext('2d');
      c.clearRect(0, 0, view.width, view.height);
      c.drawImage(src, 0, 0, view.width, view.height);
      c.save();
      c.fillStyle = 'rgba(0,0,0,.5)';
      c.beginPath();
      c.rect(0, 0, view.width, view.height);
      quad.forEach((p, i) => (i ? c.lineTo(p[0] * kd, p[1] * kd) : c.moveTo(p[0] * kd, p[1] * kd)));
      c.closePath();
      c.fill('evenodd');
      c.restore();
      c.strokeStyle = '#ffd166';
      c.lineWidth = 2;
      c.beginPath();
      quad.forEach((p, i) => (i ? c.lineTo(p[0] * kd, p[1] * kd) : c.moveTo(p[0] * kd, p[1] * kd)));
      c.closePath();
      c.stroke();
      handles().forEach(hd => {
        const x = hd.p[0] * kd, y = hd.p[1] * kd;
        if (hd.kind === 'corner') {
          c.beginPath();
          c.arc(x, y, 12, 0, Math.PI * 2);
          c.fillStyle = '#ffd166'; c.fill();
          c.strokeStyle = '#000'; c.lineWidth = 1.5; c.stroke();
        } else {
          // Balken quer zur Kante
          const ang = Math.atan2(hd.b[1] - hd.a[1], hd.b[0] - hd.a[0]) + Math.PI / 2;
          c.save();
          c.translate(x, y); c.rotate(ang);
          c.beginPath();
          c.roundRect(-5, -15, 10, 30, 5);
          c.fillStyle = '#fff'; c.fill();
          c.strokeStyle = '#000'; c.lineWidth = 1.5; c.stroke();
          c.restore();
        }
      });
    }

    function drawLoupe(pt) {
      const L = loupe.width, half = 45, k = L / (half * 2);
      const c = loupe.getContext('2d');
      c.clearRect(0, 0, L, L);
      c.fillStyle = '#000'; c.fillRect(0, 0, L, L);
      c.drawImage(src, pt[0] - half, pt[1] - half, half * 2, half * 2, 0, 0, L, L);
      c.strokeStyle = '#ffd166'; c.lineWidth = 2;
      c.beginPath();
      quad.forEach((q, i) => { const x = (q[0] - pt[0] + half) * k, y = (q[1] - pt[1] + half) * k; i ? c.lineTo(x, y) : c.moveTo(x, y); });
      c.closePath(); c.stroke();
      c.strokeStyle = '#fff'; c.lineWidth = 1;
      c.beginPath(); c.moveTo(L / 2 - 9, L / 2); c.lineTo(L / 2 + 9, L / 2); c.moveTo(L / 2, L / 2 - 9); c.lineTo(L / 2, L / 2 + 9); c.stroke();
      c.strokeStyle = '#000'; c.lineWidth = 3; c.strokeRect(1.5, 1.5, L - 3, L - 3);
      loupe.style.display = 'block';
      if (pt[0] * kd > view.width / 2) { loupe.style.left = '6px'; loupe.style.right = 'auto'; } else { loupe.style.right = '6px'; loupe.style.left = 'auto'; }
    }

    function result(maxSide) {
      let r = warpRGBA(srcData.data, sw, sh, quad, maxSide);
      const rot = ((r.w > r.h ? 90 : 0) + userRot) % 360; // erwartet Hochformat
      if (rot) r = rotateRGBA(r, rot);
      return r;
    }
    function updatePreview(maxSide = 420) {
      const r = result(maxSide);
      prev.width = r.w; prev.height = r.h;
      prev.getContext('2d').putImageData(new ImageData(r.data, r.w, r.h), 0, 0);
      info.textContent = `Ergebnis: Seitenverhältnis ${(r.w / r.h).toFixed(2)} (Breite : Höhe)`;
    }
    let raf = 0;
    const lowPreview = () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; updatePreview(150); }); };

    function refresh() {
      if (mode === 'rect') quad = rectToQuad(R);
      draw();
    }
    function setMode(m) {
      mode = m;
      if (m === 'rect') { R = quadToRect(quad); quad = rectToQuad(R); }
      modeBtn.textContent = m === 'rect' ? '▭ Rechteck (fix)' : '◇ Perspektive (frei)';
      tilt.disabled = m !== 'rect';
      draw(); updatePreview();
    }

    function runAuto(silent) {
      const k = Math.min(1, 320 / Math.max(sw, sh));
      const dw = Math.round(sw * k), dh = Math.round(sh * k);
      const c = document.createElement('canvas');
      c.width = dw; c.height = dh;
      const cx = c.getContext('2d', { willReadFrequently: true });
      cx.drawImage(src, 0, 0, dw, dh);
      const d = cx.getImageData(0, 0, dw, dh);
      const q = detectBookQuad(d.data, dw, dh);
      if (q) {
        if (!silent) snap();
        quad = q.map(p => [p[0] / k, p[1] / k]);
        if (mode === 'rect') { R = quadToRect(quad); quad = rectToQuad(R); }
        draw(); updatePreview();
        if (!silent) toast('Buch erkannt – deine vorige Auswahl holst du mit ↶ zurück.');
        return true;
      }
      if (!silent) toast('Kein Buch erkannt. Rahmen von Hand setzen (einfarbige Unterlage hilft).');
      return false;
    }

    function undo() {
      const s = hist.pop();
      if (!s) { toast('Nichts zum Rückgängigmachen.'); return; }
      mode = s.mode; R = s.R; quad = s.quad; userRot = s.userRot;
      modeBtn.textContent = mode === 'rect' ? '▭ Rechteck (fix)' : '◇ Perspektive (frei)';
      tilt.disabled = mode !== 'rect';
      draw(); updatePreview();
    }

    // ---- Bedienung per Finger/Maus
    let drag = null;
    const pos = e => {
      const r = view.getBoundingClientRect();
      return [(e.clientX - r.left) / kd, (e.clientY - r.top) / kd];
    };
    const inPoly = p => {
      let inside = false;
      for (let i = 0, j = 3; i < 4; j = i++) {
        const [xi, yi] = quad[i], [xj, yj] = quad[j];
        if ((yi > p[1]) !== (yj > p[1]) && p[0] < (xj - xi) * (p[1] - yi) / (yj - yi) + xi) inside = !inside;
      }
      return inside;
    };
    view.addEventListener('pointerdown', e => {
      const p = pos(e);
      const reach = 44 / kd;
      let best = null, bd = reach * reach;
      handles().forEach(hd => {
        const w = hd.kind === 'corner' ? 1 : 1.35; // Ecken haben Vorrang
        const d = ((hd.p[0] - p[0]) ** 2 + (hd.p[1] - p[1]) ** 2) * w;
        if (d < bd) { bd = d; best = hd; }
      });
      if (best) drag = { kind: best.kind, idx: best.idx };
      else if (mode === 'rect' && inPoly(p)) drag = { kind: 'move', last: p };
      if (drag) { snap(); view.setPointerCapture(e.pointerId); e.preventDefault(); }
    });
    view.addEventListener('pointermove', e => {
      if (!drag) return;
      const p = pos(e);
      p[0] = Math.max(0, Math.min(sw, p[0])); p[1] = Math.max(0, Math.min(sh, p[1]));
      let lp = p;
      if (drag.kind === 'move') {
        R.cx += p[0] - drag.last[0]; R.cy += p[1] - drag.last[1]; drag.last = p; refresh(); lowPreview(); return;
      }
      if (mode === 'rect') {
        dragRect(R, drag.kind, drag.idx, p);
        refresh();
        lp = handles().find(hd => hd.kind === drag.kind && hd.idx === drag.idx).p;
      } else {
        quad[drag.idx] = p;
        draw();
      }
      drawLoupe(lp);
      lowPreview();
    });
    const end = () => { if (drag) { drag = null; loupe.style.display = 'none'; updatePreview(); } };
    view.addEventListener('pointerup', end);
    view.addEventListener('pointercancel', end);

    // Neigung (Feindrehung des Rechtecks)
    let aStart = 0;
    const tiltStart = () => { snap(); aStart = R.a; };
    tilt.addEventListener('pointerdown', tiltStart);
    tilt.addEventListener('input', () => { if (mode !== 'rect') return; R.a = aStart + (+tilt.value) * Math.PI / 180; refresh(); lowPreview(); });
    tilt.addEventListener('change', () => { tilt.value = 0; updatePreview(); });

    const body = h('div', { class: 'crop' },
      h('p', { class: 'muted small' }, HINTS[side] || ''),
      h('p', { class: 'muted small' }, 'Ecken ziehen = Rahmen vergrößern/verkleinern. Weiße Balken = eine Seite verschieben. Im Rahmen ziehen = alles verschieben. Das Ergebnis wird immer zu einem geraden Rechteck entzerrt.'),
      h('div', { class: 'crop-view' }, view, loupe),
      h('div', { class: 'row wrap' },
        h('button', { class: 'btn', onclick: () => runAuto(false) }, '✨ Auto'),
        h('button', { class: 'btn', 'aria-label': 'Rückgängig', onclick: undo }, '↶'),
        h('button', { class: 'btn', onclick: () => { snap(); R = defaultRect(sw, sh); quad = rectToQuad(R); mode = 'rect'; setMode('rect'); } }, 'Zurücksetzen'),
        h('button', { class: 'btn', onclick: () => { snap(); userRot = (userRot + 90) % 360; updatePreview(); } }, '⟳ Drehen'),
        modeBtn),
      h('label', { class: 'field tilt' }, h('span', { class: 'lbl' }, 'Neigung (Feindrehung des Rahmens)'), tilt),
      h('div', { class: 'crop-prev-wrap' }, prev),
      info);

    const s = sheet({
      title: (TITLES[side] || 'Foto') + ' zuschneiden',
      body,
      wide: true,
      onClose: () => finish(null),
      actions: [
        { label: 'Abbrechen', onclick: c => { c(); finish(null); } },
        {
          label: 'Übernehmen', kind: 'primary', onclick: c => {
            const r = result(1000);
            const cv = document.createElement('canvas');
            cv.width = r.w; cv.height = r.h;
            cv.getContext('2d').putImageData(new ImageData(r.data, r.w, r.h), 0, 0);
            cv.toBlob(blob => { c(); finish(blob ? { blob, w: r.w, h: r.h } : null); }, 'image/jpeg', 0.86);
          },
        },
      ],
    });
    function finish(v) { if (!done) { done = true; resolve(v); } }

    setMode('rect');
    if (runAuto(true)) toast('Buch automatisch erkannt – bitte Rahmen prüfen.');
    window.__crop = {
      get quad() { return quad; }, get R() { return R; }, get mode() { return mode; }, kd, view, runAuto, undo, setMode,
      get histLen() { return hist.length; }, sheet: s,
    };
  });
}
