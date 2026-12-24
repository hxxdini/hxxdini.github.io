import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { sendTelegram } from './telegram-send.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SUMMARY_PATH = process.env.SUMMARY_PATH || path.join(ROOT, '.run-summary.json');

const { TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID, RUN_URL, PAGES_OUTCOME } = process.env;

if (!process.env.DRY_RUN && (!TELEGRAM_BOT_TOKEN || !TELEGRAM_CHAT_ID)) {
  console.log('Telegram secrets not set — skipping notification.');
  process.exit(0);
}

const icon = (outcome) => outcome === 'success' ? '✅' : outcome === 'skipped' ? '⏭️' : '❌';

let lines = [`🛰 BidRadar pipeline run`];

if (fs.existsSync(SUMMARY_PATH)) {
  const s = JSON.parse(fs.readFileSync(SUMMARY_PATH, 'utf8'));
  lines.push(`${s.totalNew} new opportunities — ${s.totalSeen} checked across ${s.perSource.length} sources`);
  lines.push(`DB: ${s.db.total} total | ${s.db.ea} EA-relevant | ${s.db.live} live on site`);

  const failed = s.perSource.filter(x => x.error);
  const withNew = s.perSource.filter(x => !x.error && x.added > 0);
  if (withNew.length) lines.push('', ...withNew.map(x => `  +${x.added} ${x.name}`));
  if (failed.length) lines.push('', '⚠️ Failed sources:', ...failed.map(x => `  ${x.name}: ${x.error.slice(0, 120)}`));
  const partial = s.perSource.filter(x => !x.error && x.warning);
  if (partial.length) lines.push('', '⚠️ Partial sources:', ...partial.map(x => `  ${x.name}: ${x.warning.slice(0, 120)}`));
  if (s.silentZeros?.length) lines.push('', '🔇 Silent zero (0 fetched, no error, was busy):', ...s.silentZeros.map(x => `  ${x.source}: last runs ${x.prior.join(', ')}`));
  if (s.staleSources?.length) lines.push('', '🕰 Stale (no fresh data >48h):', ...s.staleSources.map(x => `  ${x.source}: ${x.days}d`));
} else {
  lines.push('⚠️ No run summary found — ingestion step likely crashed before writing results. Check the Actions log.');
}

lines.push('', `Site deploy: ${icon(PAGES_OUTCOME)} ${PAGES_OUTCOME || 'unknown'}`);
if (RUN_URL) lines.push(RUN_URL);

const text = lines.join('\n');

if (process.env.DRY_RUN) {
  console.log(text);
  process.exit(0);
}

// The notice is a status ping, not part of the build: if Telegram is unreachable
// after retries, warn in the Actions log instead of failing a run whose data and
// site already shipped.
const sent = await sendTelegram(TELEGRAM_BOT_TOKEN, {
  chat_id: TELEGRAM_CHAT_ID,
  text,
  disable_web_page_preview: true,
});

if (!sent.ok) {
  console.log(`::warning::Telegram notify failed (run itself is fine): ${sent.error}`);
  process.exit(0);
}
console.log('Telegram notification sent.');
