import { makeId, enrich, stripHtml } from '../normalize.js';
import { fetchRetry, BROWSER_UA } from '../http.js';

// AVSI Foundation (Italian NGO, big in Uganda, Kenya, South Sudan, DRC,
// Burundi, Rwanda) posts its own tenders and calls at avsi.org/en/calls-tenders.
// The page is server-rendered (Nuxt SSR): one table, each row
// <h4><a href="/en/calls-tenders/<slug>">TITLE</a></h4> | Publishing Date
// dd.mm.yyyy | Deadline dd.mm.yyyy. Closed calls stay listed, so we keep rows
// only by deadline >= today (no deadline = skipped, never invented).
// Country comes from AVSI's own tender reference, which starts with the
// office code ("AVSI-UGA-KAM09403/...", "AVSI_DRC LOG 2026...", "AVSI/ITA/...")
// or, failing that, a country named in the title. Non-EA offices (ITA, ...) and
// rows with no country are skipped, never guessed. robots.txt allows all.
export const LIST_URL = 'https://www.avsi.org/en/calls-tenders';
const BASE = 'https://www.avsi.org';
const SOURCE = 'AVSI Foundation';

// Office codes AVSI uses in its references -> country. Only EA ones map; any
// other code (ITA, LBN, HTI, MOZ...) means not East Africa.
const OFFICE_CODES = {
  UGA: 'Uganda', UG: 'Uganda',
  KEN: 'Kenya', KE: 'Kenya',
  SSD: 'South Sudan', SS: 'South Sudan',
  DRC: 'Congo, Democratic Republic of', COD: 'Congo, Democratic Republic of', RDC: 'Congo, Democratic Republic of',
  BDI: 'Burundi', BUR: 'Burundi',
  RWA: 'Rwanda', RW: 'Rwanda',
  ETH: 'Ethiopia', SOM: 'Somalia', TZA: 'Tanzania', TAN: 'Tanzania',
};

const TITLE_COUNTRIES = [
  [/\bUganda\b/i, 'Uganda'], [/\bKenya\b/i, 'Kenya'], [/\bSouth Sudan\b|\bSud[- ]Soudan\b/i, 'South Sudan'],
  [/\bR\.?D\.?C\b|\bDRC\b|Congo|Kivu|Ituri|Kinshasa/i, 'Congo, Democratic Republic of'], [/\bBurundi\b/i, 'Burundi'],
  [/\bRwanda\b/i, 'Rwanda'], [/\bEthiopia\b/i, 'Ethiopia'], [/\bSomalia\b/i, 'Somalia'], [/\bTanzania\b/i, 'Tanzania'],
];

function clean(s = '') {
  return stripHtml(s)
    .replace(/&#8211;|&ndash;/g, '–').replace(/&#8217;|&rsquo;/g, '’').replace(/&amp;/g, '&')
    .replace(/&#0?39;/g, "'").replace(/\s+/g, ' ').trim();
}

// "08.01.2027" -> "2027-01-08"
export function parseAvsiDate(text) {
  const m = (text ?? '').match(/(\d{1,2})\.(\d{1,2})\.(\d{4})/);
  if (!m) return null;
  const d = +m[1];
  const mo = +m[2];
  if (d < 1 || d > 31 || mo < 1 || mo > 12) return null;
  return `${m[3]}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

// Country from the reference's office code, else the title. null = unknown or
// a known non-EA office ('nonEA').
export function avsiCountry(title = '') {
  const code = title.match(/AVSI[\s_/-]+([A-Z]{2,3})\b/)?.[1];
  if (code) return OFFICE_CODES[code] ?? 'nonEA';
  const hits = new Set(TITLE_COUNTRIES.filter(([re]) => re.test(title)).map(([, c]) => c));
  return hits.size === 1 ? [...hits][0] : null;
}

export function parseAvsiList(html, today = new Date().toISOString().slice(0, 10)) {
  if (!/table-alt-main/.test(html) || !/\/en\/calls-tenders\//.test(html)) {
    throw new Error('AVSI: calls table not found (page layout changed?)');
  }
  const body = html.slice(html.indexOf('table-alt-main'));
  const rows = body.split(/<tr\b/).slice(1);
  const out = [];
  for (const row of rows) {
    const a = row.match(/<a href="(\/en\/calls-tenders\/[^"]+)"[^>]*>([\s\S]*?)<\/a>/);
    if (!a) continue;
    const title = clean(a[2]);
    const posted = parseAvsiDate(row.match(/Publishing Date<\/strong>([\s\S]*?)<\/span>/)?.[1]);
    const deadline = parseAvsiDate(row.match(/Deadline<\/strong>([\s\S]*?)<\/span>/)?.[1]);
    if (!title || !deadline || deadline < today) continue; // never invent a deadline
    out.push({ title, posted, deadline, url: BASE + a[1] });
  }
  return out;
}

const short = (c) => (c.startsWith('Congo, Democratic') ? 'DR Congo' : c);

export function toAvsiRecord(item, country) {
  const ref = item.title.match(/AVSI[-_/][A-Z]{2,3}[^\s/]*/)?.[0] ?? '';
  const isCall = /call for (proposals|applications)|grant/i.test(item.title) && !/tender|appel d.offres/i.test(item.title);
  const rec = enrich({
    id: makeId('avsi', item.url),
    source: SOURCE,
    funder: `AVSI Foundation ${short(country)}`,
    title: item.title.slice(0, 300),
    url: item.url,
    summary: `${isCall ? 'Call' : 'Tender'} by AVSI Foundation (international NGO), ${short(country)} office. Published ${item.posted ?? 'n/a'}. Tender documents on the AVSI page.`,
    countries: [country],
    type: isCall ? 'grant' : 'tender',
    deadline: item.deadline,
    raw: { ref, posted: item.posted },
  });
  rec.countries = [country];
  rec.deadline = item.deadline;
  return rec;
}

export async function fetchAvsi() {
  const res = await fetchRetry(LIST_URL, { headers: { 'User-Agent': BROWSER_UA } }, { timeoutMs: 60000 });
  if (!res.ok) throw new Error(`AVSI HTTP ${res.status}`);
  const out = [];
  for (const item of parseAvsiList(await res.text())) {
    const country = avsiCountry(item.title);
    if (!country || country === 'nonEA') continue;
    out.push(toAvsiRecord(item, country));
  }
  return out;
}
