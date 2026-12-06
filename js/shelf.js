// Darstellung der Regale: Bücher in echten Maßen (cm * Pixel pro cm)
import { h, fmtCm, hashColor, textOn } from './util.js';

export const MODES = { spine: 'Rücken', edge: 'Farbschnitt', cover: 'Cover', back: 'Rückseite' };

export const isFace = m => m === 'cover' || m === 'back';

// Platzbedarf eines Buchs im Regal (cm) – abhängig davon, ob Rücken/Schnitt oder Cover gezeigt wird
export function footprint(b, mode) {
  const m = b.display || mode;
  return isFace(m) ? b.widthCm : b.thicknessCm;
}
export function fachUsed(list, mode) {
  return list.reduce((a, b) => a + footprint(b, mode), 0);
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

// Fach ohne Platz für Bücher: ausgegraut (void) oder von einem verbundenen Fach verschluckt (skip)
export const noFach = f => !f || !!f.void || !!f.skip;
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

function fachEl(shelf, f, i, fachBooks, ctx, wPx, hCm, extra) {
  const ppc = ctx.ppc;
  const list = fachBooks[i] || [];
  const used = fachUsed(list, ctx.capMode || ctx.mode);
  const fach = h('div', { class: 'fach', dataset: { shelf: shelf.id, fach: i }, style: { ...(wPx ? { width: wPx + 'px' } : {}), ...(extra || {}) } });
  const inside = h('div', { class: 'fach-in' + (ctx.showDims ? ' ruler' : ''), style: { height: hCm * ppc + 'px', '--ppc5': ppc * 5 + 'px' } });
  let gapDone = false;
  const addGap = () => { if (!gapDone) { gapDone = true; inside.append(h('div', { class: 'fach-gap' })); } };
  list.forEach(b => {
    const el = bookEl(b, ctx);
    if (b.heightCm > hCm + 0.01) el.classList.add('toohigh');
    if (b.anchor === 'r') addGap();
    inside.append(el);
  });
  if (list.some(b => b.anchor === 'r')) { /* Lücke steht vor dem ersten rechten Buch */ } else if (ctx.sortMode) addGap();
  if (!list.length && ctx.sortMode) inside.append(h('div', { class: 'fach-empty' }, 'hier ablegen'));
  const over = used > f.w + 0.01;
  fach.append(inside, h('div', { class: 'board' + (over ? ' over' : '') },
    h('span', { class: 'cap' }, (over ? '⚠ ' : '') + `${fmtCm(used)} / ${fmtCm(f.w)} cm`)));
  return fach;
}

// shelf: {id,name,theme,cols,faecher:[{w,h,void?,cs?,rs?,skip?}]}; fachBooks: Array<Array<Buch>> (pro Fach)
export function renderRegal(shelf, fachBooks, ctx) {
  if (isGrid(shelf)) return renderGrid(shelf, fachBooks, ctx);
  const ppc = ctx.ppc;
  const cols = Math.max(1, shelf.cols || 1);
  const stair = shelf.faecher.some(f => f.void);
  const frame = h('div', { class: `regal theme-${shelf.theme || 'white'}${stair ? ' stair' : ''}`, dataset: { shelf: shelf.id } });
  {
    const all = fachBooks.flat();
    frame.append(h('div', { class: 'regal-name' }, `${shelf.name} · ${all.length} Bücher, ${all.filter(b => b.read).length} gelesen`));
  }
  const body = h('div', { class: 'regal-body' });
  for (let start = 0; start < shelf.faecher.length; start += cols) {
    const row = h('div', { class: 'regal-row' });
    for (let i = start; i < Math.min(start + cols, shelf.faecher.length); i++) {
      const f = shelf.faecher[i];
      if (f.void) {
        row.append(h('div', { class: 'fach void', style: { width: f.w * ppc + 'px' } }, h('div', { style: { height: f.h * ppc + 17 + 'px' } })));
        continue;
      }
      const list = fachBooks[i] || [];
      const used = fachUsed(list, ctx.capMode || ctx.mode);
      const fach = h('div', { class: 'fach', dataset: { shelf: shelf.id, fach: i }, style: { width: f.w * ppc + 'px' } });
      const inside = h('div', { class: 'fach-in' + (ctx.showDims ? ' ruler' : ''), style: { height: f.h * ppc + 'px', '--ppc5': ppc * 5 + 'px' } });
      if (ctx.showDims) for (let cm = 5; cm < f.h; cm += 5) inside.append(h('span', { class: 'ruler-t', style: { bottom: cm * ppc + 'px' } }, cm));
      let gapDone = false;
      const addGap = () => { if (!gapDone) { gapDone = true; inside.append(h('div', { class: 'fach-gap' })); } };
      list.forEach(b => {
        const el = bookEl(b, ctx);
        if (b.heightCm > f.h + 0.01) el.classList.add('toohigh');
        if (b.anchor === 'r') addGap();
        inside.append(el);
      });
      if (list.some(b => b.anchor === 'r')) { /* Lücke steht vor dem ersten rechten Buch */ } else if (ctx.sortMode) addGap();
      if (!list.length && ctx.sortMode) inside.append(h('div', { class: 'fach-empty' }, 'hier ablegen'));
      const over = used > f.w + 0.01;
      fach.append(inside, h('div', { class: 'board' + (over ? ' over' : '') },
        h('span', { class: 'cap' }, (over ? '⚠ ' : '') + `${fmtCm(used)} / ${fmtCm(f.w)} cm`)));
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
  const ppc = ctx.ppc, BOARD = 17;
  const { cols, rows, colW, rowH } = gridDims(shelf);
  const frame = h('div', { class: `regal theme-${shelf.theme || 'white'} stair gridded`, dataset: { shelf: shelf.id } });
  const all = fachBooks.flat();
  frame.append(h('div', { class: 'regal-name' }, `${shelf.name} · ${all.length} Bücher, ${all.filter(b => b.read).length} gelesen`));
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
