import { makeId, enrich } from '../normalize.js';
import { fetchRetry } from '../http.js';

// TED (Tenders Electronic Daily) is the EU's official procurement journal.
// European public buyers must publish contracts above the EU thresholds there,
// including work performed outside Europe: EU Delegations and the EEAS
// (e.g. "Cleaning services – EU Delegation to Kenya"), the Council's CSDP
// missions in Somalia, Expertise France, Finnish/Belgian/German agencies and
// the consultancies that buy for them. None of these are on UNGM.
//
// Public search API (no key, no login, documented for reuse):
//   POST https://api.ted.europa.eu/v3/notices/search
//   { query: "<expert query>", fields: [...], limit, page }
// We ask for notices whose place of performance is an East African country
// and whose tender (or request-to-participate) deadline is today or later.
// api.ted.europa.eu has no robots.txt; ted.europa.eu robots only blocks
// private/admin paths. Links go to the public notice page.
//
// Rules:
// - competition notices only (notice-type cn-*): no prior info, no awards;
// - deadline = earliest lot deadline that is still in the future (never
//   invented; a notice with no deadline is skipped);
// - country from TED's own place-of-performance codes; notices that also name
//   a non-EA country (other than the buyer's own, e.g. a French HQ) are
//   regional programmes we can't place, so they're skipped;
// - buyers that already have their own BidRadar source (GIZ, Enabel, AFD) are
//   skipped to avoid duplicates.
export const API_URL = 'https://api.ted.europa.eu/v3/notices/search';
const SOURCE = 'TED (EU tenders for East Africa)';
const PAGE_SIZE = 100;
const MAX_PAGES = 5;
const PAUSE_MS = 1500;

export const EA_CODES = {
  UGA: 'Uganda',
  KEN: 'Kenya',
  TZA: 'Tanzania',
  RWA: 'Rwanda',
  BDI: 'Burundi',
  SSD: 'South Sudan',
  ETH: 'Ethiopia',
  SOM: 'Somalia',
  COD: 'Congo, Democratic Republic of',
};

export const FIELDS = [
  'publication-number', 'notice-type', 'publication-date', 'procedure-type', 'contract-nature',
  'title-proc', 'notice-title', 'description-proc', 'buyer-name', 'organisation-country-buyer',
  'place-of-performance', 'deadline-receipt-tender-date-lot', 'deadline-receipt-request-date-lot',
  'deadline-receipt-tender-time-lot',
];

const COVERED_BUYERS = /Deutsche Gesellschaft f(ü|ue)r Internationale Zusammenarbeit|\bGIZ\b|\bEnabel\b|Agence Fran[cç]aise (de|du) D[ée]veloppement/i;

export function searchBody(page = 1) {
  const codes = Object.keys(EA_CODES).join(' ');
  return {
    query: `place-of-performance IN (${codes}) AND (deadline-receipt-tender-date-lot >= today() OR deadline-receipt-request-date-lot >= today())`,
    fields: FIELDS,
    limit: PAGE_SIZE,
    page,
  };
}

// Multilingual TED text: prefer English, then French, then whatever exists.
export function pickLang(obj) {
  if (!obj || typeof obj !== 'object') return '';
  const v = obj.eng ?? obj.fra ?? Object.values(obj)[0];
  return (Array.isArray(v) ? v[0] : v ?? '').toString().replace(/\s+/g, ' ').trim();
}

