import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { classifyApplicant } from './normalize.js';
import { entityFromRecord, parseUgandaDistrict } from './uganda-districts.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const DB_PATH = path.join(ROOT, 'data', 'fundradar.db');

export function openDb() {
  const db = new DatabaseSync(DB_PATH);
  db.exec(`
    CREATE TABLE IF NOT EXISTS opportunities (
      id            TEXT PRIMARY KEY,
      source        TEXT NOT NULL,
      funder        TEXT,
      title         TEXT NOT NULL,
      url           TEXT,
      summary       TEXT,
      type          TEXT,              -- grant | tender | fellowship | prize | other
      deadline      TEXT,              -- ISO date if known
      countries     TEXT,              -- JSON array
      sectors       TEXT,              -- JSON array
      eligibility   TEXT,              -- JSON array
      applicant_type TEXT,
      school_eligible_uganda INTEGER DEFAULT 0,
      amount        TEXT,
      ea_relevant   INTEGER DEFAULT 0, -- 1 = relevant to East Africa
      published_at  TEXT,
      first_seen    TEXT NOT NULL,
      last_seen     TEXT NOT NULL,
      raw           TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_opp_deadline ON opportunities(deadline);
    CREATE INDEX IF NOT EXISTS idx_opp_source ON opportunities(source);
    CREATE INDEX IF NOT EXISTS idx_opp_ea ON opportunities(ea_relevant);
    -- One row per source per pipeline run; feeds the silent-zero watchdog (src/stale.js).
    CREATE TABLE IF NOT EXISTS source_runs (
      source  TEXT NOT NULL,
      ran_at  TEXT NOT NULL,
      fetched INTEGER NOT NULL,
      error   TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_runs_source ON source_runs(source, ran_at);
  `);

  const columns = new Set(db.prepare('PRAGMA table_info(opportunities)').all().map((column) => column.name));
  if (!columns.has('applicant_type')) db.exec('ALTER TABLE opportunities ADD COLUMN applicant_type TEXT');
  if (!columns.has('school_eligible_uganda')) db.exec('ALTER TABLE opportunities ADD COLUMN school_eligible_uganda INTEGER DEFAULT 0');
  // Full-post verification (fundsforNGOs): official call link, attached documents
  // (JSON [{url,label}]), the article we read, and what it confirmed.
  for (const [name, type] of [['official_url', 'TEXT'], ['documents', 'TEXT'], ['article_url', 'TEXT'], ['verify_status', 'TEXT'], ['verified_at', 'TEXT']]) {
    if (!columns.has(name)) db.exec(`ALTER TABLE opportunities ADD COLUMN ${name} ${type}`);
  }
  // Uganda district of the procuring entity (src/uganda-districts.js); null for national agencies.
  for (const name of ['district', 'region']) {
    if (!columns.has(name)) db.exec(`ALTER TABLE opportunities ADD COLUMN ${name} TEXT`);
  }
  rewriteMovedHosts(db);

  const unlabelled = db.prepare(`
    SELECT id, raw, summary FROM opportunities
    WHERE source LIKE 'Uganda %' AND district IS NULL
  `).all();
  const updateDistrict = db.prepare('UPDATE opportunities SET district = ?, region = ? WHERE id = ?');
  for (const row of unlabelled) {
    const hit = parseUgandaDistrict(entityFromRecord(row));
    if (hit) updateDistrict.run(hit.district, hit.region, row.id);
  }

  const unclassified = db.prepare(`
    SELECT id, title, summary, eligibility, countries, type
    FROM opportunities
    WHERE applicant_type IS NULL
  `).all();
  const updateClassification = db.prepare(`
    UPDATE opportunities
    SET applicant_type = ?, school_eligible_uganda = ?
    WHERE id = ?
  `);
  for (const row of unclassified) {
    const classification = classifyApplicant(row);
    updateClassification.run(classification.applicantType, classification.schoolEligibleUganda ? 1 : 0, row.id);
  }

  return db;
}

// Sources whose public host moved. Upserts don't touch `url`, so rows stored before the
// move would keep linking to the dead host; rewrite them once on open (idempotent).
export const MOVED_HOSTS = [
  // 2026-12-07: bare egp.gov.et now serves a production.egp.gov.et-only certificate.
  ['https://egp.gov.et/', 'https://production.egp.gov.et/'],
];

export function rewriteMovedHosts(db, moves = MOVED_HOSTS) {
  let changed = 0;
  const update = db.prepare(`UPDATE opportunities SET url = ? || substr(url, ?) WHERE substr(url, 1, ?) = ?`);
  for (const [from, to] of moves) changed += Number(update.run(to, from.length + 1, from.length, from).changes);
  return changed;
}

export function upsertOpportunity(db, o) {
  const now = new Date().toISOString();
  const stmt = db.prepare(`
    INSERT INTO opportunities
      (id, source, funder, title, url, summary, type, deadline, countries, sectors,
       eligibility, amount, ea_relevant, published_at, first_seen, last_seen, raw, district, region)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      last_seen = excluded.last_seen,
      title     = CASE WHEN excluded.title LIKE '%...' AND opportunities.title NOT LIKE '%...' THEN opportunities.title ELSE excluded.title END,
      -- A deadline and summary read from the full call text beat the feed's teaser.
      deadline  = CASE WHEN opportunities.verify_status = 'deadline' THEN opportunities.deadline
                       ELSE COALESCE(excluded.deadline, opportunities.deadline) END,
      summary   = CASE WHEN opportunities.verified_at IS NOT NULL AND opportunities.summary IS NOT NULL THEN opportunities.summary
                       ELSE COALESCE(excluded.summary, opportunities.summary) END,
      amount    = COALESCE(excluded.amount, opportunities.amount),
      district  = COALESCE(excluded.district, opportunities.district),
      region    = COALESCE(excluded.region, opportunities.region)
  `);
  const info = stmt.run(
    o.id, o.source, o.funder ?? null, o.title, o.url ?? null, o.summary ?? null,
    o.type ?? 'other', o.deadline ?? null,
    JSON.stringify(o.countries ?? []), JSON.stringify(o.sectors ?? []),
    JSON.stringify(o.eligibility ?? []), o.amount ?? null,
    o.ea_relevant ? 1 : 0, o.published_at ?? null, now, now,
    o.raw ? JSON.stringify(o.raw).slice(0, 20000) : null,
    o.district ?? null, o.region ?? null
  );
  const current = db.prepare(`
    SELECT title, summary, eligibility, countries, type
    FROM opportunities
    WHERE id = ?
  `).get(o.id);
  const classification = classifyApplicant(current);
  db.prepare(`
    UPDATE opportunities
    SET applicant_type = ?, school_eligible_uganda = ?
    WHERE id = ?
  `).run(classification.applicantType, classification.schoolEligibleUganda ? 1 : 0, o.id);
  return info.changes > 0 && info.lastInsertRowid !== undefined;
}
