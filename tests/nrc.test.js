import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  nrcDate, decodeEntities, parseNrcList, nrcCardCountries, detectNrcCountries,
  extractNrcDetail, extractNrcDeadline, toNrcRecord, NO_DEADLINE_MAX_AGE_DAYS,
} from '../src/sources/nrc.js';

const list = readFileSync(new URL('./fixtures/nrc-tenders.html', import.meta.url), 'utf8');
const detailHtml = readFileSync(new URL('./fixtures/nrc-detail-rdc-ituri.html', import.meta.url), 'utf8');

assert.equal(nrcDate('17. Dec 2026'), '2026-12-17');
assert.equal(nrcDate('3. Jan 2027'), '2027-01-03');
assert.equal(nrcDate('soon'), null);
assert.equal(decodeEntities('hygi&#xE8;ne &amp; d&#x27;offre'), "hygiène & d'offre");

// Live list 2026-12-26: 7 cards (Jordan, 3 DRC, IDMC ×2, Syria).
const cards = parseNrcList(list);
assert.equal(cards.length, 7);
assert.deepEqual(cards[0].tags, ['Jordan']);
assert.equal(cards[1].published, '2026-12-17');
assert.match(cards[1].title, /hygiène, éducation/);
for (const c of cards) assert.match(c.url, /^https:\/\/www\.nrc\.no\/tender\//);

// Country: tag first (Jordan = out of scope), else title; Syria/IDMC out.
const ea = cards.filter((c) => nrcCardCountries(c).length);
assert.equal(ea.length, 3);
for (const c of ea) assert.deepEqual(nrcCardCountries(c), ['DR Congo']);
assert.deepEqual(nrcCardCountries({ title: 'Kenya office in Dadaab', tags: ['Jordan'] }), []);
assert.deepEqual(detectNrcCountries('Supply of NFIs in Baidoa, Somalia'), ['Somalia']);
assert.deepEqual(detectNrcCountries('Sudan cash programme'), [], 'Sudan is not East Africa');
assert.deepEqual(detectNrcCountries('Soudan du Sud - Juba'), ['South Sudan']);
assert.deepEqual(detectNrcCountries('Appel d’offre Sud Kivu – RDC'), ['DR Congo']);

// Detail page: published date + description, attachment names cut from the summary.
const detail = extractNrcDetail(detailHtml);
assert.equal(detail.published, '2026-12-17');
assert.match(detail.body, /invite les soumissionnaires/);
assert.equal(extractNrcDeadline(detail.body), null, 'no deadline in the prose → null, never invented');

// Deadline phrasing (English + French) when NRC does put it in the prose.
assert.equal(extractNrcDeadline('Les offres doivent parvenir au plus tard le 15 janvier 2027 à 16h00.'), '2027-01-15');
assert.equal(extractNrcDeadline('Date limite de soumission : 9 février 2027'), '2027-02-09');
assert.equal(extractNrcDeadline('Deadline for submission: 20 January 2027 at 17:00 EAT.'), '2027-01-20');
assert.equal(extractNrcDeadline('Bids must be received not later than 1st February 2027'), '2027-02-01');

const rec = toNrcRecord(cards[1], detail, '2026-12-26');
assert.equal(rec.source, 'Norwegian Refugee Council (NRC)');
assert.equal(rec.funder, 'Norwegian Refugee Council (NRC)');
assert.equal(rec.type, 'tender');
assert.deepEqual(rec.countries, ['DR Congo']);
assert.equal(rec.deadline, null, 'publish date must not leak in as a deadline');
assert.equal(rec.published_at, '2026-12-17');
assert.match(rec.summary, /ITURI - RDC\. Tender by the Norwegian Refugee Council/);
assert.ok(!/\.pdf|KB|MB/.test(rec.summary), rec.summary);

// Out of scope / closed.
assert.equal(toNrcRecord(cards[0], null, '2026-12-26'), null, 'Jordan');
assert.equal(toNrcRecord(cards[5], null, '2026-12-26'), null, 'Syria');
const old = { ...cards[1], published: '2026-10-01' };
assert.equal(toNrcRecord(old, null, '2026-12-26'), null, `no deadline and > ${NO_DEADLINE_MAX_AGE_DAYS} days old`);
const closed = toNrcRecord(cards[1], { published: '2026-12-17', body: 'Deadline: 20 December 2026.' }, '2026-12-26');
assert.equal(closed, null, 'past deadline in the prose → closed');
const dated = toNrcRecord(old, { published: '2026-10-01', body: 'Deadline: 20 January 2027.' }, '2026-12-26');
assert.equal(dated.deadline, '2027-01-20', 'a real future deadline keeps an older notice');

// Every live record from the fixture day: the 3 DRC framework tenders.
const recs = cards.map((c) => toNrcRecord(c, null, '2026-12-26')).filter(Boolean);
assert.equal(recs.length, 3);
assert.equal(new Set(recs.map((r) => r.id)).size, 3);

console.log('nrc tests passed');
