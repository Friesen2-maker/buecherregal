// Bücherregal – Hauptprogramm: Zustand, Ansichten, Buch-Dialog, Regal-Editor, Sortierung, Backup
import { VERSION } from './version.js';
import { h, setChildren, uid, clamp, fmtCm, num, normalizeIsbn, thaliaUrl, amazonUrl, amazonReviewsUrl, avgColor, blobToDataURL, dataURLToBlob, safeUrl, byOrder } from './util.js';
import { db, putBookInto, photosOfBooks, getFrom, readProfileDb, writeProfileDb, setMetaIn } from './db.js';
import { toast, toastKeep, sheet, confirmDlg, popWasSheet } from './ui.js';
import { lookupIsbn, exploreBooks, isbn13to10, fetchCoverBlob, searchBook, searchAuthor, searchEditions, searchSeries, bestCover, coverChoices, setNetGuard, setGoogleKey, testGoogleKey } from './meta.js';
import { scanBarcode, scannerSupported } from './scan.js';
import { readIsbnsFromPhoto } from './ocr.js';
import { playIntro } from './intro.js';
import { openCropper } from './crop.js';
import { renderRegal, MODES, footprint, fachUsed, flatRuns, defaultColor, noFach, gridDims } from './shelf.js';
import { autoSort } from './sort.js';
import { profiles, activeProfile, switchProfile, addProfile, renameProfile, deleteProfile } from './profiles.js';


// ---------------------------------------------------------------- Zustand
const S = {
  books: [],
  shelves: [],
  photos: new Map(),
  urls: new Map(),
  settings: { mode: 'spine', ppc: null, view: 'regal', shelfId: null, lastBackup: 0, genreOrder: [], sortOrder: 'author', newFach: true },
  sortMode: false,
  fitMode: false,
  wishes: [],
  selected: null,
  query: '',
  genreFilter: '',
  statusFilter: '',
  selectMode: false,
  multi: new Set(),
  listSort: 'title',
  hitIds: null, foundId: null, rq: '',
};

const FORMATS = {
  tb: { label: 'Taschenbuch', h: 18.5, w: 11.5 },
  pb: { label: 'Paperback', h: 19.0, w: 12.5 },
  kb: { label: 'Klappenbroschur', h: 20.5, w: 13.5 },
  hc: { label: 'Hardcover', h: 21.5, w: 14.0 },
  custom: { label: 'Eigene Maße' },
};
const SIDES = [['spine', 'Rücken'], ['edge', 'Farbschnitt'], ['cover', 'Cover'], ['back', 'Rückseite']];
const GENRE_HINTS = ['Cozy / Romcom', 'New Adult', 'Contemporary', 'Dark Romance', 'Romantic Suspense', 'Fantasy', 'Thriller', 'Sonstiges'];

// Regal-Vorlagen. Maße sind Innenmaße der Fächer; geschätzt bzw. nach Herstellerangaben – bitte nachmessen.
// Treppe: Spalte 1 hat n Fächer, Spalte 2 n-1, … (Zeilen von oben; Platzhalter rechts oben)
function stairFaecher(n, w, h) {
  const out = [];
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) out.push({ w, h, ...(c > r ? { void: true } : {}) });
  return out;
}
// Link (z. B. POCO) → Name und Außenmaße B×H×T aus der Adresse; kein Seitenabruf (Shops sperren das)
function parseShopLink(url) {
  let u; try { u = new URL(url.trim()); } catch { return null; }
  const slug = decodeURIComponent(u.pathname).split('/').filter(Boolean).pop() || '';
  const m = slug.match(/(\d+(?:[.,]\d+)?)x(\d+(?:[.,]\d+)?)x(\d+(?:[.,]\d+)?)\s*cm/i);
  if (!m) return { name: '', stair: /stufen|treppe/i.test(slug), dims: null, host: u.hostname };
  const nums = m.slice(1, 4).map(x => parseFloat(x.replace(',', '.')));
  const name = slug.slice(0, m.index).replace(/-+$/, '').replace(/-ca$/i, '').replace(/-b-h-t$/i, '').replace(/-/g, ' ').replace(/\s+/g, ' ').trim();
  return { name: name.replace(/^./, c => c.toUpperCase()), stair: /stufen|treppe/i.test(slug), dims: { b: nums[0], h: nums[1], t: nums[2] }, host: u.hostname };
}
function shelfFromLink(url) {
  const p = parseShopLink(url);
  if (!p || !p.dims) return null;
  const { b, h: hh } = p.dims;
  const wall = 3.5; // Brett-/Wandstärken je Fach grob abgezogen
  const n = p.stair ? 3 : 1;
  const w = Math.round(((b / n) - wall) * 2) / 2, hi = Math.round(((hh / n) - wall) * 2) / 2;
  const preset = p.stair
    ? { name: p.name || 'Stufenregal', theme: /schwarz/i.test(p.name) ? 'black' : 'white', cols: n, faecher: stairFaecher(n, w, hi) }
    : { name: p.name || 'Regal', theme: 'white', cols: 1, faecher: [{ w: Math.round((b - 4) * 2) / 2, h: Math.round((hh - 4) * 2) / 2 }] };
  const note = `Aus dem Link gelesen: ${p.name || 'Regal'}, außen ${b}×${hh}×${p.dims.t} cm (B×H×T). ` + (p.stair
    ? `Treppenform mit 3 Stufen angenommen – Fachgröße ${w}×${hi} cm ist aus den Außenmaßen berechnet. `
    : 'Anzahl und Anordnung der Fächer stehen nicht im Link – ein einzelnes Fach als Start, bitte anpassen. ') + 'Bitte nachmessen.';
  return { preset: { ...preset, name: preset.name + ' (Link)' }, note };
}

const todayIso = () => new Date().toISOString().slice(0, 10);
const stars = n => n ? '★'.repeat(n) + '☆'.repeat(5 - n) : '';
function starRow(val, onPick) {
  return h('div', { class: 'stars', role: 'radiogroup', 'aria-label': 'Bewertung' },
    [1, 2, 3, 4, 5].map(i => h('button', { type: 'button', class: 'star' + (i <= val ? ' on' : ''), 'aria-label': i + ' Sterne', onclick: () => onPick(i === val ? 0 : i) }, i <= val ? '★' : '☆')),
    val ? h('span', { class: 'muted small' }, ['', 'schwach', 'geht so', 'gut', 'sehr gut', 'Lieblingsbuch'][val]) : null);
}
// CLYDS-Emblem (C aus drei offenen Bögen) für die Kopfzeile
const LOGO_SVG = (() => {
  const arc = (r, a) => { const x = (r * Math.cos(a * Math.PI / 180)).toFixed(1), y = (r * Math.sin(a * Math.PI / 180)).toFixed(1); return `<path d="M${x} ${-y}A${r} ${r} 0 1 0 ${x} ${y}"/>`; };
  return '<svg class="brand-c" viewBox="-33 -34 58 68" aria-label="CLYDS" role="img"><defs><linearGradient id="bcg" gradientUnits="userSpaceOnUse" x1="-34" y1="0" x2="34" y2="0"><stop offset="0" stop-color="#ff1f8f"/><stop offset="1" stop-color="#7a2cf0"/></linearGradient></defs>'
    + '<g fill="none" stroke="url(#bcg)" stroke-width="7" stroke-linecap="round">' + arc(28, 50) + arc(19, 42) + arc(10, 30) + '</g></svg>';
})();
const PRESETS = [
  { name: 'Wandregal weiß, 4 Fächer (geschätzt)', theme: 'white', cols: 1, faecher: Array.from({ length: 4 }, () => ({ w: 38, h: 24 })), note: 'Maße aus deinem Foto geschätzt – bitte nachmessen.' },
  { name: 'Wandregal grau Betonoptik, 4 Fächer (geschätzt)', theme: 'grey', cols: 1, faecher: Array.from({ length: 4 }, () => ({ w: 38, h: 24 })), note: 'Maße aus deinem Foto geschätzt – bitte nachmessen.' },
  { name: 'IKEA BILLY 80×202 cm (6 Fächer)', theme: 'white', cols: 1, faecher: Array.from({ length: 6 }, () => ({ w: 76, h: 30 })), note: 'Außenmaße laut IKEA: 80×28×202 cm. Innenbreite und Fachhöhe sind geschätzt (Böden sind versetzbar) – bitte nachmessen.' },
  { name: 'IKEA KALLAX 77×77 cm (2×2 Fächer)', theme: 'white', cols: 2, faecher: Array.from({ length: 4 }, () => ({ w: 33, h: 33 })), note: 'Fachgröße 33×33 cm laut IKEA.' },
  { name: 'Stufenregal Max Step weiß 106×107×33 (POCO, 6 Fächer)', theme: 'white', cols: 3, faecher: stairFaecher(3, 31, 31), note: 'Treppenform: 3 Fächer links, 2 in der Mitte, 1 rechts. Fachgröße aus der POCO-Angabe „Boxen bis ca. 31 cm“ – bitte nachmessen.' },
  { name: 'Wandregal versetzt (2 Reihen, Kasten + Stufe, wie Foto)', theme: 'grey', cols: 4, faecher: [
    { w: 52, h: 25.5, cs: 2 }, { w: 25, h: 25.5, skip: true }, { w: 23, h: 25.5 }, { w: 25, h: 25.5, void: true },
    { w: 27, h: 24, void: true }, { w: 25, h: 24 }, { w: 48, h: 24, cs: 2 }, { w: 25, h: 24, skip: true }],
    note: 'Oben: langes Fach links, kleines Fach rechts, rechts daneben freier Platz (ausgegraut). Unten: versetzt, links freier Platz, ein kleines und ein langes Fach. Maße aus dem Foto geschätzt (ca. 100 cm breit) – bitte nachmessen.' },
  { name: 'Leeres Regal (Maße selbst eintragen)', theme: 'white', cols: 1, faecher: Array.from({ length: 3 }, () => ({ w: 60, h: 28 })), note: '' },
];
const THEMES = { white: 'Weiß', grey: 'Grau / Beton', wood: 'Holz', black: 'Schwarz' };

const cmpDe = (a, b) => (a || '').localeCompare(b || '', 'de', { sensitivity: 'base', numeric: true });
const round1 = n => Math.round(n * 10) / 10;
// Übernimmt gefundene Maße bzw. den Einband automatisch; ohne Angaben bleibt das Standardmaß des Formats.
// Gibt 'dims' (echte Maße), 'format' (nur Einband bekannt) oder '' zurück. Selbst gesetzte Maße (measured) bleiben unberührt.
function applyInfoDims(b, info) {
  if (b.measured) return '';
  if (info.dims?.h) {
    b.heightCm = info.dims.h; if (info.dims.w) b.widthCm = info.dims.w;
    if (info.dims.t && !b.thicknessFromPhoto) b.thicknessCm = info.dims.t;
    b.format = 'custom'; b.measured = true;
    return 'dims';
  }
  const f = FORMATS[info.formatGuess];
  if (f?.h && b.format !== 'custom') { b.format = info.formatGuess; b.heightCm = f.h; b.widthCm = f.w; return 'format'; }
  return '';
}
const estThickness = pages => (pages ? clamp(round1(pages * 0.0075), 0.8, 8) : 2.5);

function newBook() {
  return {
    id: uid(), isbn: '', title: '', authors: '', series: '', seriesNo: 0, genre: '', pages: 0,
    format: 'kb', heightCm: 20.5, widthCm: 13.5, thicknessCm: 2.5, thicknessFromPhoto: false,
    display: null, coverUrl: '', previewLink: '', color: null, notes: '', read: false, rating: 0, review: '', readDate: '', heard: false, heardDate: '', lent: null, print: true, ebook: false, audio: false, reader: '', blurb: '', publisher: '', measured: false,
    shelfId: null, fach: null, order: 0, added: Date.now(),
  };
}
function newShelfFrom(p) {
  const pos = S.shelves.reduce((m, s) => Math.max(m, s.pos || 0), 0) + 1;
  return { id: uid(), name: p.name.replace(/ \(.*\)$/, '').replace(/,.*$/, ''), theme: p.theme, cols: p.cols, faecher: p.faecher.map(f => ({ ...f })), pos };
}

// ---------------------------------------------------------------- Fotos
const pkey = (id, side) => id + ':' + side;
function photoUrl(id, side) {
  const k = pkey(id, side);
  const b = S.photos.get(k);
  if (!b) return null;
  let u = S.urls.get(k);
  if (!u) { u = URL.createObjectURL(b); S.urls.set(k, u); }
  return u;
}
async function setPhoto(id, side, blob, w, hh) {
  const k = pkey(id, side);
  const old = S.urls.get(k);
  if (old) URL.revokeObjectURL(old);
  S.urls.delete(k);
  S.photos.set(k, blob);
  await db.put('photos', { key: k, bookId: id, side, blob, w, h: hh });
}
async function removePhoto(id, side) {
  const k = pkey(id, side);
  const old = S.urls.get(k);
  if (old) URL.revokeObjectURL(old);
  S.urls.delete(k);
  S.photos.delete(k);
  await db.del('photos', k);
}
async function removeAllPhotos(id) {
  for (const [side] of [...SIDES, ['coverOnline']]) {
    const k = pkey(id, side);
    const old = S.urls.get(k);
    if (old) URL.revokeObjectURL(old);
    S.urls.delete(k);
    S.photos.delete(k);
  }
  await db.delPhotosOfBook(id);
}
const coverFallback = b => photoUrl(b.id, 'coverOnline') || safeUrl(b.coverUrl) || null;

function pickFile(camera) {
  return new Promise(res => {
    const i = h('input', { type: 'file', accept: 'image/*', ...(camera ? { capture: 'environment' } : {}) });
    i.style.display = 'none';
    document.body.append(i);
    i.addEventListener('change', () => { res(i.files[0] || null); i.remove(); });
    i.addEventListener('cancel', () => { res(null); i.remove(); });
    i.click();
  });
}

// ---------------------------------------------------------------- Speichern
const saveSettings = () => db.put('meta', { key: 'settings', value: S.settings });
const saveBook = b => db.put('books', b);
const saveShelf = s => db.put('shelves', s);

// Genres: Groß-/Kleinschreibung und Leerzeichen sind egal ("Dark romance" = "dark  Romance")
const gKey = g => String(g || '').trim().toLowerCase().replace(/\s*\/\s*/g, '/').replace(/\s+/g, ' ');
function genreSpellings() {
  const m = new Map(); // key -> Map(Schreibweise -> Anzahl)
  S.books.forEach(b => { const g = String(b.genre || '').trim().replace(/\s+/g, ' '); if (!g) return; const k = gKey(g); const e = m.get(k) || new Map(); e.set(g, (e.get(g) || 0) + 1); m.set(k, e); });
  return m;
}
function canonGenre(g) {
  g = String(g || '').trim().replace(/\s+/g, ' ');
  if (!g) return '';
  const k = gKey(g);
  const hint = GENRE_HINTS.find(x => gKey(x) === k);
  if (hint) return hint;
  const e = genreSpellings().get(k);
  return e ? [...e.entries()].sort((a, b) => b[1] - a[1] || cmpDe(a[0], b[0]))[0][0] : g;
}
// Vereinheitlicht alle Schreibweisen auf die häufigste bzw. vorgegebene. Gibt die Zahl geänderter Bücher zurück.
async function normalizeGenres() {
  const changed = [];
  const map = new Map();
  for (const [k, e] of genreSpellings()) map.set(k, canonGenre([...e.keys()][0]));
  S.books.forEach(b => { if (!b.genre) return; const c = map.get(gKey(b.genre)); if (c && c !== b.genre) { b.genre = c; changed.push(b); } });
  if (changed.length) await db.putMany('books', changed);
  return changed.length;
}

function fachLists(shelf) {
  const lists = shelf.faecher.map(() => []);
  S.books.forEach(b => { if (b.shelfId === shelf.id && lists[b.fach]) lists[b.fach].push(b); });
  lists.forEach(l => l.sort(byOrder).sort((x, y) => (x.anchor === 'r') - (y.anchor === 'r')));
  return lists;
}
const shelfById = id => S.shelves.find(s => s.id === id);
const isDigital = b => b.print === false;
// Gelesen / gehört (Hörbuch) / beides – für die Statistik wählbar
const consumed = b => !!(b.read || b.heard);
const statMode = () => S.settings.statMode || 'all';
const inStat = b => statMode() === 'read' ? !!b.read : statMode() === 'heard' ? !!b.heard : consumed(b);
const statDate = b => statMode() === 'read' ? (b.readDate || '') : statMode() === 'heard' ? (b.heardDate || '') : (b.readDate || b.heardDate || '');
const logIn = e => { const k = e.kind || 'read'; return statMode() === 'all' || k === 'both' || k === statMode(); };
const KIND = { read: '📖 gelesen', heard: '🎧 gehört', both: '📖🎧 gelesen + gehört' };
const kindOf = b => b.read && b.heard ? 'both' : b.heard ? 'heard' : 'read';
// „Abwesend“: dauerhaft bei einem anderen Profil (verliehen) bzw. hier nur aufbewahrt (gehört einem anderen Profil)
const isAway = b => !!b.keptFor || !!(b.lent?.to && b.lent.permanent);
const ownBooks = () => S.books.filter(b => !b.keptFor);
const physBooks = () => S.books.filter(b => !isDigital(b) && !isAway(b));
const stackBooks = () => physBooks().filter(b => !b.shelfId || !shelfById(b.shelfId));
function locationLabel(b) {
  if (b.keptFor) return `aufbewahrt für ${b.keptFor} (gehört nicht mir)`;
  if (b.lent?.to && b.lent.permanent) return `dauerhaft bei ${b.lent.to}`;
  if (isDigital(b)) return 'nur digital (kein gedrucktes Buch)';
  const s = b.shelfId && shelfById(b.shelfId);
  return s ? `${s.name} · Fach ${b.fach + 1}` : 'Stapel (noch kein Platz)';
}

async function placeBook(id, shelfId, fach, index, anchor) {
  const b = S.books.find(x => x.id === id);
  if (!b) return;
  const old = b.shelfId ? { shelfId: b.shelfId, fach: b.fach } : null;
  const changed = new Set([b]);
  b.shelfId = null; b.fach = null;
  const renorm = (sid, f) => S.books.filter(x => x.shelfId === sid && x.fach === f).sort(byOrder)
    .forEach((x, i) => { if (x.order !== i) { x.order = i; changed.add(x); } });
  if (old) renorm(old.shelfId, old.fach);
  if (shelfId) {
    const list = S.books.filter(x => x.shelfId === shelfId && x.fach === fach).sort(byOrder);
    const idx = index == null ? list.length : clamp(index, 0, list.length);
    list.splice(idx, 0, b);
    b.shelfId = shelfId; b.fach = fach;
    const side = anchor || (index == null ? (list.length > 1 && list[list.length - 2].anchor === 'r' ? 'r' : 'l') : 'l');
    if (side === 'r') b.anchor = 'r'; else delete b.anchor;
    list.sort((x, y) => (x.anchor === 'r') - (y.anchor === 'r')); // stabil: links vor rechts
    list.forEach((x, i) => { if (x.order !== i || x === b) { x.order = i; changed.add(x); } });
  }
  await db.putMany('books', [...changed]);
}

async function applyPlacements(upd) {
  const byId = new Map(S.books.map(b => [b.id, b]));
  const changed = [];
  upd.forEach(u => {
    const b = byId.get(u.id);
    if (!b) return;
    b.shelfId = u.shelfId; b.fach = u.fach; b.order = u.order; delete b.anchor;
    changed.push(b);
  });
  await db.putMany('books', changed);
}

// ---------------------------------------------------------------- Rendering
const $ = s => document.querySelector(s);
function ctx(extra = {}) {
  return {
    ppc: S.settings.ppc, mode: S.settings.mode, capMode: 'spine', showDims: !!S.settings.showDims,
    selectedId: S.selected, sortMode: S.sortMode || S.fitMode, hitIds: S.hitIds, foundId: S.foundId,
    photo: (b, side) => photoUrl(b.id, side),
    locked: new Set(S.settings.autoLock || []), labelSize: +S.settings.labelSize || 0,
    coverFallback, color: defaultColor, ...extra,
  };
}
const chip = (label, on, fn) => h('button', { class: 'chip' + (on ? ' on' : ''), onclick: fn }, label);

// Regalnamen: passt ein Name nicht mehr über sein Regal (z. B. kleiner Zoom), stehen alle Namen hochkant seitlich wie auf dem Handy
function fitNames(wall) {
  if (!wall.isConnected) return;
  const mode = S.settings.nameMode || 'auto';
  wall.classList.toggle('nm-down', S.settings.nameDir === 'down');
  wall.classList.toggle('nm-top', S.settings.nameAlign === 'top');
  wall.classList.remove('side-names');
  let side = mode === 'side';
  if (mode === 'auto') side = window.innerWidth <= 700 || [...wall.querySelectorAll('.regal')].some(r => { const n = r.querySelector('.regal-name'); return n && n.scrollWidth > r.offsetWidth + 18; });
  wall.classList.toggle('side-names', side);
}
window.addEventListener('resize', () => { const w = document.querySelector('.wall'); if (w) fitNames(w); });

// Startseite mit Titelbild und Kacheln; Navigation mit Zurück-Knopf (auch Android-Zurück-Taste)
const HOME_ICONS = {
  regal: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18M3 15h18M7 5.5v2.5M11 5.5v2.5M7 11.5v2.5M11 17v2"/>',
  books: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5L21 21"/>',
  audio: '<path d="M4 15v-3a8 8 0 0 1 16 0v3"/><rect x="3" y="14" width="4" height="6" rx="1.5"/><rect x="17" y="14" width="4" height="6" rx="1.5"/>',
  ebook: '<rect x="6" y="2.5" width="12" height="19" rx="2"/><path d="M10 18.5h4"/>',
  regale: '<rect x="3" y="3" width="7.5" height="7.5" rx="1.5"/><rect x="13.5" y="3" width="7.5" height="7.5" rx="1.5"/><rect x="3" y="13.5" width="7.5" height="7.5" rx="1.5"/><rect x="13.5" y="13.5" width="7.5" height="7.5" rx="1.5"/>',
  wish: '<path d="M12 20.5s-7.5-4.6-7.5-10A4.3 4.3 0 0 1 12 7.8a4.3 4.3 0 0 1 7.5 2.7c0 5.4-7.5 10-7.5 10z"/>',
  more: '<circle cx="12" cy="12" r="3.2"/><path d="M12 2.8v2.6M12 18.6v2.6M2.8 12h2.6M18.6 12h2.6M5.5 5.5l1.8 1.8M16.7 16.7l1.8 1.8M5.5 18.5l1.8-1.8M16.7 7.3l1.8-1.8"/>',
};
function goView(view, filter, fromPop) {
  if (view === 'books') { if (filter) { S.statusFilter = filter; S.genreFilter = ''; S.listSort = 'title'; } else if (['audio', 'ebook'].includes(S.statusFilter)) S.statusFilter = ''; }
  const wasHome = S.settings.view === 'home';
  S.settings.view = view; S.sortMode = false; S.fitMode = false; S.selected = null;
  if (!fromPop && wasHome && view !== 'home') { try { history.pushState({ br: 1 }, ''); } catch { /* egal */ } }
  saveSettings(); render();
  $('#main').scrollTop = 0;
}
function goHome() { if (history.state?.br) history.back(); else goView('home'); }
window.addEventListener('popstate', () => { if (popWasSheet()) return; if (S.settings.view !== 'home') goView('home', null, true); });
// Titelbild nach Tageszeit: Abendbild von 18 bis 6 Uhr (Einstellung homeTheme: auto | day | night)
function homeIsNight(theme = S.settings.homeTheme || 'auto', hour = new Date().getHours()) {
  if (theme === 'night') return true;
  if (theme === 'day') return false;
  return hour >= 18 || hour < 6;
}
setInterval(() => { const el = document.querySelector('#homev'); if (el) el.classList.toggle('nacht', homeIsNight()); document.body.classList.toggle('nacht', homeIsNight()); }, 60000);
function homeThemeCard() {
  const card = h('div', { class: 'card' });
  const set = async v => { S.settings.homeTheme = v; await saveSettings(); build(); };
  function build() {
    const t = S.settings.homeTheme || 'auto';
    setChildren(card,
      h('h3', {}, '🌗 Titelbild'),
      h('div', { class: 'muted small' }, 'Welches Bild die Startseite zeigt. Automatisch: von 18 bis 6 Uhr das Abendbild, sonst das Tagbild.'),
      h('div', { class: 'row' },
        chip('Automatisch', t === 'auto', () => set('auto')),
        chip('Immer Tag', t === 'day', () => set('day')),
        chip('Immer Abend', t === 'night', () => set('night'))));
  }
  build();
  return card;
}
function viewHome() {
  const tile = (label, icon, view, filter) => h('button', { class: 'kachel', 'data-go': view + (filter ? ':' + filter : ''), onclick: () => goView(view, filter) },
    h('span', { class: 'kicon', innerHTML: `<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="#ff7ac8" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${HOME_ICONS[icon]}</svg>` }), label);
  return h('div', { id: 'homev', class: 'homev' + (homeIsNight() ? ' nacht' : '') },
    h('div', { class: 'home-logo' }, h('div', { innerHTML: LOGO_SVG }), h('div', { class: 'home-name' }, 'CLYDS Bücherregal'), h('div', { class: 'home-sub' }, 'Bibliothek von ' + activeProfile().name)),
    h('div', {},
      h('div', { class: 'kacheln' },
        tile('Regal', 'regal', 'regal'), tile('Bücher', 'books', 'books'), tile('Hörbuch', 'audio', 'books', 'audio'), tile('E-Book', 'ebook', 'books', 'ebook'),
        tile('Regale', 'regale', 'regale'), tile('Wunsch', 'wish', 'wish'), tile('Optionen', 'more', 'more')),
      h('div', { class: 'home-ver' }, 'v' + VERSION)));
}

function render() {
  const main = $('#main');
  const prevScroll = main.scrollTop;
  const wallOld = main.querySelector('.wall');
  const wl = wallOld ? wallOld.scrollLeft : 0, wt = wallOld ? wallOld.scrollTop : 0;
  main.replaceChildren();
  const v = S.settings.view;
  $('#ver').textContent = 'v' + VERSION;
  document.body.classList.toggle('on-home', v === 'home');
  document.body.classList.toggle('nacht', homeIsNight());
  document.querySelector('#homev')?.remove();
  $('#title').className = '';
  $('#title').textContent = { regal: 'Regal', books: 'Bücher', regale: 'Regale', wish: 'Wunschzettel', more: 'Optionen' }[v] || '';
  if (v === 'regal') { const sub = document.createElement('small'); sub.className = 'brand-sub'; sub.textContent = 'Bibliothek von ' + activeProfile().name; $('#title').append(sub); }
  if (v === 'home') $('#app').append(viewHome());
  else main.append(v === 'regal' ? viewRegal() : v === 'books' ? viewBooks() : v === 'regale' ? viewShelves() : v === 'wish' ? viewWish() : viewMore());
  main.scrollTop = prevScroll;
  const wall = main.querySelector('.wall');
  if (wall) { wall.scrollLeft = wl; wall.scrollTop = wt; }
  renderSelBar();
}

let wallRefresh = null;
const FIT_LIMITS = { heightCm: [8, 40], thicknessCm: [0.3, 12], widthCm: [6, 30] };

// Anpassen-Modus: Buch antippen, Höhe/Dicke/Breite per Pfeiltasten so verändern, bis es dem echten Buch im Regal entspricht
function fitStep(b, key, delta) {
  const [lo, hi] = FIT_LIMITS[key];
  b[key] = clamp(round1((b[key] || 0) + delta + (key === 'thicknessCm' ? 0 : 0)), lo, hi);
  if (key === 'thicknessCm') b.thicknessFromPhoto = true;
  b.format = 'custom'; b.measured = true;
  wallRefresh?.();
}
function fitBtn(b, key, delta, label, aria) {
  let t = null, rep = null;
  const stop = () => { clearTimeout(t); clearInterval(rep); t = rep = null; saveBook(b); };
  return h('button', { class: 'btn fitbtn', 'aria-label': aria, onpointerdown: e => {
    e.preventDefault(); fitStep(b, key, delta);
    t = setTimeout(() => { rep = setInterval(() => fitStep(b, key, delta), 90); }, 380);
  }, onpointerup: stop, onpointerleave: () => { if (t || rep) stop(); }, onpointercancel: stop, oncontextmenu: e => e.preventDefault() }, label);
}

function renderSelBar() {
  const fb = S.fitMode && S.selected && S.books.find(x => x.id === S.selected);
  if (fb) {
    const bar = $('#selbar');
    bar.replaceChildren(
      h('div', { class: 'selbar-t' }, h('b', {}, fb.title || '?'), h('span', { class: 'muted small' }, ' – mit den Pfeilen angleichen, bis es dem echten Buch entspricht')),
      h('div', { class: 'fitrow' },
        h('div', { class: 'fitgrp' }, h('span', { class: 'small' }, 'Höhe'), fitBtn(fb, 'heightCm', -0.5, '▼', 'niedriger'), fitBtn(fb, 'heightCm', 0.5, '▲', 'höher')),
        h('div', { class: 'fitgrp' }, h('span', { class: 'small' }, 'Dicke'), fitBtn(fb, 'thicknessCm', -0.2, '◀', 'dünner'), fitBtn(fb, 'thicknessCm', 0.2, '▶', 'dicker')),
        S.settings.mode === 'cover' ? h('div', { class: 'fitgrp' }, h('span', { class: 'small' }, 'Breite'), fitBtn(fb, 'widthCm', -0.5, '◀', 'schmaler'), fitBtn(fb, 'widthCm', 0.5, '▶', 'breiter')) : null),
      h('div', { class: 'row' }, h('button', { class: 'btn small', onclick: () => { S.selected = null; render(); } }, 'Nächstes Buch wählen')));
    bar.classList.add('show');
    return;
  }
  const bar = $('#selbar');
  bar.replaceChildren();
  const b = S.sortMode && S.selected && S.books.find(x => x.id === S.selected);
  bar.classList.toggle('show', !!b);
  if (!b) return;
  bar.append(
    h('div', { class: 'selbar-t' }, h('b', {}, b.title || '?'), h('span', { class: 'muted small' }, ' – jetzt Ziel antippen (neben ein Buch oder in ein leeres Fach)')),
    h('div', { class: 'row' },
      h('button', { class: 'btn small', onclick: () => openBook(b.id) }, 'Details'),
      h('button', { class: 'btn small', onclick: async () => { await placeBook(b.id, null, null); S.selected = null; render(); } }, 'Zum Stapel'),
      h('button', { class: 'btn small danger', onclick: () => deleteBook(b.id, b.title) }, '🗑 Entfernen'),
      h('button', { class: 'btn small', onclick: () => { S.selected = null; render(); } }, 'Abwählen')));
}

