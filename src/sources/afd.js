import { makeId, enrich, stripHtml, canonicalCountry } from '../normalize.js';
import { fetchRetry, BROWSER_UA, httpStatusError } from '../http.js';

// AFD (Agence Française de Développement) publishes every notice for the
// projects it finances on its dgMarket portal: the borrower's own agencies
// buying works, goods and consultants (NWSC Uganda, Rwanda Polytechnic,
// Tanzania's TANESCO lines, University of Nairobi, Ethiopian Institute of
// Agricultural Research...). None of it is on UNGM, and much never reaches the
// national portals, so it is a donor-financed public procurement feed.
//
// List: tenders-afd.dgmarket.com/tenders/brandedNoticeList.do (English host),
// a displaytag table, 20 rows a page, newest first (~140 notices worldwide):
// <td class="country">, the title link /tender/<id>, <td class="published">,
// <td class="deadline"> (empty for procurement plans / general notices, which
// are skipped). Only current notices are listed; we still drop past deadlines.
// Detail /tender/<id> carries "Buyer:" (when the notice names one) and the
// notice number; we read it for East Africa rows only.
//
// Session: every page first 302s to web3-login.dgmarket.com (?autoLogin=true),
// which hands an anonymous session back via /um~user/newSession.do; a browser
// does this silently. No account or credentials are involved. We walk that
// handshake with a per-host cookie jar because curlFetch doesn't follow
// redirects. robots.txt allows the list and /tender/ pages (it disallows
// admin, profile and search-refine paths, which we never touch).
export const HOST = 'https://tenders-afd.dgmarket.com';
export const LIST_URL = `${HOST}/tenders/brandedNoticeList.do`;
const SOURCE = 'AFD (French Development Agency) tenders';
const MAX_PAGES = 10;
const MAX_DETAILS = 40;
const PAUSE_MS = 1500;

const MONTHS = {
  jan: 1, feb: 2, fev: 2, mar: 3, apr: 4, avr: 4, may: 5, mai: 5, jun: 6, jui: 7, jul: 7,
  aug: 8, aou: 8, sep: 9, oct: 10, nov: 11, dec: 12,
};

