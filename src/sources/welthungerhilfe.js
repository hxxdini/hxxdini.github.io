import { makeId, enrich, stripHtml, canonicalCountries } from '../normalize.js';
import { fetchRetry, makeCookieJar, getWithCookies } from '../http.js';

// Welthungerhilfe (WHH) is a German INGO with big country offices in Ethiopia,
// Uganda, Kenya, Somalia/Somaliland, South Sudan, Burundi and DR Congo. Its
// "Current calls for tender" page is a server-rendered TYPO3 feed of the
// eu-supply eTender portal: one <div class="tender__list__item"> per open call,
// with publication date, title + eu-supply link, "Contracting Authority:
// Welthungerhilfe <Country>" and "Response Deadline (CET): dd.mm.yyyy hh:mm".
// The feed only lists current calls; we still drop anything past its deadline.
// Country comes only from the contracting-authority field. About 1 in 4 calls
// has an empty authority on the list page; for those (if still open) the
// eu-supply detail page's "Office: Welthungerhilfe <Country>" field is read
// instead (2026-12-12: 4 of 17 blank, all resolved this way). We never guess
// from titles; a blank we can't resolve is skipped. robots.txt allows /.
export const LIST_URL = 'https://www.welthungerhilfe.org/tenders';
const SOURCE = 'Welthungerhilfe';
const UA = 'Mozilla/5.0 (compatible; BidRadar/0.1)';

