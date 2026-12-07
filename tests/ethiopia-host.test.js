import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { LIST_URL, HOST } from '../src/sources/ethiopia_egp.js';
import { rewriteMovedHosts } from '../src/db.js';

// 2026-12-07: egp.gov.et serves a certificate for production.egp.gov.et only (curl 60).
assert.equal(HOST, 'https://production.egp.gov.et');
assert.ok(LIST_URL.startsWith('https://production.egp.gov.et/'), LIST_URL);

const db = new DatabaseSync(':memory:');
db.exec('CREATE TABLE opportunities (id TEXT PRIMARY KEY, url TEXT)');
const ins = db.prepare('INSERT INTO opportunities VALUES (?, ?)');
ins.run('a', 'https://egp.gov.et/egp/bids/all');
ins.run('b', 'https://production.egp.gov.et/egp/bids/all');
ins.run('c', 'https://example.org/?next=https://egp.gov.et/');
ins.run('d', null);
assert.equal(rewriteMovedHosts(db), 1);
const urls = Object.fromEntries(db.prepare('SELECT id, url FROM opportunities').all().map((r) => [r.id, r.url]));
assert.equal(urls.a, 'https://production.egp.gov.et/egp/bids/all');
assert.equal(urls.b, 'https://production.egp.gov.et/egp/bids/all');
assert.equal(urls.c, 'https://example.org/?next=https://egp.gov.et/');
assert.equal(urls.d, null);
assert.equal(rewriteMovedHosts(db), 0); // idempotent
console.log('ethiopia host tests passed');
