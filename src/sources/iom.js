import { makeId, enrich, stripHtml, canonicalCountries } from '../normalize.js';

// IOM (International Organization for Migration, UN agency) posts its country
// offices' tenders, EOIs and RFPs on iom.int/procurement-opportunities. Plain
// HTTP clients get 403, so this is a browser source (src/browser.js) fetched
// on the Mac relay. The page is a Drupal view, 10 rows per page, newest
// publication first, `?page=N` (0-based; the bare URL is page 0). Each row:
//   <ul class="table-row"> h2 title link, h3 reference no., attachments,
//   <span data-preamble="Category|Country|Publication Date|Closing Date">
// Country is IOM's own upper-case field ("SOMALIA"); ISO closing date.
// We keep rows with a closing date >= today in East Africa only, and read
// pages until one has nothing open (max MAX_PAGES, pause between pages).
// The same notice is sometimes listed twice under two slugs (re-upload), so
// rows collapse by reference number. robots.txt allows the page.
export const LIST_URL = 'https://www.iom.int/procurement-opportunities';
const BASE = 'https://www.iom.int';
const SOURCE = 'IOM (International Organization for Migration)';
const MAX_PAGES = 5;
const PAUSE_MS = 3000;

function clean(s = '') {
  return stripHtml(s)
    .replace(/&amp;/g, '&').replace(/&#0?39;|&rsquo;/g, "'").replace(/&quot;/g, '"').replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ').trim();
}

// All rows on a page (open or closed, any country). Throws if the layout changed.
export function parseIomPage(html) {
  if (!/data-preamble="Closing Date"/.test(html)) {
    throw new Error('IOM: procurement rows not found (page layout changed?)');
  }
  const out = [];
  for (const row of html.split('<ul class="table-row">').slice(1)) {
    const field = (k) => clean(row.match(new RegExp(`data-preamble="${k}" class="data">([^<]*)<`))?.[1] ?? '');
    const link = row.match(/<h2[^>]*>\s*<a href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/);
    if (!link) continue;
    const closing = field('Closing Date').match(/^\d{4}-\d{2}-\d{2}$/)?.[0] ?? null;
    const posted = field('Publication Date').match(/^\d{4}-\d{2}-\d{2}$/)?.[0] ?? null;
    out.push({
      title: clean(link[2]),
      url: link[1].startsWith('http') ? link[1] : BASE + link[1],
      ref: clean(row.match(/<h3[^>]*class="h2 label"[^>]*>([\s\S]*?)<\/h3>/)?.[1] ?? ''),
      category: field('Category'),
      countryField: field('Country'),
      posted,
      deadline: closing,
    });
  }
  return out;
}

// Open (deadline >= today) East Africa rows, one per reference.
export function openEaRows(rows, today = new Date().toISOString().slice(0, 10)) {
  const seen = new Set();
  const out = [];
  for (const r of rows) {
    if (!r.deadline || r.deadline < today) continue; // never invent a deadline
    const countries = canonicalCountries([r.countryField]);
    if (countries.length !== 1) continue;
    const key = r.ref || r.url;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ ...r, country: countries[0] });
  }
  return out;
}

export function toIomRecord(r) {
  const isCall = /call for (proposals|applications|concept notes)|\bgrants?\b/i.test(r.title);
  const rec = enrich({
    id: makeId('iom', r.ref || r.url),
    source: SOURCE,
    funder: `IOM ${r.country}`,
    title: r.title.slice(0, 300),
    url: r.url,
    summary: `${isCall ? 'Call for proposals' : 'Procurement notice'} from the International Organization for Migration (IOM, UN migration agency), ${r.country} office.${r.ref ? ` Reference ${r.ref}.` : ''}${r.category ? ` Category: ${r.category}.` : ''} Published ${r.posted ?? 'n/a'}.`,
    countries: [r.country],
    type: isCall ? 'grant' : 'tender',
    deadline: r.deadline,
    raw: { ref: r.ref, category: r.category, posted: r.posted, country: r.countryField },
  });
  rec.countries = [r.country];
  rec.deadline = r.deadline;
  return rec;
}

const sleep = (ms) => new Promise((res) => setTimeout(res, ms));

// Browser source: runs on the Mac relay only (iom.int 403s plain HTTP).
export async function fetchIom({ today = new Date().toISOString().slice(0, 10) } = {}) {
  const { browserFetch } = await import('../browser.js');
  const all = [];
  for (let p = 0; p < MAX_PAGES; p++) {
    if (p) await sleep(PAUSE_MS);
    const url = p ? `${LIST_URL}?page=${p}` : LIST_URL;
    const { status, html } = await browserFetch(url, { waitFor: 'ul.table-row' });
    if (status !== 200) {
      if (p === 0) throw new Error(`IOM HTTP ${status}`);
      break;
    }
    let rows;
    try { rows = parseIomPage(html); } catch (e) { if (p === 0) throw e; break; }
    all.push(...rows);
    if (!rows.some((r) => r.deadline && r.deadline >= today)) break;
  }
  return openEaRows(all, today).map(toIomRecord);
}
