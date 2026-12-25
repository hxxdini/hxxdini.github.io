import { makeId, enrich, stripHtml } from '../normalize.js';
import { fetchRetry, httpStatusError, BROWSER_UA } from '../http.js';

// Kenya Rural Roads Authority (KeRRA) tenders: the state agency that maintains
// Kenya's rural road network through ~48 regional offices. Every region posts its
// own routine-maintenance / spot-improvement / bridge tenders to kerra.go.ke
// (WordPress + Document Library Pro), and almost none of them reach Kenya PPIP or
// Kenya e-GP (checked 2026-12-25: e-GP holds 1 KeRRA tender, PPIP's newest Rural
// Roads deadline was 21 Dec). On 2026-12-25 the region list carried 1,136 rows with
// a closing date still ahead, across 21 regions: the biggest single Kenya add yet,
// and exactly what small local contractors (NCA 5-8, AGPO youth/women/PWD) look for.
//
// Four list pages, one per procurement category. Each is a posts-data-table with
// serverSide:false, so every row is in the HTML: Title, Notice number, Regions,
// Tender number, Reservation (Open/Youth/Women/PWD), Closing date & time
// ("January 14, 2027 11:00 am"), Link (the tender PDF), NCA no, Addendum.
// robots.txt: none (404). Plain HTTP with a full Let's Encrypt chain, so it runs on GitHub.
//
// Kept: a real closing date on or after today (the site leaves expired rows on the
// list; there's no status column). Collapsed: the "TENDER NOTICE FOR X" +
// "TENDER DOCUMENT FOR X" pair that shares one tender number and closing date.
// Skipped: region-wide "TENDER NOTICE ... REGION" adverts with no tender number,
// which repeat that region's individual tenders, and addendum/clarification rows.
export const BASE = 'https://kerra.go.ke';
export const LIST_PAGES = [
  { path: '/road-works-region-procured/', category: 'Road works (region procured)' },
  { path: '/road-works-hq-procured/', category: 'Road works (HQ procured)' },
  { path: '/goods-and-services-region-procured/', category: 'Goods and services (region procured)' },
  { path: '/goods-and-services-hq-procured/', category: 'Goods and services (HQ procured)' },
];
export const SOURCE = 'Kenya Rural Roads Authority (KeRRA) tenders';
const BUYER = 'Kenya Rural Roads Authority (KeRRA)';

const MONTHS = {
  january: '01', february: '02', march: '03', april: '04', may: '05', june: '06',
  july: '07', august: '08', september: '09', october: '10', november: '11', december: '12',
};

// "January 14, 2027 11:00 am" → "2027-01-14". Anything else → null (never invented).
export function kerraDate(text) {
  const m = String(text ?? '').match(/([A-Za-z]+)\s+(\d{1,2}),\s*(\d{4})/);
  const mo = m && MONTHS[m[1].toLowerCase()];
  if (!mo || +m[2] < 1 || +m[2] > 31) return null;
  return `${m[3]}-${mo}-${m[2].padStart(2, '0')}`;
}

const clean = (s) => stripHtml(String(s ?? '')).replace(/\s+/g, ' ').trim();

