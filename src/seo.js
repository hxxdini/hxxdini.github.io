import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDb } from './db.js';
import { canonicalCountry, detectTenderCategory, tenderCategoryLabel, TENDER_CATEGORIES } from './normalize.js';
import { PICKER_CSS, tenderPickerHtml } from './tender-picker.js';
import { CONTACT, PRICES, channelLink, whatsappLink } from './config.js';
import { externalLinksNewTab } from './external-links.js';
import { UGANDA_DISTRICTS, districtSlug } from './uganda-districts.js';
import { buyerType, buyerCountryGroups, buyerPageSlug, buyerPagesForRow } from './buyer-type.js';
import { slug, tenderCategoryGroups, tenderCategoryPath } from './browse-links.js';
import { countryLanding, countryLandingPath, landingLinksForRow, LANDING_COUNTRIES, UGANDA_LANDING_PATH } from './uganda-landing.js';
import { upcomingRows } from './plans.js';
import { groupUpcoming, ugxShort, UPCOMING_DIR, UPCOMING_INDEX } from './upcoming.js';
import { planItemsUrl, PLANS_PAGE } from './sources/uganda_plans.js';
import { toolkitScript, TOOLKIT_CSS, SBD_INDEX } from './toolkit.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DOCS = path.join(ROOT, 'docs');
const BASE = 'https://hxxdini.github.io';
const today = new Date().toISOString().slice(0, 10);
const picker = `<style>${PICKER_CSS}</style>${tenderPickerHtml()}`;

// Help-to-win box on lead and tender pages, pointing to the Bid Desk.
function helpBox(row) {
  const kind = row?.type === 'grant' || row?.type === 'fellowship' || row?.type === 'prize' ? 'application' : 'bid';
  const message = row ? `Hello BidRadar, I want help with this ${kind}: ${row.title} ${BASE}/lead/${row.id}.html` : 'Hello BidRadar, I want help with a bid or proposal.';
  return `<aside class="panel"><span class="kicker">BidRadar Bid Desk</span><h2>Want help to win this?</h2><p>We check or prepare your ${kind} documents so you submit a complete, compliant ${kind} on time. Bid check ${escapeHtml(PRICES.bidReview)} · bid preparation ${escapeHtml(PRICES.bidPrep)}.</p><p class="actions"><a class="cta" href="${escapeHtml(whatsappLink(message))}" rel="noopener">WhatsApp ${escapeHtml(CONTACT.phoneDisplay)} ↗</a><a class="cta ghost" href="/bid-desk.html">How the Bid Desk works</a></p></aside>`;
}
const channelBox = `<aside class="panel"><span class="kicker">Free daily alerts</span><h2>Get new tenders on Telegram every morning</h2><p>New tenders and grants across East Africa, posted at 7:30 every day.</p><p class="actions"><a class="cta" href="${channelLink}" rel="noopener">Join @${CONTACT.telegramChannel} ↗</a><a class="cta ghost" href="/alerts.html">Alerts for your business only</a></p></aside>`;
const labels = {
  'NGO': 'NGOs', 'firm/consultancy': 'firms', 'school/institution': 'schools',
  'individual/fellow': 'individuals', 'university staff': 'university staff',
  government: 'government bodies', unknown: 'applicants',
};
const kinds = { grant: 'Grants', tender: 'Tenders', loan: 'Loans', fellowship: 'Fellowships', prize: 'Prizes' };
const singular = { grant: 'Grant', tender: 'Tender', loan: 'Loan', fellowship: 'Fellowship', prize: 'Prize' };

