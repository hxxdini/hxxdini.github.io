import { makeId, enrich, stripHtml, canonicalCountry, extractDeadline } from '../normalize.js';
import { fetchRetry, httpStatusError, BROWSER_UA } from '../http.js';

// Norwegian Refugee Council (NRC): one of the biggest humanitarian NGOs in East
// Africa (country programmes in DR Congo, Somalia, Kenya, Ethiopia, Uganda,
// South Sudan, Burundi). nrc.no/tenders lists its international tender
// announcements as article cards: title (h2), publish date ("17. Dec 2026") and
// sometimes a country tag after a separator. On 2026-12-26 it carried 3 open DRC
// country-office framework tenders (Ituri, Nord-Kivu, Sud-Kivu) next to Jordan,
// Syria and HQ (IDMC) notices.
//
// Detail pages give a "Published" date, a short French/English description and
// the tender PDFs. The closing date usually sits only inside the PDF, so we read
// the description best-effort for one (English or French phrasing) and otherwise
// keep the record with no deadline (never invented). Deadline-less notices count
// as open for NO_DEADLINE_MAX_AGE_DAYS after publishing, like Amref; NRC leaves old
// notices on the list (an IDMC call from Feb 2026 was still there on 12-26).
//
// Country comes from the card's own tag when there is one, else from the title
// (NRC titles name the office: "(Ituri, RDC)", "au Sud-Kivu – RDC", "Somalia").
// robots.txt allows everything except /episerver/ but asks Crawl-delay: 20, so
// detail pages are fetched one at a time, 20 s apart, only for EA candidates.
export const LIST_URL = 'https://www.nrc.no/tenders';
const BASE = 'https://www.nrc.no';
export const SOURCE = 'Norwegian Refugee Council (NRC)';
const FUNDER = 'Norwegian Refugee Council (NRC)';
const CRAWL_DELAY_MS = 20000;
const MAX_DETAILS = 6;
export const NO_DEADLINE_MAX_AGE_DAYS = 30;

const MONTHS = {
  jan: '01', feb: '02', mar: '03', apr: '04', may: '05', jun: '06',
  jul: '07', aug: '08', sep: '09', oct: '10', nov: '11', dec: '12',
};

// "17. Dec 2026" → "2026-12-17"; anything else → null.
export function nrcDate(text) {
  const m = String(text ?? '').match(/(\d{1,2})\.?\s+([A-Za-z]{3})[a-z]*\.?\s+(\d{4})/);
  const mo = m && MONTHS[m[2].toLowerCase()];
  if (!mo || +m[1] < 1 || +m[1] > 31) return null;
  return `${m[3]}-${mo}-${m[1].padStart(2, '0')}`;
}

// Numeric + named HTML entities NRC's CMS emits (&#x27; &#xE8; &eacute; ...).
const NAMED = { amp: '&', quot: '"', apos: "'", nbsp: ' ', eacute: 'é', egrave: 'è', ecirc: 'ê', agrave: 'à', acirc: 'â', ccedil: 'ç', ocirc: 'ô', ucirc: 'û', icirc: 'î', rsquo: '’', lsquo: '‘', ndash: '–', mdash: '—' };
export function decodeEntities(s) {
  return String(s ?? '')
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(+d))
    .replace(/&([a-z]+);/gi, (m, n) => NAMED[n.toLowerCase()] ?? m)
    .normalize('NFC');
}

