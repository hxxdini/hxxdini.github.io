import { makeId, enrich, stripHtml, canonicalCountries } from '../normalize.js';
import { fetchRetry } from '../http.js';

// Mabumbe.Net ("Tanzania Tenders | Procurement Opportunities") reposts tender,
// EOI, RFQ and consultancy adverts from Tanzanian NGOs, private companies and
// public bodies. /tenders/ and /tenders/page/N/ are server-rendered WordPress
// archives, newest posted first, ~12 cards each:
//   <article class="mt4-card [mt4-card--locked] ..." data-job-id="35709"
//            data-posted="2026-12-11T10:26:57Z" data-deadline="2026-12-31">
// with an <h3 class="mt4-title"> link, the buyer in <p class="mt4-co"> (free
// cards only), and Location / Category / Type in .mt4-tnames spans.
//
// Members-only cards (mt4-card--locked) hide the buyer and the advert behind
// Mabumbe's paid plan, so we skip them: we only list what a supplier can read
// for free (same rule that rejected ugandatenders.com). Free cards are mostly
// NGOs and private firms (SWISSAID, IPA, Operation Smile, HelpAge...), the
// non-government gap next to Tanzania NeST.
//
// Deadline: the card's own data-deadline (ISO), checked against the advert on
// 2026-12-16 (IPA RFQ: card 18 Dec = "Deadline for Receipt of Quotes Friday
// 18th December 2026"). No data-deadline = skipped, never invented.
// Country: Location is a Tanzanian region/city; the site also has a few
// Kenya/Zambia locations, so only known places are kept.
// robots.txt: `User-agent: *` allows /tenders/ (only wp-admin and WooCommerce
// paths are disallowed).
export const LIST_URL = 'https://mabumbe.net/tenders/';
const SOURCE = 'Mabumbe (Tanzania tenders)';
const UA = 'Mozilla/5.0 (compatible; BidRadar/0.1)';
const MAX_PAGES = 8;
const PAUSE_MS = 2000;

// Tanzania regions and the towns Mabumbe uses as locations.
const TZ_PLACES = new Set([
  'arusha', 'dar es salaam', 'dodoma', 'geita', 'iringa', 'kagera', 'bukoba', 'katavi', 'kigoma', 'kilimanjaro', 'moshi',
  'lindi', 'manyara', 'mara', 'musoma', 'mbeya', 'morogoro', 'mtwara', 'mwanza', 'njombe', 'pwani', 'kibaha', 'rukwa',
  'sumbawanga', 'ruvuma', 'songea', 'shinyanga', 'kahama', 'simiyu', 'singida', 'songwe', 'tabora', 'tanga', 'zanzibar',
  'unguja', 'pemba', 'tanzania',
]);

