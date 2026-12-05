// ISBN-Scanner über die Kamera (Chrome auf Android: BarcodeDetector)
import { h, normalizeIsbn } from './util.js';

export function scannerSupported() {
  return 'BarcodeDetector' in window && !!navigator.mediaDevices?.getUserMedia;
}

// Gibt die erkannte ISBN-Zahl (nur Ziffern) zurück oder null bei Abbruch. Wirft bei fehlender Unterstützung/Kamera.
export async function scanBarcode() {
  if (!scannerSupported()) throw new Error('Scanner wird auf diesem Gerät/Browser nicht unterstützt.');
  const detector = new BarcodeDetector({ formats: ['ean_13', 'ean_8', 'upc_a', 'code_128'] });
  const stream = await navigator.mediaDevices.getUserMedia({
    video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
    audio: false,
  });
  return new Promise(resolve => {
    let stopped = false;
    const video = h('video', { playsinline: true, muted: true, autoplay: true });
    video.srcObject = stream;
    const hint = h('div', { class: 'scan-hint' }, 'Halte den Barcode auf der Buchrückseite (ISBN, beginnt mit 978 oder 979) in den Rahmen.');
    const manual = h('button', { class: 'btn', onclick: () => finish(null) }, 'Abbrechen');
    const overlay = h('div', { class: 'scan-overlay' },
      video,
      h('div', { class: 'scan-frame' }),
      hint,
      manual);
    document.body.append(overlay);

    function finish(value) {
      if (stopped) return;
      stopped = true;
      stream.getTracks().forEach(t => t.stop());
      overlay.remove();
      resolve(value);
    }

    const status = h('div', { class: 'scan-status' }, '');
    const confirmBox = h('div', { class: 'scan-confirm', style: { display: 'none' } });
    overlay.append(status, confirmBox);
    let last = '', same = 0, paused = false;

    function ask(code) {
      paused = true;
      navigator.vibrate?.(40);
      confirmBox.style.display = 'flex';
      confirmBox.replaceChildren(
        h('div', {}, 'Erkannt: ISBN ', h('b', {}, code)),
        h('div', { class: 'row' },
          h('button', { class: 'btn primary', onclick: () => finish(code) }, 'Übernehmen'),
          h('button', { class: 'btn', onclick: () => { confirmBox.style.display = 'none'; last = ''; same = 0; status.textContent = ''; paused = false; tick(); } }, 'Weiter scannen')));
    }

    video.play().catch(() => {});
    const tick = async () => {
      if (stopped || paused) return;
      try {
        if (video.readyState >= 2) {
          const codes = await detector.detect(video);
          // nur gültige ISBN-13 (978/979, Prüfsumme stimmt) – Preis- und Handelscodes werden ignoriert
          const hit = codes.map(c => String(c.rawValue || '')).find(v => /^97[89]\d{10}$/.test(v) && normalizeIsbn(v) === v);
          if (hit) {
            same = hit === last ? same + 1 : 1; last = hit;
            status.textContent = `Lese ${hit} … (${Math.min(same, 4)}/4)`;
            if (same >= 4) { ask(hit); return; } // gleicher Code in 4 Bildern hintereinander
          } else { same = 0; last = ''; status.textContent = ''; }
        }
      } catch { /* einzelne Fehlversuche ignorieren */ }
      setTimeout(tick, 220);
    };
    tick();
  });
}
