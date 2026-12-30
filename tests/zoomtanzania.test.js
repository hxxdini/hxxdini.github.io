import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseZoomDate, parseZoomList, parseZoomDetail, zoomCountry, toZoomRecord } from '../src/sources/zoomtanzania.js';
import { buyerType } from '../src/buyer-type.js';

const fx = (name) => readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8');

assert.equal(parseZoomDate('15/01/2027'), '2027-01-15'); // dd/mm
assert.equal(parseZoomDate('Wednesday, 18 November 2026, at 17:00 HRS.'), '2026-11-18');
assert.equal(parseZoomDate('21 September 2026 at or before 5:00 p.m.'), '2026-09-21');
assert.equal(parseZoomDate('18th December 2026'), '2026-12-18');
assert.equal(parseZoomDate('December 18, 2026'), '2026-12-18');
assert.equal(parseZoomDate('Sept 3, 2026'), '2026-09-03');
assert.equal(parseZoomDate('2027-01-15'), '2027-01-15');
assert.equal(parseZoomDate('40/13/2026'), null);
assert.equal(parseZoomDate('31/02/2027'), null);
assert.equal(parseZoomDate('Septembre 3 2026'), null);
assert.equal(parseZoomDate('TBC'), null);

assert.equal(zoomCountry('Dar es salaam'), 'Tanzania');
assert.equal(zoomCountry(''), 'Tanzania'); // site scope
assert.equal(zoomCountry('Lusaka'), null);

// Live list 2026-12-30: 3 cards (SCCULT consultancy, Twiga Cement EOI, Exim Bank EOI).
const cards = parseZoomList(fx('zoomtanzania-list.html'));
assert.equal(cards.length, 3);
assert.deepEqual(cards.map((c) => c.id), ['156877', '151660', '144182']);
assert.equal(cards[0].buyer, 'SCCULT (1992) Ltd');
assert.equal(cards[0].category, 'Consultants');
assert.equal(cards[0].kind, 'Private Tender');
assert.equal(cards[0].location, 'Dar es salaam');
assert.match(cards[0].url, /^https:\/\/www\.zoomtanzania\.net\/tenders\/consultants\/wfee-national-coordinator/);
assert.equal(cards[1].buyer, 'Twiga Cement');
assert.equal(cards[2].buyer, 'Exim Bank Tanzania');

// Deadline comes from the advert, never the site's Closing date field.
const open = parseZoomDetail(fx('zoomtanzania-detail-open.html'));
assert.deepEqual(open, { deadline: '2027-01-15', posted: '2026-12-28', expired: false });
// Exim: site field 2026-09-17 is the clarification deadline; advert says 21 Sep.
assert.equal(parseZoomDetail(fx('zoomtanzania-detail-exim.html')).deadline, '2026-09-21');
// Twiga: site field 2026-12-18, advert 18 November 2026.
const twiga = parseZoomDetail(fx('zoomtanzania-detail-twiga.html'));
assert.equal(twiga.deadline, '2026-11-18');
assert.equal(twiga.expired, true);
// No advert deadline = null (skipped by the fetcher), even with a site field.
assert.equal(parseZoomDetail('<p class="title-info">Tender ID</p><p class="details-info">1</p><p class="title-info">Closing date</p><p class="details-info">2027-02-01</p><p>Send your bid soon.</p>').deadline, null);

const rec = toZoomRecord(cards[0], open, 'Tanzania');
assert.equal(rec.type, 'tender');
assert.equal(rec.source, 'Zoom Tanzania tenders');
assert.deepEqual(rec.countries, ['Tanzania']);
assert.equal(rec.deadline, '2027-01-15');
assert.equal(rec.funder, 'SCCULT (1992) Ltd');
assert.match(rec.summary, /^Consultancy call from SCCULT/);
assert.equal(buyerType({ source: rec.source, funder: rec.funder, countries: rec.countries }).label, 'Private company');

assert.throws(() => parseZoomList('<html></html>'), /layout changed/);
assert.throws(() => parseZoomDetail('<html></html>'), /layout changed/);
console.log('zoomtanzania tests passed');