// ---------------------------------------------------------------- Regal-Suche
const nrm = x => String(x || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ß/g, 'ss').replace(/[^a-z0-9]+/g, ' ').trim();
function lev(a, b) {
  const m = a.length, n = b.length;
  if (Math.abs(m - n) > 2) return 9;
  let p = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) { const c = [i]; for (let j = 1; j <= n; j++) c[j] = Math.min(p[j] + 1, c[j - 1] + 1, p[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); p = c; }
  return p[n];
}
function searchShelf(q) {
  const t = nrm(q).split(' ').filter(Boolean);
  if (!t.length) return { hits: [], fuzzy: false };
  const all = S.books.map(b => { const key = nrm([b.title, b.authors, b.series, b.genre].join(' ')); return { b, key, words: key.split(' ') }; });
  let hits = all.filter(x => t.every(w => x.key.includes(w)));
  if (hits.length) return { hits: hits.map(x => x.b), fuzzy: false };
  hits = all.filter(x => t.every(w => w.length < 4 ? x.key.includes(w) : x.words.some(v => v.includes(w) || lev(v, w) <= (w.length >= 7 ? 2 : 1))));
  return { hits: hits.map(x => x.b), fuzzy: hits.length > 0 };
}
// Bücher eines Fachs von links nach rechts
function fachOrder(b) {
  return S.books.filter(x => x.shelfId === b.shelfId && x.fach === b.fach).sort(byOrder).sort((x, y) => (x.anchor === 'r') - (y.anchor === 'r'));
}
function whereIs(b) {
  if (b.keptFor) return `aufbewahrt für ${b.keptFor}`;
  if (b.lent?.to && b.lent.permanent) return `dauerhaft bei ${b.lent.to}`;
  if (isDigital(b)) return 'nur digital';
  const sh = b.shelfId && shelfById(b.shelfId);
  if (!sh) return 'Stapel (kein Regalplatz)';
  const row = Math.floor(b.fach / (sh.cols || 1)) + 1, list = fachOrder(b);
  return `${sh.name} · Reihe ${row}${(sh.cols || 1) > 1 ? ', Spalte ' + (b.fach % sh.cols + 1) : ''} · Position ${list.indexOf(b) + 1} von ${list.length}`;
}

// Liste der Bücher, die über den Regalrahmen hinausragen
function openOverflow(shelfId, fachIdx) {
  const sh = shelfById(shelfId);
  if (!sh) return;
  const f = sh.faecher[fachIdx];
  const list = fachLists(sh)[fachIdx] || [];
  let run = 0; const clipped = [];
  flatRuns(list).forEach(r => { run += r.flat ? Math.max(...r.books.map(b => b.heightCm)) : footprint(r.books[0], 'spine'); if (run > f.w + 0.01) clipped.push(...r.books); });
  const used = fachUsed(list, 'spine');
  const nextFree = () => {
    const ls = fachLists(sh);
    for (let i = 0; i < sh.faecher.length; i++) if (i !== fachIdx && !noFach(sh.faecher[i]) && fachUsed(ls[i] || [], 'spine') + 3 <= sh.faecher[i].w) return i;
    return -1;
  };
  const rows = clipped.map(b => {
    const nf = nextFree();
    return h('div', { class: 'ovf-row' },
      h('div', { class: 'ovf-t' }, h('b', {}, b.title || '?'), h('small', {}, `${fmtCm(footprint(b, 'spine'))} cm Rückenbreite`)),
      h('div', { class: 'row wrap' },
        h('button', { class: 'btn small', onclick: () => { s.close(); openBook(b.id); } }, 'Öffnen'),
        nf >= 0 ? h('button', { class: 'btn small', onclick: async () => { await placeBook(b.id, sh.id, nf, null); s.close(); render(); toast(`→ Fach ${nf + 1}`); } }, `→ Fach ${nf + 1}`) : null,
        h('button', { class: 'btn small', onclick: async () => { await placeBook(b.id, null, null); s.close(); render(); toast('→ Stapel'); } }, '→ Stapel')));
  });
  const s = sheet({
    title: `Fach ${fachIdx + 1}: ${fmtCm(used)} / ${fmtCm(f.w)} cm`,
    body: h('div', {},
      h('p', { class: 'small' }, `Das Fach ist ${fmtCm(used - f.w)} cm zu voll. Diese Bücher ragen über den Regalrahmen hinaus und sind nur teilweise sichtbar:`),
      ...rows,
      h('p', { class: 'muted small' }, 'Passen die Bücher im echten Regal trotzdem, stimmt vermutlich die Fachbreite oder die Buchdicke nicht – prüfe beides (Regal bearbeiten bzw. „📐 Größe anpassen“).')),
  });
}

// Mehrfachauswahl der Regale: shelfIds (Liste) hat Vorrang, sonst shelfId / 'all'
function visibleShelfIds() {
  if (S.settings.shelfId === 'all') return S.shelves.map(x => x.id);
  const ids = (S.settings.shelfIds || []).filter(id => shelfById(id));
  return ids.length ? ids : [shelfById(S.settings.shelfId)?.id || S.shelves[0]?.id].filter(Boolean);
}
function setVisibleShelves(ids) {
  ids = ids.filter(id => shelfById(id));
  if (!ids.length) ids = [S.shelves[0]?.id].filter(Boolean);
  S.settings.shelfIds = ids;
  S.settings.shelfId = ids.length === S.shelves.length && ids.length > 1 ? 'all' : ids[0];
  saveSettings();
}

function viewRegal() {
  const root = h('div', { class: 'view' + (S.sortMode ? ' sorting-view' : '') });
  const seg = h('div', { class: 'seg' }, ['spine', 'edge', 'cover'].map(k =>
    h('button', { class: S.settings.mode === k ? 'on' : '', onclick: () => { S.settings.mode = k; saveSettings(); render(); } }, MODES[k])));
  const zoom = h('input', { type: 'range', min: 4, max: 26, step: 0.5, value: S.settings.ppc, 'aria-label': 'Zoom' });
  zoom.addEventListener('input', () => { S.settings.ppc = +zoom.value; refreshWall(); });
  zoom.addEventListener('change', saveSettings);
  root.append(h('div', { class: 'toolbar' },
    seg,
    h('button', { class: 'btn' + (S.sortMode ? ' primary' : ''), onclick: () => { S.sortMode = !S.sortMode; S.fitMode = false; S.selected = null; render(); } }, S.sortMode ? '✔ Fertig' : '↕ Sortieren'),
    h('button', { class: 'btn', onclick: openAutoSort }, '⚡ Auto'),
    h('button', { class: 'btn' + (S.fitMode ? ' primary' : ''), onclick: () => { S.fitMode = !S.fitMode; S.sortMode = false; S.selected = null; render(); } }, S.fitMode ? '✔ Fertig' : '📐 Größe anpassen'),
    h('label', { class: 'zoom' }, '🔍', zoom)));

  {
    const placed = physBooks().length - stackBooks().length;
    const read = S.books.filter(b => b.read).length;
    const awayOwn = ownBooks().filter(b => !isDigital(b) && isAway(b));
    const awayNames = [...new Set(awayOwn.map(b => b.lent.to))];
    const nDig = S.books.filter(isDigital).length;
    const nKept = S.books.filter(b => b.keptFor).length;
    root.append(h('div', { class: 'stats' },
      h('span', {}, h('b', {}, physBooks().length + awayOwn.length), ' Bücher gesamt' + (awayOwn.length ? ` (davon ${awayOwn.length} bei ${awayNames.length === 1 ? awayNames[0] : 'anderen'})` : '')),
      nDig ? h('span', {}, h('b', {}, nDig), ' nur digital') : null,
      nKept ? h('span', {}, h('b', {}, nKept), ' aufbewahrt für andere') : null,
      h('span', {}, h('b', {}, placed), ' im Regal'),
      h('span', {}, h('b', {}, stackBooks().length), ' auf dem Stapel'),
      h('span', {}, h('b', {}, read), ' gelesen'),
      S.books.some(b => b.heard) ? h('span', {}, h('b', {}, S.books.filter(b => b.heard).length), ' gehört') : null));
  }
  const days = (Date.now() - (S.settings.lastBackup || 0)) / 864e5;
  if (S.books.length >= 5 && (!S.settings.lastBackup || days > 14)) {
    const msg = S.settings.lastBackup ? 'Dein letztes Backup ist älter als 14 Tage.' : 'Noch kein Backup erstellt – alle Daten liegen nur auf diesem Gerät.';
    root.append(h('div', { class: 'banner' }, h('span', {}, msg), h('button', { class: 'btn small', onclick: () => exportBackup(true) }, 'Jetzt sichern & teilen')));
  }

  const rres = h('div', { class: 'rres' });
  const rinfo = h('div', { class: 'rinfo' });
  const pickFound = b => {
    S.foundId = b.id;
    if (b.shelfId && shelfById(b.shelfId) && !visibleShelfIds().includes(b.shelfId)) setVisibleShelves([...visibleShelfIds(), b.shelfId]);
    refreshWall(); chipsRefresh();
    const idx = fachOrder(b), i = idx.indexOf(b);
    const prev = b.shelfId ? idx[i - 1] : null, next = b.shelfId ? idx[i + 1] : null;
    const nb = (x, lbl) => h('button', { class: 'btn small', disabled: !x, onclick: () => x && pickFound(x) }, x ? lbl + x.title.slice(0, 18) : '—');
    rinfo.replaceChildren(h('b', {}, b.title), h('div', { class: 'muted small' }, [b.authors, b.series].filter(Boolean).join(' · ')), h('div', { class: 'loc' }, whereIs(b)),
      b.shelfId ? h('div', { class: 'row' }, nb(prev, '‹ Links: '), nb(next, 'Rechts: ')) : null,
      h('button', { class: 'btn small', onclick: () => openBook(b.id) }, 'Buch öffnen'));
    requestAnimationFrame(() => wall.querySelector('.book.found')?.scrollIntoView({ block: 'center', inline: 'center', behavior: 'smooth' }));
  };
  const doSearch = () => {
    S.rq = qin.value; S.foundId = null; rinfo.replaceChildren();
    const { hits, fuzzy } = searchShelf(S.rq);
    S.hitIds = S.rq.trim() && hits.length ? new Set(hits.map(b => b.id)) : null;
    wall.classList.toggle('searching', !!S.hitIds);
    rres.replaceChildren(...(!S.rq.trim() ? [] : !hits.length ? [h('div', { class: 'hint' }, `Kein Buch gefunden für „${S.rq.trim()}“. Schreibweise prüfen oder nach Autor:in suchen.`)] : [
      h('div', { class: 'muted small' }, `${hits.length} Treffer${fuzzy ? ' (ähnliche Schreibweise)' : ''}`),
      ...hits.slice(0, 8).map(b => h('button', { class: 'rres-i', onclick: () => pickFound(b) }, h('b', {}, b.title), h('span', { class: 'muted small' }, [b.authors, b.series].filter(Boolean).join(' · ')), h('em', {}, whereIs(b)))),
      hits.length > 8 ? h('div', { class: 'muted small' }, `+ ${hits.length - 8} weitere im Regal markiert`) : null]));
    refreshWall();
  };
  const qin = h('input', { class: 'in', type: 'search', placeholder: '🔎 Im Regal suchen: Titel, Autor:in, Reihe', value: S.rq, 'aria-label': 'Im Regal suchen' });
  qin.addEventListener('input', doSearch);
  qin.addEventListener('keydown', e => { if (e.key === 'Enter') { const h0 = searchShelf(qin.value).hits[0]; if (h0) { pickFound(h0); qin.blur(); } } });
  const chipsEl = h('div', { class: 'chips' });
  const chipsRefresh = () => chipsEl.replaceChildren(
    ...S.shelves.map(sh => chip((visibleShelfIds().includes(sh.id) ? '☑ ' : '☐ ') + sh.name, visibleShelfIds().includes(sh.id), () => {
      const cur = visibleShelfIds();
      setVisibleShelves(cur.includes(sh.id) ? cur.filter(i => i !== sh.id) : [...cur, sh.id]); render();
    })),
    chip('Alle', S.settings.shelfId === 'all', () => { setVisibleShelves(S.shelves.map(x => x.id)); render(); }));
  chipsRefresh();
  root.append(qin, rres, rinfo, chipsEl);

  if (S.fitMode) root.append(h('div', { class: 'hint' }, 'Tippe ein Buch an und gleiche Höhe und Dicke mit den Pfeilen an dein echtes Regal an – Pfeil gedrückt halten geht schneller. Das Regal zeigt die Änderung sofort. Tipp: Vergleiche ein Buch mit seinem Nachbarn, so wie im echten Regal.'));
  if (S.sortMode && S.books.length) root.append(h('div', { class: 'hint' }, 'Buch mit dem Finger ziehen und ablegen (auch zwischen Bücher oder auf den Stapel) – oder antippen und dann das Ziel antippen.'));
  if (!S.books.length) {
    root.append(h('div', { class: 'hint' }, 'Noch keine Bücher. Tippe unten rechts auf „+“, scanne die ISBN auf der Buchrückseite und fotografiere dann Rücken, Farbschnitt, Cover und Rückseite.'));
  }

  const wall = h('div', { class: 'wall' + (S.sortMode ? ' sorting' : '') + (S.hitIds ? ' searching' : '') });
  const refreshWall = () => {
    wall.replaceChildren();
    const vis = new Set(visibleShelfIds());
    const list = S.shelves.filter(x => vis.has(x.id));
    list.filter(Boolean).forEach(sh => wall.append(renderRegal(sh, fachLists(sh), ctx())));
  };
  refreshWall();
  if (S.rq.trim()) doSearch();
  wallRefresh = () => { refreshWall(); requestAnimationFrame(() => fitNames(wall)); };
  wall.addEventListener('click', onShelfClick);
  root.append(wall);
  requestAnimationFrame(() => fitNames(wall));

  const st = stackBooks();
  const stackBox = h('div', { class: 'stack' + (S.sortMode && S.selected ? ' drop' : '') },
    h('div', { class: 'stack-h' }, `Stapel (${st.length}, davon ${st.filter(b => b.read).length} gelesen) – Bücher ohne Platz im Regal`),
    st.length
      ? h('div', { class: 'stack-list' }, st.map(b => h('button', {
        class: 'stack-chip' + (S.selected === b.id ? ' sel' : ''), dataset: { id: b.id },
        onclick: e => { e.stopPropagation(); if (S.sortMode) { S.selected = S.selected === b.id ? null : b.id; render(); } else openBook(b.id); },
      }, h('span', { class: 'sw', style: { background: defaultColor(b) } }), b.title || '?')))
      : h('div', { class: 'muted small' }, 'Alle Bücher haben einen Platz.'));
  stackBox.addEventListener('click', async () => {
    if (S.sortMode && S.selected) { await placeBook(S.selected, null, null); S.selected = null; render(); }
  });
  root.append(stackBox);
  enableDrag(wall, stackBox);
  root.append(h('button', { class: 'fab', 'aria-label': 'Buch hinzufügen', onclick: openAddMenu }, '+'));
  return root;
}


// ---------------------------------------------------------------- Ziehen & Ablegen
let suppressUntil = 0;
document.addEventListener('click', e => { if (Date.now() < suppressUntil) { e.stopPropagation(); e.preventDefault(); } }, true);

