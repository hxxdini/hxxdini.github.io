import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseAfdbList, openEaNotices, toAfdbRecord, titleCountry, isCallNotice } from '../src/sources/afdb.js';
import { buyerType } from '../src/buyer-type.js';

const fixture = (name) => readFileSync(new URL(`./fixtures/afdb-${name}.html`, import.meta.url), 'utf8');

// Fixtures: live country-filtered list pages on 2026-12-15 (18 notices each,
// trimmed to the view). Ethiopia's list carries a South Sudan EOI; Somalia's
// has an EOI with no country in its title.
const pages = [
  ['Tanzania', 'tanzania'], ['Ethiopia', 'ethiopia'], ['Somalia', 'somalia'], ['Burundi', 'burundi'],
].map(([listCountry, f]) => ({ listCountry, rows: parseAfdbList(fixture(f)) }));

for (const { rows } of pages) {
  assert.equal(rows.length, 18);
  for (const r of rows) {
    assert.match(r.url, /^https:\/\/www\.afdb\.org\/en\/documents\/[^"\s]+$/);
    assert.match(r.posted, /^\d{4}-\d{2}-\d{2}$/);
    assert.ok(r.title.length > 10);
  }
}

// Notice types: calls kept, plans/awards/general notices skipped.
assert.ok(isCallNotice('EOI - Tanzania - Construction Supervision of X'));
assert.ok(isCallNotice('SPN - Rwanda - Construction of BUSOGWE Water Supply System - RSWSSP'));
assert.ok(isCallNotice("AMI - RDC - Consultant individuel pour l'évaluation"));
assert.ok(isCallNotice('AOI - Burundi - Fourniture, installation'));
assert.ok(!isCallNotice('GPN - Ethiopia - Scaling-Up Investment'));
assert.ok(!isCallNotice('PPM - Kenya - Transmission Network Improvement Project'));
assert.ok(!isCallNotice('Contract Awards - Zimbabwe - Recruitment of Assistant Programme Manager'));
assert.ok(!isCallNotice('Attribution de marchés - RDC - Travaux'));
assert.ok(!isCallNotice('Beneficial Ownership Forms - RDC - Opérationnalisation'));

// Country from the title segment.
assert.equal(titleCountry('EOI - South Sudan - Consulting services'), 'South Sudan');
assert.equal(titleCountry('AMI - RDC - Réalisation des études'), 'DR Congo');
assert.equal(titleCountry('AOI - Multinational - Acquisition des stations'), null);
assert.equal(titleCountry('EOI - Environmental social Safeguards Specialist - HAREACT energy Project'), null);
assert.equal(titleCountry('Contract Awards - Angola - Provision of Legal Services'), 'non-ea');
assert.equal(titleCountry('AMI - Cameroun - Recrutement'), 'non-ea');

// 2026-12-15: call notices published in the last 21 days.
const open = openEaNotices(pages, '2026-12-15');
assert.equal(open.length, 12);
for (const r of open) assert.ok(r.posted >= '2026-11-24');
const byCountry = {};
for (const r of open) for (const c of r.countries) byCountry[c] = (byCountry[c] ?? 0) + 1;
assert.deepEqual(byCountry, { Tanzania: 8, 'South Sudan': 1, Somalia: 1, Burundi: 2 });

// The Busunzu EOI is uploaded twice (two slugs): one record.
assert.equal(open.filter((r) => /Busunzu/.test(r.title)).length, 1);
// The South Sudan EOI from the Ethiopia list is South Sudan, not Ethiopia.
const ss = open.find((r) => /corridor assessment/.test(r.title));
assert.deepEqual(ss.countries, ['South Sudan']);
// GPN/PPM on the Ethiopia list are skipped; Ethiopia's own EOIs are older than 21 days.
assert.ok(!open.some((r) => r.countries.includes('Ethiopia')));

// No country in the title: the list's country filter decides.
const noPlace = openEaNotices([{ listCountry: 'Somalia', rows: [{ posted: '2026-12-10', url: 'https://www.afdb.org/en/documents/x', title: 'EOI - Environmental social Safeguards Specialist - HAREACT energy Project' }] }], '2026-12-15');
assert.deepEqual(noPlace[0].countries, ['Somalia']);
// Multinational listed under two EA countries keeps both.
const multi = openEaNotices([
  { listCountry: 'Uganda', rows: [{ posted: '2026-12-10', url: 'https://www.afdb.org/en/documents/m', title: 'EOI - Multinational - Lake Victoria study' }] },
  { listCountry: 'Kenya', rows: [{ posted: '2026-12-10', url: 'https://www.afdb.org/en/documents/m', title: 'EOI - Multinational - Lake Victoria study' }] },
], '2026-12-15');
assert.deepEqual(multi[0].countries, ['Kenya', 'Uganda']);
// Non-EA title country drops even if the list is an EA country; stale notices drop.
assert.equal(openEaNotices([{ listCountry: 'Kenya', rows: [{ posted: '2026-12-10', url: 'u', title: 'EOI - Zambia - Study' }] }], '2026-12-15').length, 0);
assert.equal(openEaNotices(pages, '2027-01-20').length, 0);

const rec = toAfdbRecord(open[0]);
assert.equal(rec.source, 'AfDB (African Development Bank) procurement notices');
assert.equal(rec.type, 'tender');
assert.equal(rec.deadline, null); // the deadline is only in the PDF; never guessed
assert.deepEqual(rec.countries, ['Tanzania']);
assert.ok(rec.ea_relevant);
assert.deepEqual(buyerType(rec), { key: 'government', label: 'Government (AfDB-financed)' });

assert.throws(() => parseAfdbList('<html></html>'), /layout changed/);
console.log('afdb tests passed');
