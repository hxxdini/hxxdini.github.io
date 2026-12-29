import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseAvsiDate, parseAvsiList, avsiCountry, toAvsiRecord } from '../src/sources/avsi.js';
import { buyerType } from '../src/buyer-type.js';

const html = readFileSync(new URL('./fixtures/avsi-calls.html', import.meta.url), 'utf8');

assert.equal(parseAvsiDate('08.01.2027'), '2027-01-08');
assert.equal(parseAvsiDate(' 6.11.2026 '), '2026-11-06');
assert.equal(parseAvsiDate('TBC'), null);
assert.equal(parseAvsiDate('40.13.2026'), null);

// Country from AVSI's own office code in the reference, else the title.
assert.equal(avsiCountry('TENDER No: AVSI-UGA-KAM09403/PROCUREMENT OF ULTRASOUND MACHINES'), 'Uganda');
assert.equal(avsiCountry('APPEL D’OFFRES NATIONAL N° AVSI_DRC LOG 2026 AICS FARE AONGOM00271'), 'Congo, Democratic Republic of');
assert.equal(avsiCountry('Call N. AVSI/ITA/FC/URBAN-EXPERT/2026-02'), 'nonEA');
assert.equal(avsiCountry('Supply of seeds in Kenya'), 'Kenya');
assert.equal(avsiCountry('Supply of seeds'), null);

// Fixture: live page 2026-12-29. 4 rows: 2 Uganda tenders open to 08.01.2027,
// one DRC tender closed 26.11.2026, one Italy call closed 15.10.2026.
const items = parseAvsiList(html, '2026-12-29');
assert.equal(items.length, 2);
for (const i of items) {
  assert.equal(i.deadline, '2027-01-08');
  assert.equal(i.posted, '2026-12-17');
  assert.match(i.url, /^https:\/\/www\.avsi\.org\/en\/calls-tenders\/tender-no-avsi-uga-/);
  assert.equal(avsiCountry(i.title), 'Uganda');
}
assert.equal(parseAvsiList(html, '2026-11-20').length, 3); // DRC tender still open then
assert.equal(parseAvsiList(html, '2027-01-09').length, 0);

const rec = toAvsiRecord(items[0], 'Uganda');
assert.equal(rec.type, 'tender');
assert.deepEqual(rec.countries, ['Uganda']);
assert.equal(rec.deadline, '2027-01-08');
assert.equal(rec.source, 'AVSI Foundation');
assert.equal(rec.funder, 'AVSI Foundation Uganda');
assert.match(rec.raw.ref, /^AVSI-UGA-KAM/);
assert.equal(buyerType({ source: rec.source, funder: rec.funder, countries: rec.countries }).label, 'NGO');

assert.throws(() => parseAvsiList('<html></html>'), /layout changed/);
console.log('avsi tests passed');
