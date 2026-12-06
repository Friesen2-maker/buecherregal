// Darstellung der Regale: Bücher in echten Maßen (cm * Pixel pro cm)
import { h, fmtCm, hashColor, textOn } from './util.js';

export const MODES = { spine: 'Rücken', edge: 'Farbschnitt', cover: 'Cover', back: 'Rückseite' };

export const isFace = m => m === 'cover' || m === 'back';

// Platzbedarf eines Buchs im Regal (cm) – abhängig davon, ob Rücken/Schnitt oder Cover gezeigt wird
export function footprint(b, mode) {
  if (b.flat) return b.heightCm; // liegend: Rückenlänge liegt waagerecht
  const m = b.display || mode;
  return isFace(m) ? b.widthCm : b.thicknessCm;
}
// Liegende Bücher direkt hintereinander bilden einen Stapel (von unten nach oben in Listenreihenfolge)
export function flatRuns(list) {
  const out = []; let run = null;
  for (const b of list) {
    if (b.flat) { if (!run) { run = { flat: true, books: [] }; out.push(run); } run.books.push(b); } else { run = null; out.push({ books: [b] }); }
  }
  return out;
}
export function fachUsed(list, mode) {
  return flatRuns(list).reduce((a, r) => a + (r.flat ? Math.max(...r.books.map(b => b.heightCm)) : footprint(r.books[0], mode)), 0);
}

function generated(b, m, bw, ctx) {
  const bg = ctx.color(b);
  const fg = textOn(bg);
  const wrap = h('div', { class: 'gen', style: { background: bg, color: fg } });
  if (isFace(m)) {
    const fs = Math.max(8, Math.min(bw * 0.11, 18));
    wrap.classList.add('gen-face');
    wrap.append(
      h('div', { class: 'gen-title', style: { fontSize: fs + 'px' } }, b.title || '?'),
      h('div', { class: 'gen-author', style: { fontSize: fs * 0.7 + 'px' } }, b.authors || ''));
  } else {
    const fs = Math.max(7, Math.min(bw * 0.42, 16));
    wrap.append(
      h('div', { class: 'gen-title', style: { fontSize: fs + 'px' } }, b.title || '?'),
      h('div', { class: 'gen-author', style: { fontSize: Math.max(6, fs * 0.75) + 'px' } }, b.authors || ''));
  }
  return wrap;
}

export function bookEl(b, ctx) {
  if (b.flat) return flatEl(b, ctx);
  const m = b.display || ctx.mode;
  const ppc = ctx.ppc;
  const face = isFace(m);
  const bw = (face ? b.widthCm : b.thicknessCm) * ppc;
  const bh = b.heightCm * ppc;
  const cls = ['book', m];
  if (ctx.selectedId === b.id) cls.push('sel');
  if (b.lent?.to) cls.push('lent');
  if (ctx.hitIds?.has(b.id)) cls.push('hit');
  if (ctx.foundId === b.id) cls.push('found');
  const el = h('div', { class: cls.join(' '), style: { width: bw + 'px', height: bh + 'px' }, dataset: { id: b.id }, title: b.title });
  let url = null;
  let fit = 'fill';
  if (m === 'spine') url = ctx.photo(b, 'spine');
  else if (m === 'edge') url = ctx.photo(b, 'edge') || ctx.photo(b, 'spine');
  else if (m === 'cover') { url = ctx.photo(b, 'cover'); if (!url) { url = ctx.coverFallback(b); fit = 'cover'; } }
  else if (m === 'back') url = ctx.photo(b, 'back');
  if (url) {
    el.classList.add('img');
    el.append(h('img', { src: url, draggable: 'false', alt: '', style: { objectFit: fit } }));
  } else {
    el.append(generated(b, m, bw, ctx));
  }
  if (ctx.showDims) {
    el.append(h('span', { class: 'dim-lbl' }, `${fmtCm(b.heightCm)} × ${fmtCm(isFace(m) ? b.widthCm : b.thicknessCm)}`));
  }
  return el;
}

