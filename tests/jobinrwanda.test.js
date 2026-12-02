import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseJirTenders, parseJirConsultancies, parseJirDate, nextPageUrl } from '../src/sources/jobinrwanda.js';
import { buyerType } from '../src/buyer-type.js';

assert.equal(parseJirDate('14-12-2026'), '2026-12-14');
assert.equal(parseJirDate('4-1-2027'), '2027-01-04');
assert.equal(parseJirDate('31-13-2026'), null);
assert.equal(parseJirDate(''), null);

// Fixture: live /jobs/tender page 2026-11-30, 98 tender teasers, all Rwanda,
// deadlines 2026-11-30 to 2026-12-23, no pager.
const html = readFileSync(new URL('./fixtures/jobinrwanda-tenders.html', import.meta.url), 'utf8');
const recs = parseJirTenders(html, '2026-11-30');
assert.equal(recs.length, 98);
for (const r of recs) {
  assert.equal(r.type, 'tender');
  assert.equal(r.source, 'Job in Rwanda tenders');
  assert.deepEqual(r.countries, ['Rwanda']);
  assert.match(r.url, /^https:\/\/www\.jobinrwanda\.com\/job\/[a-z0-9-]+$/);
  assert.match(r.deadline, /^\d{4}-\d{2}-\d{2}$/);
  assert.ok(r.funder, 'every teaser names its buyer');
  assert.ok(!/&#0?39;|&amp;/.test(r.title + r.funder));
}
assert.equal(new Set(recs.map((r) => r.id)).size, 98);

const academy = recs.find((r) => /African Conservation Academy/.test(r.title));
assert.equal(academy.deadline, '2026-12-14');
assert.equal(academy.funder, 'African Conservation Academy');
assert.equal(academy.raw.published, '2026-11-13');
assert.equal(academy.raw.place, 'Kigali');

const sos = recs.find((r) => /Water Tanks for SOS/.test(r.title));
assert.equal(sos.funder, "SOS Children's Villages Rwanda");
assert.equal(sos.deadline, '2026-12-04');

// GIZ is a donor by name rule.
const giz = recs.find((r) => r.funder === 'GIZ Rwanda');
assert.ok(giz);
assert.equal(buyerType(giz)?.key, 'donor');

// Expired notices are dropped (3 close on 2026-11-30).
assert.equal(parseJirTenders(html, '2026-12-01').length, 95);
assert.equal(nextPageUrl(html), null);
assert.equal(
  nextPageUrl('<a href="?page=1" title="Go to next page" rel="next">'),
  'https://www.jobinrwanda.com/jobs/tender?page=1',
);

// Missing list = layout change, not a silent zero.
assert.throws(() => parseJirTenders('<html><body>nothing</body></html>'), /layout changed/);

// Consultancy tab fixture: live /jobs/consultancy 2026-12-02, 10 NGO/donor
// consultancy calls, deadlines 2026-12-04 to 2026-12-19, no pager.
const cons = readFileSync(new URL('./fixtures/jobinrwanda-consultancy.html', import.meta.url), 'utf8');
const calls = parseJirConsultancies(cons, '2026-12-02');
assert.equal(calls.length, 10);
for (const r of calls) {
  assert.equal(r.type, 'tender');
  assert.equal(r.source, 'Job in Rwanda consultancies');
  assert.equal(r.raw.tab, 'consultancy');
  assert.deepEqual(r.countries, ['Rwanda']);
  assert.match(r.url, /^https:\/\/www\.jobinrwanda\.com\/job\/[a-z0-9-]+$/);
  assert.ok(r.funder);
  assert.match(r.summary, /^Consultancy call by /);
}
const stc = calls.find((r) => r.funder === 'Save the Children');
assert.equal(stc.deadline, '2026-12-18');
const care = calls.find((r) => r.funder === 'CARE International Rwanda');
assert.equal(care.deadline, '2026-12-04');
// Expired ones drop (CARE closes 12-04, Expertise France 12-05).
assert.equal(parseJirConsultancies(cons, '2026-12-05').length, 9);
assert.equal(parseJirConsultancies(cons, '2026-12-06').length, 8);
// Tabs don't leak into each other: tenders page has no consultancy badges and vice versa.
assert.equal(parseJirTenders(cons, '2026-12-02').length, 0);
assert.equal(parseJirConsultancies(html, '2026-11-30').length, 0);
assert.equal(
  nextPageUrl('<a href="?page=1" rel="next">', 'https://www.jobinrwanda.com/jobs/consultancy'),
  'https://www.jobinrwanda.com/jobs/consultancy?page=1',
);

console.log('jobinrwanda tests passed');
