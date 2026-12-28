// BidRadar bid toolkit (docs/toolkit/index.html): free, no login, runs in the
// browser. Checklist items come from PPDA's 2026 Standard Bidding Documents
// for open/restricted bidding (Supplies, Works, Non-Consultancy Services),
// Section 3 "Evaluation Methodology and Criteria" and the ITB clauses cited.
// Downloaded 2026-12-28 from ppda.go.ug/wp-content/uploads/2026/07/.
// Anything that is our own advice (planner lead times) is labelled as such.

export const SBD_SOURCES = {
  supplies: 'https://www.ppda.go.ug/download/standard-bidding-document-for-the-procurement-of-supplies-under-open-or-restricted-bidding/',
  works: 'https://www.ppda.go.ug/download/standard-bidding-document-of-works-under-open-or-restricted-bidding/',
  services: 'https://www.ppda.go.ug/download/standard-bidding-document-for-the-procurement-of-non-consultancy-services-under-open-or-restricted-bidding/',
};
export const SBD_INDEX = 'https://www.ppda.go.ug/standard-bidding-documents/';

// when: which bids need the item. type: supplies|works|services; who: company|individual|jv; ppda: registered with PPDA (true/false).
export const CHECKLIST = [
  { group: 'Eligibility', id: 'ppda-cert', text: 'PPDA certificate of registration (current)', when: { ppda: true }, ref: 'Section 3: eligibility' },
  { group: 'Eligibility', id: 'trading', text: 'Trading licence (or equivalent), copy', when: { ppda: false }, ref: 'Section 3: eligibility' },
  { group: 'Eligibility', id: 'incorp', text: 'Certificate of registration / incorporation (or equivalent), copy', when: { ppda: false }, ref: 'Section 3: eligibility' },
  { group: 'Eligibility', id: 'tax', text: 'Tax clearance certificate (URA) or equivalent', when: {}, ref: 'Section 3: eligibility' },
  { group: 'Eligibility', id: 'nssf', text: 'Social security (NSSF) contribution certificate or equivalent', when: {}, ref: 'Section 3: eligibility' },
  { group: 'Eligibility', id: 'id', text: 'National ID or passport, copy', when: { who: ['individual'] }, ref: 'Section 3: other eligibility documents', notWorks: true },
  { group: 'Eligibility', id: 'shares', text: 'Return of allotment of shares', when: { who: ['company', 'jv'] }, ref: 'Section 3: other eligibility documents', notWorks: true },
  { group: 'Eligibility', id: 'shareholder-ids', text: 'National IDs or passports of the majority shareholders, copies', when: { who: ['company', 'jv'] }, ref: 'Section 3: other eligibility documents', notWorks: true },
  { group: 'Eligibility', id: 'form20', text: 'Company Form 20 (directors and company secretary)', when: { who: ['company', 'jv'] }, ref: 'Section 3: other eligibility documents', notWorks: true },
  { group: 'Eligibility', id: 'jv-each', text: 'All the eligibility documents above, for every JV member', when: { who: ['jv'] }, ref: 'Section 3: JV' },
  { group: 'Eligibility', id: 'jv-agreement', text: 'JV agreement signed by all members: bid jointly, names the authorised representative, contract in the JV\'s name, jointly and severally liable', when: { who: ['jv'] }, ref: 'Section 3: JV; ITB 4' },
  { group: 'Forms (missing one = rejected)', id: 'submission-sheet', text: 'Bid Submission Sheet in the Section 4 format, completed and signed: description of what you offer, bid price, bid validity date (and your PPDA registration number if registered)', when: {}, ref: 'Section 3: administrative compliance; ITB 20' },
  { group: 'Forms (missing one = rejected)', id: 'beneficial', text: 'Beneficial ownership form', when: {}, ref: 'Section 3: administrative compliance' },
  { group: 'Forms (missing one = rejected)', id: 'price', text: 'Price schedule', when: { type: ['supplies'] }, ref: 'Section 3: administrative compliance' },
  { group: 'Forms (missing one = rejected)', id: 'price-activity', text: 'Price schedule and activity schedule', when: { type: ['works', 'services'] }, ref: 'Section 3: administrative compliance' },
  { group: 'Forms (missing one = rejected)', id: 'security', text: 'Bid security (on-demand bank guarantee, in UGX, original only, copies not accepted) or bid-securing declaration, as the Bid Data Sheet asks, on the Section 4 form', when: {}, ref: 'ITB: bid security' },
  { group: 'Forms (missing one = rejected)', id: 'ethics', text: 'Code of Ethical Conduct for Bidders and Providers, signed', when: {}, ref: 'Section 3; ITB 3.3' },
  { group: 'Forms (missing one = rejected)', id: 'eshs', text: 'ESHS Code of Conduct for contractor\'s personnel', when: { type: ['works', 'services'] }, ref: 'Section 3: administrative compliance' },
  { group: 'Forms (missing one = rejected)', id: 'poa', text: 'Power of attorney for the person signing: registered if signed in Uganda, notarised if signed abroad', when: { who: ['company', 'individual'] }, ref: 'Section 3; ITB: format and signing' },
  { group: 'Forms (missing one = rejected)', id: 'poa-jv', text: 'JV power of attorney signed by every member, naming the representative: registered if signed in Uganda, notarised if signed abroad', when: { who: ['jv'] }, ref: 'Section 3; ITB: format and signing' },
  { group: 'Technical', id: 'spec', text: 'Evidence your supplies meet Section 6 (brochures, data sheets, drawings) and a list of any deviations', when: { type: ['supplies'] }, ref: 'ITB: conformity of supplies' },
  { group: 'Technical', id: 'origin', text: 'Country-of-origin declarations in the price schedule', when: { type: ['supplies'] }, ref: 'ITB: eligibility of supplies' },
  { group: 'Technical', id: 'delivery', text: 'Delivery schedule that meets the one asked for, and a price that includes installation, training, commissioning where asked', when: { type: ['supplies'] }, ref: 'Section 3: responsiveness' },
  { group: 'Technical', id: 'method', text: 'Work method and programme (schedule), with drawings and charts', when: { type: ['works'] }, ref: 'Section 3: responsiveness' },
  { group: 'Technical', id: 'staff', text: 'CVs of key staff that meet the experience and qualifications in the table', when: { type: ['works'] }, ref: 'Section 3: personnel and equipment' },
  { group: 'Technical', id: 'equipment', text: 'Key equipment you will mobilise (owned or hired)', when: { type: ['works'] }, ref: 'Section 3: personnel and equipment' },
  { group: 'Technical', id: 'workplan', text: 'Work plan / activity schedule that meets the Terms of Reference', when: { type: ['services'] }, ref: 'Section 3: responsiveness' },
  { group: 'Technical', id: 'esmp', text: 'Environmental and Social Management Plan (where asked)', when: { type: ['works', 'services'] }, ref: 'Section 3: responsiveness' },
  { group: 'Technical', id: 'qualification', text: 'Qualification evidence asked in Section 3 (past contracts, turnover, etc.)', when: {}, ref: 'ITB: qualifications of the bidder' },
  { group: 'Technical', id: 'bds-other', text: 'Anything else listed in the Bid Data Sheet (samples, site visit certificate, etc.)', when: {}, ref: 'ITB: documents comprising the bid' },
  { group: 'Packing and delivery', id: 'sign-pages', text: 'Every page signed or initialled by the authorised signatory; corrections initialled too', when: {}, ref: 'ITB: format and signing' },
  { group: 'Packing and delivery', id: 'original-copies', text: 'One original marked "ORIGINAL" and the number of copies in the Bid Data Sheet, each marked "COPY"', when: {}, ref: 'ITB: format and signing' },
  { group: 'Packing and delivery', id: 'envelopes', text: 'Original and copies in separate sealed, marked envelopes, all inside one plain sealed envelope', when: {}, ref: 'ITB: sealing and marking' },
  { group: 'Packing and delivery', id: 'on-time', text: 'Delivered before the deadline: late bids are returned unopened', when: {}, ref: 'ITB: late bids' },
];

