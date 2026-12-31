import { makeId, enrich } from '../normalize.js';
import { fetchRetry } from '../http.js';

// IUCN (International Union for Conservation of Nature) procurement portal,
// procurement.iucn.org. IUCN's Eastern and Southern Africa Regional Office
// (ESARO: Kenya, Tanzania, Rwanda, Uganda...) and HQ projects publish their
// open tenders here: consultancies, printing, field equipment, construction
// materials, nursery supplies. None of it reaches UNGM, TED or the national
// portals.
//
// The 'Tenders' page is a Next.js app that fills its table from a public JSON
// list (no login, no token):
//   GET https://procurement.iucn.org/api/procurement/public-list/
//   [{ id, unique_reference, short_title, stage, nav_company ('ESARO Kenya'),
//      country_of_performance ('Kenya', 'Tanzania, United Republic of',
//      'Kenya, Tanzania and Uganda'), type, total_value_of_procurement,
//      requires_pre_qualification, pre_qualification_response_deadline,
//      tech_financial_response_deadline (UTC ISO), date_modified, ... }]
// ~380 rows worldwide (open and closed). robots.txt is the SPA shell (no
// rules). Per-tender details and documents need a bidder account, so the lead
// links to the public Tenders page and carries the IUCN reference.
//
// Rules: open only = stage 'awaiting_proposals' and a real deadline today or
// later (pre-qualified tenders: the pre-qualification deadline, the last day a
// new bidder can enter). Never invented. East Africa only from the row's own
// country_of_performance; if that field is blank, the issuing office
// ('ESARO Kenya') is used. 'Remote', 'Home-based' and region-only rows are
// skipped. Type tender.
export const API_URL = 'https://procurement.iucn.org/api/procurement/public-list/';
export const PORTAL_URL = 'https://procurement.iucn.org/';
const SOURCE = 'IUCN procurement portal';

const EA_NAMES = [
  ['south sudan', 'South Sudan'],
  ['uganda', 'Uganda'],
  ['kenya', 'Kenya'],
  ['tanzania', 'Tanzania'],
  ['zanzibar', 'Tanzania'],
  ['rwanda', 'Rwanda'],
  ['burundi', 'Burundi'],
  ['ethiopia', 'Ethiopia'],
  ['somalia', 'Somalia'],
  ['democratic republic of the congo', 'Congo, Democratic Republic of'],
  ['democratic republic of congo', 'Congo, Democratic Republic of'],
  ['congo, the democratic republic', 'Congo, Democratic Republic of'],
  ['congo, democratic republic', 'Congo, Democratic Republic of'],
  ['congo, dem. rep', 'Congo, Democratic Republic of'],
  ['dr congo', 'Congo, Democratic Republic of'],
];

// Local UTC offset (hours) per country, so a '20:59Z' deadline (23:59 in
// Nairobi) lands on the right local day. DR Congo uses Kinshasa (+1), which
// can only give an earlier day, never a later one.
const UTC_OFFSET = {
  'Rwanda': 2, 'Burundi': 2, 'South Sudan': 2, 'Congo, Democratic Republic of': 1,
};

export function iucnCountries(text) {
  const s = ` ${String(text ?? '').toLowerCase().replace(/\s+/g, ' ')} `;
  const out = [];
  // 'Sudan' alone and bare 'Congo' (Republic of Congo) are not EA, so only
  // 'south sudan' and the DR Congo spellings are listed.
  for (const [needle, name] of EA_NAMES) {
    if (s.includes(needle) && !out.includes(name)) out.push(name);
  }
  return out;
}

export function iucnRowCountries(row) {
  const cp = String(row?.country_of_performance ?? '').trim();
  if (cp) return iucnCountries(cp);
  // Blank field: fall back to the issuing office ('ESARO Kenya'); HQ = none.
  return iucnCountries(String(row?.nav_company ?? ''));
}

export function iucnLocalDate(iso, country) {
  const t = Date.parse(String(iso ?? ''));
  if (!Number.isFinite(t)) return null;
  const off = UTC_OFFSET[country] ?? 3;
  return new Date(t + off * 3600_000).toISOString().slice(0, 10);
}

export function iucnDeadlineIso(row) {
  if (row?.requires_pre_qualification && row.pre_qualification_response_deadline) {
    return row.pre_qualification_response_deadline;
  }
  return row?.tech_financial_response_deadline ?? null;
}

export function openEastAfricaIucn(rows, today = new Date().toISOString().slice(0, 10)) {
  const out = [];
  const seen = new Set();
  for (const r of rows ?? []) {
    if (r?.stage !== 'awaiting_proposals') continue;
    const ref = String(r.unique_reference ?? r.name ?? '').replace(/\s+/g, ' ').trim();
    const title = String(r.short_title ?? '').replace(/\s+/g, ' ').trim();
    if (!ref || !title || seen.has(ref)) continue;
    const countries = iucnRowCountries(r);
    if (!countries.length) continue;
    const deadline = iucnLocalDate(iucnDeadlineIso(r), countries[0]);
    if (!deadline || deadline < today) continue;
    seen.add(ref);
    out.push({ ref, title, countries, deadline, row: r });
  }
  return out;
}

export function toIucnRecord(item) {
  const r = item.row;
  const office = String(r.nav_company ?? '').trim();
  const where = item.countries.map((c) => (c.startsWith('Congo') ? 'DR Congo' : c)).join(', ');
  const posted = String(r.date_modified ?? '').slice(0, 10) || null;
  const summary = [
    `IUCN open tender (${item.ref}) for ${where}${office ? `, issued by ${office}` : ''}.`,
    r.type ? `Category: ${r.type}.` : '',
    r.total_value_of_procurement ? `Estimated value: ${r.total_value_of_procurement}.` : '',
    r.expected_contract_duration ? `Contract duration: ${r.expected_contract_duration}.` : '',
    r.project ? `Project: ${String(r.project).replace(/\s+/g, ' ').trim()}.` : '',
    'Documents and submission through a free bidder account on the IUCN procurement portal (search the Tenders list for the reference).',
  ].filter(Boolean).join(' ');
  const rec = enrich({
    id: makeId('iucn', String(r.id ?? item.ref)),
    source: SOURCE,
    funder: 'IUCN',
    title: item.title.slice(0, 300),
    url: PORTAL_URL,
    summary: summary.slice(0, 700),
    countries: item.countries,
    type: 'tender',
    deadline: item.deadline,
    published_at: posted ? `${posted}T00:00:00.000Z` : null,
    raw: {
      ref: item.ref, office, country_of_performance: r.country_of_performance ?? null,
      category: r.type ?? null, value: r.total_value_of_procurement ?? null,
    },
  });
  // Country and deadline come from IUCN's own fields only (not text detection).
  rec.countries = item.countries;
  rec.deadline = item.deadline;
  return rec;
}

export async function fetchIucn() {
  const res = await fetchRetry(API_URL, { headers: { Accept: 'application/json' } }, { timeoutMs: 60000 });
  if (!res.ok) throw new Error(`IUCN HTTP ${res.status}`);
  const rows = JSON.parse(await res.text());
  if (!Array.isArray(rows)) throw new Error('IUCN: public list is not an array (API changed?)');
  return openEastAfricaIucn(rows).map(toIucnRecord);
}
