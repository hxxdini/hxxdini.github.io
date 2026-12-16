import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseMabumbePage, openFreeRows, toMabumbeRecord, countryForLocation } from '../src/sources/mabumbe.js';

const fixture = (name) => readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8');

// Location -> country: Tanzanian regions/towns only; Zambia/unknown dropped.
assert.equal(countryForLocation('Dar es Salaam'), 'Tanzania');
assert.equal(countryForLocation('Geita, Kahama'), 'Tanzania');
assert.equal(countryForLocation('Kenya'), 'Kenya');
assert.equal(countryForLocation('Lusaka'), null);
assert.equal(countryForLocation(''), null);

// Page 1, 2026-12-16: 12 cards, 9 members-only (buyer hidden), 3 free.
const cards = parseMabumbePage(fixture('mabumbe-tenders.html'));
assert.equal(cards.length, 12);
assert.equal(cards.filter((c) => c.locked).length, 9);
for (const c of cards) {
  assert.match(c.jobId, /^\d+$/);
  assert.match(c.url, /^https:\/\/mabumbe\.net\/tenders\/[a-z0-9-]+\/$/);
  assert.match(c.deadline, /^\d{4}-\d{2}-\d{2}$/);
  assert.ok(c.location, 'every card has a location');
  if (c.locked) assert.equal(c.buyer, null, 'locked cards carry no buyer');
}

const open = openFreeRows(cards, '2026-12-16');
assert.equal(open.length, 3, 'free + open only; members-only cards skipped');
const recs = open.map(toMabumbeRecord);
for (const r of recs) {
  assert.equal(r.source, 'Mabumbe (Tanzania tenders)');
  assert.equal(r.type, 'tender');
  assert.deepEqual(r.countries, ['Tanzania']);
  assert.ok(r.funder, 'free cards name the buyer');
  assert.ok(!/&#|&amp;/.test(r.title + r.funder));
}
const uzikwasa = recs.find((r) => /UZIKWASA/.test(r.title));
assert.equal(uzikwasa.funder, 'UZIKWASA');
assert.equal(uzikwasa.deadline, '2026-12-31');
assert.match(uzikwasa.summary, /Consultancy call from UZIKWASA, Tanga, Tanzania/);
assert.equal(recs.filter((r) => r.funder === 'SWISSAID Tanzania').length, 2);

// The day after the SWISSAID calls close, only UZIKWASA is left.
assert.equal(openFreeRows(cards, '2026-12-18').length, 1);

// Page 5: the free HelpAge calls closed on 30 Nov; nothing free is open.
const p5 = parseMabumbePage(fixture('mabumbe-tenders-p5.html'));
assert.equal(p5.length, 12);
assert.equal(openFreeRows(p5, '2026-12-16').length, 0);
assert.ok(p5.some((c) => c.deadline >= '2026-12-16'), 'a locked long-deadline card keeps paging going');

// No cards at all = layout change, not a silent zero.
assert.throws(() => parseMabumbePage('<html><body>nothing</body></html>'), /layout changed/);

console.log('mabumbe tests passed');
