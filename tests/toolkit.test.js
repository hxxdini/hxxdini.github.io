import assert from 'node:assert/strict';
import { checklistFor, addDays, addWorkingDays, bidPlan, planIcs, toolkitScript, CHECKLIST } from '../src/toolkit.js';

const ids = (o) => checklistFor(o).map((i) => i.id);

// Unique ids (they key the saved ticks in localStorage).
assert.equal(new Set(CHECKLIST.map((i) => i.id)).size, CHECKLIST.length);

// PPDA-registered bidders send the PPDA certificate instead of trading licence + incorporation.
assert.ok(ids({ ppda: true }).includes('ppda-cert'));
assert.ok(!ids({ ppda: true }).includes('trading'));
assert.ok(ids({ ppda: false }).includes('trading') && ids({ ppda: false }).includes('incorp'));

// Everyone: tax, NSSF, submission sheet, beneficial ownership, bid security, ethics code.
for (const type of ['supplies', 'works', 'services']) for (const who of ['company', 'individual', 'jv']) {
  const list = ids({ type, who });
  for (const id of ['tax', 'nssf', 'submission-sheet', 'beneficial', 'security', 'ethics', 'sign-pages', 'envelopes', 'on-time']) assert.ok(list.includes(id), `${type}/${who} missing ${id}`);
}
// Type-specific forms.
assert.ok(ids({ type: 'supplies' }).includes('price') && !ids({ type: 'supplies' }).includes('eshs'));
assert.ok(ids({ type: 'works' }).includes('price-activity') && ids({ type: 'works' }).includes('eshs') && ids({ type: 'works' }).includes('staff'));
assert.ok(ids({ type: 'services' }).includes('workplan') && !ids({ type: 'services' }).includes('staff'));
// Company "other documents" are in the Supplies and Services SBDs, not Works.
assert.ok(ids({ type: 'supplies', who: 'company' }).includes('form20'));
assert.ok(!ids({ type: 'works', who: 'company' }).includes('form20'));
assert.ok(ids({ type: 'services', who: 'individual' }).includes('id'));
// JV gets the JV agreement and the JV power of attorney instead of the single one.
assert.ok(ids({ who: 'jv' }).includes('jv-agreement') && ids({ who: 'jv' }).includes('poa-jv') && !ids({ who: 'jv' }).includes('poa'));

// Dates.
assert.equal(addDays('2027-01-29', 3), '2027-02-01');
assert.equal(addWorkingDays('2027-02-01', -1), '2027-01-29'); // Monday -> Friday
assert.equal(addWorkingDays('2027-01-29', 1), '2027-02-01');
assert.equal(addWorkingDays('2027-02-01', -5), '2027-01-25');
assert.equal(bidPlan({ deadline: 'soon' }), null);
const plan = bidPlan({ deadline: '2027-02-01', validityDays: 120 });
assert.equal(plan.steps.at(-1).date, '2027-02-01');
assert.equal(plan.steps.at(-2).date, '2027-01-29');
assert.ok(plan.steps.every((s, i, a) => i === 0 || a[i - 1].date <= s.date));
assert.equal(plan.validUntil, '2027-06-01');
assert.equal(plan.securityUntil, '2027-06-29'); // validity + 28 days (PPDA BDS)
assert.equal(bidPlan({ deadline: '2027-02-01' }).securityUntil, undefined);

const ics = planIcs(plan, 'Desks; Pakwach, DLG');
assert.ok(ics.startsWith('BEGIN:VCALENDAR\r\n') && ics.endsWith('END:VCALENDAR\r\n'));
assert.equal(ics.match(/BEGIN:VEVENT/g).length, plan.steps.length + 1);
assert.ok(ics.includes('DTSTART;VALUE=DATE:20270201') && ics.includes('DTSTART;VALUE=DATE:20270629'));
assert.ok(ics.includes('SUMMARY:Desks\\; Pakwach\\, DLG: Bid deadline'));

// The page script parses and carries no closing script tag.
assert.doesNotThrow(() => new Function(toolkitScript()));
assert.ok(!/<\/script/i.test(toolkitScript()));

console.log('toolkit tests passed');
