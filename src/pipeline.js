import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDb, upsertOpportunity } from './db.js';
import { canonicalCountries, isEaRelevant } from './normalize.js';
import { fetchWorldBank } from './sources/worldbank.js';
import { fetchEuSedia } from './sources/eu_sedia.js';
import { fetchFundsForNgos, fetchOpportunityDesk } from './sources/rss.js';
import { fetchUngm } from './sources/ungm.js';
import { fetchUgandaEgp } from './sources/uganda_egp.js';
import { fetchUgandaGpp } from './sources/uganda_gpp.js';
import { fetchRwandaUmucyo } from './sources/rwanda_umucyo.js';
import { fetchEthiopiaEgp } from './sources/ethiopia_egp.js';
import { fetchKenyaTenders } from './sources/kenya_tenders.js';
import { fetchWebRadar } from './sources/webradar.js';
import { fetchAecf } from './sources/aecf.js';
import { fetchReliefWeb } from './sources/reliefweb.js';
import { fetchGovUkFunding } from './sources/govuk_funding.js';
import { fetchGrantsGov } from './sources/grants_gov.js';
import { withRelay, relayOnly } from './relay.js';
import { fetchMabumbe } from './sources/mabumbe.js';
import { fetchKws } from './sources/kws.js';
import { fetchKerra } from './sources/kerra.js';
import { fetchDrc } from './sources/drc.js';
import { fetchEnabel } from './sources/enabel.js';
import { fetchKenyaRedCross } from './sources/kenya_redcross.js';
import { fetchProsperGlobal } from './sources/prosper_global.js';
import { fetchGoal } from './sources/goal.js';
import { fetchAmref } from './sources/amref.js';
import { fetchNrc } from './sources/nrc.js';
import { fetchIgad } from './sources/igad.js';
import { fetchAfricanUnion } from './sources/african_union.js';
import { fetchTanzaniaNest } from './sources/tanzania_nest.js';
import { fetchSomaliJobs } from './sources/somalijobs.js';
import { fetchWelthungerhilfe } from './sources/welthungerhilfe.js';
import { fetchIlri } from './sources/ilri.js';
import { fetchAvsi } from './sources/avsi.js';
import { fetchZoomTanzania } from './sources/zoomtanzania.js';
import { fetchIucn } from './sources/iucn.js';
import { fetchAfd } from './sources/afd.js';
import { fetchIcpac } from './sources/icpac.js';
import { fetchGiz } from './sources/giz.js';
import { fetchTed } from './sources/ted.js';
import { fetchUnpp } from './sources/unpp.js';
import { fetchLuxdev } from './sources/luxdev.js';
import { fetchTenderyetu } from './sources/tenderyetu.js';
import { fetchJobInRwanda, fetchJobInRwandaConsultancies } from './sources/jobinrwanda.js';
import { fetchGreatUgandaJobs } from './sources/greatugandajobs.js';
import { fetchMediacongo } from './sources/mediacongo.js';
import { fetchKenyaEgp } from './sources/kenya_egp.js';
import { verifyFundsForNgos, verifyWebRadarFundsForNgos, isCallPost, isCallLead } from './sources/fundsforngos_verify.js';
import { computeStaleSources, computeSilentZeros, STALE_HOURS, SILENT_ZERO_RUNS } from './stale.js';
import { refreshPlans } from './plans.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SUMMARY_PATH = process.env.SUMMARY_PATH || path.join(ROOT, '.run-summary.json');

