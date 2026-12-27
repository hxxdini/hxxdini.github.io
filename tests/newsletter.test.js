import assert from 'node:assert/strict';
import { buildNewsletter, BASE, shortDate } from '../src/newsletter.js';
import { detectTenderCategory } from '../src/normalize.js';
import { tenderCategoryPath } from '../src/browse-links.js';

const now = new Date('2026-12-28T06:00:00Z');
const countriesOf = (r) => r.countries;
let n = 0;
const row = (type, title, extra = {}) => ({ id: `r${n++}`, type, title, summary: '', funder: '', source: 'Test', countries: ['Uganda'],
  first_seen: '2026-12-27T08:00:00.000Z', deadline: '2027-01-20', ...extra });
const build = 'Construction of a two-classroom block';
const ict = 'Supply and installation of computers and network equipment';

const rows = [
  row('tender', `${build} A`, { deadline: '2027-01-02' }), // new, closes within the week
  row('tender', `${build} B`, { deadline: '2027-01-15' }), // new, a week+ left
  row('tender', `${build} C`, { deadline: '2027-01-10' }),
  row('tender', `${build} D`, { deadline: '2027-01-12' }),
  row('tender', `${build} old`, { first_seen: '2026-12-01T08:00:00.000Z' }), // open, not new this week
  row('tender', ict, { countries: ['Kenya'], deadline: '2027-01-30' }),
  row('tender', 'Expression of interest', { deadline: '2027-01-30' }), // 'other' category: not highlighted
  row('tender', `${build} too late`, { deadline: '2026-12-29' }), // closes in 1 day: dropped everywhere
  row('tender', `${build} Rwanda`, { countries: ['Rwanda'], deadline: '2026-12-31' }),
  row('tender', `${build} Rwanda 2`, { countries: ['Rwanda'], deadline: '2026-12-30' }),
  row('grant', 'Pan-African call', { countries: ['Africa'], funder: 'EU', first_seen: '2026-12-27T20:00:00.000Z' }),
  row('grant', 'Uganda NGO call [pilot]', { funder: 'UNHCR', deadline: '2027-01-02' }),
  row('grant', 'Unverified call', { source: 'Web Radar (unverified lead)' }),
  row('fellowship', 'A fellowship'),
];

const issue = buildNewsletter(rows, { now, countriesOf });
const md = issue.markdown;
assert.equal(issue.date, '2026-12-28');
assert.deepEqual(issue.stats, { openTenders: 9, openGrants: 2, newTenders: 8, newGrants: 2 });
assert.match(md, /^# BidRadar weekly: East Africa tenders and grants, 28 Dec 2026/);

// Grants: country-specific first, unverified Web Radar never, fellowships not in grants.
const grants = md.slice(md.indexOf('## Grants'), md.indexOf('## Uganda'));
assert.ok(grants.indexOf('Uganda NGO call') < grants.indexOf('Pan-African call'), 'country-specific grant first');
assert.match(grants, /\[Uganda NGO call pilot\]\(https:\/\/hxxdini\.github\.io\/lead\/r\d+\.html\)\. UNHCR · Uganda · closes 2 Jan 2027/, 'brackets stripped from link text');
assert.match(grants, /Pan-African call.*EU · East Africa/);
assert.ok(!md.includes('Unverified call'), 'no unverified leads');
assert.ok(!grants.includes('A fellowship'));

// Uganda highlights: new this week only, 'other' left out, link to the category page, a week+ left first.
const ug = md.slice(md.indexOf('## Uganda'), md.indexOf('## Kenya'));
const cat = detectTenderCategory(build, '');
assert.match(ug, /## Uganda: 5 new tenders this week/);
assert.ok(ug.includes(`(${BASE}/${tenderCategoryPath(cat, 'Uganda')})`));
assert.ok(!ug.includes('Expression of interest'));
assert.ok(!ug.includes(`${build} old`));
const order = ['C', 'D', 'B'].map((s) => ug.indexOf(`${build} ${s}]`));
assert.deepEqual([...order].sort((a, b) => a - b), order, 'a week+ left, soonest first');
assert.ok(!ug.includes(`${build} A]`), 'closing-this-week tender pushed out by perCategory=3');
assert.ok(ug.includes(`(${BASE}/uganda-tenders.html)`));
assert.match(md, /## Kenya: 1 new tenders this week/);

// Closing soon: within 7 days, not within 2; grants first, then one per country (Uganda first); shown by deadline.
const closing = md.slice(md.indexOf('## Closing soon'), md.indexOf('---'));
assert.match(closing, /by 4 Jan 2027/);
assert.ok(!md.includes('too late'));
const small = buildNewsletter(rows, { now, countriesOf, closing: 3 }).markdown;
const smallClosing = small.slice(small.indexOf('## Closing soon'), small.indexOf('---'));
assert.ok(smallClosing.includes('Uganda NGO call'), 'grant kept');
assert.ok(smallClosing.includes(`${build} A]`), 'Uganda first in the round-robin');
assert.ok(smallClosing.includes(`${build} Rwanda 2]`) && !smallClosing.includes(`${build} Rwanda]`), 'one per country, soonest first');

// Footer uses the approved contact and the Bid Desk page.
assert.ok(md.includes(`(${BASE}/bid-desk.html)`));
assert.ok(md.includes('t.me/BidRadar'));

// Nothing open → nothing to send.
assert.equal(buildNewsletter([], { now, countriesOf }), null);
assert.equal(shortDate(null), 'no deadline listed');
assert.throws(() => buildNewsletter([row('tender', build, { id: '../x' })], { now, countriesOf }), /Unsafe lead ID/);

console.log('newsletter tests passed');
