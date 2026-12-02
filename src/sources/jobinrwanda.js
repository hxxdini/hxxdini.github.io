import { makeId, enrich, stripHtml } from '../normalize.js';
import { fetchRetry } from '../http.js';

// Job in Rwanda (jobinrwanda.com) is Rwanda's main jobs board. Its "Tenders"
// tab carries tender notices from NGOs/INGOs (SOS, Compassion church projects,
// conservation bodies), donor projects (GIZ), schools and private companies:
// buyers that never touch Umucyo. The tab is a server-rendered Drupal view,
// one <article data-history-node-id="N"> teaser per notice: title link
// (/job/<slug>), employer link (the buyer), location (a Rwandan town or
// district), "Published on dd-mm-yyyy" and "Deadline <time datetime=ISO>
// dd-mm-yyyy</time>". The site only covers Rwanda, so country = Rwanda (every
// location seen on 2026-11-30 is a Rwandan place). Notices without a deadline
// are skipped (never invented); past deadlines are dropped. robots.txt allows
// /jobs/ and /job/. All open tenders fit on one page today (98); a pager, if it
// ever appears, is followed up to MAX_PAGES with a pause.
//
// The "Consultancy" tab (/jobs/consultancy, added 2026-12-02) is the same view
// with badge "Consultancy": paid consultancy assignments from NGOs/INGOs and
// donor agencies (Save the Children, CARE, Jhpiego, Expertise France, AWF).
// These are procurement of services, so they go out as their own source with
// type 'tender' (same as ReliefWeb consultancies). The "Public adverts" tab
// only repeats tenders already in /jobs/tender, and "Others" is training ads
// and auctions, so neither is read.
export const LIST_URL = 'https://www.jobinrwanda.com/jobs/tender';
export const CONSULTANCY_URL = 'https://www.jobinrwanda.com/jobs/consultancy';
const BASE = 'https://www.jobinrwanda.com';
const SOURCE = 'Job in Rwanda tenders';
const CONSULTANCY_SOURCE = 'Job in Rwanda consultancies';
const TABS = {
  tender: { source: SOURCE, badge: /tender/i, idPrefix: 'jobinrwanda', label: 'Tender notice', listUrl: LIST_URL },
  consultancy: { source: CONSULTANCY_SOURCE, badge: /consultancy/i, idPrefix: 'jobinrwanda', label: 'Consultancy call', listUrl: CONSULTANCY_URL },
};
const UA = 'Mozilla/5.0 (compatible; BidRadar/0.1)';
const MAX_PAGES = 5;
const PAUSE_MS = 2000;

