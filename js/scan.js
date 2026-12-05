// ISBN-Scanner über die Kamera (Chrome auf Android: BarcodeDetector)
import { h } from './util.js';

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

    video.play().catch(() => {});
    const tick = async () => {
      if (stopped) return;
      try {
        if (video.readyState >= 2) {
          const codes = await detector.detect(video);
          for (const c of codes) {
            const v = String(c.rawValue || '');
            if (/^97[89]\d{10}$/.test(v)) { navigator.vibrate?.(60); finish(v); return; }
          }
        }
      } catch { /* einzelne Fehlversuche ignorieren */ }
      setTimeout(tick, 180);
    };
    tick();
  });
}