function enableDrag(wall, stackBox) {
  const root = wall.parentElement;
  let press = null, drag = null, raf = 0;
  const blockTouch = e => { if (press && (drag || press.armed)) e.preventDefault(); };
  document.addEventListener('touchmove', blockTouch, { passive: false });
  root.addEventListener('contextmenu', e => { if (e.target.closest('.book,.stack-chip')) e.preventDefault(); });

  // Mausziehen: Regalwand mit gedrückter linker Maustaste verschieben (wie per Finger auf dem Handy)
  let pan = null;
  wall.addEventListener('pointerdown', e => {
    if (e.pointerType !== 'mouse' || e.button !== 0 || pan || drag) return;
    if (e.target.closest('button, input, select, textarea, a, .stack-chip')) return;
    if (S.sortMode && e.target.closest('.book')) return;
    const main = document.querySelector('main');
    pan = { x: e.clientX, y: e.clientY, sl: wall.scrollLeft, st: main ? main.scrollTop : 0, main, on: false };
    window.addEventListener('pointermove', panMove);
    window.addEventListener('pointerup', panEnd);
    window.addEventListener('pointercancel', panEnd);
  });
  function panMove(e) {
    if (!pan) return;
    if (drag || document.body.classList.contains('dragging')) return panEnd();
    const dx = e.clientX - pan.x, dy = e.clientY - pan.y;
    if (!pan.on) { if (Math.hypot(dx, dy) < 6) return; pan.on = true; wall.classList.add('panning'); getSelection()?.removeAllRanges(); }
    wall.scrollLeft = pan.sl - dx;
    if (pan.main) pan.main.scrollTop = pan.st - dy;
    e.preventDefault();
  }
  function panEnd() {
    window.removeEventListener('pointermove', panMove);
    window.removeEventListener('pointerup', panEnd);
    window.removeEventListener('pointercancel', panEnd);
    if (pan && pan.on) suppressUntil = Date.now() + 250;
    wall.classList.remove('panning');
    pan = null;
  }

  root.addEventListener('pointerdown', e => {
    if (e.button > 0) return;
    const el = e.target.closest('.book, .stack-chip');
    if (!el || !el.dataset.id || press || drag) return;
    press = { id: el.dataset.id, el, x: e.clientX, y: e.clientY, pid: e.pointerId, armed: false, timer: 0 };
    if (!S.sortMode) press.timer = setTimeout(() => { if (press) { press.armed = true; startDrag(press.x, press.y); } }, 380);
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', cancel);
  });

  function move(e) {
    if (!press || e.pointerId !== press.pid) return;
    if (!drag) {
      const dist = Math.hypot(e.clientX - press.x, e.clientY - press.y);
      if (S.sortMode) { if (dist > 10) startDrag(e.clientX, e.clientY); }
      else if (dist > 10) { clearTimeout(press.timer); cleanupPress(); return; }
      if (!drag) return;
    }
    drag.x = e.clientX; drag.y = e.clientY;
    e.preventDefault();
    place(); target();
  }
  function startDrag(x, y) {
    if (drag || !press) return;
    const el = press.el;
    const r = el.getBoundingClientRect();
    const ghost = el.cloneNode(true);
    ghost.classList.add('drag-ghost');
    ghost.style.width = r.width + 'px'; ghost.style.height = r.height + 'px';
    document.body.append(ghost);
    el.classList.add('dragging-src');
    document.body.classList.add('dragging');
    navigator.vibrate?.(15);
    drag = { id: press.id, ghost, src: el, x, y, tgt: null, line: null, mark: null };
    place(); target(); loop();
  }
  const place = () => { drag.ghost.style.left = drag.x + 'px'; drag.ghost.style.top = drag.y + 'px'; };

  function computeTarget(x, y) {
    const sb = stackBox.getBoundingClientRect();
    if (x >= sb.left && x <= sb.right && y >= sb.top && y <= sb.bottom) return { stack: true };
    let best = null, bd = 70;
    wall.querySelectorAll('.fach:not(.void):not(.nb)').forEach(f => {
      const r = (f.querySelector('.fach-in') || f).getBoundingClientRect();
      const dx = x < r.left ? r.left - x : x > r.right ? x - r.right : 0;
      const dy = y < r.top ? r.top - y : y > r.bottom ? y - r.bottom : 0;
      const d = Math.hypot(dx, dy);
      if (d < bd) { bd = d; best = { f, r }; }
    });
    if (!best) return null;
    const els = [...best.f.querySelectorAll('.book')].filter(b => b.dataset.id !== drag.id);
    const isR = el => S.books.find(x => x.id === el.dataset.id)?.anchor === 'r';
    const L = els.filter(e => !isR(e)), Rr = els.filter(isR);
    const rect = e => e.getBoundingClientRect();
    // Ablegen auf einem liegenden Buch oder auf dem Regalboden -> Buch wird liegend; sonst (Wand / zwischen stehenden Büchern) stehend
    const onFlat = els.find(e => e.classList.contains('flat') && (r => x >= r.left && x <= r.right && y >= r.top && y <= r.bottom)(rect(e)));
    if (onFlat) {
      const rr = rect(onFlat), upper = y < rr.top + rr.height / 2;
      const all = [...L, ...Rr], k = all.indexOf(onFlat);
      return { shelf: best.f.dataset.shelf, fach: +best.f.dataset.fach, index: k + (upper ? 1 : 0), anchor: isR(onFlat) ? 'r' : 'l', flat: true,
        hline: { left: best.r.left, width: best.r.width, y: upper ? rr.top : rr.bottom }, inEl: best.f.querySelector('.fach-in') };
    }
    const onFloor = y >= best.r.bottom - 8;
    const cnt = (arr) => arr.filter(e => { const br = rect(e); return br.left + br.width / 2 < x; }).length;
    const leftEnd = L.length ? rect(L[L.length - 1]).right : best.r.left;
    const rightStart = Rr.length ? rect(Rr[0]).left : best.r.right;
    const anchor = x < (leftEnd + rightStart) / 2 ? 'l' : 'r';
    let index, lx;
    // Die Markierung zeigt, wo das Buch nach dem Herausnehmen landet: Bücher rechts vom gezogenen Buch rücken um dessen Breite nach links
    const srcR = best.f.contains(drag.src) ? drag.src.getBoundingClientRect() : null;
    const srcSolo = !drag.src.classList.contains('flat') || !(drag.src.previousElementSibling?.classList.contains('flat') || drag.src.nextElementSibling?.classList.contains('flat'));
    const shiftAt = x0 => (srcR && srcSolo && srcR.right <= x0 + 0.5 ? srcR.width : 0);
    if (anchor === 'l') {
      index = cnt(L);
      lx = index < L.length ? rect(L[index]).left - shiftAt(rect(L[index]).left) : leftEnd - shiftAt(leftEnd);
    } else {
      const k = cnt(Rr);
      index = L.length + k;
      lx = k < Rr.length ? rect(Rr[k]).left : (Rr.length ? rect(Rr[Rr.length - 1]).right : best.r.right - 4);
    }
    lx = Math.max(best.r.left, Math.min(best.r.right, lx));
    return { shelf: best.f.dataset.shelf, fach: +best.f.dataset.fach, index, anchor, lx, top: best.r.top, h: best.r.height, flat: onFloor,
      hline: onFloor ? { left: best.r.left, width: best.r.width, y: best.r.bottom - 2 } : null, inEl: best.f.querySelector('.fach-in') };
  }
  function target() {
    const t = computeTarget(drag.x, drag.y);
    drag.tgt = t;
    drag.mark?.classList.remove('drop-target'); drag.mark = null;
    if (!drag.line) { drag.line = document.createElement('div'); drag.line.className = 'drop-line'; document.body.append(drag.line); }
    if (t && t.stack) { stackBox.classList.add('drop-target'); drag.line.style.display = 'none'; return; }
    stackBox.classList.remove('drop-target');
    if (!t) { drag.line.style.display = 'none'; return; }
    drag.mark = t.inEl; t.inEl?.classList.add('drop-target');
    if (t.hline) Object.assign(drag.line.style, { display: 'block', left: t.hline.left + 'px', top: t.hline.y - 2 + 'px', width: t.hline.width + 'px', height: '4px' });
    else Object.assign(drag.line.style, { display: 'block', left: t.lx - 2 + 'px', top: t.top + 'px', height: t.h + 'px', width: '' });
  }
  function loop() {
    cancelAnimationFrame(raf);
    const tick = () => {
      if (!drag) return;
      const wr = wall.getBoundingClientRect(), main = document.getElementById('main'), mr = main.getBoundingClientRect();
      let moved = false;
      if (drag.x < wr.left + 48) { wall.scrollLeft -= 12; moved = true; } else if (drag.x > wr.right - 48) { wall.scrollLeft += 12; moved = true; }
      if (drag.y < mr.top + 60) { main.scrollTop -= 14; moved = true; } else if (drag.y > mr.bottom - 120) { main.scrollTop += 14; moved = true; }
      if (moved) target();
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
  }
  async function up(e) {
    if (!press || e.pointerId !== press.pid) return;
    const d = drag;
    cleanupPress();
    if (!d) return;
    suppressUntil = Date.now() + 250;
    const t = d.tgt;
    endDrag(d);
    if (t && t.stack) { await placeBook(d.id, null, null); }
    else if (t) {
      const b = S.books.find(x => x.id === d.id);
      if (b && !!b.flat !== !!t.flat) { b.flat = !!t.flat; if (!b.flat) delete b.flat; await saveBook(b); }
      await placeBook(d.id, t.shelf, t.fach, t.index, t.anchor);
    }
    else return;
    S.selected = null; render();
  }
  function cancel() { const d = drag; cleanupPress(); if (d) { suppressUntil = Date.now() + 250; endDrag(d); } }
  function endDrag(d) {
    cancelAnimationFrame(raf);
    d.ghost.remove(); d.line?.remove(); d.src.classList.remove('dragging-src');
    d.mark?.classList.remove('drop-target'); stackBox.classList.remove('drop-target');
    document.body.classList.remove('dragging');
    drag = null;
  }
  function cleanupPress() {
    if (press) clearTimeout(press.timer);
    press = null;
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', up);
    window.removeEventListener('pointercancel', cancel);
  }
}

async function onShelfClick(ev) {
  const warn = ev.target.closest('.cap-warn');
  if (warn) { ev.stopPropagation(); openOverflow(warn.dataset.shelf, +warn.dataset.fach); return; }
  const bookEl = ev.target.closest('.book');
  const fachEl = ev.target.closest('.fach');
  if (S.fitMode) { if (bookEl) { S.selected = S.selected === bookEl.dataset.id ? null : bookEl.dataset.id; render(); } return; }
  if (!S.sortMode) { if (bookEl) openBook(bookEl.dataset.id); return; }
  if (bookEl) {
    const id = bookEl.dataset.id;
    if (!S.selected) { S.selected = id; render(); return; }
    if (S.selected === id) { S.selected = null; render(); return; }
    const target = S.books.find(b => b.id === id);
    if (!target || !target.shelfId) { S.selected = id; render(); return; }
    const rect = bookEl.getBoundingClientRect();
    const after = ev.clientX > rect.left + rect.width / 2;
    const list = S.books.filter(b => b.shelfId === target.shelfId && b.fach === target.fach && b.id !== S.selected).sort(byOrder);
    const idx = list.findIndex(b => b.id === target.id);
    await placeBook(S.selected, target.shelfId, target.fach, idx + (after ? 1 : 0), target.anchor === 'r' ? 'r' : 'l');
    S.selected = null; render();
  } else if (fachEl && S.selected) {
    await placeBook(S.selected, fachEl.dataset.shelf, +fachEl.dataset.fach, null);
    S.selected = null; render();
  }
}

// ---------------------------------------------------------------- Bücherliste
function viewBooks() {
  const root = h('div', { class: 'view list-view' });
  const q = h('input', { class: 'in', type: 'search', placeholder: 'Suchen: Titel, Autor:in, Reihe, ISBN', value: S.query });
  q.addEventListener('input', () => { S.query = q.value; refresh(); });
  const genres = [...new Set(S.books.map(b => canonGenre(b.genre)).filter(Boolean))].sort(cmpDe);
  const gsel = h('select', { class: 'in', onchange: e => { S.genreFilter = e.target.value; refresh(); } },
    h('option', { value: '' }, 'Alle Genres'),
    genres.map(g => h('option', { value: g, selected: S.genreFilter === g }, g)),
    h('option', { value: '__stack', selected: S.genreFilter === '__stack' }, 'Nur Stapel'));
  const ssel = h('select', { class: 'in', onchange: e => { S.listSort = e.target.value; refresh(); } },
    [['title', 'Titel A–Z'], ['author', 'Autor:in A–Z'], ['added', 'Zuletzt hinzugefügt'], ['rating', 'Beste Bewertung']].map(([v, l]) => h('option', { value: v, selected: S.listSort === v }, l)));
  const stsel = h('select', { class: 'in', onchange: e => { S.statusFilter = e.target.value; refresh(); } },
    [['', 'Alle'], ['reading', '📖 Lese gerade'], ['print', '📕 Bücher (gedruckt)'], ['unread', 'Ungelesen'], ['read', 'Gelesen'], ['heard', '🎧 Gehört'], ['rated', 'Bewertet'], ['lent', 'Verliehen'], ['ebook', '📱 E-Book'], ['audio', '🎧 Hörbuch'], ['digital', 'Nur digital']].map(([v, l]) => h('option', { value: v, selected: S.statusFilter === v }, l)));
  const count = h('div', { class: 'muted small' });
  const pickBar = h('div', { class: 'row wrap' });
  const list = h('div', { class: 'blist' });
  const readingBox = h('div', { class: 'col' });
  function refresh() {
    drawReading(readingBox, refresh);
    const ql = S.query.trim().toLowerCase();
    let arr = S.books.filter(b => {
      if (S.genreFilter === '__stack') { if (b.shelfId && shelfById(b.shelfId)) return false; }
      else if (S.genreFilter && gKey(b.genre) !== gKey(S.genreFilter)) return false;
      if (S.statusFilter === 'reading' && !b.reading) return false;
      if (S.statusFilter === 'unread' && b.read) return false;
      if (S.statusFilter === 'read' && !b.read) return false;
      if (S.statusFilter === 'heard' && !b.heard) return false;
      if (S.statusFilter === 'rated' && !b.rating) return false;
      if (S.statusFilter === 'lent' && !b.lent?.to) return false;
      if (S.statusFilter === 'ebook' && !b.ebook) return false;
      if (S.statusFilter === 'audio' && !b.audio) return false;
      if (S.statusFilter === 'digital' && !isDigital(b)) return false;
      if (S.statusFilter === 'print' && (isDigital(b) || isAway(b))) return false;
      if (!ql) return true;
      const qk = spellKey(ql);
      return [b.title, b.authors, b.series, b.isbn, b.genre, b.publisher].some(x => (x || '').toLowerCase().includes(ql) || (qk && spellKey(x).includes(qk)));
    });
    arr.sort((a, b) => S.listSort === 'rating' ? (b.rating || 0) - (a.rating || 0) || cmpDe(a.title, b.title) : S.listSort === 'added' ? b.added - a.added : S.listSort === 'author' ? cmpDe(a.authors, b.authors) || cmpDe(a.title, b.title) : cmpDe(a.title, b.title));
    count.textContent = `${arr.length} von ${S.books.length} Büchern`;
    pickBar.replaceChildren(
      h('button', { class: 'btn small' + (S.selectMode ? ' primary' : ''), onclick: () => { S.selectMode = !S.selectMode; S.multi.clear(); refresh(); } }, S.selectMode ? '✔ Auswahl beenden' : '☑ Auswählen'),
      h('button', { class: 'btn small', onclick: randomBook }, '🎲 Zufallsbuch'),
      h('button', { class: 'btn small', onclick: openAuthors }, '👤 Autor:innen'),
      h('button', { class: 'btn small', onclick: openSeries }, '📚 Serien' + (seriesGapCount() ? ` · ${seriesGapCount()} mit Lücken` : '')),
      h('button', { class: 'btn small', onclick: measureWizard }, '📏 Maße erfassen'),
      S.selectMode ? h('button', { class: 'btn small', onclick: () => { arr.forEach(b => S.multi.add(b.id)); refresh(); } }, 'Alle gezeigten') : null,
      S.selectMode && S.multi.size ? h('button', { class: 'btn small primary', onclick: () => moveMulti() }, `Verschieben (${S.multi.size}) …`) : null,
      S.selectMode && S.multi.size ? h('button', { class: 'btn small', onclick: () => giveToProfile([...S.multi]) }, `👤 In Profil geben (${S.multi.size}) …`) : null);
    list.replaceChildren(...arr.map(b => {
      const url = photoUrl(b.id, 'cover') || coverFallback(b);
      return h('button', { class: 'brow' + (S.multi.has(b.id) ? ' picked' : ''), onclick: () => { if (S.selectMode) { if (S.multi.has(b.id)) S.multi.delete(b.id); else S.multi.add(b.id); refresh(); } else openBook(b.id); } },
        S.selectMode ? h('span', { class: 'pickbox' }, S.multi.has(b.id) ? '☑' : '☐') : null,
        h('div', { class: 'thumb', style: { background: defaultColor(b) } }, url ? h('img', { src: url, alt: '', loading: 'lazy' }) : null),
        h('div', { class: 'brow-t' },
          h('div', { class: 'brow-title' }, b.title || '(ohne Titel)'),
          h('div', { class: 'muted small' }, [b.authors, b.series ? `${b.series}${b.seriesNo ? ' #' + b.seriesNo : ''}` : '', b.genre].filter(Boolean).join(' · ')),
          (b.rating || b.read || b.heard) ? h('div', { class: 'small' }, h('span', { class: 'stars-s' }, stars(b.rating)), b.read ? ' ✓ gelesen' : '', b.heard ? ' 🎧 gehört' : '', b.review ? ' · 📝' : '') : null,
          (b.ebook || b.audio || isDigital(b)) ? h('div', { class: 'small' }, [b.ebook ? '📱 E-Book' + (b.reader ? ' (' + b.reader + ')' : '') : '', b.audio ? '🎧 Hörbuch' : '', isDigital(b) ? '· nur digital' : ''].filter(Boolean).join('  ')) : null,
          b.keptFor ? h('div', { class: 'small lent-t' }, `📥 aufbewahrt für ${b.keptFor}`) : null,
          b.lent?.to ? h('div', { class: 'small lent-t' }, `📤 verliehen an ${b.lent.to}${b.lent.since ? ' seit ' + new Date(b.lent.since).toLocaleDateString('de-DE') : ''}`) : null,
          h('div', { class: 'muted small' }, '📍 ' + locationLabel(b))));
    }));
    if (!arr.length) list.append(h('div', { class: 'hint' }, S.books.length ? 'Keine Treffer.' : 'Noch keine Bücher.'));
  }
  root.append(readingBox, q, h('div', { class: 'row' }, gsel, stsel, ssel), pickBar, count, list);
  refresh();
  root.append(h('button', { class: 'fab', 'aria-label': 'Buch hinzufügen', onclick: openAddMenu }, '+'));
  return root;
}

// Teilen-Karte als Bild (PNG): Cover, Titel, Sterne und Zitat bzw. Rezensions-Auszug
async function shareCard(b, quote) {
  const W = 1080, H = 1350, cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const g = cv.getContext('2d');
  const grad = g.createLinearGradient(0, 0, W, H); grad.addColorStop(0, '#3a0c2b'); grad.addColorStop(1, '#1a0b3a');
  g.fillStyle = grad; g.fillRect(0, 0, W, H);
  const wrap = (txt, maxW, font, maxLines) => {
    g.font = font; const words = String(txt).split(/\s+/), lines = []; let cur = '';
    for (const w of words) { const t = cur ? cur + ' ' + w : w; if (g.measureText(t).width > maxW && cur) { lines.push(cur); cur = w; } else cur = t; }
    if (cur) lines.push(cur);
    if (lines.length > maxLines) { lines.length = maxLines; lines[maxLines - 1] = lines[maxLines - 1].replace(/\s*\S*$/, '') + ' …'; }
    return lines;
  };
  const url = photoUrl(b.id, 'cover') || coverFallback(b);
  let img = null;
  if (url) img = await new Promise(res => { const i = new Image(); i.crossOrigin = 'anonymous'; i.onload = () => res(i); i.onerror = () => res(null); setTimeout(() => res(null), 6000); i.src = url; });
  let y = 90;
  if (img) {
    const ch = 560, cw = Math.min(520, img.width * ch / img.height), cx = (W - cw) / 2;
    g.shadowColor = '#000a'; g.shadowBlur = 40; g.drawImage(img, cx, y, cw, ch); g.shadowBlur = 0; y += ch + 60;
  } else y = 360;
  g.textAlign = 'center'; g.fillStyle = '#fff';
  wrap(b.title, W - 160, 'bold 56px sans-serif', 2).forEach(l => { g.font = 'bold 56px sans-serif'; g.fillText(l, W / 2, y); y += 68; });
  if (b.authors) { g.font = '36px sans-serif'; g.fillStyle = '#e7b8cf'; g.fillText(b.authors, W / 2, y + 6); y += 56; }
  if (b.rating) { g.font = '56px sans-serif'; g.fillStyle = '#ffd35a'; g.fillText('★'.repeat(b.rating) + '☆'.repeat(5 - b.rating), W / 2, y + 30); y += 90; }
  const text = quote ? '„' + quote.text + '“' : (b.review ? b.review : '');
  if (text) {
    y += 20; g.fillStyle = '#fff'; g.font = 'italic 40px serif';
    const lines = wrap(text, W - 200, 'italic 40px serif', Math.max(2, Math.floor((H - y - 150) / 54)));
    lines.forEach(l => { g.font = 'italic 40px serif'; g.fillText(l, W / 2, y); y += 54; });
    if (quote && quote.page) { g.font = '30px sans-serif'; g.fillStyle = '#e7b8cf'; g.fillText('S. ' + quote.page, W / 2, y + 14); }
  }
  g.font = '28px sans-serif'; g.fillStyle = '#ffffff88'; g.fillText('CLYDS Bücherregal', W / 2, H - 50);
  const blob = await new Promise(res => { try { cv.toBlob(res, 'image/png'); } catch { res(null); } });
  if (!blob) { toast('Das Cover lässt sich nicht einbetten – Karte ohne Cover erstellen? Cover im Buch als Foto hinzufügen.', 5000); return; }
  const file = new File([blob], (b.title || 'Buch').replace(/[^\wäöüÄÖÜß -]+/g, '') + '.png', { type: 'image/png' });
  if (navigator.canShare?.({ files: [file] })) { try { await navigator.share({ files: [file], title: b.title }); return; } catch (e) { if (e?.name === 'AbortError') return; } }
  const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = file.name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  toast('Karte gespeichert (Downloads).');
}

// „Lese gerade“-Karte oben in der Bücherliste: Fortschritt, Seite schnell ändern, Fertig
function drawReading(box, again) {
  const rs = S.books.filter(b => b.reading);
  if (!rs.length) { box.replaceChildren(); return; }
  box.replaceChildren(h('div', { class: 'card' }, h('h3', {}, `📖 Lese gerade (${rs.length})`),
    ...rs.map(b => {
      const pages = +b.pages || 0, page = +b.page || 0, pct = pages ? Math.min(100, Math.round(page / pages * 100)) : 0;
      const inp = h('input', { class: 'in', type: 'number', min: 0, max: pages || 9999, inputmode: 'numeric', value: page || '', placeholder: 'Seite', style: { maxWidth: '96px' }, 'aria-label': 'Aktuelle Seite' });
      inp.addEventListener('change', async () => { b.page = Math.max(0, Math.min(pages || 9999, Math.round(+inp.value || 0))); await saveBook(b); again(); });
      return h('div', { class: 'col', style: { marginBottom: '8px' } },
        h('button', { class: 'brow', onclick: () => openBook(b.id) }, h('div', { class: 'brow-t' }, h('div', { class: 'brow-title' }, b.title), h('div', { class: 'small muted' }, [b.authors, b.readStart ? 'seit ' + new Date(b.readStart + 'T12:00:00').toLocaleDateString('de-DE') : ''].filter(Boolean).join(' · ')))),
        h('div', { class: 'row' },
          pages ? h('div', { class: 'ybar grow' }, h('span', { class: 'bar' }, h('i', { style: { width: pct + '%' } })), h('span', { class: 'small' }, pct + ' %')) : h('span', { class: 'grow small muted' }, 'Seitenzahl im Buch eintragen für den Balken'),
          inp, h('span', { class: 'small muted' }, pages ? '/ ' + pages : ''),
          h('button', { class: 'btn small primary', onclick: async () => { b.read = true; b.readDate = todayIso(); b.reading = false; if (pages) b.page = pages; await saveBook(b); toast('„' + b.title + '“ als gelesen markiert.'); again(); render(); } }, '✔ Fertig')));
    })));
}

// Schreibweisen vergleichen: "H.D. Carlton" = "H. D. Carlton" = "hd carlton"
const spellKey = s => String(s || '').toLowerCase().replace(/[.\-_'’,]+/g, ' ').replace(/\s+/g, ' ').trim()
  .replace(/\b([a-zäöü]) (?=[a-zäöü]\b)/g, '$1').replace(/\b([a-zäöü]) (?=[a-zäöü]\b)/g, '$1');
const firstAuthor = b => (b.authors || '').split(/,|;| und | & /)[0].trim();

// Serien-Ansicht (Reiter Bücher): fehlende Bände je Reihe, Einzelbände ohne Bandnummer
function seriesGapCount() {
  const m = new Map();
  S.books.filter(b => b.series && b.series.trim() && b.seriesNo > 0).forEach(b => { const k = spellKey(b.series); const e = m.get(k) || new Set(); e.add(b.seriesNo); m.set(k, e); });
  let n = 0; for (const set of m.values()) { const top = Math.max(...set); if (set.size < top) n++; }
  return n;
}
function openSeries() {
  const s = sheet({ title: '📚 Serien & fehlende Bände', body: seriesCard(() => s.close()) });
}

function openAuthors() {
  const map = new Map();
  S.books.forEach(b => { const a = firstAuthor(b); if (!a) return; const k = spellKey(a); const e = map.get(k) || { name: a, n: 0 }; e.n++; map.set(k, e); });
  const arr = [...map.values()].sort((a, b) => b.n - a.n || cmpDe(a.name, b.name));
  const body = h('div', { class: 'col' },
    arr.length ? arr.map(a => h('button', { class: 'btn', onclick: () => { s.close(); authorSheet(a.name); } }, `${a.name} · ${a.n}`)) : h('div', { class: 'hint' }, 'Noch keine Autor:innen erfasst.'));
  const s = sheet({ title: 'Autor:innen', body });
}

// Doppelte erkennen: gleiche ISBN oder gleicher Titel (und gleiche erste Autor:in, wenn beide eine haben)
const normT = x => (x || '').toLowerCase().replace(/[^a-z0-9äöüß]+/g, ' ').trim();
function sameBook(a, b) {
  const ia = normalizeIsbn(a.isbn), ib = normalizeIsbn(b.isbn);
  if (ia && ib && ia === ib) return true;
  if (!normT(a.title) || normT(a.title) !== normT(b.title)) return false;
  const fa = spellKey(String(a.authors || '').split(/[,;&]| und /)[0]), fb = spellKey(String(b.authors || '').split(/[,;&]| und /)[0]);
  return !fa || !fb || fa === fb;
}
const findOwnedDup = (x, ignoreId) => S.books.find(b => b.id !== ignoreId && sameBook(x, b));
const findWishDup = (x, ignoreId) => S.wishes.find(w => w.id !== ignoreId && sameBook(x, w));

function authorSheet(name) {
  const own = S.books.filter(b => spellKey(firstAuthor(b)) === spellKey(name)).sort((a, b) => cmpDe(a.series, b.series) || (a.seriesNo || 0) - (b.seriesNo || 0) || cmpDe(a.title, b.title));
  const res = h('div', { class: 'col' });
  const norm = x => (x || '').toLowerCase().replace(/[^a-z0-9äöüß]+/g, ' ').trim();
  const owned = r => S.books.some(b => b.isbn && b.isbn === r.isbn);
  const sameTitle = r => !owned(r) && S.books.some(b => norm(b.title) === norm(r.title));
  const opt = { lang: S.settings.authLang || 'de', showOwned: !!S.settings.authShowOwned };
  const LANG = { de: 'Deutsch', en: 'Englisch', all: 'Alle' };
  const q = encodeURIComponent(name);
  const shops = [['Amazon', 'https://www.amazon.de/s?i=stripbooks&k=' + q], ['Thalia', 'https://www.thalia.de/suche?sq=' + q],
    ['AbeBooks', 'https://www.abebooks.de/servlet/SearchResults?an=' + q], ['Goodreads', 'https://www.goodreads.com/search?q=' + q]];
  const wishBtn = r => h('button', { class: 'btn small', onclick: async e => {
    if (S.wishes.some(w => normalizeIsbn(w.isbn) === r.isbn)) { toast('Steht schon auf dem Wunschzettel.'); return; }
    S.wishes.unshift({ ...newWish(), title: r.title, authors: r.authors, isbn: r.isbn, coverUrl: r.coverUrl }); await saveWishes(); e.target.disabled = true; e.target.textContent = '✓'; toast('→ Wunschzettel');
  } }, '+ Wunsch');
  const rowFor = r => {
    const L = wishLinks(r), lnk = (t, u) => h('a', { class: 'btn small', href: u, target: '_blank', rel: 'noopener noreferrer' }, t);
    return h('div', { class: 'col xrow' },
      h('b', {}, r.title),
      h('div', { class: 'small muted' }, [r.lang ? r.lang.toUpperCase() : '', r.year, r.pages ? r.pages + ' S.' : '', 'ISBN ' + r.isbn, owned(r) ? '✓ im Bestand' : sameTitle(r) ? 'gleicher Titel im Bestand (andere Ausgabe)' : ''].filter(Boolean).join(' · ')),
      h('div', { class: 'row wrap' },
        lnk(r.link && r.link.includes('openlibrary') ? 'Open Library' : 'Google Books', r.link || ('https://books.google.com/books?vid=ISBN' + r.isbn)),
        lnk('Thalia', L.thalia), lnk('Amazon', L.amazon), lnk('Goodreads', L.goodreads), owned(r) ? null : wishBtn(r)));
  };
  const langRow = h('div', { class: 'chips' });
  const drawLang = () => setChildren(langRow, ...Object.entries(LANG).map(([k, t]) => chip(t, opt.lang === k, () => { opt.lang = k; S.settings.authLang = k; saveSettings(); drawLang(); })));
  drawLang();
  const body = h('div', { class: 'col' },
    h('div', { class: 'muted small' }, `${own.length} Bücher von ${name} im Bestand`),
    own.map(b => h('div', { class: 'col' },
      h('button', { class: 'brow', onclick: () => { s.close(); openBook(b.id); } },
        h('div', { class: 'brow-t' }, h('div', { class: 'brow-title' }, b.title), h('div', { class: 'small muted' }, [b.series ? `${b.series}${b.seriesNo ? ' #' + b.seriesNo : ''}` : '', b.read ? '✓ gelesen' : (b.heard ? '' : 'ungelesen'), b.heard ? '🎧 gehört' : '', stars(b.rating)].filter(Boolean).join(' · ')))),
      h('button', { class: 'btn small', onclick: async ev => {
        ev.target.disabled = true; res.replaceChildren(h('div', { class: 'muted small' }, `Suche deutsche Ausgabe von „${b.title}“ …`));
        let list = [];
        try { list = (await searchEditions(b.title, b.authors, 'de')).filter(r => r.isbn !== b.isbn); } catch { /* Zeitüberschreitung: leere Liste */ }
        res.replaceChildren(h('div', { class: 'muted small' }, `Deutsche Ausgaben von „${b.title}“ (gleicher Titel laut Google Books):`),
          list.length ? list.map(rowFor) : h('div', { class: 'hint' }, 'Nichts gefunden. Übersetzungen haben oft einen anderen Titel – dann hilft die Liste der deutschen Titel dieser Autor:in unten (Sprache „Deutsch“) oder die Shop-Links.'));
        ev.target.disabled = false;
      } }, '🇩🇪 Deutsche Ausgabe suchen'))),
    h('h3', {}, 'Weitere Bücher suchen'),
    h('div', { class: 'muted small' }, 'Sprache:'), langRow,
    h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: opt.showOwned, onchange: e => { opt.showOwned = e.target.checked; S.settings.authShowOwned = opt.showOwned; saveSettings(); } }), ' auch Bücher anzeigen, die ich schon habe'),
    h('button', { class: 'btn primary', onclick: async ev => {
      ev.target.disabled = true; res.replaceChildren(h('div', { class: 'muted small' }, 'Suche läuft …'));
      let all;
      try { all = await searchAuthor(name, opt.lang); } catch (e) { all = Object.assign([], { err: e.message || String(e) }); }
      const list = opt.showOwned ? all : all.filter(r => !owned(r));
      if (!list.length) { res.replaceChildren(h('div', { class: 'hint' }, all.length ? 'Alle gefundenen Bücher sind schon im Bestand (Haken oben setzen, um sie trotzdem zu sehen).' : (all.err && all.olOk ? `Open Library kennt keine Bücher von ${name}, und Google Books sperrt gerade (${all.err}). Google-Schlüssel in den Optionen eintragen (gilt nur für dieses Gerät) oder die Shop-Links unten nutzen.` : all.err ? `Die Buchdatenbanken antworten gerade nicht (${all.err}). Später noch einmal versuchen oder die Shop-Links unten nutzen.` : 'Nichts gefunden. Andere Sprache („Alle“) probieren oder die Shop-Links unten nutzen.'))); ev.target.disabled = false; return; }
      res.replaceChildren(h('div', { class: 'muted small' }, `${list.length} Treffer (${LANG[opt.lang]}) laut ${all.source} – nicht vollständig, evtl. andere Ausgaben:`), ...list.map(rowFor));
      ev.target.disabled = false;
    } }, `🔎 Bücher von ${name} suchen`),
    h('h3', {}, 'In Shops nachsehen'),
    h('div', { class: 'row wrap' }, ...shops.map(([t, u]) => h('a', { class: 'btn small', href: u, target: '_blank', rel: 'noopener' }, t))),
    h('div', { class: 'muted small' }, 'Die Shops öffnen sich im Browser und suchen nach dem Namen; die Sprache lässt sich dort filtern. Die App kann Shop-Seiten nicht selbst auslesen.'),
    res);
  const s = sheet({ title: name, body });
}

// Maße-Assistent: Höhe, Breite und Dicke je Buch schnell erfassen (Format-Tasten + Eingabe)
function measureWizard() {
  const todo = physBooks().filter(b => !b.measured).sort((a, b) => cmpDe(a.title, b.title));
  if (!todo.length) { toast('Alle Bücher haben erfasste Maße. 🎉'); return; }
  let i = 0;
  const body = h('div', { class: 'col' });
  const num1 = (lbl, get, set, step = 0.5) => h('label', { class: 'field' }, h('span', { class: 'lbl' }, lbl),
    h('input', { class: 'in', type: 'number', inputmode: 'decimal', step, min: 0, value: get(), onchange: e => { set(Math.max(0, round1(num(e.target.value, get())))); } }));
  const show = () => {
    const b = todo[i];
    const url = photoUrl(b.id, 'spine') || photoUrl(b.id, 'cover') || coverFallback(b);
    setChildren(body,
      h('div', { class: 'muted small' }, `${i + 1} von ${todo.length} · noch ohne erfasste Maße`),
      h('div', { class: 'rand' },
        h('div', { class: 'thumb big', style: { background: defaultColor(b) } }, url ? h('img', { src: url, alt: '' }) : null),
        h('div', { class: 'rand-t' }, h('b', {}, b.title), h('div', { class: 'muted small' }, b.authors || ''), h('div', { class: 'muted small' }, b.pages ? b.pages + ' Seiten' : ''))),
      h('div', { class: 'row wrap' }, Object.entries(FORMATS).filter(([k]) => k !== 'custom').map(([k, f]) =>
        h('button', { class: 'btn small', onclick: () => { b.format = k; b.heightCm = f.h; b.widthCm = f.w; show(); } }, `${f.label} ${fmtCm(f.h)}`))),
      h('div', { class: 'row' },
        num1('Höhe (cm)', () => b.heightCm, v => { b.heightCm = v; b.format = 'custom'; }),
        num1('Breite (cm)', () => b.widthCm, v => { b.widthCm = v; b.format = 'custom'; }),
        num1('Dicke (cm)', () => b.thicknessCm, v => { b.thicknessCm = v; b.thicknessFromPhoto = true; }, 0.1)),
      h('div', { class: 'muted small' }, 'Tipp: Höhe/Breite/Dicke mit Lineal am echten Buch messen. Die Dicke bestimmt, wie breit das Buch im Regal steht.'));
  };
  const save = async (mark) => { const b = todo[i]; if (mark) b.measured = true; await saveBook(b); };
  const s = sheet({ title: '📏 Maße erfassen', body, actions: [
    { label: 'Schließen', onclick: c => { c(true); render(); } },
    { label: '‹', onclick: async () => { await save(false); if (i > 0) { i--; show(); } } },
    { label: 'Überspringen', onclick: async () => { await save(false); if (i < todo.length - 1) { i++; show(); } else { s.close(); render(); } } },
    { label: 'Speichern ›', kind: 'primary', onclick: async () => { await save(true); if (i < todo.length - 1) { i++; show(); } else { s.close(); render(); toast('Alle Maße erfasst.'); } } },
  ] });
  show();
}

function randomBook() {
  const pool = S.books.filter(b => !b.read);
  if (!pool.length) { toast('Alle Bücher sind schon gelesen – oder es gibt noch keine.'); return; }
  let cur = null;
  const body = h('div', { class: 'col' });
  const pick = () => {
    let b; do { b = pool[Math.floor(Math.random() * pool.length)]; } while (pool.length > 1 && b === cur);
    cur = b;
    const url = photoUrl(b.id, 'cover') || coverFallback(b);
    setChildren(body,
      h('div', { class: 'rand' },
        h('div', { class: 'thumb big', style: { background: defaultColor(b) } }, url ? h('img', { src: url, alt: '' }) : null),
        h('div', { class: 'rand-t' }, h('b', {}, b.title), h('div', { class: 'muted' }, b.authors || ''), h('div', { class: 'muted small' }, [b.series ? `${b.series}${b.seriesNo ? ' #' + b.seriesNo : ''}` : '', b.publisher, b.genre, b.pages ? b.pages + ' Seiten' : ''].filter(Boolean).join(' · ')), h('div', { class: 'small' }, '📍 ' + locationLabel(b)))),
      h('div', { class: 'muted small' }, `Zufällig aus ${pool.length} ungelesenen Büchern.`));
  };
  const s = sheet({ title: '🎲 Was lese ich als Nächstes?', body, actions: [
    { label: 'Anderes', onclick: () => pick() },
    { label: 'Details', kind: 'primary', onclick: c => { c(); openBook(cur.id); } },
  ] });
  pick();
}

// Mehrere Bücher gemeinsam in ein Regal/Fach oder auf den Stapel verschieben
function moveMulti() {
  const ids = [...S.multi];
  const books = ids.map(id => S.books.find(b => b.id === id)).filter(b => b && !isDigital(b));
  if (!books.length) { toast('Nur digitale Bücher gewählt – die haben keinen Regalplatz.'); return; }
  const dest = { shelf: S.shelves[0]?.id || '', fach: 0 };
  const body = h('div', { class: 'bookform' });
  const build = () => {
    const sh = shelfById(dest.shelf);
    setChildren(body,
      h('div', { class: 'muted small' }, `${books.length} Bücher werden hinten im Ziel-Fach angefügt.`),
      h('label', { class: 'field' }, h('span', { class: 'lbl' }, 'Ziel'),
        h('select', { class: 'in', onchange: e => { dest.shelf = e.target.value; dest.fach = 0; build(); } },
          h('option', { value: '', selected: !dest.shelf }, 'Stapel (ohne Platz)'),
          S.shelves.map(x => h('option', { value: x.id, selected: dest.shelf === x.id }, x.name)))),
      sh ? h('label', { class: 'field' }, h('span', { class: 'lbl' }, 'Fach'),
        h('select', { class: 'in', onchange: e => { dest.fach = +e.target.value; } },
          sh.faecher.map((f, i) => noFach(f) ? null : h('option', { value: i, selected: dest.fach === i }, `Fach ${i + 1} (${fmtCm(f.w)} × ${fmtCm(f.h)} cm)`)))) : null);
  };
  build();
  sheet({ title: 'Bücher verschieben', body, actions: [
    { label: 'Abbrechen', onclick: c => c(true) },
    { label: 'Verschieben', kind: 'primary', onclick: async c => {
      if (dest.shelf) { const sh = shelfById(dest.shelf); if (noFach(sh.faecher[dest.fach])) dest.fach = sh.faecher.findIndex(f => !noFach(f)); }
      for (const b of books) await placeBook(b.id, dest.shelf || null, dest.shelf ? dest.fach : null, null);
      S.multi.clear(); S.selectMode = false; c(); render(); toast(`${books.length} Bücher verschoben.`);
    } },
  ] });
}

// ---------------------------------------------------------------- Buch hinzufügen
function openAddMenu() {
  const s = sheet({
    title: 'Buch hinzufügen',
    body: h('div', { class: 'col' },
      h('button', { class: 'btn big primary', onclick: () => { s.close(); scanFlow(); } }, '📷 ISBN scannen'),
      h('button', { class: 'btn big', onclick: () => { s.close(); isbnTextFlow('book'); } }, '🔢 ISBN aus Buchtext lesen (Foto)'),
      h('button', { class: 'btn big', onclick: () => { s.close(); isbnInputFlow(); } }, '⌨ ISBN eingeben'),
      h('button', { class: 'btn big', onclick: () => { s.close(); bookSheet(newBook(), true); } }, '✍ Ohne ISBN (von Hand)')),
  });
}

async function scanFlow() {
  if (!scannerSupported()) { toast('Scanner wird hier nicht unterstützt – ISBN bitte eintippen.'); isbnInputFlow(); return; }
  try {
    const code = await scanBarcode();
    if (code) startFromIsbn(code, true);
  } catch (e) {
    toast('Kamera nicht verfügbar: ' + (e.message || e));
    isbnInputFlow();
  }
}

function isbnInputFlow() {
  const input = h('input', { class: 'in', inputmode: 'numeric', placeholder: 'ISBN (10 oder 13 Ziffern)', autofocus: true });
  const go = c => {
    const isbn = normalizeIsbn(input.value);
    if (!isbn) { toast('Das ist keine gültige ISBN.'); return; }
    c();
    startFromIsbn(isbn, false);
  };
  input.addEventListener('keydown', e => { if (e.key === 'Enter') go(s.close); });
  const s = sheet({
    title: 'ISBN eingeben', body: h('div', {}, input),
    actions: [{ label: 'Abbrechen', onclick: c => c(true) }, { label: 'Weiter', kind: 'primary', onclick: c => go(c) }],
  });
  setTimeout(() => input.focus(), 100);
}

async function startFromIsbn(isbn, chain) {
  const dup = S.books.find(b => b.isbn === isbn);
  if (dup && !(await confirmDlg(`„${dup.title}“ ist schon in deiner Sammlung. Trotzdem noch einmal anlegen?`, 'Ja, anlegen'))) return;
  const b = newBook();
  b.isbn = isbn;
  bookSheet(b, true, { chain, autoLookup: true });
}

