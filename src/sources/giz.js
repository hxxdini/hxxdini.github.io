import { makeId, enrich, stripHtml } from '../normalize.js';
import { fetchRetry, BROWSER_UA } from '../http.js';

// GIZ (Deutsche Gesellschaft für Internationale Zusammenarbeit) publishes its
// international tenders on its own cosinex "Vergabemarktplatz"
// (ausschreibungen.giz.de). The home page carries a public, server-rendered
// table of current announcements, 20 rows a page, newest first:
//   Veröffentlicht <abbr title='07.12.2026 um 14:17 Uhr'>07.12.2026</abbr>
//   Angebots-/Teilnahmefrist <abbr title='15.01.2027 um 12:00 Uhr'>…</abbr>
//     ('nv' = no deadline, e.g. awarded contracts or prior information)
//   Bezeichnung (title), Typ ('UVgO<br />Ausschreibung', 'VgV<br />TNW',
//     'VgV<br />Vergebener Auftrag'...), Ausschreibende Stelle, project link
//     /Satellite/public/company/projectForwarding.do?pid=N (public overview).
// Paging: ?method=showTable&fromSearch=1&selectedTablePagePROJECT_RESULT=N,
// no session needed; "Seite: 1 von 12 - Gesamteinträge: 237". Pages are
// ISO-8859-1. robots.txt allows everything; we pause between pages.
//
// GIZ's own place of performance is always Eschborn/Bonn (head office), so
// the country only shows in the title ("…in Ethiopias TVET System", "…Kenya
// National AI Strategy"). We keep rows whose title names exactly one East
// African country (English or German spelling, or an EA capital); regional
// titles ("East Africa", "Sub-Sahara Africa") have no country field and are
// skipped. Only open calls with a real deadline: Ausschreibung (tender) and
// TNW (Teilnahmewettbewerb, request to participate). Local tenders by GIZ
// country offices are not on this platform.
export const BASE = 'https://ausschreibungen.giz.de';
export const LIST_URL = `${BASE}/Satellite/company/welcome.do`;
const SOURCE = 'GIZ (German development agency) tenders';
const PAUSE_MS = 2000;
const MAX_PAGES = 20;

export function pageUrl(n) {
  return `${LIST_URL}?method=showTable&fromSearch=1&selectedTablePagePROJECT_RESULT=${n}`;
}

// English + German names and capitals. Bare "Kongo"/"Congo" and "Sudan" are
// left out (Republic of Congo and Sudan are not East Africa).
const COUNTRY_PATTERNS = [
  ['Uganda', /\buganda\b|\bkampala\b/i],
  ['Kenya', /\bkenya|\bkenia|\bnairobi\b|\bmombasa\b/i],
  ['Tanzania', /\btanzania|\btansania|\bdar es salaam\b|\bdodoma\b|\bzanzibar\b|\bsansibar\b/i],
  ['Rwanda', /\brwanda|\bruanda|\bkigali\b/i],
  ['Burundi', /\bburundi|\bbujumbura\b|\bgitega\b/i],
  ['South Sudan', /\bsouth[- ]sudan|(?<![a-z])südsudan|\bsuedsudan|\bjuba\b/i],
  ['Ethiopia', /\bethiopia|(?<![a-z])äthiopien|\baethiopien|\baddis abeba\b|\baddis ababa\b/i],
  ['Somalia', /\bsomali(a|land)\b|\bmogadishu\b|\bmogadischu\b|\bhargeisa\b/i],
  ['DR Congo', /\bdr[- ]?(c|congo|kongo)\b|\bdemocratic republic of (the )?congo\b|\bdemokratische republik kongo\b|\bkinshasa\b|\bgoma\b/i],
];

export function titleCountries(title = '') {
  return COUNTRY_PATTERNS.filter(([, re]) => re.test(title)).map(([c]) => c);
}

function clean(s = '') {
  return stripHtml(String(s).replace(/<br\s*\/?>/gi, ' ').replace(/&amp;/g, '&')).replace(/\s+/g, ' ').trim();
}

// '15.01.2027' -> '2027-01-15'
export function parseGizDate(text) {
  const m = String(text ?? '').match(/(\d{2})\.(\d{2})\.(\d{4})/);
  if (!m) return null;
  const d = +m[1];
  const mo = +m[2];
  if (d < 1 || d > 31 || mo < 1 || mo > 12) return null;
  return `${m[3]}-${m[2]}-${m[1]}`;
}

export function parseGizPageCount(html = '') {
  const m = html.match(/Seite:\s*\d+\s*von\s*(\d+)/);
  return m ? +m[1] : 1;
}

