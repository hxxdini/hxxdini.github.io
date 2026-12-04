import { createHmac } from 'node:crypto';
import { makeId, enrich } from '../normalize.js';
import { fetchRetry, BROWSER_UA } from '../http.js';

// Kenya e-GP (egpkenya.go.ke), the National Treasury's e-procurement system.
// Since 2025 Kenyan public buyers (ministries, state agencies, universities,
// counties, water works agencies) run their tenders here; the older PPIP
// (tenders.go.ke, src/sources/kenya_tenders.js) carries only a small, lagging
// share (1 shared reference in PPIP's newest 100 on 2026-12-04).
//
// The public home page lists "Active Tenders" through a JSON POST to
// /api/xcommon/dashboard-tender-details (no login). Like any Spring app it
// wants the XSRF-TOKEN cookie echoed back as X-XSRF-TOKEN; a public GET sets
// the cookie. robots.txt is absent (the SPA serves index.html for it).
//
// Kept: open-competition methods only. Request for Quotation, Low Value,
// Restricted and Direct Procurement notices are invitation-only ("Limited"
// bidding access in every sampled detail), so a reader can't bid on them.
//
// Links: the site's public tender-notice route carries an integrity token,
// HMAC-SHA256(path) with an empty key for logged-out visitors, upper hex
// (urlTokenService.getRequestToken in the app). We build the same link the
// "View Tender Notice" button opens.
export const BASE = 'https://egpkenya.go.ke';
const LIST_API = `${BASE}/api/xcommon/dashboard-tender-details`;
const COOKIE_URL = `${BASE}/api/fetch-server-datetime`;
const SOURCE = 'Kenya e-GP (Treasury)';
const PAGE_SIZE = 100;
const MAX_PAGES = 15;
const PAUSE_MS = 1500;

export const OPEN_METHODS = new Set(['Open Tender', 'Framework Agreement', 'Request for Proposal']);

export function noticeUrl(id) {
  const route = `/tender/before-view-tender-notice/${id}/6`;
  const token = createHmac('sha256', '').update(route).digest('hex').toUpperCase();
  return `${BASE}${route}/${token}?flag=6`;
}

// "07/12/2026 11:00:00" (dd/mm/yyyy) → "2026-12-07". Anything else → null.
export function egpDate(value) {
  const m = typeof value === 'string' ? value.trim().match(/^(\d{2})\/(\d{2})\/(\d{4})/) : null;
  if (!m) return null;
  const [, d, mo, y] = m;
  if (+mo < 1 || +mo > 12 || +d < 1 || +d > 31) return null;
  return `${y}-${mo}-${d}`;
}

function titleCase(s) {
  // Most e-GP titles and buyer names are ALL CAPS; soften them for reading.
  if (!s || s !== s.toUpperCase()) return s;
  return s.toLowerCase().replace(/\b([a-z])/g, (c) => c.toUpperCase());
}

export function buildRequest(page) {
  return JSON.stringify({ procuringEntity: '', procuringCategory: '', tenderRefNo: '', tab: '1', pageSize: PAGE_SIZE, page });
}

// One list row → one BidRadar record, or null when it isn't an open-competition
// tender with a real deadline on or after `today`.
export function mapEgpRow(r, today) {
  if (!r || !r.tenderdetailid) return null;
  if (!OPEN_METHODS.has(String(r.procurementMethod ?? '').trim())) return null;
  const deadline = egpDate(r.bidsubmissionenddate);
  if (!deadline || deadline < today) return null;
  const title = String(r.tendertitle ?? '').replace(/\s+/g, ' ').trim();
  if (title.length < 5) return null;
  const buyer = titleCase(String(r.procuringEntity ?? '').replace(/\s+/g, ' ').trim()) || 'Government of Kenya';
  const ref = String(r.tenderrefno ?? '').trim();
  const method = r.procurementMethod;
  const category = r.procurementCategory ? ` (${r.procurementCategory})` : '';
  const close = String(r.bidsubmissionenddate).trim();
  return enrich({
    id: makeId('kenya_egp', r.tenderdetailid),
    source: SOURCE,
    funder: buyer,
    title: titleCase(title).slice(0, 300),
    url: noticeUrl(r.tenderdetailid),
    summary: `${method}${category} by ${buyer}, Kenya, on the national e-GP system.${ref ? ` Reference ${ref}.` : ''} Bids close ${close} EAT. Bidding is online on egpkenya.go.ke (supplier registration needed to download documents and bid).`,
    countries: ['Kenya'],
    type: 'tender',
    deadline,
    published_at: egpDate(r.bidsubmissionstartdate),
    raw: {
      egp_id: r.tenderdetailid, egp_reference: ref, egp_method: method,
      egp_category: r.procurementCategory, egp_deadline: close,
    },
  });
}

export function parseEgpPage(json, today) {
  const rows = json?.respData?.tenderDetails;
  if (json?.status !== 1 || !Array.isArray(rows)) {
    throw new Error(`Kenya e-GP list returned no tender array (status ${json?.status ?? 'none'})`);
  }
  return {
    rows: rows.length,
    total: json.respData.totalCount ?? null,
    records: rows.map((r) => mapEgpRow(r, today)).filter(Boolean),
  };
}

async function session() {
  const res = await fetchRetry(COOKIE_URL, { headers: { 'User-Agent': BROWSER_UA, Accept: 'application/json' } }, { timeoutMs: 60000 });
  if (!res.ok) throw new Error(`Kenya e-GP cookie HTTP ${res.status}`);
  const cookies = (res.cookies ?? []).map((c) => c.split(';', 1)[0]);
  const token = cookies.find((c) => c.startsWith('XSRF-TOKEN='))?.slice('XSRF-TOKEN='.length);
  if (!token) throw new Error('Kenya e-GP: no XSRF-TOKEN cookie (site changed?)');
  return { token, cookie: cookies.join('; ') };
}

async function fetchPage(page, { token, cookie }) {
  const res = await fetchRetry(LIST_API, {
    method: 'POST',
    headers: {
      'User-Agent': BROWSER_UA,
      'Content-Type': 'application/json',
      Accept: 'application/json, text/plain, */*',
      'X-XSRF-TOKEN': token,
      Cookie: cookie,
      Origin: BASE,
      Referer: `${BASE}/`,
    },
    body: buildRequest(page),
  }, { timeoutMs: 60000 });
  if (!res.ok) throw new Error(`Kenya e-GP list HTTP ${res.status}`);
  return JSON.parse(await res.text());
}

export async function fetchKenyaEgp(today = new Date().toISOString().slice(0, 10)) {
  const auth = await session();
  const out = [];
  const seen = new Set();
  let listed = 0;
  for (let page = 0; page < MAX_PAGES; page++) {
    let parsed;
    try {
      parsed = parseEgpPage(await fetchPage(page, auth), today);
    } catch (e) {
      if (page === 0) throw e;
      out.partial = `page ${page + 1} failed: ${e.message}`;
      break;
    }
    listed += parsed.rows;
    for (const rec of parsed.records) {
      if (seen.has(rec.id)) continue;
      seen.add(rec.id);
      out.push(rec);
    }
    if (parsed.rows < PAGE_SIZE || (parsed.total != null && listed >= parsed.total)) break;
    await new Promise((r) => setTimeout(r, PAUSE_MS));
  }
  if (listed > 0 && out.length === 0) throw new Error(`Kenya e-GP listed ${listed} tenders but none parsed as open (layout change?)`);
  return out;
}
