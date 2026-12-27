// Weekly newsletter draft (Substack): `npm run newsletter` writes
// out/newsletter-YYYY-MM-DD.md, ready to paste. Sections:
//   1. Top grants: open grant/funding calls for East Africa, newest first.
//   2. Uganda and Kenya tender highlights: tenders first seen this week,
//      grouped by category, each group linking to its category × country page.
//   3. Closing soon: tenders and grants closing in the next 7 days (but not in
//      the next 2, too late to act on).
// Pure builder (buildNewsletter) so it can be tested without the DB. Every
// link points at a page seo.js writes: lead pages for live rows, category
// pages only for category × country groups that exist, the country
// "tenders today" pages, and the approved Bid Desk page.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { canonicalCountries, detectTenderCategory, tenderCategoryLabel } from './normalize.js';
import { tenderCategoryGroups, tenderCategoryPath } from './browse-links.js';
import { countryLandingPath, LANDING_COUNTRIES } from './uganda-landing.js';
import { CONTACT } from './config.js';

export const BASE = 'https://hxxdini.github.io';
export const HIGHLIGHT_COUNTRIES = ['Uganda', 'Kenya'];
// Closing-soon round-robin order: home market first.
const COUNTRY_ORDER = ['Uganda', 'Kenya', 'Tanzania', 'Rwanda', 'South Sudan', 'Ethiopia', 'Somalia', 'Burundi', 'DR Congo'];
const UNVERIFIED = 'Web Radar (unverified lead)';
const GRANT_TYPES = new Set(['grant']);
const DAY_MS = 86400000;

