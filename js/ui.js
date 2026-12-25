// Gemeinsame UI-Bausteine: Toast, Sheet (Dialog von unten), Bestätigung
import { h } from './util.js';

export function toast(msg, ms = 2600) {
  const t = h('div', { class: 'toast' }, msg);
  document.body.append(t);
  setTimeout(() => t.classList.add('show'), 10);
  setTimeout(() => { t.classList.remove('show'); setTimeout(() => t.remove(), 300); }, ms);
}

// Android-Zurück-Taste schließt das oberste Sheet.
// Solange mindestens ein Sheet offen ist, liegt genau EIN Marker-Eintrag im Verlauf.
const stack = [];
let ignorePop = 0;
const marked = () => !!(history.state && history.state.sheet);
let popConsumed = false;
// true, wenn der letzte popstate zu einem Fenster (Sheet) gehörte und nicht zur Seitennavigation
export const popWasSheet = () => popConsumed;
window.addEventListener('popstate', () => {
  popConsumed = false;
  if (ignorePop > 0) {
    popConsumed = true;
    ignorePop--;
    if (stack.length && !marked()) history.pushState({ sheet: true }, '');
    return;
  }
  const top = stack[stack.length - 1];
  if (top) {
    popConsumed = true;
    top.close(true, true);
    if (stack.length && !marked()) history.pushState({ sheet: true }, '');
  }
});
function releaseMarker() {
  setTimeout(() => {
    if (!stack.length && marked()) { ignorePop++; history.back(); }
  }, 0);
}

export function sheet({ title, body, actions = [], onClose, wide = false, cls = '', floating = false }) {
  const back = h('div', { class: 'sheet-back' + (floating ? ' floating' : '') });
  const box = h('div', { class: 'sheet' + (wide ? ' wide' : '') + (cls ? ' ' + cls : '') });
  let closed = false;
  const api = { el: back, box, close };
  function close(cancel, fromPop) {
    if (closed) return;
    closed = true;
    const i = stack.indexOf(api);
    if (i >= 0) stack.splice(i, 1);
    back.remove();
    if (!document.querySelector('.sheet-back')) document.body.classList.remove('noscroll');
    if (!fromPop) releaseMarker();
    if (cancel) onClose?.();
  }
  const head = h('div', { class: 'sheet-head' }, h('h2', {}, title),
    h('span', { class: 'head-btns' },
      floating ? h('button', { class: 'icon-btn', 'aria-label': 'Einklappen', title: 'Ein-/ausklappen', onclick: () => box.classList.toggle('collapsed') }, '▾') : null,
      h('button', { class: 'icon-btn', 'aria-label': 'Schließen', onclick: () => close(true) }, '✕')));
  if (floating) {
    // Fenster am Kopf verschiebbar (Maus und Finger); der Hintergrund bleibt bedienbar
    head.classList.add('drag-head');
    head.addEventListener('pointerdown', e => {
      if (e.target.closest('button') || e.button > 0) return;
      const r = box.getBoundingClientRect();
      const ox = e.clientX - r.left, oy = e.clientY - r.top;
      box.classList.add('moved');
      box.style.left = r.left + 'px'; box.style.top = r.top + 'px';
      head.setPointerCapture?.(e.pointerId);
      const mv = ev => {
        const w = box.offsetWidth, hh = box.offsetHeight;
        box.style.left = Math.max(-w + 80, Math.min(innerWidth - 80, ev.clientX - ox)) + 'px';
        box.style.top = Math.max(0, Math.min(innerHeight - 40, ev.clientY - oy)) + 'px';
      };
      const up = () => { head.removeEventListener('pointermove', mv); head.removeEventListener('pointerup', up); head.removeEventListener('pointercancel', up); };
      head.addEventListener('pointermove', mv); head.addEventListener('pointerup', up); head.addEventListener('pointercancel', up);
      e.preventDefault();
    });
  }
  const bodyEl = h('div', { class: 'sheet-body' }, body);
  box.append(head, bodyEl);
  if (actions.length) {
    box.append(h('div', { class: 'sheet-foot' }, actions.map(a =>
      h('button', { class: 'btn ' + (a.kind || ''), onclick: () => a.onclick?.(close) }, a.label))));
  }
  back.append(box);
  document.body.append(back);
  if (!floating) document.body.classList.add('noscroll');
  if (!marked()) history.pushState({ sheet: true }, '');
  stack.push(api);
  if (!floating) back.addEventListener('mousedown', e => { if (e.target === back) close(true); });
  api.body = bodyEl;
  return api;
}

export function confirmDlg(msg, okLabel = 'OK', danger = false) {
  return new Promise(res => {
    let done = false;
    const fin = v => { if (!done) { done = true; res(v); } };
    sheet({
      title: 'Bestätigen',
      body: h('p', {}, msg),
      actions: [
        { label: 'Abbrechen', onclick: c => { fin(false); c(); } },
        { label: okLabel, kind: danger ? 'danger' : 'primary', onclick: c => { fin(true); c(); } },
      ],
      onClose: () => fin(false),
    });
  });
}

// Dauerhafte Statusmeldung (selbst entfernen: el.remove())
export function toastKeep(msg) {
  const t = h('div', { class: 'toast' }, msg);
  document.body.append(t);
  requestAnimationFrame(() => t.classList.add('show'));
  return t;
}
