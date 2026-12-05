// Zuschnitt-Editor: vier Eckpunkte, automatische Kantenerkennung, perspektivische Entzerrung
import { h } from './util.js';
import { sheet, toast } from './ui.js';
import { warpRGBA, rotateRGBA, detectBookQuad } from './geom.js';

const TITLES = { spine: 'Rücken', edge: 'Farbschnitt', cover: 'Cover', back: 'Rückseite' };
const HINTS = {
  spine: 'Buch flach auf eine einfarbige, kontrastreiche Unterlage legen (Rücken nach oben) und von oben fotografieren. Die Ecken liegen genau auf den Kanten des Rückens.',
  edge: 'Buch mit der Seitenkante (Farbschnitt) nach oben auf eine einfarbige Unterlage legen und von oben fotografieren. Die Ecken liegen auf den Kanten des Schnitts.',
  cover: 'Buch flach auf eine einfarbige Unterlage legen, Cover nach oben, von oben fotografieren. Die Ecken liegen auf den Ecken des Covers.',
  back: 'Buch flach auf eine einfarbige Unterlage legen, Rückseite nach oben, von oben fotografieren. Die Ecken liegen auf den Ecken der Rückseite.',
};

function defaultQuad(w, h) {
  const m = 0.12;
  return [[w * m, h * m], [w * (1 - m), h * m], [w * (1 - m), h * (1 - m)], [w * m, h * (1 - m)]];
}

// file: Blob/File; side: 'spine'|'edge'|'cover'|'back'
// Ergebnis: {blob, w, h} oder null (abgebrochen)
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

    let quad = defaultQuad(sw, sh);
    let userRot = 0;
    let done = false;

    const view = h('canvas', { class: 'crop-canvas' });
    const maxW = Math.min(window.innerWidth - 28, 720);
    const maxH = Math.max(220, Math.round(window.innerHeight * 0.46));
    const kd = Math.min(maxW / sw, maxH / sh);
    view.width = Math.round(sw * kd);
    view.height = Math.round(sh * kd);
    view.style.width = view.width + 'px';
    view.style.height = view.height + 'px';

    const prev = h('canvas', { class: 'crop-prev' });
    const info = h('div', { class: 'muted small' }, '');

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
      quad.forEach(p => {
        c.beginPath();
        c.arc(p[0] * kd, p[1] * kd, 11, 0, Math.PI * 2);
        c.fillStyle = '#ffd166';
        c.fill();
        c.strokeStyle = '#000';
        c.lineWidth = 1.5;
        c.stroke();
      });
    }

    function result(maxSide) {
      let r = warpRGBA(srcData.data, sw, sh, quad, maxSide);
      const rot = ((r.w > r.h ? 90 : 0) + userRot) % 360; // erwartet Hochformat
      if (rot) r = rotateRGBA(r, rot);
      return r;
    }
    function updatePreview() {
      const r = result(420);
      prev.width = r.w; prev.height = r.h;
      prev.getContext('2d').putImageData(new ImageData(r.data, r.w, r.h), 0, 0);
      info.textContent = `Ergebnis: Seitenverhältnis ${(r.w / r.h).toFixed(2)} (Breite : Höhe)`;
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
        quad = q.map(p => [p[0] / k, p[1] / k]);
        draw(); updatePreview();
        if (!silent) toast('Buch erkannt – bitte Ecken prüfen.');
        return true;
      }
      if (!silent) toast('Kein Buch erkannt. Ecken von Hand setzen (einfarbige Unterlage hilft).');
      return false;
    }

    // Eckpunkte ziehen
    let drag = -1;
    const pos = e => {
      const r = view.getBoundingClientRect();
      return [(e.clientX - r.left) / kd, (e.clientY - r.top) / kd];
    };
    view.addEventListener('pointerdown', e => {
      const [x, y] = pos(e);
      let best = -1, bd = (40 / kd) ** 2;
      quad.forEach((p, i) => { const d = (p[0] - x) ** 2 + (p[1] - y) ** 2; if (d < bd) { bd = d; best = i; } });
      if (best >= 0) { drag = best; view.setPointerCapture(e.pointerId); e.preventDefault(); }
    });
    view.addEventListener('pointermove', e => {
      if (drag < 0) return;
      const [x, y] = pos(e);
      quad[drag] = [Math.max(0, Math.min(sw, x)), Math.max(0, Math.min(sh, y))];
      draw();
    });
    const end = () => { if (drag >= 0) { drag = -1; updatePreview(); } };
    view.addEventListener('pointerup', end);
    view.addEventListener('pointercancel', end);

    const body = h('div', { class: 'crop' },
      h('p', { class: 'muted small' }, HINTS[side] || ''),
      h('div', { class: 'crop-view' }, view),
      h('div', { class: 'row wrap' },
        h('button', { class: 'btn', onclick: () => runAuto(false) }, '✨ Automatisch erkennen'),
        h('button', { class: 'btn', onclick: () => { quad = defaultQuad(sw, sh); draw(); updatePreview(); } }, 'Zurücksetzen'),
        h('button', { class: 'btn', onclick: () => { userRot = (userRot + 90) % 360; updatePreview(); } }, '⟳ Drehen')),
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

    draw();
    if (!runAuto(true)) updatePreview();
    else toast('Buch automatisch erkannt – bitte Ecken prüfen.');
    window.__crop = { get quad() { return quad; }, runAuto, updatePreview, sheet: s };
  });
}
