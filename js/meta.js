// Buchdaten per ISBN: Google Books (zuerst), Open Library (Fallback). Beides ohne API-Schlüssel.

function parseCm(v) {
  if (v == null) return 0;
  const m = String(v).replace(',', '.').match(/[\d.]+/);
  return m ? parseFloat(m[0]) : 0;
}

export async function lookupIsbn(isbn13) {
  const out = {
    isbn: isbn13, title: '', authors: '', pages: 0, publisher: '', year: '',
    coverUrl: '', previewLink: '', dims: null, source: '',
  };
  try {
    const r = await fetch('https://www.googleapis.com/books/v1/volumes?q=isbn:' + isbn13 + '&maxResults=3');
    if (r.ok) {
      const j = await r.json();
      const it = (j.items || [])[0];
      if (it) {
        const v = it.volumeInfo || {};
        out.title = [v.title, v.subtitle].filter(Boolean).join(': ');
        out.authors = (v.authors || []).join(', ');
        out.pages = v.pageCount || 0;
        out.publisher = v.publisher || '';
        out.year = (v.publishedDate || '').slice(0, 4);
        out.previewLink = v.previewLink || '';
        if (it.id && v.imageLinks) {
          out.coverUrl = 'https://books.google.com/books/content?id=' + it.id + '&printsec=frontcover&img=1&zoom=2';
        }
        if (v.dimensions) {
          const hh = parseCm(v.dimensions.height), ww = parseCm(v.dimensions.width), tt = parseCm(v.dimensions.thickness);
          if (hh > 5) out.dims = { h: hh, w: ww, t: tt };
        }
        out.source = 'Google Books';
      }
    }
  } catch { /* offline oder gesperrt -> Fallback */ }

  if (!out.title) {
    try {
      const r = await fetch('https://openlibrary.org/api/books?bibkeys=ISBN:' + isbn13 + '&format=json&jscmd=data');
      if (r.ok) {
        const j = await r.json();
        const v = j['ISBN:' + isbn13];
        if (v) {
          out.title = [v.title, v.subtitle].filter(Boolean).join(': ');
          out.authors = (v.authors || []).map(a => a.name).join(', ');
          out.pages = v.number_of_pages || 0;
          out.publisher = (v.publishers || []).map(p => p.name).join(', ');
          out.year = String(v.publish_date || '').slice(-4);
          if (v.cover) out.coverUrl = v.cover.large || v.cover.medium || '';
          out.source = 'Open Library';
        }
      }
    } catch { /* offline */ }
  }
  if (!out.coverUrl) out.coverUrl = 'https://covers.openlibrary.org/b/isbn/' + isbn13 + '-L.jpg?default=false';
  return out;
}

// Lädt ein Cover als Blob (falls der Server das erlaubt); sonst null -> dann wird die URL direkt angezeigt
export async function fetchCoverBlob(url) {
  if (!url) return null;
  try {
    const r = await fetch(url, { mode: 'cors' });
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
    const r = await fetch('https://www.googleapis.com/books/v1/volumes?q=' + q + '&maxResults=10&printType=books');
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
    const r = await fetch('https://openlibrary.org/search.json?limit=8&fields=title,author_name,isbn,number_of_pages_median&title=' + encodeURIComponent(title) + (surname ? '&author=' + encodeURIComponent(surname) : ''));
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
