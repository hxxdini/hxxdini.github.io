import assert from 'node:assert';
import { pagesStatus } from '../src/pages-status.js';

const now = Date.parse('2026-11-21T21:45:00Z');
const sha = 'c7470efa0000000000000000000000000000abcd';
const opts = { sha, since: '2026-11-21T21:40:30Z', now };

// Real case from run 44952322805: errored twin + built twin, same commit, same second.
assert.strictEqual(pagesStatus([
  { created_at: '2026-11-21T21:40:41Z', status: 'built', commit: sha },
  { created_at: '2026-11-21T21:40:41Z', status: 'errored', commit: sha },
  { created_at: '2026-11-21T17:09:49Z', status: 'built', commit: 'f352652f' },
], opts), 'built');

// Errored twin listed first, other still building -> pending, not failure.
assert.strictEqual(pagesStatus([
  { created_at: '2026-11-21T21:40:41Z', status: 'errored', commit: sha },
  { created_at: '2026-11-21T21:40:41Z', status: 'building', commit: sha },
], opts), 'pending');

// Only an errored build, just created -> wait for a possible twin.
assert.strictEqual(pagesStatus([
  { created_at: '2026-11-21T21:44:30Z', status: 'errored', commit: sha },
], opts), 'pending');

// Only errored builds, past grace -> errored.
assert.strictEqual(pagesStatus([
  { created_at: '2026-11-21T21:40:41Z', status: 'errored', commit: sha },
  { created_at: '2026-11-21T21:40:42Z', status: 'errored', commit: sha },
], opts), 'errored');

// Old builds of other commits don't count, even if built.
assert.strictEqual(pagesStatus([
  { created_at: '2026-11-21T17:09:49Z', status: 'built', commit: 'f352652f' },
], opts), 'pending');

// A later push (e.g. relay) that built after we started counts.
assert.strictEqual(pagesStatus([
  { created_at: '2026-11-21T21:43:00Z', status: 'built', commit: 'deadbeef' },
  { created_at: '2026-11-21T21:40:41Z', status: 'errored', commit: sha },
], opts), 'built');

// Garbage input -> pending.
assert.strictEqual(pagesStatus(null, opts), 'pending');

console.log('pages-status tests passed');

// Real case from run 46938365491: push build hung in "building" (created ==
// updated, no progress) while its POST twin errored. Past stuckMs -> stuck.
assert.strictEqual(pagesStatus([
  { created_at: '2026-11-21T21:38:00Z', updated_at: '2026-11-21T21:38:00Z', status: 'building', commit: sha },
  { created_at: '2026-11-21T21:38:00Z', updated_at: '2026-11-21T21:38:00Z', status: 'errored', commit: sha },
], { ...opts, since: '2026-11-21T21:37:00Z' }), 'stuck');

// Same hung build but only 2 minutes old -> still pending.
assert.strictEqual(pagesStatus([
  { created_at: '2026-11-21T21:43:00Z', updated_at: '2026-11-21T21:43:00Z', status: 'building', commit: sha },
], opts), 'pending');

// A hung build plus a fresh rebuild in flight -> pending (wait for the new one).
assert.strictEqual(pagesStatus([
  { created_at: '2026-11-21T21:44:30Z', status: 'queued', commit: 'feedface' },
  { created_at: '2026-11-21T21:38:00Z', status: 'building', commit: sha },
], { ...opts, since: '2026-11-21T21:37:00Z' }), 'pending');

// A hung build plus a built rebuild -> built.
assert.strictEqual(pagesStatus([
  { created_at: '2026-11-21T21:44:00Z', status: 'built', commit: sha },
  { created_at: '2026-11-21T21:38:00Z', status: 'building', commit: sha },
], { ...opts, since: '2026-11-21T21:37:00Z' }), 'built');

// Real case from run 49149285545 (2026-12-13): all three builds for the
// commit errored ("Deployment failed, try again later") -> errored, and the
// workflow now requests a rebuild instead of failing.
const erroredTrio = [
  { created_at: '2026-11-21T21:38:00Z', status: 'errored', commit: sha },
  { created_at: '2026-11-21T21:38:03Z', status: 'errored', commit: sha },
  { created_at: '2026-11-21T21:39:00Z', status: 'errored', commit: sha },
];
assert.strictEqual(pagesStatus(erroredTrio, { ...opts, since: '2026-11-21T21:37:00Z' }), 'errored');

// After that rebuild request: a fresh queued build -> pending (wait for it).
assert.strictEqual(pagesStatus([
  { created_at: '2026-11-21T21:44:30Z', updated_at: '2026-11-21T21:44:30Z', status: 'queued', commit: sha },
  ...erroredTrio,
], { ...opts, since: '2026-11-21T21:37:00Z' }), 'pending');

// The rebuild errored too but only 30s ago -> pending (grace spaces retries).
assert.strictEqual(pagesStatus([
  { created_at: '2026-11-21T21:44:30Z', status: 'errored', commit: sha },
  ...erroredTrio,
], { ...opts, since: '2026-11-21T21:37:00Z' }), 'pending');

console.log('pages-status stuck cases ok');