// UNDP export feed is dead (404) — see src/sources/undp.js; UNGM covers UNDP notices anyway.
const SOURCES = [
  ['World Bank Procurement', fetchWorldBank],
  ['EU Funding & Tenders', fetchEuSedia],
  // Cloudflare intermittently 403s runner IPs; falls back to data/relay/fundsforngos.json from the Mac
  ['fundsforNGOs', withRelay('fundsforngos', fetchFundsForNgos)],
  ['Opportunity Desk', fetchOpportunityDesk],
  ['UNGM (UN agencies)', fetchUngm],
  ['Uganda eGP (PPDA)', fetchUgandaEgp],
  ['Uganda GPP (PPDA)', fetchUgandaGpp],
  ['Rwanda Umucyo (e-Procurement)', fetchRwandaUmucyo],
  ['Ethiopia e-GP (PPA)', fetchEthiopiaEgp],
  ['Kenya PPIP', fetchKenyaTenders],
  // Kenya's national e-GP (Treasury): where most Kenyan public tenders now run; open-competition methods only.
  ['Kenya e-GP (Treasury)', fetchKenyaEgp],
  ['Web Radar', fetchWebRadar],
  ['AECF (Africa Enterprise Challenge Fund)', fetchAecf],
  // ReliefWeb blocks GitHub runner IPs; falls back to data/relay/reliefweb.json pushed from hxxdini's Mac
  ['ReliefWeb', withRelay('reliefweb', fetchReliefWeb)],
  ['UK International Development Funding Finder', fetchGovUkFunding],
  ['Grants.gov', fetchGrantsGov],
  // NGO and private buyers (not government portals)
  ['Danish Refugee Council (DRC)', withRelay('drc', fetchDrc)],
  ['Enabel (Belgian development agency)', fetchEnabel],
  ['Kenya Red Cross Society', fetchKenyaRedCross],
  ['Prosper Global (formerly Mercy Corps)', fetchProsperGlobal],
  ['GOAL Global', fetchGoal],
  ['Amref Health Africa', fetchAmref],
  ['IGAD (Intergovernmental Authority on Development)', fetchIgad],
  ['African Union Commission', fetchAfricanUnion],
  ['Tanzania NeST (PPRA)', fetchTanzaniaNest],
  ['SomaliJobs tenders', fetchSomaliJobs],
  ['Welthungerhilfe', fetchWelthungerhilfe],
  // Cloudflare-fronted: live first, Mac relay if GitHub's runner IP is blocked.
  ['Tenderyetu', withRelay('tenderyetu', fetchTenderyetu)],
  // Rwanda NGO/donor-project/private tenders (plain nginx, runs on GitHub).
  ['Job in Rwanda tenders', fetchJobInRwanda],
  // Rwanda NGO/donor consultancy calls (same board, Consultancy tab).
  ['Job in Rwanda consultancies', fetchJobInRwandaConsultancies],
  // Uganda newspaper tender reposts: schools, churches, NGOs, parastatals.
  ['Great Uganda Jobs tenders', fetchGreatUgandaJobs],
  // DR Congo tender board (ministries, project units, state firms, banks, NGOs); deadline only in scanned adverts.
  ['Mediacongo tenders (DR Congo)', fetchMediacongo],
  // CGIAR livestock research centre (Nairobi HQ + Addis Ababa campus); Drupal table, plain HTTP.
  ['ILRI (International Livestock Research Institute)', fetchIlri],
  // AVSI Foundation (Italian NGO: Uganda, Kenya, South Sudan, DRC...): own tenders, Nuxt SSR table, country from the office code; plain HTTP.
  ['AVSI Foundation', fetchAvsi],
  // AFD-financed project tenders (NWSC, TANESCO, Rwanda Polytechnic...) on AFD's dgMarket; anonymous session handshake, plain HTTP.
  ['AFD (French Development Agency) tenders', withRelay('afd', fetchAfd)],
  // IGAD's climate centre in Nairobi: consultants, IT, equipment for regional donor projects; plain HTTP.
  ['ICPAC (IGAD Climate Prediction and Applications Centre)', fetchIcpac],
  // Luxembourg aid agency's own tenders for its Rwanda programme (RWA030); Drupal cards, plain HTTP.
  ['LuxDev (Luxembourg Development Cooperation Agency)', fetchLuxdev],
  // GIZ's own international tenders (cosinex e-tender platform); EA country from the title only; plain HTTP, ISO-8859-1.
  ['GIZ (German development agency) tenders', fetchGiz],
  // EU official tenders journal: EEAS/EU Delegations, CSDP missions, Expertise France... performing in EA; public JSON API, plain HTTP.
  ['TED (EU tenders for East Africa)', fetchTed],
  // UN migration agency country-office tenders (Somalia, South Sudan, Ethiopia...); iom.int 403s plain HTTP, so the Mac relay's real browser reads it.
  ['IOM (International Organization for Migration)', relayOnly('iom')],
  // AfDB-financed project notices (EOIs, SPNs, AMIs) for 9 EA countries; afdb.org 403s plain HTTP, so the Mac relay's real browser reads it.
  ['AfDB (African Development Bank) procurement notices', relayOnly('afdb')],
  // Tanzania NGO/private tender + consultancy reposts (SWISSAID, IPA, Operation Smile...); free cards only, members-only skipped. Plain HTTP, Mac relay fallback.
  ['Mabumbe (Tanzania tenders)', withRelay('mabumbe', fetchMabumbe)],
  // Kenya Wildlife Service's own tender table (park site leases, supplies, works); off PPIP since 2026-11-03 and not on e-GP. Plain HTTP WordPress.
  ['Kenya Wildlife Service (KWS) tenders', fetchKws],
  // Kenya Rural Roads Authority's own regional tender tables (~1,100 open road maintenance/spot-improvement tenders across 21 regions on 2026-12-25); almost none reach PPIP or e-GP. Plain HTTP WordPress.
  ['Kenya Rural Roads Authority (KeRRA) tenders', fetchKerra],
  // Norwegian Refugee Council's international tender list (DRC/Somalia/Kenya/Ethiopia/Uganda/South Sudan offices); country from tag or title, deadline only in PDFs so usually null. Plain HTTP, Crawl-delay 20 honoured.
  ['Norwegian Refugee Council (NRC)', fetchNrc],
  // UN agencies' calls for NGO/CSO implementing partners (UNICEF, UNHCR, WFP, UNFPA, IOM...) from the UN Partner Portal's public JSON list; country + deadline from UNPP's own fields. Plain HTTP.
  ['UN Partner Portal (UN calls for NGO partners)', fetchUnpp],
  // Zoom Tanzania tenders board: Tanzanian private firms, banks, co-ops and NGOs (Twiga Cement, Exim Bank, SCCULT...); deadline only from the advert text (site's Closing date field is unreliable). Plain HTTP.
  ['Zoom Tanzania tenders', fetchZoomTanzania],
  // IUCN's own procurement portal (ESARO Kenya/Tanzania/Rwanda/Uganda + HQ projects): consultancies, printing, field supplies; public JSON list, country + deadline from IUCN's fields. Plain HTTP.
  ['IUCN procurement portal', fetchIucn],
];

