import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseTyPage, parseTyDate } from '../src/sources/tenderyetu.js';

// Closing Date variants seen on the site.
assert.equal(parseTyDate('8th December, 2026 at 12:00 Noon'), '2026-12-08');
assert.equal(parseTyDate('2nd Dec 2026 at 11:00 AM'), '2026-12-02');
assert.equal(parseTyDate('14th January, 2027'), '2027-01-14');
assert.equal(parseTyDate('December 1, 2026'), '2026-12-01');
assert.equal(parseTyDate('As per Tender Notice on the EGP Portal'), null);
assert.equal(parseTyDate(''), null);

// Fixture: home page 2026-11-28. 10 posts: 1 gazette PDF (skipped), 1 with an
// empty Closing Date and no deadline in the excerpt (skipped), 8 open tenders.
const html = readFileSync(new URL('./fixtures/tenderyetu-home.html', import.meta.url), 'utf8');
const { records, parsed, newest } = parseTyPage(html, '2026-11-28');
assert.equal(records.length, 8);
assert.equal(parsed, 8);
assert.equal(newest, '2026-12-17');
for (const r of records) {
  assert.equal(r.type, 'tender');
  assert.equal(r.source, 'Tenderyetu (Kenya newspaper tenders)');
  assert.deepEqual(r.countries, ['Kenya']);
  assert.match(r.url, /^https:\/\/www\.tenderyetu\.com\/[a-z0-9-]+\/$/);
  assert.match(r.deadline, /^\d{4}-\d{2}-\d{2}$/);
  assert.ok(r.funder, 'buyer comes from the COMPANY field');
  assert.ok(!/&#|&amp;/.test(r.title + r.funder));
}
assert.ok(!records.some((r) => /GAZETTE/i.test(r.title)));
assert.ok(!records.some((r) => /MURANG/i.test(r.title)), 'no deadline = skipped, never invented');
const dtb = records.find((r) => /DIAMOND TRUST/.test(r.title));
assert.equal(dtb.deadline, '2026-12-16');
assert.equal(dtb.funder, 'DIAMOND TRUST BANK (DTB)');

// Expired adverts are dropped, but still count as parsed (stops paging).
const later = parseTyPage(html, '2026-12-10');
assert.equal(later.records.length, 3);
assert.equal(later.parsed, 8);
// Missing articles = layout change, not a silent zero.
assert.throws(() => parseTyPage('<html></html>'), /layout changed/);

console.log('tenderyetu tests passed');
