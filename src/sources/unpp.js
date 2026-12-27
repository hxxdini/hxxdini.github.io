import { makeId, enrich } from '../normalize.js';
import { fetchRetry } from '../http.js';

// UN Partner Portal (UNPP, unpartnerportal.org): where UN agencies (UNICEF,
// UNHCR, WFP, UNFPA, UN Women, IOM, FAO, WHO...) publish Calls for Expression
// of Interest (CFEIs) for civil-society implementing partners. A CFEI is a
// funded partnership: the selected NGO/CSO gets a grant-style agreement to run
// the programme. None of these are on UNGM (that's procurement) or ReliefWeb.
//
// The public 'Partnership Opportunities' page (/landing/opportunities/) fills
// its table from a public JSON list with no login:
//   GET https://www.unpartnerportal.org/api/public/projects/?page=N
//   { count, next, results: [{ displayID, title, countries[], agency_name,
//     specializations[{name, category}], date_created, deadline_date,
//     pdf_export_url }] }
// It only lists open calls (42 worldwide on 2026-12-27). There's no robots.txt
// (the path serves the SPA shell). Applying needs a UNPP account, but the
// call itself is public: each row links to a public PDF of the full CFEI
// (/api/public/export/projects/<id>/), which we use as the lead URL.
//
// Rules: open only (deadline today or later, never invented; rows without a
// deadline are skipped), East Africa only from the row's own country list
// (UNPP names: 'Tanzania, United Republic of', 'Congo, Dem. Rep.'; bare
// 'Congo' is the Republic of Congo and is not EA). Multi-country calls keep
// only their EA countries. Type grant, funder = the UN agency.
export const API_URL = 'https://www.unpartnerportal.org/api/public/projects/';
export const BASE_URL = 'https://www.unpartnerportal.org';
const SOURCE = 'UN Partner Portal (UN calls for NGO partners)';
const MAX_PAGES = 10;
const PAUSE_MS = 1500;

const UNPP_COUNTRIES = {
  'uganda': 'Uganda',
  'kenya': 'Kenya',
  'tanzania, united republic of': 'Tanzania',
  'tanzania': 'Tanzania',
  'rwanda': 'Rwanda',
  'burundi': 'Burundi',
  'south sudan': 'South Sudan',
  'ethiopia': 'Ethiopia',
  'somalia': 'Somalia',
  'congo, dem. rep.': 'Congo, Democratic Republic of',
  'congo, democratic republic of the': 'Congo, Democratic Republic of',
  'democratic republic of the congo': 'Congo, Democratic Republic of',
};

export function unppCountries(list) {
  const out = [];
  for (const c of list ?? []) {
    const ea = UNPP_COUNTRIES[String(c ?? '').trim().toLowerCase()];
    if (ea && !out.includes(ea)) out.push(ea);
  }
  return out;
}

export function unppDate(s) {
  const m = String(s ?? '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[1]}-${m[2]}-${m[3]}` : null;
}

export function unppPdfUrl(path) {
  if (!path) return null;
  try {
    return new URL(path, BASE_URL).toString();
  } catch {
    return null;
  }
}

export function openEastAfricaUnpp(results, today = new Date().toISOString().slice(0, 10)) {
  const out = [];
  const seen = new Set();
  for (const p of results ?? []) {
    const ref = String(p?.displayID ?? '').trim();
    const title = String(p?.title ?? '').replace(/\s+/g, ' ').trim();
    if (!ref || !title || seen.has(ref)) continue;
    const deadline = unppDate(p.deadline_date);
    if (!deadline || deadline < today) continue;
    const countries = unppCountries(p.countries);
    if (!countries.length) continue;
    const url = unppPdfUrl(p.pdf_export_url);
    if (!url) continue;
    seen.add(ref);
    out.push({ ref, title, countries, deadline, url, project: p });
  }
  return out;
}

export function toUnppRecord(row) {
  const p = row.project;
  const agency = String(p.agency_name ?? '').trim() || 'UN agency';
  const sectors = [...new Set((p.specializations ?? []).map((s) => s?.category).filter(Boolean))];
  const where = row.countries.map((c) => (c.startsWith('Congo') ? 'DR Congo' : c)).join(', ');
  const posted = unppDate(p.date_created);
  const summary = [
    `${agency} call for expression of interest (${row.ref}) for civil-society implementing partners in ${where}, published on the UN Partner Portal${posted ? ` on ${posted}` : ''}.`,
    sectors.length ? `Areas: ${sectors.join(', ')}.` : '',
    'NGOs/CSOs apply through a UN Partner Portal account; the linked PDF has the full call.',
  ].filter(Boolean).join(' ');
  const rec = enrich({
    id: makeId('unpp', row.ref),
    source: SOURCE,
    funder: agency,
    title: row.title.slice(0, 300),
    url: row.url,
    summary: summary.slice(0, 700),
    countries: row.countries,
    type: 'grant',
    deadline: row.deadline,
    published_at: posted ? `${posted}T00:00:00.000Z` : null,
    raw: { ref: row.ref, agency, countries: p.countries ?? [], posted },
  });
  // Country and deadline come from UNPP's own fields only (not text detection).
  rec.countries = row.countries;
  rec.deadline = row.deadline;
  return rec;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function getPage(url) {
  const res = await fetchRetry(url, { headers: { Accept: 'application/json' } }, { timeoutMs: 45000 });
  if (!res.ok) throw new Error(`UNPP HTTP ${res.status}`);
  const json = JSON.parse(await res.text());
  if (!Array.isArray(json.results)) throw new Error('UNPP: no results array (API changed?)');
  return json;
}

export async function fetchUnpp() {
  const first = await getPage(API_URL); // page 1 errors throw
  const results = [...first.results];
  let next = first.next;
  let partial = null;
  for (let i = 2; next && i <= MAX_PAGES; i++) {
    await sleep(PAUSE_MS);
    try {
      const page = await getPage(next);
      results.push(...page.results);
      next = page.next;
    } catch (err) {
      partial = `page ${i}: ${err.message}`;
      break;
    }
  }
  const out = openEastAfricaUnpp(results).map(toUnppRecord);
  if (partial) out.partial = partial;
  return out;
}
