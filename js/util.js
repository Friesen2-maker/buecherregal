// Kleine Hilfsfunktionen: DOM, ISBN, Farben, Formatierung

export function h(tag, attrs, ...children) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') e.className = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(e.style, v);
    else if (k.startsWith('on') && typeof v === 'function') e.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'dataset') Object.assign(e.dataset, v);
    else if (['value', 'checked', 'disabled', 'selected', 'textContent', 'innerHTML'].includes(k)) e[k] = v;
    else e.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat(Infinity)) {
    if (c == null || c === false) continue;
    e.append(c.nodeType ? c : document.createTextNode(String(c)));
  }
  return e;
}

// Ersetzt die Kinder von parent; flacht Arrays ab und ignoriert null/false
export function setChildren(parent, ...children) {
  parent.replaceChildren(...children.flat(Infinity).filter(c => c != null && c !== false).map(c => (c.nodeType ? c : document.createTextNode(String(c)))));
}

export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export function fmtCm(n) {
  return (Math.round(n * 10) / 10).toFixed(1).replace('.', ',');
}

export function num(v, fallback = 0) {
  const n = parseFloat(String(v).replace(',', '.'));
  return Number.isFinite(n) ? n : fallback;
}

// ---------- ISBN ----------
export function cleanIsbn(s) {
  return String(s || '').replace(/[^0-9Xx]/g, '').toUpperCase();
}
function validIsbn13(c) {
  if (!/^\d{13}$/.test(c)) return false;
  let sum = 0;
  for (let i = 0; i < 12; i++) sum += +c[i] * (i % 2 ? 3 : 1);
  return (10 - (sum % 10)) % 10 === +c[12];
}
function validIsbn10(c) {
  if (!/^\d{9}[\dX]$/.test(c)) return false;
  let sum = 0;
  for (let i = 0; i < 9; i++) sum += +c[i] * (10 - i);
  sum += c[9] === 'X' ? 10 : +c[9];
  return sum % 11 === 0;
}
export function isbn10to13(i10) {
  const core = '978' + i10.slice(0, 9);
  let sum = 0;
  for (let i = 0; i < 12; i++) sum += +core[i] * (i % 2 ? 3 : 1);
  return core + ((10 - (sum % 10)) % 10);
}
export function isbn13to10(i13) {
  if (!i13 || !i13.startsWith('978')) return null;
  const core = i13.slice(3, 12);
  let sum = 0;
  for (let i = 0; i < 9; i++) sum += +core[i] * (10 - i);
  const c = (11 - (sum % 11)) % 11;
  return core + (c === 10 ? 'X' : String(c));
}
// Gibt eine gültige ISBN-13 zurück oder null
export function normalizeIsbn(s) {
  const c = cleanIsbn(s);
  if (c.length === 10 && validIsbn10(c)) return isbn10to13(c);
  if (c.length === 13 && validIsbn13(c)) return c;
  return null;
}

// Leseprobe-Links (Thalia/Amazon bieten dafür keine öffentliche Schnittstelle -> Seite zur ISBN öffnen)
export function thaliaUrl(isbn13) {
  return 'https://www.thalia.de/suche?sq=' + encodeURIComponent(isbn13);
}
export function amazonUrl(isbn13) {
  const i10 = isbn13to10(isbn13);
  return i10 ? 'https://www.amazon.de/dp/' + i10 : 'https://www.amazon.de/s?k=' + encodeURIComponent(isbn13);
}

export function amazonReviewsUrl(isbn13) {
  const i10 = isbn13to10(isbn13);
  return i10 ? 'https://www.amazon.de/product-reviews/' + i10 : 'https://www.amazon.de/s?k=' + encodeURIComponent(isbn13);
}

// ---------- Farben für erzeugte Buchrücken ----------
export function hashColor(str) {
  let hsh = 0;
  for (let i = 0; i < str.length; i++) hsh = (hsh * 31 + str.charCodeAt(i)) >>> 0;
  const hue = hsh % 360;
  const sat = 35 + (hsh >> 9) % 30;
  const lig = 28 + (hsh >> 17) % 22;
  return hslToHex(hue, sat, lig);
}
export function hslToHex(hh, s, l) {
  s /= 100; l /= 100;
  const k = n => (n + hh / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = n => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  const to = x => Math.round(x * 255).toString(16).padStart(2, '0');
  return '#' + to(f(0)) + to(f(8)) + to(f(4));
}
export function textOn(hex) {
  const r = parseInt(hex.slice(1, 3), 16), g = parseInt(hex.slice(3, 5), 16), b = parseInt(hex.slice(5, 7), 16);
  const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return lum > 0.6 ? '#1b1b1b' : '#fdfaf6';
}
// Mittlere Farbe eines Bildes (leicht abgedunkelt für Rücken)
export async function avgColor(blob) {
  try {
    const bmp = await createImageBitmap(blob);
    const c = document.createElement('canvas');
    c.width = c.height = 8;
    const x = c.getContext('2d', { willReadFrequently: true });
    x.drawImage(bmp, 0, 0, 8, 8);
    const d = x.getImageData(0, 0, 8, 8).data;
    let r = 0, g = 0, b = 0;
    for (let i = 0; i < d.length; i += 4) { r += d[i]; g += d[i + 1]; b += d[i + 2]; }
    const n = d.length / 4;
    const to = v => Math.round(clamp(v / n * 0.85, 0, 255)).toString(16).padStart(2, '0');
    bmp.close?.();
    return '#' + to(r) + to(g) + to(b);
  } catch { return null; }
}

export function blobToDataURL(blob) {
  return new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(r.result);
    r.onerror = () => rej(r.error);
    r.readAsDataURL(blob);
  });
}
export async function dataURLToBlob(url) {
  if (typeof url !== 'string' || !/^data:image\//.test(url)) throw new Error('Ungültiges Foto in der Sicherung.');
  const r = await fetch(url);
  return r.blob();
}

export function byOrder(a, b) { return (a.order ?? 0) - (b.order ?? 0); }

// DOM-Methoden ignorieren null/undefined/false (sonst erscheint der Text „null“ in der Oberfläche)
for (const m of ['append', 'prepend', 'replaceChildren']) {
  for (const P of [Element.prototype, DocumentFragment.prototype]) {
    const orig = P[m];
    P[m] = function (...a) { return orig.apply(this, a.filter(x => x != null && x !== false)); };
  }
}

// Nur http(s)-Adressen zulassen (blockt javascript:, data: u. a. aus Fremddaten); sonst leer
export function safeUrl(u) {
  try { const x = new URL(String(u || '')); return (x.protocol === 'https:' || x.protocol === 'http:') ? x.href : ''; } catch { return ''; }
}