export function checklistFor({ type = 'supplies', who = 'company', ppda = false } = {}) {
  return CHECKLIST.filter((item) => {
    const w = item.when;
    if (w.type && !w.type.includes(type)) return false;
    if (w.who && !w.who.includes(who)) return false;
    if (w.ppda !== undefined && w.ppda !== ppda) return false;
    if (item.notWorks && type === 'works') return false;
    return true;
  });
}

// Date helpers shared by the page script (serialised with toString) and tests.
// All dates are 'YYYY-MM-DD' strings; working days skip Saturday and Sunday only.
export function addDays(iso, n) {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
export function addWorkingDays(iso, n) {
  const d = new Date(`${iso}T00:00:00Z`);
  const step = n < 0 ? -1 : 1;
  let left = Math.abs(n);
  while (left > 0) {
    d.setUTCDate(d.getUTCDate() + step);
    const day = d.getUTCDay();
    if (day !== 0 && day !== 6) left--;
  }
  return d.toISOString().slice(0, 10);
}

// PPDA SBD Bid Data Sheet: bid security valid "28 days beyond the bid validity date".
// Our own lead times are marked advice: true.
export function bidPlan({ deadline, validityDays = 0 }) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(deadline ?? '')) return null;
  const steps = [
    { date: addWorkingDays(deadline, -15), label: 'Get the bidding document; read the Bid Data Sheet and evaluation criteria', advice: true },
    { date: addWorkingDays(deadline, -12), label: 'Check your tax clearance, NSSF and PPDA/trading certificates are valid past the deadline; renew any that are not', advice: true },
    { date: addWorkingDays(deadline, -10), label: 'Send clarification questions in writing (check the last date in the Bid Data Sheet)', advice: true },
    { date: addWorkingDays(deadline, -8), label: 'Ask the bank or insurer for the bid security (if one is required); register the power of attorney', advice: true },
    { date: addWorkingDays(deadline, -3), label: 'Final checks: every page signed or initialled, copies made, envelopes sealed and marked', advice: true },
    { date: addWorkingDays(deadline, -1), label: 'Deliver early: late bids are returned unopened', advice: true },
    { date: deadline, label: 'Bid deadline', advice: false },
  ];
  const out = { steps };
  if (validityDays > 0) {
    out.validUntil = addDays(deadline, validityDays);
    out.securityUntil = addDays(out.validUntil, 28);
  }
  return out;
}

