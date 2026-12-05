// Profile: je Profil eine eigene IndexedDB. Profilliste liegt in localStorage (klein, synchron lesbar).
const KEY = 'br_profiles', ACT = 'br_active';
const DEF = { id: 'p1', name: 'Standard', db: 'buecherregal' }; // bestehende Daten bleiben im ersten Profil

function read() {
  try {
    const l = JSON.parse(localStorage.getItem(KEY));
    if (Array.isArray(l) && l.length && l.every(p => p.id && p.db)) return l;
  } catch { /* leer */ }
  return [{ ...DEF }];
}
const write = l => { try { localStorage.setItem(KEY, JSON.stringify(l)); } catch { /* voll */ } };

export const profiles = () => read();
export function activeProfile() {
  const l = read();
  let id = null;
  try { id = localStorage.getItem(ACT); } catch { /* */ }
  return l.find(p => p.id === id) || l[0];
}
export function switchProfile(id) {
  try { localStorage.setItem(ACT, id); } catch { /* */ }
  location.reload();
}
export function addProfile(name) {
  const l = read();
  const id = 'p' + Date.now().toString(36);
  l.push({ id, name: name.trim() || 'Profil', db: 'buecherregal-' + id });
  write(l);
  return id;
}
export function renameProfile(id, name) {
  const l = read(); const p = l.find(x => x.id === id);
  if (p && name.trim()) { p.name = name.trim(); write(l); }
}
export function deleteProfile(id) {
  const l = read(); const p = l.find(x => x.id === id);
  if (!p || l.length < 2 || activeProfile().id === id) return Promise.resolve(false);
  write(l.filter(x => x.id !== id));
  return new Promise(res => {
    const r = indexedDB.deleteDatabase(p.db);
    r.onsuccess = r.onerror = r.onblocked = () => res(true);
  });
}
