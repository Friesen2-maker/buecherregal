// Texterkennung (Tesseract, lokal aus ./vendor/ocr) zum Finden gedruckter ISBN-Nummern, z. B. „Weitere Titel der Reihe“ im Buch.
import { normalizeIsbn } from './util.js';

let workerP = null;
const base = new URL('../vendor/ocr/', import.meta.url).href;

function loadScript(src) {
  return new Promise((res, rej) => {
    if (window.Tesseract) return res();
    const s = document.createElement('script');
    s.src = src; s.onload = res; s.onerror = () => rej(new Error('Texterkennung konnte nicht geladen werden.'));
    document.head.append(s);
  });
}

async function getWorker() {
  if (workerP) return workerP;
  workerP = (async () => {
    await loadScript(base + 'tesseract.min.js');
    const w = await Tesseract.createWorker('eng', 1, {
      workerPath: base + 'worker.min.js', corePath: base, langPath: base, workerBlobURL: false, gzip: true,
    });
    await w.setParameters({ tessedit_char_whitelist: '0123456789-–—ISBNXx:. ', preserve_interword_spaces: '1', tessedit_pageseg_mode: '6' });
    return w;
  })().catch(e => { workerP = null; throw e; });
  return workerP;
}

// Alle gültigen ISBN-13 (auch ISBN-10 mit „ISBN“-Vorsatz) aus einem Text
export function extractIsbns(text) {
  const found = new Set();
  const lines = String(text || '').split(/\n+/);
  const scan = str => {
    const digits = str.replace(/[^0-9]/g, '');
    for (let i = 0; i + 13 <= digits.length; i++) {
      const c = digits.slice(i, i + 13);
      if (/^97[89]/.test(c) && normalizeIsbn(c) === c) found.add(c);
    }
    const m = str.match(/ISBN[^0-9]{0,12}((?:\d[-\s]?){9}[\dXx])/gi) || [];
    m.forEach(x => { const i13 = normalizeIsbn(x.replace(/^ISBN[^0-9]*/i, '')); if (i13) found.add(i13); });
  };
  lines.forEach((l, i) => { scan(l); if (i + 1 < lines.length) scan(l + ' ' + lines[i + 1]); });
  return [...found];
}

async function prepare(file) {
  const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' }).catch(() => createImageBitmap(file));
  const k = Math.min(2, 2400 / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  const x = c.getContext('2d');
  x.filter = 'grayscale(1) contrast(1.6)';
  x.drawImage(bmp, 0, 0, c.width, c.height);
  return c;
}

// Liefert { isbns, text }
export async function readIsbnsFromPhoto(file, onStatus = () => {}) {
  onStatus('Texterkennung wird geladen …');
  const w = await getWorker();
  onStatus('Text wird gelesen …');
  const canvas = await prepare(file);
  const { data } = await w.recognize(canvas);
  return { isbns: extractIsbns(data.text), text: data.text };
}