// iCalendar text for the plan (all-day events with a morning reminder).
export function planIcs(plan, title = 'Bid') {
  const esc = (s) => String(s).replace(/[\\;,]/g, (c) => `\\${c}`).replace(/\n/g, '\\n');
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
  const events = [...plan.steps.map((s) => [s.date, s.label]),
    ...(plan.securityUntil ? [[plan.securityUntil, 'Bid security must be valid until today (bid validity + 28 days)']] : [])]
    .map(([date, label], i) => {
      const d = date.replace(/-/g, '');
      const next = addDays(date, 1).replace(/-/g, '');
      return `BEGIN:VEVENT\r\nUID:bidradar-${d}-${i}@hxxdini.github.io\r\nDTSTAMP:${stamp}\r\nDTSTART;VALUE=DATE:${d}\r\nDTEND;VALUE=DATE:${next}\r\nSUMMARY:${esc(`${title}: ${label}`)}\r\nBEGIN:VALARM\r\nACTION:DISPLAY\r\nTRIGGER:-PT15H\r\nDESCRIPTION:${esc(label)}\r\nEND:VALARM\r\nEND:VEVENT`;
    });
  return `BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//BidRadar EA//Bid toolkit//EN\r\nCALSCALE:GREGORIAN\r\n${events.join('\r\n')}\r\nEND:VCALENDAR\r\n`;
}

