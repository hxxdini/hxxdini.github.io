import * as XLSX from 'xlsx';
import { parseUgandaDistrict } from '../uganda-districts.js';

// Uganda procurement plans ("upcoming tenders") from PPDA's Government
// Procurement Portal (gpp.ppda.go.ug/public/procurement-plans). Every public
// body files an annual plan of what it will buy; each line becomes a tender
// later in the year. All three endpoints are public (no login):
//
//   GET  /planning/fetch-plans?fy=YYYY-YYYY
//        -> { data: [{ id, pde, entries_count }] }  one plan per entity
//   GET  /planning/fetch-plan-items?plan_id=<id>&fy=<fy>
//        -> .xls of the plan's open-competition lines: id, OCDS id, subject,
//           type, method, estimated amount, sector, funding source, PDE
//   POST /open-data/v2/ocds/exports {fy, format:'json'} -> poll -> download
//        -> PPDA's official OCDS release package (CC BY 4.0). Planning-only
//           releases carry no title, but the tag list tells us which plan
//           lines already went to tender, so they drop off the upcoming list.
//
// The plan .xls files have a slightly broken compound-document header that
// some readers reject; SheetJS reads them fine.
export const API = 'https://cdn.ppda.go.ug/api';
export const PLANS_PAGE = 'https://gpp.ppda.go.ug/public/procurement-plans';
export const SOURCE = 'Uganda procurement plans (PPDA GPP)';
const UA = 'BidRadar/1.0 (+https://hxxdini.github.io)';
const PAUSE_MS = 1500; // between plan downloads; ~60 plans a day

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Uganda's financial year runs July to June.
export function currentFinancialYear(today) {
  const [y, m] = today.split('-').map(Number);
  const start = m >= 7 ? y : y - 1;
  return `${start}-${start + 1}`;
}

export function planItemsUrl(planId, fy) {
  return `${API}/planning/fetch-plan-items?plan_id=${encodeURIComponent(planId)}&fy=${encodeURIComponent(fy)}`;
}

const clean = (v) => String(v ?? '').replace(/\s+/g, ' ').trim();

// rows: sheet_to_json(header:1) output. The header row starts with 'id', 'OCDS id'.
export function parsePlanRows(rows, { fy, planId }) {
  const headerAt = rows.findIndex((r) => clean(r?.[0]).toLowerCase() === 'id' && /ocds/i.test(clean(r?.[1])));
  if (headerAt < 0) throw new Error(`plan ${planId}: header row not found`);
  const header = rows[headerAt].map((h) => clean(h).toLowerCase());
  const col = (name) => header.findIndex((h) => h === name);
  const at = {
    id: col('id'), ocid: col('ocds id'), subject: col('subject of procurement'), type: col('procurement type'),
    method: col('procurement method'), amount: col('estimated amount'), sector: col('sector'),
    funding: col('funding_source'), entity: col('pde'),
  };
  for (const [k, i] of Object.entries(at)) if (i < 0 && k !== 'sector' && k !== 'funding') throw new Error(`plan ${planId}: column '${k}' missing`);

  const out = [];
  for (const r of rows.slice(headerAt + 1)) {
    const id = clean(r[at.id]).replace(/\.0$/, '');
    const subject = clean(r[at.subject]);
    if (!/^\d+$/.test(id) || subject.length < 3) continue;
    const entity = clean(r[at.entity]);
    const amount = Number(r[at.amount]);
    out.push({
      id,
      ocid: clean(r[at.ocid]) || null,
      financial_year: fy,
      plan_id: Number(planId),
      entity,
      subject,
      procurement_type: clean(r[at.type]) || null,
      method: clean(r[at.method]) || null,
      estimated_amount: Number.isFinite(amount) && amount > 0 ? amount : null,
      sector: at.sector >= 0 ? clean(r[at.sector]) || null : null,
      funding_source: at.funding >= 0 ? clean(r[at.funding]) || null : null,
      ...(parseUgandaDistrict(entity) ?? { district: null, region: null }),
    });
  }
  return out;
}

