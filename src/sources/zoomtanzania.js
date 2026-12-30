import { makeId, enrich, stripHtml, canonicalCountries } from '../normalize.js';
import { fetchRetry } from '../http.js';
import { countryForLocation } from './mabumbe.js';

// Zoom Tanzania (zoomtanzania.net) tenders board: private companies, banks,
// NGOs and co-operatives in Tanzania post their own EOIs, RFPs and
// consultancy calls (Twiga Cement, Exim Bank Tanzania, SCCULT/ILCUF...).
// Mostly buyers that never reach Tanzania NeST.
//
// /tenders/ (+ /tenders/page/N/) is a server-rendered WordPress (Civi theme)
// archive of cards:
//   <div class="civi-jobs-item civi-tender-item layout-list tender-156877" data-jobid="156877">
// with an <h3 class="jobs-title"> link, the buyer in a.authour, a category
// (a.cate), a type label (a.label-type) and a location label (a.label-location).
//
// Deadline: taken ONLY from the advert text on the detail page
// ("Submission Deadline: 15/01/2027", "Submission Deadline: Wednesday,
// 18 November 2026, at 17:00 HRS."). The site's own "Closing date" field is
// not trusted: on 2026-12-30 it disagreed with the advert on 2 of 3 notices
// (Exim Bank: site 2026-09-17 = the clarification deadline, advert 21 Sep;
// Twiga Cement: site 2026-12-18, advert 18 Nov). No advert deadline = skipped,
// never invented. This is also why every card's detail is read (the list's
// "N days left" comes from the untrusted field).
// Country: the Location label (Tanzanian city/region); empty = Tanzania (the
// site's scope); any other place is skipped.
// robots.txt allows /tenders/ (disallows /go-apply/, /wp-json/, ?ztz_app_viewer=).
export const LIST_URL = 'https://www.zoomtanzania.net/tenders/';
const SOURCE = 'Zoom Tanzania tenders';
const UA = 'Mozilla/5.0 (compatible; BidRadar/0.1)';
const MAX_PAGES = 5;
const MAX_DETAILS = 40;
const PAUSE_MS = 2000;

const MONTHS = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12,
};

