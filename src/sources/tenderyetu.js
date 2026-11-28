import { makeId, enrich, stripHtml, canonicalCountries } from '../normalize.js';
import { fetchRetry } from '../http.js';

// Tenderyetu ("Latest Tenders in Kenya") republishes the tender adverts from
// Kenyan newspapers: county governments and assemblies, NG-CDF constituencies,
// water companies, state agencies, universities, banks and private firms. Many
// of these never reach tenders.go.ke, so it fills the gap below PPIP.
//
// The home page and /page/N/ are server-rendered WordPress archives, newest
// first, 10 posts each: <article id="post-N" class="... category-tenders ...">
// with an <h2 class="entry-title"> link, "COMPANY: <buyer>" and "Closing
// Date: <date>" in .post-data-text, and a one-line excerpt in .entry-content.
// robots.txt: `User-agent: *` Allow / (Content-Signal search=yes) but
// Disallow /wp-json/, so we read the HTML archive pages, not the REST API.
//
// Deadline: the Closing Date field ("8th December, 2026 at 11:00 A.M."). When
// the field is empty or says "as per tender documents", we fall back to an
// explicit "Deadline: 2nd Dec 2026" in the excerpt; otherwise the post is
// skipped (no invented deadlines). The site only covers Kenya.
export const BASE_URL = 'https://www.tenderyetu.com/';
const SOURCE = 'Tenderyetu (Kenya newspaper tenders)';
const UA = 'Mozilla/5.0 (compatible; BidRadar/0.1)';
const MAX_PAGES = 15;
const PAUSE_MS = 2000;

const MONTHS = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12,
};

function decode(s = '') {
  return s
    .replace(/&#8217;|&rsquo;|&#039;|&#39;/g, "'")
    .replace(/&#8211;|&ndash;|&#8212;|&mdash;/g, '-')
    .replace(/&#038;|&amp;/g, '&')
    .replace(/&ensp;|&nbsp;/g, ' ')
    .replace(/&quot;|&#8220;|&#8221;/g, '"');
}

const clean = (s) => stripHtml(decode(s)).replace(/\s+/g, ' ').trim();

// "8th December, 2026 at 12:00 Noon" / "2nd Dec 2026" / "December 14, 2026"
export function parseTyDate(text) {
  const t = (text ?? '').replace(/,/g, ' ');
  let m = t.match(/\b(\d{1,2})\s*(?:st|nd|rd|th)?\s+(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+(\d{4})\b/i);
  let d, mo, y;
  if (m) [, d, mo, y] = m;
  else {
    m = t.match(/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+(\d{1,2})\s*(?:st|nd|rd|th)?\s+(\d{4})\b/i);
    if (!m) return null;
    [, mo, d, y] = m;
  }
  const month = MONTHS[mo.slice(0, 3).toLowerCase()];
  if (+d < 1 || +d > 31) return null;
  return `${y}-${String(month).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

function excerptDeadline(excerpt) {
  const m = (excerpt ?? '').match(/\b(?:deadline|closing date|closes?(?: on)?)\s*:?\s*([^.;]{4,60})/i);
  return m ? parseTyDate(m[1]) : null;
}

export function parseTyPage(html, today = new Date().toISOString().slice(0, 10)) {
  if (!/<article id="post-\d+"/.test(html)) {
    throw new Error('Tenderyetu: no post articles found (page layout changed?)');
  }
  const blocks = html.split(/<article id="post-/).slice(1);
  const records = [];
  let parsed = 0; // posts with a readable deadline (open or closed)
  let newest = null; // newest deadline on the page, to know when to stop paging
  for (const block of blocks) {
    const postId = block.match(/^(\d+)/)?.[1];
    const cls = block.match(/class="([^"]*)"/)?.[1] ?? '';
    if (!/\bcategory-tenders\b/.test(cls)) continue; // gazette PDFs, news
    const titleM = block.match(/<h2 class="entry-title"><a href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/);
    if (!titleM) continue;
    const url = decode(titleM[1]);
    const title = clean(titleM[2]);
    const meta = block.match(/<div class="post-data-text">([\s\S]*?)<\/div>/)?.[1] ?? '';
    const company = clean(meta.match(/COMPANY:([\s\S]*?)(?:&ensp;|Closing Date:)/)?.[1] ?? '').replace(/^:\s*/, '');
    const closingText = clean(meta.match(/Closing Date:([\s\S]*?)(?:&ensp;|$)/)?.[1] ?? '').replace(/^:\s*/, '');
    const excerpt = clean(block.match(/<div class="entry-content">([\s\S]*?)<\/div>/)?.[1] ?? '');
    const deadline = parseTyDate(closingText) ?? excerptDeadline(excerpt);
    if (!deadline) continue;
    parsed++;
    if (!newest || deadline > newest) newest = deadline;
    if (deadline < today) continue;
    const countries = canonicalCountries(['Kenya']);
    const rec = enrich({
      id: makeId('tenderyetu', postId ?? url),
      source: SOURCE,
      funder: company || null,
      title: title.slice(0, 300),
      url,
      summary: `${excerpt || title}${company ? ` Buyer: ${company}.` : ''} Advert republished from Kenyan newspapers by Tenderyetu; check the buyer's own tender document before bidding.`.slice(0, 1000),
      countries,
      type: 'tender',
      deadline,
      raw: { postId, company, closing: closingText },
    });
    rec.countries = countries;
    records.push(rec);
  }
  return { records, parsed, newest };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function fetchTenderyetu({ today = new Date().toISOString().slice(0, 10) } = {}) {
  const out = new Map();
  for (let page = 1; page <= MAX_PAGES; page++) {
    const url = page === 1 ? BASE_URL : `${BASE_URL}page/${page}/`;
    const res = await fetchRetry(url, { headers: { 'User-Agent': UA } }, { timeoutMs: 45000 });
    if (!res.ok) {
      if (page === 1) throw new Error(`Tenderyetu HTTP ${res.status}`);
      break; // later pages failing: keep what we have
    }
    const { records, parsed } = parseTyPage(await res.text(), today);
    for (const r of records) out.set(r.id, r);
    // Archive is newest-first; once a whole page with readable deadlines has
    // nothing open, older pages won't either.
    if (parsed >= 3 && records.length === 0) break;
    await sleep(PAUSE_MS);
  }
  return [...out.values()];
}