const db = openDb();
let totalNew = 0;
let totalSeen = 0;
const perSource = [];

for (const [name, fetcher] of SOURCES) {
  process.stdout.write(`→ ${name} ... `);
  try {
    const records = await fetcher();
    let added = 0;
    const before = db.prepare('SELECT COUNT(*) AS c FROM opportunities').get().c;
    for (const rec of records) upsertOpportunity(db, rec);
    const after = db.prepare('SELECT COUNT(*) AS c FROM opportunities').get().c;
    added = after - before;
    totalNew += added;
    totalSeen += records.length;
    perSource.push({ name, fetched: records.length, added, error: null, ...(records.partial ? { warning: `partial: ${records.partial}` } : {}) });
    console.log(`${records.length} fetched, ${added} new${records.partial ? ` (PARTIAL: ${records.partial})` : ''}`);
  } catch (e) {
    perSource.push({ name, fetched: 0, added: 0, error: e.message });
    console.log(`FAILED: ${e.message}`);
  }
}

// One name per country across all rows (sources spell them differently, and
// older rows predate canonicalCountries). Rows whose only countries are outside
// East Africa (e.g. Republic of Congo) lose EA relevance unless their text is
// Africa-wide.
{
  const fix = db.prepare('UPDATE opportunities SET countries = ?, ea_relevant = ? WHERE id = ?');
  let changed = 0;
  for (const row of db.prepare('SELECT id, title, summary, countries, ea_relevant FROM opportunities').all()) {
    const before = JSON.parse(row.countries ?? '[]');
    const after = canonicalCountries(before);
    if (JSON.stringify(before) === JSON.stringify(after)) continue;
    const relevant = row.ea_relevant && (after.length || !before.length || isEaRelevant(after, `${row.title} ${row.summary ?? ''}`)) ? 1 : 0;
    fix.run(JSON.stringify(after), relevant, row.id);
    changed++;
  }
  if (changed) console.log(`Normalized country names on ${changed} rows`);
}

// fundsforNGOs: drop non-calls already in the DB (sample proposals, guides,
// newsletters), then read the full article behind each teaser to confirm the
// deadline and find the funder's own call page or PDF.
// Runs again after the full-post checks, since only the www2 article URL
// (article_url) shows that a /how-to-apply/ post is a listicle, not a call.
const hideNonCalls = () => {
  const junk = db.prepare(`SELECT id, url, article_url FROM opportunities WHERE source = 'fundsforNGOs' AND ea_relevant = 1`).all()
    .filter((row) => !isCallLead(row));
  // Web Radar rows matched to a fundsforNGOs post: judge by the post they matched.
  const radarJunk = db.prepare(`SELECT id, article_url FROM opportunities WHERE source = 'Web Radar' AND ea_relevant = 1 AND article_url LIKE '%fundsforngos.org/%'`).all()
    .filter((row) => !isCallPost(row.article_url));
  const hide = db.prepare('UPDATE opportunities SET ea_relevant = 0 WHERE id = ?');
  for (const row of [...junk, ...radarJunk]) hide.run(row.id);
  const n = junk.length + radarJunk.length;
  if (n) console.log(`Hid ${n} fundsforNGOs non-call posts`);
};
hideNonCalls();