function decode(s = '') {
  return s
    .replace(/&shy;/g, '')
    .replace(/&#0?39;|&apos;|&#8217;|&rsquo;/g, "'")
    .replace(/&quot;/g, '"');
}

function field(block, cls) {
  const m = block.match(new RegExp(`<div class="tender__list__item__${cls}">([\\s\\S]*?)</div>`));
  return m ? stripHtml(decode(m[1])).trim() : '';
}

// "Response Deadline (CET): 13.12.2026 11:12" -> "2026-12-13". The time part is
// unreliable on the page (the minutes echo the month), so only the date is used.
export function parseWhhDeadline(text) {
  const m = (text ?? '').match(/(\d{1,2})\.(\d{1,2})\.(\d{4})/);
  if (!m) return null;
  const [, d, mo, y] = m;
  if (+mo < 1 || +mo > 12 || +d < 1 || +d > 31) return null;
  return `${y}-${mo.padStart(2, '0')}-${d.padStart(2, '0')}`;
}

// "Contracting Authority: Welthungerhilfe Ethiopia" / "Welthungerhilfe, Pakistan"
export function parseWhhCountry(text) {
  const m = (text ?? '').match(/Contracting Authority:\s*Welthungerhilfe[\s,]+(.+)$/i);
  if (!m) return null;
  return m[1].trim() || null;
}

// eu-supply detail page: <div class="ctm-content-label">Office:</div>
// <p> [<city>] <br /> Welthungerhilfe Nepal </p>. The office name is the last
// line of that paragraph. Head-office calls (e.g. PID 464471, hygiene kits for
// UNHRD Dubai, 2026-12) list the Bonn address instead: "Deutsche Welthungerhilfe
// e. V. / Friedrich-Ebert-Strasse 1 / 53173 Bonn / Germany". That is a real,
// non-East-Africa office, not a missing one, so it maps to 'Germany'.
export function parseWhhOffice(html) {
  const m = (html ?? '').match(/ctm-content-label">\s*Office:\s*<\/div>\s*<p>([\s\S]*?)<\/p>/i);
  if (!m) return null;
  const lines = m[1].split(/<br\s*\/?>/i).map((s) => stripHtml(decode(s)).trim()).filter(Boolean);
  for (const line of lines.reverse()) {
    const c = line.match(/^Welthungerhilfe[\s,]+(.+)$/i)?.[1]?.trim();
    if (c) return c;
  }
  if (lines.some((l) => /^Deutsche Welthungerhilfe\b/i.test(l))) return 'Germany';
  return null;
}

// Every listed call, open or not, with office null when the authority is blank.
export function parseWhhItems(html) {
  if (!/class="tender__list"/.test(html)) {
    throw new Error('Welthungerhilfe: tender list container not found (page layout changed?)');
  }
  const parts = html.split('<div class="tender__list__item">').slice(1);
  const out = [];
  for (const block of parts) {
    const titleM = block.match(/<div class="tender__list__item__title">\s*<a href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/);
    if (!titleM) continue;
    const url = decode(titleM[1]).replace(/&amp;/g, '&');
    const title = stripHtml(decode(titleM[2])).replace(/\s+/g, ' ').trim();
    if (!title) continue;
    out.push({
      url,
      title,
      office: parseWhhCountry(field(block, 'client')),
      deadline: parseWhhDeadline(field(block, 'deadline')),
      published: parseWhhDeadline(field(block, 'date')),
      pid: url.match(/[?&]PID=(\d+)/)?.[1] ?? null,
    });
  }
  return out;
}

const isOpen = (item, today) => Boolean(item.deadline && item.deadline >= today);

export function whhRecords(items, today) {
  const out = [];
  for (const { url, title, office, deadline, published, pid } of items) {
    if (!office) continue;
    const countries = canonicalCountries([office]);
    if (!countries.length) continue; // outside East Africa
    if (!isOpen({ deadline }, today)) continue;
    const rec = enrich({
      id: makeId('welthungerhilfe', pid ?? `${title}|${office}`),
      source: SOURCE,
      funder: `Welthungerhilfe ${office}`,
      title: title.slice(0, 300),
      url,
      summary: `Call for tender by Welthungerhilfe (German NGO), country office ${office}. Published ${published ?? 'n/a'}. Bids go through the eu-supply eTender portal (free supplier registration).`,
      countries,
      type: 'tender',
      deadline,
      raw: { pid, office, published },
    });
    rec.countries = countries;
    out.push(rec);
  }
  return out;
}

// List page only (blank authorities skipped).
export function parseWhhTenders(html, today = new Date().toISOString().slice(0, 10)) {
  return whhRecords(parseWhhItems(html), today);
}

const MAX_DETAILS = 15;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Fill blank offices of open calls from their eu-supply detail pages. A failed
// detail leaves that call out and is reported as partial, not a source failure.
export async function resolveWhhOffices(items, { today, getDetail, pauseMs = 1000 }) {
  const blanks = items.filter((it) => !it.office && isOpen(it, today));
  const errors = [];
  for (const [i, it] of blanks.slice(0, MAX_DETAILS).entries()) {
    if (i) await sleep(pauseMs);
    try {
      it.office = parseWhhOffice(await getDetail(it.url));
      if (!it.office) errors.push(`PID ${it.pid}: no office on detail page`);
    } catch (e) {
      errors.push(`PID ${it.pid}: ${e.message}`);
    }
  }
  if (blanks.length > MAX_DETAILS) errors.push(`${blanks.length - MAX_DETAILS} blank-authority calls not checked`);
  return errors;
}

export async function fetchWelthungerhilfe({ today = new Date().toISOString().slice(0, 10) } = {}) {
  const res = await fetchRetry(LIST_URL, { headers: { 'User-Agent': UA } }, { timeoutMs: 60000 });
  if (!res.ok) throw new Error(`Welthungerhilfe HTTP ${res.status}`);
  const items = parseWhhItems(await res.text());
  // A fresh session per detail: reusing one eu-supply session serves later
  // PIDs a page without the Office block (seen live 2026-12-12).
  const errors = await resolveWhhOffices(items, {
    today,
    getDetail: (url) => getWithCookies(url, makeCookieJar(), { label: 'Welthungerhilfe eu-supply detail' }),
  });
  const records = whhRecords(items, today);
  if (errors.length) records.partial = errors.join('; ').slice(0, 300);
  return records;
}