const decode = (s = '') => s
  .replace(/&#8217;|&rsquo;|&#039;|&#39;/g, "'")
  .replace(/&#8211;|&ndash;|&#8212;|&mdash;/g, '-')
  .replace(/&#038;|&amp;/g, '&')
  .replace(/&#160;|&nbsp;/g, ' ')
  .replace(/&quot;|&#8220;|&#8221;/g, '"');
const clean = (s) => stripHtml(decode(s)).replace(/\s+/g, ' ').trim();

// Full or 3-letter English month name -> 1..12, else null.
function month(name) {
  const n = name.toLowerCase();
  const k = Object.keys(MONTHS).find((p) => n.startsWith(p));
  if (!k) return null;
  const full = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'][MONTHS[k] - 1];
  return n.length <= 4 || full.startsWith(n) ? MONTHS[k] : null;
}

function iso(y, m, d) {
  if (!(m >= 1 && m <= 12 && d >= 1 && d <= 31 && y >= 2000 && y <= 2100)) return null;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCMonth() !== m - 1) return null;
  return dt.toISOString().slice(0, 10);
}

// '15/01/2027' (dd/mm, Tanzanian usage), '21 September 2026 at ...',
// 'Wednesday, 18 November 2026, at 17:00', '18th December 2026',
// 'December 18, 2026', '2027-01-15'. Returns ISO or null.
export function parseZoomDate(text = '') {
  const t = text.replace(/\s+/g, ' ').trim();
  let m = t.match(/^(?:[A-Za-z]+,?\s+)?(\d{4})-(\d{2})-(\d{2})\b/);
  if (m) return iso(+m[1], +m[2], +m[3]);
  m = t.match(/^(?:[A-Za-z]+,?\s+)?(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})\b/);
  if (m) return iso(+m[3], +m[2], +m[1]);
  m = t.match(/^(?:[A-Za-z]+,?\s+)?(\d{1,2})(?:st|nd|rd|th)?(?:\s+of)?\s+([A-Za-z]{3,9})\.?,?\s+(\d{4})\b/);
  if (m && month(m[2])) return iso(+m[3], month(m[2]), +m[1]);
  m = t.match(/^(?:[A-Za-z]+,?\s+)?([A-Za-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})\b/);
  if (m && month(m[1])) return iso(+m[3], month(m[1]), +m[2]);
  return null;
}

// Every card on a list page. Throws if the layout changed.
export function parseZoomList(html) {
  if (!/class="content-jobs[^"]*"[^>]*data-post-type="tender"/.test(html)) {
    throw new Error('Zoom Tanzania: tender list not found (page layout changed?)');
  }
  const out = [];
  for (const block of html.split(/(?=<div class="civi-jobs-item civi-tender-item)/).slice(1)) {
    const id = block.match(/data-jobid="(\d+)"/)?.[1];
    const link = block.match(/<h3 class="jobs-title">\s*<a href="([^"]+)">([\s\S]*?)<\/a>/);
    if (!id || !link) continue;
    out.push({
      id,
      url: decode(link[1]),
      title: clean(link[2]),
      buyer: clean(block.match(/<a class="authour[^"]*"[^>]*>([\s\S]*?)<\/a>/)?.[1] ?? '') || null,
      category: clean(block.match(/class="cate[^"]*">([\s\S]*?)<\/a>/)?.[1] ?? ''),
      kind: clean(block.match(/class="label label-type"[^>]*>([\s\S]*?)<\/a>/)?.[1] ?? ''),
      location: clean(block.match(/class="label label-location"[^>]*>([\s\S]*?)<\/a>/)?.[1] ?? ''),
    });
  }
  if (!out.length && !/class="total-jobs">0</.test(html)) {
    throw new Error('Zoom Tanzania: list has no readable cards (page layout changed?)');
  }
  return out;
}

// Detail page: the advert's own deadline, the site's posted date, and whether
// the site marks it expired. Throws if it isn't a tender detail page.
export function parseZoomDetail(html) {
  if (!/class="title-info">\s*Tender ID/.test(html)) {
    throw new Error('Zoom Tanzania: not a tender detail page (layout changed?)');
  }
  const field = (label) => clean(html.match(new RegExp(`class="title-info">\\s*${label}\\s*</p>\\s*<p class="details-info">([\\s\\S]*?)</p>`))?.[1] ?? '');
  const posted = parseZoomDate(field('Date posted'));
  // Advert body only: drop <head> (og:description repeats it, truncated),
  // the insights block (the untrusted Closing date field) and the sidebar.
  let body = html.replace(/<head[\s\S]*?<\/head>/i, '');
  body = body.replace(/<p class="title-info">[\s\S]*?<\/p>\s*<p class="details-info">[\s\S]*?<\/p>/g, ' ');
  body = body.replace(/<aside[\s\S]*?<\/aside>/gi, ' ');
  const text = clean(body.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, ' '));
  const labels = [
    /submission deadline\s*:?\s*/gi,
    /deadline for (?:the )?(?:submission|receipt)(?: of [a-z ]{1,40}?)?\s*(?:is|:)\s*/gi,
    /closing date(?: for [a-z ]{1,40}?)?\s*(?:is|:)\s*/gi,
  ];
  let deadline = null;
  for (const re of labels) {
    for (const m of text.matchAll(re)) {
      deadline = parseZoomDate(text.slice(m.index + m[0].length, m.index + m[0].length + 60));
      if (deadline) break;
    }
    if (deadline) break;
  }
  return { deadline, posted, expired: /class="civi-listing-expired"/.test(html) };
}

export function zoomCountry(location) {
  if (!location) return 'Tanzania';
  return countryForLocation(location);
}

export function toZoomRecord(card, detail, country) {
  const countries = canonicalCountries([country]);
  const what = /consult|terms of reference|\bTOR\b/i.test(`${card.category} ${card.title}`) ? 'Consultancy call' : (card.kind || 'Tender notice');
  const rec = enrich({
    id: makeId('zoomtanzania', card.id),
    source: SOURCE,
    funder: card.buyer,
    title: card.title.slice(0, 300),
    url: card.url,
    summary: `${what}${card.buyer ? ` from ${card.buyer}` : ''}${card.location ? `, ${card.location}` : ''}, ${country}.${card.category ? ` Category: ${card.category}.` : ''} Posted ${detail.posted ?? 'n/a'}. Advert posted on Zoom Tanzania; check the buyer's own documents before bidding.`,
    countries,
    type: 'tender',
    deadline: detail.deadline,
    raw: { zoomId: card.id, category: card.category, kind: card.kind, location: card.location, posted: detail.posted },
  });
  rec.countries = countries;
  rec.deadline = detail.deadline;
  return rec;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function fetchZoomTanzania({ today = new Date().toISOString().slice(0, 10) } = {}) {
  const cards = new Map();
  let partial = null;
  for (let page = 1; page <= MAX_PAGES; page++) {
    if (page > 1) await sleep(PAUSE_MS);
    const url = page === 1 ? LIST_URL : `${LIST_URL}page/${page}/`;
    const res = await fetchRetry(url, { headers: { 'User-Agent': UA } }, { timeoutMs: 45000 });
    if (!res.ok) {
      if (page === 1) throw new Error(`Zoom Tanzania HTTP ${res.status}`);
      if (res.status !== 404) partial = `page ${page} HTTP ${res.status}`;
      break;
    }
    const html = await res.text();
    let list;
    try {
      list = parseZoomList(html);
    } catch (e) {
      if (page === 1) throw e;
      partial = `page ${page}: ${e.message}`;
      break;
    }
    for (const c of list) cards.set(c.id, c);
    if (!list.length || !html.includes(`/tenders/page/${page + 1}/`)) break;
  }

  const out = [];
  let read = 0;
  for (const card of cards.values()) {
    const country = zoomCountry(card.location);
    if (!country) continue;
    if (read >= MAX_DETAILS) { partial ??= `detail cap ${MAX_DETAILS} reached`; break; }
    await sleep(PAUSE_MS);
    read++;
    try {
      const res = await fetchRetry(card.url, { headers: { 'User-Agent': UA } }, { timeoutMs: 45000 });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const detail = parseZoomDetail(await res.text());
      if (!detail.deadline || detail.deadline < today) continue;
      out.push(toZoomRecord(card, detail, country));
    } catch (e) {
      partial ??= `detail ${card.id}: ${e.message}`;
    }
  }
  if (partial) out.partial = partial;
  return out;
}