// All rows of one list page, open or not.
export function parseGizList(html = '') {
  if (!/projectForwarding\.do\?pid=/.test(html) && !/Aktuelle Bekanntmachungen/.test(html)) {
    throw new Error('GIZ: announcements table not found (page layout changed?)');
  }
  const out = [];
  for (const tr of html.split(/<tr[\s>]/i).slice(1)) {
    const pid = tr.match(/projectForwarding\.do\?pid=(\d+)/)?.[1];
    if (!pid) continue;
    const cells = tr.split(/<td[\s>]/i).slice(1);
    if (cells.length < 5) continue;
    const posted = parseGizDate(cells[0].match(/<abbr[^>]*>([\s\S]*?)<\/abbr>/)?.[1]);
    // Deadline cell: a dated <abbr>, or <abbr title='Die Frist ist … nicht vorhanden'>nv</abbr>.
    const deadline = parseGizDate(cells[1].match(/<abbr[^>]*>\s*([\d.]+)\s*<\/abbr>/)?.[1]);
    const deadlineTime = cells[1].match(/title='\d{2}\.\d{2}\.\d{4} um (\d{2}:\d{2}) Uhr'/)?.[1] ?? null;
    const title = clean(cells[2].replace(/<\/td>[\s\S]*$/, '').replace(/^[^<>]*>/, ''));
    const kind = clean(cells[3].replace(/<\/td>[\s\S]*$/, '').replace(/^[^<>]*>/, ''));
    const buyer = clean(cells[4].replace(/<\/td>[\s\S]*$/, '').replace(/^[^<>]*>/, ''));
    out.push({ pid, posted, deadline, deadlineTime, title, kind, buyer, url: `${BASE}/Satellite/public/company/projectForwarding.do?pid=${pid}` });
  }
  return out;
}

// Open calls only: tenders (Ausschreibung) and requests to participate (TNW)
// with a real deadline today or later.
export function isOpenGizCall(row, today = new Date().toISOString().slice(0, 10)) {
  if (!row.deadline || row.deadline < today) return false;
  return /Ausschreibung|\bTNW\b|Teilnahmewettbewerb/i.test(row.kind) && !/Vergebener Auftrag|Vorinformation/i.test(row.kind);
}

export function openEastAfricaGiz(rows, today) {
  const out = [];
  const seen = new Set();
  for (const row of rows) {
    if (seen.has(row.pid) || !isOpenGizCall(row, today)) continue;
    const countries = titleCountries(row.title);
    if (countries.length !== 1) continue; // none, or a multi-country/regional title we can't place
    seen.add(row.pid);
    out.push({ ...row, country: countries[0] });
  }
  return out;
}

const KIND_LABEL = (kind) => (/TNW|Teilnahmewettbewerb/i.test(kind) ? 'Request to participate (pre-qualification)' : 'Tender');

export function toGizRecord(row) {
  const ref = row.title.match(/^\s*(?:Kopie\s+)?(\d{7,10})\s*[-–_:]/)?.[1] ?? '';
  const title = row.title.replace(/^\s*(?:Kopie\s+)?\d{7,10}\s*[-–_:]\s*/, '').trim() || row.title;
  const rules = row.kind.match(/^(UVgO|VgV|VOB\/A|SektVO)/)?.[1];
  const rec = enrich({
    id: makeId('giz', row.pid),
    source: SOURCE,
    funder: 'Deutsche Gesellschaft für Internationale Zusammenarbeit (GIZ) GmbH',
    title: title.slice(0, 300),
    url: row.url,
    summary: `${KIND_LABEL(row.kind)} by GIZ (German development agency) for its work in ${row.country}, published on GIZ's e-tender platform${rules ? ` under ${rules}` : ''}.${ref ? ` GIZ reference ${ref}.` : ''} Submission is through the platform (free registration on the German Vergabeportal).${row.deadlineTime ? ` Deadline time ${row.deadlineTime} (German time, CET).` : ''}`.slice(0, 600),
    countries: [row.country],
    type: 'tender',
    deadline: row.deadline,
    raw: { pid: row.pid, ref, kind: row.kind, posted: row.posted },
  });
  rec.countries = [row.country];
  rec.deadline = row.deadline;
  return rec;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function getPage(n) {
  const res = await fetchRetry(pageUrl(n), { headers: { 'User-Agent': BROWSER_UA }, charset: 'windows-1252' }, { timeoutMs: 60000 });
  if (!res.ok) throw new Error(`GIZ HTTP ${res.status} (page ${n})`);
  return res.text();
}

export async function fetchGiz() {
  const first = await getPage(1);
  const rows = parseGizList(first); // page 1 parse errors throw
  const pages = Math.min(parseGizPageCount(first), MAX_PAGES);
  let partial = null;
  for (let n = 2; n <= pages; n++) {
    await sleep(PAUSE_MS);
    try {
      rows.push(...parseGizList(await getPage(n)));
    } catch (err) {
      partial = `page ${n}: ${err.message}`; // keep what we have
      break;
    }
  }
  const out = openEastAfricaGiz(rows).map(toGizRecord);
  if (partial) out.partial = partial;
  return out;
}
