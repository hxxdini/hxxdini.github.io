import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

const exec = promisify(execFile);

// HTTP layer with retries + backoff. curl is primary (Node's resolver flakes for some
// hosts in sandboxed/local runs; curl is universally reliable), native fetch is fallback.
// Returns a minimal Response-like object: { ok, status, text(), json() }.
//
// A normal desktop-browser User-Agent for public sites whose WAF rejects bot-style agents
// (UNGM since 2026-11-19). Only use where robots.txt allows the path.
export const BROWSER_UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36';

// options: { method, headers: {}, body: string, form: { name: jsonString }, extraCa: path }
// `extraCa` is a PEM intermediate to add to the system trust store, for hosts that don't
// send their full certificate chain. Verification stays on.
// `form` sends multipart/form-data with each field typed application/json (SEDIA-style).
// Cloudflare's "Just a moment..." interstitial (managed / JS challenge). It
// comes back as a 403 or 503 and can't be passed by curl, fetch or headless
// Chromium; we don't solve CAPTCHAs, so callers should report it as a bot wall
// rather than a generic HTTP error (Amref switched it on site-wide 2026-11-30).
export function isBotChallenge(status, body = '') {
  if (status !== 403 && status !== 503) return false;
  return /cf_chl_opt|challenge-platform|<title>Just a moment\.\.\.<\/title>/i.test(body);
}

// Error for a non-OK response that names a Cloudflare wall plainly, so the run
// log says "bot challenge" instead of a bare 403 (DRC joined Amref 2026-12-06).
export function httpStatusError(status, body = '') {
  if (isBotChallenge(status, body)) return new Error(`HTTP ${status} Cloudflare bot challenge (site-wide, not a layout change)`);
  return new Error(`HTTP ${status}`);
}

export async function fetchRetry(url, options = {}, { retries = 3, backoffMs = 2000, timeoutMs = 45000 } = {}) {
  let lastErr;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const res = await curlFetch(url, options, timeoutMs);
      if ((res.status >= 500 || res.status === 429) && attempt < retries) {
        lastErr = new Error(`HTTP ${res.status}`);
      } else {
        return res;
      }
    } catch (e) {
      lastErr = e;
      // Native fetch can't take an extra CA per request, so it would fail the same way.
      if (options.extraCa) {
        lastErr = new Error(describe('curl', e));
      } else {
        // curl unavailable or failed hard — try native fetch once per attempt
        try {
          return await nativeFetch(url, options, timeoutMs);
        } catch (e2) {
          // Keep both causes: "fetch failed" alone hides blocks, resets and TLS errors.
          lastErr = new Error(`${describe('curl', e)}; ${describe('fetch', e2)}`);
        }
      }
    }
    await new Promise((r) => setTimeout(r, backoffMs * (attempt + 1)));
  }
  throw lastErr;
}

