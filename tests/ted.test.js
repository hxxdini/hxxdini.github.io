import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  searchBody, pickLang, tedDate, tedDeadline, tedCountries, openEastAfricaTed, toTedRecord, tedNoticeUrl,
} from '../src/sources/ted.js';
import { buyerType } from '../src/buyer-type.js';

// Live TED search API response (2026-12-13): 19 notices with an EA place of
// performance and an open deadline ('links' dropped to keep the fixture small).
const json = JSON.parse(readFileSync(new URL('./fixtures/ted-search.json', import.meta.url), 'utf8'));
const TODAY = '2026-12-13';

assert.equal(json.notices.length, 19);
assert.match(searchBody(2).query, /place-of-performance IN \(UGA KEN TZA RWA BDI SSD ETH SOM COD\)/);
assert.equal(searchBody(2).page, 2);

assert.equal(tedDate('2026-12-28+01:00'), '2026-12-28');
assert.equal(tedDate(''), null);
assert.equal(pickLang({ fra: 'Bonjour', eng: 'Hello' }), 'Hello');
assert.equal(pickLang({ fra: ['Enabel'], nld: ['Enabel'] }), 'Enabel');
assert.equal(tedNoticeUrl('808078-2026'), 'https://ted.europa.eu/en/notice/-/detail/808078-2026');

// Deadline: earliest future lot deadline; request-to-participate if no tender deadline; never invented.
assert.deepEqual(tedDeadline({ 'deadline-receipt-tender-date-lot': ['2026-12-01+01:00', '2027-01-04+01:00'] }, TODAY), { deadline: '2027-01-04', kind: 'tender' });
assert.deepEqual(tedDeadline({ 'deadline-receipt-request-date-lot': ['2026-12-21+03:00'] }, TODAY), { deadline: '2026-12-21', kind: 'request' });
assert.equal(tedDeadline({ 'deadline-receipt-tender-date-lot': ['2026-12-01+01:00'] }, TODAY), null);
assert.equal(tedDeadline({}, TODAY), null);

// Country from TED's own codes; buyer's home country and NUTS regions ignored; regional programmes skipped.
assert.deepEqual(tedCountries({ 'place-of-performance': ['SOM', 'SOM'], 'organisation-country-buyer': ['BEL'] }), ['Somalia']);
assert.deepEqual(tedCountries({ 'place-of-performance': ['KEN', 'UGA'] }), ['Kenya', 'Uganda']);
assert.deepEqual(tedCountries({ 'place-of-performance': ['FR101', 'FRA', 'COD'], 'organisation-country-buyer': ['FRA'] }), ['Congo, Democratic Republic of']);
assert.equal(tedCountries({ 'place-of-performance': ['FR101', 'FRA', 'DJI', 'COD', 'CMR'], 'organisation-country-buyer': ['FRA'] }), null);
assert.equal(tedCountries({ 'place-of-performance': ['FRA'], 'organisation-country-buyer': ['FRA'] }), null);

const rows = openEastAfricaTed(json.notices, TODAY);
const pubs = rows.map((r) => r.pub).sort();
// GIZ, Enabel and AFD notices are skipped (own sources); the AFD multi-country
// programme (820822) too; re-published notices collapse to the newest.
assert.deepEqual(pubs, ['799475-2026', '808078-2026', '841096-2026', '852739-2026', '854458-2026']);
assert.ok(rows.every((r) => !/GIZ|Enabel|Agence Fran/i.test(r.buyer)));

const kenya = rows.find((r) => r.pub === '808078-2026');
assert.equal(kenya.buyer, 'European External Action Service (EEAS)');
assert.equal(kenya.title, 'Cleaning Services framework contract – EU Delegation to Kenya');
assert.deepEqual(kenya.countries, ['Kenya']);
assert.equal(kenya.deadline, '2026-12-21');
assert.equal(kenya.kind, 'request'); // restricted procedure

const somalia = rows.find((r) => r.pub === '841096-2026');
assert.equal(somalia.deadline, '2026-12-28');

const rec = toTedRecord(kenya);
assert.equal(rec.source, 'TED (EU tenders for East Africa)');
assert.equal(rec.type, 'tender');
assert.equal(rec.url, 'https://ted.europa.eu/en/notice/-/detail/808078-2026');
assert.deepEqual(rec.countries, ['Kenya']);
assert.equal(rec.deadline, '2026-12-21');
assert.equal(rec.funder, 'European External Action Service (EEAS)');
assert.match(rec.summary, /Restricted procedure/);
assert.match(rec.summary, /requests to participate/);
assert.ok(rec.ea_relevant);

const drc = toTedRecord(rows.find((r) => r.pub === '854458-2026'));
assert.deepEqual(drc.countries, ['Congo, Democratic Republic of']);
assert.equal(drc.deadline, '2027-01-11');
assert.match(drc.summary, /DR Congo/);

// Expired fixtures: run again a month later and nothing is open.
assert.equal(openEastAfricaTed(json.notices, '2028-01-01').length, 0);

assert.equal(buyerType({ source: 'TED (EU tenders for East Africa)', type: 'tender', funder: 'EXPERTISE FRANCE' })?.key, 'donor');

console.log('ted tests passed');
