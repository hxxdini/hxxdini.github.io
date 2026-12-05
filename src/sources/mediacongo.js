import { makeId, enrich, stripHtml, canonicalCountry } from '../normalize.js';
import { fetchRetry, BROWSER_UA } from '../http.js';

// mediacongo.net "Appels d'offres": the DR Congo's main tender board. Buyers
// pay to post certified notices: ministries and their project units (PDSS,
// STAR-RDC, PAAF, CGPMP), state firms (SNEL, SODIMICO, FONAREV), banks
// (Equity BCDC), NGOs (SANRU), donors (GIZ, Enabel). ~10 new a day, none of
// them on any other source we read, and our first DR Congo government feed.
//
// The list (/appels.html, then /appels-search--tri-appels_recents-page-N.html)
// is a server-rendered table: Objet (title + AOF id), Organisme, Lieu,
// Publié (dd.mm.yyyy). The first cell's class is the site's own status:
// clas1 "En cours", clas2 "Moins de 3 jours", clas3 "Expirée", clas4 "Non
// précisé". Only clas1/clas2 are kept.
//
// Deadlines: the advert itself is a scanned image on the detail page, with no
// deadline anywhere in the HTML (checked 5 details on 2026-12-05). So deadline
// stays null (never invented); the site shows null-deadline leads for 14 days
// from first sight, and the board's own status decides whether we list it.
//
// Country: the board is DR Congo-only, so Lieu is a DRC city/province unless it
// names another country in it ("Nairobi (Kenya)" -> Kenya). Brazzaville
// (Republic of Congo) and other non-EA places are dropped.
// Clarification answers, cancellations and award results are not
// opportunities and are skipped. robots.txt: Crawl-delay 10, so 10s between
// pages; no detail fetches.
export const LIST_URL = 'https://www.mediacongo.net/appels.html';
const BASE = 'https://www.mediacongo.net/';
const pageUrl = (n) => (n === 1 ? LIST_URL : `${BASE}appels-search--tri-appels_recents-page-${n}.html`);
const SOURCE = 'Mediacongo tenders (DR Congo)';
const PAUSE_MS = 10000;
const MAX_PAGES = 5;

const FOREIGN = /\b(brazzaville|pointe[- ]noire|congo[- ]brazzaville|r[ée]publique du congo|angola|luanda|zambi[ae]|lusaka|cameroun|douala|yaound[ée]|c[ôo]te d.ivoire|abidjan|s[ée]n[ée]gal|dakar|france|paris|belgique|bruxelles|gabon|libreville|afrique du sud|johannesburg|nig[ée]ria|ghana|maroc|tunisie)\b/i;
const NOT_A_CALL = /^(?:r[ée]ponses? aux (?:demandes de )?(?:clarifications?|questions)|avis d.annulation|annulation|r[ée]sultats?\b|avis d.attribution|attribution|proc[èe]s[- ]verbal|pv d)/i;

function decode(s = '') {
  return s
    .replace(/&#0?39;|&apos;|&#8217;|&rsquo;/g, "'")
    .replace(/&#8211;|&ndash;/g, '–')
    .replace(/&quot;/g, '"')
    .replace(/&nbsp;?/g, ' ')
    .replace(/&amp;/g, '&');
}

function clean(s = '') {
  return stripHtml(decode(s)).replace(/\s+/g, ' ').trim();
}

// "04.12.2026" -> "2026-12-04"
export function parseMcDate(s) {
  const m = String(s ?? '').match(/^(\d{2})\.(\d{2})\.(\d{4})$/);
  return m ? `${m[3]}-${m[2]}-${m[1]}` : null;
}

// Lieu field -> canonical countries ([] = outside East Africa, drop).
export function lieuCountries(lieu) {
  const parts = String(lieu ?? '').split(/[(),]| et /).map((p) => p.trim()).filter(Boolean);
  const ea = [...new Set(parts.map(canonicalCountry).filter(Boolean))];
  if (ea.length) return ea;
  if (FOREIGN.test(lieu ?? '')) return [];
  return ['DR Congo'];
}

export function parseMcList(html) {
  if (!/class="table_datas"/.test(html)) {
    throw new Error('Mediacongo: tender table not found (page layout changed?)');
  }
  const rows = html.match(/<tr>\s*<td class="tdclas\s+clas\d"[\s\S]*?<\/tr>/g) ?? [];
  const out = [];
  for (const row of rows) {
    const status = row.match(/tdclas\s+(clas\d)/)[1];
    const cells = row.match(/<td[^>]*>[\s\S]*?<\/td>/g) ?? [];
    if (cells.length < 5) continue;
    const href = row.match(/href="(appel-societe-(\d+)_[^"]+)"/);
    if (!href) continue;
    const extension = /Extension de date/i.test(cells[1]);
    const title = clean(cells[1].match(/<strong>([\s\S]*?)<\/strong>/)?.[1] ?? '');
    const ref = clean(cells[1].match(/format_id_emploi">([^<]*)</)?.[1] ?? '') || `AOF${href[2]}`;
    out.push({
      id: href[2],
      ref,
      status,
      open: status === 'clas1' || status === 'clas2',
      extension,
      title,
      buyer: clean(cells[2]) || null,
      lieu: clean(cells[3]) || null,
      published: parseMcDate(clean(cells[4])),
      url: new URL(href[1], BASE).href,
    });
  }
  return out;
}

export function toRecord(row) {
  if (!row.open || !row.title || NOT_A_CALL.test(row.title)) return null;
  const countries = lieuCountries(row.lieu);
  if (!countries.length) return null;
  const title = row.buyer && !row.title.toLowerCase().includes(row.buyer.toLowerCase())
    ? `${row.title} – ${row.buyer}` : row.title;
  const rec = enrich({
    id: makeId('mediacongo', row.id),
    source: SOURCE,
    funder: row.buyer,
    title: title.slice(0, 300),
    url: row.url,
    summary: `Appel d'offres de ${row.buyer ?? 'un acheteur en RDC'}. Lieu : ${row.lieu ?? 'RDC'}. Réf. ${row.ref}.${row.extension ? ' Extension de date (date limite prolongée).' : ''} The deadline is in the scanned advert on the notice page.`,
    countries,
    type: 'tender',
    deadline: null,
    published_at: row.published,
    raw: { ref: row.ref, lieu: row.lieu, status: row.status, extension: row.extension },
  });
  // Lieu decides the country (titles say "RDC"/"Congo" loosely).
  rec.countries = countries;
  rec.deadline = null;
  return rec;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function fetchMediacongo({ pause = PAUSE_MS } = {}) {
  const out = [];
  const seen = new Set();
  for (let n = 1; n <= MAX_PAGES; n++) {
    if (n > 1) await sleep(pause);
    const res = await fetchRetry(pageUrl(n), { headers: { 'User-Agent': BROWSER_UA } }, { timeoutMs: 45000 });
    if (!res.ok) {
      if (n === 1) throw new Error(`HTTP ${res.status}`);
      break;
    }
    const rows = parseMcList(await res.text());
    for (const row of rows) {
      if (seen.has(row.id)) continue;
      seen.add(row.id);
      const rec = toRecord(row);
      if (rec) out.push(rec);
    }
    // Newest first: a page with nothing open means everything older is closed.
    if (!rows.some((r) => r.open)) break;
  }
  return out;
}
