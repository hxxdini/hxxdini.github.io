// Grouping for the "Upcoming tenders in Uganda" pages (procurement plan lines
// from src/plans.js). Pure functions; seo.js renders the HTML.
import { slug } from './browse-links.js';

export const UPCOMING_DIR = 'tenders/uganda/upcoming';
export const UPCOMING_INDEX = `${UPCOMING_DIR}/index.html`;

// Plan types as PPDA spells them, in the order bidders think of them.
export const TYPE_ORDER = ['Works', 'Supplies', 'Non-Consultancy Services', 'Consultancy Services'];

export function upcomingBuyerPath(entity) {
  const s = slug(entity);
  if (!s) throw new Error(`No slug for entity: ${entity}`);
  return `${UPCOMING_DIR}/${s}.html`;
}

// 806600000 -> "UGX 806.6M", 4973492000 -> "UGX 4.97B"
export function ugxShort(n) {
  if (!Number.isFinite(n) || n <= 0) return null;
  const fmt = (v, unit) => `UGX ${Number(v.toPrecision(3)).toLocaleString('en-US')}${unit}`;
  if (n >= 1e9) return fmt(n / 1e9, 'B');
  if (n >= 1e6) return fmt(n / 1e6, 'M');
  if (n >= 1e3) return fmt(n / 1e3, 'K');
  return `UGX ${Math.round(n).toLocaleString('en-US')}`;
}

const typeRank = (t) => { const i = TYPE_ORDER.indexOf(t); return i < 0 ? TYPE_ORDER.length : i; };

// rows: upcomingRows(db). Returns { total, value, fy, buyers[], types[], districts[] }.
export function groupUpcoming(rows) {
  const buyers = new Map();
  const types = new Map();
  const districts = new Map();
  let value = 0;
  for (const r of rows) {
    value += r.estimated_amount ?? 0;
    if (!buyers.has(r.entity)) buyers.set(r.entity, { entity: r.entity, path: upcomingBuyerPath(r.entity), district: r.district, region: r.region, plan_id: r.plan_id, fy: r.financial_year, rows: [], value: 0 });
    const b = buyers.get(r.entity);
    b.rows.push(r);
    b.value += r.estimated_amount ?? 0;
    const t = r.procurement_type || 'Other';
    types.set(t, (types.get(t) ?? 0) + 1);
    if (r.district) {
      if (!districts.has(r.district)) districts.set(r.district, { district: r.district, region: r.region, count: 0, buyers: new Set() });
      const d = districts.get(r.district);
      d.count++;
      d.buyers.add(r.entity);
    }
  }
  for (const b of buyers.values()) {
    b.byType = [...Map.groupBy(b.rows, (r) => r.procurement_type || 'Other')]
      .sort(([a], [c]) => typeRank(a) - typeRank(c) || a.localeCompare(c))
      .map(([type, items]) => ({ type, items: items.sort((x, y) => (y.estimated_amount ?? 0) - (x.estimated_amount ?? 0)) }));
  }
  const fys = [...new Set(rows.map((r) => r.financial_year))].sort();
  return {
    total: rows.length,
    value,
    fy: fys.at(-1) ?? null,
    buyers: [...buyers.values()].sort((a, b) => b.rows.length - a.rows.length || a.entity.localeCompare(b.entity)),
    types: [...types].sort(([a], [b]) => typeRank(a) - typeRank(b)).map(([type, count]) => ({ type, count })),
    districts: [...districts.values()].map((d) => ({ ...d, buyers: [...d.buyers].sort() })).sort((a, b) => a.district.localeCompare(b.district)),
  };
}