// Liegendes Buch: Rücken zeigt nach vorn, Breite = Buchhöhe, Höhe = Buchdicke
function flatEl(b, ctx) {
  const ppc = ctx.ppc;
  const bg = ctx.color(b);
  const cls = ['book', 'flat'];
  if (ctx.selectedId === b.id) cls.push('sel');
  if (b.lent?.to) cls.push('lent');
  if (ctx.hitIds?.has(b.id)) cls.push('hit');
  if (ctx.foundId === b.id) cls.push('found');
  const th = b.thicknessCm * ppc;
  return h('div', { class: cls.join(' '), style: { width: b.heightCm * ppc + 'px', height: th + 'px' }, dataset: { id: b.id }, title: b.title },
    h('div', { class: 'gen gen-flat', style: { background: bg, color: textOn(bg), fontSize: Math.max(7, Math.min(th * 0.62, 14)) + 'px' } },
      h('span', { class: 'gen-flat-t' }, [b.title, b.authors].filter(Boolean).join(' · '))));
}

// Bücher eines Fachs einsetzen (stehend einzeln, liegende als Stapel); meldet Überstand über den Rahmen
function fillFach(inside, list, ctx, hCm, wCm, addGap) {
  let run = 0;
  for (const r of flatRuns(list)) {
    if (!r.flat) {
      const b = r.books[0], el = bookEl(b, ctx);
      if (b.heightCm > hCm + 0.01) el.classList.add('toohigh');
      run += footprint(b, ctx.capMode || ctx.mode);
      if (run > wCm + 0.01) el.classList.add('clip');
      if (b.anchor === 'r') addGap();
      inside.append(el);
      continue;
    }
    const w = Math.max(...r.books.map(b => b.heightCm));
    run += w;
    const stack = h('div', { class: 'lystack', style: { width: w * ctx.ppc + 'px' } });
    const sum = r.books.reduce((a, b) => a + b.thicknessCm, 0);
    if (r.books.some(b => b.anchor === 'r')) addGap();
    r.books.forEach(b => { const el = bookEl(b, ctx); if (run > wCm + 0.01) el.classList.add('clip'); stack.append(el); });
    if (sum > hCm + 0.01) stack.classList.add('toohigh');
    inside.append(stack);
  }
}

// Fach ohne Platz für Bücher: ausgegraut (void) oder von einem verbundenen Fach verschluckt (skip)
export const noFach = f => !f || !!f.void || !!f.skip || !!f.nb; // nb = Fach vorhanden, aber nicht für Bücher
// Spaltenbreiten / Zeilenhöhen (cm) einer Tabellen-Anordnung
export function gridDims(shelf) {
  const cols = Math.max(1, shelf.cols || 1), rows = Math.max(1, Math.ceil(shelf.faecher.length / cols));
  const colW = Array(cols).fill(0), rowH = Array(rows).fill(0);
  shelf.faecher.forEach((f, i) => {
    const c = i % cols, r = Math.floor(i / cols);
    if (f.skip) return;
    if ((f.cs || 1) === 1) colW[c] = Math.max(colW[c], f.w);
    if ((f.rs || 1) === 1) rowH[r] = Math.max(rowH[r], f.h);
  });
  shelf.faecher.forEach((f, i) => {
    const c = i % cols, r = Math.floor(i / cols);
    if (f.skip) return;
    if ((f.cs || 1) > 1 && !colW[c]) colW[c] = f.w / f.cs;
    if ((f.rs || 1) > 1 && !rowH[r]) rowH[r] = f.h / f.rs;
  });
  return { cols, rows, colW: colW.map((w, c) => shelf.colW?.[c] || w || 30), rowH: rowH.map((x, r) => shelf.rowH?.[r] || x || 25) };
}
const isGrid = shelf => shelf.faecher.some(f => f.skip || (f.cs || 1) > 1 || (f.rs || 1) > 1);