// '2026-12-28+01:00' -> '2026-12-28'
export function tedDate(s) {
  const m = String(s ?? '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[1]}-${m[2]}-${m[3]}` : null;
}

// Earliest still-open deadline across lots (tender deadline, else request to participate).
export function tedDeadline(n, today = new Date().toISOString().slice(0, 10)) {
  const pick = (arr) => [...new Set((arr ?? []).map(tedDate).filter((d) => d && d >= today))].sort()[0] ?? null;
  const tender = pick(n['deadline-receipt-tender-date-lot']);
  if (tender) return { deadline: tender, kind: 'tender' };
  const request = pick(n['deadline-receipt-request-date-lot']);
  if (request) return { deadline: request, kind: 'request' };
  return null;
}

// EA countries from TED's place-of-performance codes, or null when the notice
// also covers a non-EA country (ignoring the buyer's own country and NUTS
// regions inside it, e.g. 'FR101' for a Paris HQ).
export function tedCountries(n) {
  const buyerCountries = new Set(n['organisation-country-buyer'] ?? []);
  const ea = new Set();
  for (const code of n['place-of-performance'] ?? []) {
    if (EA_CODES[code]) { ea.add(EA_CODES[code]); continue; }
    if (buyerCountries.has(code)) continue;
    if (/^[A-Z]{2}[A-Z0-9]{1,3}$/.test(code) && code.length !== 3) continue; // NUTS code (Europe)
    return null; // another country: a regional/multi-country programme
  }
  return ea.size ? [...ea] : null;
}

export function tedNoticeUrl(pub) {
  return `https://ted.europa.eu/en/notice/-/detail/${pub}`;
}

export function openEastAfricaTed(notices, today) {
  const out = [];
  const seen = new Set();
  // Newest first, so a re-published notice (changed deadline/time) wins.
  const sorted = [...(notices ?? [])].sort((a, b) =>
    String(b['publication-date'] ?? '').localeCompare(String(a['publication-date'] ?? ''))
    || String(b['publication-number'] ?? '').localeCompare(String(a['publication-number'] ?? '')));
  for (const n of sorted) {
    const pub = n['publication-number'];
    if (!pub || !/^cn-/.test(n['notice-type'] ?? '')) continue;
    const buyer = pickLang(n['buyer-name']);
    if (!buyer || COVERED_BUYERS.test(buyer)) continue;
    const dl = tedDeadline(n, today);
    if (!dl) continue;
    const countries = tedCountries(n);
    if (!countries) continue;
    const title = pickLang(n['title-proc']) || pickLang(n['notice-title']).replace(/^[^–]+–[^–]+–\s*/, '');
    if (!title) continue;
    // Buyers re-publish the same call as a new notice to move the deadline
    // (Expertise France 852293 → 854458, EUTM-S 771578 → 841096): one row each.
    const key = `${buyer}|${title.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ pub, buyer, title, countries, ...dl, notice: n });
  }
  return out;
}

const NATURE = { services: 'services', supplies: 'supplies', works: 'works' };

export function toTedRecord(row) {
  const n = row.notice;
  const nature = NATURE[(n['contract-nature'] ?? [])[0]];
  const proc = n['procedure-type'];
  const procLabel = proc === 'open' ? 'Open procedure' : proc === 'restricted' ? 'Restricted procedure (request to participate first)' : proc === 'neg-w-call' ? 'Negotiated procedure with a call for competition' : null;
  const time = (n['deadline-receipt-tender-time-lot'] ?? [])[0]?.slice(0, 5);
  const desc = pickLang(n['description-proc']);
  const where = row.countries.map((c) => (c.startsWith('Congo') ? 'DR Congo' : c)).join(', ');
  const summary = [
    `${procLabel ?? 'Call for competition'}${nature ? ` for ${nature}` : ''} by ${row.buyer}, performed in ${where}. Published in the EU's official tenders journal (TED, notice ${row.pub}).`,
    row.kind === 'request' ? 'The deadline is for requests to participate.' : time ? `Deadline time ${time} (Brussels/Paris time unless the notice says otherwise).` : '',
    desc,
  ].filter(Boolean).join(' ');
  const rec = enrich({
    id: makeId('ted', row.pub),
    source: SOURCE,
    funder: row.buyer,
    title: row.title.slice(0, 300),
    url: tedNoticeUrl(row.pub),
    summary: summary.slice(0, 700),
    countries: row.countries,
    type: 'tender',
    deadline: row.deadline,
    raw: { pub: row.pub, procedure: proc ?? null, nature: nature ?? null, posted: tedDate(n['publication-date']) },
  });
  rec.countries = row.countries;
  rec.deadline = row.deadline;
  return rec;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function getPage(page) {
  const res = await fetchRetry(API_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(searchBody(page)),
  }, { timeoutMs: 60000 });
  if (!res.ok) throw new Error(`TED HTTP ${res.status} (page ${page})`);
  const json = JSON.parse(await res.text());
  if (!Array.isArray(json.notices)) throw new Error('TED: no notices array (API changed?)');
  return json;
}

export async function fetchTed() {
  const first = await getPage(1); // page 1 errors throw
  const notices = [...first.notices];
  const total = Number(first.totalNoticeCount) || notices.length;
  const pages = Math.min(Math.ceil(total / PAGE_SIZE), MAX_PAGES);
  let partial = null;
  for (let p = 2; p <= pages; p++) {
    await sleep(PAUSE_MS);
    try {
      notices.push(...(await getPage(p)).notices);
    } catch (err) {
      partial = `page ${p}: ${err.message}`;
      break;
    }
  }
  const out = openEastAfricaTed(notices).map(toTedRecord);
  if (partial) out.partial = partial;
  return out;
}
