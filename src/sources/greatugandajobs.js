import { makeId, enrich, stripHtml } from '../normalize.js';
import { fetchRetry } from '../http.js';

// Great Uganda Jobs (greatugandajobs.com) is a big Ugandan jobs board (Joomla +
// JS Jobs). Its "Tenders in Uganda" category reposts tender adverts from the
// newspapers: schools, churches, NGOs (Plan International, JCRC, Water
// Mission), technical institutes and parastatals (NITA-U, URA, UETCL, UTB),
// several of which never reach the PPDA eGP portal. The category page is
// server-rendered, newest first, 20 cards per page: one
// <div id="js-jobs-wrapper"> per advert with the buyer's logo title, a
// /job-detail/ link whose slug ends in the numeric job id, "Job Category:
// Tenders in Uganda" and "Deadline of this Job: Wednesday, December 30 2026".
// Everything older than the first page is long closed (cards 30+ days old), so
// only page 1 is read (robots.txt allows the category and detail paths).
//
// The card's "Deadline of this Job" is a field the site's editors fill in, and
// it is sometimes the bid-opening date rather than the submission deadline
// (Ibanda SS on 2026-12-03: card says Dec 8, the advert says "Deadline for
// submission 4th December 2026"). So each open card's detail page is read
// (with a pause) and a submission deadline in the advert text (og:description)
// wins when it falls on or before the card date. Never invented: no date,
// no record. Country is Uganda from the page's own category field ("Tenders in
// Uganda"); cards in any other category are skipped. Regulatory "Notice of
// intended application for a licence" posts are not tenders and are skipped.
export const LIST_URL = 'https://www.greatugandajobs.com/job-categories/newest-jobs/category-tenders-in-uganda-72';
const BASE = 'https://www.greatugandajobs.com';
const SOURCE = 'Great Uganda Jobs tenders';
const UA = 'Mozilla/5.0 (compatible; BidRadar/0.1)';
const PAUSE_MS = 2500;
const MAX_DETAILS = 25;

const MONTHS = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12,
};