// Kapazitätsanzeige am Regalboden; bei zu vollem Fach als Knopf (Tipp öffnet die Liste der überstehenden Bücher)
// Schriftgröße der Fachbeschriftung wächst/schrumpft mit dem Zoom
const capSize = (ppc, own) => own > 0 ? own : Math.max(6, Math.min(11, Math.round(ppc * 0.85 * 2) / 2));
const boardH = (ppc, own) => Math.max(17, Math.round(capSize(ppc, own) + 8));
function styleFrame(frame, ppc, ctx) {
  const fs = capSize(ppc, ctx.labelSize);
  frame.style.setProperty('--capfs', fs + 'px');
  frame.style.setProperty('--boardh', boardH(ppc, ctx.labelSize) + 'px');
  frame.style.setProperty('--namefs', (ctx.labelSize > 0 ? ctx.labelSize + 1 : 12) + 'px');
}
const ppc0 = ctx => ctx.ppc;
function capEl(over, used, f, shelfId, i, ctx) {
  // links „Fach N“, rechts Symbole (🔒 fixiert / ⚠ zu voll); keine Breitenangabe (steht im Tooltip und im Editor)
  const left = h('span', { class: 'cap-l' }, h('span', { class: 'cap-w' }, 'Fach '), String(i + 1), f.nb ? h('span', { class: 'cap-w' }, ' · nicht für Bücher') : null);
  const locked = !f.nb && ctx?.locked?.has(shelfId + ':' + i);
  const right = h('span', { class: 'cap-r' }, (over ? '⚠' : '') + (locked ? '🔒' : ''));
  const tip = f.nb ? `Fach ${i + 1}: nicht für Bücher` : `${fmtCm(used)} / ${fmtCm(f.w)} cm belegt`;
  return over
    ? h('button', { type: 'button', class: 'cap cap-warn', title: tip, dataset: { shelf: shelfId, fach: i }, 'aria-label': 'Fach zu voll – Details anzeigen' }, left, right)
    : h('span', { class: 'cap', title: tip }, left, right);
}

function fachEl(shelf, f, i, fachBooks, ctx, wPx, hCm, extra) {
  const ppc = ctx.ppc;
  const list = f.nb ? [] : (fachBooks[i] || []);
  const used = fachUsed(list, ctx.capMode || ctx.mode);
  const fach = h('div', { class: 'fach' + (f.nb ? ' nb' : ''), dataset: { shelf: shelf.id, fach: i }, style: { ...(wPx ? { width: wPx + 'px' } : {}), ...(extra || {}) } });
  const inside = h('div', { class: 'fach-in' + (ctx.showDims ? ' ruler' : ''), style: { height: hCm * ppc + 'px', '--ppc5': ppc * 5 + 'px' } });
  let gapDone = false;
  const addGap = () => { if (!gapDone) { gapDone = true; inside.append(h('div', { class: 'fach-gap' })); } };
  fillFach(inside, list, ctx, hCm, f.w, addGap);
  if (list.some(b => b.anchor === 'r')) { /* Lücke steht vor dem ersten rechten Buch */ } else if (ctx.sortMode) addGap();
  if (!list.length && ctx.sortMode) inside.append(h('div', { class: 'fach-empty' }, 'hier ablegen'));
  const over = used > f.w + 0.01;
  if (over) inside.classList.add('over');
  fach.append(inside, h('div', { class: 'board' + (over ? ' over' : '') }, capEl(over, used, f, shelf.id, i, ctx)));
  return fach;
}