function decode(s = '') {
  return s
    .replace(/&#39;|&#039;|&rsquo;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&nbsp;|&#160;/g, ' ')
    .replace(/&amp;/g, '&');
}

const clean = (s) => stripHtml(decode(s)).replace(/\s+/g, ' ').trim();

// "Jan 11, 2027" / "December 11, 2026 - 00:00" → ISO date; '' → null.
export function parseAfdDate(text) {
  const m = String(text ?? '').match(/\b([A-Za-zéû]{3,})\.?\s+(\d{1,2}),\s*(\d{4})\b/);
  if (!m) return null;
  const key = m[1].toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').slice(0, 3);
  const month = MONTHS[key];
  if (!month || +m[2] < 1 || +m[2] > 31) return null;
  return `${m[3]}-${String(month).padStart(2, '0')}-${String(m[2]).padStart(2, '0')}`;
}

// dgMarket says "Congo, Democratic Republic" (no "of").
export function afdCountry(name) {
  const n = clean(name).replace(/^Congo,\s*Democratic Republic$/i, 'Congo, Democratic Republic of');
  return canonicalCountry(n);
}

// Every row on a list page, open or not: { id, country, rawCountry, title, url, posted, deadline }.
export function parseAfdList(html) {
  if (!/<table[^>]*id="notice"/.test(html)) {
    throw new Error('AFD dgMarket: notice table not found (layout changed or session handshake failed?)');
  }
  const body = html.slice(html.indexOf('<tbody'), html.indexOf('</tbody>'));
  const rows = [];
  for (const tr of body.split(/<tr[\s>]/).slice(1)) {
    const rawCountry = tr.match(/<td class="country">([\s\S]*?)<\/td>/)?.[1];
    const link = tr.match(/<a href="\/tender\/(\d+)"[^>]*>([\s\S]*?)<\/a>/);
    if (rawCountry == null || !link) continue;
    rows.push({
      id: link[1],
      rawCountry: clean(rawCountry),
      country: afdCountry(rawCountry),
      title: clean(link[2]),
      url: `${HOST}/tender/${link[1]}`,
      posted: parseAfdDate(tr.match(/<td class="published"[^>]*>([\s\S]*?)<\/td>/)?.[1]),
      deadline: parseAfdDate(clean(tr.match(/<td class="deadline"[^>]*>([\s\S]*?)<\/td>/)?.[1] ?? '')),
    });
  }
  return rows;
}

// Open East Africa rows only; no deadline = plan/general notice, skipped.
export function openEaRows(rows, today = new Date().toISOString().slice(0, 10)) {
  return rows.filter((r) => r.country && r.deadline && r.deadline >= today);
}

// "Label:&nbsp;&nbsp;</td><td ...>value</td>" pairs on the detail page.
export function parseAfdDetail(html) {
  const field = (label) => {
    const re = new RegExp(`>\\s*${label}:(?:&nbsp;|\\s)*</td>\\s*<td[^>]*>([\\s\\S]*?)</td>`, 'i');
    const v = html.match(re)?.[1];
    return v == null ? null : clean(v) || null;
  };
  return {
    buyer: field('Buyer'),
    ref: field('Notice/Contract Number'),
    city: field('City/Locality'),
    deadline: parseAfdDate(field('Deadline \\(local time\\)')),
  };
}

// A list page in the normal dgMarket chrome ("View notices" title) with no
// notice table: the pager can advertise a page past the end when the list
// shrinks (2026-12-08: page 7 held 1 row and Next pointed at an empty page 8),
// so that page means "end of list", not a layout change.
export function isEmptyAfdPage(html) {
  return !/<table[^>]*id="notice"/.test(html) && /<title>[\s\S]*?View[\s\S]*?notices[\s\S]*?dgMarket[\s\S]*?<\/title>/i.test(html);
}

export const hasNextPage = (html) => /selPageNumber=\d+"[^>]*>\s*Next\s*</.test(html);

// "UGANDA - National Water and Sewerage Corporation" → the agency name;
// "Agence Française de Développement - Buyer" (AFD buying itself) → AFD.
export function cleanAfdBuyer(name) {
  const s = clean(name ?? '');
  if (!s) return null;
  if (/^Agence Fran[cç]aise de D[eé]veloppement\b/i.test(s)) return 'Agence Française de Développement (AFD)';
  const m = s.match(/^([A-Z][A-Z ,.'()-]+?) - (.+)$/);
  return m ? m[2].trim() : s;
}

export function toAfdRecord(row, detail = {}) {
  const buyer = cleanAfdBuyer(detail.buyer);
  // The list date wins: it's what the portal sorts and filters on.
  const deadline = row.deadline ?? detail.deadline ?? null;
  const where = [detail.city, row.country].filter(Boolean).join(', ');
  const rec = enrich({
    id: makeId('afd', row.id),
    source: SOURCE,
    // Unnamed buyer: leave empty rather than call AFD the buyer.
    funder: buyer,
    title: row.title.slice(0, 300),
    url: row.url,
    summary: `${row.title}. ${buyer ? `Buyer: ${buyer}. ` : ''}${detail.ref ? `Ref: ${detail.ref}. ` : ''}Financed by the French Development Agency (AFD)${where ? `, ${where}` : ''}. Full notice and documents on AFD's dgMarket portal.`.slice(0, 1000),
    countries: [row.country],
    type: 'tender',
    deadline,
    raw: { noticeId: row.id, posted: row.posted, buyer, ref: detail.ref ?? null, country: row.rawCountry },
  });
  rec.countries = [row.country];
  return rec;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Minimal per-host cookie jar for the dgMarket session handshake.
function makeJar() {
  const jar = new Map(); // host -> Map(name -> value)
  return {
    store(url, cookies = []) {
      const host = new URL(url).host;
      if (!jar.has(host)) jar.set(host, new Map());
      for (const c of cookies) {
        const [pair] = c.split(';');
        const i = pair.indexOf('=');
        if (i > 0) jar.get(host).set(pair.slice(0, i).trim(), pair.slice(i + 1).trim());
      }
    },
    header(url) {
      const m = jar.get(new URL(url).host);
      return m ? [...m].map(([k, v]) => `${k}=${v}`).join('; ') : '';
    },
  };
}

async function get(url, jar) {
  let current = url;
  for (let hop = 0; hop < 6; hop++) {
    const cookie = jar.header(current);
    const res = await fetchRetry(current, { headers: { 'User-Agent': BROWSER_UA, ...(cookie ? { Cookie: cookie } : {}) } }, { timeoutMs: 45000 });
    jar.store(current, res.cookies);
    if (res.status >= 300 && res.status < 400 && res.location) {
      current = new URL(res.location, current).toString();
      continue;
    }
    if (!res.ok) throw httpStatusError(res.status, await res.text());
    return res.text();
  }
  throw new Error('AFD dgMarket: session handshake redirect loop');
}

export async function fetchAfd({ today = new Date().toISOString().slice(0, 10) } = {}) {
  const jar = makeJar();
  const rows = new Map();
  let partial = null;
  for (let page = 1; page <= MAX_PAGES; page++) {
    const url = page === 1 ? LIST_URL : `${LIST_URL}?d-446978-s=p&d-446978-p=${page}&d-446978-n=1&selPageNumber=${page}`;
    let html;
    try {
      html = await get(url, jar);
    } catch (e) {
      if (page === 1) throw new Error(`AFD dgMarket list: ${e.message}`);
      partial = `page ${page}: ${e.message}`;
      break;
    }
    // Past page 1, an empty page ends the list and any other parse failure
    // keeps what we have (partial) instead of failing the whole source.
    if (page > 1 && isEmptyAfdPage(html)) break;
    let pageRows;
    try {
      pageRows = parseAfdList(html);
    } catch (e) {
      if (page === 1) throw e;
      partial = `page ${page}: ${e.message}`;
      break;
    }
    for (const r of pageRows) rows.set(r.id, r);
    // Pages can hold fewer than 20 rows mid-list (page 4 had 19 on 2026-12-07),
    // so only the Next link decides.
    if (!hasNextPage(html)) break;
    await sleep(PAUSE_MS);
  }
  const open = openEaRows([...rows.values()], today);
  const records = [];
  for (const [i, row] of open.entries()) {
    let detail = {};
    if (i < MAX_DETAILS) {
      await sleep(PAUSE_MS);
      try {
        detail = parseAfdDetail(await get(row.url, jar));
      } catch {
        detail = {}; // list row alone is a valid record
      }
    }
    records.push(toAfdRecord(row, detail));
  }
  if (partial) records.partial = partial;
  return records;
}
