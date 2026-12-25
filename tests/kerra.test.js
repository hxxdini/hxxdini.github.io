import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  kerraDate, parseKerraRows, parseKerraTenders, isSpecificRef, isRegionNotice, isAddendumRow, toKerraRecord,
} from '../src/sources/kerra.js';

const html = readFileSync(new URL('./fixtures/kerra-road-works-region.html', import.meta.url), 'utf8');
const empty = readFileSync(new URL('./fixtures/kerra-road-works-hq-empty.html', import.meta.url), 'utf8');

assert.equal(kerraDate('January 14, 2027 11:00 am'), '2027-01-14');
assert.equal(kerraDate('December 5, 2026 10:00 am'), '2026-12-05');
assert.equal(kerraDate(''), null);
assert.equal(kerraDate('TBA'), null);

assert.ok(isSpecificRef('TENDER NO. KeRRA/08/39/R13/26/27/01'));
assert.ok(isSpecificRef('KeRRA/08/MDR/39/2025/2026-132'));
for (const ref of ['TENDER NOTICE FY 2026/2027', 'Tender Number', 'INVITE TO TENDER', 'NYAMIRA', 'TENDER NOTICE', 'Tender Notice 1', '']) {
  assert.ok(!isSpecificRef(ref), ref);
}
assert.ok(isRegionNotice({ title: 'TENDER NOTICES FOR KIRINYAGA REGION FY 2026-2027', ref: 'TENDER NOTICE' }));
assert.ok(!isRegionNotice({ title: 'TENDER NOTICE FOR RE-ADVERTISEMENT OF BOLOWLE – DANABA', ref: 'KeRRA/08/MDR/39/2025/2026-132' }));
assert.ok(isAddendumRow({ title: 'ADDENDUMNO.1-NAKURU_TENDER_NOTICE__2025-2026-DECEMBER-2026' }));

// Live region road-works table 2026-12-25, trimmed to 20 of 1,237 rows.
const rows = parseKerraRows(html);
assert.equal(rows.length, 20);
assert.ok(rows.every((r) => r.postId && r.region.endsWith('Region')));
assert.ok(rows.every((r) => r.deadline), 'every row in the fixture has a parseable closing date');
assert.deepEqual(new Set(rows.map((r) => r.reservation)), new Set(['Open', 'Women', 'Youth', 'PWD']));

const recs = parseKerraTenders(html, '2026-12-25', 'Road works (region procured)');
// 9 Embu tenders + 1 Kisii tender listed twice; region notices, the addendum and closed rows dropped.
assert.equal(recs.length, 10);
assert.equal(new Set(recs.map((r) => r.id)).size, 10);
for (const r of recs) {
  assert.equal(r.source, 'Kenya Rural Roads Authority (KeRRA) tenders');
  assert.match(r.funder, /^Kenya Rural Roads Authority \(KeRRA\) – .+ Region$/);
  assert.equal(r.type, 'tender');
  assert.deepEqual(r.countries, ['Kenya']);
  assert.ok(r.deadline >= '2026-12-25');
  assert.match(r.url, /^https:\/\/kerra\.go\.ke\/wp-content\/uploads\/.+\.pdf$/);
  assert.ok(!/&#|&amp;/.test(r.title), r.title);
  assert.ok(!/^Tender Notices?\b/i.test(r.title), r.title);
  assert.ok(!/addend/i.test(r.title), r.title);
}
const kamama = recs.find((r) => /Kamama/.test(r.title));
assert.equal(kamama.title, 'Routine Maintenance & Spot Improvement Of Kamama Sec. School – Kirigi (Road C396) (Embu)');
assert.equal(kamama.deadline, '2027-01-14');
assert.match(kamama.summary, /Tender KeRRA\/08\/39\/R13\/26\/27\/01 by Kenya Rural Roads Authority, Embu Region/);
assert.match(kamama.summary, /NCA category 5,6,7 & 8\. Open to all bidders\./);
assert.match(recs.find((r) => /Kiambere – Thura/.test(r.title)).summary, /Reserved for women \(AGPO\)/);
assert.match(recs.find((r) => /Ngimari/.test(r.title)).summary, /Reserved for persons with disabilities \(AGPO\)/);
assert.equal(recs.filter((r) => /Mogonchoro/.test(r.title)).length, 1, 'duplicate rows collapse to one');

// Earlier day: the Bolowle–Danaba notice + tender document twin (same number) collapse to the document title.
const dec10 = parseKerraTenders(html, '2026-12-10');
const bolowle = dec10.filter((r) => /Bolowle/i.test(r.title));
assert.equal(bolowle.length, 1);
assert.match(bolowle[0].title, /^Bolowle [–-] Danaba Road \(Mandera\)$/);
assert.equal(bolowle[0].deadline, '2026-12-15');
assert.equal(dec10.length, 11);

// Same tender re-advertised with a later date: same id (upsert, no duplicate lead), latest date wins.
const base = rows.find((r) => /KAMAMA/i.test(r.title));
const later = { ...base, postId: '99999', closing: 'January 28, 2027 11:00 am', deadline: '2027-01-28' };
assert.equal(toKerraRecord(later).id, toKerraRecord(base).id);
const rowHtml = html.match(/<tr id="post-row-\d+"[^>]*>(?:(?!<\/tr>)[\s\S])*KAMAMA[\s\S]*?<\/tr>/)[0];
const readvert = html.replace('</tbody>', `${rowHtml.replace(/post-row-\d+/, 'post-row-99999').replace('January 14, 2027', 'January 28, 2027')}\n</tbody>`);
const re = parseKerraTenders(readvert, '2026-12-25').filter((r) => /Kamama/.test(r.title));
assert.equal(re.length, 1);
assert.equal(re[0].deadline, '2027-01-28');

// Nothing passes after the last closing date.
assert.equal(parseKerraTenders(html, '2027-01-15').length, 0);

// An empty category page (HQ road works today) is a clean 0, not an error.
assert.equal(parseKerraRows(empty).length, 0);
assert.deepEqual(parseKerraTenders(empty, '2026-12-25'), []);
assert.throws(() => parseKerraTenders('<html><body>nothing</body></html>'), /layout changed/);

console.log('kerra tests passed');
