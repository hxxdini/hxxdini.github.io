// Matched alerts: each subscriber gets only the leads that fit their profile
// (countries, tender categories, Uganda districts, lead types), plus a reminder
// 3 days before the deadline of anything already sent to them.
//
// Subscriber profiles hold personal data, so they live OUTSIDE this public
// repo (default ~/brain/ai/fundradar/alerts/subscribers.json, override with
// ALERTS_SUBSCRIBERS). Sent state sits next to it (sent.json).
//
// subscribers.json: [{ "id": "s1", "name": "...", "chatId": 12345,
//   "countries": ["Uganda"], "categories": ["construction"], "districts": [],
//   "types": ["tender"], "active": true }]
// Empty/missing lists mean "any".
//
// Usage: DRY_RUN=1 node src/alerts.js   (prints, no send, no state change)
//        TELEGRAM_BOT_TOKEN=... node src/alerts.js
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { canonicalCountries, detectTenderCategory, tenderCategoryLabel } from './normalize.js';

const BASE = 'https://hxxdini.github.io';
const LIMIT = 3900;
export const REMINDER_DAYS = 3;
export const MAX_NEW = 15;

const esc = (s) => String(s ?? '').replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]);
const lc = (list) => (list ?? []).map((x) => String(x).toLowerCase());
const addDays = (iso, n) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);

function shortDate(iso) {
  if (!iso) return 'no deadline listed';
  const d = new Date(`${iso}T00:00:00Z`);
  return `closes ${d.getUTCDate()} ${d.toLocaleString('en-GB', { month: 'short', timeZone: 'UTC' })}`;
}

export function leadCategory(row) {
  return row.type === 'tender' ? detectTenderCategory(row.title, row.summary) : null;
}

export function matchesProfile(profile, row) {
  const countries = canonicalCountries(JSON.parse(row.countries ?? '[]'));
  const want = profile.countries ?? [];
  if (want.length && !want.some((c) => countries.includes(c))) return false;
  const types = lc(profile.types);
  if (types.length && !types.includes(String(row.type ?? '').toLowerCase())) return false;
  const cats = lc(profile.categories);
  // Categories narrow tenders only; grants still pass if the type allows them.
  if (cats.length && row.type === 'tender' && !cats.includes(leadCategory(row))) return false;
  const districts = lc(profile.districts);
  if (districts.length && !districts.includes(String(row.district ?? '').toLowerCase())) return false;
  return true;
}

// rows: live opportunities. sentIds: Set of lead ids already sent to this subscriber.
// Returns { fresh, reminders }: fresh = matching, not sent yet, still actionable (>= 2 days left);
// reminders = already sent, deadline exactly REMINDER_DAYS away.
export function planAlerts(profile, rows, sentIds, today) {
  const soonest = addDays(today, 2);
  const remindOn = addDays(today, REMINDER_DAYS);
  const fresh = [];
  const reminders = [];
  // Portals sometimes list the same job twice (e.g. eGP notice + re-listing):
  // same title and deadline = one alert line.
  const seen = new Set();
  for (const row of rows) {
    if (row.deadline && row.deadline < today) continue;
    const key = `${row.title.toLowerCase().replace(/\W+/g, ' ').trim()}|${row.deadline ?? ''}`;
    if (seen.has(key)) continue;
    seen.add(key);
    if (!matchesProfile(profile, row)) continue;
    if (sentIds.has(row.id)) {
      if (row.deadline === remindOn) reminders.push(row);
    } else if (!row.deadline || row.deadline >= soonest) {
      fresh.push(row);
    }
  }
  const byDeadline = (a, b) => (a.deadline ?? '9').localeCompare(b.deadline ?? '9');
  return { fresh: fresh.sort(byDeadline).slice(0, MAX_NEW), reminders: reminders.sort(byDeadline) };
}

function line(row) {
  const kind = row.type === 'tender' ? tenderCategoryLabel(leadCategory(row)) : (row.type ?? 'opportunity');
  const title = row.title.length > 110 ? `${row.title.slice(0, 107)}…` : row.title;
  return `• <a href="${BASE}/lead/${row.id}.html">${esc(title)}</a> — ${esc(kind)}, ${shortDate(row.deadline)}`;
}

export function buildAlertMessage(profile, { fresh, reminders }) {
  if (!fresh.length && !reminders.length) return null;
  const out = [];
  if (fresh.length) {
    out.push(`<b>🛰 ${fresh.length} new match${fresh.length === 1 ? '' : 'es'} for you</b>`, ...fresh.map(line), '');
  }
  if (reminders.length) {
    out.push(`<b>⏰ Closing in ${REMINDER_DAYS} days</b>`, ...reminders.map(line), '');
  }
  out.push(`Change what you get: reply here. All leads: ${BASE}/`);
  let text = out.join('\n');
  while (text.length > LIMIT && out.length > 3) {
    const lastBullet = out.findLastIndex((l) => l.startsWith('• '));
    if (lastBullet < 0) break;
    out.splice(lastBullet, 1);
    text = out.join('\n');
  }
  return text;
}

function readJson(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { if (e.code === 'ENOENT') return fallback; throw e; }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const { openDb } = await import('./db.js');
  const subsFile = process.env.ALERTS_SUBSCRIBERS ?? path.join(os.homedir(), 'brain/ai/fundradar/alerts/subscribers.json');
  const sentFile = path.join(path.dirname(subsFile), 'sent.json');
  const subscribers = readJson(subsFile, []).filter((s) => s.active !== false);
  if (!subscribers.length) { console.log(`Alerts: no active subscribers in ${subsFile}.`); process.exit(0); }
  const today = new Date().toISOString().slice(0, 10);
  const db = openDb();
  const rows = db.prepare(`SELECT id, title, summary, type, deadline, countries, district FROM opportunities
    WHERE ea_relevant = 1 AND (deadline >= ? OR (deadline IS NULL AND first_seen >= datetime('now', '-14 days')))
      AND source != 'Web Radar (unverified lead)'`).all(today);
  db.close();
  const sent = readJson(sentFile, {});
  const dry = Boolean(process.env.DRY_RUN);
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!dry && !token) throw new Error('TELEGRAM_BOT_TOKEN not set (or use DRY_RUN=1)');
  let failures = 0;
  for (const sub of subscribers) {
    const ids = new Set(sent[sub.id] ?? []);
    const plan = planAlerts(sub, rows, ids, today);
    const text = buildAlertMessage(sub, plan);
    if (!text) { console.log(`${sub.id}: nothing new`); continue; }
    if (dry) { console.log(`--- ${sub.id} (${plan.fresh.length} new, ${plan.reminders.length} reminders)\n${text}`); continue; }
    const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: sub.chatId, text, parse_mode: 'HTML', disable_web_page_preview: true }),
    });
    if (!res.ok) { failures++; console.error(`${sub.id}: send failed ${res.status} ${(await res.text()).slice(0, 200)}`); continue; }
    for (const r of plan.fresh) ids.add(r.id);
    // Keep only ids that are still live, so the file doesn't grow forever.
    const live = new Set(rows.map((r) => r.id));
    sent[sub.id] = [...ids].filter((id) => live.has(id));
    console.log(`${sub.id}: sent ${plan.fresh.length} new, ${plan.reminders.length} reminders`);
  }
  if (!dry) fs.writeFileSync(sentFile, `${JSON.stringify(sent, null, 1)}\n`);
  if (failures) process.exit(1);
}
