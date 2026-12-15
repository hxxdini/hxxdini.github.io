import { makeId, enrich, stripHtml, canonicalCountry } from '../normalize.js';

// African Development Bank (AfDB) project procurement notices: EOIs, specific
// procurement notices and bid invitations issued by the project units of
// AfDB-financed projects (TANROADS, TANESCO, RSWSSP, HASDEC, Ugandan and
// Burundian ministries...). Most of these are not on any other source we read.
//
// afdb.org turns away plain HTTP clients (403, Cloudflare), but the list pages
// load normally in a real browser, so this is a browser source on the Mac relay
// (src/browser.js). The list is a Drupal view at
// /en/projects-and-operations/procurement, 18 notices per page, newest first,
// with a Country filter (`?tid=<term id>`). Each item: publication date
// (`<span property="dc:date" content="2026-12-08T00:00:00+00:00">`) and a title
// link to /en/documents/<slug>. Titles follow "<TYPE> - <Country> - <subject>"
// ("EOI - Tanzania - Construction Supervision of ...", "AMI - RDC - ...").
//
// Deadlines: they are only inside the PDF notice, and the PDFs sit behind a
// Cloudflare challenge we don't defeat. So deadline stays null (never
// invented): only call-type notices (EOI/AMI/SPN/AOI/IFB/RFP...) published in
// the last FRESH_DAYS days are kept, and the site shows null-deadline leads
// for 14 days from first sight. General notices (GPN), procurement plans (PPM),
// contract awards and ownership forms are not opportunities and are skipped.
//
// Country: the title's country when it names one ("EOI - South Sudan - ..."
// shows up in the Ethiopia list too); "Multinational" or no country in the
// title falls back to the list's country filter, merged across lists by URL.
// A title naming a country outside East Africa drops the row.
// robots.txt allows these paths, Crawl-delay 10, so 10s between pages.
export const LIST_URL = 'https://www.afdb.org/en/projects-and-operations/procurement';
const BASE = 'https://www.afdb.org';
const SOURCE = 'AfDB (African Development Bank) procurement notices';
const PAUSE_MS = 10000;
export const FRESH_DAYS = 21;

// AfDB country filter term ids (from the list's Country select, 2026-12-15).
export const AFDB_COUNTRY_TIDS = {
  Burundi: 164,
  'DR Congo': 374,
  Ethiopia: 355,
  Kenya: 352,
  Rwanda: 354,
  Somalia: 380,
  'South Sudan': 199,
  Tanzania: 353,
  Uganda: 357,
};

const CALL_TYPE = /^(?:R?EOI|AMI|SPN|AOI|AON|AAO|DAO|IFB|RFP|RFQ|ITB|Invitation|Request for|Specific Procurement|Appel|Avis d.appel|Avis sp[ée]cifique|Sollicitation)\b/i;
const NOT_A_CALL = /\b(?:GPN|PPM|Contract Awards?|Attribution|Beneficial Ownership|Avis g[ée]n[ée]ral|General Procurement|Procurement Plan|Plan de passation|Corrigendum|Rectificatif|Addendum|Cancell?ation|Annulation)\b/i;

// French names AfDB uses in title segments.
const FRENCH_EA = { rdc: 'DR Congo', 'r.d.c': 'DR Congo', 'république démocratique du congo': 'DR Congo', ouganda: 'Uganda', tanzanie: 'Tanzania', 'éthiopie': 'Ethiopia', ethiopie: 'Ethiopia', somalie: 'Somalia', 'soudan du sud': 'South Sudan' };
const NON_EA = /^(?:algeria|alg[ée]rie|egypt|[ée]gypte|libya|libye|mauritania|mauritanie|morocco|maroc|tunisia|tunisie|benin|b[ée]nin|burkina faso|cabo verde|cape verde|c[ôo]te d.ivoire|gambia|gambie|ghana|guinea|guin[ée]e|guinea-bissau|guin[ée]e-bissau|liberia|mali|niger|nigeria|senegal|s[ée]n[ée]gal|sierra leone|togo|comoros|comores|djibouti|eritrea|[ée]rythr[ée]e|seychelles|sudan|soudan|cameroon|cameroun|central african republic|r[ée]publique centrafricaine|chad|tchad|congo|equatorial guinea|guin[ée]e [ée]quatoriale|gabon|angola|botswana|eswatini|lesotho|madagascar|malawi|mauritius|maurice|mozambique|namibia|namibie|south africa|afrique du sud|s[ãa]o tom[ée].*|zambia|zambie|zimbabwe)$/i;