function escapeHtml(value) {
  return String(value ?? '').replace(/\s+/g, ' ').trim().replace(/[&<>"']/g, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[character]);
}

function safeUrl(value) {
  try {
    const url = new URL(value);
    return ['https:', 'http:'].includes(url.protocol) ? url.href : null;
  } catch { return null; }
}


function countryName(value) {
  return canonicalCountry(value);
}

function leadPath(id) {
  if (!/^[a-zA-Z0-9_-]+$/.test(id)) throw new Error(`Unsafe lead ID: ${id}`);
  return `lead/${id}.html`;
}

function districtPath(name) {
  return `tenders/uganda/${districtSlug(name)}.html`;
}

function summary(row) {
  const clean = String(row.summary ?? '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
  if (!clean) return 'BidRadar has no verified summary for this listing. Check the original source for the full notice and eligibility.';
  if (clean.length <= 350) return clean;
  return `${clean.slice(0, 350).replace(/\s+\S*$/, '')}…`;
}

function jsonLd(row, canonical, description) {
  const type = row.type === 'grant' ? 'MonetaryGrant' : row.type === 'loan' ? 'LoanOrCredit' : 'CreativeWork';
  const data = {
    '@context': 'https://schema.org', '@type': type, name: row.title,
    description, url: canonical,
    ...(row.funder ? { funder: { '@type': 'Organization', name: row.funder } } : {}),
    ...(safeUrl(row.url) ? { sameAs: safeUrl(row.url) } : {}),
  };
  if (type === 'CreativeWork') delete data.funder;
  if (type === 'CreativeWork' && row.funder) data.publisher = { '@type': 'Organization', name: row.funder };
  return JSON.stringify(data).replace(/</g, '\\u003c');
}

const css = `:root{--ink:#102522;--muted:#65736e;--paper:#f3f5ef;--surface:#fff;--line:#dce4dd;--green:#176c57;--lime:#d5f36b;--serif:Iowan Old Style,"Palatino Linotype",Georgia,serif;--sans:-apple-system,BlinkMacSystemFont,"Segoe UI",system-ui,sans-serif}*{box-sizing:border-box}body{margin:0;background:var(--paper);color:var(--ink);font:16px/1.55 var(--sans)}a{color:var(--green)}a:focus-visible{outline:3px solid var(--lime);outline-offset:3px}.shell{width:min(100% - 32px,1000px);margin:auto}.mast{background:var(--ink);color:white}.bar{display:flex;justify-content:space-between;align-items:center;gap:20px;min-height:74px;border-bottom:1px solid #ffffff30}.brand{color:white;font-weight:800;letter-spacing:-.04em;text-decoration:none}.mark{display:inline-grid;place-items:center;width:32px;height:32px;margin-right:8px;border-radius:10px;background:var(--lime);color:var(--ink)}.nav{display:flex;flex-wrap:wrap;justify-content:flex-end;gap:8px}.nav a{padding:7px 11px;border:1px solid #ffffff40;border-radius:999px;color:white;font-size:13px;font-weight:700;text-decoration:none;white-space:nowrap}.nav a:hover{background:#ffffff18}.nav a:last-child{background:var(--lime);border-color:var(--lime);color:var(--ink)}@media(max-width:420px){.nav a:last-child{display:none}}.hero{padding:44px 0 50px}.eyebrow{color:var(--lime);font-size:11px;font-weight:800;letter-spacing:.15em;text-transform:uppercase}h1{max-width:850px;margin:12px 0;font:500 clamp(34px,7vw,62px)/1.07 var(--serif);letter-spacing:-.045em;overflow-wrap:anywhere}.hero p{max-width:680px;color:#c4d0c8}main{padding:30px 0 64px}.panel,.card{padding:clamp(18px,4vw,30px);margin-bottom:15px;border:1px solid var(--line);border-radius:16px;background:var(--surface)}h2{margin:0 0 10px;font:600 27px/1.2 var(--serif)}.details{display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:15px;margin:0 0 24px}.details dt,.kicker{color:var(--muted);font-size:11px;font-weight:800;letter-spacing:.09em;text-transform:uppercase}.details dd{margin:4px 0 0;overflow-wrap:anywhere}.cta{display:inline-block;padding:12px 18px;border-radius:9px;background:var(--green);color:white;font-weight:750;text-decoration:none}.cta:hover{background:#10523f}.cta.ghost{background:transparent;color:var(--green);box-shadow:inset 0 0 0 1px var(--green)}.cta.ghost:hover{background:#e7f1ea}.actions{display:flex;flex-wrap:wrap;gap:10px}.docs{padding-left:20px;overflow-wrap:anywhere}.docs li{margin:6px 0}.notice{color:var(--muted);font-size:13px}.list{display:grid;gap:10px}.card{margin:0;padding:18px}.card h2{font:600 20px/1.3 var(--sans);overflow-wrap:anywhere}.card p{margin:6px 0 0;color:var(--muted);font-size:13px}.links{display:flex;flex-wrap:wrap;gap:10px;margin-top:20px}.links a{padding:7px 10px;border:1px solid var(--line);border-radius:8px;background:white;text-decoration:none}footer{padding:22px 0;border-top:1px solid var(--line);color:var(--muted);font-size:12px}@media(max-width:600px){.bar{min-height:64px}.hero{padding:34px 0}.details{grid-template-columns:1fr 1fr}.actions .cta{flex:1 1 100%;text-align:center}}`;

function document({ title, description, canonical, body, structured, noindex = false }) {
  const text = escapeHtml(title);
  const descriptionText = escapeHtml(description);
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="theme-color" content="#102522"><title>${text} · BidRadar EA</title><meta name="description" content="${descriptionText}"><link rel="canonical" href="${escapeHtml(canonical)}"><meta property="og:type" content="article"><meta property="og:title" content="${text} · BidRadar EA"><meta property="og:description" content="${descriptionText}"><meta property="og:url" content="${escapeHtml(canonical)}">${noindex ? '<meta name="robots" content="noindex,follow">' : ''}${structured ? `<script type="application/ld+json">${structured}</script>` : ''}<style>${css}</style></head><body><header class="mast"><div class="shell bar"><a class="brand" href="/index.html"><span class="mark">B</span>BidRadar EA</a><nav class="nav" aria-label="Site"><a href="/${UPCOMING_INDEX}">Upcoming</a><a href="/toolkit/index.html">Toolkit</a><a href="/for-you.html">Find calls for you ↗</a></nav></div><div class="shell hero">${body.hero}</div></header><main class="shell">${body.main}</main><footer><div class="shell">BidRadar is a discovery guide. Verify deadlines, terms and eligibility with the original source. <a href="/index.html">Full feed</a> · <a href="/funding/index.html">Browse by country and audience</a> · <a href="/tenders/index.html">Tenders by category</a> · <a href="/toolkit/index.html">Bid toolkit</a> · <a href="/bid-desk.html">Bid Desk</a> · <a href="/alerts.html">Alerts</a></div></footer></body></html>\n`;
}

function write(relative, content) {
  const output = path.join(DOCS, relative);
  fs.mkdirSync(path.dirname(output), { recursive: true });
  fs.writeFileSync(output, relative.endsWith('.html') ? externalLinksNewTab(content) : content);
}

// "More like this" on tender lead pages: the category × country and buyer ×
// country pages that list this tender, when they hold other open tenders too,
// plus the "<Country> tenders today" page for each country that has one.
function relatedTenderLinks(row) {
  if (row.type !== 'tender') return '';
  const category = detectTenderCategory(row.title, row.summary);
  const label = tenderCategoryLabel(category);
  const links = [];
  for (const country of new Set(JSON.parse(row.countries ?? '[]').map(countryName))) {
    if (!country || country === 'Africa' || category === 'other') continue;
    if ((tenderGroups.get(`${category}|${country}`)?.length ?? 0) > 1) {
      links.push([`tenders/${slug(category)}-${slug(country)}.html`, `More ${label.toLowerCase()} tenders in ${country}`]);
    }
  }
  for (const page of buyerPagesForRow(row, buyerGroups, slug)) links.push([page.path, page.title]);
  for (const page of landingLinksForRow(row, (r) => JSON.parse(r.countries ?? '[]').map(countryName), landingWritten)) links.push([page.path, page.title]);
  return links.length ? `<p class="notice">${links.map(([href, text]) => `<a href="/${href}">${escapeHtml(text)}</a>`).join(' · ')}</p>` : '';
}

function leadPage(row) {
  const relative = leadPath(row.id);
  const canonical = `${BASE}/${relative}`;
  const description = summary(row);
  const eligibility = JSON.parse(row.eligibility ?? '[]');
  const countries = [...new Set(JSON.parse(row.countries ?? '[]').map(countryName).filter(Boolean))];
  const applicant = labels[row.applicant_type] ?? 'applicants';
  const source = safeUrl(row.url);
  const official = safeUrl(row.official_url);
  const documents = JSON.parse(row.documents ?? '[]').filter((doc) => safeUrl(doc.url));
  const kind = kinds[row.type] ?? 'Opportunities';
  const details = [
    ['Type', singular[row.type] ?? 'Opportunity'], ['Funder', row.funder || 'Not specified'],
    ...(buyerType(row) ? [[row.type === 'tender' ? 'Buyer type' : 'Funder type', buyerType(row).label]] : []),
    ['Deadline', row.verify_status === 'rolling' && !row.deadline ? 'Rolling / no fixed closing date'
      : row.deadline ? `${row.deadline}${row.verify_status === 'deadline' ? ' (confirmed in full call text)' : ''}` : 'Not listed by source'],
    ...(row.amount ? [['Amount', row.amount]] : []),
    ['Who can apply', row.applicant_type === 'unknown' ? 'Not confirmed' : `${applicant} (automated tag; check source)`],
    ['Countries', countries.join(', ') || 'Regional / not specified'],
    ...(row.district ? [['District', `${row.district} District${row.region && row.region !== row.district ? `, ${row.region}` : ''}`]] : []),
  ];
  const main = `<article class="panel"><dl class="details">${details.map(([label, value]) => `<div><dt>${escapeHtml(label)}</dt><dd>${escapeHtml(value)}</dd></div>`).join('')}</dl><h2>About this opportunity</h2><p>${escapeHtml(description)}</p>${eligibility.length ? `<p class="notice">Eligibility labels: ${escapeHtml(eligibility.join(', '))}. Confirm with the source.</p>` : ''}${documents.length ? `<h2>Call documents</h2><ul class="docs">${documents.map((doc) => `<li><a href="${escapeHtml(safeUrl(doc.url))}" rel="noopener noreferrer">${escapeHtml(doc.label || 'Document')}</a></li>`).join('')}</ul>` : ''}<p class="actions">${official ? `<a class="cta" href="${escapeHtml(official)}" rel="noopener noreferrer">Official call ↗</a>` : ''}${source ? `<a class="${official ? 'cta ghost' : 'cta'}" href="${escapeHtml(source)}" rel="noopener noreferrer">View source listing ↗</a>` : ''}</p>${!official && !source ? '<p class="notice">Source link unavailable; verify before applying.</p>' : ''}${row.verified_at ? `<p class="notice">Checked ${escapeHtml(row.verified_at.slice(0, 10))}: BidRadar read the full call text${official ? ' and found the funder\'s own page' : ''}. Still confirm details with the funder before applying.</p>` : ''}${row.district ? `<p class="notice">Procuring entity is in ${escapeHtml(row.district)} District. <a href="/${districtPath(row.district)}">More tenders in ${escapeHtml(row.district)}</a></p>` : ''}${relatedTenderLinks(row)}<p class="notice">Source: ${escapeHtml(row.source)}. BidRadar links to the source listing; it does not accept applications.</p></article>${helpBox(row)}`;
  write(relative, document({ title: row.title, description, canonical,
    structured: jsonLd(row, canonical, description), body: {
      hero: `<span class="eyebrow">${escapeHtml(singular[row.type] ?? 'Opportunity')} · ${escapeHtml(row.source)}</span><h1>${escapeHtml(row.title)}</h1><p>${escapeHtml(row.funder || row.source)}</p>`, main,
    },
  }));
  return relative;
}

function landingPage(relative, title, rows, intro) {
  const canonical = `${BASE}/${relative}`;
  const description = `${title}: ${rows.length} current BidRadar listings. Confirm each opportunity with its original source.`;
  const cards = rows.map((row) => `<article class="card"><span class="kicker">${escapeHtml(kinds[row.type] ?? 'Opportunities')}${buyerType(row) ? ` · ${escapeHtml(buyerType(row).label)}` : ''} · ${escapeHtml(row.source)}</span><h2><a href="/${leadPath(row.id)}">${escapeHtml(row.title)}</a></h2><p>${escapeHtml(row.funder || 'Funder not specified')} · Deadline: ${escapeHtml(row.deadline || 'not listed')}</p></article>`).join('');
  write(relative, document({ title, description, canonical, body: {
    hero: `<span class="eyebrow">Explore funding · East Africa</span><h1>${escapeHtml(title)}</h1><p>${escapeHtml(intro)}</p>`,
    main: `<section aria-label="Current listings"><h2>${rows.length} current ${rows.length === 1 ? 'listing' : 'listings'}</h2><p class="notice">Applicant labels are automated discovery hints, not eligibility guarantees. Confirm details at the original source.</p><div class="list">${cards}</div></section><div style="margin-top:15px">${channelBox}${helpBox(null)}</div>`,
  } }));
  return relative;
}

const db = openDb();
const rows = db.prepare(`SELECT id, title, url, summary, funder, source, type, deadline, countries, eligibility, applicant_type,
    amount, official_url, documents, verify_status, verified_at, district, region, first_seen
  FROM opportunities WHERE ea_relevant = 1
    AND (deadline >= ? OR (deadline IS NULL AND first_seen >= datetime('now', '-14 days')))
  ORDER BY (deadline IS NULL), deadline, title COLLATE NOCASE`).all(today);
// Every Uganda district that has ever had a tender, so its page exists (with an
// honest empty state) between procurement seasons.
const districtTotals = db.prepare(`SELECT district, region, COUNT(*) total FROM opportunities
  WHERE district IS NOT NULL AND type = 'tender' GROUP BY district, region`).all();
const upcoming = groupUpcoming(upcomingRows(db));
db.close();
const upcomingByDistrict = new Map(upcoming.districts.map((d) => [d.district, d]));
const upcomingByEntity = new Map(upcoming.buyers.map((b) => [b.entity, b]));
// Link from district pages to that district's procurement plans.
const upcomingDistrictPanel = (district) => {
  const d = upcomingByDistrict.get(district);
  if (!d) return '';
  return `<section class="panel"><span class="kicker">Coming up · procurement plans ${escapeHtml(upcoming.fy ?? '')}</span><h2>${d.count} planned ${d.count === 1 ? 'purchase' : 'purchases'} not yet tendered</h2><p>What local governments in ${escapeHtml(district)} plan to buy this financial year. Prepare before the tender is advertised.</p><div class="links">${d.buyers.map((e) => `<a href="/${upcomingByEntity.get(e).path}">${escapeHtml(e)} (${upcomingByEntity.get(e).rows.length})</a>`).join('')}</div></section>`;
};
const live = new Set(rows.map((row) => row.id));
const tenderGroups = tenderCategoryGroups(rows, (row) => JSON.parse(row.countries ?? '[]').map(countryName));
const tenderCategoryTotals = new Map();
for (const row of rows) {
  if (row.type !== 'tender') continue;
  const category = detectTenderCategory(row.title, row.summary);
  tenderCategoryTotals.set(category, (tenderCategoryTotals.get(category) ?? 0) + 1);
}
const buyerGroups = buyerCountryGroups(rows, (row) => JSON.parse(row.countries ?? '[]').map(countryName));
// Build every country landing first so the lead pages and the 'Also:' links
// only name pages that get written.
const landings = LANDING_COUNTRIES.map((country) => [country, countryLanding(rows, (row) => JSON.parse(row.countries ?? '[]').map(countryName), { country })]).filter(([, l]) => l.total);
const landingWritten = new Set(landings.map(([c]) => c));
const leadPaths = rows.map(leadPage);
const leadDir = path.join(DOCS, 'lead');
for (const file of fs.readdirSync(leadDir).filter((name) => name.endsWith('.html'))) {
  const id = file.slice(0, -5);
  if (live.has(id)) continue;
  const relative = `lead/${file}`;
  write(relative, document({ title: 'Opportunity no longer current', description: 'This listing is no longer in the current BidRadar feed.', canonical: `${BASE}/${relative}`, noindex: true,
    body: { hero: '<span class="eyebrow">Closed / unverified</span><h1>This opportunity is no longer current.</h1>', main: '<div class="panel"><p>Its deadline passed or it is no longer in our recent feed. Check the original publisher before acting.</p><a class="cta" href="/for-you.html">Find current calls ↗</a></div>' },
  }));
}

const groups = new Map();
const countryGroups = new Map();
for (const row of rows) {
  for (const country of new Set(JSON.parse(row.countries ?? '[]').map(countryName))) {
    if (!country || country === 'Africa') continue;
    if (!countryGroups.has(country)) countryGroups.set(country, []);
    countryGroups.get(country).push(row);
    const key = `${row.type}|${row.applicant_type}|${country}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(row);
  }
}
const landingPaths = [];
for (const [country, group] of countryGroups) {
  landingPaths.push(landingPage(`funding/${slug(country)}.html`, `Funding opportunities in ${country}`, group,
    `Browse current grants, tenders and other calls tagged for ${country}. A country tag is not proof of eligibility; check each publisher's notice.`));
}
for (const [key, group] of groups) {
  const [type, applicant, country] = key.split('|');
  const audience = labels[applicant] ?? 'applicants';
  const kind = kinds[type] ?? 'Opportunities';
  const title = `${kind} for ${audience} in ${country}`;
  landingPaths.push(landingPage(`funding/${slug(type)}-${slug(applicant)}-${slug(country)}.html`, title, group,
    `Current ${kind.toLowerCase()} tagged for ${audience} in ${country}. These automated tags help discovery; the original notice determines actual eligibility.`));
}
const directory = [...countryGroups.keys()].sort().map((country) => `<a href="/funding/${slug(country)}.html">${escapeHtml(country)}</a>`).join('');
write('funding/index.html', document({ title: 'Browse funding by country and audience', description: 'Explore BidRadar funding listings by country and applicant type.', canonical: `${BASE}/funding/index.html`, body: {
  hero: '<span class="eyebrow">Explore funding · East Africa</span><h1>Find a starting point.</h1><p>Browse current calls by country, then follow each lead to its original publisher.</p>',
  main: `${picker}<section class="panel"><h2>Countries</h2><div class="links">${directory}</div><p class="notice">Country and audience pages reflect only currently tagged leads. Eligibility must be verified with the publisher.</p></section>`,
} }));
landingPaths.push('funding/index.html');
const currentLandings = new Set(landingPaths.map((relative) => path.basename(relative)));
for (const file of fs.readdirSync(path.join(DOCS, 'funding')).filter((name) => name.endsWith('.html'))) {
  if (currentLandings.has(file)) continue;
  const relative = `funding/${file}`;
  write(relative, document({ title: 'No current listings', description: 'This BidRadar category has no current listings.', canonical: `${BASE}/${relative}`, noindex: true,
    body: { hero: '<span class="eyebrow">Category update</span><h1>No current listings here.</h1>', main: '<div class="panel"><p>These listings are no longer current. Browse other categories for live opportunities.</p><a class="cta" href="/funding/index.html">Browse current categories ↗</a></div>' },
  }));
}
// Tender category pages: "Construction tenders in Uganda" etc. These match
// what suppliers actually search for.
const tenderPaths = [];
const tenderLinks = new Map();
const pickerData = { generatedAt: new Date().toISOString(), countries: {} };
for (const [key, group] of [...tenderGroups].sort((a, b) => a[0].localeCompare(b[0]))) {
  const [category, country] = key.split('|');
  const label = tenderCategoryLabel(category);
  const relative = tenderCategoryPath(category, country);
  tenderPaths.push(landingPage(relative, `${label} tenders in ${country}`, group,
    `Open ${label.toLowerCase()} tenders in ${country}, collected from official procurement portals and agencies and refreshed every four hours. Categories are assigned automatically from the tender title; always read the full notice.`));
  if (!tenderLinks.has(country)) tenderLinks.set(country, []);
  tenderLinks.get(country).push(`<a href="/${relative}">${escapeHtml(label)} (${group.length})</a>`);
  (pickerData.countries[country] ??= []).push({ key: category, label, count: group.length, url: `/${relative}` });
}
for (const list of Object.values(pickerData.countries)) list.sort((a, b) => (a.key === 'other') - (b.key === 'other') || b.count - a.count);
write('tenders/pages.json', `${JSON.stringify(pickerData)}\n`);
// Buyer × country pages: "NGO tenders in Uganda", "Private company tenders in Kenya".
const buyerLinks = new Map();
for (const group of buyerGroups) {
  const relative = buyerPageSlug(group.key, slug(group.country));
  tenderPaths.push(landingPage(relative, group.title, group.rows,
    `Open ${group.title.charAt(0).toLowerCase()}${group.title.slice(1)}, refreshed every four hours. The buyer type is worked out from the source or the buyer's name and is a discovery hint; always read the full notice.`));
  if (!buyerLinks.has(group.country)) buyerLinks.set(group.country, []);
  buyerLinks.get(group.country).push(`<a href="/${relative}">${escapeHtml(group.title.replace(` in ${group.country}`, ''))} (${group.rows.length})</a>`);
}
const buyerDirectory = buyerLinks.size ? `<section class="panel"><h2>By buyer</h2>${[...buyerLinks.keys()].sort().map((country) => `<h3>${escapeHtml(country)}</h3><div class="links">${buyerLinks.get(country).join('')}</div>`).join('')}</section>` : '';
const tenderDirectory = [...tenderLinks.keys()].sort().map((country) => `<section class="panel"><h2>${escapeHtml(country)}</h2><div class="links">${tenderLinks.get(country).join('')}</div></section>`).join('');
write('tenders/index.html', document({ title: 'Open tenders in East Africa by category', description: 'Browse open government, UN and donor tenders in East Africa by category and country: construction, ICT, medical, supplies, consultancy and more.', canonical: `${BASE}/tenders/index.html`, body: {
  hero: '<span class="eyebrow">Tenders · East Africa</span><h1>Find tenders in your line of business.</h1><p>Open tenders from official procurement portals and agencies across East Africa, grouped by what they buy.</p>',
  main: `${picker}${tenderDirectory}${buyerDirectory}<section class="panel"><h2>Uganda</h2><p><a href="/${UGANDA_LANDING_PATH}">Uganda tenders today</a>: new in the last 24 hours and closing this week. Tenders from district local governments, cities and municipal councils: <a href="/tenders/uganda/index.html">Uganda tenders by district</a>.</p></section>${LANDING_COUNTRIES.filter((c) => c !== 'Uganda' && tenderLinks.has(c)).length ? `<section class="panel"><h2>Tenders today</h2><p>${LANDING_COUNTRIES.filter((c) => c !== 'Uganda' && tenderLinks.has(c)).map((c) => `<a href="/${countryLandingPath(c)}">${escapeHtml(c)} tenders today</a>`).join(' · ')}: new in the last 24 hours and closing this week.</p></section>` : ''}<p class="notice">Categories: ${TENDER_CATEGORIES.map(([k, l]) => `${escapeHtml(l)} (${tenderCategoryTotals.get(k) ?? 0})`).join(' · ')}. Automated from tender titles; check each notice.</p>`,
} }));
tenderPaths.push('tenders/index.html');
const currentTenders = new Set(tenderPaths.map((relative) => path.basename(relative)));
for (const file of fs.readdirSync(path.join(DOCS, 'tenders')).filter((name) => name.endsWith('.html'))) {
  if (currentTenders.has(file)) continue;
  const relative = `tenders/${file}`;
  write(relative, document({ title: 'No open tenders here right now', description: 'This BidRadar tender category has no open listings.', canonical: `${BASE}/${relative}`, noindex: true,
    body: { hero: '<span class="eyebrow">Category update</span><h1>No open tenders here right now.</h1>', main: '<div class="panel"><p>These tenders have closed. Browse other categories for open tenders.</p><a class="cta" href="/tenders/index.html">Browse open tenders ↗</a></div>' },
  }));
}

// Uganda district pages: tenders whose procuring entity is a district, city or
// municipal council (src/uganda-districts.js). Open tenders only, like the rest
// of the site; districts with nothing open keep a noindex page with an empty state.
const districtOpen = new Map();
for (const row of rows) {
  if (row.type !== 'tender' || !row.district) continue;
  if (!districtOpen.has(row.district)) districtOpen.set(row.district, []);
  districtOpen.get(row.district).push(row);
}
const EMPTY_DISTRICT = 'No open tenders right now. Districts post most tenders July–October.';
const districtPaths = [];
const districtCards = (group) => group.map((row) => `<article class="card"><span class="kicker">${escapeHtml(tenderCategoryLabel(detectTenderCategory(row.title, row.summary)))} · ${escapeHtml(row.source)}</span><h2><a href="/${leadPath(row.id)}">${escapeHtml(row.title)}</a></h2><p>${escapeHtml(row.summary ? String(row.summary).split(' — ')[0] : 'Procuring entity not listed')} · Deadline: ${escapeHtml(row.deadline || 'not listed')}</p></article>`).join('');
for (const { district, region, total } of districtTotals) {
  const group = districtOpen.get(district) ?? [];
  const relative = districtPath(district);
  const title = `Tenders in ${district} District, Uganda`;
  const area = region && region !== district ? `${district} District (${region})` : `${district}`;
  const description = group.length
    ? `${group.length} open ${group.length === 1 ? 'tender' : 'tenders'} from local governments in ${area}, from Uganda's official procurement portals. Refreshed every four hours.`
    : `Tenders from local governments in ${area}. ${EMPTY_DISTRICT}`;
  const list = group.length
    ? `<h2>${group.length} open ${group.length === 1 ? 'tender' : 'tenders'}</h2><div class="list">${districtCards(group)}</div>`
    : `<div class="panel"><h2>${escapeHtml(EMPTY_DISTRICT)}</h2><p>BidRadar has tracked ${total} ${total === 1 ? 'tender' : 'tenders'} from ${escapeHtml(district)} so far. New ones appear here as soon as they are posted on the eGP or GPP portals.</p><p class="actions"><a class="cta" href="${channelLink}" rel="noopener">Get alerts on Telegram ↗</a><a class="cta ghost" href="/tenders/uganda/index.html">Other districts</a></p></div>`;
  write(relative, document({ title, description, canonical: `${BASE}/${relative}`, noindex: group.length === 0, body: {
    hero: `<span class="eyebrow">Tenders · Uganda${region && region !== district ? ` · ${escapeHtml(region)}` : ''}</span><h1>${escapeHtml(title)}</h1><p>Tenders from the district local government and the city, municipal and town councils in ${escapeHtml(district)}. The district is read from the procuring entity's name; national agencies are not listed by district.</p>`,
    main: `<section aria-label="Open tenders">${list}<p class="notice">Always read the full notice on the source portal before bidding.</p></section><div style="margin-top:15px">${upcomingDistrictPanel(district)}${channelBox}${helpBox(null)}</div>`,
  } }));
  if (group.length) districtPaths.push(relative);
}
const regionOrder = [...new Set(UGANDA_DISTRICTS.map((d) => d.region))].sort();
const districtByRegion = regionOrder.map((region) => {
  const entries = districtTotals.filter((d) => d.region === region).sort((a, b) => a.district.localeCompare(b.district));
  if (!entries.length) return '';
  return `<section class="panel"><h2>${escapeHtml(region)}</h2><div class="links">${entries.map((d) => `<a href="/${districtPath(d.district)}">${escapeHtml(d.district)} (${(districtOpen.get(d.district) ?? []).length} open)</a>`).join('')}</div></section>`;
}).join('');
const openDistrictTotal = [...districtOpen.values()].reduce((n, g) => n + g.length, 0);
write('tenders/uganda/index.html', document({ title: 'Uganda tenders by district', description: 'Open tenders from Uganda district local governments, cities and municipal councils, grouped by district and sub-region.', canonical: `${BASE}/tenders/uganda/index.html`, body: {
  hero: '<span class="eyebrow">Tenders · Uganda</span><h1>Uganda tenders by district.</h1><p>Tenders from district local governments, cities and municipal councils, grouped by sub-region. Refreshed every four hours from the eGP and GPP portals.</p>',
  main: `${upcoming.total ? `<div class="panel"><span class="kicker">Coming up</span><h2>${upcoming.total.toLocaleString('en-US')} upcoming tenders</h2><p>Purchases in this year's procurement plans that haven't been advertised yet.</p><a class="cta ghost" href="/${UPCOMING_INDEX}">See upcoming tenders</a></div>` : ''}${openDistrictTotal ? '' : `<div class="panel"><h2>${escapeHtml(EMPTY_DISTRICT)}</h2><p>District pages below show what each district has posted before and fill up again when the new season starts.</p></div>`}${districtByRegion || '<div class="panel"><p>No district tenders tracked yet.</p></div>'}<p class="notice">${openDistrictTotal} open district ${openDistrictTotal === 1 ? 'tender' : 'tenders'}. The district comes from the procuring entity's name. Ministries and national agencies are not listed by district: see <a href="/tenders/index.html">tenders by category</a>.</p>`,
} }));
districtPaths.push('tenders/uganda/index.html');

// Upcoming tenders: lines from Uganda's procurement plans (src/plans.js) that
// haven't gone to tender yet. One overview page and one page per buyer. Plan
// lines have no notice or deadline, so they never get lead pages or count as
// open tenders anywhere else.
const upcomingPaths = [];
{
  const fyLabel = upcoming.fy ? upcoming.fy.replace(/^(\d{4})-\d{2}(\d{2})$/, '$1/$2') : '';
  const what = `<p class="notice">Every public body in Uganda files an annual procurement plan with PPDA listing what it will buy. Each line below is planned but not yet advertised: there is no tender notice or deadline yet. Estimates are the buyer's own budget figures. Lines drop off here once PPDA's open data shows they went to tender. Source: <a href="${PLANS_PAGE}" rel="noopener">PPDA Government Procurement Portal</a>, open-competition lines only, refreshed daily.</p>`;
  const prepare = `<aside class="panel"><span class="kicker">Get ready early</span><h2>Bid on these before your competitors know about them</h2><p>Line up your registration, tax clearance, bid security and past-contract evidence now, so you can bid in days, not weeks, when the notice comes out.</p><p class="actions"><a class="cta" href="/toolkit/index.html">Bid checklist and planner</a><a class="cta ghost" href="/alerts.html">Get told when it opens</a></p></aside>`;
  const typeLine = (b) => b.byType.map((g) => `${g.items.length} ${escapeHtml(g.type.toLowerCase())}`).join(' · ');
  const item = (r) => `<li><strong>${escapeHtml(r.subject)}</strong><br><span class="notice">${[r.method, ugxShort(r.estimated_amount) && `est. ${ugxShort(r.estimated_amount)}`, r.funding_source].filter(Boolean).map(escapeHtml).join(' · ')}</span></li>`;
  for (const b of upcoming.buyers) {
    const title = `${b.entity}: upcoming tenders ${fyLabel}`;
    const description = `${b.rows.length} purchases ${b.entity} plans to make in financial year ${fyLabel} that haven't been tendered yet. From its procurement plan on PPDA's portal.`;
    write(b.path, document({ title, description, canonical: `${BASE}/${b.path}`, body: {
      hero: `<span class="eyebrow">Upcoming tenders · Uganda${b.district ? ` · ${escapeHtml(b.district)}` : ''} · FY ${escapeHtml(fyLabel)}</span><h1>${escapeHtml(b.entity)}: what it plans to buy.</h1><p>${b.rows.length} planned ${b.rows.length === 1 ? 'purchase' : 'purchases'} not yet tendered: ${typeLine(b)}.</p>`,
      main: `${b.byType.map((g) => `<section class="panel"><h2>${escapeHtml(g.type)} (${g.items.length})</h2><ul class="docs">${g.items.map(item).join('')}</ul></section>`).join('')}
<p class="notice"><a href="${escapeHtml(planItemsUrl(b.plan_id, b.fy))}" rel="noopener">Download ${escapeHtml(b.entity)}'s plan from PPDA (.xls)</a>${b.district ? ` · <a href="/${districtPath(b.district)}">Open tenders in ${escapeHtml(b.district)}</a>` : ''} · <a href="/${UPCOMING_INDEX}">All upcoming tenders</a></p>${what}<div style="margin-top:15px">${prepare}${channelBox}</div>`,
    } }));
    upcomingPaths.push(b.path);
  }
  // Buyers whose remaining lines all went to tender keep a noindex page.
  const current = new Set(upcomingPaths.map((p) => path.basename(p)));
  fs.mkdirSync(path.join(DOCS, UPCOMING_DIR), { recursive: true });
  for (const file of fs.readdirSync(path.join(DOCS, UPCOMING_DIR)).filter((n) => n.endsWith('.html') && n !== 'index.html' && !current.has(n))) {
    const relative = `${UPCOMING_DIR}/${file}`;
    write(relative, document({ title: 'Nothing upcoming here right now', description: 'This buyer has no planned purchases left that are not yet tendered.', canonical: `${BASE}/${relative}`, noindex: true,
      body: { hero: '<span class="eyebrow">Upcoming tenders · Uganda</span><h1>Nothing upcoming here right now.</h1>', main: `<div class="panel"><p>Everything in this buyer's plan has gone to tender or was removed from the plan. Look for its tenders among the open ones.</p><p class="actions"><a class="cta" href="/${UGANDA_LANDING_PATH}">Uganda tenders today</a><a class="cta ghost" href="/${UPCOMING_INDEX}">All upcoming tenders</a></p></div>` },
    }));
  }
  const buyerLinks = (list) => `<div class="links">${list.map((b) => `<a href="/${b.path}">${escapeHtml(b.entity)} (${b.rows.length})</a>`).join('')}</div>`;
  const local = upcoming.buyers.filter((b) => b.district);
  const national = upcoming.buyers.filter((b) => !b.district);
  write(UPCOMING_INDEX, document({
    title: `Upcoming tenders in Uganda ${fyLabel}: procurement plans`,
    description: upcoming.total
      ? `${upcoming.total.toLocaleString('en-US')} purchases planned by ${upcoming.buyers.length} Ugandan public bodies for FY ${fyLabel} that haven't been tendered yet. From PPDA procurement plans, refreshed daily.`
      : 'Purchases planned by Ugandan public bodies that have not been tendered yet, from PPDA procurement plans.',
    canonical: `${BASE}/${UPCOMING_INDEX}`,
    noindex: upcoming.total === 0,
    body: {
      hero: `<span class="eyebrow">Upcoming tenders · Uganda${fyLabel ? ` · FY ${escapeHtml(fyLabel)}` : ''}</span><h1>Upcoming tenders in Uganda.</h1><p>${upcoming.total ? `${upcoming.total.toLocaleString('en-US')} purchases that ${upcoming.buyers.length} public bodies plan to make this financial year and haven't advertised yet.` : 'No procurement plan lines loaded yet.'}</p><p class="actions"><a class="cta" href="${channelLink}" rel="noopener">Get tenders on Telegram ↗</a></p>`,
      main: `${upcoming.types.length ? `<section class="panel"><h2>By type</h2><p>${upcoming.types.map((t) => `${t.count.toLocaleString('en-US')} ${escapeHtml(t.type.toLowerCase())}`).join(' · ')}</p></section>` : ''}${national.length ? `<section class="panel"><h2>Ministries and national agencies</h2>${buyerLinks(national)}</section>` : ''}${local.length ? `<section class="panel"><h2>Districts, cities and municipalities</h2>${buyerLinks(local)}</section>` : ''}${what}<div style="margin-top:15px">${prepare}</div>`,
    },
  }));
  if (upcoming.total) upcomingPaths.push(UPCOMING_INDEX);
}

// "<Country> tenders today" landing pages (Uganda, Kenya, Tanzania). New in the
// last 24 hours, closing in the next 7 days, then links into the category,
// buyer and district pages (only ones seo.js writes). Grouping lives in
// src/uganda-landing.js.
const landingSourcesText = {
  Uganda: "Uganda's government procurement portals (eGP and GPP), district and municipal councils, NGOs, UN agencies and donors",
};
const ugandaPaths = [];
for (const [country, ug] of landings) {
  const name = escapeHtml(country);
  const ugCards = (group) => group.map((row) => `<article class="card"><span class="kicker">${escapeHtml(tenderCategoryLabel(detectTenderCategory(row.title, row.summary)))}${buyerType(row) ? ` · ${escapeHtml(buyerType(row).label)}` : ''} · ${escapeHtml(row.source)}</span><h2><a href="/${leadPath(row.id)}">${escapeHtml(row.title)}</a></h2><p>${escapeHtml(row.funder || (row.summary ? String(row.summary).split(' — ')[0] : 'Buyer not listed'))} · Deadline: ${escapeHtml(row.deadline || 'not listed')}</p></article>`).join('');
  const ugMore = (shown, count, what) => (count > shown ? `<p class="notice">Showing ${shown} of ${count} ${what}. Browse by category below for the rest.</p>` : '');
  const ugLinks = (items) => `<div class="links">${items.map((i) => `<a href="/${i.href}">${escapeHtml(i.label)} (${i.count})</a>`).join('')}</div>`;
  const ugDistricts = country === 'Uganda' && ug.districts.length ? `<section class="panel"><h2>By district</h2><div class="links">${ug.districts.slice(0, 30).map((d) => `<a href="/${districtPath(d.name)}">${escapeHtml(d.name)} (${d.count})</a>`).join('')}</div><p><a href="/tenders/uganda/index.html">All districts</a></p></section>` : '';
  const sourcesText = landingSourcesText[country] ?? `government procurement portals and agencies, NGOs, UN agencies and donors in ${country}`;
  const others = LANDING_COUNTRIES.filter((c) => c !== country && landingWritten.has(c)).map((c) => `<a href="/${countryLandingPath(c)}">${escapeHtml(c)} tenders today</a>`).join(' · ');
  write(ug.path, document({
    title: `${country} tenders today: new and closing this week`,
    description: `${ug.total} open tenders in ${country}: ${ug.newCount} new in the last 24 hours, ${ug.closingCount} closing by ${ug.weekEnd}. From ${sourcesText.replace(/^Uganda's /, 'the ')}, refreshed every four hours.`,
    canonical: `${BASE}/${ug.path}`,
    body: {
      hero: `<span class="eyebrow">Tenders · ${name} · ${escapeHtml(ug.today)}</span><h1>${name} tenders today.</h1><p>${ug.total} open tenders from ${escapeHtml(sourcesText)}. Refreshed every four hours.</p><p class="actions"><a class="cta" href="${channelLink}" rel="noopener">Get them every morning on Telegram ↗</a></p>`,
      main: `<section aria-label="New tenders"><h2>${ug.newCount ? `${ug.newCount} new in the last 24 hours` : `No new ${name} tenders in the last 24 hours`}</h2>${ug.fresh.length ? `<div class="list">${ugCards(ug.fresh)}</div>${ugMore(ug.fresh.length, ug.newCount, 'new tenders')}` : '<p class="notice">Check back after the next update, or browse the open tenders below.</p>'}</section>
<section aria-label="Closing this week" style="margin-top:15px"><h2>${ug.closingCount} closing by ${escapeHtml(ug.weekEnd)}</h2>${ug.closing.length ? `<div class="list">${ugCards(ug.closing)}</div>${ugMore(ug.closing.length, ug.closingCount, 'tenders closing this week')}` : `<p class="notice">No ${name} tenders with a listed deadline in the next 7 days.</p>`}</section>
${ug.categories.length ? `<section class="panel" style="margin-top:15px"><h2>By category</h2>${ugLinks(ug.categories)}</section>` : ''}${ug.buyers.length ? `<section class="panel"><h2>By buyer</h2>${ugLinks(ug.buyers)}</section>` : ''}${ugDistricts}${country === 'Uganda' && upcoming.total ? `<section class="panel"><span class="kicker">Coming up</span><h2>${upcoming.total.toLocaleString('en-US')} upcoming tenders</h2><p>What ${upcoming.buyers.length} public bodies plan to buy this year and haven't advertised yet, from their procurement plans.</p><a class="cta ghost" href="/${UPCOMING_INDEX}">See upcoming tenders</a></section>` : ''}
<p class="notice">Categories and buyer types are worked out automatically from each notice. Always read the full notice on the source portal before bidding. Also: ${others}.</p><div style="margin-top:15px">${channelBox}${helpBox(null)}</div>`,
    },
  }));
  ugandaPaths.push(ug.path);
}

// Paid services. Contact and prices live in src/config.js.
const steps = (items) => `<ol class="docs">${items.map((i) => `<li>${i}</li>`).join('')}</ol>`;
const waBid = whatsappLink('Hello BidRadar Bid Desk, I want help with a tender/grant. Link: ');
write('bid-desk.html', document({ title: 'Bid Desk: help writing tenders and grant proposals', description: `BidRadar Bid Desk checks and prepares tender bids and grant proposals for businesses, schools and NGOs in Uganda and East Africa. WhatsApp ${CONTACT.phoneDisplay}.`, canonical: `${BASE}/bid-desk.html`, body: {
  hero: `<span class="eyebrow">BidRadar Bid Desk</span><h1>Found a tender or grant? Let us help you win it.</h1><p>Many bids are rejected for a missing form, a wrong format or a late submission, not for price. We make sure yours is complete, compliant and on time.</p><p class="actions"><a class="cta" style="background:#d5f36b;color:#102522" href="${escapeHtml(waBid)}" rel="noopener">WhatsApp ${escapeHtml(CONTACT.phoneDisplay)} ↗</a></p>`,
  main: `<section class="list">
<article class="card"><span class="kicker">${escapeHtml(PRICES.bidReview)}</span><h2>Bid check</h2><p>You prepare the bid; we review every document against the tender's requirements and evaluation criteria, and send a list of fixes within 48 hours.</p></article>
<article class="card"><span class="kicker">${escapeHtml(PRICES.bidPrep)}</span><h2>Bid preparation</h2><p>We prepare the bid with you: compliance checklist, completed forms, technical proposal or method statement, work plan and price schedule template. Ideal for construction, supplies, ICT and consultancy tenders.</p></article>
<article class="card"><span class="kicker">${escapeHtml(PRICES.proposal)}</span><h2>Grant proposal</h2><p>For NGOs, CBOs and schools: eligibility check, concept note or full proposal, budget and results framework, written to the funder's template.</p></article>
</section>
<section class="panel" style="margin-top:15px"><h2>How it works</h2>${steps([
  `Send the tender or grant link and a short profile of your business or organisation on WhatsApp (<a href="${escapeHtml(waBid)}">${escapeHtml(CONTACT.phoneDisplay)}</a>) or by email (<a href="mailto:${escapeHtml(CONTACT.email)}">${escapeHtml(CONTACT.email)}</a>).`,
  'We confirm what the call requires, whether you qualify, and send a fixed quote. Larger or complex bids are quoted individually.',
  `Pay by ${escapeHtml(CONTACT.momoDisplay)} to start. We confirm receipt on WhatsApp.`,
  'You receive the drafts with one round of revisions, well before the deadline. You sign and submit.',
])}<p class="notice">Send requests at least 5 working days before the deadline. We help you submit a stronger bid; the buyer decides the award, so no result can be guaranteed. Your documents stay confidential.</p></section>
<section class="panel"><h2>Doing it yourself?</h2><p>Use the free <a href="/toolkit/index.html">bid checklist and deadline planner</a>, built from PPDA's standard bidding documents.</p></section>
<section class="panel"><h2>Find a tender first</h2><p>Browse open tenders by country and line of business, or get new ones every morning on Telegram.</p><p class="actions"><a class="cta" href="/tenders/index.html">Open tenders</a><a class="cta ghost" href="${channelLink}" rel="noopener">Join @${CONTACT.telegramChannel} ↗</a></p></section>`,
} }));

const waAlerts = whatsappLink('Hello BidRadar, I want tender alerts. My business: ... Categories: ... Country/district: ...');
write('alerts.html', document({ title: 'Tender alerts for your business', description: 'Free daily East Africa tender alerts on Telegram, or paid alerts matched to your line of business and area.', canonical: `${BASE}/alerts.html`, body: {
  hero: `<span class="eyebrow">BidRadar alerts</span><h1>Never miss a tender in your line of business.</h1><p>Start free on Telegram, or get alerts matched to exactly what you supply.</p>`,
  main: `<section class="list">
<article class="card"><span class="kicker">Free</span><h2>Daily channel</h2><p>Every morning at 7:30: new tenders and grants across East Africa, grouped by country, with links to each notice.</p><p class="actions" style="margin-top:12px"><a class="cta" href="${channelLink}" rel="noopener">Join @${CONTACT.telegramChannel} ↗</a></p></article>
<article class="card"><span class="kicker">${escapeHtml(PRICES.alertsMonthly)} · ${escapeHtml(PRICES.alertsYearly)}</span><h2>Matched alerts</h2><p>Only the tenders that fit you: your categories (e.g. construction, ICT, medical supplies), your countries and districts. Sent the same day they appear, with a reminder 3 days before each deadline.</p><p class="actions" style="margin-top:12px"><a class="cta" href="${escapeHtml(waAlerts)}" rel="noopener">Request on WhatsApp ↗</a></p></article>
</section>
<section class="panel" style="margin-top:15px"><h2>How to sign up for matched alerts</h2>${steps([
  `WhatsApp <a href="${escapeHtml(waAlerts)}">${escapeHtml(CONTACT.phoneDisplay)}</a> with what you supply and where you work.`,
  `Pay by ${escapeHtml(CONTACT.momoDisplay)}. Monthly or yearly.`,
  'Your alerts start the same day.',
])}<p class="notice">Every alert links to the original notice. Always confirm the details and deadline with the buyer.</p></section>`,
} }));
// Free bid toolkit: PPDA checklist + deadline planner, all in the browser (src/toolkit.js).
const sel = (id, label, options) => `<label>${label}<select id="${id}">${options.map(([v, t]) => `<option value="${v}">${t}</option>`).join('')}</select></label>`;
write('toolkit/index.html', document({
  title: 'Bid toolkit: PPDA bid checklist and deadline planner (Uganda)',
  description: 'Free bid checklist built from PPDA\'s 2026 standard bidding documents for supplies, works and services, plus a deadline planner with bid security expiry and calendar reminders. No sign-up.',
  canonical: `${BASE}/toolkit/index.html`,
  body: {
    hero: '<span class="eyebrow">BidRadar bid toolkit · free</span><h1>Don\'t lose a tender to a missing form.</h1><p>Most rejected bids fail the paperwork checks before price is even read. Tick off what PPDA\'s standard bidding documents ask for, and plan your bid back from the deadline. Free, no sign-up; your ticks stay on your phone.</p>',
    main: `<style>${TOOLKIT_CSS}</style>
<section class="panel" id="checklist"><span class="kicker">Tool 1</span><h2>Bid checklist</h2><p>For Uganda government tenders under open or restricted bidding. Missing any item under "Forms" gets a bid rejected at the first check.</p>
<div class="form noprint">${sel('ck-type', 'What is the tender for?', [['supplies', 'Supplies (goods)'], ['works', 'Works (construction)'], ['services', 'Non-consultancy services']])}${sel('ck-who', 'Who is bidding?', [['company', 'A company'], ['individual', 'An individual'], ['jv', 'A joint venture (JV)']])}<label class="check"><input type="checkbox" id="ck-ppda"> Registered with PPDA</label></div>
<p><strong id="ck-progress"></strong></p><div id="ck-list"></div>
<p class="actions noprint"><button class="cta" id="ck-print" type="button">Print or save as PDF</button><button class="cta ghost" id="ck-reset" type="button">Clear ticks</button></p>
<p class="notice">From PPDA's 2026 standard bidding document (<a id="ck-source" href="${SBD_INDEX}" rel="noopener">download it from PPDA</a>), Section 3 and the Instructions to Bidders. Each tender's own Bid Data Sheet can add to or change this list, and that always wins: read it first. Quotation (RFQ) and micro procurements ask for less.</p></section>
<section class="panel" id="planner"><span class="kicker">Tool 2</span><h2>Deadline planner</h2><p>Enter the bid deadline and get a plan worked back from it, plus the date your bid security must stay valid until.</p>
<div class="form">${'<label>Tender name (optional)<input id="pl-title" placeholder="e.g. Supply of desks, Pakwach DLG"></label><label>Bid deadline<input type="date" id="pl-deadline"></label><label>Bid validity (days, from the Bid Data Sheet)<input type="number" id="pl-validity" min="0" max="365" placeholder="e.g. 120"></label>'}</div>
<div id="pl-out"></div><p class="actions noprint"><button class="cta" id="pl-ics" type="button" hidden>Add to my calendar (.ics)</button></p>
<p class="notice">The lead times are BidRadar's suggestions, in working days (weekends skipped; public holidays are not). The bid security date follows the PPDA Bid Data Sheet: 28 days after the bid validity date.</p></section>
<section class="panel noprint"><h2>More help</h2><div class="links"><a href="/${UPCOMING_INDEX}">Upcoming tenders in Uganda</a><a href="/${UGANDA_LANDING_PATH}">Uganda tenders today</a><a href="/alerts.html">Alerts for your business</a><a href="/bid-desk.html">Bid Desk: we check or prepare your bid</a></div></section>
<script>${toolkitScript().replace(/<\/script/gi, '<\\/script')}</script>`,
  },
}));
const offerPaths = ['toolkit/index.html', 'bid-desk.html', 'alerts.html'];

const sitemapPaths = ['index.html', 'for-you.html', ...ugandaPaths, ...offerPaths, ...leadPaths, ...landingPaths, ...tenderPaths, ...districtPaths, ...upcomingPaths];
write('sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${sitemapPaths.map((relative) => `  <url><loc>${BASE}/${escapeHtml(relative)}</loc></url>`).join('\n')}\n</urlset>\n`);
write('robots.txt', `User-agent: *\nAllow: /\nSitemap: ${BASE}/sitemap.xml\n`);
console.log(`SEO pages: ${leadPaths.length} live leads, ${landingPaths.length} landing pages, ${tenderPaths.length} tender category pages, ${districtTotals.length} district pages, ${upcomingPaths.length} upcoming-tender pages, ${sitemapPaths.length} sitemap URLs`);