const text = (html) => decodeEntities(String(html ?? '').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();

// EA countries named in NRC titles (English + French office names, NRC field areas).
// "Sudan" alone is not East Africa; only South Sudan / Soudan du Sud match.
const COUNTRY_HINTS = [
  [/\bRDC\b|\bR\.D\.C\b|\bDRC\b|\bDR ?Congo\b|\bDemocratic Republic of (?:the )?Congo\b|\bR[ée]publique D[ée]mocratique du Congo\b|\bKivu\b|\bIturi\b|\bTanganyika\b|\bKinshasa\b|\bGoma\b|\bBunia\b|\bBukavu\b|\bKasa[ïi]\b/i, 'DR Congo'],
  [/\bKenya\b|\bDadaab\b|\bKakuma\b|\bNairobi\b|\bGarissa\b|\bTurkana\b/i, 'Kenya'],
  [/\bUganda\b|\bKampala\b|\bKiryandongo\b|\bAdjumani\b|\bYumbe\b|\bIsingiro\b|\bNakivale\b/i, 'Uganda'],
  [/\bEthiopia\b|\bAddis Ababa\b|\bGambella\b|\bTigray\b|\bAfar\b|\bAmhara\b/i, 'Ethiopia'],
  [/\bSomalia\b|\bSomaliland\b|\bPuntland\b|\bMogadishu\b|\bBaidoa\b|\bHargeisa\b|\bGarowe\b|\bKismayo\b/i, 'Somalia'],
  [/\bSouth Sudan\b|\bSoudan du Sud\b|\bJuba\b|\bMalakal\b|\bAweil\b/i, 'South Sudan'],
  [/\bTanzania\b|\bKigoma\b|\bNyarugusu\b|\bDar es Salaam\b/i, 'Tanzania'],
  [/\bBurundi\b|\bBujumbura\b|\bGitega\b/i, 'Burundi'],
  [/\bRwanda\b|\bKigali\b/i, 'Rwanda'],
];

export function detectNrcCountries(s) {
  const hits = [];
  for (const [re, c] of COUNTRY_HINTS) if (re.test(s) && !hits.includes(c)) hits.push(c);
  return hits;
}

// Every card on the list page (exported for tests).
export function parseNrcList(html) {
  const cards = html.match(/<a href="\/tender\/[^"]+" class="article-list-view-model__wrapper">[\s\S]*?<\/a>/g) ?? [];
  if (!cards.length) {
    if (/International tender announcements from NRC/i.test(html)) return []; // page present, list empty
    throw new Error('NRC: no tender cards found (page layout changed?)');
  }
  return cards.map((card) => {
    const tags = card.match(/class="article-list-view-model__tags">([\s\S]*?)<\/div>/)?.[1] ?? '';
    const tag = text(tags.replace(/<time>[\s\S]*?<\/time>/, '').replace(/<span class="separator">[\s\S]*?<\/span>/g, '|'))
      .split('|').map((s) => s.trim()).filter(Boolean);
    return {
      url: BASE + card.match(/href="([^"]+)"/)[1],
      title: text(card.match(/<h2>([\s\S]*?)<\/h2>/)?.[1]),
      published: nrcDate(tags.match(/<time>([\s\S]*?)<\/time>/)?.[1]),
      tags: tag,
    };
  }).filter((c) => c.title);
}

// Countries for one card: the card's own country tag wins; else the title.
// A tag naming a non-EA country (Jordan, Syria...) means the notice is out of scope.
export function nrcCardCountries(card) {
  const tagged = card.tags.map(canonicalCountry).filter(Boolean);
  if (tagged.length) return [...new Set(tagged)];
  // A non-EA country tag (Jordan, Syria...) puts the notice out of scope.
  if (card.tags.some((t) => !/^(global|hq|head office|idmc)$/i.test(t))) return [];
  return detectNrcCountries(card.title);
}

// Description text of a detail page: after "Published <date>" up to the CMS footer.
export function extractNrcDetail(html) {
  const t = text(html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>|<nav[\s\S]*?<\/nav>|<header[\s\S]*?<\/header>|<footer[\s\S]*?<\/footer>/g, ' '));
  const m = t.match(/Published\s+(\d{1,2}\.?\s+[A-Za-z]{3}\s+\d{4})/);
  const start = m ? m.index + m[0].length : 0;
  const rest = t.slice(start);
  const end = rest.search(/Edit Page|Dashboard|CMS Edit|Related content|Share this/);
  return { published: m ? nrcDate(m[1]) : null, body: (end >= 0 ? rest.slice(0, end) : rest.slice(0, 3000)).trim() };
}

const FR_MONTHS = {
  janvier: 'january', 'février': 'february', fevrier: 'february', mars: 'march', avril: 'april', mai: 'may', juin: 'june',
  juillet: 'july', 'août': 'august', aout: 'august', septembre: 'september', octobre: 'october', novembre: 'november', 'décembre': 'december', decembre: 'december',
};