function titleCase(s) {
  if (!s || s !== s.toUpperCase()) return s;
  return s.toLowerCase()
    .replace(/(^|[\s(\-–/&.,])([a-z])/g, (_, p, c) => p + c.toUpperCase())
    .replace(/\b(Rd|Road|Sec|Pri)\b/g, (w) => w)
    .replace(/\(Road ([a-z]\d+)\)/gi, (_, r) => `(Road ${r.toUpperCase()})`)
    .replace(/\(([a-z]\d{2,})\)/gi, (_, r) => `(${r.toUpperCase()})`)
    .replace(/\bKerra\b/g, 'KeRRA')
    .replace(/\bFy\b/g, 'FY');
}

// Every data row of one list page (exported for tests).
export function parseKerraRows(html) {
  const table = html.match(/<table[^>]*class="posts-data-table"[\s\S]*?<\/table>/)?.[0];
  if (!table) throw new Error('KeRRA: document table not found (page layout changed?)');
  const head = [...(table.match(/<thead[\s\S]*?<\/thead>/)?.[0] ?? table).matchAll(/<th[^>]*data-name="([^"]+)"/g)].map((m) => m[1]);
  const col = (name) => head.indexOf(name);
  const need = ['title', 'cf_regions', 'cf_tender_number', 'cf_closing_date_&amp;_time', 'link'];
  for (const n of need) if (col(n) < 0) throw new Error(`KeRRA: column ${n} missing (page layout changed?)`);
  const rows = table.match(/<tr[^>]*class="post-row[\s\S]*?<\/tr>/g) ?? [];
  return rows.map((row) => {
    const cells = [...row.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map((m) => m[1]);
    const at = (n) => (col(n) >= 0 ? cells[col(n)] ?? '' : '');
    const closing = clean(at('cf_closing_date_&amp;_time'));
    return {
      postId: row.match(/id="post-row-(\d+)"/)?.[1] ?? null,
      title: clean(at('title')),
      region: clean(at('cf_regions')),
      ref: clean(at('cf_tender_number')),
      reservation: clean(at('cf_reservation')),
      closing,
      deadline: kerraDate(closing),
      document: at('link').match(/href="([^"]+)"/)?.[1]?.replace(/&amp;/g, '&') ?? null,
      nca: clean(at('cf_nca_no')),
      addendum: /href="/.test(at('cf_addendum')),
    };
  });
}

// A tender number that names one tender (KeRRA/08/39/R13/26/27/01), not a
// placeholder like "TENDER NOTICE", "Tender Number" or "TENDER NOTICE FY 2026/2027".
export function isSpecificRef(ref) {
  const r = String(ref ?? '').replace(/FY\s*\d{4}\s*\/\s*\d{2,4}/gi, '');
  return /\//.test(r) && /\d/.test(r) && !/^tender notice\b/i.test(r.trim());
}

export function isRegionNotice(r) {
  return /^TENDER NOTICES?\b/i.test(r.title) && !isSpecificRef(r.ref);
}

export function isAddendumRow(r) {
  return /^(ADDEND|CLARIFICATION|CORRIGEND)/i.test(r.title);
}

const refKey = (ref) => String(ref).replace(/^TENDER\s*NO\.?:?\s*/i, '').replace(/\s+/g, '').toLowerCase();
const isNoticeTitle = (t) => /^TENDER NOTICES?\b/i.test(t);

export function toKerraRecord(r, category = LIST_PAGES[0].category) {
  const ref = r.ref.replace(/^TENDER\s*NO\.?:?\s*/i, '').trim();
  const title = titleCase(r.title.replace(/^TENDER (NOTICE|DOCUMENT) FOR (THE )?/i, '')).slice(0, 300);
  const county = r.region.replace(/\s*Region$/i, '').trim();
  const reserved = r.reservation && !/^open$/i.test(r.reservation)
    ? ` Reserved for ${r.reservation === 'PWD' ? 'persons with disabilities' : r.reservation.toLowerCase()} (AGPO).` : ' Open to all bidders.';
  const nca = r.nca ? ` NCA category ${r.nca}.` : '';
  return enrich({
    // Stable across deadline extensions and the notice/document twin: the tender number
    // when it names one tender (region prefix keeps reused local numbers apart), else the post.
    id: makeId('kerra', isSpecificRef(r.ref) ? `${r.region.toLowerCase()}|${refKey(r.ref)}` : `post:${r.postId}`),
    source: SOURCE,
    funder: r.region ? `${BUYER} – ${r.region}` : BUYER,
    title: `${title}${county && !title.toLowerCase().includes(county.toLowerCase()) ? ` (${county})` : ''}`.slice(0, 300),
    url: r.document ?? `${BASE}${LIST_PAGES[0].path}`,
    summary: `${isSpecificRef(r.ref) ? `Tender ${ref}` : 'Tender'} by Kenya Rural Roads Authority${r.region ? `, ${r.region}` : ''} (state agency), Kenya. ${category}.${nca}${reserved} Bids close ${r.closing} EAT. Tender document${r.addendum ? ' and addendum' : ''} on kerra.go.ke.`,
    countries: ['Kenya'],
    type: 'tender',
    deadline: r.deadline,
    raw: { kerra_post_id: r.postId, kerra_reference: r.ref, kerra_region: r.region, kerra_reservation: r.reservation, kerra_nca: r.nca, kerra_closing: r.closing, kerra_category: category },
  });
}

// Open rows of one list page → records. `seen` dedupes across pages.
export function parseKerraTenders(html, today = new Date().toISOString().slice(0, 10), category, seen = new Map()) {
  const out = [];
  for (const r of parseKerraRows(html)) {
    if (!r.deadline || r.deadline < today) continue;
    if (r.title.length < 5 || isRegionNotice(r) || isAddendumRow(r)) continue;
    const key = isSpecificRef(r.ref) ? `${r.region.toLowerCase()}|${refKey(r.ref)}` : `post:${r.postId}`;
    const prev = seen.get(key);
    if (prev) {
      // Keep the latest closing date (re-adverts/extensions); on a tie prefer the tender
      // document row's title over its "TENDER NOTICE FOR …" twin.
      const later = r.deadline > prev.row.deadline;
      if (later || (r.deadline === prev.row.deadline && isNoticeTitle(prev.row.title) && !isNoticeTitle(r.title))) {
        const rec = toKerraRecord(r, category);
        out[prev.i] = rec; prev.row = r;
      }
      continue;
    }
    seen.set(key, { i: out.length, row: r });
    out.push(toKerraRecord(r, category));
  }
  return out.filter(Boolean);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function fetchKerra(today) {
  const all = [];
  const errors = [];
  for (const [i, page] of LIST_PAGES.entries()) {
    if (i) await sleep(1500);
    try {
      const res = await fetchRetry(`${BASE}${page.path}`, { headers: { 'User-Agent': BROWSER_UA } }, { timeoutMs: 90000 });
      if (!res.ok) throw httpStatusError(res.status, await res.text().catch(() => ''));
      // Separate dedupe per page: the same row never appears on two category pages.
      all.push(...parseKerraTenders(await res.text(), today, page.category));
    } catch (e) {
      errors.push(`${page.path}: ${e.message}`);
    }
  }
  if (errors.length === LIST_PAGES.length) throw new Error(`KeRRA: all list pages failed (${errors[0]})`);
  // The region road-works page carries almost everything; losing it is a failure, not a quiet partial.
  if (errors.some((e) => e.startsWith(LIST_PAGES[0].path))) throw new Error(`KeRRA: ${errors.join('; ')}`);
  if (errors.length) all.partial = errors.join('; ');
  return all;
}
