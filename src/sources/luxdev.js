import { makeId, enrich, stripHtml, canonicalCountry, EA_COUNTRIES } from '../normalize.js';
import { fetchRetry, BROWSER_UA } from '../http.js';

// LuxDev (Luxembourg Development Cooperation Agency) runs its own procurement
// for the bilateral programmes it implements, and Rwanda is one of them
// (RWA030: fishponds, livestock housing, generator sets, refrigerated trucks
// in Nov 2026). luxdev.lu/en/tenders/call-tenders is a server-rendered Drupal
// view, 12 cards a page, sorted by deadline (latest first). Each card:
// <header> status ("Open") · country, <h3> title, <footer> reference ·
// type (Works/Goods/Services) · "Deadline: 05.11.2026".
// The status can still say "Open" after the deadline, so we keep rows by
// deadline >= today only (never invented), and East Africa by the card's own
// country. Paging (?page=N) stops once a page's last card is past its deadline.
// robots.txt allows /en/tenders (it only blocks facet/search query strings,
// which we never use).
export const LIST_URL = 'https://luxdev.lu/en/tenders/call-tenders';
const BASE = 'https://luxdev.lu';
const SOURCE = 'LuxDev (Luxembourg Development Cooperation Agency)';
const MAX_PAGES = 4;
const PAUSE_MS = 2000;

function clean(s = '') {
  const decoded = String(s).replace(/&#0?39;|&rsquo;/g, "'").replace(/&quot;/g, '"').replace(/&nbsp;/g, ' ');
  return stripHtml(decoded).replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
}

// "Deadline: 05.11.2026" -> '2026-11-05'
export function parseLuxdevDate(text) {
  const m = String(text ?? '').match(/(\d{1,2})\.(\d{1,2})\.(\d{4})/);
  if (!m) return null;
  const d = +m[1];
  const mo = +m[2];
  if (d < 1 || d > 31 || mo < 1 || mo > 12) return null;
  return `${m[3]}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

// Every card on a page, open or not.
export function parseLuxdevList(html) {
  if (!/views-exposed-form-tenders-index/.test(html)) {
    throw new Error('LuxDev: tenders view not found (page layout changed?)');
  }
  const cards = [];
  const re = /<li class="views-row"><a href="([^"]+)"[\s\S]*?<header[^>]*>([\s\S]*?)<\/header>\s*<h3[^>]*>([\s\S]*?)<\/h3>\s*<footer[^>]*>([\s\S]*?)<\/footer>/g;
  for (const m of html.matchAll(re)) {
    const head = [...m[2].matchAll(/<span>([\s\S]*?)<\/span>/g)].map((s) => clean(s[1]));
    const foot = [...m[4].matchAll(/<span>([\s\S]*?)<\/span>/g)].map((s) => clean(s[1]));
    const deadlineText = foot.find((s) => /^Deadline/i.test(s)) ?? '';
    cards.push({
      status: head[0] ?? '',
      rawCountry: head[1] ?? '',
      country: canonicalCountry(head[1] ?? ''),
      title: clean(m[3]),
      ref: foot.find((s) => /^[A-Z]-?[A-Z]{3}|^[A-Z]{3}\d/.test(s) && /\d{4}-\d+/.test(s)) ?? '',
      kind: foot.find((s) => /^(Works|Goods|Services|Supplies)$/i.test(s)) ?? '',
      deadline: parseLuxdevDate(deadlineText),
      url: m[1].startsWith('http') ? m[1] : BASE + m[1],
    });
  }
  return cards;
}

export function openEastAfrica(cards, today = new Date().toISOString().slice(0, 10)) {
  return cards.filter((c) => c.deadline && c.deadline >= today
    && !/closed|award|cancel/i.test(c.status)
    && EA_COUNTRIES.includes(c.country));
}

export function toLuxdevRecord(card) {
  const rec = enrich({
    id: makeId('luxdev', card.ref || card.url),
    source: SOURCE,
    funder: `LuxDev ${card.country} programme (Luxembourg Development Cooperation Agency)`,
    title: card.title.slice(0, 300),
    url: card.url,
    summary: `${card.kind ? `${card.kind} tender` : 'Tender'} by LuxDev, Luxembourg's development cooperation agency, for its ${card.country} programme.${card.ref ? ` Reference ${card.ref}.` : ''}`,
    countries: [card.country],
    type: 'tender',
    deadline: card.deadline,
    raw: { ref: card.ref, kind: card.kind, status: card.status },
  });
  rec.countries = [card.country];
  rec.deadline = card.deadline;
  return rec;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function fetchLuxdev() {
  const today = new Date().toISOString().slice(0, 10);
  const out = [];
  for (let page = 0; page < MAX_PAGES; page++) {
    if (page) await sleep(PAUSE_MS);
    const url = page ? `${LIST_URL}?page=${page}` : LIST_URL;
    const res = await fetchRetry(url, { headers: { 'User-Agent': BROWSER_UA } }, { timeoutMs: 60000 });
    if (!res.ok) throw new Error(`LuxDev HTTP ${res.status}`);
    const cards = parseLuxdevList(await res.text());
    out.push(...openEastAfrica(cards, today).map(toLuxdevRecord));
    const last = cards.at(-1);
    if (!last || !last.deadline || last.deadline < today) break;
  }
  return out;
}
