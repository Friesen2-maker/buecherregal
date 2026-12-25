// Buchdaten per ISBN: Google Books (zuerst), Open Library (Fallback). Beides ohne API-Schlüssel.

function parseCm(v) {
  if (v == null) return 0;
  const m = String(v).replace(',', '.').match(/[\d.]+/);
  return m ? parseFloat(m[0]) : 0;
}

// Alle Internetzugriffe laufen über net(): so kann die App bei Mobilfunk nachfragen (Datensparen)
let guard = async () => true;
export const setNetGuard = f => { guard = f; };
// Optionaler Google-Books-Schlüssel (nur lokal gespeichert, nicht im Code): erhöht das Tageslimit
let gKey = '';
export const setGoogleKey = k => { gKey = String(k || '').trim(); };
export async function testGoogleKey() {
  try {
    const r = await net('https://www.googleapis.com/books/v1/volumes?q=isbn:9783551354013&maxResults=1');
    return r.ok ? 'ok' : 'HTTP ' + r.status;
  } catch (e) { return e.message || String(e); }
}
async function net(url, opts) {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) throw new Error('offline'); // kein Netz (nicht mit Mobilfunk-Sperre verwechseln)
  if (!(await guard())) throw new Error('Internetzugriff nicht erlaubt');
  if (gKey && url.startsWith('https://www.googleapis.com/books/')) url += (url.includes('?') ? '&' : '?') + 'key=' + encodeURIComponent(gKey);
  // Zeitlimit: hängende Anfragen (z. B. nach Wechsel in den Browser und zurück) dürfen die Suche nicht blockieren
  const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 10000);
  try { return await fetch(url, { ...(opts || {}), signal: ctl.signal }); }
  catch (e) { throw new Error(e && e.name === 'AbortError' ? 'Zeitüberschreitung' : (e.message || String(e))); }
  finally { clearTimeout(t); }
}

// "21 x 13,5 x 3 cm" / "8.5 x 5.5 x 1 inches" -> {h,w,t} in cm (nur plausible Werte)
export function parseDims(str) {
  const m = String(str || '').match(/([\d.,]+)\s*[x×]\s*([\d.,]+)(?:\s*[x×]\s*([\d.,]+))?\s*(cm|centimet\w*|mm|millimet\w*|in|inch\w*)?/i);
  if (!m) return null;
  const n = x => (x ? parseFloat(x.replace(',', '.')) : 0);
  let k = 1; const u = (m[4] || 'cm').toLowerCase();
  if (u.startsWith('in')) k = 2.54; else if (u.startsWith('mm') || u.startsWith('millimet')) k = 0.1;
  let [a, b, c] = [n(m[1]) * k, n(m[2]) * k, n(m[3]) * k];
  if (b > a) [a, b] = [b, a];
  if (a < 10 || a > 40 || b < 6 || b > 30) return null;
  return { h: Math.round(a * 10) / 10, w: Math.round(b * 10) / 10, t: c >= 0.3 && c <= 12 ? Math.round(c * 10) / 10 : 0 };
}
const formatFrom = s => {
  const t = String(s || '').toLowerCase();
  if (!t) return '';
  if (/klappen/.test(t)) return 'kb';
  if (/hard|gebunden|leinen|cloth/.test(t)) return 'hc';
  if (/mass market|pocket|taschenbuch|tb/.test(t)) return 'tb';
  if (/paper|softcover|broschur|trade/.test(t)) return 'pb';
  return '';
};
async function olDetails(isbn13, out) {
  try {
    const r = await net('https://openlibrary.org/api/books?bibkeys=ISBN:' + isbn13 + '&format=json&jscmd=details');
    if (!r.ok) return;
    const d = ((await r.json())['ISBN:' + isbn13] || {}).details;
    if (!d) return;
    if (!out.dims) { const x = parseDims(d.physical_dimensions); if (x) out.dims = x; }
    if (!out.formatGuess) out.formatGuess = formatFrom(d.physical_format);
    if (!out.pages && d.number_of_pages) out.pages = d.number_of_pages;
  } catch { /* offline */ }
}

