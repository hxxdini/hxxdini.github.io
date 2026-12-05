import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseMcList, parseMcDate, lieuCountries, toRecord } from '../src/sources/mediacongo.js';

assert.equal(parseMcDate('04.12.2026'), '2026-12-04');
assert.equal(parseMcDate('4/12/2026'), null);

// Lieu -> country: DRC places default to DR Congo, another country named in
// the field wins, Brazzaville (Republic of Congo) and other non-EA places drop.
assert.deepEqual(lieuCountries('Kinshasa'), ['DR Congo']);
assert.deepEqual(lieuCountries('Mbuji-Mayi (Kasaï Oriental)'), ['DR Congo']);
assert.deepEqual(lieuCountries('Kwango, Kwilu et Maï-Ndombe'), ['DR Congo']);
assert.deepEqual(lieuCountries('Nairobi (Kenya)'), ['Kenya']);
assert.deepEqual(lieuCountries('Brazzaville'), []);
assert.deepEqual(lieuCountries('Luanda (Angola)'), []);

// Fixture: live page 1 on 2026-12-05, 30 rows, all open (clas1/clas2).
const p1 = parseMcList(readFileSync(new URL('./fixtures/mediacongo-appels.html', import.meta.url), 'utf8'));
assert.equal(p1.length, 30);
assert.equal(p1.filter((r) => r.open).length, 30);
assert.equal(new Set(p1.map((r) => r.id)).size, 30);
const recs1 = p1.map(toRecord).filter(Boolean);
// Minus the SANRU clarification answers (not a call) and the GIZ Brazzaville office.
assert.equal(recs1.length, 28);
assert.ok(!recs1.some((r) => /clarifications/i.test(r.title)));
assert.ok(!recs1.some((r) => /Brazzaville/.test(r.raw.lieu)));
for (const r of recs1) {
  assert.equal(r.source, 'Mediacongo tenders (DR Congo)');
  assert.equal(r.type, 'tender');
  assert.equal(r.deadline, null); // only in the scanned advert, never invented
  assert.match(r.url, /^https:\/\/www\.mediacongo\.net\/appel-societe-\d+_/);
  assert.match(r.published_at, /^2026-1[12]-\d{2}$/);
  assert.ok(r.funder);
  assert.ok(r.ea_relevant);
}
const fonarev = recs1.find((r) => r.raw.ref === 'AOF45365');
assert.equal(fonarev.funder, 'FONAREV');
assert.deepEqual(fonarev.countries, ['DR Congo']);
assert.equal(fonarev.published_at, '2026-12-04');
assert.match(fonarev.title, /^Acquisition et Installation d'un Datacenter pour le FONAREV$/);
const equity = recs1.find((r) => r.raw.ref === 'AOF45361');
assert.deepEqual(equity.countries, ['Kenya']);
assert.equal(equity.raw.extension, true);
assert.match(equity.title, /– Equity Group Holdings PLC \/ Equity BCDC S\.A$/);

// Page 3: 30 rows, 19 still open, 11 expired (clas3) dropped.
const p3 = parseMcList(readFileSync(new URL('./fixtures/mediacongo-appels-page3.html', import.meta.url), 'utf8'));
assert.equal(p3.length, 30);
assert.equal(p3.filter((r) => r.open).length, 19);
assert.equal(p3.filter((r) => r.status === 'clas3').length, 11);
assert.equal(toRecord(p3.find((r) => r.id === '45266')), null);
assert.equal(p3.map(toRecord).filter(Boolean).length, 18);

// Not-a-call notices and a changed layout.
assert.equal(toRecord({ ...p1[0], title: "AVIS D'ANNULATION : Divers travaux" }), null);
assert.throws(() => parseMcList('<html><body>maintenance</body></html>'), /layout changed/);

console.log('mediacongo ok');
