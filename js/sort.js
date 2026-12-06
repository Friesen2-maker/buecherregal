// Automatische Sortierung: Genre -> Autor:in (oder Reihe) -> Band -> Titel, verteilt nach Breite auf die Fächer
import { footprint, noFach } from './shelf.js';

const lastName = a => {
  const p = (a || '').split(',')[0].trim().split(/\s+/);
  return (p[p.length - 1] || '').toLowerCase();
};
const cmp = (a, b) => (a || '').localeCompare(b || '', 'de', { sensitivity: 'base', numeric: true });

export function sortBooks(books, opts) {
  const gi = g => { const i = opts.genreOrder.indexOf(g || ''); return i < 0 ? 999 : i; };
  return [...books].sort((a, b) => {
    let c = gi(a.genre) - gi(b.genre);
    if (c) return c;
    if (opts.order === 'series') {
      c = cmp(a.series || a.title, b.series || b.title);
      if (c) return c;
      c = (a.seriesNo || 0) - (b.seriesNo || 0);
      if (c) return c;
      return cmp(lastName(a.authors), lastName(b.authors)) || cmp(a.title, b.title);
    }
    c = cmp(lastName(a.authors), lastName(b.authors));
    if (c) return c;
    c = cmp(a.authors, b.authors);
    if (c) return c;
    c = cmp(a.series || '~', b.series || '~');
    if (c) return c;
    c = (a.seriesNo || 0) - (b.seriesNo || 0);
    if (c) return c;
    return cmp(a.title, b.title);
  });
}

// opts: {order:'author'|'series', genreOrder:[..], newFachPerGenre:boolean, mode, shelfIds:[..], margin}
// Gibt Platzierungen zurück: [{id, shelfId, fach, order}] (shelfId null = Stapel)
export function autoSort(books, shelves, opts) {
  const sorted = sortBooks(books, opts);
  const margin = opts.margin ?? 0.3;
  const slots = [];
  shelves.filter(s => opts.shelfIds.includes(s.id)).forEach(s =>
    s.faecher.forEach((f, i) => noFach(f) || (opts.skip && opts.skip.has(s.id + ':' + i)) || slots.push({ shelfId: s.id, fach: i, w: f.w - margin, h: f.h, used: 0, list: [], genre: null, flats: [] })));
  // Liegende Bücher bleiben im Fach (am Ende, als ein Stapel) und belegen Breite in Höhe ihrer Rückenlänge
  for (const fb of (opts.flats || [])) {
    const sl = slots.find(x => x.shelfId === fb.shelfId && x.fach === fb.fach);
    if (sl) { sl.flats.push(fb); sl.used = Math.max(sl.used, fb.heightCm); }
  }
  let si = 0;
  const stack = [];
  for (const b of sorted) {
    const w = footprint(b, opts.mode);
    if (opts.newFachPerGenre && slots[si] && slots[si].list.length && slots[si].genre !== (b.genre || '')) si++;
    // Erstes Fach ab si, in das das Buch nach Breite UND Höhe passt; Fächer, die nur an der Breite scheitern, sind „voll“ und werden übersprungen
    let j = si;
    while (j < slots.length) {
      const sl = slots[j];
      const tallOk = !sl.h || b.heightCm <= sl.h + 0.01;
      if (tallOk && sl.used + w <= sl.w + 1e-9) break;
      if (tallOk && j === si) si++;
      j++;
    }
    if (j >= slots.length) { stack.push(b); continue; }
    const sl = slots[j];
    sl.list.push(b); sl.used += w; sl.genre = b.genre || '';
  }
  const out = [];
  slots.forEach(s => { s.list.forEach((b, i) => out.push({ id: b.id, shelfId: s.shelfId, fach: s.fach, order: i }));
    [...s.flats].sort((a, b) => (a.order || 0) - (b.order || 0)).forEach((b, i) => out.push({ id: b.id, shelfId: s.shelfId, fach: s.fach, order: s.list.length + i })); });
  stack.forEach((b, i) => out.push({ id: b.id, shelfId: null, fach: null, order: i }));
  return out;
}
