import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { X509Certificate } from 'node:crypto';
import { kwsDate, EXTRA_CA, parseKwsRows, parseKwsTenders, isCombinedAdvert, toKwsRecord } from '../src/sources/kws.js';

const html = readFileSync(new URL('./fixtures/kws-tenders.html', import.meta.url), 'utf8');

assert.equal(kwsDate('Tuesday, January 12, 2027 - 11:00'), '2027-01-12');
assert.equal(kwsDate('Wednesday, December 9, 2026 - 10:00'), '2026-12-09');
assert.equal(kwsDate('TBA'), null);
assert.equal(kwsDate(''), null);

// Live table 2026-12-24: 55 rows, 36 marked open (35 site leases + 1 combined advert).
const rows = parseKwsRows(html);
assert.equal(rows.length, 55);
assert.equal(rows.filter((r) => r.status === 'open').length, 36);
for (const r of rows) assert.match(r.ref, /^KWS\//);

assert.ok(isCombinedAdvert({ ref: 'KWS/ONT/BDM/47- 81/2026 - 2027', title: 'TENDER ADVERT – LEASING' }));
assert.ok(!isCombinedAdvert({ ref: 'KWS/ONT/BDM/47/2026 -2027', title: 'TENDER FOR LEASING' }));

const recs = parseKwsTenders(html, '2026-12-24');
assert.equal(recs.length, 35, 'open, dated, combined advert skipped');
assert.equal(new Set(recs.map((r) => r.id)).size, 35);
for (const r of recs) {
  assert.equal(r.source, 'Kenya Wildlife Service (KWS) tenders');
  assert.equal(r.funder, 'Kenya Wildlife Service');
  assert.equal(r.type, 'tender');
  assert.deepEqual(r.countries, ['Kenya']);
  assert.equal(r.deadline, '2027-01-12');
  assert.match(r.url, /^https:\/\/kws\.go\.ke\/wp-content\/uploads\/.+\.pdf$/);
  assert.ok(!/&#|&amp;/.test(r.title), r.title);
  assert.ok(!/TENDER ADVERT/i.test(r.title));
}
const roka = recs.find((r) => /Roka Site/.test(r.title));
assert.equal(roka.title, 'Tender For Leasing And Management Of Roka Site In Tsavo East National Park');
assert.match(roka.summary, /KWS\/ONT\/BDM\/47\/2026 -2027/);
assert.match(roka.summary, /5 addenda/);

// Closed rows never pass, and nothing passes after the closing date.
assert.equal(parseKwsTenders(html, '2027-01-13').length, 0);
// Status open but closing date already past → dropped (no invented deadlines).
assert.ok(parseKwsTenders(html, '2026-12-24').every((r) => r.deadline >= '2026-12-24'));

// Reserved (AGPO) tenders say so.
const yw = toKwsRecord({ ref: 'KWS/ONT/X/1/2026', title: 'SUPPLY OF TENTS', eligibility: 'Open to Youth & Women', status: 'open', closing: 'Monday, January 4, 2027 - 10:00', deadline: '2027-01-04', document: null, addenda: 0 });
assert.match(yw.summary, /Reserved: Youth & Women \(AGPO\)/);
assert.equal(yw.url, 'https://kws.go.ke/tenders/');

assert.throws(() => parseKwsTenders('<html><body>nothing</body></html>'), /layout changed/);
// kws.go.ke sends only its leaf (curl 60 on GitHub runners, 2026-12-24). The shipped
// intermediate must be the leaf's issuer and must have signed it.
const leaf = new X509Certificate(readFileSync(new URL('./fixtures/kws-leaf-cert.pem', import.meta.url)));
const inter = new X509Certificate(readFileSync(EXTRA_CA));
assert.ok(leaf.checkIssued(inter), 'intermediate issued the kws.go.ke leaf');
assert.ok(leaf.verify(inter.publicKey), 'leaf signature verifies with the intermediate');
assert.ok(inter.ca, 'extra cert is a CA');
assert.match(inter.issuer, /Sectigo Public Server Authentication Root R46/);

console.log('kws tests passed');