// OCDS ids whose release has gone past planning (tender, award or contract).
export function tenderedOcids(pkg) {
  if (!Array.isArray(pkg?.releases)) throw new Error('OCDS export: no releases array');
  const done = new Set();
  for (const r of pkg.releases) {
    const tags = Array.isArray(r?.tag) ? r.tag : [];
    if (r?.ocid && tags.some((t) => t !== 'planning')) done.add(r.ocid);
  }
  return done;
}

async function get(url, { timeoutMs = 90000, retries = 3, ...init } = {}) {
  let last;
  for (let attempt = 1; attempt <= retries; attempt++) {
    try {
      const res = await fetch(url, { ...init, headers: { 'User-Agent': UA, ...(init.headers ?? {}) }, signal: AbortSignal.timeout(timeoutMs) });
      if (res.status >= 500 || res.status === 429) throw new Error(`HTTP ${res.status}`);
      return res;
    } catch (e) {
      last = e;
      if (attempt < retries) await sleep(2000 * attempt);
    }
  }
  throw new Error(`${url.replace(API, '')}: ${last?.message ?? last}`);
}

async function getJson(url, init) {
  const res = await get(url, { ...init, headers: { Accept: 'application/json', ...(init?.headers ?? {}) } });
  if (!res.ok) throw new Error(`${url.replace(API, '')}: HTTP ${res.status}`);
  return res.json();
}

export async function fetchOcdsPackage(fy, { pollMs = 10000, maxPolls = 30 } = {}) {
  const job = await getJson(`${API}/open-data/v2/ocds/exports`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ fy, format: 'json' }),
  });
  const id = job?.job_id ?? job?.data?.job_id;
  if (!id) throw new Error('OCDS export: no job_id');
  for (let i = 0; i < maxPolls; i++) {
    const s = await getJson(`${API}/open-data/v2/ocds/exports/${encodeURIComponent(id)}/status`);
    if (s?.status === 'complete') return getJson(`${API}/open-data/v2/ocds/exports/${encodeURIComponent(id)}/download`, { timeoutMs: 240000 });
    if (/fail|error/i.test(String(s?.status))) throw new Error(`OCDS export ${s.status}`);
    await sleep(pollMs);
  }
  throw new Error('OCDS export: not ready after polling');
}

// Returns { fy, plans, items, tendered, failedPlans }.
export async function fetchUgandaPlans({ today = new Date().toISOString().slice(0, 10), log = console.log } = {}) {
  const fy = currentFinancialYear(today);
  const list = await getJson(`${API}/planning/fetch-plans?fy=${fy}`);
  if (!list?.success || !Array.isArray(list.data)) throw new Error('fetch-plans: unexpected response shape');
  const plans = list.data.filter((p) => p?.id && Number(p.entries_count) > 0);
  if (!plans.length) throw new Error(`fetch-plans: no plans with entries for ${fy}`);

  const items = [];
  const failedPlans = [];
  for (const plan of plans) {
    try {
      const res = await get(planItemsUrl(plan.id, fy), { timeoutMs: 120000 });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const wb = XLSX.read(Buffer.from(await res.arrayBuffer()), { type: 'buffer' });
      const rows = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, defval: '' });
      items.push(...parsePlanRows(rows, { fy, planId: plan.id }));
    } catch (e) {
      failedPlans.push(`${plan.pde ?? plan.id}: ${e.message}`);
    }
    await sleep(PAUSE_MS);
  }
  if (failedPlans.length > plans.length / 2) throw new Error(`${failedPlans.length}/${plans.length} plan downloads failed (${failedPlans[0]})`);

  const tendered = tenderedOcids(await fetchOcdsPackage(fy));
  log?.(`  plans ${plans.length}, lines ${items.length}, tendered ${tendered.size}${failedPlans.length ? `, ${failedPlans.length} plan downloads failed` : ''}`);
  return { fy, plans, items, tendered, failedPlans };
}