function decode(s = '') {
  return s
    .replace(/&#8217;|&rsquo;|&#039;|&#39;/g, "'")
    .replace(/&#8211;|&ndash;|&#8212;|&mdash;/g, '-')
    .replace(/&#038;|&amp;/g, '&')
    .replace(/&nbsp;/g, ' ')
    .replace(/&quot;|&#8220;|&#8221;/g, '"');
}

const clean = (s) => stripHtml(decode(s)).replace(/\s+/g, ' ').trim();

export function countryForLocation(loc) {
  const parts = (loc ?? '').split(',').map((p) => p.trim().toLowerCase()).filter(Boolean);
  if (!parts.length) return null;
  if (parts.every((p) => TZ_PLACES.has(p))) return 'Tanzania';
  if (parts.every((p) => p === 'kenya' || p === 'nairobi')) return 'Kenya';
  return null; // Zambia, Nigeria, unknown places
}

// Every card on a page (open or closed, free or locked). Throws if the layout changed.
export function parseMabumbePage(html) {
  if (!/<article class="mt4-card/.test(html)) {
    throw new Error('Mabumbe: no tender cards found (page layout changed?)');
  }
  const out = [];
  for (const block of html.split(/(?=<article class="mt4-card)/).slice(1)) {
    const card = block.slice(0, block.indexOf('</article>') + 1 || undefined);
    const open = card.match(/^<article class="([^"]*)"([^>]*)>/);
    if (!open) continue;
    const attr = (k) => open[2].match(new RegExp(`data-${k}="([^"]*)"`))?.[1] ?? '';
    const link = card.match(/<a class="mt4-link" href="([^"]+)">([\s\S]*?)<\/a>/);
    if (!link) continue;
    const field = (k) => clean(card.match(new RegExp(`mt4-m--${k}"[\\s\\S]*?<span class="mt4-tnames">([\\s\\S]*?)</span></span>`))?.[1] ?? '');
    out.push({
      jobId: attr('job-id'),
      title: clean(link[2]),
      url: decode(link[1]),
      buyer: clean(card.match(/<p class="mt4-co">([\s\S]*?)<\/p>/)?.[1] ?? '') || null,
      location: field('location'),
      category: field('category'),
      kind: field('type'),
      posted: attr('posted').slice(0, 10) || null,
      deadline: /^\d{4}-\d{2}-\d{2}$/.test(attr('deadline')) ? attr('deadline') : null,
      locked: /\bmt4-card--locked\b/.test(open[1]),
    });
  }
  return out;
}

// Free, open (deadline >= today), East Africa cards.
export function openFreeRows(cards, today = new Date().toISOString().slice(0, 10)) {
  const out = [];
  for (const c of cards) {
    if (c.locked || !c.deadline || c.deadline < today) continue;
    const country = countryForLocation(c.location);
    if (!country) continue;
    out.push({ ...c, country });
  }
  return out;
}

export function toMabumbeRecord(c) {
  const countries = canonicalCountries([c.country]);
  const what = /consult|terms of reference|\bTOR\b/i.test(`${c.category} ${c.kind} ${c.title}`) ? 'Consultancy call' : 'Tender notice';
  const rec = enrich({
    id: makeId('mabumbe', c.jobId || c.url),
    source: SOURCE,
    funder: c.buyer,
    title: c.title.slice(0, 300),
    url: c.url,
    summary: `${what}${c.buyer ? ` from ${c.buyer}` : ''}${c.location ? `, ${c.location}` : ''}, ${c.country}.${c.category ? ` Category: ${c.category}.` : ''} Posted ${c.posted ?? 'n/a'}. Advert reposted by Mabumbe.Net; check the buyer's own documents before bidding.`,
    countries,
    type: 'tender',
    deadline: c.deadline,
    raw: { jobId: c.jobId, location: c.location, category: c.category, kind: c.kind, posted: c.posted },
  });
  rec.countries = countries;
  rec.deadline = c.deadline;
  return rec;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function fetchMabumbe({ today = new Date().toISOString().slice(0, 10) } = {}) {
  const out = new Map();
  let partial = null;
  for (let page = 1; page <= MAX_PAGES; page++) {
    if (page > 1) await sleep(PAUSE_MS);
    const url = page === 1 ? LIST_URL : `${LIST_URL}page/${page}/`;
    const res = await fetchRetry(url, { headers: { 'User-Agent': UA } }, { timeoutMs: 45000 });
    if (!res.ok) {
      if (page === 1) throw new Error(`Mabumbe HTTP ${res.status}`);
      if (res.status !== 404) partial = `page ${page} HTTP ${res.status}`;
      break;
    }
    let cards;
    try {
      cards = parseMabumbePage(await res.text());
    } catch (e) {
      if (page === 1) throw e;
      partial = `page ${page}: ${e.message}`;
      break;
    }
    for (const c of openFreeRows(cards, today)) out.set(c.jobId || c.url, toMabumbeRecord(c));
    // Newest posted first, but long deadlines linger a few pages deep: stop
    // only once a page has no open card at all (free or locked).
    if (!cards.some((c) => c.deadline && c.deadline >= today)) break;
  }
  const records = [...out.values()];
  if (partial) records.partial = partial;
  return records;
}
