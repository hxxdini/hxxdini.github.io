import { makeId, enrich, stripHtml } from '../normalize.js';
import { fetchRetry, BROWSER_UA } from '../http.js';

// ICPAC (IGAD Climate Prediction and Applications Centre), IGAD's specialised
// climate centre in Nairobi, buys consultants, IT, equipment and services for
// its donor-funded regional projects (World Bank, EU, AfDB...). icpac.net/tenders
// is a server-rendered Wagtail page with an "Open Tenders" section: one
// .tender-item-wrapper per notice, title link /tenders/<slug>/,
// "Posted On: <b>03 Dec 2026</b>" and "Closing On: <b>18 Dec 2026 , 17:00</b>".
// Only open notices are listed; we still drop past deadlines and never invent
// one. Country comes from ICPAC's own reference on the detail page
// ("KE-ICPAC-010-CS-INDV" = Kenya); if the reference has no country prefix we
// fall back to the detail page naming Nairobi (ICPAC's seat) for submission,
// else skip. robots.txt is a 404 (no restrictions); we pause between pages.
export const LIST_URL = 'https://www.icpac.net/tenders/';
const BASE = 'https://www.icpac.net';
const SOURCE = 'ICPAC (IGAD Climate Prediction and Applications Centre)';
const PAUSE_MS = 2000;

const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
const REF_COUNTRY = {
  KE: 'Kenya', ET: 'Ethiopia', UG: 'Uganda', SO: 'Somalia', SS: 'South Sudan',
  TZ: 'Tanzania', RW: 'Rwanda', BI: 'Burundi', DJ: null, ER: null, SD: null,
};

function clean(s = '') {
  const decoded = String(s).replace(/&#0?39;|&rsquo;/g, "'").replace(/&quot;/g, '"').replace(/&nbsp;/g, ' ');
  return stripHtml(decoded).replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
}

// "18 Dec 2026 , 17:00" / "18 December 2026" -> ISO date
export function parseIcpacDate(text) {
  const m = String(text ?? '').match(/(\d{1,2})\s+([A-Za-z]{3})[a-z]*\.?,?\s+(\d{4})/);
  if (!m) return null;
  const mo = MONTHS[m[2].toLowerCase()];
  const d = +m[1];
  if (!mo || d < 1 || d > 31) return null;
  return `${m[3]}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

export function parseIcpacList(html, today = new Date().toISOString().slice(0, 10)) {
  if (!/all-tenders-section/.test(html)) {
    throw new Error('ICPAC: tenders section not found (page layout changed?)');
  }
  const section = html.slice(html.indexOf('all-tenders-section'));
  const out = [];
  for (const block of section.split('class="tender-item-wrapper"').slice(1)) {
    const link = block.match(/<h3 class="tender-item-title">\s*<a href="(\/tenders\/[^"]+)">([\s\S]*?)<\/a>/);
    if (!link) continue;
    const posted = parseIcpacDate(block.match(/Posted On:\s*<b>([\s\S]*?)<\/b>/)?.[1]);
    const deadline = parseIcpacDate(block.match(/Closing On:\s*<b>([\s\S]*?)<\/b>/)?.[1]);
    if (!deadline || deadline < today) continue; // never invent a deadline
    const snippet = clean(block.match(/<div class="tender-item-snippet">([\s\S]*?)<\/div>\s*<\/div>/)?.[1] ?? '');
    out.push({ title: clean(link[2]), url: BASE + link[1], posted, deadline, snippet });
  }
  return out;
}

// Detail page: reference number and country.
export function parseIcpacDetail(html = '') {
  const text = clean(html.match(/<main[\s\S]*?<\/main>/i)?.[0] ?? html);
  const ref = text.match(/Ref\.?\s*no:?\s*([A-Z0-9][A-Z0-9/.\-]+)/i)?.[1] ?? '';
  const prefix = ref.match(/^([A-Z]{2})-/)?.[1];
  let country = prefix && prefix in REF_COUNTRY ? REF_COUNTRY[prefix] : undefined;
  if (country === undefined) country = /\bNairobi\b/i.test(text) ? 'Kenya' : null;
  return { ref, country };
}

export function toIcpacRecord(item, { ref, country }) {
  const isConsultancy = /consultan|expression of interest|\bEOI\b/i.test(`${item.title} ${item.snippet}`);
  const rec = enrich({
    id: makeId('icpac', ref || item.url),
    source: SOURCE,
    funder: 'IGAD Climate Prediction and Applications Centre (ICPAC)',
    title: item.title.slice(0, 300),
    url: item.url,
    summary: `${isConsultancy ? 'Consultancy' : 'Tender'} by ICPAC, IGAD's regional climate centre in Nairobi.${ref ? ` Reference ${ref}.` : ''} ${item.snippet}`.slice(0, 600),
    countries: [country],
    type: 'tender',
    deadline: item.deadline,
    raw: { ref, posted: item.posted },
  });
  rec.countries = [country];
  rec.deadline = item.deadline;
  return rec;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function fetchIcpac() {
  const headers = { 'User-Agent': BROWSER_UA };
  const res = await fetchRetry(LIST_URL, { headers }, { timeoutMs: 60000 });
  if (!res.ok) throw new Error(`ICPAC HTTP ${res.status}`);
  const items = parseIcpacList(await res.text());
  const out = [];
  for (const item of items) {
    await sleep(PAUSE_MS);
    let detail = { ref: '', country: null };
    try {
      const d = await fetchRetry(item.url, { headers }, { timeoutMs: 30000 });
      if (d.ok) detail = parseIcpacDetail(await d.text());
    } catch { /* no country: skipped below */ }
    if (!detail.country) continue;
    out.push(toIcpacRecord(item, detail));
  }
  return out;
}
