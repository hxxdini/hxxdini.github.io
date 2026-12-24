import { makeId, enrich, stripHtml } from '../normalize.js';
import { fileURLToPath } from 'node:url';
import { fetchRetry, httpStatusError, BROWSER_UA } from '../http.js';

// Kenya Wildlife Service (KWS) tenders: a Kenyan state corporation that runs
// its own tender table on kws.go.ke (WordPress, plain HTTP, robots.txt has no
// Disallow). Its tenders stopped reaching Kenya PPIP after 2026-11-03 and
// aren't on Kenya e-GP, so this is the only place BidRadar sees them. Today
// (2026-12-24) the table carries 35 open "leasing and management" tenders for
// eco-lodge, campsite and guest-house sites in national parks: real business
// opportunities for tourism operators, closing 12 Jan 2027.
//
// The page renders every row server-side (the 5/10/25/50/All selector and the
// filters are client-side), one <tr> per tender with data-status="open|closed"
// and a "Closing Date" cell like "Tuesday, January 12, 2027 - 11:00".
// Kept: status open AND a closing date on or after today. Skipped: combined
// adverts covering a range of tender numbers (e.g. KWS/ONT/BDM/47- 81/...),
// which repeat the individual tenders.
export const LIST_URL = 'https://kws.go.ke/tenders/';
export const SOURCE = 'Kenya Wildlife Service (KWS) tenders';
const BUYER = 'Kenya Wildlife Service';
// kws.go.ke sends only its leaf certificate (*.kws.go.ke, Sectigo OV R36), not the
// intermediate. Browsers and macOS fetch the intermediate via AIA, so it works from the
// Mac, but curl/OpenSSL on GitHub's runners fail with curl (60) / UNABLE_TO_VERIFY_LEAF_
// SIGNATURE (every run since the source shipped, 2026-12-24). Ship the public intermediate
// (from crt.sectigo.com, valid to 2036, chains to Sectigo Public Server Authentication
// Root R46 in the Mozilla store) and add it to the trust store. Verification stays on.
export const EXTRA_CA = fileURLToPath(new URL('../certs/sectigo-public-server-auth-ca-ov-r36.pem', import.meta.url));

const MONTHS = {
  january: '01', february: '02', march: '03', april: '04', may: '05', june: '06',
  july: '07', august: '08', september: '09', october: '10', november: '11', december: '12',
};

// "Tuesday, January 12, 2027 - 11:00" → "2027-01-12". Anything else → null.
export function kwsDate(text) {
  const m = String(text ?? '').match(/([A-Za-z]+)\s+(\d{1,2}),\s*(\d{4})/);
  const mo = m && MONTHS[m[1].toLowerCase()];
  if (!mo || +m[2] < 1 || +m[2] > 31) return null;
  return `${m[3]}-${mo}-${m[2].padStart(2, '0')}`;
}

function titleCase(s) {
  if (!s || s !== s.toUpperCase()) return s;
  return s.toLowerCase().replace(/\b([a-z])/g, (c) => c.toUpperCase()).replace(/\bMt\./g, 'Mt.');
}

function cell(row, label) {
  const m = row.match(new RegExp(`<td[^>]*data-label="${label}"[^>]*>([\\s\\S]*?)</td>`));
  return m ? m[1] : '';
}

// Every row in the table, open or not (exported for tests).
export function parseKwsRows(html) {
  const body = html.match(/<tbody id="tenders-tbody">([\s\S]*?)<\/tbody>/)?.[1];
  if (body == null) throw new Error('KWS: tender table not found (page layout changed?)');
  const rows = body.match(/<tr[\s\S]*?<\/tr>/g) ?? [];
  return rows.map((row) => {
    const docs = [...cell(row, 'Tender Document').matchAll(/href="([^"]+)"/g)].map((m) => m[1]);
    const closing = stripHtml(cell(row, 'Closing Date')).replace(/\s+/g, ' ').trim();
    return {
      ref: stripHtml(cell(row, 'Tender Number')).replace(/\s+/g, ' ').trim(),
      title: stripHtml(cell(row, 'Title')).replace(/\s+/g, ' ').trim(),
      eligibility: stripHtml(cell(row, 'Tender Eligibility')).replace(/\s+/g, ' ').trim(),
      status: row.match(/data-status="([^"]*)"/)?.[1]?.toLowerCase() ?? '',
      closing,
      deadline: kwsDate(closing),
      document: docs[0] ?? null,
      addenda: [...cell(row, 'Addendum').matchAll(/href="([^"]+)"/g)].length,
    };
  });
}

// A combined advert lists a range of tender numbers ("47- 81") and repeats them.
export function isCombinedAdvert(r) {
  return /\/\d+\s*-\s*\d+\//.test(r.ref) || /^TENDER ADVERT\b/i.test(r.title);
}

export function toKwsRecord(r) {
  const title = titleCase(r.title).slice(0, 300);
  const reserved = r.eligibility && !/^open to all$/i.test(r.eligibility)
    ? ` Reserved: ${r.eligibility.replace(/^Open to /i, '')} (AGPO).` : '';
  return enrich({
    id: makeId('kws', r.ref.replace(/\s+/g, '').toLowerCase()),
    source: SOURCE,
    funder: BUYER,
    title,
    url: r.document ?? LIST_URL,
    summary: `Tender ${r.ref} by Kenya Wildlife Service (state corporation), Kenya.${reserved} Bids close ${r.closing} EAT. Tender document${r.addenda ? ` and ${r.addenda} addend${r.addenda === 1 ? 'um' : 'a'}` : ''} on kws.go.ke/tenders; enquiries to KWS Supply Chain Management, Nairobi.`,
    countries: ['Kenya'],
    type: 'tender',
    deadline: r.deadline,
    raw: { kws_reference: r.ref, kws_eligibility: r.eligibility, kws_closing: r.closing, list_url: LIST_URL },
  });
}

export function parseKwsTenders(html, today = new Date().toISOString().slice(0, 10)) {
  const seen = new Set();
  const out = [];
  for (const r of parseKwsRows(html)) {
    if (r.status !== 'open' || !r.deadline || r.deadline < today) continue;
    if (!r.ref || r.title.length < 5 || isCombinedAdvert(r)) continue;
    const key = r.ref.replace(/\s+/g, '').toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(toKwsRecord(r));
  }
  return out;
}

export async function fetchKws(today) {
  const res = await fetchRetry(LIST_URL, { headers: { 'User-Agent': BROWSER_UA }, extraCa: EXTRA_CA }, { timeoutMs: 60000 });
  if (!res.ok) throw httpStatusError(res.status, await res.text().catch(() => ''));
  return parseKwsTenders(await res.text(), today);
}