// Bücher dauerhaft in ein anderes Profil geben (oder zurückgeben)
async function giveToProfile(ids) {
  const books = ids.map(id => S.books.find(x => x.id === id)).filter(Boolean);
  const me = activeProfile();
  const others = profiles().filter(p => p.id !== me.id);
  if (!books.length) return false;
  if (!others.length) { toast('Lege zuerst unter Optionen → Profile ein zweites Profil an.', 4000); return false; }
  const kept = books.filter(b => b.keptFor).length;
  const target = await new Promise(res => {
    let done = false;
    const s = sheet({
      title: `${books.length} ${books.length === 1 ? 'Buch' : 'Bücher'} in welches Profil?`, onClose: () => { if (!done) { done = true; res(null); } },
      body: h('div', { class: 'col' },
        h('div', { class: 'muted small' },
          'Eigene Bücher bleiben in deiner Statistik, verlieren aber den Regalplatz („dauerhaft verliehen“); im Zielprofil liegen sie als „aufbewahrt für ' + me.name + '“.'
          + (kept ? ' Bücher, die dir nicht gehören, werden hier entfernt und beim Besitzer wieder normal einsortierbar (nur wenn das Zielprofil so heißt wie der Besitzer).' : '')),
        ...others.map(p => h('button', { class: 'btn big', onclick: () => { done = true; s.close(); res(p); } }, p.name))),
    });
  });
  if (!target) return false;
  const photos = await photosOfBooks(books.map(b => b.id));
  let n = 0;
  for (const b of books) {
    const back = !!b.keptFor && b.keptFor === target.name;
    const c = structuredClone(b);
    c.shelfId = null; c.fach = null; c.order = 0; delete c.anchor; c.lent = null;
    c.keptFor = back ? '' : (b.keptFor || me.name);
    if (back && consumed(b)) { // gelesenes/gehörtes Buch geht zurück: bleibt in der Lesestatistik („Außerdem gelesen“)
      (S.settings.readLog ||= []).push({ id: uid(), bookId: b.id, title: b.title, authors: firstAuthor(b), date: b.readDate || b.heardDate || '', kind: kindOf(b) });
      await saveSettings();
    }
    if (back) { // Rückgabe: Lesestand, Bewertung und Rezension des Besitzers bleiben, wie sie bei ihm sind
      try { const ex = await getFrom(target.db, 'books', b.id); if (ex) Object.assign(c, { read: ex.read, readDate: ex.readDate, heard: !!ex.heard, heardDate: ex.heardDate || '', rating: ex.rating, review: ex.review }); } catch { /* Kopie bleibt */ }
    }
    if (!back) { c.read = false; c.readDate = ''; c.heard = false; c.heardDate = ''; c.reading = false; c.kr = true; } // Lesestand des Besitzers gilt nicht für die Aufbewahrungs-Kopie
    await putBookInto(target.db, c, photos.filter(p => p.bookId === b.id));
    if (b.keptFor) {
      S.books = S.books.filter(x => x.id !== b.id);
      await db.del('books', b.id); await removeAllPhotos(b.id);
    } else {
      await placeBook(b.id, null, null);
      b.lent = { to: target.name, since: todayIso(), permanent: true };
      await saveBook(b);
    }
    n++;
  }
  S.selected = null; S.multi.clear(); S.selectMode = false; render();
  toast(`${n} ${n === 1 ? 'Buch ist' : 'Bücher sind'} jetzt bei ${target.name} (eigene zählen bei dir weiter).`, 5000);
  return true;
}

async function deleteBook(id, title) {
  if (!(await confirmDlg(`„${title || 'Buch'}“ wirklich entfernen (inklusive Fotos)?`, 'Entfernen', true))) return false;
  S.books = S.books.filter(b => b.id !== id);
  if (S.selected === id) S.selected = null;
  await db.del('books', id);
  await removeAllPhotos(id);
  render(); toast('Entfernt.');
  return true;
}

function openBook(id) {
  const b = S.books.find(x => x.id === id);
  if (b) bookSheet(structuredClone(b), false);
}

// ---------------------------------------------------------------- Buch-Dialog
const seriesKnown = new Map();

function bookSheet(draft, isNew, opts = {}) {
  let saved = false;
  const status = h('div', { class: 'muted small status' });
  const body = h('div', { class: 'bookform' });

  const text = (key, props = {}) => h('input', { class: 'in', value: draft[key] ?? '', ...props, oninput: e => { draft[key] = e.target.value; } });
  const numIn = (key, step, onch) => h('input', {
    class: 'in', type: 'number', inputmode: 'decimal', step, value: draft[key] || '',
    onchange: e => { draft[key] = num(e.target.value); onch?.(); },
  });
  const field = (label, ...ctrl) => h('label', { class: 'field' }, h('span', { class: 'lbl' }, label), ...ctrl);

  async function doLookup() {
    const isbn = normalizeIsbn(draft.isbn);
    if (!isbn) { status.textContent = 'ISBN ungültig – bitte prüfen.'; return; }
    draft.isbn = isbn;
    status.textContent = 'Suche …';
    const info = await lookupIsbn(isbn);
    if (!info.title) {
      status.textContent = info.blocked ? 'Internetzugriff nicht erlaubt (Mobilfunk-Abfrage abgelehnt). Bitte im WLAN erneut versuchen.'
        : ((info.netErr || info.httpErr) && !info.reached) ? 'Die Buchdatenbanken sind gerade nicht erreichbar (kein Netz oder Limit erreicht). Später erneut versuchen.'
        : 'Zu dieser ISBN gibt es in den freien Datenbanken keine Angaben' + ((info.netErr || info.httpErr) ? ' (nicht alle Datenbanken haben geantwortet)' : '') + '. Bitte Titel/Autor von Hand eintragen – Cover und Maße ergänzt die App danach.';
    } else status.textContent = `Gefunden über ${info.source}.`;
    if (!draft.title) draft.title = info.title;
    if (!draft.authors) draft.authors = info.authors;
    if (info.pages) { draft.pages = info.pages; if (!draft.thicknessFromPhoto) draft.thicknessCm = estThickness(info.pages); }
    if (info.previewLink) draft.previewLink = info.previewLink;
    if (info.description && !draft.blurb) draft.blurb = info.description;
    if (info.publisher && !draft.publisher) draft.publisher = info.publisher;
    if (info.coverUrl) draft.coverUrl = info.coverUrl;
    const how = applyInfoDims(draft, info);
    if (how === 'dims') status.textContent += ` Maße ${fmtCm(draft.heightCm)} × ${fmtCm(draft.widthCm)} cm übernommen.`;
    else if (how === 'format') status.textContent += ' Einband erkannt, Standardmaß verwendet.';
    build();
    const good = await bestCover(isbn, info.coverUrl);
    if (good) { draft.coverUrl = good; build(); }
    const blob = await fetchCoverBlob(good || info.coverUrl);
    if (blob) {
      await setPhoto(draft.id, 'coverOnline', blob, 0, 0);
      draft.color = await avgColor(blob);
      build();
    }
  }

  function seriesBlock() {
    const name = (draft.series || '').trim();
    if (!name) return null;
    const key = name.toLowerCase();
    const nums = new Map();
    S.books.filter(b => b.id !== draft.id && (b.series || '').trim().toLowerCase() === key && b.seriesNo > 0).forEach(b => nums.set(b.seriesNo, b.title));
    if (draft.seriesNo > 0) nums.set(draft.seriesNo, draft.title || '(dieses Buch)');
    const known = seriesKnown.get(key) || [];
    const top = Math.max(0, ...nums.keys(), ...known.map(k => k.no));
    const onList = (t, i) => S.wishes.some(w => w.title === t || (i && normalizeIsbn(w.isbn) === i));
    const wish = async (t, a, i, c, btn) => {
      if (onList(t, i)) { toast('Steht schon auf dem Wunschzettel.'); return; }
      S.wishes.unshift({ ...newWish(), title: t, authors: a || draft.authors || '', isbn: i || '', coverUrl: c || '' });
      await saveWishes(); btn.disabled = true; btn.textContent = '✓'; toast('→ Wunschzettel');
    };
    const rows = [];
    for (let n = 1; n <= top; n++) {
      if (nums.has(n)) { rows.push(h('div', { class: 'srow' }, h('span', {}, `✓ Band ${n}`), h('span', { class: 'muted small' }, nums.get(n)))); continue; }
      const k = known.find(x => x.no === n);
      const t = k ? k.title : `${name} – Band ${n}`;
      rows.push(h('div', { class: 'srow' }, h('span', { class: 'lent-t' }, `✗ Band ${n} fehlt`), h('span', { class: 'muted small' }, k ? k.title : ''),
        h('button', { class: 'btn small', onclick: e => wish(t, k?.authors, k?.isbn, k?.coverUrl, e.target) }, '+ Wunsch')));
    }
    const extra = known.filter(k => !k.no).filter(k => ![...nums.values()].some(t => (t || '').toLowerCase() === k.title.toLowerCase()));
    return h('div', { class: 'card serie-box' },
      h('div', {}, h('b', {}, '📚 Reihe: ' + name), h('span', { class: 'muted small' }, ` · ${nums.size} Bände vorhanden`)),
      rows.length ? rows : h('div', { class: 'muted small' }, 'Trage oben die Bandnummer ein, dann siehst du hier Lücken.'),
      extra.length ? [h('div', { class: 'muted small' }, 'Weitere Titel (ohne erkennbare Bandnummer):'), ...extra.map(k => h('div', { class: 'srow' }, h('span', { class: 'small' }, k.title), h('button', { class: 'btn small', onclick: e => wish(k.title, k.authors, k.isbn, k.coverUrl, e.target) }, '+ Wunsch')))] : null,
      h('button', { class: 'btn small', onclick: async e => {
        e.target.disabled = true; e.target.textContent = 'Suche läuft …';
        const list = await searchSeries(name, draft.authors);
        seriesKnown.set(key, list); build();
        toast(list.length ? `${list.length} Titel gefunden.` : 'Online nichts gefunden (oder offline).');
      } }, '🔎 Weitere Bände online suchen'),
      h('div', { class: 'muted small' }, 'Die Online-Suche ist unvollständig. Erkennt sie keine Bandnummern, werden nur Lücken bis zum höchsten Band angezeigt.'));
  }

  async function pickCover() {
    const grid = h('div', { class: 'cover-grid' }, h('div', { class: 'muted small' }, 'Suche läuft …'));
    const sh = sheet({ title: 'Cover wählen', body: h('div', { class: 'col' }, grid, h('div', { class: 'muted small' }, 'Zeigt Cover aus Google Books, Open Library und dem Buchhandel – auch andere Ausgaben. Tippe das passende an. Eigene Fotos haben Vorrang.')) });
    const list = await coverChoices(normalizeIsbn(draft.isbn), draft.title, draft.authors);
    if (!list.length) { grid.replaceChildren(h('div', { class: 'hint' }, 'Keine Cover gefunden (offline oder nicht gelistet).')); return; }
    grid.replaceChildren(...list.map(c => h('button', { class: 'cover-opt', onclick: async () => {
      sh.close(); draft.coverUrl = c.url;
      const blob = await fetchCoverBlob(c.url);
      if (blob) { await setPhoto(draft.id, 'coverOnline', blob, 0, 0); draft.color = await avgColor(blob); } else await removePhoto(draft.id, 'coverOnline');
      build(); toast('Cover übernommen.');
    } }, h('img', { src: c.url, alt: '' }), h('span', { class: 'small' }, c.label))));
  }

  async function takePhoto(side, camera) {
    const f = await pickFile(camera);
    if (!f) return;
    const res = await openCropper(f, side);
    if (!res) return;
    await setPhoto(draft.id, side, res.blob, res.w, res.h);
    const ratio = res.w / res.h;
    if ((side === 'spine' || (side === 'edge' && !photoUrl(draft.id, 'spine'))) && ratio < 1) {
      draft.thicknessCm = clamp(round1(draft.heightCm * ratio), 0.3, 9);
      draft.thicknessFromPhoto = true;
    }
    if ((side === 'cover' || side === 'back') && ratio < 1 && ratio > 0.3) {
      draft.widthCm = clamp(round1(draft.heightCm * ratio), 6, 30);
      draft.format = 'custom';
    }
    if (side === 'spine') draft.color = draft.color; // Farbe bleibt (nur Fallback bei fehlendem Foto)
    toast('Foto gespeichert.');
    build();
  }

  function photoTiles() {
    const grid = h('div', { class: 'ph-grid' });
    for (const [side, label] of SIDES) {
      const own = photoUrl(draft.id, side);
      const url = own || (side === 'cover' ? coverFallback(draft) : null);
      grid.append(h('div', { class: 'ph-tile' },
        h('div', { class: 'ph-img' + (side === 'spine' || side === 'edge' ? ' tall' : '') },
          url ? h('img', { src: url, alt: label }) : h('span', { class: 'muted small' }, 'kein Foto')),
        h('div', { class: 'ph-label' }, label + (side === 'cover' && !own && url ? ' (online)' : '')),
        h('div', { class: 'ph-btns' },
          h('button', { class: 'btn small', 'aria-label': label + ' fotografieren', onclick: () => takePhoto(side, true) }, '📷'),
          h('button', { class: 'btn small', 'aria-label': label + ' aus Galerie', onclick: () => takePhoto(side, false) }, '🖼'),
          own ? h('button', { class: 'btn small danger', 'aria-label': 'Foto löschen', onclick: async () => { await removePhoto(draft.id, side); if (side === 'spine') draft.thicknessFromPhoto = false; build(); } }, '✕') : null)));
    }
    return grid;
  }

  function readLinks() {
    const q = draft.isbn || [draft.title, draft.authors].filter(Boolean).join(' ');
    const row = h('div', { class: 'row wrap' });
    if (!q) return h('div', { class: 'muted small' }, 'Für die Leseprobe zuerst ISBN oder Titel eintragen.');
    row.append(
      h('a', { class: 'btn', href: draft.isbn ? thaliaUrl(draft.isbn) : 'https://www.thalia.de/suche?sq=' + encodeURIComponent(q), target: '_blank', rel: 'noopener' }, '📖 Leseprobe bei Thalia'),
      h('a', { class: 'btn', href: draft.isbn ? amazonUrl(draft.isbn) : 'https://www.amazon.de/s?k=' + encodeURIComponent(q), target: '_blank', rel: 'noopener' }, '📖 Leseprobe bei Amazon'));
    if (safeUrl(draft.previewLink)) row.append(h('a', { class: 'btn', href: safeUrl(draft.previewLink), target: '_blank', rel: 'noopener' }, 'Google Books'));
    return h('div', {}, row, h('div', { class: 'muted small' }, 'Öffnet die Seite zum Buch – dort die Leseprobe antippen (Thalia und Amazon erlauben kein Einbetten).'));
  }

  function build() {
    const scrollTop = s?.body?.scrollTop ?? 0;
    const genres = [...new Map([...GENRE_HINTS, ...S.books.map(b => b.genre).filter(Boolean)].map(g => [gKey(g), canonGenre(g)])).values()];
    const isbnIn = h('input', { class: 'in', inputmode: 'numeric', placeholder: 'ISBN-13', value: draft.isbn, oninput: e => { draft.isbn = e.target.value; } });
    setChildren(body,
      field('ISBN',
        h('div', { class: 'row' }, isbnIn,
          h('button', { class: 'btn', onclick: async () => { try { const c = await scanBarcode(); if (c) { draft.isbn = c; build(); doLookup(); } } catch (e) { toast('Scanner nicht verfügbar: ' + (e.message || e)); } } }, '📷'),
          h('button', { class: 'btn', onclick: doLookup }, '🔎'))),
      status,
      shopLinks(draft.isbn) ? h('div', { class: 'row wrap' }, h('span', { class: 'muted small' }, 'Nachschlagen:'), ...shopLinks(draft.isbn)) : null,
      field('Titel', text('title', { placeholder: 'Titel' })),
      field('Autor:in', text('authors', { placeholder: 'Vorname Nachname' })),
      field('Verlag', text('publisher', { placeholder: 'z. B. Heyne, Lyx, dtv' })),
      h('div', { class: 'row' },
        field('Reihe', text('series', { placeholder: 'z. B. Culpa' })),
        field('Band', h('input', { class: 'in', type: 'number', inputmode: 'numeric', value: draft.seriesNo || '', oninput: e => { draft.seriesNo = num(e.target.value); } }))),
      field('Genre', text('genre', { list: 'genres', placeholder: 'z. B. Dark Romance' }), h('datalist', { id: 'genres' }, genres.map(g => h('option', { value: g })))),
      h('h3', {}, 'Fotos'),
      h('div', { class: 'muted small' }, 'Wähle zuerst die Seite (Symbol 📷 = Kamera, 🖼 = Galerie). Danach erkennt die App das Buch und schneidet zu; die Ecken kannst du korrigieren.'),
      photoTiles(),
      h('h3', {}, 'Maße'),
      h('div', { class: 'row' },
        field('Seiten', numIn('pages', 1, () => { if (!draft.thicknessFromPhoto) draft.thicknessCm = estThickness(draft.pages); build(); })),
        field('Format', h('select', {
          class: 'in', onchange: e => {
            draft.format = e.target.value;
            const f = FORMATS[draft.format];
            if (f.h) { draft.heightCm = f.h; draft.widthCm = f.w; }
            build();
          },
        }, Object.entries(FORMATS).map(([k, f]) => h('option', { value: k, selected: draft.format === k }, f.label + (f.h ? ` (${fmtCm(f.w)} × ${fmtCm(f.h)})` : '')))))),
      h('div', { class: 'row' },
        field('Höhe (cm)', numIn('heightCm', 0.1, () => { draft.format = 'custom'; build(); })),
        field('Breite (cm)', numIn('widthCm', 0.1, () => { draft.format = 'custom'; })),
        field('Dicke (cm)', numIn('thicknessCm', 0.1, () => { draft.thicknessFromPhoto = false; }))),
      h('div', { class: 'muted small' }, draft.thicknessFromPhoto ? 'Dicke wurde aus dem Rückenfoto berechnet.' : 'Dicke ist geschätzt (aus der Seitenzahl). Mit einem Rückenfoto wird sie genauer.'),
      field('Anzeige im Regal', h('select', { class: 'in', onchange: e => { draft.display = e.target.value || null; } },
        [['', 'Standard (nach gewählter Ansicht)'], ['spine', 'Immer Rücken'], ['edge', 'Immer Farbschnitt'], ['cover', 'Cover nach vorn'], ['back', 'Rückseite nach vorn']]
          .map(([v, l]) => h('option', { value: v, selected: (draft.display || '') === v }, l)))),
      seriesBlock(),
      h('h3', {}, 'Leseprobe'),
      readLinks(),
      h('h3', {}, 'Cover & Klappentext'),
      h('button', { class: 'btn', onclick: pickCover }, '🖼 Cover aus dem Internet wählen'),
      field('Klappentext', h('textarea', { class: 'in', rows: 5, placeholder: 'Wird beim ISBN-Abruf automatisch gefüllt, wenn verfügbar.', oninput: e => { draft.blurb = e.target.value; } }, draft.blurb || '')),
      h('h3', {}, 'Formate'),
      h('div', { class: 'fmt-row' },
        h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: draft.print !== false, onchange: e => { draft.print = e.target.checked; build(); } }), ' 📕 Gedruckt (Regal)'),
        h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: !!draft.ebook, onchange: e => { draft.ebook = e.target.checked; build(); } }), ' 📱 E-Book'),
        draft.print !== false ? h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: !!draft.flat, onchange: e => { draft.flat = e.target.checked; } }), ' ▬ Liegend (gestapelt)') : null,
        h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: !!draft.audio, onchange: e => { draft.audio = e.target.checked; } }), ' 🎧 Hörbuch')),
      draft.ebook ? field('Auf welchem Reader / in welcher App?', h('input', { class: 'in', value: draft.reader || '', placeholder: 'z. B. Kindle, Tolino, Kobo', oninput: e => { draft.reader = e.target.value; } })) : null,
      draft.print === false ? h('div', { class: 'hint' }, 'Ohne „Gedruckt“ liegt das Buch weder im Regal noch auf dem Stapel – es erscheint nur in der Liste „Nur digital“.') : null,
      ...progressBlock(),
      h('h3', {}, 'Meine Rezension'),
      h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: !!draft.read, onchange: e => { draft.read = e.target.checked; if (draft.read) { draft.reading = false; if (!draft.readDate) draft.readDate = todayIso(); } build(); } }), ' ✓ Gelesen'),
      draft.read ? field('Gelesen am', h('input', { class: 'in', type: 'date', value: draft.readDate || '', onchange: e => { draft.readDate = e.target.value; } })) : null,
      h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: !!draft.heard, onchange: e => { draft.heard = e.target.checked; if (draft.heard && !draft.heardDate) draft.heardDate = todayIso(); build(); } }), ' 🎧 Gehört (Hörbuch)'),
      draft.heard ? field('Gehört am', h('input', { class: 'in', type: 'date', value: draft.heardDate || '', onchange: e => { draft.heardDate = e.target.value; } })) : null,
      field('Bewertung', starRow(draft.rating || 0, v => { draft.rating = v; build(); })),
      ...quotesBlock(),
      isNew ? null : h('button', { type: 'button', class: 'btn', onclick: () => shareCard(draft, null) }, '🖼 Karte teilen (Cover, Sterne, Rezension)'),
      field('Rezension', h('textarea', { class: 'in', rows: 6, placeholder: 'Was hat dir gefallen, was nicht? Lieblingsfiguren, Zitate, Fazit …', oninput: e => { draft.review = e.target.value; } }, draft.review || '')),
      h('h3', {}, 'Verliehen'),
      h('div', { class: 'row' },
        field('Verliehen an', h('input', { class: 'in', value: draft.lent?.to || '', placeholder: 'leer = nicht verliehen', oninput: e => { const v = e.target.value.trim(); draft.lent = v ? { to: v, since: draft.lent?.since || todayIso() } : null; } })),
        field('Seit', h('input', { class: 'in', type: 'date', value: draft.lent?.since || '', onchange: e => { if (draft.lent) draft.lent.since = e.target.value; } }))),
      field('Aufbewahrt für (gehört einer anderen Person)', h('input', { class: 'in', value: draft.keptFor || '', placeholder: 'leer = mein eigenes Buch', oninput: e => { draft.keptFor = e.target.value.trim(); } })),
      isNew ? null : h('button', { class: 'btn', onclick: async () => { if (await giveToProfile([draft.id])) { saved = true; s.close(); } } }, '👤 In anderes Profil geben / zurückgeben'),
      field('Notizen', h('textarea', { class: 'in', rows: 2, oninput: e => { draft.notes = e.target.value; } }, draft.notes || '')),
      h('div', { class: 'muted small' }, '📍 ' + (isNew ? 'wird auf den Stapel gelegt' : locationLabel(draft))));
    if (s?.body) s.body.scrollTop = scrollTop;
  }

  // Lesefortschritt („Lese gerade“)
  function progressBlock() {
    const pages = +draft.pages || 0, page = Math.max(0, +draft.page || 0);
    if (draft.reading) {
      const pct = pages ? Math.min(100, Math.round(page / pages * 100)) : 0;
      return [
        h('h3', {}, '📖 Lese gerade'),
        h('div', { class: 'muted small' }, 'Seit ' + (draft.readStart ? new Date(draft.readStart + 'T12:00:00').toLocaleDateString('de-DE') : 'heute') + (pages ? ` · ${pages} Seiten` : ' · Seitenzahl oben eintragen für den Balken')),
        pages ? h('div', { class: 'ybar' }, h('span', { class: 'bar' }, h('i', { style: { width: pct + '%' } })), h('span', { class: 'small' }, pct + ' %')) : null,
        field('Aktuelle Seite', h('input', { class: 'in', type: 'number', min: 0, max: pages || 9999, inputmode: 'numeric', value: page || '', onchange: e => { draft.page = Math.max(0, Math.round(+e.target.value || 0)); if (pages && draft.page > pages) draft.page = pages; build(); } })),
        h('div', { class: 'row wrap' },
          h('button', { type: 'button', class: 'btn primary', onclick: () => { draft.read = true; draft.readDate = todayIso(); draft.reading = false; if (pages) draft.page = pages; build(); } }, '✔ Fertig gelesen'),
          h('button', { type: 'button', class: 'btn', onclick: () => { draft.reading = false; build(); } }, '✕ Nicht mehr lesen'))];
    }
    return draft.read ? [] : [h('button', { type: 'button', class: 'btn', onclick: () => { draft.reading = true; draft.readStart = todayIso(); build(); } }, '▶ Ich lese es jetzt')];
  }
  // Zitate
  let qText = '', qPage = '';
  function quotesBlock() {
    const qs = draft.quotes || [];
    return [
      h('h3', {}, '❝ Zitate' + (qs.length ? ` (${qs.length})` : '')),
      ...qs.map(q => h('div', { class: 'quote' },
        h('div', {}, '„' + q.text + '“'),
        h('div', { class: 'row' }, h('span', { class: 'small muted grow' }, [q.page ? 'S. ' + q.page : '', q.date ? new Date(q.date + 'T12:00:00').toLocaleDateString('de-DE') : ''].filter(Boolean).join(' · ')),
          h('button', { type: 'button', class: 'btn small', 'aria-label': 'Zitat kopieren', onclick: async () => { try { await navigator.clipboard.writeText(`„${q.text}“ – ${draft.authors ? draft.authors + ', ' : ''}${draft.title}${q.page ? ', S. ' + q.page : ''}`); toast('Zitat kopiert.'); } catch { toast('Kopieren nicht möglich.'); } } }, '⧉'),
          isNew ? null : h('button', { type: 'button', class: 'btn small', 'aria-label': 'Karte mit Zitat teilen', onclick: () => shareCard(draft, q) }, '🖼'),
          h('button', { type: 'button', class: 'btn small danger', 'aria-label': 'Zitat löschen', onclick: () => { draft.quotes = qs.filter(x => x.id !== q.id); build(); } }, '🗑')))),
      h('textarea', { class: 'in', rows: 3, placeholder: 'Lieblingsstelle eintippen …', oninput: e => { qText = e.target.value; } }, qText),
      h('div', { class: 'row' },
        h('input', { class: 'in', type: 'number', min: 0, inputmode: 'numeric', placeholder: 'Seite', value: qPage, style: { maxWidth: '110px' }, oninput: e => { qPage = e.target.value; } }),
        h('button', { type: 'button', class: 'btn', onclick: () => {
          const t = qText.trim(); if (!t) { toast('Bitte erst den Text des Zitats eintragen.'); return; }
          (draft.quotes ||= []).push({ id: uid(), text: t, page: qPage ? Math.round(+qPage) : 0, date: todayIso() });
          qText = ''; qPage = ''; build();
        } }, '＋ Zitat speichern'))];
  }

  async function save(close, chain) {
    draft.title = (draft.title || '').trim();
    if (!draft.title) { toast('Bitte einen Titel eintragen.'); return; }
    draft.authors = (draft.authors || '').trim();
    draft.heightCm = clamp(draft.heightCm || 20.5, 8, 40);
    draft.widthCm = clamp(draft.widthCm || 13.5, 5, 35);
    draft.thicknessCm = clamp(draft.thicknessCm || 2.5, 0.3, 12);
    if (isDigital(draft)) { draft.shelfId = null; draft.fach = null; delete draft.anchor; }
    draft.genre = canonGenre(draft.genre);
    // Doppelt? (gleiche ISBN wurde schon beim Scannen abgefragt)
    const dup = isNew && findOwnedDup(draft, draft.id);
    const asked = dup && normalizeIsbn(dup.isbn) && normalizeIsbn(dup.isbn) === normalizeIsbn(draft.isbn);
    if (dup && !asked && !(await confirmDlg(`„${dup.title}“ hast du schon: ${whereIs(dup)}. Trotzdem noch einmal anlegen?`, 'Ja, anlegen'))) return;
    const i = S.books.findIndex(b => b.id === draft.id);
    if (i >= 0) S.books[i] = draft; else S.books.push(draft);
    await saveBook(draft);
    saved = true;
    close();
    render();
    toast(isNew ? 'Buch gespeichert (liegt auf dem Stapel).' : 'Gespeichert.');
    const wish = isNew && findWishDup(draft);
    if (wish && await confirmDlg(`„${wish.title}“ steht noch auf dem Wunschzettel. Dort entfernen?`, 'Entfernen')) {
      S.wishes = S.wishes.filter(x => x.id !== wish.id); await removePhoto(wish.id, 'wish'); await saveWishes(); render();
    }
    if (chain) scanFlow();
  }

  const actions = isNew
    ? [
      { label: 'Abbrechen', onclick: c => c(true) },
      { label: 'Speichern', kind: 'primary', onclick: c => save(c, false) },
      ...(opts.chain ? [{ label: 'Speichern + nächstes', kind: 'primary', onclick: c => save(c, true) }] : []),
    ]
    : [
      {
        label: 'Löschen', kind: 'danger', onclick: async c => {
          if (!(await deleteBook(draft.id, draft.title))) return;
          saved = true; c();
        },
      },
      { label: 'Speichern', kind: 'primary', onclick: c => save(c, false) },
    ];

  const s = sheet({
    title: isNew ? 'Neues Buch' : (draft.title || 'Buch'),
    body, wide: true, actions,
    onClose: async () => { if (isNew && !saved) await removeAllPhotos(draft.id); },
  });
  build();
  if (opts.autoLookup && draft.isbn) doLookup();
  window.__book = { draft, build };
}

// ---------------------------------------------------------------- Regale
function viewShelves() {
  const root = h('div', { class: 'view' });
  root.append(h('p', { class: 'muted small' }, 'Lege hier deine Regale mit den Maßen der Fächer an (Innenmaße). Die App zeigt dann pro Fach, wie viel Platz noch frei ist.'));
  S.shelves.forEach((sh, i) => {
    const n = S.books.filter(b => b.shelfId === sh.id).length;
    root.append(h('div', { class: 'card' },
      h('div', { class: 'card-t' }, h('b', {}, sh.name), h('span', { class: 'muted small' }, `${sh.faecher.filter(f => !noFach(f)).length} Fächer${sh.cols > 1 ? ` (${sh.cols} Spalten)` : ''} ${sh.depth ? ` · Tiefe ${fmtCm(sh.depth)} cm` : ''} · ${THEMES[sh.theme] || ''} · ${n} Bücher`)),
      sh.memo ? h('div', { class: 'small' }, '📝 ' + sh.memo) : null,
      h('div', { class: 'muted small' }, sh.faecher.filter(f => !noFach(f)).slice(0, 3).map(f => `${fmtCm(f.w)}×${fmtCm(f.h)} cm`).join(', ') + (sh.faecher.filter(f => !noFach(f)).length > 3 ? ' …' : '')),
      h('div', { class: 'row wrap' },
        h('button', { class: 'btn small', onclick: () => shelfSheet(structuredClone(sh), false) }, 'Bearbeiten'),
        h('button', { class: 'btn small', disabled: i === 0, onclick: () => moveShelf(i, -1) }, '↑'),
        h('button', { class: 'btn small', disabled: i === S.shelves.length - 1, onclick: () => moveShelf(i, 1) }, '↓'))));
  });
  root.append(h('button', { class: 'btn primary big', onclick: openPresetMenu }, '+ Regal hinzufügen'));
  return root;
}

async function moveShelf(i, d) {
  const j = i + d;
  if (j < 0 || j >= S.shelves.length) return;
  [S.shelves[i], S.shelves[j]] = [S.shelves[j], S.shelves[i]];
  S.shelves.forEach((s, k) => { s.pos = k; });
  await db.putMany('shelves', S.shelves);
  render();
}