// JSON holen mit Zeitlimit; null bei Fehler (Sperre/Offline/Limit). Merkt sich, ob der Zugriff verweigert wurde.
async function getJson(url, out) {
  try {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), 9000);
    const r = await net(url, { signal: ctl.signal });
    clearTimeout(t);
    if (!r.ok) { out.httpErr = r.status; return null; }
    out.reached = true; // mindestens eine Datenbank hat geantwortet
    return await r.json();
  } catch (e) {
    if (/nicht erlaubt/.test(e.message)) out.blocked = true; else out.netErr = true;
    return null;
  }
}
export const isbn13to10 = i => {
  if (!/^978\d{10}$/.test(i)) return '';
  const b = i.slice(3, 12);
  let s = 0; for (let k = 0; k < 9; k++) s += (10 - k) * +b[k];
  const c = (11 - (s % 11)) % 11;
  return b + (c === 10 ? 'X' : c);
};
function fromGoogle(items, isbn13, out, loose) {
  const i10 = isbn13to10(isbn13);
  const hit = (items || []).find(it => ((it.volumeInfo || {}).industryIdentifiers || []).some(x => x.identifier === isbn13 || x.identifier === i10));
  const it = hit || (loose ? (items || [])[0] : null);
  if (!it) return false;
  const v = it.volumeInfo || {};
  if (!v.title) return false;
  out.title = [v.title, v.subtitle].filter(Boolean).join(': ');
  out.authors = (v.authors || []).join(', ');
  out.pages = v.pageCount || 0;
  out.publisher = v.publisher || '';
  out.year = (v.publishedDate || '').slice(0, 4);
  out.previewLink = v.previewLink || '';
  out.description = cleanText(v.description);
  if (it.id && v.imageLinks) out.coverUrl = 'https://books.google.com/books/content?id=' + it.id + '&printsec=frontcover&img=1&zoom=2';
  if (v.dimensions) {
    const hh = parseCm(v.dimensions.height), ww = parseCm(v.dimensions.width), tt = parseCm(v.dimensions.thickness);
    if (hh > 5) out.dims = { h: hh, w: ww, t: tt };
  }
  out.source = 'Google Books';
  return true;
}
// "Nachname, Vorname [Verfasser]" -> "Vorname Nachname"
const dnbName = s => {
  const t = String(s).replace(/\s*\[[^\]]*\]?\s*$/, '').trim();
  const m = t.match(/^([^,]+),\s*(.+)$/);
  return m ? m[2] + ' ' + m[1] : t;
};
async function fromDnb(isbn13, out) {
  try {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), 9000);
    const r = await net('https://services.dnb.de/sru/dnb?version=1.1&operation=searchRetrieve&recordSchema=oai_dc&maximumRecords=1&query=num%3D' + isbn13, { signal: ctl.signal });
    clearTimeout(t);
    if (!r.ok) return false;
    const doc = new DOMParser().parseFromString(await r.text(), 'text/xml');
    const all = n => [...doc.getElementsByTagNameNS('*', n)].map(e => e.textContent.trim()).filter(Boolean);
    const title = all('title')[0];
    if (!title) return false;
    out.title = title.split(' / ')[0].replace(/^\[[^\]]*\]\s*;\s*/, '');
    out.authors = all('creator').filter(c => /Verfasser|Autor/i.test(c) || !/\[/.test(c)).map(dnbName).join(', ');
    out.publisher = (all('publisher')[0] || '').replace(/^[^:]+:\s*/, '');
    out.year = (all('date')[0] || '').slice(0, 4);
    out.source = 'Deutsche Nationalbibliothek';
    return true;
  } catch { return false; }
}

