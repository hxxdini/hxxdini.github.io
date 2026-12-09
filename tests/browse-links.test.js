import assert from 'node:assert/strict';
import { slug, tenderCategoryGroups, tenderCategoryPath, homeBrowseLinks } from '../src/browse-links.js';
import { detectTenderCategory } from '../src/normalize.js';
import { buyerPageSlug } from '../src/buyer-type.js';

assert.equal(slug('DR Congo'), 'dr-congo');
assert.equal(slug('Côte d’Ivoire'), 'cote-d-ivoire');
assert.equal(tenderCategoryPath('construction', 'South Sudan'), 'tenders/construction-south-sudan.html');

const countriesOf = (r) => r.countries;
let n = 0;
const tender = (title, countries, extra = {}) => ({ id: `t${n++}`, type: 'tender', title, summary: '', countries, source: 'Uganda eGP (PPDA)', funder: '', ...extra });
const build = 'Construction of a two-classroom block';
const ict = 'Supply and installation of computers and network equipment';
const misc = 'Expression of interest';
const ngo = { source: 'Tenderyetu', funder: 'Norwegian Refugee Council' };
const rows = [
  tender(build, ['Uganda']), tender(build, ['Uganda']), tender(build, ['Uganda', 'Kenya']),
  tender(ict, ['Uganda']),
  tender(misc, ['Uganda']),
  tender(build, ['Kenya'], ngo), tender(build, ['Kenya'], ngo), tender(ict, ['Kenya'], ngo),
  tender(build, ['Africa']),
  { id: 'g1', type: 'grant', title: build, summary: '', countries: ['Rwanda'], source: 'fundsforNGOs', funder: '' },
];
const buildCat = detectTenderCategory(build, '');
const ictCat = detectTenderCategory(ict, '');
assert.notEqual(buildCat, 'other');
assert.notEqual(ictCat, 'other');
assert.equal(detectTenderCategory(misc, ''), 'other');

// Groups: tenders only, 'Africa' dropped, one row can sit in two countries.
const groups = tenderCategoryGroups(rows, countriesOf);
assert.equal(groups.get(`${buildCat}|Uganda`).length, 3);
assert.equal(groups.get(`${buildCat}|Kenya`).length, 3);
assert.ok(![...groups.keys()].some((k) => k.endsWith('|Africa') || k.endsWith('|Rwanda')));

const links = homeBrowseLinks(rows, countriesOf);
// Countries ordered by open tenders (Uganda 5, Kenya 4); no grant-only Rwanda, no Africa.
assert.deepEqual(links.map((c) => [c.country, c.total]), [['Uganda', 5], ['Kenya', 4]]);
const ug = links[0];
// Biggest category first, 'other' left out, hrefs are the pages seo.js writes.
assert.deepEqual(ug.categories.map((c) => [c.href, c.count]), [
  [tenderCategoryPath(buildCat, 'Uganda'), 3],
  [tenderCategoryPath(ictCat, 'Uganda'), 1],
]);
// Buyer pages only where buyerCountryGroups writes one (at least 3 open).
assert.deepEqual(ug.buyers.map((b) => [b.href, b.label, b.count]), [[buyerPageSlug('government', 'uganda'), 'Government tenders', 5]]);
const ke = links[1];
assert.deepEqual(ke.buyers.map((b) => [b.href, b.label, b.count]), [[buyerPageSlug('ngo', 'kenya'), 'NGO tenders', 3]]);

// Pinned countries come first whatever their size (Uganda by default).
assert.deepEqual(homeBrowseLinks(rows, countriesOf, { pin: ['Kenya'] }).map((c) => c.country), ['Kenya', 'Uganda']);
const kenyaHeavy = [...rows, tender(build, ['Kenya']), tender(build, ['Kenya']), tender(build, ['Kenya'])];
assert.deepEqual(homeBrowseLinks(kenyaHeavy, countriesOf).map((c) => c.country), ['Uganda', 'Kenya']);
assert.deepEqual(homeBrowseLinks(kenyaHeavy, countriesOf, { pin: [] }).map((c) => c.country), ['Kenya', 'Uganda']);

// Limits.
const one = homeBrowseLinks(rows, countriesOf, { countries: 1, categories: 1 });
assert.equal(one.length, 1);
assert.equal(one[0].categories.length, 1);
assert.deepEqual(homeBrowseLinks([], countriesOf), []);

console.log('browse-links tests passed');
