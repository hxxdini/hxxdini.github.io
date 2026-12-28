import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import * as XLSX from 'xlsx';
import { currentFinancialYear, parsePlanRows, tenderedOcids, planItemsUrl } from '../src/sources/uganda_plans.js';
import { savePlans, upcomingRows, isFresh, refreshPlans, lastGoodFetch } from '../src/plans.js';
import { groupUpcoming, ugxShort, upcomingBuyerPath } from '../src/upcoming.js';

// Live PPDA GPP plan download (Civil Aviation Authority, FY 2026-2027, 2026-12-28).
// The file's compound-document header is slightly broken; SheetJS must still read it.
const wb = XLSX.read(readFileSync(new URL('./fixtures/gpp-plan-caa-2026-2027.xls', import.meta.url)), { type: 'buffer' });
const rows = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, defval: '' });

assert.equal(currentFinancialYear('2026-12-28'), '2026-2027');
assert.equal(currentFinancialYear('2027-06-30'), '2026-2027');
assert.equal(currentFinancialYear('2027-07-01'), '2027-2028');
assert.equal(planItemsUrl(2885, '2026-2027'), 'https://cdn.ppda.go.ug/api/planning/fetch-plan-items?plan_id=2885&fy=2026-2027');

const items = parsePlanRows(rows, { fy: '2026-2027', planId: 2885 });
assert.ok(items.length > 300, `parsed ${items.length}`);
const xray = items.find((i) => i.id === '284134');
assert.deepEqual(xray, {
  id: '284134', ocid: 'ocds-rdvc92-281784268083', financial_year: '2026-2027', plan_id: 2885,
  entity: 'Civil Aviation Authority', subject: 'X-Ray equipment maintenance', procurement_type: 'Non-Consultancy Services',
  method: 'Open Domestic Bidding', estimated_amount: 806600000, sector: 'Works and Transport',
  funding_source: 'Internally Generated Funds', district: null, region: null,
});
assert.ok(items.every((i) => /^\d+$/.test(i.id) && i.subject.length >= 3 && i.entity === 'Civil Aviation Authority'));
assert.throws(() => parsePlanRows([['nothing here']], { fy: '2026-2027', planId: 1 }), /header row not found/);

// District from the entity name, like the tender sources.
const dlg = parsePlanRows([['id', 'OCDS id', 'Subject Of Procurement', 'Procurement Type', 'Procurement Method', 'Estimated Amount', 'sector', 'funding_source', 'PDE'],
  [1, 'ocds-x-1', 'Construction of a 2 stance VIP latrine', 'Works', 'Micro Procurement', 15300000, 'Education', 'Government of Uganda', 'Pakwach District Local Government'],
  ['', '', '', '', '', '', '', '', '']], { fy: '2026-2027', planId: 9 });
assert.equal(dlg.length, 1);
assert.equal(dlg[0].district, 'Pakwach');
assert.equal(dlg[0].region, 'West Nile');

// OCDS: any tag past 'planning' means it went to tender.
const done = tenderedOcids({ releases: [
  { ocid: 'a', tag: ['planning'] }, { ocid: 'b', tag: ['planning', 'tender'] }, { ocid: 'c', tag: ['planning', 'tender', 'award', 'contract'] },
] });
assert.deepEqual([...done].sort(), ['b', 'c']);
assert.throws(() => tenderedOcids({}), /no releases/);

// Saving: tendered lines are kept but not shown; lines gone from a re-read plan drop off.
const db = new DatabaseSync(':memory:');
const line = (id, ocid, extra = {}) => ({ id, ocid, financial_year: '2026-2027', plan_id: 9, entity: 'Pakwach District Local Government', subject: `Item ${id}`, procurement_type: 'Works', method: 'Open Domestic Bidding', estimated_amount: 1e6, sector: null, funding_source: null, district: 'Pakwach', region: 'West Nile', ...extra });
const s1 = savePlans(db, { fy: '2026-2027', plans: [{ id: 9 }], items: [line('1', 'o1'), line('2', 'o2'), line('3', 'o3')], tendered: new Set(['o2']) }, '2026-12-28T00:00:00.000Z');
assert.deepEqual(s1, { planned: 2, tendered: 1, dropped: 0, added: 3 });
assert.deepEqual(upcomingRows(db).map((r) => r.id), ['1', '3']);
const s2 = savePlans(db, { fy: '2026-2027', plans: [{ id: 9 }], items: [line('1', 'o1')], tendered: new Set() }, '2026-12-29T00:00:00.000Z');
assert.equal(s2.dropped, 1);
assert.deepEqual(upcomingRows(db).map((r) => r.id), ['1']);
assert.equal(lastGoodFetch(db), '2026-12-29T00:00:00.000Z');

// Freshness gate: once a day.
assert.equal(isFresh(null), false);
assert.equal(isFresh('2026-12-28T00:00:00Z', new Date('2026-12-28T19:00:00Z')), true);
assert.equal(isFresh('2026-12-28T00:00:00Z', new Date('2026-12-28T21:00:00Z')), false);

// A failed download is reported, not thrown, and doesn't count as a good fetch.
const failed = await refreshPlans(db, { force: true, fetcher: async () => { throw new Error('boom'); } });
assert.deepEqual(failed, { name: 'Uganda procurement plans (PPDA GPP)', fetched: 0, added: 0, error: 'boom' });
assert.equal(lastGoodFetch(db), '2026-12-29T00:00:00.000Z');
assert.deepEqual(upcomingRows(db).map((r) => r.id), ['1']);

// Grouping for the pages.
const g = groupUpcoming([
  line('1', 'o1', { procurement_type: 'Supplies', estimated_amount: 5e6 }),
  line('2', 'o2', { procurement_type: 'Works', estimated_amount: 2e6 }),
  line('3', 'o3', { procurement_type: 'Works', estimated_amount: 9e6 }),
  line('4', 'o4', { entity: 'Civil Aviation Authority', district: null, region: null }),
]);
assert.equal(g.total, 4);
assert.equal(g.fy, '2026-2027');
assert.deepEqual(g.buyers.map((b) => b.entity), ['Pakwach District Local Government', 'Civil Aviation Authority']);
assert.deepEqual(g.buyers[0].byType.map((t) => [t.type, t.items.map((i) => i.id)]), [['Works', ['3', '2']], ['Supplies', ['1']]]);
assert.deepEqual(g.districts.map((d) => [d.district, d.count, d.buyers]), [['Pakwach', 3, ['Pakwach District Local Government']]]);
assert.equal(upcomingBuyerPath('National Water & Sewerage Corporation'), 'tenders/uganda/upcoming/national-water-sewerage-corporation.html');
assert.equal(ugxShort(806600000), 'UGX 807M');
assert.equal(ugxShort(4973492000), 'UGX 4.97B');
assert.equal(ugxShort(22900000), 'UGX 22.9M');
assert.equal(ugxShort(0), null);

console.log('uganda-plans tests passed');