// Regal-Baukasten: Außenmaße + Reihen/Spalten + Materialstärke -> Innenmaße je Fach
function openBuilder() {
  const v = { b: 80, h: 120, t: 30, rows: 4, cols: 1, mat: 1.8 };
  const out = h('div', { class: 'hint' });
  const inner = () => ({
    w: Math.floor(((v.b - (v.cols + 1) * v.mat) / v.cols) * 2) / 2,
    h: Math.floor(((v.h - (v.rows + 1) * v.mat) / v.rows) * 2) / 2,
  });
  const upd = () => { const i = inner(); out.textContent = i.w > 4 && i.h > 4 ? `Ergibt ${v.rows * v.cols} Fächer mit je ca. ${i.w} × ${i.h} cm (B × H) innen, Tiefe ${v.t} cm.` : 'Maße passen nicht zusammen (Fächer zu klein).'; };
  const fld = (lbl, key, step = 1) => h('label', { class: 'field' }, h('span', { class: 'lbl' }, lbl),
    h('input', { class: 'in', type: 'number', step, min: 0, value: v[key], oninput: e => { v[key] = Math.max(0, num(e.target.value, v[key])); upd(); } }));
  upd();
  const s = sheet({
    title: 'Regal-Baukasten',
    body: h('div', { class: 'bookform' },
      h('div', { class: 'row' }, fld('Breite außen (cm)', 'b', 0.5), fld('Höhe außen (cm)', 'h', 0.5), fld('Tiefe (cm)', 't', 0.5)),
      h('div', { class: 'row' }, fld('Reihen (übereinander)', 'rows'), fld('Spalten (nebeneinander)', 'cols'), fld('Materialstärke (cm)', 'mat', 0.1)),
      out,
      h('div', { class: 'muted small' }, 'Die Brettstärke wird je Fach abgezogen (Seitenwände und Böden). Danach lassen sich die Fächer einzeln anpassen.')),
    actions: [
      { label: 'Abbrechen', onclick: c => c(true) },
      { label: 'Weiter', kind: 'primary', onclick: c => {
        const rows = clamp(Math.round(v.rows) || 1, 1, 14), cols = clamp(Math.round(v.cols) || 1, 1, 6);
        v.rows = rows; v.cols = cols;
        const i = inner();
        if (!(i.w > 4 && i.h > 4)) { toast('Die Maße passen nicht zusammen.'); return; }
        c();
        const d = newShelfFrom({ name: 'Eigenes Regal', theme: 'white', cols, faecher: Array.from({ length: rows * cols }, () => ({ w: i.w, h: i.h })) });
        d.depth = v.t;
        shelfSheet(d, true, `Außen ${v.b} × ${v.h} × ${v.t} cm, Brettstärke ${v.mat} cm – Innenmaße berechnet, bitte nachmessen.`);
      } },
    ],
  });
}

// Eigene Regal-Vorlagen: liegen im Browser-Speicher (localStorage) und gelten daher für alle Profile auf diesem Handy. Nicht im Backup enthalten.
const TPL_KEY = 'br_shelf_tpl';
const loadTpls = () => { try { const l = JSON.parse(localStorage.getItem(TPL_KEY)); return Array.isArray(l) ? l : []; } catch { return []; } };
const saveTpls = l => { try { localStorage.setItem(TPL_KEY, JSON.stringify(l)); return true; } catch { return false; } };

function openPresetMenu() {
  const s = sheet({
    title: 'Regal hinzufügen',
    body: h('div', { class: 'col' },
      h('p', { class: 'muted small' }, 'Wähle eine Vorlage und passe die Maße danach an. Shops wie IKEA oder POCO bieten keine Schnittstelle für Produktdaten – deshalb sind die Maße Vorschläge, bitte nachmessen (Innenmaße zählen).'),
      h('label', { class: 'field' }, h('span', { class: 'lbl' }, 'Link zu einem Regal (z. B. POCO) einfügen'),
        h('input', { class: 'in', id: 'shelf-link', type: 'url', placeholder: 'https://www.poco.de/p/…' })),
      h('button', { class: 'btn primary', onclick: () => {
        const r = shelfFromLink($('#shelf-link').value);
        if (!r) { toast('Im Link stehen keine Maße (z. B. „106x107x33cm“). Bitte eine Vorlage wählen.'); return; }
        s.close(); shelfSheet(newShelfFrom(r.preset), true, r.note);
      } }, 'Regal aus Link erstellen'),
      h('button', { class: 'btn big', onclick: () => { s.close(); openBuilder(); } }, '🔧 Regal-Baukasten (Höhe, Breite, Tiefe, Reihen, Spalten)'),
      loadTpls().length ? h('h3', {}, 'Meine Vorlagen (alle Profile)') : null,
      loadTpls().map((t, i) => h('div', { class: 'row' },
        h('button', { class: 'btn big grow', onclick: () => { s.close(); shelfSheet({ ...newShelfFrom(t), name: t.name, ...(t.depth ? { depth: t.depth } : {}) }, true, 'Eigene Vorlage – Maße bitte kurz prüfen.'); } }, t.name),
        h('button', { class: 'btn small danger', 'aria-label': 'Vorlage löschen', onclick: async () => {
          if (!(await confirmDlg(`Vorlage „${t.name}“ löschen? Bereits angelegte Regale bleiben.`, 'Löschen', true))) return;
          const l = loadTpls(); l.splice(i, 1); saveTpls(l); s.close(); openPresetMenu();
        } }, '🗑'))),
      h('h3', {}, 'Vorlagen'),
      PRESETS.map(p => h('button', { class: 'btn big', onclick: () => { s.close(); shelfSheet(newShelfFrom(p), true, p.note); } }, p.name))),
  });
}

function shelfSheet(draft, isNew, note = '') {
  const dm0 = gridDims(draft);
  draft.colW = dm0.colW; draft.rowH = dm0.rowH;
  let rows = dm0.rows, sel = 0;
  const body = h('div', { class: 'bookform' });
  const cols = () => Math.max(1, draft.cols || 1);

  // Zellen als Tabelle: Fach i liegt in Zeile floor(i/cols), Spalte i%cols; cs/rs = verbundene Spalten/Zeilen, skip = von Nachbar verschluckt
  function resize() {
    const total = rows * cols();
    const first = draft.faecher.find(f => !f.skip) || { w: 38, h: 24 };
    draft.faecher.forEach(f => { delete f.cs; delete f.rs; delete f.skip; });
    while (draft.faecher.length < total) draft.faecher.push({ w: first.w, h: first.h });
    draft.faecher.length = total;
    while (draft.colW.length < cols()) draft.colW.push(draft.colW[draft.colW.length - 1] || 30);
    draft.colW.length = cols();
    while (draft.rowH.length < rows) draft.rowH.push(draft.rowH[draft.rowH.length - 1] || 25);
    draft.rowH.length = rows;
    sel = 0;
  }
  const rc = i => [Math.floor(i / cols()), i % cols()];
  const covered = (i, r0, c0, cs, rs) => { const [r, c] = rc(i); return r >= r0 && r < r0 + rs && c >= c0 && c < c0 + cs; };
  function mergeBy(dc, dr) {
    const f = draft.faecher[sel], [r, c] = rc(sel), cs = f.cs || 1, rs = f.rs || 1;
    const ncs = cs + dc, nrs = rs + dr;
    if (c + ncs > cols() || r + nrs > rows) { toast(dc ? 'Rechts ist kein Feld mehr.' : 'Darunter ist kein Feld mehr.'); return; }
    // betroffene Nachbarfelder müssen einfache Felder sein
    const hit = [];
    draft.faecher.forEach((g, i) => { if (i !== sel && covered(i, r, c, ncs, nrs) && !covered(i, r, c, cs, rs)) hit.push(i); });
    if (hit.some(i => (draft.faecher[i].cs || 1) > 1 || (draft.faecher[i].rs || 1) > 1 || draft.faecher[i].skip)) { toast('Das Nachbarfeld ist schon verbunden – zuerst dort „Trennen“.'); return; }
    hit.forEach(i => { draft.faecher[i].skip = true; delete draft.faecher[i].void; });
    f.cs = ncs; f.rs = nrs; delete f.void;
    build();
  }
  function split() {
    const f = draft.faecher[sel], [r, c] = rc(sel);
    draft.faecher.forEach((g, i) => { if (i !== sel && covered(i, r, c, f.cs || 1, f.rs || 1)) delete g.skip; });
    delete f.cs; delete f.rs; build();
  }
  // Feld-Auswahl: ein angeklicktes verschlucktes Feld gibt es nicht (wird nicht gezeigt)
  function preview() {
    const dm = { colW: draft.colW, rowH: draft.rowH };
    const grid = h('div', { class: 'grid-prev', style: {
      gridTemplateColumns: dm.colW.map(w => `minmax(0, ${Math.max(w, 8)}fr)`).join(' '),
      gridTemplateRows: dm.rowH.map(x => `minmax(40px, ${Math.max(x, 8)}fr)`).join(' '),
    } });
    draft.faecher.forEach((f, i) => {
      if (f.skip) return;
      const [r, c] = rc(i);
      grid.append(h('button', {
        type: 'button', class: 'gp-cell' + (f.void ? ' void' : '') + (f.nb ? ' nb' : '') + (i === sel ? ' sel' : ''),
        style: { gridColumn: `${c + 1} / span ${f.cs || 1}`, gridRow: `${r + 1} / span ${f.rs || 1}` },
        onclick: () => { sel = i; build(); },
      }, h('b', {}, f.void ? '▨' : `Fach ${i + 1}`), f.void ? h('span', { class: 'small' }, 'nicht vorhanden') : f.nb ? h('span', { class: 'small' }, 'nicht für Bücher') : null));
    });
    return grid;
  }
  function build() {
    const f = draft.faecher[sel] || draft.faecher[0];
    const bulk = { w: draft.colW[0] || 38, h: draft.rowH[0] || 24 };
    setChildren(body,
      note ? h('div', { class: 'hint' }, note) : null,
      h('label', { class: 'field' }, h('span', { class: 'lbl' }, 'Name'), h('input', { class: 'in', value: draft.name, oninput: e => { draft.name = e.target.value; } })),
      h('label', { class: 'field' }, h('span', { class: 'lbl' }, 'Optik'),
        h('select', { class: 'in', onchange: e => { draft.theme = e.target.value; } }, Object.entries(THEMES).map(([k, l]) => h('option', { value: k, selected: draft.theme === k }, l)))),
      h('label', { class: 'field' }, h('span', { class: 'lbl' }, 'Notiz zum Regal (optional)'), h('textarea', { class: 'in', rows: 2, placeholder: 'z. B. Standort, Reihenfolge, was hier hin soll …', oninput: e => { draft.memo = e.target.value; } }, draft.memo || '')),
      h('h3', {}, 'Aufbau wie eine Tabelle'),
      h('div', { class: 'muted small' }, 'Lege Zeilen und Spalten fest. Tippe dann ein Feld an: Du kannst es als „Fach, nicht für Bücher“ (bleibt sichtbar, z. B. für Deko) oder „Nicht vorhanden“ (Leerfläche) kennzeichnen, mit dem Nachbarn verbinden (Zwischenwand entfällt) oder wieder trennen. Bücher in ausgegrauten oder verbundenen Feldern kommen beim Speichern auf den Stapel.'),
      h('div', { class: 'row' },
        h('label', { class: 'field' }, h('span', { class: 'lbl' }, 'Zeilen (übereinander)'), h('input', { class: 'in', type: 'number', min: 1, max: 14, value: rows, onchange: e => { rows = clamp(Math.round(num(e.target.value, 1)), 1, 14); resize(); build(); } })),
        h('label', { class: 'field' }, h('span', { class: 'lbl' }, 'Spalten (nebeneinander)'), h('input', { class: 'in', type: 'number', min: 1, max: 8, value: draft.cols, onchange: e => { draft.cols = clamp(Math.round(num(e.target.value, 1)), 1, 8); resize(); build(); } }))),
      preview(),
      h('div', { class: 'gp-tools' },
        ...[['', '▢ Fach für Bücher'], ['nb', '▣ Fach, nicht für Bücher'], ['void', '▨ Nicht vorhanden']].map(([k, l]) =>
          h('button', { type: 'button', class: 'btn small' + ((k ? !!f[k] : !f.void && !f.nb) ? ' primary' : ''), onclick: () => { delete f.void; delete f.nb; if (k) f[k] = true; build(); } }, l)),
        h('button', { type: 'button', class: 'btn small', onclick: () => mergeBy(1, 0) }, '⇥ Mit rechts verbinden'),
        h('button', { type: 'button', class: 'btn small', onclick: () => mergeBy(0, 1) }, '⤓ Mit unten verbinden'),
        (f.cs || 1) > 1 || (f.rs || 1) > 1 ? h('button', { type: 'button', class: 'btn small', onclick: split }, '✂ Trennen') : null),
      h('h3', {}, 'Innenmaße (cm)'),
      h('div', { class: 'muted small' }, 'Breite je Spalte und Höhe je Zeile – verbundene Felder ergeben sich daraus.'),
      h('div', { class: 'row wrap' }, draft.colW.map((w, c) => h('label', { class: 'field' }, h('span', { class: 'lbl' }, `Spalte ${c + 1} Breite`),
        h('input', { class: 'in', type: 'number', step: 0.5, value: w, onchange: e => { draft.colW[c] = clamp(num(e.target.value, w), 5, 300); } })))),
      h('div', { class: 'row wrap' }, draft.rowH.map((x, r) => h('label', { class: 'field' }, h('span', { class: 'lbl' }, `Zeile ${r + 1} Höhe`),
        h('input', { class: 'in', type: 'number', step: 0.5, value: x, onchange: e => { draft.rowH[r] = clamp(num(e.target.value, x), 5, 100); } })))),
      h('button', { type: 'button', class: 'btn small', onclick: () => { draft.colW.fill(bulk.w); draft.rowH.fill(bulk.h); build(); } }, `Alle gleich (wie Spalte 1 / Zeile 1)`));
  }
  const actions = [
    ...(isNew ? [{ label: 'Abbrechen', onclick: c => c(true) }] : [{
      label: 'Löschen', kind: 'danger', onclick: async c => {
        if (S.shelves.length < 2) { toast('Das letzte Regal kann nicht gelöscht werden.'); return; }
        if (!(await confirmDlg(`Regal „${draft.name}“ löschen? Die Bücher darin kommen auf den Stapel.`, 'Löschen', true))) return;
        const moved = S.books.filter(b => b.shelfId === draft.id);
        moved.forEach(b => { b.shelfId = null; b.fach = null; });
        await db.putMany('books', moved);
        S.shelves = S.shelves.filter(s => s.id !== draft.id);
        await db.del('shelves', draft.id);
        if (S.settings.shelfId === draft.id) S.settings.shelfId = S.shelves[0].id;
        await saveSettings();
        c(); render();
      },
    }]),
    {
      label: 'Als Vorlage', onclick: () => {
        const name = (draft.name || '').trim() || 'Regal';
        const cn = cols();
        const faecher = draft.faecher.map((f, i) => {
          const r = Math.floor(i / cn), c = i % cn, o = { ...f };
          o.w = clamp(draft.colW.slice(c, c + (f.cs || 1)).reduce((a, b) => a + b, 0) || f.w, 5, 300);
          o.h = clamp(draft.rowH.slice(r, r + (f.rs || 1)).reduce((a, b) => a + b, 0) || f.h, 5, 100);
          return o;
        });
        const l = loadTpls().filter(t => t.name.toLowerCase() !== name.toLowerCase());
        l.push({ name, theme: draft.theme, cols: draft.cols, faecher, ...(draft.depth ? { depth: draft.depth } : {}) });
        toast(saveTpls(l) ? `Vorlage „${name}“ gespeichert – in allen Profilen unter „Regal hinzufügen“.` : 'Vorlage konnte nicht gespeichert werden.', 4000);
      },
    },
    {
      label: 'Speichern', kind: 'primary', onclick: async c => {
        draft.name = (draft.name || '').trim() || 'Regal';
        const cn = cols();
        draft.faecher.forEach((f, i) => {
          const r = Math.floor(i / cn), c = i % cn;
          f.w = clamp(draft.colW.slice(c, c + (f.cs || 1)).reduce((a, b) => a + b, 0) || f.w, 5, 300);
          f.h = clamp(draft.rowH.slice(r, r + (f.rs || 1)).reduce((a, b) => a + b, 0) || f.h, 5, 100);
        });
        const i = S.shelves.findIndex(s => s.id === draft.id);
        if (i >= 0) S.shelves[i] = draft; else S.shelves.push(draft);
        const moved = S.books.filter(b => b.shelfId === draft.id && (b.fach >= draft.faecher.length || noFach(draft.faecher[b.fach])));
        moved.forEach(b => { b.shelfId = null; b.fach = null; });
        await db.putMany('books', moved);
        await saveShelf(draft);
        if (!S.settings.shelfId) S.settings.shelfId = draft.id;
        await saveSettings();
        c(); render(); toast('Regal gespeichert.');
      },
    },
  ];
  sheet({ title: isNew ? 'Neues Regal' : 'Regal bearbeiten', body, actions, wide: true });
  build();
}

// ---------------------------------------------------------------- Auto-Sortierung
function openAutoSort() {
  if (!S.books.length) { toast('Es sind noch keine Bücher vorhanden.'); return; }
  const genres = [...new Set(S.books.map(b => b.genre || ''))];
  let order = [...S.settings.genreOrder.filter(g => genres.includes(g)), ...genres.filter(g => !S.settings.genreOrder.includes(g)).sort(cmpDe)];
  const shelfIds = new Set(S.shelves.map(s => s.id));
  const opt = { order: S.settings.sortOrder || 'author', newFach: S.settings.newFach !== false };
  const summary = h('div', { class: 'hint' });
  const body = h('div', { class: 'bookform' });

  // Fixierte Fächer (Haken = „perfekt sortiert“) bleiben unberührt; ebenso alle Bücher in abgewählten Regalen
  const locked = new Set(S.settings.autoLock || []);
  const lk = (sh, i) => sh.id + ':' + i;
  const inScope = b => !b.shelfId || (shelfIds.has(b.shelfId) && !locked.has(b.shelfId + ':' + b.fach));
  const skipSet = () => new Set(S.shelves.flatMap(sh => sh.faecher.map((_, i) => lk(sh, i)).filter(k => locked.has(k))));
  const compute = () => autoSort(physBooks().filter(b => !b.flat && inScope(b)), S.shelves, { order: opt.order, genreOrder: order, newFachPerGenre: opt.newFach, mode: 'spine', shelfIds: [...shelfIds], skip: skipSet(), flats: physBooks().filter(b => b.flat && b.shelfId && inScope(b)) });
  const persistLocks = async () => { S.settings.autoLock = [...locked]; await saveSettings(); render(); };
  const fachCount = (sh, i) => physBooks().filter(b => b.shelfId === sh.id && b.fach === i).length;
  function build() {
    const res = compute();
    const placed = res.filter(r => r.shelfId).length, stack = res.length - placed;
    const kept = physBooks().filter(b => !b.flat && b.shelfId && !inScope(b)).length;
    summary.textContent = `Ergebnis: ${placed} Bücher werden verteilt (${stack} davon landen auf dem Stapel${stack ? ' – Platz reicht nicht, Regal hinzufügen oder Fixierung lösen' : ''}). ${kept} Bücher bleiben unverändert stehen.`;
    setChildren(body,
      h('p', { class: 'muted small' }, 'Verteilt die Bücher neu auf die gewählten Regale – nach Genre, dann Autor:in oder Reihe, dann Band. Abgewählte Regale und fixierte Fächer (🔒) werden nicht angefasst: ihre Bücher bleiben stehen und es kommt nichts dazu. Danach kannst du per „Sortieren“ von Hand nachbessern.'),
      h('h3', {}, 'Regale (Haken = wird sortiert)'),
      h('div', { class: 'chips' }, S.shelves.map(sh => chip(sh.name, shelfIds.has(sh.id), () => { if (shelfIds.has(sh.id)) shelfIds.delete(sh.id); else shelfIds.add(sh.id); build(); }))),
      ...S.shelves.filter(sh => shelfIds.has(sh.id)).flatMap(sh => [
        h('h3', {}, 'Fächer in „' + sh.name + '“ – antippen = fixieren'),
        h('div', { class: 'chips' }, sh.faecher.map((f, i) => noFach(f) ? null
          : chip((locked.has(lk(sh, i)) ? '🔒 ' : '') + 'Fach ' + (i + 1) + ' · ' + fachCount(sh, i), locked.has(lk(sh, i)), () => { const k = lk(sh, i); if (locked.has(k)) locked.delete(k); else locked.add(k); persistLocks(); build(); })).filter(Boolean)),
        h('div', { class: 'row' },
          h('button', { class: 'btn small', onclick: () => { sh.faecher.forEach((f, i) => { if (!noFach(f) && fachCount(sh, i)) locked.add(lk(sh, i)); }); persistLocks(); build(); } }, '🔒 Alle belegten fixieren'),
          h('button', { class: 'btn small', onclick: () => { sh.faecher.forEach((_, i) => locked.delete(lk(sh, i))); persistLocks(); build(); } }, '🔓 Alle lösen')),
      ]),
      h('h3', {}, 'Reihenfolge der Genres'),
      h('div', { class: 'col' }, order.map((g, i) => h('div', { class: 'row genre-row' },
        h('span', { class: 'grow' }, g || '(ohne Genre)'),
        h('button', { class: 'btn small', disabled: i === 0, onclick: () => { [order[i - 1], order[i]] = [order[i], order[i - 1]]; build(); } }, '↑'),
        h('button', { class: 'btn small', disabled: i === order.length - 1, onclick: () => { [order[i + 1], order[i]] = [order[i], order[i + 1]]; build(); } }, '↓')))),
      h('h3', {}, 'Sortierung innerhalb des Genres'),
      h('div', { class: 'chips' },
        chip('Autor:in → Reihe → Band', opt.order === 'author', () => { opt.order = 'author'; build(); }),
        chip('Reihe → Band', opt.order === 'series', () => { opt.order = 'series'; build(); })),
      h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: opt.newFach, onchange: e => { opt.newFach = e.target.checked; build(); } }), ' Neues Genre beginnt in einem neuen Fach'),
      summary);
  }
  sheet({
    title: 'Automatisch sortieren', body, floating: true,
    actions: [
      { label: 'Abbrechen', onclick: c => c(true) },
      {
        label: 'Verteilen', kind: 'primary', onclick: async c => {
          if (!shelfIds.size) { toast('Bitte mindestens ein Regal wählen.'); return; }
          if (!(await confirmDlg('Die Bücher in den nicht fixierten Fächern werden neu verteilt. Fortfahren?', 'Verteilen'))) return;
          await applyPlacements(compute());
          S.settings.autoLock = [...locked]; S.settings.genreOrder = order; S.settings.sortOrder = opt.order; S.settings.newFach = opt.newFach;
          await saveSettings();
          S.selected = null; c(); render(); toast('Sortiert.');
        },
      },
    ],
  });
  build();
}

// Bücherliste importieren (ergänzt, ersetzt nichts). Format: {"books":[{isbn,title,authors,series,seriesNo,genre,pages,read}]}
// Vergleichsschlüssel: Titel ohne Untertitel/Satzzeichen + Nachname der ersten Autor:in
const nameKey = b => {
  const n = s => String(s || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
  const t = n(String(b.title || '').split(/[:(]/)[0]);
  if (t.length < 3) return '';
  const a = n(String(b.authors || '').split(/,|;| und | & /)[0]).split(' ').pop();
  return t + '|' + a;
};

function findDuplicateGroups() {
  const parent = S.books.map((_, i) => i);
  const find = i => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  const seen = new Map();
  S.books.forEach((b, i) => {
    for (const k of [normalizeIsbn(b.isbn) ? 'i:' + normalizeIsbn(b.isbn) : '', nameKey(b) ? 'n:' + nameKey(b) : ''].filter(Boolean)) {
      if (seen.has(k)) parent[find(i)] = find(seen.get(k)); else seen.set(k, i);
    }
  });
  const groups = new Map();
  S.books.forEach((b, i) => { const r = find(i); (groups.get(r) || groups.set(r, []).get(r)).push(b); });
  return [...groups.values()].filter(g => g.length > 1);
}

const PHOTO_SIDES = ['spine', 'edge', 'cover', 'back', 'coverOnline'];
function keepScore(b) {
  return (b.shelfId && shelfById(b.shelfId) ? 3 : 0) + ['spine', 'edge', 'cover', 'back'].filter(s => S.photos.has(pkey(b.id, s))).length * 2
    + (b.rating ? 2 : 0) + (b.review ? 2 : 0) + (b.read ? 1 : 0) + (b.notes ? 1 : 0) + (b.lent ? 1 : 0) + (b.isbn ? 1 : 0) + (b.pages ? 1 : 0);
}

async function mergeGroup(g) {
  const sorted = [...g].sort((a, b) => keepScore(b) - keepScore(a) || a.added - b.added);
  const keep = sorted[0];
  for (const d of sorted.slice(1)) {
    for (const f of ['isbn', 'series', 'genre', 'coverUrl', 'previewLink', 'notes', 'review', 'readDate', 'heardDate', 'blurb', 'reader']) if (!keep[f] && d[f]) keep[f] = d[f];
    for (const f of ['seriesNo', 'pages', 'rating']) if (!keep[f] && d[f]) keep[f] = d[f];
    for (const f of ['read', 'heard', 'ebook', 'audio']) if (d[f]) keep[f] = true;
    if (!keep.lent && d.lent) keep.lent = d.lent;
    if (keep.print === false && d.print !== false) keep.print = true;
    if (!keep.shelfId && d.shelfId && shelfById(d.shelfId)) { keep.shelfId = d.shelfId; keep.fach = d.fach; keep.order = d.order; }
    for (const s of PHOTO_SIDES) if (!S.photos.has(pkey(keep.id, s)) && S.photos.has(pkey(d.id, s))) await setPhoto(keep.id, s, S.photos.get(pkey(d.id, s)), 0, 0);
    S.books = S.books.filter(b => b.id !== d.id);
    await db.del('books', d.id);
    await removeAllPhotos(d.id);
  }
  await saveBook(keep);
  // Reihenfolge in den Fächern neu durchzählen
  const changed = [];
  for (const sh of S.shelves) sh.faecher.forEach((_, f) => S.books.filter(b => b.shelfId === sh.id && b.fach === f).sort(byOrder).forEach((b, i) => { if (b.order !== i) { b.order = i; changed.push(b); } }));
  if (changed.length) await db.putMany('books', changed);
  return sorted.length - 1;
}

function openDuplicates() {
  const groups = findDuplicateGroups();
  if (!groups.length) { toast('Keine doppelten Bücher gefunden.'); return; }
  const n = groups.reduce((s, g) => s + g.length - 1, 0);
  const body = h('div', { class: 'col' },
    h('div', { class: 'hint' }, `${groups.length} Bücher sind mehrfach vorhanden (${n} überzählige Einträge). Beim Zusammenführen bleibt der Eintrag mit den meisten Angaben (Regalplatz, Fotos, Bewertung …), fehlende Angaben und Fotos werden übernommen, die übrigen werden entfernt. Mach vorher ein Backup.`),
    groups.map(g => h('div', { class: 'card' }, h('b', {}, g[0].title || '(ohne Titel)'), h('div', { class: 'muted small' }, `${g.length}× · ${g[0].authors || ''}`))));
  sheet({ title: 'Doppelte Bücher', body, actions: [
    { label: 'Abbrechen', onclick: c => c(true) },
    { label: `Alle zusammenführen (${n})`, kind: 'primary', onclick: async c => {
      if (!(await confirmDlg(`${n} doppelte Einträge entfernen?`, 'Zusammenführen', true))) return;
      let removed = 0; for (const g of groups) removed += await mergeGroup(g);
      c(); render(); toast(`${removed} doppelte Einträge entfernt.`);
    } },
  ] });
}

async function importBookList(text) {
  let data;
  try { data = JSON.parse(text); } catch { throw new Error('Keine gültige JSON-Datei.'); }
  const rows = Array.isArray(data) ? data : data.books;
  if (!Array.isArray(rows) || !rows.length) throw new Error('Keine Bücher in der Datei gefunden.');
  const keysOf = b => [normalizeIsbn(b.isbn) ? 'i:' + normalizeIsbn(b.isbn) : '', nameKey(b) ? 'n:' + nameKey(b) : ''].filter(Boolean);
  const key = b => keysOf(b)[0] || '';
  const have = new Set(S.books.flatMap(keysOf));
  let added = 0, skipped = 0, resolved = 0;
  const place = []; // {b, shelf, fach, anchor, i}
  const wantPlace = (b, r, i) => { if (r.shelf && +r.fach > 0) place.push({ b, shelf: String(r.shelf).toLowerCase(), fach: (+r.fach) - 1, anchor: r.anchor, i }); };
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    if (!r.title && !r.isbn) continue;
    if (keysOf(r).some(k => have.has(k))) {
      // schon vorhanden: nur Hörbuch/E-Book-Markierung ergänzen
      const ex = S.books.find(x => keysOf(x).some(k => keysOf(r).includes(k)));
      if (ex) { wantPlace(ex, r, i); if (r.flat && !ex.flat) { ex.flat = true; await saveBook(ex); } }
      if (ex && ((r.audio && !ex.audio) || (r.ebook && !ex.ebook))) { if (r.audio) ex.audio = true; if (r.ebook) ex.ebook = true; if (r.reader && !ex.reader) ex.reader = r.reader; await saveBook(ex); }
      skipped++; continue;
    }
    const b = newBook();
    Object.assign(b, {
      isbn: normalizeIsbn(r.isbn) || '', title: r.title || '', authors: r.authors || '', series: r.series || '',
      seriesNo: +r.seriesNo || 0, genre: canonGenre(r.genre || ''), pages: +r.pages || 0, read: !!r.read, rating: 0, review: '', readDate: '', lent: null, notes: r.notes || '',
      audio: !!r.audio, ebook: !!r.ebook, flat: !!r.flat, print: r.print !== false, reader: r.reader || '',
    });
    if (r.display) b.display = r.display;
    toast(`Importiere ${i + 1} / ${rows.length} …`, 1200);
    let info = null;
    try {
      if (b.isbn) info = await lookupIsbn(b.isbn);
      else if (b.title) { info = await searchBook(b.title, b.authors); if (info?.isbn) { b.isbn = info.isbn; resolved++; } }
      if (info) {
        if (!b.title) b.title = info.title;
        if (!b.authors) b.authors = info.authors;
        if (!b.pages && info.pages) b.pages = info.pages;
        if (info.previewLink) b.previewLink = info.previewLink;
        if (info.coverUrl) b.coverUrl = info.coverUrl;
        if (info.publisher && !b.publisher) b.publisher = info.publisher;
      }
    } catch { /* offline: Buch trotzdem anlegen */ }
    if (b.pages) b.thicknessCm = estThickness(b.pages);
    if (info) applyInfoDims(b, info);
    b.order = S.books.length;
    S.books.push(b);
    keysOf(b).forEach(k => have.add(k));
    await saveBook(b);
    wantPlace(b, r, i);
    added++;
  }
  let placed = 0, noShelf = new Set();
  if (place.length) {
    const find = n => S.shelves.find(x => x.name.toLowerCase().includes(n)) || S.shelves.find(x => n.includes(x.name.toLowerCase()));
    const groups = new Map();
    const seen = new Set();
    place.forEach(p => {
      if (seen.has(p.b.id)) return; seen.add(p.b.id);
      const sh = find(p.shelf);
      if (!sh) { noShelf.add(p.shelf); return; }
      if (p.fach >= sh.faecher.length || noFach(sh.faecher[p.fach])) { noShelf.add(sh.name + ' Fach ' + (p.fach + 1)); return; }
      const k = sh.id + ':' + p.fach;
      if (!groups.has(k)) groups.set(k, { sh, fach: p.fach, list: [] });
      groups.get(k).list.push(p);
    });
    const upd = [];
    groups.forEach(g => {
      g.list.sort((a, c) => a.i - c.i).forEach((p, idx) => {
        upd.push({ id: p.b.id, shelfId: g.sh.id, fach: g.fach, order: idx });
        if (p.anchor === 'r') p.b._anchorR = true;
      });
    });
    // Bücher, die dort vorher standen und nicht Teil der Liste sind, ans Ende
    const moved = new Set(place.map(p => p.b.id)); // alle in dieser Liste platzierten Bücher – auch die, die gerade woanders stehen
    groups.forEach(g => {
      const ids = new Set(g.list.map(p => p.b.id));
      S.books.filter(x => x.shelfId === g.sh.id && x.fach === g.fach && !ids.has(x.id) && !moved.has(x.id)).sort(byOrder)
        .forEach((x, n) => upd.push({ id: x.id, shelfId: g.sh.id, fach: g.fach, order: g.list.length + n }));
    });
    await applyPlacements(upd);
    placed = groups.size ? upd.filter(u => place.some(p => p.b.id === u.id)).length : 0;
    for (const p of place) if (p.b._anchorR) { p.b.anchor = 'r'; delete p.b._anchorR; await saveBook(p.b); }
  }
  render();
  return { added, skipped, resolved, placed, noShelf: [...noShelf] };
}

// Links zu Buchseiten (öffnen im Browser, die App liest dort nichts aus)
function shopLinks(isbn) {
  const i = normalizeIsbn(isbn);
  if (!i) return null;
  const i10 = isbn13to10(i);
  return [
    ['AbeBooks', 'https://www.abebooks.de/servlet/SearchResults?isbn=' + i],
    ['Thalia', thaliaUrl(i)],
    ['Goodreads', 'https://www.goodreads.com/search?q=' + i],
    ['Amazon', i10 ? 'https://www.amazon.de/dp/' + i10 : 'https://www.amazon.de/s?k=' + i],
  ].map(([t, u]) => h('a', { class: 'btn small', href: u, target: '_blank', rel: 'noopener' }, t));
}

// ---------------------------------------------------------------- Wunschzettel
const saveWishes = () => db.put('meta', { key: 'wishes', value: S.wishes });
const wishLinks = w => {
  const q = encodeURIComponent([w.title, w.authors].filter(Boolean).join(' '));
  const isbn = normalizeIsbn(w.isbn);
  return {
    thalia: isbn ? thaliaUrl(isbn) : 'https://www.thalia.de/suche?sq=' + q,
    amazon: isbn ? amazonUrl(isbn) : 'https://www.amazon.de/s?k=' + q,
    amazonRev: isbn ? amazonReviewsUrl(isbn) : 'https://www.amazon.de/s?k=' + q,
    goodreads: 'https://www.goodreads.com/search?q=' + (isbn ? isbn : q),
  };
};

const revLinks = (l, small) => [['⭐ Amazon', l.amazonRev], ['⭐ Thalia', l.thalia], ['⭐ Goodreads', l.goodreads]].map(([t, u]) =>
  h('a', { class: 'btn' + (small ? ' small' : ''), href: u, target: '_blank', rel: 'noopener', onclick: small ? (e => e.stopPropagation()) : null }, t));

async function shrinkImage(file, max = 900) {
  const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' }).catch(() => createImageBitmap(file));
  const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  const blob = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.82));
  return { blob, w: c.width, h: c.height, bmp };
}