// Submission deadline from description prose, English or French. Returns an ISO
// date, or null when the text names none (the PDF has it). Past dates come back
// as-is so the caller can drop closed notices.
export function extractNrcDeadline(body) {
  const s = String(body ?? '').replace(/(\d{1,2})\s*(?:er|st|nd|rd|th)\b/gi, '$1')
    .replace(/\b(janvier|f[ée]vrier|mars|avril|mai|juin|juillet|ao[uû]t|septembre|octobre|novembre|d[ée]cembre)\b/gi, (w) => FR_MONTHS[w.toLowerCase()] ?? w);
  const clause = s.match(/(?:date limite(?: de (?:soumission|d[ée]p[oô]t|remise))?(?: des (?:offres|dossiers))?|au plus tard (?:le|pour le)?|deadline(?: for submission)?|closing date|submission deadline|not later than|no later than)\s*[:\-]?\s*([^.;]{4,80})/i);
  if (!clause) return null;
  return extractDeadline(clause[1]);
}

const daysBetween = (a, b) => (Date.parse(b) - Date.parse(a)) / 86400000;

// Build a record from a card (+ optional detail). Returns null when out of scope or closed.
export function toNrcRecord(card, detail = null, today = new Date().toISOString().slice(0, 10)) {
  const countries = nrcCardCountries(card);
  if (!countries.length) return null;
  const published = card.published ?? detail?.published ?? null;
  const deadline = detail ? extractNrcDeadline(detail.body) : null;
  if (deadline && deadline < today) return null;
  if (!deadline) {
    if (!published || daysBetween(published, today) > NO_DEADLINE_MAX_AGE_DAYS) return null;
  }
  const where = countries.join(', ');
  // Description prose only: the attachment list (file names + sizes) starts at the first *.pdf/.docx token.
  let desc = detail?.body ?? '';
  const att = desc.search(/\S+\.(?:pdf|docx?|xlsx?|zip)\b/i);
  if (att >= 0) desc = desc.slice(0, att);
  desc = desc.replace(/\s+/g, ' ').trim().slice(0, 400);
  const rec = enrich({
    id: makeId('nrc', card.url),
    source: SOURCE,
    funder: FUNDER,
    title: card.title.slice(0, 300),
    url: card.url,
    summary: `${desc ? `${desc} ` : ''}Tender by the Norwegian Refugee Council (humanitarian NGO), ${where}.${deadline ? '' : ' Closing date in the tender documents on nrc.no.'}`.slice(0, 900),
    countries,
    type: 'tender',
    deadline,
    published_at: published,
    raw: { nrc_tags: card.tags, nrc_published: published },
  });
  // enrich() would sniff a date out of the prose when we have none; NRC prose
  // dates are publish/ITB dates, so keep only what extractNrcDeadline found.
  rec.deadline = deadline;
  return rec;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function getText(url, timeoutMs = 45000) {
  const res = await fetchRetry(url, { headers: { 'User-Agent': BROWSER_UA, 'Accept-Language': 'en' } }, { timeoutMs, retries: 2 });
  if (!res.ok) throw httpStatusError(res.status, await res.text().catch(() => ''));
  return res.text();
}

export async function fetchNrc(today = new Date().toISOString().slice(0, 10), { delayMs = CRAWL_DELAY_MS } = {}) {
  const cards = parseNrcList(await getText(LIST_URL, 60000));
  // Only EA cards still inside the no-deadline window get a detail fetch.
  const candidates = cards.filter((c) => nrcCardCountries(c).length
    && (!c.published || daysBetween(c.published, today) <= 120)).slice(0, MAX_DETAILS);
  const out = [];
  const errors = [];
  for (const [i, card] of candidates.entries()) {
    let detail = null;
    try {
      await sleep(i === 0 ? Math.min(delayMs, 5000) : delayMs);
      detail = extractNrcDetail(await getText(card.url));
    } catch (e) {
      errors.push(`${card.url}: ${e.message}`);
    }
    const rec = toNrcRecord(card, detail, today);
    if (rec) out.push(rec);
  }
  if (errors.length) out.partial = errors.join('; ').slice(0, 500);
  return out;
}
