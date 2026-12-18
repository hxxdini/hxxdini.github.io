// Relay for sources that block GitHub's runner IPs (ReliefWeb, fundsforNGOs).
//
//   node src/relay.js            fetch every relay source on this machine and
//                                write data/relay/<key>.json
//
// A machine that can reach the source (hxxdini's Mac, via launchd:
// ~/code/_scratch/fundradar-relay/run.sh) runs this and pushes only the JSON
// files. The pipeline on GitHub tries the source live first and falls back to
// a relay file younger than RELAY_MAX_AGE_HOURS.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { fetchReliefWeb } from './sources/reliefweb.js';
import { fetchFundsForNgos } from './sources/rss.js';
import { fetchTenderyetu } from './sources/tenderyetu.js';
import { fetchIom } from './sources/iom.js';
import { fetchAfdb } from './sources/afdb.js';
import { fetchDrcBrowser } from './sources/drc.js';
import { fetchMabumbe } from './sources/mabumbe.js';
import { fetchAfd } from './sources/afd.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const RELAY_DIR = path.join(ROOT, 'data', 'relay');
export const RELAY_MAX_AGE_HOURS = 12;

// Sources fetched on the Mac. Browser-based sources (src/browser.js) go here
// too, because GitHub's runners have no browser.
export const RELAY_SOURCES = {
  reliefweb: fetchReliefWeb,
  fundsforngos: fetchFundsForNgos,
  tenderyetu: fetchTenderyetu,
  // iom.int 403s plain HTTP; real browser on the Mac (src/browser.js).
  iom: fetchIom,
  // afdb.org 403s plain HTTP (Cloudflare); list pages load in a real browser on the Mac.
  afdb: fetchAfdb,
  // drc.ngo: Cloudflare challenge for plain HTTP since 2026-12-06; the browser
  // passes it. The pipeline still tries live first (withRelay).
  drc: fetchDrcBrowser,
  // mabumbe.net: plain HTTP from GitHub; relay copy in case its Cloudflare blocks runner IPs.
  mabumbe: fetchMabumbe,
  // tenders-afd.dgmarket.com: Cloudflare challenge for GitHub runner IPs since
  // 2026-12-17 (plain HTTP from the Mac still works: 16 open EA on 12-18).
  afd: fetchAfd,
};

// Sources where 0 open East Africa records is a normal day, not a failure.
// Their parsers throw on a layout change, so an empty array is a real empty.
export const RELAY_ALLOW_EMPTY = new Set(['iom', 'afdb', 'drc', 'mabumbe']);

export function readRelay(key, now = Date.now()) {
  const file = path.join(RELAY_DIR, `${key}.json`);
  if (!fs.existsSync(file)) return { records: null, reason: 'no relay file' };
  const data = JSON.parse(fs.readFileSync(file, 'utf8'));
  const ageHours = (now - Date.parse(data.fetchedAt)) / 3600000;
  if (!Array.isArray(data.records) || Number.isNaN(ageHours)) return { records: null, reason: 'bad relay file' };
  if (ageHours > RELAY_MAX_AGE_HOURS) return { records: null, reason: `relay file is ${Math.round(ageHours)}h old` };
  return { records: data.records, ageHours };
}

// Wrap a fetcher: live first, relay file second. Both failing throws a
// message carrying both causes, so the run summary shows why.
export function withRelay(key, fetcher) {
  return async () => {
    try {
      return await fetcher();
    } catch (live) {
      const { records, ageHours, reason } = readRelay(key);
      if (!records) throw new Error(`${live.message} | relay: ${reason}`);
      records.partial = `live fetch blocked (${live.message.slice(0, 60)}); used Mac relay from ${ageHours.toFixed(1)}h ago`;
      return records;
    }
  };
}

// For browser sources that never work from GitHub: read the relay file only.
// Usage in pipeline.js: ['Some NGO', relayOnly('some-ngo')]
export function relayOnly(key) {
  return withRelay(key, async () => { throw new Error('browser source, fetched on the Mac'); });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  fs.mkdirSync(RELAY_DIR, { recursive: true });
  let failed = 0;
  for (const [key, fetcher] of Object.entries(RELAY_SOURCES)) {
    try {
      const records = await fetcher();
      if (!records.length && !RELAY_ALLOW_EMPTY.has(key)) throw new Error('0 records');
      fs.writeFileSync(path.join(RELAY_DIR, `${key}.json`), `${JSON.stringify({ fetchedAt: new Date().toISOString(), records })}\n`);
      console.log(`relay ${key}: ${records.length} records`);
    } catch (e) {
      failed++;
      console.log(`relay ${key}: FAILED ${e.message}`);
    }
  }
  const { closeBrowser } = await import('./browser.js');
  await closeBrowser();
  process.exit(failed ? 1 : 0);
}
