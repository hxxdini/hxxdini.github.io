import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseIomPage, openEaRows, toIomRecord } from '../src/sources/iom.js';

const html = readFileSync(new URL('./fixtures/iom-procurement.html', import.meta.url), 'utf8');

// Fixture: live page 0 on 2026-12-14 (10 rows: Mozambique x5, Kosovo, Ukraine,
// Somalia, Jordan, Bulgaria). Pemba truck rental is listed twice (two slugs).
const rows = parseIomPage(html);
assert.equal(rows.length, 10);
for (const r of rows) {
  assert.match(r.url, /^https:\/\/www\.iom\.int\/[a-z0-9-]+$/);
  assert.match(r.deadline, /^\d{4}-\d{2}-\d{2}$/);
  assert.ok(r.countryField);
}

// Only the Somalia EOI is East Africa and open.
const open = openEaRows(rows, '2026-12-14');
assert.equal(open.length, 1);
const so = open[0];
assert.equal(so.country, 'Somalia');
assert.equal(so.ref, '30000037959');
assert.equal(so.deadline, '2026-12-21');
assert.equal(so.posted, '2026-12-07');
assert.match(so.title, /Gravel Road Construction in Alley-Baday/);

// Closed after its deadline; never kept without one.
assert.equal(openEaRows(rows, '2026-12-22').length, 0);
assert.equal(openEaRows([{ ...so, deadline: null }], '2026-12-14').length, 0);

// Non-EA rows (Mozambique etc.) drop even when open; duplicates collapse by ref.
const moz = rows.filter((r) => r.countryField === 'MOZAMBIQUE');
assert.ok(moz.length >= 2);
assert.equal(openEaRows(moz, '2026-12-01').length, 0);
const dupe = openEaRows([so, { ...so, url: `${so.url}-0` }], '2026-12-14');
assert.equal(dupe.length, 1);
assert.deepEqual(openEaRows([{ ...so, countryField: 'SOUTH SUDAN' }], '2026-12-14')[0].country, 'South Sudan');

const rec = toIomRecord(so);
assert.equal(rec.source, 'IOM (International Organization for Migration)');
assert.equal(rec.type, 'tender');
assert.deepEqual(rec.countries, ['Somalia']);
assert.equal(rec.deadline, '2026-12-21');
assert.equal(rec.funder, 'IOM Somalia');

assert.throws(() => parseIomPage('<html></html>'), /layout changed/);
console.log('iom tests passed');
