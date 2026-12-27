import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  unppCountries, unppDate, unppPdfUrl, openEastAfricaUnpp, toUnppRecord,
} from '../src/sources/unpp.js';
import { buyerType } from '../src/buyer-type.js';

// Live UN Partner Portal public list (2026-12-27), trimmed to 11 rows (5 EA,
// Republic of Congo, and 5 elsewhere); specializations cut to 3 per row.
const json = JSON.parse(readFileSync(new URL('./fixtures/unpp-projects.json', import.meta.url), 'utf8'));
const TODAY = '2026-12-27';

assert.equal(json.results.length, 11);

// Country names as UNPP writes them; bare 'Congo' is the Republic of Congo.
assert.deepEqual(unppCountries(['Tanzania, United Republic of']), ['Tanzania']);
assert.deepEqual(unppCountries(['Congo, Dem. Rep.']), ['Congo, Democratic Republic of']);
assert.deepEqual(unppCountries(['Congo']), []);
assert.deepEqual(unppCountries(['Kenya', 'Thailand', 'Uganda', 'Kenya']), ['Kenya', 'Uganda']);
assert.deepEqual(unppCountries(undefined), []);

assert.equal(unppDate('2027-01-25'), '2027-01-25');
assert.equal(unppDate(null), null);
assert.equal(unppPdfUrl('/api/public/export/projects/22377/'), 'https://www.unpartnerportal.org/api/public/export/projects/22377/');
assert.equal(unppPdfUrl(''), null);

const rows = openEastAfricaUnpp(json.results, TODAY);
assert.deepEqual(rows.map((r) => r.ref).sort(), [
  'CEF/BDI/2026/022', 'CEF/KEN/2026/040', 'CEF/TZA/2026/019', 'HCR/UGA/2026/001', 'WFP/ETH/2026/013',
]);

// Deadlines: closed calls dropped, no deadline = skipped (never invented).
const later = openEastAfricaUnpp(json.results, '2026-12-29');
assert.ok(!later.some((r) => r.ref === 'CEF/BDI/2026/022')); // closed 2026-12-28
const noDeadline = openEastAfricaUnpp([{ ...json.results.find((p) => p.displayID === 'CEF/KEN/2026/040'), deadline_date: null }], TODAY);
assert.equal(noDeadline.length, 0);
// Duplicate refs collapse; a row with no PDF link is skipped.
assert.equal(openEastAfricaUnpp([...json.results, ...json.results], TODAY).length, 5);
assert.equal(openEastAfricaUnpp([{ ...json.results.find((p) => p.displayID === 'HCR/UGA/2026/001'), pdf_export_url: null }], TODAY).length, 0);
// Multi-country call keeps only its EA countries.
const multi = openEastAfricaUnpp([{ ...json.results.find((p) => p.displayID === 'CEF/KEN/2026/040'), countries: ['Kenya', 'Thailand', 'Congo, Dem. Rep.'] }], TODAY);
assert.deepEqual(multi[0].countries, ['Kenya', 'Congo, Democratic Republic of']);

const uganda = rows.find((r) => r.ref === 'HCR/UGA/2026/001');
assert.equal(uganda.deadline, '2027-01-29');
assert.deepEqual(uganda.countries, ['Uganda']);

const rec = toUnppRecord(uganda);
assert.equal(rec.source, 'UN Partner Portal (UN calls for NGO partners)');
assert.equal(rec.type, 'grant');
assert.equal(rec.funder, 'UNHCR');
assert.equal(rec.deadline, '2027-01-29');
assert.deepEqual(rec.countries, ['Uganda']);
assert.match(rec.url, /^https:\/\/www\.unpartnerportal\.org\/api\/public\/export\/projects\/\d+\/$/);
assert.match(rec.summary, /UNHCR call for expression of interest \(HCR\/UGA\/2026\/001\)/);
assert.equal(rec.ea_relevant, true);

const tz = toUnppRecord(rows.find((r) => r.ref === 'CEF/TZA/2026/019'));
assert.deepEqual(tz.countries, ['Tanzania']);
assert.equal(tz.funder, 'UNICEF');

assert.equal(buyerType(rec)?.key, 'donor');

console.log('unpp tests passed');