function clean(s = '') {
  return stripHtml(s)
    .replace(/&amp;/g, '&').replace(/&#0?39;|&rsquo;|&#8217;/g, "'").replace(/&quot;/g, '"').replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ').trim();
}

// All notices on a list page. Throws if the layout changed.
export function parseAfdbList(html) {
  if (!/views-field-field-publication-date/.test(html)) {
    if (/Displaying 0|No (?:results|notices)/i.test(html)) return [];
    throw new Error('AfDB: procurement list not found (page layout changed?)');
  }
  const out = [];
  const re = /<span property="dc:date"[^>]*content="(\d{4}-\d{2}-\d{2})[^"]*"[^>]*>[^<]*<\/span>[\s\S]*?<div class="views-field views-field-title">\s*<span class="field-content"><a href="([^"]+)">([\s\S]*?)<\/a>/g;
  for (const m of html.matchAll(re)) {
    out.push({ posted: m[1], url: m[2].startsWith('http') ? m[2] : BASE + m[2], title: clean(m[3]) });
  }
  if (!out.length) throw new Error('AfDB: list present but no notices parsed (layout changed?)');
  return out;
}

// "EOI - Tanzania - Subject" -> { kind: 'EOI', place: 'Tanzania' }
export function splitTitle(title) {
  const parts = title.split(/\s+[-–]\s+/);
  return { kind: parts[0]?.trim() ?? '', place: parts.length >= 3 ? parts[1].trim() : '' };
}

// Country from the title: an EA country, 'non-ea', or null (no country named).
export function titleCountry(title) {
  const { place } = splitTitle(title);
  if (!place) return null;
  const key = place.toLowerCase().replace(/\s+/g, ' ').trim();
  const ea = canonicalCountry(place) ?? FRENCH_EA[key] ?? null;
  if (ea) return ea;
  if (NON_EA.test(key)) return 'non-ea';
  return null; // Multinational, or the segment is part of the subject
}

export function isCallNotice(title) {
  const { kind } = splitTitle(title);
  return CALL_TYPE.test(kind) && !NOT_A_CALL.test(kind);
}

function daysBetween(a, b) {
  return Math.round((Date.parse(b) - Date.parse(a)) / 86400000);
}

// listCountry: the country filter the page was read with.
// Returns fresh EA call notices, one per notice (title + date), countries merged across lists.
export function openEaNotices(pages, today = new Date().toISOString().slice(0, 10)) {
  const byUrl = new Map();
  for (const { listCountry, rows } of pages) {
    for (const r of rows) {
      if (!isCallNotice(r.title)) continue;
      const age = daysBetween(r.posted, today);
      if (age < 0 || age > FRESH_DAYS) continue;
      const fromTitle = titleCountry(r.title);
      if (fromTitle === 'non-ea') continue;
      // The same notice is sometimes uploaded twice (two slugs): collapse by title + date.
      const key = `${r.posted}|${r.title.toLowerCase()}`;
      const entry = byUrl.get(key) ?? { ...r, fromTitle, listCountries: new Set() };
      entry.listCountries.add(listCountry);
      byUrl.set(key, entry);
    }
  }
  return [...byUrl.values()].map(({ listCountries, fromTitle, ...r }) => ({
    ...r,
    countries: fromTitle ? [fromTitle] : [...listCountries].sort(),
  }));
}

export function toAfdbRecord(r) {
  const { kind } = splitTitle(r.title);
  const where = r.countries.join(', ');
  const rec = enrich({
    id: makeId('afdb', r.url),
    source: SOURCE,
    funder: `AfDB-financed project (${where})`,
    title: r.title.slice(0, 300),
    url: r.url,
    summary: `${kind} procurement notice for an African Development Bank-financed project in ${where}, issued by the project's implementing agency. Published ${r.posted}. The deadline is in the PDF notice on the AfDB page.`,
    countries: r.countries,
    type: 'tender',
    deadline: null,
    raw: { kind, posted: r.posted },
  });
  rec.countries = r.countries;
  rec.deadline = null; // only in the PDF; never guessed from the summary text
  return rec;
}

const sleep = (ms) => new Promise((res) => setTimeout(res, ms));

// Browser source: runs on the Mac relay only (afdb.org 403s plain HTTP).
// One list page per EA country (newest 18 each; well past FRESH_DAYS for all).
export async function fetchAfdb({ today = new Date().toISOString().slice(0, 10) } = {}) {
  const { browserFetch } = await import('../browser.js');
  const pages = [];
  const failures = [];
  let first = true;
  for (const [country, tid] of Object.entries(AFDB_COUNTRY_TIDS)) {
    if (!first) await sleep(PAUSE_MS);
    first = false;
    try {
      const { status, html } = await browserFetch(`${LIST_URL}?tid=${tid}`, { waitFor: '.view-corporate-procurement' });
      if (status !== 200) throw new Error(`HTTP ${status}`);
      pages.push({ listCountry: country, rows: parseAfdbList(html) });
    } catch (e) {
      failures.push(`${country}: ${e.message.slice(0, 80)}`);
    }
  }
  if (!pages.length) throw new Error(`AfDB: every country list failed (${failures.join('; ')})`);
  const records = openEaNotices(pages, today).map(toAfdbRecord);
  if (failures.length) records.partial = `AfDB lists failed: ${failures.join('; ')}`;
  return records;
}
