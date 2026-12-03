import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  parseGujList, parseGujDetail, parseAdvertDeadline, parseCardDate, toRecord,
} from '../src/sources/greatugandajobs.js';

assert.equal(parseCardDate('Wednesday, December 30 2026'), '2026-12-30');
assert.equal(parseCardDate('Monday, November 2 2026'), '2026-11-02');
assert.equal(parseCardDate(''), null);

// Advert deadline: submission date, never the bid-opening date.
assert.equal(parseAdvertDeadline('Deadline for submission 4th December 2026 at 1500hrs.Bid opening will be on 8th December 2026'), '2026-12-04');
assert.equal(parseAdvertDeadline('Bids must be submitted to the PDU on or before 15th December, 2026 at 10:00am.'), '2026-12-15');
assert.equal(parseAdvertDeadline('The deadline for submission of bids is December 9, 2026'), '2026-12-09');
assert.equal(parseAdvertDeadline('Closing date: 11/12/2026'), '2026-12-11');
assert.equal(parseAdvertDeadline('Bid opening: 20th Dec 2026'), null);
assert.equal(parseAdvertDeadline('Deadline: bids opening on 5th January 2027'), null);

// Fixture: live "Tenders in Uganda" category page 2026-12-03, 20 cards, newest
// first. Open on 2026-12-03: 6 cards, minus the ERA licence-application notice
// (not a tender) = 5.
const html = readFileSync(new URL('./fixtures/greatugandajobs-tenders.html', import.meta.url), 'utf8');
const cards = parseGujList(html, '2026-12-03');
assert.equal(cards.length, 5);
assert.ok(!cards.some((c) => /Intended Application/i.test(c.rawTitle)));
for (const c of cards) {
  assert.match(c.url, /^https:\/\/www\.greatugandajobs\.com\/jobs\/job-detail\/job-.+-\d+$/);
  assert.match(c.cardDeadline, /^\d{4}-\d{2}-\d{2}$/);
  assert.ok(c.buyer);
}
assert.equal(new Set(cards.map((c) => c.jobId)).size, 5);
const nita = cards.find((c) => c.jobId === '111204');
assert.equal(nita.cardDeadline, '2026-12-30');
assert.equal(nita.buyer, 'National Information Technology Authority- Uganda (NITA-U)');
assert.match(nita.title, /^Request for Proposals Information Systems/);
assert.ok(!/tender at/i.test(nita.title));
// Logo title is lower-case; the title tail gives the proper buyer name.
assert.equal(cards.find((c) => c.jobId === '111201').buyer, 'Ibanda Secondary School');
// Expired cards drop out.
assert.equal(parseGujList(html, '2026-12-04').length, 4);

// Detail fixture (Ibanda SS): card says Dec 8 (bid opening), advert says
// "Deadline for submission 4th December 2026" -> the advert wins.
const detail = readFileSync(new URL('./fixtures/greatugandajobs-detail.html', import.meta.url), 'utf8');
const text = parseGujDetail(detail);
assert.match(text, /^Suitable bidders are invited/);
const ibanda = toRecord(cards.find((c) => c.jobId === '111201'), text, '2026-12-03');
assert.equal(ibanda.deadline, '2026-12-04');
assert.equal(ibanda.raw.deadlineFrom, 'advert');
assert.equal(ibanda.source, 'Great Uganda Jobs tenders');
assert.equal(ibanda.type, 'tender');
assert.deepEqual(ibanda.countries, ['Uganda']);
assert.equal(ibanda.funder, 'Ibanda Secondary School');
// Advert deadline already past -> closed, dropped.
assert.equal(toRecord(cards.find((c) => c.jobId === '111201'), text, '2026-12-05'), null);
// No advert text -> card deadline stands.
assert.equal(toRecord(nita, '', '2026-12-03').deadline, '2026-12-30');
// An advert date later than the card is ignored (card is the source's field).
assert.equal(toRecord(nita, 'Deadline for submission 10th January 2027', '2026-12-03').deadline, '2026-12-30');

assert.throws(() => parseGujList('<html><body>nothing</body></html>'), /layout changed/);

console.log('greatugandajobs ok');