function decode(s = '') {
  return s
    .replace(/&#0?39;|&apos;|&#8217;|&rsquo;/g, "'")
    .replace(/&#8211;|&ndash;/g, '–')
    .replace(/&quot;/g, '"')
    .replace(/&nbsp;?/g, ' ')
    .replace(/&amp;/g, '&');
}

function clean(s = '') {
  return stripHtml(decode(s)).replace(/\s+/g, ' ').trim();
}

function iso(y, mo, d) {
  if (!mo || mo < 1 || mo > 12 || d < 1 || d > 31 || y < 2000 || y > 2100) return null;
  return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

function month(name) {
  return MONTHS[(name ?? '').toLowerCase().slice(0, 4)] ?? MONTHS[(name ?? '').toLowerCase().slice(0, 3)] ?? null;
}

// "Wednesday, December 30 2026" / "December 30, 2026" -> "2026-12-30"
export function parseCardDate(text) {
  const m = (text ?? '').match(/([A-Za-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})/);
  if (!m) return null;
  return iso(+m[3], month(m[1]), +m[2]);
}

// First date in a snippet: "4th December 2026", "December 4, 2026",
// "04/12/2026" (Ugandan adverts are day-first).
function firstDate(s) {
  const pats = [
    [/(\d{1,2})(?:st|nd|rd|th)?\s+(?:of\s+)?([A-Za-z]{3,9}),?\s+(\d{4})/, (m) => iso(+m[3], month(m[2]), +m[1])],
    [/([A-Za-z]{3,9})\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})/, (m) => iso(+m[3], month(m[1]), +m[2])],
    [/\b(\d{1,2})[/.](\d{1,2})[/.](\d{4})\b/, (m) => iso(+m[3], +m[2], +m[1])],
  ];
  let best = null;
  for (const [re, fn] of pats) {
    const m = s.match(re);
    if (!m) continue;
    const d = fn(m);
    if (d && (best === null || m.index < best.at)) best = { at: m.index, d };
  }
  return best?.d ?? null;
}

// Submission deadline stated in the advert text, if any.
export function parseAdvertDeadline(text) {
  const t = (text ?? '').replace(/\s+/g, ' ');
  const re = /(deadline(?: for (?:the )?(?:submission|receipt)(?: of (?:bids|proposals|applications|eois?|expressions? of interest))?)?|closing date|submitted (?:to [^.]{0,80}?)?(?:on or )?before|not later than|latest by)/gi;
  let m;
  while ((m = re.exec(t))) {
    const snippet = t.slice(m.index + m[0].length, m.index + m[0].length + 90);
    // Stop at a bid-opening clause so its date is never taken as the deadline.
    const cut = snippet.search(/opening|opened/i);
    const d = firstDate(cut >= 0 ? snippet.slice(0, cut) : snippet);
    if (d) return d;
  }
  return null;
}

// "<what> tender at <buyer>" -> "<what>"
function tidyTitle(raw, buyer) {
  let t = clean(raw).replace(/\s+(?:tender|job) at\s+.+$/i, '').trim();
  if (!t) t = clean(raw);
  return buyer && !t.toLowerCase().includes(buyer.toLowerCase()) ? `${t} – ${buyer}` : t;
}

export function parseGujList(html, today = new Date().toISOString().slice(0, 10)) {
  if (!/id="js-jobs-wrapper"/.test(html) && !/Jobs By Category/.test(html)) {
    throw new Error('Great Uganda Jobs: tender list not found (page layout changed?)');
  }
  const blocks = html.split('<div id="js-jobs-wrapper">').slice(1);
  const out = [];
  for (const block of blocks) {
    const link = block.match(/class="jobtitle" href="([^"]+)">([\s\S]*?)<\/a>/);
    if (!link) continue;
    const jobId = link[1].match(/-(\d+)$/)?.[1];
    if (!jobId) continue;
    const category = clean(block.match(/Job Category: <\/span>([\s\S]*?)<\/div>/)?.[1] ?? '');
    if (!/tenders in uganda/i.test(category)) continue;
    const rawTitle = clean(link[2]);
    if (/^notice of intended application/i.test(rawTitle)) continue;
    // Buyer: the "... tender at <buyer>" tail of the title (proper case), else
    // the company logo title (sometimes lower-cased by the editors).
    const buyer = rawTitle.match(/\s(?:tender|job) at\s+(.+)$/i)?.[1]?.trim() ||
      clean(block.match(/class="js-image">\s*<a [^>]*>\s*<img [^>]*title="([^"]*)"/)?.[1] ?? '') || null;
    const deadline = parseCardDate(clean(block.match(/Deadline of this Job:[\s\S]*?class="get-text">([^<]*)</)?.[1] ?? ''));
    if (!deadline || deadline < today) continue;
    const station = clean(block.match(/Duty Station:[\s\S]*?class="get-text">([^<]*)</)?.[1] ?? '') || null;
    const posted = clean(block.match(/Posted: <\/span>([^<]*)</)?.[1] ?? '') || null;
    // The category page links /job-categories/job-detail/..., which 301s to
    // the canonical /jobs/job-detail/... (our fetcher does not follow redirects).
    const href = decode(link[1]).replace(/^\/job-categories\/job-detail\//, '/jobs/job-detail/');
    out.push({
      jobId,
      title: tidyTitle(link[2], buyer),
      rawTitle,
      buyer,
      cardDeadline: deadline,
      station,
      posted,
      url: new URL(href, BASE).href,
    });
  }
  return out;
}

// og:description carries the full advert text as plain text.
export function parseGujDetail(html) {
  const m = html.match(/<meta property="og:description" content="([\s\S]*?)"\s*\/>/);
  return m ? clean(m[1]) : '';
}

export function toRecord(card, advertText = '', today = new Date().toISOString().slice(0, 10)) {
  const stated = parseAdvertDeadline(advertText);
  // The advert's own submission date wins when it is not later than the card
  // date (the card is sometimes the bid-opening day) and not absurdly earlier.
  let deadline = card.cardDeadline;
  let deadlineFrom = 'card';
  if (stated && stated <= card.cardDeadline && stated >= addDays(card.cardDeadline, -60)) {
    deadline = stated;
    deadlineFrom = 'advert';
  }
  if (deadline < today) return null;
  const rec = enrich({
    id: makeId('greatugandajobs', card.jobId),
    source: SOURCE,
    funder: card.buyer,
    title: card.title.slice(0, 300),
    url: card.url,
    summary: `Tender notice${card.buyer ? ` by ${card.buyer}` : ''} (Uganda), reposted on Great Uganda Jobs. ${advertText ? advertText.slice(0, 400) : 'Full notice on the linked page.'}`,
    countries: ['Uganda'],
    type: 'tender',
    deadline,
    raw: { jobId: card.jobId, buyer: card.buyer, station: card.station, posted: card.posted, cardDeadline: card.cardDeadline, deadlineFrom },
  });
  rec.countries = ['Uganda'];
  return rec;
}

function addDays(isoDate, n) {
  const d = new Date(`${isoDate}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function fetchGreatUgandaJobs() {
  const today = new Date().toISOString().slice(0, 10);
  const res = await fetchRetry(LIST_URL, { headers: { 'User-Agent': UA } }, { timeoutMs: 90000 });
  if (!res.ok) throw new Error(`Great Uganda Jobs HTTP ${res.status}`);
  const html = await res.text();
  const cards = parseGujList(html, today);
  if (!cards.length && (html.match(/class="jobtitle"/g) ?? []).length && !/Deadline of this Job/.test(html)) {
    throw new Error('Great Uganda Jobs: cards listed but no deadlines parsed (layout changed?)');
  }
  const out = [];
  let detailFailures = 0;
  for (const card of cards.slice(0, MAX_DETAILS)) {
    let text = '';
    try {
      await sleep(PAUSE_MS);
      const d = await fetchRetry(card.url, { headers: { 'User-Agent': UA } }, { timeoutMs: 60000 });
      if (d.ok) text = parseGujDetail(await d.text());
      else detailFailures++;
    } catch {
      detailFailures++; // the card deadline still stands
    }
    const rec = toRecord(card, text, today);
    if (rec) out.push(rec);
  }
  if (detailFailures) out.partial = `${detailFailures} detail page(s) unreadable, card deadline used`;
  return out;
}
