import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseIlriDate, parseIlriList, ilriCountryFromFields, ilriCountryFromDetail, toIlriRecord } from '../src/sources/ilri.js';

const fx = (f) => readFileSync(new URL(`./fixtures/${f}`, import.meta.url), 'utf8');

assert.equal(parseIlriDate('14 Dec 2026'), '2026-12-14');
assert.equal(parseIlriDate('15 January 2027'), '2027-01-15');
assert.equal(parseIlriDate('TBC'), null);

// Country from ILRI's own reference/title.
assert.equal(ilriCountryFromFields('ILRI-AA/SC/0018/35', 'Supply of RO components'), 'Ethiopia');
assert.equal(ilriCountryFromFields('ILRI/RFP/KE -014/2026', 'Insurance brokerage'), 'Kenya');
assert.equal(ilriCountryFromFields('', 'ILRI Ethiopia RESTORE 2026 Lab Supplies'), 'Ethiopia');
assert.equal(ilriCountryFromFields('ILRI/RFP-017/2026', 'Corporate website'), null);

// Detail pages: Addis campus vs Kenya procurement mailbox.
assert.equal(ilriCountryFromDetail(fx('ilri-detail-aa.html')), 'Ethiopia');
assert.equal(ilriCountryFromDetail(fx('ilri-detail-ke.html')), 'Kenya');

// Fixture: live page 2026-12-06. Open table has 2 rows; the Expired table has
// one row whose Status still says "Open" (deadline 30 Nov) and must be dropped.
const html = fx('ilri-tenders.html');
const items = parseIlriList(html, '2026-12-06');
assert.equal(items.length, 2);
assert.deepEqual(items.map((i) => i.deadline).sort(), ['2026-12-14', '2027-01-15']);
for (const i of items) assert.match(i.url, /^https:\/\/www\.ilri\.org\/tenders\/[a-z0-9-]+$/);
assert.equal(parseIlriList(html, '2026-11-25').length, 3); // insurance RFP still open then
assert.equal(parseIlriList(html, '2026-12-20').length, 1);

const ro = items.find((i) => /REVERSE OSMOSIS/.test(i.title));
assert.equal(ro.ref, 'ILRI-AA/SC/0018/35');
assert.equal(ro.posted, '2026-12-04');
const rec = toIlriRecord(ro, 'Ethiopia');
assert.equal(rec.type, 'tender');
assert.deepEqual(rec.countries, ['Ethiopia']);
assert.equal(rec.deadline, '2026-12-14');
assert.equal(rec.source, 'ILRI (International Livestock Research Institute)');

assert.throws(() => parseIlriList('<html></html>'), /layout changed/);
console.log('ilri tests passed');
