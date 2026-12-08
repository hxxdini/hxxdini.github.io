import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  parseAfdDate, afdCountry, parseAfdList, openEaRows, hasNextPage, isEmptyAfdPage, parseAfdDetail, cleanAfdBuyer, toAfdRecord,
} from '../src/sources/afd.js';
import { buyerType } from '../src/buyer-type.js';

const fx = (f) => readFileSync(new URL(`./fixtures/${f}`, import.meta.url), 'utf8');

assert.equal(parseAfdDate('Jan 11, 2027'), '2027-01-11');
assert.equal(parseAfdDate('December 11, 2026 - 00:00'), '2026-12-11');
assert.equal(parseAfdDate('Fev 15, 2027'), '2027-02-15'); // French host spelling
assert.equal(parseAfdDate(''), null);

assert.equal(afdCountry('Congo, Democratic Republic'), 'DR Congo');
assert.equal(afdCountry(' Tanzania '), 'Tanzania');
assert.equal(afdCountry('Congo'), null); // Republic of Congo, out of scope
assert.equal(afdCountry('Morocco'), null);
assert.equal(afdCountry('International'), null);

// Fixtures: live English list 2026-12-07 (139 notices worldwide, 7 pages).
const p1 = parseAfdList(fx('afd-list-p1.html'));
assert.equal(p1.length, 20);
const open1 = openEaRows(p1, '2026-12-07');
assert.equal(open1.length, 7);
assert.deepEqual([...new Set(open1.map((r) => r.country))].sort(), ['DR Congo', 'Kenya', 'Rwanda', 'Tanzania', 'Uganda']);
for (const r of open1) {
  assert.match(r.url, /^https:\/\/tenders-afd\.dgmarket\.com\/tender\/\d+$/);
  assert.match(r.deadline, /^\d{4}-\d{2}-\d{2}$/);
}
const nwsc = p1.find((r) => r.id === '115781069');
assert.equal(nwsc.country, 'Uganda');
assert.equal(nwsc.posted, '2026-12-07');
assert.equal(nwsc.deadline, '2027-01-11');
// Rows with no deadline (procurement plans, general notices) never become records.
assert.ok(p1.some((r) => !r.deadline));
assert.equal(openEaRows(p1, '2027-02-16').length, 1); // only the Kyaka substation lot (17 Feb) left

// Page 4 has 19 rows but more pages follow; page 7 is the last.
const p4 = fx('afd-list-p4.html');
assert.equal(parseAfdList(p4).length, 19);
assert.equal(hasNextPage(p4), true);
assert.equal(hasNextPage(fx('afd-list-p7.html')), false);

// Detail pages: buyer + ref when named, otherwise nothing invented.
const ug = parseAfdDetail(fx('afd-detail-ug.html'));
assert.equal(ug.buyer, 'UGANDA - National Water and Sewerage Corporation');
assert.equal(ug.ref, 'NWSC/HQ/SUPPLIES/2026-2027/181633');
assert.equal(ug.city, 'Kampala');
assert.equal(ug.deadline, '2027-01-11');
const ke = parseAfdDetail(fx('afd-detail-ke.html'));
assert.equal(ke.buyer, null);
assert.equal(ke.deadline, '2026-12-11');

assert.equal(cleanAfdBuyer('TANZANIA - Tanzania Electric Supply Company Limited'), 'Tanzania Electric Supply Company Limited');
assert.equal(cleanAfdBuyer('Agence Française de Développement - Buyer'), 'Agence Française de Développement (AFD)');
assert.equal(cleanAfdBuyer(null), null);

const rec = toAfdRecord(nwsc, ug);
assert.equal(rec.source, 'AFD (French Development Agency) tenders');
assert.equal(rec.type, 'tender');
assert.deepEqual(rec.countries, ['Uganda']);
assert.equal(rec.deadline, '2027-01-11');
assert.equal(rec.funder, 'National Water and Sewerage Corporation');
assert.match(rec.summary, /NWSC\/HQ\/SUPPLIES/);
assert.equal(buyerType(rec).label, 'Government (AFD-financed)');
const afdOwn = toAfdRecord(p1.find((r) => r.country === 'DR Congo'), { buyer: 'Agence Française de Développement - Buyer' });
assert.equal(buyerType(afdOwn).key, 'donor');
const noBuyer = toAfdRecord(p1.find((r) => r.country === 'Kenya'), ke);
assert.equal(noBuyer.funder, null);
assert.equal(buyerType(noBuyer).key, 'government');

assert.throws(() => parseAfdList('<html></html>'), /notice table not found/);
console.log('afd tests passed');

// 2026-12-08: the pager pointed past the end (page 8 rendered no table) and the
// whole source failed. An empty page in the normal chrome is the end of the list.
const empty = fx('afd-list-empty.html');
assert.equal(isEmptyAfdPage(empty), true);
assert.equal(hasNextPage(empty), false);
assert.equal(isEmptyAfdPage(fx('afd-list-p1.html')), false);
assert.equal(isEmptyAfdPage('<html><title>Attention Required! | Cloudflare</title></html>'), false);
assert.throws(() => parseAfdList(empty), /notice table not found/);