async function isbnFromImage(bmp) {
  if (!('BarcodeDetector' in window)) return '';
  try {
    const det = new BarcodeDetector({ formats: ['ean_13', 'ean_8', 'upc_a'] });
    for (const r of await det.detect(bmp)) { const i = normalizeIsbn(r.rawValue); if (i) return i; }
  } catch { /* nicht lesbar */ }
  return '';
}

function newWish() { return { id: uid(), title: '', authors: '', isbn: '', note: '', coverUrl: '', added: Date.now() }; }

function openWishAdd() {
  const s = sheet({
    title: 'Zum Wunschzettel',
    body: h('div', { class: 'col' },
      h('button', { class: 'btn big primary', onclick: async () => {
        s.close();
        if (!scannerSupported()) { toast('Live-Scanner nicht verfügbar – bitte Foto oder Eingabe nutzen.'); return; }
        try { const c = await scanBarcode(); if (c) wishEdit({ ...newWish(), isbn: c }, true, true); } catch (e) { toast('Kamera nicht verfügbar: ' + (e.message || e)); }
      } }, '📷 ISBN scannen'),
      h('button', { class: 'btn big', onclick: async () => {
        s.close();
        const f = await pickFile(true);
        if (!f) return;
        const img = await shrinkImage(f, 1600);
        const isbn = await isbnFromImage(img.bmp);
        const small = await shrinkImage(f, 900);
        const w = newWish();
        await setPhoto(w.id, 'wish', small.blob, small.w, small.h);
        if (isbn) { w.isbn = isbn; toast('ISBN im Foto erkannt: ' + isbn); } else toast('Keine ISBN im Foto erkannt – bitte Titel eintippen (das Foto bleibt als Merkhilfe).', 4500);
        wishEdit(w, true, !!isbn);
      } }, '📸 Titel/ISBN fotografieren'),
      h('button', { class: 'btn big', onclick: () => { s.close(); isbnTextFlow('wish'); } }, '🔢 ISBN aus Buchtext lesen (Foto)'),
      h('button', { class: 'btn big', onclick: () => { s.close(); wishEdit(newWish(), true, false); } }, '✍ Titel oder ISBN eintippen')),
  });
}

// ISBN aus gedrucktem Text (z. B. „Weitere Titel der Reihe“) per Foto lesen
async function isbnTextFlow(mode) {
  if (!(await ocrAllowed())) return;
  const f = await pickFile(true);
  if (!f) return;
  const st = toastKeep('Texterkennung läuft … (beim ersten Mal wird sie geladen, ca. 7 MB)');
  let res;
  try { res = await readIsbnsFromPhoto(f, m => { st.textContent = m; }); } catch (e) { st.remove(); toast('Texterkennung fehlgeschlagen: ' + (e.message || e), 4500); return; }
  st.remove();
  if (!res.isbns.length) {
    const s = sheet({
      title: 'Keine ISBN gefunden',
      body: h('div', { class: 'col' },
        h('p', { class: 'muted small' }, 'Tipp: Nur die Zeile mit der ISBN fotografieren, nah heran, gerade und ohne Schatten. Die Ziffern müssen scharf sein.'),
        h('details', {}, h('summary', {}, 'Erkannten Text anzeigen'), h('pre', { class: 'ocr-text' }, res.text || '(leer)'))),
      actions: [{ label: 'Schließen', onclick: c => c(true) }, { label: 'Nochmal', kind: 'primary', onclick: c => { c(); isbnTextFlow(mode); } }],
    });
    return;
  }
  const picked = new Set(res.isbns);
  const rows = res.isbns.map(i => {
    const dupB = S.books.find(b => b.isbn === i), dupW = S.wishes.find(w => normalizeIsbn(w.isbn) === i);
    return h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: true, onchange: e => { e.target.checked ? picked.add(i) : picked.delete(i); } }),
      ' ' + i + (dupB ? ' (schon im Regal: ' + dupB.title + ')' : dupW ? ' (schon auf dem Wunschzettel)' : ''));
  });
  const s = sheet({
    title: res.isbns.length + ' ISBN gefunden',
    body: h('div', { class: 'col' }, h('p', { class: 'muted small' }, 'Bitte prüfen. Die Texterkennung kann Ziffern verwechseln – falsche ISBNs erkennst du später am Titel.'), ...rows),
    actions: [
      { label: 'Abbrechen', onclick: c => c(true) },
      { label: 'Zum Wunschzettel', kind: mode === 'wish' ? 'primary' : '', onclick: async c => { c(); await addWishIsbns([...picked]); } },
      { label: 'Als Bücher', kind: mode === 'book' ? 'primary' : '', onclick: async c => {
        c(); const r = await importBookList(JSON.stringify({ books: [...picked].map(isbn => ({ isbn })) }));
        toast(`${r.added} Bücher auf den Stapel gelegt, ${r.skipped} schon vorhanden.`, 4500);
      } },
    ],
  });
}

async function addWishIsbns(list) {
  let n = 0;
  for (const isbn of list) {
    if (S.wishes.some(w => normalizeIsbn(w.isbn) === isbn)) continue;
    const w = { ...newWish(), isbn };
    try { const i = await lookupIsbn(isbn); w.title = i.title; w.authors = i.authors; w.coverUrl = i.coverUrl || ''; } catch { /* offline */ }
    S.wishes.unshift(w); n++;
  }
  await saveWishes(); render();
  toast(`${n} Wünsche hinzugefügt.`, 3500);
}

function wishEdit(w, isNew, autoLookup) {
  const d = { ...w };
  const status = h('div', { class: 'muted small' });
  let body;
  const field = (label, ...ctrl) => h('label', { class: 'field' }, h('span', { class: 'lbl' }, label), ...ctrl);
  async function lookup() {
    const isbn = normalizeIsbn(d.isbn);
    if (!isbn) { status.textContent = 'ISBN ungültig.'; return; }
    d.isbn = isbn; status.textContent = 'Suche …';
    const info = await lookupIsbn(isbn);
    status.textContent = info.title ? 'Gefunden über ' + info.source + '.' : 'Keine Daten gefunden (offline?). Titel bitte eintippen.';
    if (!d.title) d.title = info.title;
    if (!d.authors) d.authors = info.authors;
    if (info.coverUrl) d.coverUrl = info.coverUrl;
    build();
  }
  const inp = (key, ph, extra = {}) => h('input', { class: 'in', placeholder: ph, value: d[key] || '', oninput: e => { d[key] = e.target.value; }, ...extra });
  function build() {
    const links = wishLinks(d);
    const dup = normalizeIsbn(d.isbn) && S.books.find(b => b.isbn === normalizeIsbn(d.isbn));
    const photo = photoUrl(d.id, 'wish');
    setChildren(body,
      dup ? h('div', { class: 'banner' }, h('span', {}, `Achtung: „${dup.title}“ steht schon in deiner Sammlung.`)) : null,
      photo ? h('img', { class: 'wish-photo', src: photo }) : (safeUrl(d.coverUrl) ? h('img', { class: 'wish-photo', src: safeUrl(d.coverUrl) }) : null),
      field('Titel', inp('title', 'Titel')),
      field('Autor:in', inp('authors', 'Vorname Nachname')),
      field('ISBN', h('div', { class: 'row' }, inp('isbn', 'ISBN (optional)', { inputmode: 'numeric' }), h('button', { class: 'btn', onclick: lookup }, 'Suchen'))),
      status,
      field('Notiz', h('textarea', { class: 'in', rows: 2, oninput: e => { d.note = e.target.value; } }, d.note || '')),
      h('div', { class: 'row wrap' },
        h('a', { class: 'btn', href: links.thalia, target: '_blank', rel: 'noopener' }, 'Bei Thalia suchen'),
        h('a', { class: 'btn', href: links.amazon, target: '_blank', rel: 'noopener' }, 'Bei Amazon suchen')),
      h('h3', {}, '⭐ Rezensionen lesen'),
      h('div', { class: 'row wrap' }, revLinks(links, false)),
      h('div', { class: 'muted small' }, 'Öffnet die Bewertungen beim Händler. Bei Thalia stehen sie auf der Produktseite des Buches. Mit ISBN landest du direkt beim Buch, sonst in der Suche.'),
      isNew ? null : h('div', { class: 'row wrap' },
        h('button', { class: 'btn', onclick: async () => { await buyWish(d); sh.close(); } }, '✓ Gekauft – ins Regal (Stapel)'),
        h('button', { class: 'btn danger', onclick: async () => {
          if (!(await confirmDlg(`„${d.title || 'Eintrag'}“ vom Wunschzettel löschen?`, 'Löschen', true))) return;
          S.wishes = S.wishes.filter(x => x.id !== d.id); await removePhoto(d.id, 'wish'); await saveWishes(); sh.close(); render();
        } }, 'Löschen')));
  }
  body = h('div', { class: 'bookform' });
  const sh = sheet({
    title: isNew ? 'Neuer Wunsch' : 'Wunsch bearbeiten', body, wide: true,
    onClose: async () => { if (isNew && !S.wishes.find(x => x.id === d.id)) await removePhoto(d.id, 'wish'); },
    actions: [
      { label: 'Abbrechen', onclick: c => c(true) },
      { label: 'Speichern', kind: 'primary', onclick: async c => {
        if (!d.title && !d.isbn) { toast('Bitte Titel oder ISBN angeben.'); return; }
        const own = findOwnedDup(d), onList = isNew && findWishDup(d, d.id);
        if (own && !(await confirmDlg(`„${own.title}“ hast du schon: ${whereIs(own)}. Trotzdem auf den Wunschzettel?`, 'Ja, merken'))) return;
        if (onList && !own && !(await confirmDlg(`„${onList.title}“ steht schon auf dem Wunschzettel. Trotzdem ein zweites Mal eintragen?`, 'Ja, eintragen'))) return;
        const i = S.wishes.findIndex(x => x.id === d.id);
        if (i >= 0) S.wishes[i] = d; else S.wishes.unshift(d);
        await saveWishes(); c(); render();
      } },
    ],
  });
  build();
  if (autoLookup && d.isbn) lookup();
}

async function buyWish(w) {
  const b = newBook();
  Object.assign(b, { title: w.title, authors: w.authors, isbn: normalizeIsbn(w.isbn) || '', coverUrl: w.coverUrl || '', notes: w.note || '' });
  if (b.isbn && (!b.title || !b.authors)) { try { const i = await lookupIsbn(b.isbn); b.title ||= i.title; b.authors ||= i.authors; b.pages = i.pages || 0; if (b.pages) b.thicknessCm = estThickness(b.pages); } catch { /* offline */ } }
  b.order = S.books.length;
  S.books.push(b); await saveBook(b);
  S.wishes = S.wishes.filter(x => x.id !== w.id);
  await removePhoto(w.id, 'wish'); await saveWishes();
  toast('Ins Regal übernommen (liegt auf dem Stapel).'); render();
}

function viewWish() {
  const root = h('div', { class: 'view' });
  root.append(h('button', { class: 'btn big', onclick: openExplore }, '🧭 Erkunden nach Genre'));
  root.append(h('div', { class: 'muted small' }, `${S.wishes.length} Wünsche. Tippe einen Eintrag an, um ihn bei Thalia/Amazon zu suchen oder als gekauft zu markieren.`));
  if (!S.wishes.length) root.append(h('div', { class: 'hint' }, 'Der Wunschzettel ist leer. Tippe auf „+“ und scanne oder fotografiere die ISBN oder tippe den Titel ein.'));
  S.wishes.forEach(w => {
    const links = wishLinks(w);
    const img = photoUrl(w.id, 'wish') || safeUrl(w.coverUrl);
    root.append(h('div', { class: 'card wish', onclick: () => wishEdit(w, false, false) },
      img ? h('img', { class: 'wish-thumb', src: img, alt: '' }) : h('div', { class: 'wish-thumb ph' }, '📖'),
      h('div', { class: 'wish-main' },
        h('b', {}, w.title || '(ohne Titel)'),
        h('div', { class: 'muted small' }, [w.authors, w.isbn].filter(Boolean).join(' · ')),
        h('div', { class: 'row wrap' },
          h('button', { class: 'btn small danger', 'aria-label': 'Entfernen', onclick: async e => {
            e.stopPropagation();
            if (!(await confirmDlg(`„${w.title || 'Eintrag'}“ vom Wunschzettel entfernen?`, 'Entfernen', true))) return;
            S.wishes = S.wishes.filter(x => x.id !== w.id); await removePhoto(w.id, 'wish'); await saveWishes(); render();
          } }, '🗑'),
          h('a', { class: 'btn small', href: links.thalia, target: '_blank', rel: 'noopener', onclick: e => e.stopPropagation() }, 'Thalia'),
          h('a', { class: 'btn small', href: links.amazon, target: '_blank', rel: 'noopener', onclick: e => e.stopPropagation() }, 'Amazon')),
        h('div', { class: 'row wrap' }, revLinks(links, true)))));
  });
  root.append(h('button', { class: 'fab', 'aria-label': 'Wunsch hinzufügen', onclick: openWishAdd }, '+'));
  return root;
}

// ---------------------------------------------------------------- Erkunden nach Genre
const EXPLORE = [
  ['Liebesroman', 'subject:romance'], ['Dark Romance', '"dark romance"'], ['Romantasy', 'romantasy'], ['Fantasy', 'subject:fantasy'],
  ['Thriller', 'subject:thriller'], ['Krimi', 'subject:mystery'], ['Jugendbuch', 'subject:"young adult fiction"'], ['Science Fiction', 'subject:"science fiction"'],
  ['Sport-Romance', '"sports romance"'], ['Horror', 'subject:horror'],
];
function openExplore() {
  const st = { label: S.settings.exploreGenre || '', q: '', lang: S.settings.exploreLang || 'de', start: 0, busy: false };
  const preset = EXPLORE.find(p => p[0] === st.label); if (preset) st.q = preset[1]; else st.label = '';
  const LANG = { de: 'Deutsch', en: 'Englisch', all: 'Alle' };
  const chipsRow = h('div', { class: 'chips' }), langRow = h('div', { class: 'chips' }), grid = h('div', { class: 'xgrid' }), msg = h('div', { class: 'muted small' }), moreBox = h('div', {});
  const custom = h('input', { class: 'in', type: 'search', placeholder: 'Eigenes Genre oder Stichwort, z. B. Enemies to Lovers', onkeydown: e => { if (e.key === 'Enter') go(); } });
  const pick = (label, q) => { st.label = label; st.q = q; S.settings.exploreGenre = EXPLORE.some(p => p[0] === label) ? label : ''; saveSettings(); drawChips(); load(true); };
  const go = () => { const t = custom.value.trim(); if (t) pick(t, t); };
  function drawChips() { setChildren(chipsRow, ...EXPLORE.map(([l, q]) => chip(l, st.label === l, () => { custom.value = ''; pick(l, q); }))); }
  function drawLang() { setChildren(langRow, ...Object.entries(LANG).map(([k, t]) => chip(t, st.lang === k, () => { st.lang = k; S.settings.exploreLang = k; saveSettings(); drawLang(); if (st.q) load(true); }))); }
  const addWish = async r => { S.wishes.unshift({ ...newWish(), title: r.title, authors: r.authors, isbn: r.isbn, coverUrl: r.coverUrl }); await saveWishes(); toast('→ Wunschzettel'); render(); };
  // Cover mit Ersatz: erst die Quelle, dann Open Library per ISBN, zuletzt ein Platzhalter mit Titel
  const coverImg = (r, cls) => {
    const urls = [r.coverUrl, 'https://covers.openlibrary.org/b/isbn/' + r.isbn + '-M.jpg?default=false'].filter(Boolean);
    const ph = () => h('div', { class: cls + ' ph' }, r.title);
    if (!urls.length) return ph();
    const img = h('img', { class: cls, alt: '', loading: 'lazy', src: urls[0] });
    let k = 0;
    img.onerror = () => { k++; if (k < urls.length) img.src = urls[k]; else img.replaceWith(ph()); };
    img.onload = () => { if (img.naturalWidth < 20) img.onerror(); };
    return img;
  };
  const detail = r => {
    const q = encodeURIComponent(r.isbn || r.title), qa = encodeURIComponent(r.title + ' ' + (r.authors || ''));
    const links = [['Quellseite (Google Books)', 'https://books.google.com/books?vid=ISBN' + r.isbn], ['Open Library', 'https://openlibrary.org/isbn/' + r.isbn],
      ['Thalia', 'https://www.thalia.de/suche?sq=' + q], ['Amazon', 'https://www.amazon.de/s?i=stripbooks&k=' + q], ['Goodreads', 'https://www.goodreads.com/search?q=' + qa]];
    const own = findOwnedDup(r), onList = findWishDup(r);
    sheet({
      title: r.title,
      body: h('div', { class: 'col' },
        h('div', { class: 'row' }, coverImg(r, 'xcover big'), h('div', { class: 'col', style: { flex: '1' } }, h('b', {}, r.authors || 'Autor unbekannt'),
          h('div', { class: 'small muted' }, [r.year, r.pages ? r.pages + ' S.' : '', r.lang ? r.lang.toUpperCase() : '', 'ISBN ' + r.isbn].filter(Boolean).join(' · ')),
          own ? h('div', { class: 'small muted' }, '✓ im Bestand: ' + whereIs(own)) : onList ? h('div', { class: 'small muted' }, '✓ steht auf dem Wunschzettel') : null)),
        h('div', { class: 'muted small' }, 'Zum Ansehen im Browser:'),
        h('div', { class: 'chips' }, links.map(([t, u]) => h('a', { class: 'chip', href: u, target: '_blank', rel: 'noopener noreferrer' }, t)))),
      actions: [!own && !onList ? { label: '+ Wunsch', kind: 'primary', onclick: async c => { await addWish(r); drawResults(); c(true); } } : null, { label: 'Schließen', onclick: c => c(true) }].filter(Boolean),
    });
  };
  const card = r => {
    const own = findOwnedDup(r), onList = findWishDup(r);
    const btn = own ? h('div', { class: 'small muted' }, '✓ im Regal') : onList ? h('div', { class: 'small muted' }, '✓ Wunsch')
      : h('button', { class: 'btn small', onclick: async e => { await addWish(r); e.target.replaceWith(h('div', { class: 'small muted' }, '✓ Wunsch')); } }, '+ Wunsch');
    return h('div', { class: 'xcard' },
      h('button', { class: 'xtap', onclick: () => detail(r) }, coverImg(r, 'xcover'), h('div', { class: 'xt' }, r.title), h('div', { class: 'small muted' }, [r.authors, r.year].filter(Boolean).join(' · '))), btn);
  };
  const shown = [];
  const drawResults = () => grid.replaceChildren(...shown.map(card));
  async function load(reset) {
    if (st.busy || !st.q) return;
    st.busy = true;
    if (reset) { st.start = 0; shown.length = 0; grid.replaceChildren(); moreBox.replaceChildren(); }
    msg.textContent = 'Suche …';
    try {
      const { items, more, source } = await exploreBooks(st.q, st.lang, st.start);
      st.start += 20;
      shown.push(...items); grid.append(...items.map(card));
      msg.textContent = shown.length ? `${st.label || 'Treffer'} – neueste zuerst (${source})` : 'Nichts gefunden. Anderes Genre, andere Sprache („Alle“) oder ein eigenes Stichwort probieren.';
      moreBox.replaceChildren(more ? h('button', { class: 'btn', onclick: () => load(false) }, 'Mehr laden') : '');
    } catch (e) { msg.textContent = (/offline|nicht erlaubt/.test(e.message || '') ? 'Kein Internet oder Mobilfunk-Sperre in den Optionen.' : 'Die Buchdatenbanken antworten gerade nicht (' + (e.message || e) + '). Später noch einmal versuchen.'); }
    st.busy = false;
  }
  drawChips(); drawLang();
  sheet({
    title: '🧭 Erkunden', wide: true,
    body: h('div', { class: 'col' }, chipsRow, h('div', { class: 'row' }, custom, h('button', { class: 'btn', onclick: go }, 'Suchen')),
      h('div', { class: 'muted small' }, 'Sprache:'), langRow, msg, grid, moreBox,
      h('div', { class: 'muted small' }, 'Die Treffer kommen aus Google Books, bei Tageslimit (HTTP 429) aus Open Library, und sind nicht immer sauber nach Genre sortiert. Bei „+ Wunsch“ landet das Buch auf dem Wunschzettel.')),
    actions: [{ label: 'Schließen', onclick: c => c(true) }],
  });
  if (st.q) load(true); else msg.textContent = 'Wähle oben ein Genre oder gib ein eigenes Stichwort ein.';
}

// ---------------------------------------------------------------- Backup / Mehr
async function buildBackupBlob() {
  const photos = await db.all('photos');
  const parts = [`{"version":1,"app":"buecherregal","exportedAt":${Date.now()},"settings":${JSON.stringify(S.settings)},"templates":${JSON.stringify(loadTpls())},"shelves":${JSON.stringify(S.shelves)},"books":${JSON.stringify(S.books)},"wishes":${JSON.stringify(S.wishes)},"photos":[`];
  let first = true;
  for (const p of photos) {
    const data = await blobToDataURL(p.blob);
    parts.push((first ? '' : ',') + JSON.stringify({ key: p.key, bookId: p.bookId, side: p.side, w: p.w, h: p.h, data }));
    first = false;
  }
  parts.push(']}');
  return new Blob(parts, { type: 'application/json' });
}

// Backup mit allen Profilen (Format 2): Profilname, Regale, Bücher, Fotos, Wunschzettel, Einstellungen + eigene Regal-Vorlagen
async function buildBackupBlobAll() {
  const parts = [`{"version":2,"app":"buecherregal","exportedAt":${Date.now()},"templates":${JSON.stringify(loadTpls())},"profiles":[`];
  const list = profiles(), dbs = [];
  for (let i = 0; i < list.length; i++) {
    const d = await readProfileDb(list[i].db);
    dbs.push({ db: list[i].db, settings: d.settings });
    parts.push((i ? ',' : '') + `{"id":${JSON.stringify(list[i].id)},"name":${JSON.stringify(list[i].name)},"settings":${JSON.stringify(d.settings)},"shelves":${JSON.stringify(d.shelves)},"books":${JSON.stringify(d.books)},"wishes":${JSON.stringify(d.wishes)},"photos":[`);
    let first = true;
    for (const ph of d.photos) {
      parts.push((first ? '' : ',') + JSON.stringify({ key: ph.key, bookId: ph.bookId, side: ph.side, w: ph.w, h: ph.h, data: await blobToDataURL(ph.blob) }));
      first = false;
    }
    parts.push(']}');
  }
  parts.push(']}');
  const blob = new Blob(parts, { type: 'application/json' });
  blob.profileDbs = dbs;
  return blob;
}

function askBackupScope() {
  const list = profiles();
  if (list.length < 2) return Promise.resolve('active');
  return new Promise(res => {
    let done = false; const fin = v => { if (!done) { done = true; res(v); } };
    sheet({
      title: 'Backup umfasst',
      body: h('p', {}, `Es gibt ${list.length} Profile (${list.map(p => p.name).join(', ')}). Ein Backup mit allen Profilen enthält Bücher, Regale, Fotos und Wunschzettel jedes Profils sowie deine eigenen Regal-Vorlagen und lässt sich auf einem anderen Gerät in einem Schritt wiederherstellen.`),
      actions: [
        { label: 'Abbrechen', onclick: c => { fin(null); c(); } },
        { label: `Nur „${activeProfile().name}“`, onclick: c => { fin('active'); c(); } },
        { label: `Alle Profile (${list.length})`, kind: 'primary', onclick: c => { fin('all'); c(); } },
      ],
      onClose: () => fin(null),
    });
  });
}

async function exportBackup(share = false) {
  const scope = await askBackupScope();
  if (!scope) return;
  toast('Backup wird erstellt …');
  const blob = scope === 'all' ? await buildBackupBlobAll() : await buildBackupBlob();
  const d = new Date().toISOString().slice(0, 10);
  const file = new File([blob], `buecherregal-backup-${d}.json`, { type: 'application/json' });
  let shared = false;
  if (share && navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file], title: 'CLYDS Bücherregal Backup' }); shared = true; } catch (e) { if (e.name === 'AbortError') return; }
  }
  if (!shared) {
    const burl = URL.createObjectURL(blob);
    const a = h('a', { href: burl, download: file.name });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(burl), 10000);
  }
  S.settings.lastBackup = Date.now();
  await saveSettings();
  if (scope === 'all') for (const x of blob.profileDbs || []) if (x.db !== activeProfile().db) { try { await setMetaIn(x.db, 'settings', { ...x.settings, lastBackup: Date.now() }); } catch { /* egal */ } }
  toast(shared ? 'Backup geteilt.' : 'Backup gespeichert (Ordner „Downloads“).');
  if (S.settings.view === 'more') render();
}

function mergeTpls(list) {
  if (!Array.isArray(list) || !list.length) return;
  const l = loadTpls();
  for (const t of list) if (t && t.name && Array.isArray(t.faecher)) { const i = l.findIndex(x => x.name.toLowerCase() === t.name.toLowerCase()); if (i >= 0) l[i] = t; else l.push(t); }
  saveTpls(l);
}

