// Shared grouping for the tender landing pages, so the pages seo.js writes and
// the crawlable links on the home page (site.js) can never disagree on slugs or
// counts. site.js runs before seo.js in the workflow, so the home page can't
// read the generated files; both compute from the same rows instead.
import { detectTenderCategory, tenderCategoryLabel } from './normalize.js';
import { buyerCountryGroups, buyerPageSlug, BUYER_PAGE_TITLES } from './buyer-type.js';

export function slug(value) {
  return String(value).toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

export function tenderCategoryPath(category, country) {
  return `tenders/${slug(category)}-${slug(country)}.html`;
}

// rows: open leads (need type, title, summary, countries); countriesOf(row) ->
// canonical country names. Returns Map('category|country' -> rows), tenders only.
export function tenderCategoryGroups(rows, countriesOf) {
  const groups = new Map();
  for (const row of rows) {
    if (row.type !== 'tender') continue;
    const category = detectTenderCategory(row.title, row.summary);
    for (const country of new Set(countriesOf(row))) {
      if (!country || country === 'Africa') continue;
      const key = `${category}|${country}`;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(row);
    }
  }
  return groups;
}

// Home-page "Browse open tenders" links: pinned countries first (Uganda is the
// home market even when Kenya has more), then the countries with the most open
// tenders, each with its biggest categories ('other' left out) and every buyer
// page that exists for it. Every href is a page seo.js writes.
export function homeBrowseLinks(rows, countriesOf, { countries = 6, categories = 5, pin = ['Uganda'] } = {}) {
  const byCountry = new Map();
  const entry = (country) => {
    if (!byCountry.has(country)) byCountry.set(country, { country, total: 0, categories: [], buyers: [] });
    return byCountry.get(country);
  };
  for (const row of rows) {
    if (row.type !== 'tender') continue;
    for (const country of new Set(countriesOf(row))) {
      if (country && country !== 'Africa') entry(country).total += 1;
    }
  }
  for (const [key, group] of tenderCategoryGroups(rows, countriesOf)) {
    const [category, country] = key.split('|');
    if (category === 'other') continue;
    entry(country).categories.push({ href: tenderCategoryPath(category, country), label: tenderCategoryLabel(category), count: group.length });
  }
  for (const group of buyerCountryGroups(rows, countriesOf)) {
    entry(group.country).buyers.push({ href: buyerPageSlug(group.key, slug(group.country)), label: BUYER_PAGE_TITLES[group.key] ?? group.key, count: group.rows.length });
  }
  const rank = (c) => (pin.includes(c.country) ? pin.indexOf(c.country) : pin.length);
  return [...byCountry.values()]
    .filter((c) => c.categories.length || c.buyers.length)
    .sort((a, b) => rank(a) - rank(b) || b.total - a.total || a.country.localeCompare(b.country))
    .slice(0, countries)
    .map((c) => ({
      country: c.country,
      total: c.total,
      categories: c.categories.sort((a, b) => b.count - a.count || a.label.localeCompare(b.label)).slice(0, categories),
      buyers: c.buyers,
    }));
}
