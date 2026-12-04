import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { egpDate, noticeUrl, parseEgpPage, buildRequest, mapEgpRow } from '../src/sources/kenya_egp.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const fixture = JSON.parse(fs.readFileSync(path.join(here, 'fixtures/kenya-egp.json'), 'utf8'));

assert.equal(egpDate('17/12/2026 10:30:00'), '2026-12-17');
assert.equal(egpDate(''), null);
assert.equal(egpDate('2026-12-17'), null);
assert.equal(egpDate('45/13/2026 10:00:00'), null);

// Same link the site's "View Tender Notice" button opens for logged-out visitors (checked live 2026-12-04).
assert.equal(noticeUrl(40098), 'https://egpkenya.go.ke/tender/before-view-tender-notice/40098/6/8F483DEB99C752F4E93735477CC985355017EC41E17C18C5E8CBE77568145121?flag=6');

const req = JSON.parse(buildRequest(3));
assert.equal(req.page, 3);
assert.equal(req.tab, '1');
assert.equal(req.pageSize, 100);

// Fixture: 2 open tenders, 1 framework, 1 RFP (kept), RFQ + direct + restricted
// (invitation-only, dropped), one expired and one without a deadline (dropped).
const { records, rows, total } = parseEgpPage(fixture, '2026-12-04');
assert.equal(rows, 9);
assert.equal(total, 904);
assert.equal(records.length, 4);
assert.deepEqual(records.map((r) => r.raw.egp_method), ['Open Tender', 'Open Tender', 'Framework Agreement', 'Request for Proposal']);
for (const r of records) {
  assert.deepEqual(r.countries, ['Kenya']);
  assert.equal(r.type, 'tender');
  assert.equal(r.source, 'Kenya e-GP (Treasury)');
  assert.match(r.url, /^https:\/\/egpkenya\.go\.ke\/tender\/before-view-tender-notice\/\d+\/6\/[0-9A-F]{64}\?flag=6$/);
  assert.match(r.deadline, /^2026-12-\d\d$/);
  assert.equal(r.ea_relevant, true);
}
assert.equal(records[0].deadline, '2026-12-17');
assert.equal(records[0].funder, 'National Water Harvesting And Storage Authority');
assert.match(records[0].title, /^Construction Of Badasa-Songa Dam/);
assert.match(records[3].summary, /Request for Proposal \(Consultancy Services\)|Request for Proposal \(/);
assert.equal(new Set(records.map((r) => r.id)).size, 4);
assert.ok(!records.some((r) => /EXPIRED|NO DEADLINE/i.test(r.title)));

// Deadline day still counts as open; the day after it doesn't.
assert.equal(mapEgpRow(fixture.respData.tenderDetails[3], '2026-12-09')?.deadline, '2026-12-09');
assert.equal(mapEgpRow(fixture.respData.tenderDetails[3], '2026-12-10'), null);

// Error payloads throw so the pipeline marks the source failed.
assert.throws(() => parseEgpPage({ status: 0, respData: null }, '2026-12-04'), /no tender array/);

console.log('kenya-egp tests passed');