export async function lookupIsbn(isbn13) {
  const out = {
    isbn: isbn13, title: '', authors: '', pages: 0, publisher: '', year: '',
    coverUrl: '', previewLink: '', dims: null, formatGuess: '', source: '', description: '',
    blocked: false, netErr: false, httpErr: 0, reached: false,
  };
  const i10 = isbn13to10(isbn13);
  const G = 'https://www.googleapis.com/books/v1/volumes?maxResults=5&q=';
  // 1) Google Books: mehrere Schreibweisen der Suche (deutsche Titel sind oft nur unter ISBN-10 oder per Freitext auffindbar)
  const queries = ['isbn:' + isbn13, isbn13, ...(i10 ? ['isbn:' + i10] : [])];
  for (const q of queries) {
    const j = await getJson(G + q, out);
    if (j && fromGoogle(j.items, isbn13, out, q.startsWith('isbn:'))) break;
    if (out.blocked) break;
  }

  // 2) Maße/Einband von Open Library ergänzen, wenn Google keine Maße kennt
  if (!out.blocked && (!out.dims || !out.formatGuess)) await olDetails(isbn13, out);

  // 3) Open Library: Buchdaten
  if (!out.title && !out.blocked) {
    const j = await getJson('https://openlibrary.org/api/books?bibkeys=ISBN:' + isbn13 + '&format=json&jscmd=data', out);
    const v = j && j['ISBN:' + isbn13];
    if (v && v.title) {
      out.title = [v.title, v.subtitle].filter(Boolean).join(': ');
      out.authors = (v.authors || []).map(a => a.name).join(', ');
      out.pages = v.number_of_pages || 0;
      out.publisher = (v.publishers || []).map(p => p.name).join(', ');
      out.year = String(v.publish_date || '').slice(-4);
      if (v.cover) out.coverUrl = v.cover.large || v.cover.medium || '';
      out.source = 'Open Library';
    }
  }
  // 4) Open Library Suche (findet teils Ausgaben, die das Detail-Interface nicht kennt)
  if (!out.title && !out.blocked) {
    const j = await getJson('https://openlibrary.org/search.json?isbn=' + isbn13 + '&limit=1&fields=title,subtitle,author_name,publisher,number_of_pages_median,first_publish_year,cover_i', out);
    const d = j && (j.docs || [])[0];
    if (d && d.title) {
      out.title = [d.title, d.subtitle].filter(Boolean).join(': ');
      out.authors = (d.author_name || []).join(', ');
      out.pages = d.number_of_pages_median || 0;
      out.publisher = (d.publisher || [])[0] || '';
      out.year = String(d.first_publish_year || '');
      if (d.cover_i) out.coverUrl = 'https://covers.openlibrary.org/b/id/' + d.cover_i + '-L.jpg';
      out.source = 'Open Library';
    }
  }
  // 5) Deutsche Nationalbibliothek (alle Bücher im deutschen Buchhandel; Browser-Zugriff nicht garantiert)
  if (!out.title && !out.blocked) await fromDnb(isbn13, out);

  if (!out.coverUrl) out.coverUrl = 'https://covers.openlibrary.org/b/isbn/' + isbn13 + '-L.jpg?default=false';
  return out;
}

const cleanText = t => String(t || '').replace(/<br\s*\/?>|<\/p>/gi, '\n').replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&nbsp;/g, ' ').replace(/\n{3,}/g, '\n\n').trim();

// Prüft, ob unter der Adresse wirklich ein Bild (nicht nur ein Platzhalter) liegt
export async function imageOk(url, minW = 80) {
  if (!(await guard())) return false;
  return new Promise(res => {
    const im = new Image();
    const t = setTimeout(() => { im.src = ''; res(false); }, 7000);
    im.onload = () => { clearTimeout(t); res(im.naturalWidth >= minW && im.naturalHeight >= minW * 1.2); };
    im.onerror = () => { clearTimeout(t); res(false); };
    im.src = url;
  });
}

// Weitere Cover-Quellen für eine ISBN: Open Library, Buchhandels-Datenbank (DNB/MVB) – ohne Gewähr, nicht jedes Buch ist dort
export const extraCoverUrls = isbn13 => [
  'https://covers.openlibrary.org/b/isbn/' + isbn13 + '-L.jpg?default=false',
  'https://portal.dnb.de/opac/mvb/cover?isbn=' + isbn13,
];