process.stdout.write('→ fundsforNGOs full-post check ... ');
try {
  const v = await verifyFundsForNgos(db);
  perSource.push({ name: 'fundsforNGOs full-post check', fetched: v.checked, added: 0, confirmed: v.confirmed, error: null });
  console.log(`${v.checked} checked, ${v.confirmed} deadlines confirmed${v.missing ? `, ${v.missing} not found` : ''}`);
} catch (e) {
  perSource.push({ name: 'fundsforNGOs full-post check', fetched: 0, added: 0, error: e.message });
  console.log(`FAILED: ${e.message}`);
}

// Web Radar picks up fundsforNGOs posts via Google News with only a headline;
// match them to the post and read it the same way.
process.stdout.write('→ Web Radar fundsforNGOs check ... ');
try {
  const v = await verifyWebRadarFundsForNgos(db);
  perSource.push({ name: 'Web Radar fundsforNGOs check', fetched: v.checked, added: 0, confirmed: v.confirmed, error: null });
  console.log(`${v.checked} checked, ${v.confirmed} deadlines confirmed${v.missing ? `, ${v.missing} not matched` : ''}`);
} catch (e) {
  perSource.push({ name: 'Web Radar fundsforNGOs check', fetched: 0, added: 0, error: e.message });
  console.log(`FAILED: ${e.message}`);
}

hideNonCalls();

// Uganda procurement plans ("upcoming tenders"): own table, once a day (src/plans.js).
process.stdout.write('→ Uganda procurement plans ... ');
{
  const p = await refreshPlans(db);
  if (!p) console.log('fresh, skipped');
  else {
    perSource.push(p);
    console.log(p.error ? `FAILED: ${p.error}` : `${p.fetched} plan lines, ${p.planned} upcoming, ${p.added} new${p.warning ? ` (${p.warning})` : ''}`);
  }
}

// "live" mirrors exactly what site.js/digest.js show as the live count: EA-relevant,
// plus either a future deadline or no parsed deadline but seen in the last 14 days.
// (Earlier this counted ANY row with a future deadline regardless of ea_relevant —
// inflated by hundreds of non-EA Kenya PPIP tenders — which made the Telegram
// summary disagree with the number on the site itself.)
const stats = db.prepare(`
  SELECT
    COUNT(*) AS total,
    SUM(ea_relevant) AS ea,
    SUM(CASE WHEN ea_relevant = 1 AND (deadline >= date('now') OR (deadline IS NULL AND first_seen >= datetime('now', '-14 days'))) THEN 1 ELSE 0 END) AS live
  FROM opportunities
`).get();

// Staleness watchdog lives in src/stale.js so it can be unit-tested; see note
// there about why a healthy-but-empty source (0 EA rows today) is not stale.
const latestBySource = db.prepare(`
  SELECT source, MAX(last_seen) AS latest FROM opportunities GROUP BY source
`).all();
const staleSources = computeStaleSources(latestBySource, perSource);

// Silent-zero watchdog: compare this run's counts with the last runs, then record this run.
const ranAt = new Date().toISOString();
const priorRuns = db.prepare('SELECT fetched FROM source_runs WHERE source = ? ORDER BY ran_at DESC LIMIT ?');
const history = Object.fromEntries(perSource.map((p) => [p.name, priorRuns.all(p.name, SILENT_ZERO_RUNS).map((r) => r.fetched)]));
const silentZeros = computeSilentZeros(history, perSource);
const recordRun = db.prepare('INSERT INTO source_runs (source, ran_at, fetched, error) VALUES (?, ?, ?, ?)');
for (const p of perSource) recordRun.run(p.name, ranAt, p.fetched, p.error);
db.prepare('DELETE FROM source_runs WHERE ran_at < ?').run(new Date(Date.now() - 30 * 86400000).toISOString());

console.log(`\nRun complete: ${totalSeen} records processed, ${totalNew} new.`);
console.log(`Database: ${stats.total} opportunities | ${stats.ea} EA-relevant | ${stats.live} live on site.`);
for (const s of staleSources) console.log(`STALE: ${s.source} — no confirmed data for ${s.days} days`);
for (const s of silentZeros) console.log(`SILENT ZERO: ${s.source} — 0 fetched, no error (last runs: ${s.prior.join(', ')})`);

fs.writeFileSync(SUMMARY_PATH, JSON.stringify({
  ranAt: new Date().toISOString(),
  totalNew,
  totalSeen,
  perSource,
  staleSources,
  silentZeros,
  db: { total: stats.total, ea: stats.ea, live: stats.live },
}, null, 2));
