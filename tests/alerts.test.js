import assert from 'node:assert/strict';
import { matchesProfile, planAlerts, buildAlertMessage, MAX_NEW } from '../src/alerts.js';

const row = (id, title, countries, deadline, extra = {}) => ({ id, title, summary: '', type: 'tender', deadline, countries: JSON.stringify(countries), ...extra });
const today = '2026-12-02';
const rows = [
  row('c1', 'Construction of a classroom block', ['Uganda'], '2026-12-20', { district: 'Arua' }),
  row('c2', 'Rehabilitation of boreholes', ['Uganda'], '2026-12-05', { district: 'Gulu' }),
  row('l1', 'Supply of laptops', ['Uganda'], '2026-12-15'),
  row('k1', 'Construction of a dispensary', ['Kenya'], '2026-12-18'),
  row('t1', 'Road works', ['Tanzania, United Republic of'], '2026-12-30'),
  row('g1', 'Grants for women-led CBOs', ['Uganda'], '2026-12-28', { type: 'grant' }),
  row('x1', 'Construction closing tomorrow', ['Uganda'], '2026-12-03'),
  row('x2', 'Construction already closed', ['Uganda'], '2026-11-30'),
];

// Profile matching
const builder = { id: 's1', countries: ['Uganda'], categories: ['construction'] };
assert.ok(matchesProfile(builder, rows[0]));
assert.ok(!matchesProfile(builder, rows[2]), 'laptops are ICT, not construction');
assert.ok(!matchesProfile(builder, rows[3]), 'Kenya not wanted');
assert.ok(matchesProfile(builder, rows[5]), 'categories narrow tenders only; grants pass when no type filter');
assert.ok(!matchesProfile({ ...builder, types: ['tender'] }, rows[5]));
assert.ok(matchesProfile({ countries: ['Tanzania'] }, rows[4]), 'country names are canonicalised');
assert.ok(matchesProfile({}, rows[3]), 'empty profile matches everything');
assert.ok(matchesProfile({ districts: ['arua'] }, rows[0]));
assert.ok(!matchesProfile({ districts: ['Arua'] }, rows[1]));

// First run: fresh matches, skip closed and closing-in-under-2-days
let plan = planAlerts(builder, rows, new Set(), today);
assert.deepEqual(plan.fresh.map((r) => r.id), ['c2', 'c1', 'g1'], 'sorted by deadline, x1/x2 skipped');
assert.equal(plan.reminders.length, 0);

// Later run: already sent -> no repeat; reminder exactly 3 days before deadline
plan = planAlerts(builder, rows, new Set(['c1', 'c2', 'g1']), today);
assert.equal(plan.fresh.length, 0);
assert.deepEqual(plan.reminders.map((r) => r.id), ['c2'], 'c2 closes 12-05 = today + 3');

// Same job listed twice (same title + deadline) -> one line; different deadline stays
const dupes = [row('d1', 'Civil Works for Road X', ['Uganda'], '2026-12-10'), row('d2', 'Civil works for road X ', ['Uganda'], '2026-12-10'), row('d3', 'Civil Works for Road X', ['Uganda'], '2026-12-12')];
assert.deepEqual(planAlerts(builder, dupes, new Set(), today).fresh.map((r) => r.id), ['d1', 'd3']);

// Message
const text = buildAlertMessage(builder, { fresh: [rows[0]], reminders: [rows[1]] });
assert.match(text, /1 new match for you/);
assert.match(text, /Closing in 3 days/);
assert.match(text, /lead\/c1\.html/);
assert.match(text, /Construction &amp; Civil Works, closes 20 Dec/);
assert.equal(buildAlertMessage(builder, { fresh: [], reminders: [] }), null);

// Cap and Telegram length limit
const many = Array.from({ length: 60 }, (_, i) => row(`m${i}`, `Construction of block ${i} `.padEnd(140, 'x'), ['Uganda'], '2026-12-20'));
plan = planAlerts(builder, many, new Set(), today);
assert.equal(plan.fresh.length, MAX_NEW);
assert.ok(buildAlertMessage(builder, plan).length <= 4096);
console.log('alerts tests passed');