// Liefert die erste Adresse, hinter der wirklich ein Bild liegt (zuerst die bevorzugte)
export async function bestCover(isbn13, preferred) {
  for (const u of [preferred, ...extraCoverUrls(isbn13)].filter(Boolean)) if (await imageOk(u)) return u;
  return '';
}

// Alle auffindbaren Cover (auch andere Ausgaben) zur Auswahl
export async function coverChoices(isbn13, title, authors) {
  const cand = [];
  const add = (url, label) => { if (url && !cand.some(c => c.url === url)) cand.push({ url, label }); };
  try {
    const qs = [];
    if (isbn13) qs.push('isbn:' + isbn13);
    const surname = norm((authors || '').split(',')[0]).split(' ').pop();
    if (title) qs.push('intitle:' + encodeURIComponent('"' + title.split(/[:(]/)[0].trim() + '"') + (surname ? '+inauthor:' + encodeURIComponent(surname) : ''));
    for (const q of qs) {
      const r = await net('https://www.googleapis.com/books/v1/volumes?q=' + q + '&maxResults=12&printType=books');
      if (!r.ok) continue;
      const j = await r.json();
      for (const it of j.items || []) {
        const v = it.volumeInfo || {};
        if (!it.id || !v.imageLinks) continue;
        add('https://books.google.com/books/content?id=' + it.id + '&printsec=frontcover&img=1&zoom=2', [v.publisher, (v.publishedDate || '').slice(0, 4), v.language].filter(Boolean).join(' · ') || 'Google Books');
      }
    }
  } catch { /* offline */ }
  if (isbn13) extraCoverUrls(isbn13).forEach((u, i) => add(u, i ? 'Buchhandel (DNB)' : 'Open Library'));
  const ok = await Promise.all(cand.map(c => imageOk(c.url).then(v => v ? c : null)));
  return ok.filter(Boolean);
}

// Lädt ein Cover als Blob (falls der Server das erlaubt); sonst null -> dann wird die URL direkt angezeigt
export async function fetchCoverBlob(url) {
  if (!url) return null;
  try {
    const r = await net(url, { mode: 'cors' });
    if (!r.ok) return null;
    const b = await r.blob();
    if (!b.type.startsWith('image/') || b.size < 2500) return null;
    return b;
  } catch { return null; }
}

const norm = s => String(s || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();

// Sucht ein Buch ohne ISBN über Titel + Autor:in. Liefert nur Treffer, deren Titel passt und die eine ISBN-13 haben.
export async function searchBook(title, authors) {
  const t = norm(title);
  if (!t) return null;
  const surname = norm((authors || '').split(',')[0]).split(' ').pop();
  const titleOk = x => { const n = norm(x); return n.includes(t) || t.includes(n); };
  const authOk = a => !surname || norm(a).includes(surname);
  try {
    const q = 'intitle:' + encodeURIComponent('"' + title + '"') + (surname ? '+inauthor:' + encodeURIComponent(surname) : '');
    const r = await net('https://www.googleapis.com/books/v1/volumes?q=' + q + '&maxResults=10&printType=books');
    if (r.ok) {
      const j = await r.json();
      let best = null;
      for (const it of j.items || []) {
        const v = it.volumeInfo || {};
        const id13 = (v.industryIdentifiers || []).find(x => x.type === 'ISBN_13');
        if (!id13 || !titleOk(v.title) || !authOk((v.authors || []).join(' '))) continue;
        const cand = { it, v, isbn: id13.identifier, de: v.language === 'de' };
        if (!best || (cand.de && !best.de)) best = cand;
      }
      if (best) {
        const { it, v } = best;
        return {
          isbn: best.isbn, title: v.title || '', authors: (v.authors || []).join(', '), pages: v.pageCount || 0,
          previewLink: v.previewLink || '', source: 'Google Books',
          coverUrl: v.imageLinks && it.id ? 'https://books.google.com/books/content?id=' + it.id + '&printsec=frontcover&img=1&zoom=2' : '',
        };
      }
    }
  } catch { /* offline */ }
  try {
    const r = await net('https://openlibrary.org/search.json?limit=8&fields=title,author_name,isbn,number_of_pages_median&title=' + encodeURIComponent(title) + (surname ? '&author=' + encodeURIComponent(surname) : ''));
    if (r.ok) {
      const j = await r.json();
      for (const d of j.docs || []) {
        const i13 = (d.isbn || []).find(x => x.length === 13);
        if (i13 && titleOk(d.title) && authOk((d.author_name || []).join(' '))) {
          return { isbn: i13, title: d.title, authors: (d.author_name || []).join(', '), pages: d.number_of_pages_median || 0, previewLink: '', coverUrl: '', source: 'Open Library' };
        }
      }
    }
  } catch { /* offline */ }
  return null;
}

// Titel einer Autor:in (Google Books, nur Bücher mit ISBN-13; Treffer können unvollständig oder doppelt sein)
// lang: 'de' | 'en' | 'all'
export async function searchAuthor(name, lang = 'all') {
  const n = norm(name);
  if (!n) return [];
  const surname = n.split(' ').pop();
  const out = new Map();
  const langs = lang === 'all' ? ['de', 'en', ''] : [lang];
  let source = 'Google Books', err = '', olOk = false;
  for (const lg of langs) {
    try {
      const r = await net('https://www.googleapis.com/books/v1/volumes?q=' + encodeURIComponent('inauthor:"' + name + '"') + '&maxResults=40&printType=books&orderBy=relevance' + (lg ? '&langRestrict=' + lg : ''));
      if (!r.ok) { err = 'HTTP ' + r.status; continue; }
      const j = await r.json();
      for (const it of j.items || []) {
        const v = it.volumeInfo || {};
        const id13 = (v.industryIdentifiers || []).find(x => x.type === 'ISBN_13');
        if (!id13 || !v.title || !(v.authors || []).some(a => norm(a).includes(surname))) continue;
        if (lg && lg !== 'all' && v.language && v.language !== lg) continue;
        const key = norm(v.title.split(/[:(]/)[0]) + '|' + (v.language || '');
        if (out.has(key)) continue;
        out.set(key, {
          isbn: id13.identifier, title: v.title, authors: (v.authors || []).join(', '), pages: v.pageCount || 0, lang: v.language || '',
          coverUrl: v.imageLinks && it.id ? 'https://books.google.com/books/content?id=' + it.id + '&printsec=frontcover&img=1&zoom=1' : '',
          year: (v.publishedDate || '').slice(0, 4), link: (v.infoLink || '').replace(/^http:/, 'https:'),
        });
      }
    } catch (e) { err = e.message || String(e); }
  }
  // Ersatz: Open Library, wenn Google nichts liefert (z. B. HTTP 429 = Tageslimit)
  if (!out.size) {
    const OL = { de: 'ger', en: 'eng' };
    for (const lg of langs) {
      try {
        const olUrl = k => 'https://openlibrary.org/search.json?' + k + '=' + encodeURIComponent(name) + '&sort=new&limit=60' + (OL[lg] ? '&language=' + OL[lg] : '') + '&fields=title,author_name,isbn,first_publish_year,cover_i,number_of_pages_median';
        let r = await net(olUrl('author'));
        if (!r.ok) { err = err || 'HTTP ' + r.status; continue; }
        olOk = true;
        let j = await r.json();
        if (!(j.docs || []).length) { r = await net(olUrl('q')); if (r.ok) j = await r.json(); } // Schreibweise „D.C.“ vs. „D. C.“
        for (const d of j.docs || []) {
          const isbn = (d.isbn || []).find(x => /^97[89]\d{10}$/.test(x));
          if (!isbn || !d.title || !(d.author_name || []).some(a => norm(a).includes(surname))) continue;
          const key = norm(d.title.split(/[:(]/)[0]) + '|' + lg;
          if (out.has(key)) continue;
          out.set(key, { isbn, title: d.title, authors: (d.author_name || []).slice(0, 2).join(', '), pages: d.number_of_pages_median || 0, lang: OL[lg] ? lg : '',
            coverUrl: d.cover_i ? 'https://covers.openlibrary.org/b/id/' + d.cover_i + '-M.jpg' : '', year: d.first_publish_year ? String(d.first_publish_year) : '', link: 'https://openlibrary.org/isbn/' + isbn });
        }
        source = 'Open Library';
      } catch (e) { err = err || e.message || String(e); }
    }
  }
  const list = [...out.values()].sort((a, b) => (b.year || '').localeCompare(a.year || '')).slice(0, 60);
  list.source = out.size ? source : ''; list.err = out.size ? '' : err; list.olOk = olOk;
  return list;
}

// Erkunden: neueste Bücher zu einem Genre/Suchbegriff. q = fertige Suchanfrage, z. B. subject:romance
// Google Books zuerst (ohne Schlüssel, oft HTTP 429 = Tageslimit); dann Open Library als Ersatz.
async function exploreGoogle(q, lang, start) {
  const url = 'https://www.googleapis.com/books/v1/volumes?q=' + encodeURIComponent(q) + '&orderBy=newest&printType=books&maxResults=20&startIndex=' + start + (lang && lang !== 'all' ? '&langRestrict=' + lang : '');
  const r = await net(url);
  if (!r.ok) throw new Error('HTTP ' + r.status);
  const j = await r.json();
  const raw = j.items || [], items = [];
  for (const it of raw) {
    const v = it.volumeInfo || {};
    const id13 = (v.industryIdentifiers || []).find(x => x.type === 'ISBN_13');
    if (!id13 || !v.title) continue;
    items.push({
      isbn: id13.identifier, title: v.title, authors: (v.authors || []).join(', '), pages: v.pageCount || 0, lang: v.language || '',
      coverUrl: v.imageLinks && it.id ? 'https://books.google.com/books/content?id=' + it.id + '&printsec=frontcover&img=1&zoom=1' : '',
      year: (v.publishedDate || '').slice(0, 4),
    });
  }
  return { items, more: raw.length >= 20, source: 'Google Books' };
}
async function exploreOpenLib(q, lang, start) {
  const OL = { de: 'ger', en: 'eng' };
  const url = 'https://openlibrary.org/search.json?q=' + encodeURIComponent(q) + '&sort=new&limit=20&offset=' + start + (OL[lang] ? '&language=' + OL[lang] : '')
    + '&fields=title,author_name,isbn,first_publish_year,cover_i,number_of_pages_median';
  const r = await net(url);
  if (!r.ok) throw new Error('HTTP ' + r.status);
  const j = await r.json();
  const raw = j.docs || [], items = [];
  for (const d of raw) {
    const isbn = (d.isbn || []).find(x => /^97[89]\d{10}$/.test(x));
    if (!isbn || !d.title) continue;
    items.push({
      isbn, title: d.title, authors: (d.author_name || []).slice(0, 2).join(', '), pages: d.number_of_pages_median || 0, lang: '',
      coverUrl: d.cover_i ? 'https://covers.openlibrary.org/b/id/' + d.cover_i + '-M.jpg' : 'https://covers.openlibrary.org/b/isbn/' + isbn + '-M.jpg?default=false',
      year: d.first_publish_year ? String(d.first_publish_year) : '',
    });
  }
  return { items, more: raw.length >= 20, source: 'Open Library' };
}
export async function exploreBooks(q, lang = 'de', start = 0) {
  let res, gErr = '';
  try { res = await exploreGoogle(q, lang, start); } catch (e) { gErr = e.message || String(e); }
  if (!res || (!res.items.length && start === 0)) {
    try { const o = await exploreOpenLib(q, lang, start); if (o.items.length || !res) res = o; } catch (e) { if (!res) throw new Error((gErr ? 'Google: ' + gErr + '; ' : '') + 'Open Library: ' + (e.message || e)); }
  }
  const seen = new Set();
  res.items = res.items.filter(x => { const k = norm(x.title.split(/[:(]/)[0]) + '|' + norm((x.authors || '').split(',')[0]); if (seen.has(k)) return false; seen.add(k); return true; });
  return res;
}

// Ausgaben eines Titels in einer Sprache (z. B. deutsche Übersetzung eines englischen Buchs). Übersetzungen tragen oft einen anderen Titel – dann findet das nichts.
export async function searchEditions(title, authors, lang = 'de') {
  const t = String(title || '').split(/[:(]/)[0].trim();
  const surname = norm((authors || '').split(',')[0]).split(' ').pop();
  if (!t) return [];
  const out = [];
  try {
    const q = 'intitle:' + encodeURIComponent('"' + t + '"') + (surname ? '+inauthor:' + encodeURIComponent(surname) : '');
    const r = await net('https://www.googleapis.com/books/v1/volumes?q=' + q + '&maxResults=20&printType=books&langRestrict=' + lang);
    if (!r.ok) return out;
    const j = await r.json();
    const seen = new Set();
    for (const it of j.items || []) {
      const v = it.volumeInfo || {};
      const id13 = (v.industryIdentifiers || []).find(x => x.type === 'ISBN_13');
      if (!id13 || !v.title || seen.has(id13.identifier) || (v.language && v.language !== lang)) continue;
      if (surname && !(v.authors || []).some(a => norm(a).includes(surname))) continue;
      seen.add(id13.identifier);
      out.push({ isbn: id13.identifier, title: v.title, authors: (v.authors || []).join(', '), pages: v.pageCount || 0, lang: v.language || lang,
        coverUrl: v.imageLinks && it.id ? 'https://books.google.com/books/content?id=' + it.id + '&printsec=frontcover&img=1&zoom=1' : '', year: (v.publishedDate || '').slice(0, 4) });
    }
  } catch { /* offline */ }
  return out;
}

// Weitere Bände einer Reihe (Google Books; nur mit ISBN-13, nach Titel/Untertitel gefiltert, Treffer können unvollständig sein)
export async function searchSeries(series, authors) {
  const sn = norm(series);
  if (!sn) return [];
  const surname = norm((authors || '').split(',')[0]).split(' ').pop();
  const out = new Map();
  try {
    const q = encodeURIComponent('"' + series + '"') + (surname ? '+inauthor:' + encodeURIComponent(surname) : '');
    const r = await net('https://www.googleapis.com/books/v1/volumes?q=' + q + '&maxResults=40&printType=books&langRestrict=de');
    if (r.ok) {
      const j = await r.json();
      for (const it of j.items || []) {
        const v = it.volumeInfo || {};
        const id13 = (v.industryIdentifiers || []).find(x => x.type === 'ISBN_13');
        if (!id13 || !v.title) continue;
        const full = norm(v.title + ' ' + (v.subtitle || ''));
        if (!full.includes(sn) && !norm(v.description || '').includes(sn)) continue;
        const m = (v.title + ' ' + (v.subtitle || '')).match(/(?:band|bd\.?|teil|#|vol\.?)\s*(\d{1,2})\b/i);
        const key = norm(v.title.split(/[:(]/)[0]);
        if (out.has(key)) continue;
        out.set(key, { isbn: id13.identifier, title: v.title, authors: (v.authors || []).join(', '), no: m ? +m[1] : 0, pages: v.pageCount || 0,
          coverUrl: v.imageLinks && it.id ? 'https://books.google.com/books/content?id=' + it.id + '&printsec=frontcover&img=1&zoom=1' : '' });
      }
    }
  } catch { /* offline */ }
  return [...out.values()].sort((a, b) => (a.no || 99) - (b.no || 99));
}
