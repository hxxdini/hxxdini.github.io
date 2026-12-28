// Upcoming tenders from Uganda's procurement plans (src/sources/uganda_plans.js).
// Plan lines live in their own table, not in `opportunities`: they have no
// deadline and no notice yet, so they must never show up as open tenders.
//
// status: planned  = in the latest plan download, not yet tendered (shown)
//         tendered = PPDA's OCDS data shows a tender/award/contract for it
//         dropped  = gone from the entity's plan
//
// Plans change slowly, so the pipeline downloads them once a day (FRESH_HOURS).
// `npm run plans` forces a download.
import { pathToFileURL } from 'node:url';
import { fetchUgandaPlans, SOURCE } from './sources/uganda_plans.js';

export const FRESH_HOURS = 20;

export function ensurePlansTables(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS planned_procurements (
      id               TEXT PRIMARY KEY,  -- GPP plan entry id
      ocid             TEXT,
      financial_year   TEXT NOT NULL,
      plan_id          INTEGER,
      entity           TEXT NOT NULL,
      subject          TEXT NOT NULL,
      procurement_type TEXT,
      method           TEXT,
      estimated_amount REAL,
      sector           TEXT,
      funding_source   TEXT,
      district         TEXT,
      region           TEXT,
      status           TEXT NOT NULL,     -- planned | tendered | dropped
      first_seen       TEXT NOT NULL,
      last_seen        TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_plan_status ON planned_procurements(status, financial_year);
    CREATE TABLE IF NOT EXISTS plan_fetches (
      fetched_at TEXT NOT NULL,
      fy         TEXT,
      plans      INTEGER,
      lines      INTEGER,
      planned    INTEGER,
      error      TEXT
    );
  `);
}

export function lastGoodFetch(db) {
  ensurePlansTables(db);
  return db.prepare('SELECT MAX(fetched_at) AS at FROM plan_fetches WHERE error IS NULL').get()?.at ?? null;
}

export function isFresh(lastAt, now = new Date(), hours = FRESH_HOURS) {
  return Boolean(lastAt) && now - new Date(lastAt) < hours * 3600 * 1000;
}

// result: { fy, plans, items, tendered }. Returns { planned, tendered, dropped, added }.
export function savePlans(db, result, now = new Date().toISOString()) {
  ensurePlansTables(db);
  const { fy, items, tendered } = result;
  const before = new Set(db.prepare('SELECT id FROM planned_procurements').all().map((r) => r.id));
  const upsert = db.prepare(`
    INSERT INTO planned_procurements (id, ocid, financial_year, plan_id, entity, subject, procurement_type, method,
      estimated_amount, sector, funding_source, district, region, status, first_seen, last_seen)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET ocid = excluded.ocid, financial_year = excluded.financial_year, plan_id = excluded.plan_id,
      entity = excluded.entity, subject = excluded.subject, procurement_type = excluded.procurement_type, method = excluded.method,
      estimated_amount = excluded.estimated_amount, sector = excluded.sector, funding_source = excluded.funding_source,
      district = excluded.district, region = excluded.region, status = excluded.status, last_seen = excluded.last_seen`);
  let planned = 0;
  let added = 0;
  db.exec('BEGIN');
  try {
    for (const it of items) {
      const status = it.ocid && tendered.has(it.ocid) ? 'tendered' : 'planned';
      if (status === 'planned') planned++;
      if (!before.has(it.id)) added++;
      upsert.run(it.id, it.ocid, it.financial_year, it.plan_id, it.entity, it.subject, it.procurement_type, it.method,
        it.estimated_amount, it.sector, it.funding_source, it.district, it.region, status, now, now);
    }
    // Lines from this year's plans that weren't in today's download. A plan whose
    // download failed keeps its lines as they were (only plans we read are judged).
    const readPlans = [...new Set(items.map((it) => it.plan_id))];
    const drop = db.prepare(`UPDATE planned_procurements SET status = 'dropped' WHERE financial_year = ? AND plan_id = ? AND last_seen < ? AND status = 'planned'`);
    let dropped = 0;
    for (const planId of readPlans) dropped += Number(drop.run(fy, planId, now).changes);
    // Earlier financial years are over: nothing there is upcoming any more.
    db.prepare(`UPDATE planned_procurements SET status = 'dropped' WHERE financial_year <> ? AND status = 'planned'`).run(fy);
    db.prepare('INSERT INTO plan_fetches (fetched_at, fy, plans, lines, planned, error) VALUES (?, ?, ?, ?, ?, NULL)')
      .run(now, fy, result.plans.length, items.length, planned);
    db.exec('COMMIT');
    return { planned, tendered: items.length - planned, dropped, added };
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}

export function recordPlanFailure(db, error, now = new Date().toISOString()) {
  ensurePlansTables(db);
  db.prepare('INSERT INTO plan_fetches (fetched_at, fy, plans, lines, planned, error) VALUES (?, NULL, NULL, NULL, NULL, ?)').run(now, String(error).slice(0, 500));
}

// Daily step for pipeline.js. Returns a perSource entry, or null when the last
// download is fresh enough.
export async function refreshPlans(db, { force = false, fetcher = fetchUgandaPlans } = {}) {
  if (!force && isFresh(lastGoodFetch(db))) return null;
  try {
    const result = await fetcher();
    const s = savePlans(db, result);
    return {
      name: SOURCE, fetched: result.items.length, added: s.added, error: null,
      ...(result.failedPlans?.length ? { warning: `partial: ${result.failedPlans.length} plan downloads failed` } : {}),
      planned: s.planned,
    };
  } catch (e) {
    recordPlanFailure(db, e.message);
    return { name: SOURCE, fetched: 0, added: 0, error: e.message };
  }
}

// Rows for the site: current year's upcoming lines.
export function upcomingRows(db) {
  ensurePlansTables(db);
  return db.prepare(`SELECT id, ocid, financial_year, plan_id, entity, subject, procurement_type, method, estimated_amount,
      sector, funding_source, district, region, first_seen
    FROM planned_procurements WHERE status = 'planned'
    ORDER BY entity COLLATE NOCASE, procurement_type, estimated_amount DESC`).all();
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const { openDb } = await import('./db.js');
  const db = openDb();
  const r = await refreshPlans(db, { force: true });
  db.close();
  console.log(r.error ? `FAILED: ${r.error}` : `${r.fetched} plan lines read, ${r.planned} upcoming, ${r.added} new`);
  if (r.error) process.exit(1);
}
