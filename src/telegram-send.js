// Send one Telegram Bot API message with retries on network errors and 5xx/429.
// 2026-12-24 run 51619001696: api.telegram.org timed out from the runner
// (ConnectTimeoutError, IPv4 timeout + IPv6 ENETUNREACH) and the uncaught throw
// failed a pipeline run whose data, site and IndexNow had all succeeded.
// Returns { ok, status, error } and never throws; callers decide whether to fail.
export async function sendTelegram(token, payload, { fetchFn = fetch, tries = 3, delayMs = 5000, timeoutMs = 20000 } = {}) {
  let last = { ok: false, status: 0, error: 'not attempted' };
  for (let attempt = 1; attempt <= tries; attempt++) {
    try {
      const res = await fetchFn(`https://api.telegram.org/bot${token}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (res.ok) return { ok: true, status: res.status, error: null };
      const body = await res.text().catch(() => '');
      last = { ok: false, status: res.status, error: `${res.status} ${body}`.slice(0, 300) };
      // 4xx other than 429 (bad token, chat not found) won't fix itself on retry.
      if (res.status < 500 && res.status !== 429) return last;
    } catch (e) {
      const cause = e?.cause?.code || e?.cause?.message || e?.name || '';
      last = { ok: false, status: 0, error: `${e?.message ?? e}${cause ? ` (${cause})` : ''}`.slice(0, 300) };
    }
    if (attempt < tries) await new Promise((r) => setTimeout(r, delayMs * attempt));
  }
  return last;
}
