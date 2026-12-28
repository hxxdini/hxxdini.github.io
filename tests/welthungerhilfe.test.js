import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseWhhTenders, parseWhhDeadline, parseWhhCountry, parseWhhOffice, parseWhhItems, resolveWhhOffices, whhRecords } from '../src/sources/welthungerhilfe.js';

// Deadline: date only (the page's time part is unreliable).
assert.equal(parseWhhDeadline('Response Deadline (CET): ­13.12.2026 11:12'), '2026-12-13');
assert.equal(parseWhhDeadline('Response Deadline (CET): 9.1.2027 04:01'), '2027-01-09');
assert.equal(parseWhhDeadline('Response Deadline (CET): '), null);
assert.equal(parseWhhDeadline('31.13.2026'), null);

// Country office comes from the contracting-authority field only.
assert.equal(parseWhhCountry('Contracting Authority: Welthungerhilfe Uganda'), 'Uganda');
assert.equal(parseWhhCountry('Contracting Authority: Welthungerhilfe, Pakistan'), 'Pakistan');
assert.equal(parseWhhCountry('Contracting Authority:'), null);

// Fixture: live page 2026-11-26, 15 calls (Ethiopia 2, Uganda 2, 4 with an
// empty authority, rest Haiti/Burkina Faso/Lebanon/Mali/Pakistan).
const html = readFileSync(new URL('./fixtures/welthungerhilfe-tenders.html', import.meta.url), 'utf8');
const recs = parseWhhTenders(html, '2026-11-26');
assert.equal(recs.length, 4);
assert.deepEqual(recs.map((r) => r.countries[0]).sort(), ['Ethiopia', 'Ethiopia', 'Uganda', 'Uganda']);
for (const r of recs) {
  assert.equal(r.type, 'tender');
  assert.equal(r.source, 'Welthungerhilfe');
  assert.match(r.url, /^https:\/\/eu\.eu-supply\.com\/.*PID=\d+/);
  assert.ok(!r.url.includes('&amp;'));
  assert.match(r.deadline, /^\d{4}-\d{2}-\d{2}$/);
  assert.equal(r.countries.length, 1);
}
const borehole = recs.find((r) => /Boreholes/.test(r.title));
assert.equal(borehole.deadline, '2026-12-08');
assert.equal(borehole.funder, 'Welthungerhilfe Uganda');

// Expired calls are dropped.
assert.equal(parseWhhTenders(html, '2026-12-01').length, 3);
// Missing container = layout change, not a silent zero.
assert.throws(() => parseWhhTenders('<html></html>'), /layout changed/);
// Empty list container is a clean zero.
assert.deepEqual(parseWhhTenders('<div class="tender__list"></div>'), []);

// Blank authority on the list -> office from the eu-supply detail page.
const fx = (f) => readFileSync(new URL(`./fixtures/${f}`, import.meta.url), 'utf8');
assert.equal(parseWhhOffice(fx('welthungerhilfe-detail-nepal.html')), 'Nepal'); // empty city line
assert.equal(parseWhhOffice(fx('welthungerhilfe-detail-jordan.html')), 'Jordan'); // city + office
assert.equal(parseWhhOffice('<div class="ctm-content-label">Office:</div><p> Kampala <br /> Welthungerhilfe Uganda </p>'), 'Uganda');
assert.equal(parseWhhOffice('<html>no office</html>'), null);
// Head-office call (PID 464471): Bonn address, no 'Welthungerhilfe <Country>' line.
const hq = '<div class="ctm-content-label">Office:</div>\n<p>\n  <br />\nDeutsche Welthungerhilfe e. V.        <br />\nFriedrich-Ebert-Strasse 1        <br />\n53173 Bonn        <br />\nGermany\n</p>';
assert.equal(parseWhhOffice(hq), 'Germany');
{
  const items = [{ url: 'u', title: 'Hygiene kits', office: null, deadline: '2027-01-21', published: '2026-12-22', pid: '464471' }];
  const errs = await resolveWhhOffices(items, { today: '2026-12-29', getDetail: async () => hq, pauseMs: 0 });
  assert.deepEqual(errs, []); // not partial
  assert.equal(whhRecords(items, '2026-12-29').length, 0); // outside East Africa
}

{
  const items = parseWhhItems(html);
  assert.equal(items.length, 15);
  const blanks = items.filter((it) => !it.office);
  assert.equal(blanks.length, 4);
  // Pretend the first open blank is a Uganda call, the second's detail fails,
  // the rest are Nepal. Closed blanks must not be fetched.
  const fetched = [];
  let n = 0;
  const errors = await resolveWhhOffices(items, {
    today: '2026-11-26',
    pauseMs: 0,
    getDetail: async (url) => {
      fetched.push(url);
      n += 1;
      if (n === 1) return '<div class="ctm-content-label">Office:</div><p><br /> Welthungerhilfe Uganda </p>';
      if (n === 2) throw new Error('HTTP 503');
      return fx('welthungerhilfe-detail-nepal.html');
    },
  });
  const openBlanks = blanks.filter((it) => it.deadline >= '2026-11-26');
  assert.equal(fetched.length, openBlanks.length);
  assert.equal(errors.length, 1);
  assert.match(errors[0], /HTTP 503/);
  // The resolved Uganda call now appears alongside the 4 list-page EA calls;
  // the failed one stays out.
  const recs2 = whhRecords(items, '2026-11-26');
  assert.equal(recs2.length, 5);
  assert.equal(recs2.filter((r) => r.countries[0] === 'Uganda').length, 3);
}

console.log('welthungerhilfe tests passed');