async function curlFetch(url, options, timeoutMs) {
  const dir = await mkdtemp(path.join(tmpdir(), 'fundradar-'));
  const bodyFile = path.join(dir, 'body');
  const headerFile = path.join(dir, 'headers');
  const args = ['-sS', '--max-time', String(Math.ceil(timeoutMs / 1000)), '-D', headerFile, '-o', bodyFile, '-w', '%{http_code}'];

  if (options.extraCa) args.push('--cacert', await caBundle(options.extraCa));
  args.push('-A', options.headers?.['User-Agent'] ?? 'Mozilla/5.0 (compatible; BidRadar/0.1)');
  if (options.method && options.method !== 'GET') args.push('-X', options.method);
  for (const [k, v] of Object.entries(options.headers ?? {})) {
    if (k.toLowerCase() !== 'user-agent') args.push('-H', `${k}: ${v}`);
  }
  if (options.form) {
    for (const [name, json] of Object.entries(options.form)) {
      args.push('-F', `${name}=${json};type=application/json`);
    }
  } else if (options.body) {
    args.push('--data-binary', options.body);
  }
  args.push(url);

  try {
    const { stdout } = await exec('curl', args, { maxBuffer: 64 * 1024 * 1024 });
    const status = Number(stdout.trim());
    if (!status) throw new Error(`curl gave no status for ${url}`);
    // options.charset: for legacy pages served as ISO-8859-1/windows-1252 (GIZ).
    const raw = options.charset
      ? await readFile(bodyFile).then((b) => new TextDecoder(options.charset).decode(b)).catch(() => '')
      : await readFile(bodyFile, 'utf8').catch(() => '');
    const headers = await readFile(headerFile, 'utf8').catch(() => '');
    const lastResponse = headers.split(/\r?\n\r?\n/).filter((block) => /^HTTP\//.test(block)).at(-1) ?? '';
    const cookies = [...lastResponse.matchAll(/^set-cookie:\s*([^\r\n]+)/gim)].map((match) => match[1]);
    const location = lastResponse.match(/^location:\s*([^\r\n]+)/im)?.[1]?.trim() ?? null;
    return makeRes(status, raw, cookies, location);
  } finally {
    rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

// System trust store + one extra intermediate, written once per process per intermediate.
const SYSTEM_CA = ['/etc/ssl/certs/ca-certificates.crt', '/etc/pki/tls/certs/ca-bundle.crt', '/etc/ssl/cert.pem'];
const bundles = new Map();
async function caBundle(extraCa) {
  if (!bundles.has(extraCa)) {
    bundles.set(extraCa, (async () => {
      let system = '';
      for (const f of SYSTEM_CA) { system = await readFile(f, 'utf8').catch(() => ''); if (system) break; }
      if (!system) throw new Error('no system CA bundle found for extraCa');
      const out = path.join(await mkdtemp(path.join(tmpdir(), 'fundradar-ca-')), 'bundle.pem');
      await writeFile(out, `${system}\n${await readFile(extraCa, 'utf8')}`);
      return out;
    })());
  }
  return bundles.get(extraCa);
}

function describe(label, err) {
  const detail = String(err?.stderr ?? '').trim().split('\n').pop() || err?.cause?.code || err?.cause?.message || err?.message || String(err);
  return `${label}${err?.code && typeof err.code === 'number' ? ` (${err.code})` : ''}: ${detail}`.slice(0, 300);
}

async function nativeFetch(url, options, timeoutMs) {
  const { extraCa, charset, ...rest } = options;
  const opts = { ...rest, signal: AbortSignal.timeout(timeoutMs) };
  if (options.form) {
    const fd = new FormData();
    for (const [name, json] of Object.entries(options.form)) {
      fd.append(name, new Blob([json], { type: 'application/json' }));
    }
    opts.body = fd;
    delete opts.form;
  }
  const res = await fetch(url, opts);
  const raw = charset ? new TextDecoder(charset).decode(await res.arrayBuffer()) : await res.text();
  return makeRes(res.status, raw, res.headers.getSetCookie(), res.headers.get('location'));
}

// Minimal per-host cookie jar for sites that set a session cookie during a
// redirect handshake (AFD dgMarket, eu-supply detail pages).
export function makeCookieJar() {
  const jar = new Map(); // host -> Map(name -> value)
  return {
    store(url, cookies = []) {
      const host = new URL(url).host;
      if (!jar.has(host)) jar.set(host, new Map());
      for (const c of cookies) {
        const [pair] = c.split(';');
        const i = pair.indexOf('=');
        if (i > 0) jar.get(host).set(pair.slice(0, i).trim(), pair.slice(i + 1).trim());
      }
    },
    header(url) {
      const m = jar.get(new URL(url).host);
      return m ? [...m].map(([k, v]) => `${k}=${v}`).join('; ') : '';
    },
  };
}

// GET that follows redirects itself, carrying cookies between hops (curl
// doesn't follow redirects, and these sites loop forever without the cookie).
export async function getWithCookies(url, jar, { label = 'session', maxHops = 8, timeoutMs = 45000, fetcher = fetchRetry } = {}) {
  let current = url;
  for (let hop = 0; hop < maxHops; hop++) {
    const cookie = jar.header(current);
    const res = await fetcher(current, { headers: { 'User-Agent': BROWSER_UA, ...(cookie ? { Cookie: cookie } : {}) } }, { timeoutMs });
    jar.store(current, res.cookies);
    if (res.status >= 300 && res.status < 400 && res.location) {
      current = new URL(res.location, current).toString();
      continue;
    }
    if (!res.ok) throw httpStatusError(res.status, await res.text());
    return res.text();
  }
  throw new Error(`${label}: redirect loop`);
}

// `location` is the Location header of a 3xx (curl doesn't follow redirects),
// for sources that walk a redirect handshake themselves (getWithCookies).
function makeRes(status, raw, cookies = [], location = null) {
  return {
    status,
    ok: status >= 200 && status < 300,
    cookies,
    location,
    text: async () => raw,
    json: async () => JSON.parse(raw),
  };
}
