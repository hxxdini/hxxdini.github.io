import assert from 'node:assert/strict';
import { sendTelegram } from '../src/telegram-send.js';

const opts = { delayMs: 0 };
const ok = { ok: true, status: 200, text: async () => '{"ok":true}' };

// Connect timeout twice, then success (run 51619001696 failure mode).
{
  let calls = 0;
  const fetchFn = async () => {
    calls++;
    if (calls < 3) throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'UND_ERR_CONNECT_TIMEOUT' } });
    return ok;
  };
  const r = await sendTelegram('T', { chat_id: 1, text: 'x' }, { ...opts, fetchFn });
  assert.equal(r.ok, true);
  assert.equal(calls, 3);
}

// Network down on every try: never throws, names the cause.
{
  let calls = 0;
  const fetchFn = async () => { calls++; throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'UND_ERR_CONNECT_TIMEOUT' } }); };
  const r = await sendTelegram('T', { chat_id: 1, text: 'x' }, { ...opts, fetchFn });
  assert.equal(r.ok, false);
  assert.equal(calls, 3);
  assert.match(r.error, /UND_ERR_CONNECT_TIMEOUT/);
}

// 403 (bot not in chat) is not retried.
{
  let calls = 0;
  const fetchFn = async () => { calls++; return { ok: false, status: 403, text: async () => 'Forbidden: bot is not a member' }; };
  const r = await sendTelegram('T', { chat_id: 1, text: 'x' }, { ...opts, fetchFn });
  assert.equal(r.ok, false);
  assert.equal(calls, 1);
  assert.match(r.error, /^403 Forbidden/);
}

// 502 retried, then OK; body sent as JSON to the token's sendMessage URL.
{
  const seen = [];
  const fetchFn = async (url, init) => { seen.push({ url, body: JSON.parse(init.body) }); return seen.length === 1 ? { ok: false, status: 502, text: async () => 'Bad Gateway' } : ok; };
  const r = await sendTelegram('ABC', { chat_id: 7, text: 'hi' }, { ...opts, fetchFn });
  assert.equal(r.ok, true);
  assert.equal(seen.length, 2);
  assert.equal(seen[0].url, 'https://api.telegram.org/botABC/sendMessage');
  assert.deepEqual(seen[0].body, { chat_id: 7, text: 'hi' });
}

console.log('telegram-send tests passed');
