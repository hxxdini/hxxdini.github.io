// "<Country> tenders today" landing pages (/uganda-tenders.html,
// /kenya-tenders.html, /tanzania-tenders.html), aimed at the search
// "<country> tenders today". Pure grouping so it can be tested without the DB:
// tenders first seen in the last 24 hours, tenders closing in the next 7 days,
// and category / buyer / district links that only point at pages seo.js writes.
import { tenderCategoryLabel } from './normalize.js';
import { buyerCountryGroups, buyerPageSlug, BUYER_PAGE_TITLES } from './buyer-type.js';
import { slug, tenderCategoryGroups, tenderCategoryPath } from './browse-links.js';

// Countries with a "tenders today" page, in link order. Uganda first (home
// market), then the two biggest tender volumes.
export const LANDING_COUNTRIES = ['Uganda', 'Kenya', 'Tanzania', 'Rwanda', 'Ethiopia'];
export function countryLandingPath(country) {
  return `${slug(country)}-tenders.html`;
}
export const UGANDA_LANDING_PATH = countryLandingPath('Uganda');
const DAY_MS = 86400000;

function addDays(isoDate, days) {
  return new Date(Date.parse(`${isoDate}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
}

// rows: open leads (type, title, summary, countries, deadline, first_seen, ...);
// countriesOf(row) -> canonical country names; now: Date of the build.
// Districts are only filled where rows carry a district (Uganda today).
export function countryLanding(rows, countriesOf, { country, now = new Date(), newWindowH = 24, closingDays = 7, limit = 40 } = {}) {
  if (!country) throw new Error('countryLanding: country is required');
  const COUNTRY = country;
  const today = now.toISOString().slice(0, 10);
  const weekEnd = addDays(today, closingDays);
  const since = now.getTime() - newWindowH * 3600000;
  const tenders = rows.filter((row) => row.type === 'tender' && countriesOf(row).includes(COUNTRY));
  const firstSeen = (row) => Date.parse(row.first_seen ?? '') || 0;
  const byDeadline = (a, b) => String(a.deadline ?? '9999').localeCompare(String(b.deadline ?? '9999')) || a.title.localeCompare(b.title);

  const fresh = tenders.filter((row) => firstSeen(row) >= since)
    .sort((a, b) => firstSeen(b) - firstSeen(a) || byDeadline(a, b));
  const closing = tenders.filter((row) => row.deadline && row.deadline >= today && row.deadline <= weekEnd).sort(byDeadline);

  const categories = [];
  for (const [key, group] of tenderCategoryGroups(tenders, countriesOf)) {
    const [category, country] = key.split('|');
    if (country !== COUNTRY) continue;
    categories.push({ key: category, href: tenderCategoryPath(category, COUNTRY), label: tenderCategoryLabel(category), count: group.length });
  }
  categories.sort((a, b) => (a.key === 'other') - (b.key === 'other') || b.count - a.count || a.label.localeCompare(b.label));

  const buyers = buyerCountryGroups(tenders, countriesOf)
    .filter((g) => g.country === COUNTRY)
    .map((g) => ({ href: buyerPageSlug(g.key, slug(COUNTRY)), label: BUYER_PAGE_TITLES[g.key] ?? g.key, count: g.rows.length }));

  const districts = new Map();
  for (const row of tenders) if (row.district) districts.set(row.district, (districts.get(row.district) ?? 0) + 1);

  return {
    country: COUNTRY,
    path: countryLandingPath(COUNTRY),
    total: tenders.length,
    today,
    weekEnd,
    newCount: fresh.length,
    closingCount: closing.length,
    fresh: fresh.slice(0, limit),
    closing: closing.slice(0, limit),
    categories,
    buyers,
    districts: [...districts].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)),
  };
}

export function ugandaLanding(rows, countriesOf, options = {}) {
  return countryLanding(rows, countriesOf, { ...options, country: 'Uganda' });
}

// "<Country> tenders today" links for one tender lead page: one per country
// the tender is in, only for countries whose landing page gets written
// (written: Set of country names), in LANDING_COUNTRIES order.
export function landingLinksForRow(row, countriesOf, written) {
  if (row.type !== 'tender') return [];
  const mine = new Set(countriesOf(row));
  return LANDING_COUNTRIES.filter((c) => mine.has(c) && written.has(c))
    .map((c) => ({ path: countryLandingPath(c), title: `${c} tenders today` }));
}
