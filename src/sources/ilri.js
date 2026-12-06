import { makeId, enrich, stripHtml } from '../normalize.js';
import { fetchRetry, BROWSER_UA } from '../http.js';

// ILRI (International Livestock Research Institute, a CGIAR centre) runs its
// procurement from two campuses: Nairobi (HQ, Kenya) and Addis Ababa
// (Ethiopia). ilri.org/tenders is a server-rendered Drupal view: two tables
// (open, then "Expired"), columns Title | Reference No. | Posted <time> |
// Deadline "14 Dec 2026" | Status | View link. The Status cell can still say
// "Open" after the deadline, so we keep rows only by deadline >= today and
// drop Awarded/Closed/Cancelled. Country is read from ILRI's own fields: the
// reference ("ILRI-AA/..." = Addis Ababa campus, ".../KE..." = Kenya office),
// else the title, else the open item's detail page (campus or procurement
// mailbox named there). No country found = skipped, never guessed.
// robots.txt allows /tenders.
export const LIST_URL = 'https://www.ilri.org/tenders';
const BASE = 'https://www.ilri.org';
const SOURCE = 'ILRI (International Livestock Research Institute)';
const PAUSE_MS = 2000;

const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };

function clean(s = '') {
  return stripHtml(s).replace(/&amp;/g, '&').replace(/&#0?39;|&rsquo;/g, "'").replace(/\s+/g, ' ').trim();
}

// "14 Dec 2026" / "15 January 2027" -> ISO date
export function parseIlriDate(text) {
  const m = (text ?? '').match(/(\d{1,2})\s+([A-Za-z]{3})[a-z]*\.?\s+(\d{4})/);
  if (!m) return null;
  const mo = MONTHS[m[2].toLowerCase()];
  const d = +m[1];
  if (!mo || d < 1 || d > 31) return null;
  return `${m[3]}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

// Country from the reference or title. Returns null if neither says.
export function ilriCountryFromFields(ref = '', title = '') {
  if (/ILRI[-\s]?AA\b|\/ET\b|\bET[-\/]/i.test(ref)) return 'Ethiopia';
  if (/\/\s*KE\b|\bKE[-\/\s]/i.test(ref)) return 'Kenya';
  const eth = /\b(Ethiopia|Addis Ababa)\b/i.test(title);
  const ken = /\b(Kenya|Nairobi)\b/i.test(title);
  if (eth && !ken) return 'Ethiopia';
  if (ken && !eth) return 'Kenya';
  return null;
}

// Country from the detail page body: campus named for delivery, or the
// procurement mailbox that receives bids. Ambiguous = null.
export function ilriCountryFromDetail(html = '') {
  const main = html.match(/<main[\s\S]*?<\/main>/i)?.[0] ?? html;
  const text = clean(main);
  const eth = (text.match(/Addis Ababa|Ethiopia|ProcurementEthiopia/gi) || []).length;
  const ken = (text.match(/Nairobi|Kenya|ProcurementKenya/gi) || []).length;
  if (eth > ken) return 'Ethiopia';
  if (ken > eth) return 'Kenya';
  return null;
}

export function parseIlriList(html, today = new Date().toISOString().slice(0, 10)) {
  if (!/views-field-field-reference-number/.test(html)) {
    throw new Error('ILRI: tender table not found (page layout changed?)');
  }
  const rows = html.split(/<tr>/).slice(1);
  const out = [];
  for (const row of rows) {
    const cell = (h) => row.match(new RegExp(`headers="${h}(?:--\\d+)?"[^>]*>([\\s\\S]*?)</td>`))?.[1] ?? '';
    const title = clean(cell('view-title-table-column'));
    if (!title) continue;
    const ref = clean(cell('view-field-reference-number-table-column'));
    const deadline = parseIlriDate(clean(cell('view-field-deadline-table-column')));
    const status = clean(cell('view-field-tender-status-table-column'));
    const posted = row.match(/<time datetime="(\d{4}-\d{2}-\d{2})/)?.[1] ?? null;
    const href = row.match(/<a href="(\/tenders\/[^"]+)"/)?.[1];
    if (!href) continue;
    if (!deadline || deadline < today) continue; // never invent a deadline
    if (/awarded|closed|cancel/i.test(status)) continue;
    out.push({ title, ref: /^no reference$/i.test(ref) ? '' : ref, deadline, posted, status, url: BASE + href });
  }
  return out;
}

export function toIlriRecord(item, country) {
  const isCall = /call for (proposals|applications)|grant/i.test(item.title);
  const rec = enrich({
    id: makeId('ilri', item.ref || item.url),
    source: SOURCE,
    funder: country === 'Ethiopia' ? 'ILRI Ethiopia (Addis Ababa)' : 'ILRI Kenya (Nairobi)',
    title: item.title.slice(0, 300),
    url: item.url,
    summary: `${isCall ? 'Call for proposals' : 'Tender'} by the International Livestock Research Institute (ILRI, a CGIAR research centre), ${country === 'Ethiopia' ? 'Addis Ababa campus' : 'Nairobi campus'}.${item.ref ? ` Reference ${item.ref}.` : ''} Posted ${item.posted ?? 'n/a'}.`,
    countries: [country],
    type: isCall ? 'grant' : 'tender',
    deadline: item.deadline,
    raw: { ref: item.ref, posted: item.posted, status: item.status },
  });
  rec.countries = [country];
  rec.deadline = item.deadline;
  return rec;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function fetchIlri() {
  const res = await fetchRetry(LIST_URL, { headers: { 'User-Agent': BROWSER_UA } }, { timeoutMs: 60000 });
  if (!res.ok) throw new Error(`ILRI HTTP ${res.status}`);
  const items = parseIlriList(await res.text());
  const out = [];
  for (const item of items) {
    let country = ilriCountryFromFields(item.ref, item.title);
    if (!country) {
      await sleep(PAUSE_MS);
      try {
        const d = await fetchRetry(item.url, { headers: { 'User-Agent': BROWSER_UA } }, { timeoutMs: 30000 });
        if (d.ok) country = ilriCountryFromDetail(await d.text());
      } catch { /* skip item: no country */ }
    }
    if (!country) continue;
    out.push(toIlriRecord(item, country));
  }
  return out;
}