function decode(s = '') {
  return s
    .replace(/&#0?39;|&apos;|&#8217;|&rsquo;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&');
}

function clean(s = '') {
  // decode first: stripHtml turns unknown entities (&#039;) into spaces.
  return stripHtml(decode(s)).replace(/\s+/g, ' ').trim();
}

// "14-12-2026" -> "2026-12-14"
export function parseJirDate(text) {
  const m = (text ?? '').match(/(\d{1,2})-(\d{1,2})-(\d{4})/);
  if (!m) return null;
  const [, d, mo, y] = m;
  if (+mo < 1 || +mo > 12 || +d < 1 || +d > 31) return null;
  return `${y}-${mo.padStart(2, '0')}-${d.padStart(2, '0')}`;
}

// Town names come in mixed case ("kigali", "KIREHE", "Kigali City").
function tidyPlace(s) {
  const t = clean(s);
  if (!t) return null;
  return t.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
}

export function parseJirTenders(html, today = new Date().toISOString().slice(0, 10)) {
  return parseJirTab(html, 'tender', today);
}

export function parseJirConsultancies(html, today = new Date().toISOString().slice(0, 10)) {
  return parseJirTab(html, 'consultancy', today);
}

function parseJirTab(html, tabKey, today) {
  const tab = TABS[tabKey];
  if (!/class="[^"]*view-jobs-display|node--type-job/.test(html) && !/Jobs Tabs Menu/.test(html)) {
    throw new Error('Job in Rwanda: tender list not found (page layout changed?)');
  }
  const blocks = html.split('<article data-history-node-id="').slice(1);
  const out = [];
  for (const block of blocks) {
    const nid = block.match(/^(\d+)"/)?.[1];
    const titleM = block.match(/<a href="(\/job\/[^"]+)"><h5 class="card-title">([\s\S]*?)<\/h5><\/a>/);
    if (!nid || !titleM) continue;
    const title = clean(titleM[2]);
    if (!title) continue;
    const badge = clean(block.match(/class="badge[^"]*">([^<]*)</)?.[1] ?? '');
    if (badge && !tab.badge.test(badge)) continue; // other tabs' items (jobs etc.) are skipped
    const text = block.match(/<p class="card-text">([\s\S]*?)<\/p>/)?.[1] ?? '';
    const buyer = clean(text.match(/<a href="\/employer\/[^"]*">([\s\S]*?)<\/a>/)?.[1] ?? '') || null;
    const place = tidyPlace(text.match(/fa-map-marker-alt"><\/i>([^|<]*)\|/)?.[1] ?? '');
    const published = parseJirDate(text.match(/Published on\s*([\d-]+)/)?.[1]);
    const timeM = text.match(/<time datetime="([^"]+)"[^>]*>([^<]*)<\/time>/);
    // The displayed date is Kigali-local; the datetime attr is UTC.
    const deadline = parseJirDate(timeM?.[2]) ?? (timeM?.[1]?.match(/^\d{4}-\d{2}-\d{2}/)?.[0] ?? null);
    if (!deadline || deadline < today) continue;
    const url = BASE + decode(titleM[1]);
    const rec = enrich({
      id: makeId(tab.idPrefix, nid),
      source: tab.source,
      funder: buyer,
      title: title.slice(0, 300),
      url,
      summary: `${tab.label}${buyer ? ` by ${buyer}` : ''}${place ? ` (${place}, Rwanda)` : ' (Rwanda)'}, posted on Job in Rwanda. Published ${published ?? 'n/a'}. Full notice and bid documents on the linked page.`,
      countries: ['Rwanda'],
      type: 'tender',
      deadline,
      raw: { nid, tab: tabKey, buyer, place, published, deadlineUtc: timeM?.[1] ?? null },
    });
    rec.countries = ['Rwanda'];
    out.push(rec);
  }
  return out;
}

// Next-page href from the Drupal pager, if any ("?page=1").
export function nextPageUrl(html, listUrl = LIST_URL) {
  const m = html.match(/<a href="([^"]*[?&]page=\d+[^"]*)"[^>]*rel="next"/) ??
    html.match(/rel="next"[^>]*href="([^"]*[?&]page=\d+[^"]*)"/);
  if (!m) return null;
  const href = decode(m[1]);
  return href.startsWith('http') ? href : href.startsWith('?') ? listUrl + href : BASE + href;
}

export async function fetchJobInRwanda() {
  return fetchTab('tender');
}

export async function fetchJobInRwandaConsultancies() {
  return fetchTab('consultancy');
}

async function fetchTab(tabKey) {
  const tab = TABS[tabKey];
  const out = [];
  const seen = new Set();
  let url = tab.listUrl;
  for (let page = 0; url && page < MAX_PAGES; page++) {
    if (page) await new Promise((r) => setTimeout(r, PAUSE_MS));
    const res = await fetchRetry(url, { headers: { 'User-Agent': UA } }, { timeoutMs: 60000 });
    if (!res.ok) throw new Error(`Job in Rwanda HTTP ${res.status}`);
    const html = await res.text();
    const recs = parseJirTab(html, tabKey, new Date().toISOString().slice(0, 10));
    if (page === 0 && !recs.length && /<article data-history-node-id=/.test(html)) {
      // Cards listed but none parsed: a layout change, not an empty list.
      const anyDated = /<time datetime=/.test(html);
      if (!anyDated) throw new Error('Job in Rwanda: cards listed but no deadlines parsed (layout changed?)');
    }
    for (const r of recs) if (!seen.has(r.id)) { seen.add(r.id); out.push(r); }
    url = nextPageUrl(html, tab.listUrl);
  }
  return out;
}