// Client script: the functions above plus the page wiring. Nothing leaves the browser.
export function toolkitScript() {
  return `(() => {
const CHECKLIST = ${JSON.stringify(CHECKLIST)};
const SBD = ${JSON.stringify(SBD_SOURCES)};
${checklistFor.toString()}
${addDays.toString()}
${addWorkingDays.toString()}
${bidPlan.toString()}
${planIcs.toString()}
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const KEY = 'bidradar-checklist';
const saved = () => { try { return JSON.parse(localStorage.getItem(KEY) || '{}'); } catch { return {}; } };
function renderChecklist() {
  const opts = { type: $('ck-type').value, who: $('ck-who').value, ppda: $('ck-ppda').checked };
  const ticks = saved();
  const items = checklistFor(opts);
  const groups = [...new Set(items.map((i) => i.group))];
  $('ck-list').innerHTML = groups.map((g) => '<h3>' + esc(g) + '</h3><ul class="ck">' + items.filter((i) => i.group === g).map((i) =>
    '<li><label><input type="checkbox" data-id="' + i.id + '"' + (ticks[i.id] ? ' checked' : '') + '> ' + esc(i.text) + '</label> <span class="ref">' + esc(i.ref) + '</span></li>').join('') + '</ul>').join('');
  const done = items.filter((i) => ticks[i.id]).length;
  $('ck-progress').textContent = done + ' of ' + items.length + ' ready';
  $('ck-source').href = SBD[opts.type];
}
function renderPlan() {
  const plan = bidPlan({ deadline: $('pl-deadline').value, validityDays: Number($('pl-validity').value) || 0 });
  if (!plan) { $('pl-out').innerHTML = '<p class="notice">Pick the bid deadline to see your plan.</p>'; $('pl-ics').hidden = true; return; }
  const today = new Date().toISOString().slice(0, 10);
  $('pl-out').innerHTML = '<ol class="docs">' + plan.steps.map((s) => '<li' + (s.date < today ? ' class="past"' : '') + '><strong>' + s.date + '</strong>: ' + esc(s.label) + (s.advice ? '' : '') + '</li>').join('') + '</ol>' +
    (plan.securityUntil ? '<p><strong>Bid valid until ' + plan.validUntil + '.</strong> Bid security (or declaration) must be valid until <strong>' + plan.securityUntil + '</strong>: 28 days after bid validity, per the PPDA Bid Data Sheet.</p>' : '<p class="notice">Add the bid validity period (days) from the Bid Data Sheet to get the bid security expiry date.</p>');
  $('pl-ics').hidden = false;
  $('pl-ics').onclick = () => {
    const blob = new Blob([planIcs(plan, $('pl-title').value.trim() || 'Bid')], { type: 'text/calendar' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = 'bid-plan.ics'; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  };
}
['ck-type', 'ck-who', 'ck-ppda'].forEach((id) => $(id).addEventListener('change', renderChecklist));
$('ck-list').addEventListener('change', (e) => {
  const id = e.target?.dataset?.id; if (!id) return;
  const t = saved(); t[id] = e.target.checked; localStorage.setItem(KEY, JSON.stringify(t)); renderChecklist();
});
$('ck-reset').addEventListener('click', () => { localStorage.removeItem(KEY); renderChecklist(); });
$('ck-print').addEventListener('click', () => window.print());
['pl-deadline', 'pl-validity'].forEach((id) => $(id).addEventListener('input', renderPlan));
renderChecklist(); renderPlan();
})();`;
}

export const TOOLKIT_CSS = `.ck{list-style:none;padding:0;margin:0 0 14px}.ck li{padding:8px 0;border-bottom:1px solid var(--line)}.ck label{cursor:pointer}.ck input{transform:scale(1.2);margin-right:8px}.ref{display:block;margin-left:28px;color:var(--muted);font-size:12px}.form{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:12px;margin:12px 0}.form label{display:grid;gap:4px;font-size:13px;color:var(--muted)}.form select,.form input{padding:10px;border:1px solid var(--line);border-radius:8px;font:inherit;color:var(--ink);background:white}.check{display:flex!important;align-items:center;gap:8px}.past{color:var(--muted);text-decoration:line-through}h3{margin:16px 0 4px;font-size:15px}button.cta{border:0;cursor:pointer;font:inherit;font-weight:750}@media print{.mast,footer,.noprint{display:none}.panel{border:0}}`;