// shelf: {id,name,theme,cols,faecher:[{w,h,void?,cs?,rs?,skip?}]}; fachBooks: Array<Array<Buch>> (pro Fach)
export function renderRegal(shelf, fachBooks, ctx) {
  if (isGrid(shelf)) return renderGrid(shelf, fachBooks, ctx);
  const ppc = ctx.ppc;
  const cols = Math.max(1, shelf.cols || 1);
  const stair = shelf.faecher.some(f => f.void);
  const frame = h('div', { class: `regal theme-${shelf.theme || 'white'}${stair ? ' stair' : ''}`, dataset: { shelf: shelf.id } });
  styleFrame(frame, ppc, ctx);
  {
    const all = fachBooks.flat();
    frame.append(h('div', { class: 'regal-name' }, h('span', { class: 'rn-a' }, shelf.name), h('span', { class: 'rn-b' }, `${all.length} Bücher, ${all.filter(b => b.read).length} gelesen`)));
  }
  const body = h('div', { class: 'regal-body' });
  for (let start = 0; start < shelf.faecher.length; start += cols) {
    const row = h('div', { class: 'regal-row' });
    for (let i = start; i < Math.min(start + cols, shelf.faecher.length); i++) {
      const f = shelf.faecher[i];
      if (f.void) {
        row.append(h('div', { class: 'fach void', style: { width: f.w * ppc + 'px' } }, h('div', { style: { height: f.h * ppc + boardH(ppc, ctx.labelSize) + 'px' } })));
        continue;
      }
      const list = f.nb ? [] : (fachBooks[i] || []);
      const used = fachUsed(list, ctx.capMode || ctx.mode);
      const fach = h('div', { class: 'fach' + (f.nb ? ' nb' : ''), dataset: { shelf: shelf.id, fach: i }, style: { width: f.w * ppc + 'px' } });
      const inside = h('div', { class: 'fach-in' + (ctx.showDims ? ' ruler' : ''), style: { height: f.h * ppc + 'px', '--ppc5': ppc * 5 + 'px' } });
      if (ctx.showDims) for (let cm = 5; cm < f.h; cm += 5) inside.append(h('span', { class: 'ruler-t', style: { bottom: cm * ppc + 'px' } }, cm));
      let gapDone = false;
      const addGap = () => { if (!gapDone) { gapDone = true; inside.append(h('div', { class: 'fach-gap' })); } };
      fillFach(inside, list, ctx, f.h, f.w, addGap);
      if (list.some(b => b.anchor === 'r')) { /* Lücke steht vor dem ersten rechten Buch */ } else if (ctx.sortMode) addGap();
      if (!list.length && ctx.sortMode) inside.append(h('div', { class: 'fach-empty' }, 'hier ablegen'));
      const over = used > f.w + 0.01;
      if (over) inside.classList.add('over');
      fach.append(inside, h('div', { class: 'board' + (over ? ' over' : '') }, capEl(over, used, f, shelf.id, i, ctx)));
      row.append(fach);
    }
    body.append(row);
  }
  frame.append(body);
  return frame;
}

export function defaultColor(b) {
  return b.color || hashColor((b.title || '') + (b.authors || ''));
}

// Tabellen-Regal: Spalten/Zeilen mit verbundenen und ausgegrauten Feldern (wie Zellen in einer Word-Tabelle)
function renderGrid(shelf, fachBooks, ctx) {
  const ppc = ctx.ppc, BOARD = boardH(ppc0(ctx), ctx.labelSize);
  const { cols, rows, colW, rowH } = gridDims(shelf);
  const frame = h('div', { class: `regal theme-${shelf.theme || 'white'} stair gridded`, dataset: { shelf: shelf.id } });
  styleFrame(frame, ppc, ctx);
  const all = fachBooks.flat();
  frame.append(h('div', { class: 'regal-name' }, h('span', { class: 'rn-a' }, shelf.name), h('span', { class: 'rn-b' }, `${all.length} Bücher, ${all.filter(b => b.read).length} gelesen`)));
  const body = h('div', { class: 'regal-grid', style: {
    display: 'grid',
    gridTemplateColumns: colW.map(w => w * ppc + 'px').join(' '),
    gridTemplateRows: rowH.map(x => x * ppc + BOARD + 'px').join(' '),
  } });
  shelf.faecher.forEach((f, i) => {
    if (f.skip) return;
    const c = i % cols, r = Math.floor(i / cols);
    const cs = Math.min(f.cs || 1, cols - c), rs = Math.min(f.rs || 1, rows - r);
    const pos = { gridColumn: `${c + 1} / span ${cs}`, gridRow: `${r + 1} / span ${rs}` };
    if (f.void) { body.append(h('div', { class: 'fach void', style: pos })); return; }
    let hCm = 0; for (let k = r; k < r + rs; k++) hCm += rowH[k];
    hCm += (rs - 1) * BOARD / ppc;
    body.append(fachEl(shelf, f, i, fachBooks, ctx, 0, hCm, pos));
  });
  frame.append(body);
  return frame;
}
