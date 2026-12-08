import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseIcpacDate, parseIcpacList, parseIcpacDetail, toIcpacRecord } from '../src/sources/icpac.js';
import { parseLuxdevDate, parseLuxdevList, openEastAfrica, toLuxdevRecord } from '../src/sources/luxdev.js';
import { buyerType } from '../src/buyer-type.js';

const fx = (f) => readFileSync(new URL(`./fixtures/${f}`, import.meta.url), 'utf8');

// ---- ICPAC (live page 2026-12-08: one open consultancy) ----
assert.equal(parseIcpacDate('18 Dec 2026 , 17:00'), '2026-12-18');
assert.equal(parseIcpacDate('18 December 2026'), '2026-12-18');
assert.equal(parseIcpacDate('TBA'), null);

const icpac = parseIcpacList(fx('icpac-tenders.html'), '2026-12-08');
assert.equal(icpac.length, 1);
assert.equal(icpac[0].title, 'It And Digital Systems Development Consultant');
assert.equal(icpac[0].url, 'https://www.icpac.net/tenders/it-and-digital-systems-development-consultant/');
assert.equal(icpac[0].posted, '2026-12-03');
assert.equal(icpac[0].deadline, '2026-12-18');
assert.equal(parseIcpacList(fx('icpac-tenders.html'), '2026-12-19').length, 0); // past deadline dropped

const det = parseIcpacDetail(fx('icpac-detail.html'));
assert.deepEqual(det, { ref: 'KE-ICPAC-010-CS-INDV', country: 'Kenya' });
assert.equal(parseIcpacDetail('<main>Ref. no: ET-ICPAC-001-GO</main>').country, 'Ethiopia');
assert.equal(parseIcpacDetail('<main>Ref. no: SD-ICPAC-001</main>').country, null); // Sudan: not EA
assert.equal(parseIcpacDetail('<main>No reference here.</main>').country, null);

const ir = toIcpacRecord(icpac[0], det);
assert.equal(ir.type, 'tender');
assert.deepEqual(ir.countries, ['Kenya']);
assert.equal(ir.deadline, '2026-12-18');
assert.equal(ir.source, 'ICPAC (IGAD Climate Prediction and Applications Centre)');
assert.equal(buyerType({ source: ir.source, funder: ir.funder, type: 'tender' })?.key, 'regional');
assert.throws(() => parseIcpacList('<html></html>'), /layout changed/);

// ---- LuxDev (live page 2026-12-08: 12 cards, 4 Rwanda, all Rwanda past deadline) ----
assert.equal(parseLuxdevDate('Deadline: 05.11.2026'), '2026-11-05');
assert.equal(parseLuxdevDate('Deadline: TBC'), null);

const cards = parseLuxdevList(fx('luxdev-tenders.html'));
assert.equal(cards.length, 12);
const rw = cards.filter((c) => c.country === 'Rwanda');
assert.equal(rw.length, 4);
assert.deepEqual(rw.map((c) => c.ref).sort(), ['A-RWA030-2026-8524', 'A-RWA030-2026-8526', 'A-RWA030-2026-8534', 'A-RWA030-2026-8536']);
assert.ok(cards.some((c) => c.title.includes("d'un")), 'HTML entities decoded');
// Status still says "Open" on all cards: only the deadline decides.
assert.equal(openEastAfrica(cards, '2026-12-08').length, 0);
const nov3 = openEastAfrica(cards, '2026-11-03');
assert.equal(nov3.length, 2); // 05.11 + 04.11; Togo/Laos/Vietnam/Ukraine never kept
assert.ok(nov3.every((c) => c.country === 'Rwanda'));

const fish = rw.find((c) => /fishponds/.test(c.title));
assert.equal(fish.kind, 'Works');
assert.match(fish.url, /^https:\/\/luxdev\.lu\/en\/tenders\/call-tenders\//);
const lr = toLuxdevRecord(fish);
assert.deepEqual(lr.countries, ['Rwanda']);
assert.equal(lr.deadline, '2026-11-05');
assert.equal(lr.type, 'tender');
assert.equal(buyerType({ source: lr.source, funder: lr.funder, type: 'tender' })?.key, 'donor');
assert.throws(() => parseLuxdevList('<html></html>'), /layout changed/);

console.log('icpac + luxdev tests passed');