// Backup mit mehreren Profilen (Format 2) auswählen und wiederherstellen
function openRestoreAll(j) {
  const pick = j.profiles.map(p => {
    const hit = profiles().find(x => x.id === p.id) || profiles().find(x => x.name.trim().toLowerCase() === String(p.name).trim().toLowerCase());
    return { p, hit, on: true };
  });
  let tpl = Array.isArray(j.templates) && j.templates.length > 0;
  const nTpl = (j.templates || []).length;
  const body = h('div', { class: 'col' });
  const draw = () => setChildren(body,
    h('div', { class: 'hint' }, 'Gewählte Profile werden komplett ERSETZT (Bücher, Regale, Fotos, Wunschzettel). Fehlende Profile werden neu angelegt. Nicht gewählte Profile bleiben unverändert.'),
    pick.map(x => h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: x.on, onchange: e => { x.on = e.target.checked; } }),
      h('span', {}, ` ${x.p.name} · ${x.p.books.length} Bücher, ${x.p.shelves.length} Regale – ${x.hit ? 'ersetzt vorhandenes Profil „' + x.hit.name + '“' : 'wird neu angelegt'}`))),
    nTpl ? h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: tpl, onchange: e => { tpl = e.target.checked; } }), h('span', {}, ` ${nTpl} eigene Regal-Vorlagen übernehmen`)) : null);
  draw();
  sheet({ title: 'Backup einspielen', body, actions: [
    { label: 'Abbrechen', onclick: c => c(true) },
    { label: 'Wiederherstellen', kind: 'primary', onclick: async c => {
      const sel = pick.filter(x => x.on);
      if (!sel.length && !tpl) { toast('Nichts ausgewählt.'); return; }
      if (sel.length && !(await confirmDlg(`${sel.length} Profil(e) ersetzen? Die bisherigen Daten dieser Profile gehen verloren.`, 'Ersetzen', true))) return;
      try {
        for (const x of sel) vetBackup(x.p.books, x.p.shelves, x.p.wishes);
        for (const x of sel) {
          const target = x.hit || (() => { const id = addProfile(x.p.name); return profiles().find(q => q.id === id); })();
          const photos = [];
          for (const ph of x.p.photos || []) photos.push({ key: ph.key, bookId: ph.bookId, side: ph.side, w: ph.w, h: ph.h, blob: await dataURLToBlob(ph.data) });
          const shelves = [...x.p.shelves].sort((a, b) => (a.pos || 0) - (b.pos || 0));
          const settings = { ...(x.p.settings || {}), view: 'regal' };
          if (!shelves.some(s => s.id === settings.shelfId) && settings.shelfId !== 'all') settings.shelfId = shelves[0]?.id || null;
          await writeProfileDb(target.db, { books: x.p.books, shelves, photos, settings, wishes: Array.isArray(x.p.wishes) ? x.p.wishes : [] });
        }
        if (tpl) mergeTpls(j.templates);
      } catch (e) { toast('Wiederherstellen fehlgeschlagen: ' + e.message, 5000); return; }
      c(); toast('Wiederhergestellt – App lädt neu …', 4000); setTimeout(() => location.reload(), 900);
    } },
  ] });
}

// Sicherung prüfen und Fremd-URLs entschärfen, BEVOR etwas gelöscht wird
function vetBackup(books, shelves, wishes) {
  const ok = o => o && typeof o === 'object' && typeof o.id === 'string' && o.id;
  if (!books.every(ok) || !shelves.every(ok)) throw new Error('Die Sicherung ist beschädigt (Einträge ohne Kennung).');
  books.forEach(b => { b.coverUrl = safeUrl(b.coverUrl); b.previewLink = safeUrl(b.previewLink); });
  (Array.isArray(wishes) ? wishes : []).forEach(w => { if (w && typeof w === 'object') w.coverUrl = safeUrl(w.coverUrl); });
}
async function importBackupText(text) {
  const j = JSON.parse(text);
  if (j.app !== 'buecherregal' || !Array.isArray(j.books) || !Array.isArray(j.shelves)) throw new Error('Das ist keine Bücherregal-Sicherung.');
  vetBackup(j.books, j.shelves, j.wishes);
  const photos = [];
  for (const p of j.photos || []) photos.push({ key: p.key, bookId: p.bookId, side: p.side, w: p.w, h: p.h, blob: await dataURLToBlob(p.data) });
  await Promise.all(['books', 'shelves', 'photos'].map(s => db.clear(s)));
  await db.putMany('shelves', j.shelves);
  await db.putMany('books', j.books);
  await db.putMany('photos', photos);
  S.urls.forEach(u => URL.revokeObjectURL(u));
  S.urls.clear();
  S.photos = new Map(photos.map(p => [p.key, p.blob]));
  S.books = j.books;
  S.wishes = Array.isArray(j.wishes) ? j.wishes : [];
  await saveWishes();
  mergeTpls(j.templates);
  S.shelves = j.shelves.sort((a, b) => (a.pos || 0) - (b.pos || 0));
  S.settings = { ...S.settings, ...(j.settings || {}), view: 'regal' };
  if (!shelfById(S.settings.shelfId) && S.settings.shelfId !== 'all') S.settings.shelfId = S.shelves[0]?.id;
  await saveSettings();
  render();
}

// Lesejournal: Bücher, die ich gelesen habe, die aber nicht (mehr) im Bestand sind (geliehen, zurückgegeben, von Hand eingetragen)
// Aufklappbare Liste aller gelesenen/gehörten Bücher mit Datum (Bestand + Lesejournal)
function readListBlock() {
  const fmt = d => d ? new Date(d + 'T12:00:00').toLocaleDateString('de-DE') : 'Datum unbekannt';
  const bookDates = b => b.read && b.heard ? `gelesen ${fmt(b.readDate)} · gehört ${fmt(b.heardDate)}` : b.heard ? `gehört ${fmt(b.heardDate)}` : fmt(b.readDate);
  const items = [
    ...S.books.filter(inStat).map(b => ({ title: b.title, authors: firstAuthor(b), date: statDate(b), id: b.id, txt: bookDates(b), icon: b.read && b.heard ? '📖🎧' : b.heard ? '🎧' : '📖' })),
    ...(S.settings.readLog || []).filter(logIn).map(e => ({ title: e.title, authors: e.authors, date: e.date || '', txt: (e.kind === 'heard' ? 'gehört ' : '') + fmt(e.date), icon: e.kind === 'both' ? '📖🎧' : e.kind === 'heard' ? '🎧' : '📖', log: true })),
  ].sort((a, b) => !a.date - !b.date || (b.date || '').localeCompare(a.date || '') || cmpDe(a.title, b.title));
  if (!items.length) return null;
  return h('div', { class: 'col', style: { marginTop: '8px' } },
    h('button', { class: 'btn small', onclick: () => { S.readListOpen = !S.readListOpen; render(); } }, (S.readListOpen ? '▾ ' : '▸ ') + `Liste ${S.readListOpen ? 'verbergen' : 'anzeigen'} (${items.length})`),
    S.readListOpen ? items.map(x => h(x.id ? 'button' : 'div', { class: x.id ? 'brow' : 'row', ...(x.id ? { onclick: () => openBook(x.id) } : {}) },
      h('div', { class: 'brow-t' }, h('div', { class: 'brow-title' }, x.icon + ' ' + x.title), h('div', { class: 'small muted' }, [x.txt, x.authors, x.log ? 'aus „Außerdem gelesen“' : ''].filter(Boolean).join(' · '))))) : null);
}

function journalBlock() {
  const log = [...(S.settings.readLog || [])].sort((a, b) => (b.date || '').localeCompare(a.date || '') || cmpDe(a.title, b.title));
  const total = S.books.filter(consumed).length + log.length;
  const fmt = d => d ? new Date(d + 'T12:00:00').toLocaleDateString('de-DE') : 'Datum unbekannt';
  return h('div', { class: 'col', style: { marginTop: '10px' } },
    h('h3', {}, '📖 Außerdem gelesen'),
    h('div', { class: 'muted small' }, `Bücher, die nicht (mehr) bei dir stehen – z. B. geliehen oder zurückgegeben. Jemals gelesen oder gehört insgesamt: ${total} (Bestand + diese Liste).`),
    log.length ? h('button', { class: 'btn small', onclick: () => { S.journalOpen = !S.journalOpen; render(); } }, (S.journalOpen ? '▾ ' : '▸ ') + `Einträge ${S.journalOpen ? 'verbergen' : 'anzeigen'} (${log.length})`) : null,
    S.journalOpen ? log.map(e => h('div', { class: 'row wrap' },
      h('div', { style: { flex: '1' } }, h('b', {}, e.title), h('div', { class: 'small muted' }, [KIND[e.kind || 'read'], e.authors, fmt(e.date)].filter(Boolean).join(' · '))),
      h('button', { class: 'btn small', onclick: () => journalSheet(e) }, '✎'),
      h('button', { class: 'btn small danger', 'aria-label': 'Eintrag löschen', onclick: async () => {
        if (!(await confirmDlg(`„${e.title}“ aus der Liste entfernen?`, 'Entfernen', true))) return;
        S.settings.readLog = (S.settings.readLog || []).filter(x => x.id !== e.id); await saveSettings(); render();
      } }, '🗑'))) : null,
    h('button', { class: 'btn', onclick: () => journalSheet(null) }, '+ Gelesenes Buch eintragen'));
}
function journalSheet(entry) {
  const d = { title: entry?.title || '', authors: entry?.authors || '', date: entry ? entry.date || '' : todayIso(), kind: entry?.kind || 'read' };
  const body = h('div', { class: 'col' },
    h('label', { class: 'field' }, h('span', { class: 'lbl' }, 'Titel'), h('input', { class: 'in', value: d.title, placeholder: 'Titel', oninput: e => { d.title = e.target.value; } })),
    h('label', { class: 'field' }, h('span', { class: 'lbl' }, 'Autor:in (optional)'), h('input', { class: 'in', value: d.authors, oninput: e => { d.authors = e.target.value; } })),
    h('div', { class: 'chips' }, Object.entries(KIND).map(([k, t]) => h('button', { type: 'button', class: 'chip' + (d.kind === k ? ' on' : ''), onclick: e => { d.kind = k; [...e.target.parentNode.children].forEach(c => c.classList.toggle('on', c === e.target)); } }, t))),
    h('label', { class: 'field' }, h('span', { class: 'lbl' }, 'Fertig gelesen/gehört am'), h('input', { class: 'in', type: 'date', value: d.date, onchange: e => { d.date = e.target.value; } })));
  sheet({ title: entry ? 'Eintrag ändern' : 'Gelesenes Buch eintragen', body, actions: [
    { label: 'Abbrechen', onclick: c => c(true) },
    { label: 'Speichern', kind: 'primary', onclick: async c => {
      const title = d.title.trim();
      if (!title) { toast('Bitte einen Titel eintragen.'); return; }
      const log = S.settings.readLog || (S.settings.readLog = []);
      if (entry) Object.assign(log.find(x => x.id === entry.id) || {}, { title, authors: d.authors.trim(), date: d.date, kind: d.kind });
      else log.push({ id: uid(), title, authors: d.authors.trim(), date: d.date, kind: d.kind });
      await saveSettings(); c(); render();
    } },
  ] });
}

