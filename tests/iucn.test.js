import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  iucnCountries, iucnRowCountries, iucnLocalDate, iucnDeadlineIso, openEastAfricaIucn, toIucnRecord, PORTAL_URL,
} from '../src/sources/iucn.js';
import { buyerType } from '../src/buyer-type.js';

// Live IUCN procurement portal public list (2026-12-31), trimmed to 18 rows:
// every 'awaiting_proposals' row that day (2 Kenya, the rest Switzerland,
// Zimbabwe, Latin America, Thailand, blank/home-based) plus closed EA rows
// (multi-country, region-only, Tanzania, Uganda, Rwanda, Ethiopia).
// Purchaser names redacted.
const rows = JSON.parse(readFileSync(new URL('./fixtures/iucn-public-list.json', import.meta.url), 'utf8'));
const TODAY = '2026-12-31';
assert.equal(rows.length, 18);

// Country names as IUCN writes them.
assert.deepEqual(iucnCountries('Tanzania, United Republic of'), ['Tanzania']);
assert.deepEqual(iucnCountries('Kenya, Tanzania and Uganda'), ['Uganda', 'Kenya', 'Tanzania']);
assert.deepEqual(iucnCountries('Eastern and Southern Africa Region'), []);
assert.deepEqual(iucnCountries('Sudan'), []);
assert.deepEqual(iucnCountries('South Sudan'), ['South Sudan']);
assert.deepEqual(iucnCountries('Congo'), []);
assert.deepEqual(iucnCountries('Congo, The Democratic Republic of the'), ['Congo, Democratic Republic of']);
assert.deepEqual(iucnCountries('Remote'), []);
// Blank country field falls back to the issuing office; HQ gives nothing.
assert.deepEqual(iucnRowCountries({ country_of_performance: '', nav_company: 'ESARO Rwanda' }), ['Rwanda']);
assert.deepEqual(iucnRowCountries({ country_of_performance: '', nav_company: 'IUCN Headquarters' }), []);
// The country field wins over the office: a US-office tender performed in Uganda is Uganda.
assert.deepEqual(iucnRowCountries({ country_of_performance: 'Uganda', nav_company: 'US United States' }), ['Uganda']);
assert.deepEqual(iucnRowCountries({ country_of_performance: 'Zimbabwe', nav_company: 'ESARO Kenya' }), []);

// Deadlines are UTC; 20:59Z = 23:59 in Nairobi, 21:59Z = 23:59 in Kigali.
assert.equal(iucnLocalDate('2026-12-31T20:59:00Z', 'Kenya'), '2026-12-31');
assert.equal(iucnLocalDate('2026-12-31T21:59:00Z', 'Rwanda'), '2026-12-31');
assert.equal(iucnLocalDate('2026-12-31T21:30:00Z', 'Kenya'), '2027-01-01');
assert.equal(iucnLocalDate(null, 'Kenya'), null);
assert.equal(iucnLocalDate('not a date', 'Kenya'), null);
// Pre-qualified tenders use the pre-qualification deadline.
assert.equal(iucnDeadlineIso({ requires_pre_qualification: true, pre_qualification_response_deadline: 'A', tech_financial_response_deadline: 'B' }), 'A');
assert.equal(iucnDeadlineIso({ requires_pre_qualification: false, pre_qualification_response_deadline: 'A', tech_financial_response_deadline: 'B' }), 'B');

const open = openEastAfricaIucn(rows, TODAY);
assert.deepEqual(open.map((r) => r.title).sort(), ['Designing & Printing of CRF Training Manuals', 'Enterprise Innovation N. Kenya']);
assert.ok(open.every((r) => r.countries.join() === 'Kenya'));
// Next day: the 31 Dec tender has closed; the 8 Jan one is still open.
assert.deepEqual(openEastAfricaIucn(rows, '2027-01-01').map((r) => r.title), ['Designing & Printing of CRF Training Manuals']);
// Closed stages are never open, even with a future deadline.
const designing = rows.find((r) => r.short_title.startsWith('Designing'));
assert.equal(openEastAfricaIucn([{ ...designing, stage: 'technical_evaluation' }], TODAY).length, 0);
assert.equal(openEastAfricaIucn([{ ...designing, stage: 'terminated' }], TODAY).length, 0);
// No deadline = skipped (never invented); duplicates collapse.
assert.equal(openEastAfricaIucn([{ ...designing, tech_financial_response_deadline: null }], TODAY).length, 0);
assert.equal(openEastAfricaIucn([...rows, ...rows], TODAY).length, 2);
// Multi-country EA tender keeps all its EA countries.
const multi = openEastAfricaIucn([{ ...designing, country_of_performance: 'Kenya, Tanzania and Uganda' }], TODAY);
assert.deepEqual(multi[0].countries, ['Uganda', 'Kenya', 'Tanzania']);

const item = open.find((r) => r.title.startsWith('Designing'));
assert.equal(item.deadline, '2027-01-08');
const rec = toIucnRecord(item);
assert.equal(rec.source, 'IUCN procurement portal');
assert.equal(rec.type, 'tender');
assert.equal(rec.funder, 'IUCN');
assert.equal(rec.url, PORTAL_URL);
assert.equal(rec.deadline, '2027-01-08');
assert.deepEqual(rec.countries, ['Kenya']);
assert.match(rec.summary, /IUCN open tender \(IUCN-26-12-.*\) for Kenya, issued by ESARO Kenya\./);
assert.match(rec.summary, /Category: /);
assert.equal(rec.ea_relevant, true);
assert.equal(buyerType(rec).key, 'ngo');
// Distinct ids per tender.
const ids = open.map(toIucnRecord).map((r) => r.id);
assert.equal(new Set(ids).size, 2);

console.log('iucn: ok');