function addDays(isoDate, days) {
  return new Date(Date.parse(`${isoDate}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
}

export function shortDate(iso) {
  if (!iso) return 'no deadline listed';
  const d = new Date(`${iso}T00:00:00Z`);
  return `${d.getUTCDate()} ${d.toLocaleString('en-GB', { month: 'short', timeZone: 'UTC' })} ${d.getUTCFullYear()}`;
}

// Markdown-safe link text: no brackets or line breaks inside [ ].
function linkText(title, max = 140) {
  const t = String(title ?? '').replace(/[\[\]]/g, '').replace(/\s+/g, ' ').trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
}

function leadLink(row) {
  if (!/^[a-zA-Z0-9_-]+$/.test(row.id)) throw new Error(`Unsafe lead ID: ${row.id}`);
  return `[${linkText(row.title)}](${BASE}/lead/${row.id}.html)`;
}

const defaultCountriesOf = (row) => canonicalCountries(Array.isArray(row.countries) ? row.countries : JSON.parse(row.countries ?? '[]'));

// rows: open EA leads (id, title, summary, funder, source, type, deadline,
// countries, first_seen). Returns { date, markdown, stats } or null when there
// is nothing worth sending.
export function buildNewsletter(rows, { now = new Date(), countriesOf = defaultCountriesOf, grants = 10, perCategory = 3, categoriesPerCountry = 5, closing = 12 } = {}) {
  const today = now.toISOString().slice(0, 10);
  const weekAgo = now.getTime() - 7 * DAY_MS;
  const actFrom = addDays(today, 2);
  const weekEnd = addDays(today, 7);
  const firstSeen = (row) => Date.parse(row.first_seen ?? '') || 0;
  const byDeadline = (a, b) => String(a.deadline ?? '9999').localeCompare(String(b.deadline ?? '9999')) || a.title.localeCompare(b.title);

  // Open and still actionable; unverified Web Radar leads never go out by email.
  const live = rows.filter((row) => row.source !== UNVERIFIED && (!row.deadline || row.deadline >= actFrom));
  const countryList = (row) => countriesOf(row).filter((c) => c && c !== 'Africa');

  // Country-specific calls first (pan-African calls carry no EA country), newest first.
  const grantRows = live.filter((row) => GRANT_TYPES.has(row.type))
    .sort((a, b) => (countryList(a).length ? 0 : 1) - (countryList(b).length ? 0 : 1) || firstSeen(b) - firstSeen(a) || byDeadline(a, b));
  const tenders = live.filter((row) => row.type === 'tender');
  const newTenders = tenders.filter((row) => firstSeen(row) >= weekAgo);
  const groups = tenderCategoryGroups(rows.filter((row) => row.source !== UNVERIFIED), countriesOf);

  const highlights = [];
  for (const country of HIGHLIGHT_COUNTRIES) {
    const fresh = newTenders.filter((row) => countryList(row).includes(country));
    const byCat = new Map();
    for (const row of fresh) {
      const cat = detectTenderCategory(row.title, row.summary);
      if (!byCat.has(cat)) byCat.set(cat, []);
      byCat.get(cat).push(row);
    }
    const cats = [...byCat].filter(([cat]) => cat !== 'other')
      .sort((a, b) => b[1].length - a[1].length || tenderCategoryLabel(a[0]).localeCompare(tenderCategoryLabel(b[0])))
      .slice(0, categoriesPerCountry)
      .map(([cat, list]) => ({
        key: cat,
        label: tenderCategoryLabel(cat),
        count: list.length,
        href: groups.has(`${cat}|${country}`) ? `${BASE}/${tenderCategoryPath(cat, country)}` : null,
        // A weekly reader needs time to bid: tenders with at least a week left first.
        rows: list.sort((a, b) => (a.deadline && a.deadline < weekEnd) - (b.deadline && b.deadline < weekEnd) || byDeadline(a, b)).slice(0, perCategory),
      }));
    highlights.push({ country, newCount: fresh.length, categories: cats });
  }

  // Closing soon: grants first, then one tender per country in turn (Uganda
  // first), so a single big source can't fill the section. Shown by deadline.
  const closingAll = live.filter((row) => row.deadline && row.deadline <= weekEnd && countryList(row).length).sort(byDeadline);
  const picked = closingAll.filter((row) => row.type === 'grant').slice(0, closing);
  const queues = COUNTRY_ORDER.map((c) => closingAll.filter((row) => row.type !== 'grant' && countryList(row)[0] === c));
  for (let i = 0; picked.length < closing && queues.some((q) => i < q.length); i++) {
    for (const q of queues) if (q[i] && picked.length < closing) picked.push(q[i]);
  }
  const closingRows = picked.sort(byDeadline);

  const stats = {
    openTenders: tenders.length,
    openGrants: grantRows.length,
    newTenders: newTenders.length,
    newGrants: grantRows.filter((row) => firstSeen(row) >= weekAgo).length,
  };
  if (!stats.openTenders && !stats.openGrants) return null;

  const fmt = (n) => n.toLocaleString('en-US');
  const where = (row) => countryList(row).slice(0, 3).join(', ') || 'East Africa';
  const lines = [
    `# BidRadar weekly: East Africa tenders and grants, ${shortDate(today)}`,
    '',
    `This week BidRadar found **${fmt(stats.newTenders)} new tenders** and **${fmt(stats.newGrants)} new grant calls**. Right now **${fmt(stats.openTenders)} tenders** and **${fmt(stats.openGrants)} grants** are open across East Africa. Everything below links to the full notice on ${BASE.replace('https://', '')}.`,
    '',
  ];

  if (grantRows.length) {
    lines.push('## Grants and funding calls', '');
    for (const row of grantRows.slice(0, grants)) {
      lines.push(`- ${leadLink(row)}. ${row.funder ? `${linkText(row.funder, 80)} · ` : ''}${where(row)} · closes ${shortDate(row.deadline)}`);
    }
    lines.push('', `[All open grants](${BASE}/funding/index.html)`, '');
  }

  for (const h of highlights) {
    if (!h.newCount) continue;
    lines.push(`## ${h.country}: ${fmt(h.newCount)} new tenders this week`, '');
    for (const cat of h.categories) {
      lines.push(`**${cat.label}** (${fmt(cat.count)} new)${cat.href ? ` · [see all](${cat.href})` : ''}`, '');
      for (const row of cat.rows) lines.push(`- ${leadLink(row)}. Closes ${shortDate(row.deadline)}`);
      lines.push('');
    }
    if (LANDING_COUNTRIES.includes(h.country)) lines.push(`[${h.country} tenders today](${BASE}/${countryLandingPath(h.country)}): new in the last 24 hours and closing this week.`, '');
  }

  if (closingRows.length) {
    lines.push(`## Closing soon (by ${shortDate(weekEnd)})`, '');
    for (const row of closingRows) lines.push(`- ${leadLink(row)}. ${row.type === 'grant' ? 'Grant' : 'Tender'} · ${where(row)} · closes ${shortDate(row.deadline)}`);
    lines.push('');
  }

  lines.push('---', '',
    `**Want help winning one of these?** BidRadar's Bid Desk prepares tender bids and grant proposals: eligibility check, compliance checklist, technical proposal and budget. [How it works](${BASE}/bid-desk.html) · WhatsApp ${CONTACT.phoneDisplay}.`,
    '',
    `Daily alerts on Telegram: [t.me/${CONTACT.telegramChannel}](https://t.me/${CONTACT.telegramChannel}). Search every open tender: [${BASE.replace('https://', '')}](${BASE}/).`,
    '',
    '_Listings are collected automatically from public sources. Always check the official notice before you bid._',
    '');

  return { date: today, markdown: lines.join('\n'), stats };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const { openDb } = await import('./db.js');
  const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const db = openDb();
  const today = new Date().toISOString().slice(0, 10);
  const rows = db.prepare(`SELECT id, title, summary, funder, source, type, deadline, countries, first_seen FROM opportunities
    WHERE ea_relevant = 1 AND (deadline >= ? OR (deadline IS NULL AND first_seen >= datetime('now', '-14 days')))`).all(today);
  db.close();
  const issue = buildNewsletter(rows);
  if (!issue) { console.log('Newsletter: nothing open.'); process.exit(0); }
  const file = path.join(process.env.NEWSLETTER_DIR || path.join(ROOT, 'out'), `newsletter-${issue.date}.md`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, issue.markdown);
  console.log(`Newsletter: ${file} (${issue.stats.newTenders} new tenders, ${issue.stats.newGrants} new grants, ${issue.markdown.length} chars)`);
}
