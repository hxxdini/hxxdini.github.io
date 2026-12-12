import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  parseGizDate, parseGizPageCount, parseGizList, isOpenGizCall, titleCountries,
  openEastAfricaGiz, toGizRecord, pageUrl,
} from '../src/sources/giz.js';
import { buyerType } from '../src/buyer-type.js';

// Live page 1 of ausschreibungen.giz.de (2026-12-12), served as ISO-8859-1.
const html = new TextDecoder('windows-1252').decode(readFileSync(new URL('./fixtures/giz-list.html', import.meta.url)));

assert.equal(parseGizDate('15.01.2027'), '2027-01-15');
assert.equal(parseGizDate('nv'), null);
assert.equal(parseGizPageCount(html), 12);
assert.equal(pageUrl(3), 'https://ausschreibungen.giz.de/Satellite/company/welcome.do?method=showTable&fromSearch=1&selectedTablePagePROJECT_RESULT=3');

const rows = parseGizList(html);
assert.equal(rows.length, 20);
const kenya = rows.find((r) => r.pid === '54120');
assert.deepEqual(kenya, {
  pid: '54120',
  posted: '2026-12-07',
  deadline: '2027-01-15',
  deadlineTime: '12:00',
  title: '10061067 - Support the Implementation of the Kenya National AI Strategy 2025-2030',
  kind: 'UVgO Ausschreibung',
  buyer: 'Deutsche Gesellschaft für Internationale Zusammenarbeit (GIZ) GmbH',
  url: 'https://ausschreibungen.giz.de/Satellite/public/company/projectForwarding.do?pid=54120',
});
// Umlauts survive the ISO-8859-1 decode.
assert.ok(rows.some((r) => r.title.includes('Präsenz')));
// Awarded contracts have no deadline ('nv') and are never open.
const awarded = rows.filter((r) => /Vergebener Auftrag/.test(r.kind));
assert.equal(awarded.length, 6);
assert.ok(awarded.every((r) => r.deadline === null && !isOpenGizCall(r, '2026-12-12')));
assert.equal(rows.find((r) => r.pid === '54128').kind, 'VgV TNW');

// Country from the title only: English, German, capitals; no bare Sudan/Congo.
assert.deepEqual(titleCountries('Digital Skills … in Ethiopias TVET System'), ['Ethiopia']);
assert.deepEqual(titleCountries('Beratung in Äthiopien'), ['Ethiopia']);
assert.deepEqual(titleCountries('Wasserversorgung in Kenia und Tansania'), ['Kenya', 'Tanzania']);
assert.deepEqual(titleCountries('BPRA Zanzibar Business Registration System'), ['Tanzania']);
assert.deepEqual(titleCountries('Stromnetz Südsudan'), ['South Sudan']);
assert.deepEqual(titleCountries('Support to DR Congo mining cadastre'), ['DR Congo']);
assert.deepEqual(titleCountries('Republic of Congo forestry'), []);
assert.deepEqual(titleCountries('Water in Sudan'), []);
assert.deepEqual(titleCountries('Green Bond Issuance Support-Lot 2: Sub-Sahara Africa'), []);
assert.deepEqual(titleCountries('Somaliland livestock export'), ['Somalia']);

const open = openEastAfricaGiz(rows, '2026-12-12');
assert.deepEqual(open.map((r) => [r.pid, r.country]), [['54128', 'Ethiopia'], ['54120', 'Kenya']]);
assert.equal(openEastAfricaGiz(rows, '2027-01-10').length, 1); // Ethiopia (7 Jan) closed, Kenya (15 Jan) open
// Multi-country titles can't be placed, so they're skipped.
assert.equal(openEastAfricaGiz([{ ...kenya, title: 'Water in Kenya and Uganda' }], '2026-12-12').length, 0);

const rec = toGizRecord(open[1]);
assert.equal(rec.title, 'Support the Implementation of the Kenya National AI Strategy 2025-2030');
assert.deepEqual(rec.countries, ['Kenya']);
assert.equal(rec.deadline, '2027-01-15');
assert.equal(rec.type, 'tender');
assert.equal(rec.raw.ref, '10061067');
assert.match(rec.summary, /^Tender by GIZ .* under UVgO\. GIZ reference 10061067\./);
const eth = toGizRecord(open[0]);
assert.match(eth.summary, /^Request to participate \(pre-qualification\)/);
assert.equal(eth.title, 'Digital Skills, Entrepreneurship and Private Sector Partnerships in Ethiopias TVET System');
assert.equal(buyerType({ source: rec.source, funder: rec.funder, type: 'tender' })?.key, 'donor');

assert.throws(() => parseGizList('<html><body>Wartungsarbeiten</body></html>'), /layout changed/);

console.log('giz tests passed');