// Jahresstatistik: gelesen pro Jahr, Seiten, Durchschnitt, Lieblinge
function statsCard() {
  const read = S.books.filter(inStat);
  const card = h('div', { class: 'card' }, h('h3', {}, '📊 Lesestatistik'));
  if (S.books.some(b => b.heard) || (S.settings.readLog || []).some(e => e.kind && e.kind !== 'read')) {
    const nR = S.books.filter(b => b.read).length, nH = S.books.filter(b => b.heard).length, nB = S.books.filter(b => b.read && b.heard).length;
    card.append(h('div', { class: 'chips' }, [['all', 'Alles'], ['read', '📖 Gelesen'], ['heard', '🎧 Gehört']].map(([k, t]) => h('button', { type: 'button', class: 'chip' + (statMode() === k ? ' on' : ''), onclick: async () => { S.settings.statMode = k; await saveSettings(); render(); } }, t))),
      h('div', { class: 'muted small' }, `📖 ${nR} gelesen · 🎧 ${nH} gehört · davon ${nB} beides · ${S.books.filter(consumed).length} verschiedene Bücher`));
  }
  {
    const y = String(new Date().getFullYear());
    const done = S.books.filter(b => inStat(b) && statDate(b).startsWith(y)).length;
    const goal = S.settings.goal || 0;
    card.append(h('div', { class: 'row' },
      h('label', { class: 'field' }, h('span', { class: 'lbl' }, `Leseziel ${y} (Bücher)`),
        h('input', { class: 'in', type: 'number', min: 0, max: 999, value: goal || '', placeholder: 'z. B. 24', onchange: async e => { S.settings.goal = Math.max(0, Math.round(num(e.target.value, 0))); await saveSettings(); render(); } }))),
      ...(goal ? [h('div', { class: 'ybar' }, h('span', { class: 'bar' }, h('i', { style: { width: Math.min(100, done / goal * 100) + '%' } })), h('span', { class: 'small' }, `${done} / ${goal}${done >= goal ? ' 🎉' : ''}`))] : []));
    // Plan-Hinweis: wie viele Bücher bis heute nötig wären
    if (goal && done < goal) {
      const now = new Date(), dayOfYear = Math.floor((now - new Date(now.getFullYear(), 0, 0)) / 864e5);
      const plan = goal * dayOfYear / 365, diff = Math.round((done - plan) * 10) / 10;
      card.append(h('div', { class: 'small ' + (diff >= 0 ? '' : 'muted') }, diff >= 0 ? `Du liegst ${diff === 0 ? 'genau im' : Math.abs(diff).toLocaleString('de-DE') + ' Bücher vor dem'} Plan.` : `Du liegst ${Math.abs(diff).toLocaleString('de-DE')} Bücher hinter dem Plan (bis heute wären ${plan.toFixed(1).replace('.', ',')} nötig).`));
    }
    // Monats- und Wochenziel
    const now = new Date(), ym = todayIso().slice(0, 7);
    const mon = new Date(now); mon.setDate(now.getDate() - ((now.getDay() + 6) % 7)); mon.setHours(0, 0, 0, 0);
    const monIso = new Date(mon.getTime() - mon.getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
    const inMonth = S.books.filter(b => inStat(b) && statDate(b).startsWith(ym)).length;
    const inWeek = S.books.filter(b => inStat(b) && statDate(b) >= monIso && statDate(b) <= todayIso()).length;
    const gm = S.settings.goalMonth || 0, gw = S.settings.goalWeek || 0;
    const gIn = (k, label, val) => h('label', { class: 'field' }, h('span', { class: 'lbl' }, label), h('input', { class: 'in', type: 'number', min: 0, max: 99, value: val || '', placeholder: '–', onchange: async e => { S.settings[k] = Math.max(0, Math.round(num(e.target.value, 0))); await saveSettings(); render(); } }));
    const gBar = (n, g) => h('div', { class: 'ybar' }, h('span', { class: 'bar' }, h('i', { style: { width: Math.min(100, n / g * 100) + '%' } })), h('span', { class: 'small' }, `${n} / ${g}${n >= g ? ' 🎉' : ''}`));
    card.append(h('div', { class: 'row' }, gIn('goalMonth', 'Monatsziel (Bücher)', gm), gIn('goalWeek', 'Wochenziel (Bücher)', gw)),
      gm ? gBar(inMonth, gm) : null, gw ? gBar(inWeek, gw) : null);
  }
  if (!read.length) { card.append(h('div', { class: 'muted small' }, 'Sobald Bücher als „Gelesen“ oder „Gehört“ markiert sind, erscheint hier deine Statistik.'), readListBlock(), journalBlock()); return card; }
  const byYear = new Map();
  for (const b of read) {
    const y = statDate(b) ? statDate(b).slice(0, 4) : 'ohne Datum';
    const e = byYear.get(y) || { n: 0, pages: 0 };
    e.n++; e.pages += b.pages || 0; byYear.set(y, e);
  }
  const years = [...byYear.entries()].sort((a, b) => b[0].localeCompare(a[0]));
  const max = Math.max(...years.map(([, e]) => e.n));
  const rated = read.filter(b => b.rating);
  const avg = rated.length ? rated.reduce((s, b) => s + b.rating, 0) / rated.length : 0;
  const gc = new Map(); read.forEach(b => { const g = canonGenre(b.genre) || 'Sonstiges'; gc.set(g, (gc.get(g) || 0) + 1); });
  const topG = [...gc.entries()].sort((a, b) => b[1] - a[1])[0];
  const best = [...rated].sort((a, b) => b.rating - a.rating).slice(0, 3);
  card.append(
    h('div', { class: 'muted small' }, `${read.length} Bücher ${statMode() === 'heard' ? 'gehört' : statMode() === 'read' ? 'gelesen' : 'gelesen oder gehört'}${ownBooks().length ? ` (davon ${read.filter(b => !b.keptFor).length} von ${ownBooks().length} eigenen Büchern = ${Math.round(read.filter(b => !b.keptFor).length / ownBooks().length * 100)} %)` : ''}, ${read.reduce((s, b) => s + (b.pages || 0), 0).toLocaleString('de-DE')} Seiten`),
    ...years.map(([y, e]) => h('div', { class: 'ybar' },
      h('span', { class: 'y' }, y),
      h('span', { class: 'bar' }, h('i', { style: { width: Math.max(6, e.n / max * 100) + '%' } })),
      h('span', { class: 'small' }, `${e.n} · ${e.pages.toLocaleString('de-DE')} S.`))),
    rated.length ? h('div', { class: 'small' }, `Ø Bewertung: ${avg.toFixed(1).replace('.', ',')} ★ (${rated.length} bewertet)`) : null,
    topG ? h('div', { class: 'small' }, `Meistgelesenes Genre: ${topG[0]} (${topG[1]})`) : null,
    best.length ? h('div', { class: 'small' }, 'Beste: ' + best.map(b => `${b.title} ${stars(b.rating)}`).join(' · ')) : null,
    statsDetail(read), readListBlock(), journalBlock());
  return card;
}

// Erweiterte Statistik: Seiten, Monate, Genres, Autor:innen (einklappbar, pro Jahr)
function statsDetail(read) {
  const yearsAll = [...new Set(read.map(b => statDate(b).slice(0, 4)).filter(Boolean))].sort().reverse();
  const yr = S.statYear && (S.statYear === 'all' || yearsAll.includes(S.statYear)) ? S.statYear : (yearsAll[0] || 'all');
  const sub = yr === 'all' ? read : read.filter(b => statDate(b).startsWith(yr));
  const toggle = h('button', { class: 'btn small', onclick: () => { S.statsDetailOpen = !S.statsDetailOpen; render(); } }, (S.statsDetailOpen ? '▾ ' : '▸ ') + 'Mehr Statistik (Seiten, Monate, Genres, Autor:innen)');
  if (!S.statsDetailOpen) return h('div', { class: 'col', style: { marginTop: '8px' } }, toggle);
  const pages = sub.reduce((a, b) => a + (+b.pages || 0), 0), withP = sub.filter(b => +b.pages);
  const longest = [...withP].sort((a, b) => b.pages - a.pages)[0];
  const bar = (label, n, max, extra) => h('div', { class: 'ybar' }, h('span', { class: 'y', style: { width: '110px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, label), h('span', { class: 'bar' }, h('i', { style: { width: Math.max(4, n / max * 100) + '%' } })), h('span', { class: 'small' }, extra || n));
  const top = (keyFn, k) => { const m = new Map(); sub.forEach(b => { const x = keyFn(b); if (x) m.set(x, (m.get(x) || 0) + 1); }); return [...m.entries()].sort((a, b) => b[1] - a[1] || cmpDe(a[0], b[0])).slice(0, k); };
  const tg = top(b => canonGenre(b.genre) || 'Sonstiges', 6), ta = top(b => firstAuthor(b), 5);
  const mon = Array(12).fill(0);
  if (yr !== 'all') sub.forEach(b => { const m = +statDate(b).slice(5, 7); if (m >= 1 && m <= 12) mon[m - 1]++; });
  const mmax = Math.max(1, ...mon), MN = ['Jan', 'Feb', 'Mär', 'Apr', 'Mai', 'Jun', 'Jul', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez'];
  return h('div', { class: 'col', style: { marginTop: '8px' } }, toggle,
    h('div', { class: 'chips' }, [...yearsAll, 'all'].map(y => chip(y === 'all' ? 'Gesamt' : y, yr === y, () => { S.statYear = y; render(); }))),
    h('div', { class: 'small' }, `${sub.length} Bücher · ${pages.toLocaleString('de-DE')} Seiten` + (withP.length ? ` · Ø ${Math.round(pages / withP.length)} Seiten pro Buch` : '')),
    longest ? h('div', { class: 'small muted' }, `Dickstes Buch: ${longest.title} (${longest.pages} S.)`) : null,
    yr !== 'all' ? h('div', {}, h('h4', {}, 'Pro Monat ' + yr), ...mon.map((n, i) => bar(MN[i], n, mmax))) : null,
    yr !== 'all' ? h('div', {}, h('h4', {}, 'Lesejahr ' + yr), ...MN.map((m, i) => {
      const bs = sub.filter(b => +statDate(b).slice(5, 7) === i + 1).sort((a, b) => statDate(a).localeCompare(statDate(b)));
      if (!bs.length) return null;
      return h('div', { class: 'ymonth' }, h('div', { class: 'small muted' }, `${m} · ${bs.length}`),
        h('div', { class: 'ycovers' }, bs.map(b => { const url = photoUrl(b.id, 'cover') || coverFallback(b); return h('button', { class: 'ycover', title: b.title, 'aria-label': b.title, onclick: () => openBook(b.id), style: { background: defaultColor(b) } }, url ? h('img', { src: url, alt: '', loading: 'lazy' }) : h('span', { class: 'yct' }, b.title)); })));
    })) : null,
    tg.length ? h('div', {}, h('h4', {}, 'Meistgelesene Genres'), ...tg.map(([g, n]) => bar(g, n, tg[0][1]))) : null,
    ta.length ? h('div', {}, h('h4', {}, 'Meistgelesene Autor:innen'), ...ta.map(([a, n]) => bar(a, n, ta[0][1]))) : null);
}


// Genres verwalten: umbenennen, zusammenlegen, entfernen
function genreCard() {
  const e = genreSpellings();
  const n = [...e.values()].reduce((a, m) => a + [...m.values()].reduce((x, y) => x + y, 0), 0);
  return h('div', { class: 'card' }, h('h3', {}, '🏷️ Genres'),
    h('div', { class: 'muted small' }, `${e.size} Genres an ${n} Büchern. Umbenennen, zusammenlegen oder entfernen wirkt auf alle Bücher dieses Profils.`),
    h('button', { class: 'btn', onclick: openGenres }, 'Genres verwalten'));
}

function openGenres() {
  const body = h('div', { class: 'col' });
  const s = sheet({ title: 'Genres', body });
  const draw = () => {
    const list = [...genreSpellings().values()].map(m => ({ name: [...m.entries()].sort((a, b) => b[1] - a[1])[0][0], n: [...m.values()].reduce((a, b) => a + b, 0) })).sort((a, b) => cmpDe(a.name, b.name));
    const none = S.books.filter(b => !b.genre).length;
    setChildren(body,
      h('div', { class: 'hint' }, 'Tippe ein Genre an, um es umzubenennen. Gibst du den Namen eines anderen Genres ein, werden beide zusammengelegt. Leer lassen entfernt das Genre.'),
      list.length ? list.map(g => h('button', { class: 'brow', onclick: () => renameGenre(g.name, draw) }, h('div', { class: 'brow-t' }, h('div', { class: 'brow-title' }, g.name), h('div', { class: 'small muted' }, g.n + (g.n === 1 ? ' Buch' : ' Bücher'))))) : h('div', { class: 'hint' }, 'Noch keine Genres vergeben.'),
      none ? h('div', { class: 'muted small' }, `${none} Bücher ohne Genre.`) : null);
  };
  draw();
}

function renameGenre(name, done) {
  const k = gKey(name);
  const inp = h('input', { class: 'in', value: name, placeholder: 'Neuer Name', list: 'gm-list' });
  const others = [...genreSpellings().values()].map(m => [...m.keys()][0]).filter(x => gKey(x) !== k);
  const body = h('div', { class: 'col' }, h('div', { class: 'muted small' }, `„${name}“ → neuer Name:`), inp, h('datalist', { id: 'gm-list' }, others.map(g => h('option', { value: g }))));
  sheet({ title: 'Genre ändern', body, actions: [
    { label: 'Abbrechen', onclick: c => c(true) },
    { label: 'Speichern', kind: 'primary', onclick: async c => {
      const nn = canonGenreFor(inp.value, k);
      const hit = S.books.filter(b => gKey(b.genre) === k);
      if (!hit.length) { c(); return; }
      const target = gKey(nn);
      if (target === k && nn === name) { c(); return; }
      const merge = nn && target !== k && S.books.some(b => gKey(b.genre) === target);
      if (!nn && !(await confirmDlg(`Genre „${name}“ bei ${hit.length} Büchern entfernen?`, 'Entfernen', true))) return;
      hit.forEach(b => { b.genre = nn; });
      await db.putMany('books', hit);
      S.settings.genreOrder = [...new Set((S.settings.genreOrder || []).map(g => gKey(g) === k ? nn : g).filter(g => g !== ''))];
      await saveSettings();
      c(); done(); render();
      toast(merge ? `${hit.length} Bücher mit „${nn}“ zusammengelegt.` : `${hit.length} Bücher geändert.`);
    } },
  ] });
}
// Neuer Name: gibt es das Genre schon (andere Schreibweise), wird dessen Schreibweise übernommen
function canonGenreFor(v, excludeKey) {
  const g = String(v || '').trim().replace(/\s+/g, ' ');
  if (!g) return '';
  const k = gKey(g);
  if (k === excludeKey) return g;
  const e = genreSpellings().get(k);
  return e ? [...e.entries()].sort((a, b) => b[1] - a[1])[0][0] : (GENRE_HINTS.find(x => gKey(x) === k) || g);
}

// Platzhalter-Einträge ("Titel unleserlich", "Unbekannt" …) zum Nachbessern oder Löschen
const isPlaceholder = b => /unleserlich|unbekannt|platzhalter|\?\?/i.test(b.title || '') || !(b.title || '').trim();
function openPlaceholders() {
  const body = h('div', { class: 'col' });
  const s = sheet({ title: 'Platzhalter-Einträge', body });
  const draw = () => {
    const list = S.books.filter(isPlaceholder);
    setChildren(body,
      h('div', { class: 'hint' }, 'Bücher, deren Titel „unleserlich“, „unbekannt“ o. ä. enthält oder leer ist. Öffnen, um Titel/ISBN nachzutragen, oder löschen.'),
      list.length ? list.map(b => h('div', { class: 'row wrap' },
        h('div', { style: { flex: '1' } }, h('b', {}, b.title || '(ohne Titel)'), h('div', { class: 'small muted' }, [b.authors, locationLabel(b)].filter(Boolean).join(' · '))),
        h('button', { class: 'btn small', onclick: () => { s.close(); openBook(b.id); } }, 'Öffnen'),
        h('button', { class: 'btn small danger', onclick: async () => {
          if (!(await confirmDlg(`„${b.title || 'Eintrag'}“ löschen?`, 'Löschen', true))) return;
          S.books = S.books.filter(x => x.id !== b.id); await db.del('books', b.id); await removeAllPhotos(b.id); draw(); render();
        } }, 'Löschen'))) : h('div', { class: 'hint' }, 'Keine Platzhalter gefunden. 👍'));
  };
  draw();
}

// Serien: vorhandene Bände, fehlende (Lücken bis zum höchsten Band), Online-Suche + Shop-Links, Bücher ohne Bandnummer
function seriesCard(close) {
  const card = h('div', { class: 'col' });
  const map = new Map(), noNo = [];
  S.books.filter(b => b.series && b.series.trim()).forEach(b => {
    if (!(b.seriesNo > 0)) { noNo.push(b); return; }
    const k = spellKey(b.series);
    const e = map.get(k) || { name: b.series.trim(), nums: new Set(), authors: b.authors };
    e.nums.add(b.seriesNo); map.set(k, e);
  });
  const rows = [...map.values()].sort((a, b) => cmpDe(a.name, b.name));
  if (!rows.length && !noNo.length) { card.append(h('div', { class: 'muted small' }, 'Bücher mit Reihe und Band-Nummer erscheinen hier – mit den fehlenden Bänden.')); return card; }
  const addWish = async (t, a, isbn, cover, btn) => {
    if (S.wishes.some(w => w.title === t || (isbn && normalizeIsbn(w.isbn) === normalizeIsbn(isbn)))) { toast('Steht schon auf dem Wunschzettel.'); return; }
    S.wishes.unshift({ ...newWish(), title: t, authors: a || '', isbn: isbn || '', coverUrl: cover || '' }); await saveWishes();
    toast(`„${t}“ → Wunschzettel`); if (btn) { btn.disabled = true; btn.textContent = '✓'; }
  };
  const shopRow = (q) => {
    const e = encodeURIComponent(q);
    return h('div', { class: 'row wrap' }, [['Thalia', 'https://www.thalia.de/suche?sq=' + e], ['AbeBooks', 'https://www.abebooks.de/servlet/SearchResults?tn=' + e], ['Amazon', 'https://www.amazon.de/s?i=stripbooks&k=' + e], ['Goodreads', 'https://www.goodreads.com/search?q=' + e]]
      .map(([t, u]) => h('a', { class: 'btn small', href: u, target: '_blank', rel: 'noopener' }, t)));
  };
  for (const e of rows) {
    const nums = [...e.nums].sort((a, b) => a - b), top = nums.at(-1);
    const missing = []; for (let i = 1; i <= top; i++) if (!e.nums.has(i)) missing.push(i);
    const res = h('div', { class: 'col' });
    const ownedIsbn = new Set(S.books.map(b => normalizeIsbn(b.isbn)).filter(Boolean));
    const search = async ev => {
      ev.target.disabled = true; res.replaceChildren(h('div', { class: 'muted small' }, `Suche „${e.name}“ (Deutsch) …`));
      const list = await searchSeries(e.name, e.authors);
      ev.target.disabled = false;
      const lines = [];
      for (const n of missing) {
        const k = list.find(x => x.no === n);
        lines.push(h('div', { class: 'col' },
          h('div', { class: 'row wrap' }, h('div', { style: { flex: '1' } }, h('b', {}, `Band ${n}`), h('div', { class: 'small muted' }, k ? `${k.title} · ISBN ${k.isbn}` : 'online nicht eindeutig gefunden')),
            h('button', { class: 'btn small', onclick: ev2 => addWish(k ? k.title : `${e.name} – Band ${n}`, k?.authors || e.authors, k?.isbn, k?.coverUrl, ev2.target) }, '+ Wunsch')),
          k ? h('div', { class: 'row wrap' }, shopLinks(k.isbn)) : shopRow(`${e.name} Band ${n}`)));
      }
      const more = list.filter(x => !ownedIsbn.has(x.isbn) && !(x.no && e.nums.has(x.no)) && !(x.no && missing.includes(x.no)));
      if (more.length) {
        lines.push(h('div', { class: 'muted small' }, top ? `Weitere Titel (ab Band ${top + 1} oder ohne erkennbare Bandnummer):` : 'Weitere Titel:'));
        more.forEach(k => lines.push(h('div', { class: 'col' },
          h('div', { class: 'row wrap' }, h('div', { style: { flex: '1' } }, h('b', {}, k.title), h('div', { class: 'small muted' }, [k.no ? 'Band ' + k.no : '', 'ISBN ' + k.isbn].filter(Boolean).join(' · '))),
            h('button', { class: 'btn small', onclick: ev2 => addWish(k.title, k.authors, k.isbn, k.coverUrl, ev2.target) }, '+ Wunsch')),
          h('div', { class: 'row wrap' }, shopLinks(k.isbn)))));
      }
      if (!lines.length) lines.push(h('div', { class: 'hint' }, 'Nichts gefunden (offline, nicht gelistet oder keine Lücke). Shop-Suche:'), shopRow(e.name));
      else lines.push(h('div', { class: 'muted small' }, `${list.length} Treffer bei Google Books. Die Suche ist unvollständig – Treffer bitte prüfen.`));
      res.replaceChildren(...lines);
    };
    card.append(h('div', { class: 'serie col' },
      h('div', {}, h('b', {}, e.name), h('span', { class: 'muted small' }, ` · Band ${nums.join(', ')}`)),
      missing.length ? h('div', { class: 'small lent-t' }, 'Fehlt: ' + missing.join(', ')) : h('div', { class: 'small muted' }, 'Keine Lücken bis Band ' + top + '. Weitere Bände kennt die App nicht – „Online suchen“ prüft das.'),
      h('div', { class: 'row wrap' }, h('button', { class: 'btn small', onclick: search }, missing.length ? '🔎 Fehlende Bände suchen' : '🔎 Weitere Bände suchen'),
        missing.map(n => h('button', { class: 'btn small', onclick: ev => addWish(`${e.name} – Band ${n}`, e.authors, '', '', ev.target) }, '+ ' + n))),
      res));
  }
  if (noNo.length) {
    const names = [...new Map(noNo.map(b => [spellKey(b.series), b.series.trim()])).values()].sort(cmpDe);
    card.append(h('div', { class: 'serie col' },
      h('div', { class: 'small lent-t' }, `${noNo.length} Bücher mit Reihe, aber ohne Bandnummer (Lücken können hier nicht erkannt werden):`),
      noNo.sort((a, b) => cmpDe(a.series, b.series) || cmpDe(a.title, b.title)).map(b => h('button', { class: 'brow', onclick: () => { if (close) close(); openBook(b.id); } },
        h('div', { class: 'brow-t' }, h('div', { class: 'brow-title' }, b.title), h('div', { class: 'small muted' }, b.series)))),
      names.length ? h('div', { class: 'muted small' }, 'Antippen, Bandnummer eintragen.') : null));
  }
  return card;
}

function formatsCard() {
  const eb = S.books.filter(b => b.ebook), au = S.books.filter(b => b.audio), dg = S.books.filter(isDigital);
  const go = f => () => { S.statusFilter = f; S.listSort = 'title'; S.settings.view = 'books'; saveSettings(); render(); };
  const card = h('div', { class: 'card' }, h('h3', {}, '📱🎧 E-Books & Hörbücher'));
  if (!eb.length && !au.length && !dg.length) {
    card.append(h('div', { class: 'muted small' }, 'Im Buch-Dialog unter „Formate“ lässt sich markieren, welches Buch es auch als E-Book (Kindle, Tolino …) oder Hörbuch gibt, oder nur digital.'));
    return card;
  }
  const readers = new Map(); eb.forEach(b => { const r = (b.reader || 'ohne Angabe').trim(); readers.set(r, (readers.get(r) || 0) + 1); });
  card.append(
    h('div', { class: 'row wrap' },
      h('button', { class: 'btn', onclick: go('ebook') }, `📱 E-Book: ${eb.length}`),
      h('button', { class: 'btn', onclick: go('audio') }, `🎧 Hörbuch: ${au.length}`),
      h('button', { class: 'btn', onclick: go('digital') }, `Nur digital: ${dg.length}`)),
    readers.size ? h('div', { class: 'muted small' }, 'Reader/Apps: ' + [...readers].map(([r, n]) => `${r} (${n})`).join(', ')) : null,
    h('div', { class: 'muted small' }, 'Tippen zeigt die Liste.'));
  return card;
}

// Für alle Bücher ohne erfasste Maße online nach Maßen/Einband suchen (verbraucht etwas Datenvolumen)
async function autoDimsAll() {
  const todo = physBooks().filter(b => (!b.measured || !b.publisher) && normalizeIsbn(b.isbn));
  if (!todo.length) { toast('Keine Bücher mit ISBN ohne Maße.'); return; }
  if (!(await confirmDlg(`${todo.length} Bücher online nach Verlag, Maßen und Einband durchsuchen? Das braucht etwa ${Math.max(1, Math.round(todo.length * 15 / 1000 * 10) / 10)} MB Daten.`, 'Starten'))) return;
  let dims = 0, fmt = 0, none = 0;
  const msg = toastKeep('Suche läuft …');
  for (let i = 0; i < todo.length; i++) {
    msg.textContent = `Maße suchen ${i + 1} / ${todo.length} …`;
    const b = todo[i];
    try {
      const info = await lookupIsbn(normalizeIsbn(b.isbn));
      if (info.publisher && !b.publisher) { b.publisher = info.publisher; await saveBook(b); }
      const how = applyInfoDims(b, info);
      if (how === 'dims') dims++; else if (how === 'format') fmt++; else none++;
      if (how) await saveBook(b);
    } catch { none++; }
  }
  msg.remove(); render();
  toast(`${dims} mit echten Maßen, ${fmt} nur Einband erkannt, ${none} bleiben beim Standardmaß.`, 6000);
}

function askName(title, val, okLabel) {
  return new Promise(res => {
    const inp = h('input', { type: 'text', value: val || '', maxlength: 30, placeholder: 'Name' });
    let done = false;
    const s = sheet({
      title, onClose: () => { if (!done) { done = true; res(null); } },
      body: h('div', { class: 'col' }, inp,
        h('button', { class: 'btn primary', onclick: () => { done = true; s.close(); res(inp.value.trim() || null); } }, okLabel)),
    });
    setTimeout(() => inp.focus(), 50);
  });
}

function profileCard() {
  const act = activeProfile(), list = profiles();
  const card = h('div', { class: 'card' }, h('h3', {}, '👤 Profile'),
    h('div', { class: 'muted small' }, 'Jedes Profil hat eigene Bücher, Regale und Fotos – getrennt voneinander. Backups gelten immer nur für das aktive Profil.'));
  list.forEach(p => card.append(h('div', { class: 'row wrap', style: { alignItems: 'center' } },
    h('b', { style: { flex: '1' } }, (p.id === act.id ? '● ' : '○ ') + p.name),
    p.id === act.id ? h('span', { class: 'muted small' }, 'aktiv') : h('button', { class: 'btn small', onclick: () => switchProfile(p.id) }, 'Wechseln'),
    h('button', { class: 'btn small', onclick: async () => { const n = await askName('Profil umbenennen', p.name, 'Speichern'); if (n) { renameProfile(p.id, n); render(); } } }, '✎'),
    list.length > 1 && p.id !== act.id ? h('button', { class: 'btn small danger', onclick: async () => {
      if (!(await confirmDlg(`Profil „${p.name}“ mit ALLEN Büchern, Regalen und Fotos unwiderruflich löschen? Vorher ein Backup erstellen (dort zuerst zum Profil wechseln).`, 'Löschen', true))) return;
      await deleteProfile(p.id); toast('Profil gelöscht.'); render();
    } }, '🗑') : null)));
  card.append(h('button', { class: 'btn', onclick: async () => {
    const n = await askName('Neues Profil', '', 'Anlegen');
    if (n) { const id = addProfile(n); toast('Profil angelegt – wechsle …'); setTimeout(() => switchProfile(id), 500); }
  } }, '＋ Neues Profil'));
  return card;
}

function dataCard() {
  const c = conn();
  const kind = !c ? 'unbekannt' : c.type === 'cellular' ? 'Mobilfunk' : c.type === 'wifi' ? 'WLAN' : c.saveData ? 'Datensparmodus des Handys' : 'unbekannt';
  return h('div', { class: 'card' },
    h('h3', {}, '📶 Datenverbrauch'),
    h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: S.settings.wifiOnly !== false, onchange: async e => { S.settings.wifiOnly = e.target.checked; await saveSettings(); } }), ' Im Mobilfunknetz vorher nachfragen'),
    h('div', { class: 'muted small' }, 'Aktuelle Verbindung: ' + kind + (c ? '' : ' (dieser Browser meldet sie nicht – dann wird nicht nachgefragt)')),
    h('ul', { class: 'tips' },
      h('li', {}, 'Ohne Internet laufen: Regal, Sortieren, Fotos, Scanner, Rezensionen, Statistik, Backup.'),
      h('li', {}, 'Nur dann Daten: ISBN-Abruf und Cover (ca. 20–100 KB pro Buch), Online-Suche nach Autor:in/Reihe, Cover-Auswahl (bis ca. 1 MB), Bücherliste importieren (mehrere MB bei vielen Büchern).'),
      h('li', {}, 'Einmalig ca. 7 MB: Texterkennung für ISBN aus Buchfotos. Danach gespeichert.'),
      h('li', {}, 'Die App selbst wird nur bei einer neuen Version neu geladen (ca. 0,5 MB). Bereits geladene Cover bleiben gespeichert.')));
}

// Optionen → Anzeige & Beschriftung
// Google-Books-Schlüssel (optional, nur auf diesem Gerät gespeichert – nicht in Backups)
function keyCard() {
  const inp = h('input', { class: 'in', type: 'password', autocomplete: 'off', placeholder: 'API-Schlüssel einfügen', value: getKey() });
  const st = h('div', { class: 'small muted' }, getKey() ? 'Schlüssel gespeichert.' : 'Kein Schlüssel – die App nutzt das kleine Gratis-Limit von Google.');
  const save = v => { try { v ? localStorage.setItem(KEYNAME, v) : localStorage.removeItem(KEYNAME); } catch { toast('Speichern nicht möglich.'); return false; } setGoogleKey(v); return true; };
  const test = async () => {
    st.textContent = 'Teste …'; const r = await testGoogleKey();
    st.textContent = r === 'ok' ? '✓ Schlüssel funktioniert.' : r === 'HTTP 400' ? '✗ Schlüssel ungültig (Tippfehler?).' : r === 'HTTP 403' ? '✗ Abgelehnt: Books API nicht aktiviert oder Einschränkung (Website-Adresse) falsch.' : r === 'HTTP 429' ? '✗ Tageslimit erreicht.' : '✗ ' + r;
  };
  return h('div', { class: 'card' }, h('h3', {}, '🔑 Google-Books-Schlüssel (optional)'),
    h('div', { class: 'muted small' }, 'Ohne Schlüssel liefert Google oft „HTTP 429“ (Tageslimit). Mit eigenem, kostenlosem Schlüssel klappen Erkunden und Autorensuche zuverlässiger. Der Schlüssel bleibt nur auf diesem Gerät und steht nicht in der App und nicht in Backups.'),
    inp, h('div', { class: 'row wrap' },
      h('button', { class: 'btn primary', onclick: async () => { if (save(inp.value.trim())) { toast('Gespeichert.'); await test(); } } }, 'Speichern & testen'),
      h('button', { class: 'btn', onclick: () => { inp.value = ''; save(''); st.textContent = 'Schlüssel entfernt.'; } }, 'Entfernen')),
    st,
    h('details', {}, h('summary', {}, 'Anleitung: Schlüssel erstellen'), h('ol', { class: 'small' },
      h('li', {}, 'Am PC console.cloud.google.com öffnen und mit einem Google-Konto anmelden.'),
      h('li', {}, 'Oben auf die Projektauswahl klicken → „Neues Projekt“ → Name z. B. „Buecherregal“ → „Erstellen“.'),
      h('li', {}, 'Menü „APIs & Dienste“ → „Bibliothek“ → „Books API“ suchen → „Aktivieren“.'),
      h('li', {}, 'Menü „APIs & Dienste“ → „Anmeldedaten“ → „Anmeldedaten erstellen“ → „API-Schlüssel“. Den Schlüssel kopieren.'),
      h('li', {}, 'Auf den Schlüssel klicken → „Anwendungseinschränkungen“: „Websites“ wählen und die Adresse deiner App eintragen, z. B. https://DEINNAME.github.io/* . „API-Einschränkungen“: „Schlüssel einschränken“ → nur „Books API“. Speichern.'),
      h('li', {}, 'Schlüssel hier einfügen (am Handy per Teilen/Kopieren) und „Speichern & testen“.'),
      h('li', {}, 'Verlangt Google eine Zahlungsmethode, abbrechen – die Books API braucht für normale Nutzung keine.'))));
}


function labelCard() {
  const card = h('div', { class: 'card' });
  const set = async (k, v) => { S.settings[k] = v; await saveSettings(); build(); };
  function build() {
    const ls = +S.settings.labelSize || 0, nm = S.settings.nameMode || 'auto', side = nm === 'side' || (nm === 'auto');
    const val = h('b', {}, ls ? ls + ' px' : 'automatisch (folgt dem Zoom)');
    const rng = h('input', { type: 'range', min: 0, max: 20, step: 1, value: ls, 'aria-label': 'Schriftgröße der Beschriftungen' });
    rng.addEventListener('input', () => { val.textContent = +rng.value ? rng.value + ' px' : 'automatisch (folgt dem Zoom)'; });
    rng.addEventListener('change', () => set('labelSize', +rng.value));
    setChildren(card,
      h('h3', {}, '🎨 Anzeige & Beschriftung'),
      h('div', { class: 'muted small' }, 'Gilt für die Fachbeschriftung am Regalboden und die Regalnamen. Schieberegler ganz links = automatisch.'),
      h('div', { class: 'row' }, h('span', { class: 'grow' }, 'Schriftgröße: '), val),
      rng,
      h('h4', {}, 'Regalnamen'),
      h('div', { class: 'chips' },
        chip('Automatisch', nm === 'auto', () => set('nameMode', 'auto')),
        chip('Immer oben', nm === 'top', () => set('nameMode', 'top')),
        chip('Immer seitlich', nm === 'side', () => set('nameMode', 'side'))),
      h('div', { class: 'muted small' }, 'Automatisch: oben, solange der Name über das Regal passt (am Handy immer seitlich).'),
      h('h4', {}, 'Seitliche Namen: Leserichtung'),
      h('div', { class: 'chips' },
        chip('↑ von unten nach oben', S.settings.nameDir !== 'down', () => set('nameDir', 'up')),
        chip('↓ von oben nach unten', S.settings.nameDir === 'down', () => set('nameDir', 'down'))),
      h('h4', {}, 'Seitliche Namen: Ausrichtung'),
      h('div', { class: 'chips' },
        chip('unten bündig', S.settings.nameAlign !== 'top', () => set('nameAlign', 'bottom')),
        chip('oben bündig', S.settings.nameAlign === 'top', () => set('nameAlign', 'top'))));
  }
  build();
  return card;
}

// Alle Zitate (aus allen Büchern) auf einen Blick
function quotesCard() {
  const all = S.books.flatMap(b => (b.quotes || []).map(q => ({ ...q, b })));
  return h('div', { class: 'card' }, h('h3', {}, '❝ Zitate'),
    h('div', { class: 'muted small' }, all.length ? `${all.length} Zitate in ${new Set(all.map(x => x.b.id)).size} Büchern. Zitate trägst du im Buch unter „Zitate“ ein.` : 'Noch keine Zitate. Im Buch gibt es den Abschnitt „Zitate“ für deine Lieblingsstellen.'),
    all.length ? h('button', { class: 'btn', onclick: () => {
      const body = h('div', { class: 'col' });
      const draw = () => {
        const q = inp.value.trim().toLowerCase();
        const arr = all.filter(x => !q || (x.text + ' ' + x.b.title + ' ' + (x.b.authors || '')).toLowerCase().includes(q)).sort((a, b) => (b.date || '').localeCompare(a.date || ''));
        setChildren(body, ...arr.map(x => h('div', { class: 'quote' }, h('div', {}, '„' + x.text + '“'),
          h('div', { class: 'row' }, h('span', { class: 'small muted grow' }, [x.b.title, x.b.authors, x.page ? 'S. ' + x.page : ''].filter(Boolean).join(' · ')),
            h('button', { class: 'btn small', onclick: () => { sh.close(); openBook(x.b.id); } }, 'Buch'),
            h('button', { class: 'btn small', 'aria-label': 'Zitat kopieren', onclick: async () => { try { await navigator.clipboard.writeText(`„${x.text}“ – ${x.b.authors ? x.b.authors + ', ' : ''}${x.b.title}${x.page ? ', S. ' + x.page : ''}`); toast('Zitat kopiert.'); } catch { toast('Kopieren nicht möglich.'); } } }, '⧉')))),
          arr.length ? null : h('div', { class: 'hint' }, 'Keine Treffer.'));
      };
      const inp = h('input', { class: 'in', type: 'search', placeholder: 'Zitate durchsuchen', oninput: draw });
      const wrap = h('div', { class: 'col' }, inp, body);
      const sh = sheet({ title: 'Zitate', body: wrap });
      draw();
    } }, 'Alle Zitate anzeigen') : null);
}

function viewMore() {
  const root = h('div', { class: 'view' });
  const storage = h('div', { class: 'muted small' }, 'Speicher wird geprüft …');
  (async () => {
    try {
      const est = await navigator.storage.estimate();
      const persisted = await navigator.storage.persisted?.();
      storage.textContent = `Belegt: ${(est.usage / 1048576).toFixed(1)} MB von ca. ${(est.quota / 1048576).toFixed(0)} MB. Dauerhafte Speicherung: ${persisted ? 'aktiv' : 'nicht bestätigt – Backups sind wichtig'}.`;
    } catch { storage.textContent = 'Speicherinfo nicht verfügbar.'; }
  })();
  const last = S.settings.lastBackup ? new Date(S.settings.lastBackup).toLocaleDateString('de-DE') : 'noch nie';
  const imp = h('input', { type: 'file', accept: 'application/json,.json', style: { display: 'none' } });
  imp.addEventListener('change', async () => {
    const f = imp.files[0];
    if (!f) return;
    let txt; try { txt = await f.text(); } catch (e) { toast('Datei nicht lesbar.', 4000); imp.value = ''; return; }
    imp.value = '';
    let jj = null; try { jj = JSON.parse(txt); } catch { /* weiter unten */ }
    if (jj && jj.app === 'buecherregal' && jj.version === 2 && Array.isArray(jj.profiles)) { openRestoreAll(jj); return; }
    if (!(await confirmDlg('Die Sicherung ersetzt ALLE aktuellen Daten in diesem Profil. Fortfahren?', 'Importieren', true))) return;
    try { await importBackupText(txt); toast('Sicherung wiederhergestellt.'); } catch (e) { toast('Import fehlgeschlagen: ' + e.message, 4500); }
  });
  const imp2 = h('input', { type: 'file', accept: 'application/json,.json', style: { display: 'none' } });
  imp2.addEventListener('change', async () => {
    const f = imp2.files[0];
    if (!f) return;
    try {
      const r = await importBookList(await f.text());
      toast(`${r.added} Bücher hinzugefügt (${r.resolved} ISBNs automatisch gefunden), ${r.skipped} schon vorhanden. ` + (r.placed ? `${r.placed} Bücher in Regale einsortiert.` : 'Neue Bücher liegen auf dem Stapel.') + (r.noShelf.length ? ` Nicht gefunden: ${r.noShelf.join(', ')}.` : ''), 8000);
    } catch (e) { toast('Import fehlgeschlagen: ' + e.message, 4500); }
    imp2.value = '';
  });
  root.append(
    profileCard(), homeThemeCard(), labelCard(), keyCard(), statsCard(), quotesCard(), formatsCard(), genreCard(), dataCard(),
    h('div', { class: 'card' }, h('h3', {}, '📐 Maße automatisch'), h('div', { class: 'muted small' }, 'Holt bei Büchern mit ISBN den Verlag und die echten Maße bzw. den Einband (Taschenbuch, Hardcover …) aus dem Internet. Was nicht gefunden wird, behält das Standardmaß des Formats; eigene Anpassungen bleiben unverändert.'), h('button', { class: 'btn', onclick: autoDimsAll }, 'Fehlende Maße ergänzen')),
    h('div', { class: 'card' }, h('h3', {}, '🧹 Doppelte Bücher'), h('div', { class: 'muted small' }, 'Findet Bücher, die mehrfach angelegt sind (gleiche ISBN oder gleicher Titel und Autor:in), und führt sie zusammen.'), h('div', { class: 'row wrap' }, h('button', { class: 'btn', onclick: openDuplicates }, 'Doppelte suchen'), h('button', { class: 'btn', onclick: openPlaceholders }, 'Platzhalter prüfen'))),
    h('div', { class: 'card' },
      h('h3', {}, 'Bücherliste importieren'),
      h('p', { class: 'muted small' }, 'Fügt Bücher aus einer Listen-Datei (.json) hinzu, ohne vorhandene Daten zu ersetzen. Fehlende ISBNs, Seitenzahlen und Cover werden online gesucht (Internet nötig). Die Bücher landen auf dem Stapel.'),
      h('button', { class: 'btn', onclick: () => imp2.click() }, '⬆ Bücherliste importieren'), imp2),
    h('div', { class: 'card' },
      h('h3', {}, 'Backup'),
      h('p', { class: 'muted small' }, 'Alle Daten liegen nur auf diesem Handy. Mach regelmäßig ein Backup und speichere die Datei zusätzlich z. B. in der Cloud oder sende sie dir selbst. Bei mehreren Profilen wählst du, ob das Backup nur das aktive oder alle Profile enthält (inkl. deiner Regal-Vorlagen). So lässt sich alles auf einem anderen Gerät in einem Schritt wiederherstellen.'),
      h('div', { class: 'muted small' }, 'Letztes Backup: ' + last),
      h('div', { class: 'row wrap' },
        h('button', { class: 'btn primary', onclick: () => exportBackup(false) }, '⬇ Backup erstellen'),
        h('button', { class: 'btn', onclick: () => exportBackup(true) }, '📤 Backup teilen'),
        h('button', { class: 'btn', onclick: () => imp.click() }, '⬆ Backup einspielen'), imp),
      storage,
      h('button', { class: 'btn small', onclick: async () => { const ok = await navigator.storage?.persist?.(); toast(ok ? 'Dauerhafte Speicherung aktiv.' : 'Vom Browser nicht bestätigt.'); render(); } }, 'Dauerhafte Speicherung anfragen')),
    h('div', { class: 'card' },
      h('h3', {}, 'Tipps für gute Fotos'),
      h('ul', { class: 'tips' },
        h('li', {}, 'Einfarbige, kontrastreiche Unterlage (helles Blatt für dunkle Bücher, dunkles Tuch für helle).'),
        h('li', {}, 'Buch flach hinlegen, von direkt oben fotografieren, kein Blitz, weiches Licht ohne Spiegelungen.'),
        h('li', {}, 'Erst die Seite wählen (Rücken, Farbschnitt, Cover, Rückseite), dann fotografieren. Die App erkennt das Buch automatisch – Ecken kurz prüfen.'),
        h('li', {}, 'Aus dem Rückenfoto berechnet die App die Buchdicke, aus dem Cover die Breite – so stimmen die Fachbreiten.'))),
    h('div', { class: 'card about' },
      h('div', { class: 'about-logo', innerHTML: LOGO_SVG }),
      h('div', { class: 'about-t' }, 'CLYDS Bücherregal'),
      h('div', { class: 'muted' }, 'Gemacht mit ♥ von Daniel Wiese'),
      h('div', { class: 'muted small' }, '© 2026 Daniel Wiese · CLYDS')),
    h('div', { class: 'card' },
      h('h3', {}, 'Über'),
      h('div', { class: 'row wrap' },
        h('span', { class: 'muted small' }, 'Installierte Version: ' + VERSION),
        h('button', { class: 'btn small', onclick: async () => {
          toast('Lade neue Version …', 8000);
          try {
            await Promise.all((await navigator.serviceWorker?.getRegistrations?.() || []).map(r => r.unregister()));
            await Promise.all((await caches.keys()).filter(k => k.startsWith('buecherregal-v')).map(k => caches.delete(k)));
            // Browser-Zwischenspeicher umgehen (GitHub Pages liefert Dateien sonst bis zu 10 Min. alt aus)
            await Promise.all(['./', './index.html', './style.css', './sw.js', './manifest.webmanifest', ...['app', 'util', 'db', 'ui', 'geom', 'meta', 'scan', 'shelf', 'sort', 'crop', 'version', 'intro', 'ocr', 'profiles'].map(f => `./js/${f}.js`)].map(u => fetch(u, { cache: 'reload' }).catch(() => {})));
          } catch { /* egal */ }
          location.reload();
        } }, '⟳ Update erzwingen')),
      h('div', { class: 'muted small' }, `CLYDS Bücherregal ${VERSION}. Buchdaten: Google Books / Open Library. Leseproben öffnen die Seite bei Thalia oder Amazon.`)));
  return root;
}

// ---------------------------------------------------------------- Start
// ---------------------------------------------------------------- Datensparen
const conn = () => navigator.connection || null;
const onCellular = () => { const c = conn(); return !!c && (c.type === 'cellular' || c.saveData === true); };
let netAsk = { until: 0, ok: false, pending: null };
async function netGuard() {
  if (navigator.onLine === false) return false;
  if (S.settings.wifiOnly === false || !onCellular()) return true;
  if (Date.now() < netAsk.until) return netAsk.ok;
  if (!netAsk.pending) {
    // Rückfrage darf nie ewig offen hängen (sonst blockiert jede weitere Suche)
    const give = new Promise(r => setTimeout(() => r(false), 60000));
    netAsk.pending = Promise.race([give, confirmDlg('Du bist im Mobilfunknetz. Die App möchte Buchdaten oder Cover aus dem Internet holen (meist unter 1 MB). Jetzt Datenvolumen nutzen?', 'Ja, einmalig', false)
    ]).then(ok => { netAsk = { until: Date.now() + (ok ? 10 : 2) * 60 * 1000, ok, pending: null }; if (!ok) toast('Übersprungen – wird im WLAN nachgeholt.'); return ok; });
  }
  return netAsk.pending;
}
setNetGuard(netGuard);
const KEYNAME = 'br_google_key';
const getKey = () => { try { return localStorage.getItem(KEYNAME) || ''; } catch { return ''; } };
setGoogleKey(getKey());
const ocrCached = async () => { try { return !!(await caches.match('./vendor/ocr/eng.traineddata.gz', { ignoreSearch: true })); } catch { return false; } };
async function ocrAllowed() {
  if (await ocrCached()) return true;
  return confirmDlg('Die Texterkennung lädt beim ersten Mal ca. 7 MB herunter und bleibt danach gespeichert. ' + (onCellular() ? 'Du bist gerade im Mobilfunknetz – besser im WLAN. ' : '') + 'Jetzt laden?', 'Laden', false);
}

async function init() {
  try {
    if (!sessionStorage.getItem('br-intro') && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      sessionStorage.setItem('br-intro', '1');
      playIntro('v' + VERSION);
    }
  } catch { /* ohne Intro weiter */ }
  const [books, shelves, photos, meta, wmeta] = await Promise.all([db.all('books'), db.all('shelves'), db.all('photos'), db.get('meta', 'settings'), db.get('meta', 'wishes')]);
  S.books = books;
  try { // einmalig: bei aufbewahrten Büchern den vom Besitzer mitgelieferten Lesestand zurücksetzen (zählt sonst als eigenes Gelesen)
    const fix = S.books.filter(b => b.keptFor && !b.kr);
    if (fix.length) { fix.forEach(b => { b.read = false; b.readDate = ''; b.kr = true; }); await db.putMany('books', fix); }
  } catch { /* egal */ }
  try { await normalizeGenres(); } catch { /* Schreibweisen bleiben wie sie sind */ }
  S.wishes = wmeta?.value || [];
  S.shelves = shelves.sort((a, b) => (a.pos || 0) - (b.pos || 0));
  photos.forEach(p => S.photos.set(p.key, p.blob));
  S.settings = { ...S.settings, ...(meta?.value || {}) };
  S.settings.view = 'home';
  if (!S.shelves.length) {
    for (const p of PRESETS.slice(0, 2)) { const s = newShelfFrom(p); S.shelves.push(s); await saveShelf(s); }
  }
  if (!shelfById(S.settings.shelfId) && S.settings.shelfId !== 'all') S.settings.shelfId = S.shelves[0].id;
  if (!S.settings.ppc) {
    const widest = Math.max(...S.shelves.map(s => Math.max(...s.faecher.map(f => f.w)) * (s.cols || 1)));
    S.settings.ppc = clamp(round1((Math.min(window.innerWidth, 900) - 56) / (widest + 4)), 4, 14);
  }
  await saveSettings();
  $('#back').addEventListener('click', goHome);
  render();
  navigator.storage?.persist?.().catch(() => {});
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(() => {});
}

window.BR = { goView, homeIsNight, authorSheet, openGenres, normalizeGenres, canonGenre, openPlaceholders, isPlaceholder, seriesCard, importBookList, S, render, newBook, saveBook, placeBook, setPhoto, buildBackupBlob, importBackupText, applyPlacements, autoSort, openBook, openAutoSort, openAddMenu, PRESETS, newShelfFrom, saveShelf };
init();
