import assert from 'node:assert/strict';
import { ugandaLanding, UGANDA_LANDING_PATH } from '../src/uganda-landing.js';
import { detectTenderCategory } from '../src/normalize.js';
import { tenderCategoryPath } from '../src/browse-links.js';
import { buyerPageSlug } from '../src/buyer-type.js';

const now = new Date('2026-12-24T12:00:00Z');
const countriesOf = (r) => r.countries;
let n = 0;
const tender = (title, extra = {}) => ({ id: `t${n++}`, type: 'tender', title, summary: '', countries: ['Uganda'], source: 'Uganda eGP (PPDA)', funder: '',
  first_seen: '2026-12-10T08:00:00.000Z', deadline: '2027-01-20', ...extra });
const build = 'Construction of a two-classroom block';
const ict = 'Supply and installation of computers and network equipment';
const misc = 'Expression of interest';

const rows = [
  tender(build, { title: 'Construction of a two-classroom block A', first_seen: '2026-12-24T09:00:00.000Z', deadline: '2026-12-28', district: 'Arua' }), // new + closing
  tender(build, { title: 'Construction of a two-classroom block B', first_seen: '2026-12-23T13:00:00.000Z' }), // new (23h ago)
  tender(build, { title: 'Construction of a two-classroom block C', first_seen: '2026-12-23T11:00:00.000Z', district: 'Arua' }), // 25h ago: not new
  tender(ict, { deadline: '2026-12-31' }), // closing on day 7
  tender(ict, { deadline: '2027-01-01', district: 'Gulu' }), // day 8: not closing
  tender(misc, { deadline: '2026-12-24' }), // closes today: still closing
  tender(misc, { deadline: null }), // no deadline: never "closing"
  tender(build, { countries: ['Kenya'], first_seen: '2026-12-24T10:00:00.000Z', deadline: '2026-12-26' }), // other country
  { id: 'g1', type: 'grant', title: build, summary: '', countries: ['Uganda'], source: 'fundsforNGOs', funder: '', first_seen: '2026-12-24T10:00:00.000Z', deadline: '2026-12-26' }, // not a tender
];

const page = ugandaLanding(rows, countriesOf, { now });
assert.equal(UGANDA_LANDING_PATH, 'uganda-tenders.html');
assert.equal(page.total, 7, 'Uganda tenders only');
assert.equal(page.today, '2026-12-24');
assert.equal(page.weekEnd, '2026-12-31');
// New in the last 24h, newest first.
assert.deepEqual(page.fresh.map((r) => r.title), ['Construction of a two-classroom block A', 'Construction of a two-classroom block B']);
assert.equal(page.newCount, 2);
// Closing within 7 days (today inclusive), soonest first; no-deadline rows excluded.
assert.deepEqual(page.closing.map((r) => r.deadline), ['2026-12-24', '2026-12-28', '2026-12-31']);
// Categories: Uganda only, 'other' last, each href is the category × country page.
const buildCat = detectTenderCategory(build, '');
const ictCat = detectTenderCategory(ict, '');
assert.deepEqual(page.categories.map((c) => [c.key, c.count]), [[buildCat, 3], [ictCat, 2], ['other', 2]]);
assert.equal(page.categories[0].href, tenderCategoryPath(buildCat, 'Uganda'));
// Buyer pages: eGP rows are government; 7 >= page minimum.
assert.deepEqual(page.buyers.map((b) => [b.href, b.count]), [[buyerPageSlug('government', 'uganda'), 7]]);
// Districts by open count.
assert.deepEqual(page.districts, [{ name: 'Arua', count: 2 }, { name: 'Gulu', count: 1 }]);
// limit caps the lists but not the counts.
const capped = ugandaLanding(rows, countriesOf, { now, limit: 1 });
assert.equal(capped.closing.length, 1);
assert.equal(capped.closingCount, 3);
// Empty input: no crash, empty sections.
const empty = ugandaLanding([], countriesOf, { now });
assert.equal(empty.total, 0);
assert.deepEqual([empty.fresh, empty.closing, empty.categories, empty.buyers], [[], [], [], []]);
console.log('uganda-landing: ok');
