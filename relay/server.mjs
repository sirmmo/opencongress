// The OpenCongress envoy relay: writes bot envoys' letters with a language model on OpenRouter (any
// OpenAI-compatible API) for players who have not connected their own account. Modelled on the
// OpenColumns relay (Column Inches), with the same safeguards: only the game's own origins, rate
// limits per IP and per day, answers cached by a hash of the request, the key from a Docker secret,
// nothing logged of the key or of players' letters.
//
//   POST /envoy   { scenario, round, roundsMax, clock, job } -> { content } (the model's JSON answer)
//   GET  /healthz -> { ok, model, key, scenarios }
//
// The relay builds the prompt itself (src/envoy.js) from the scenario folder (GAME_DIR/<scenario>)
// and the job, so it can only ever ask for a letter of the game: never an open door to the model.
// No dependencies: Node 22's fetch.
import http from 'node:http';
import { createHash } from 'node:crypto';
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { loadGameDir } from '../src/node.js';
import { letterPrompt, chatBody, checkJob } from '../src/envoy.js';

export const DEFAULT_ORIGINS = 'https://ingmmo.com,https://*.builds.wavedashcdn.com,https://*.itch.zone,http://localhost,http://127.0.0.1';

export function configFromEnv(env = process.env) {
  const num = (k, d) => (env[k] !== undefined && env[k] !== '' && Number.isFinite(Number(env[k])) ? Number(env[k]) : d);
  let key = env.OPENROUTER_API_KEY || '';
  const secret = env.OPENROUTER_KEY_FILE || '/run/secrets/openrouter_key';
  if (existsSync(secret)) key = readFileSync(secret, 'utf8').trim() || key;
  return {
    port: num('PORT', 8080),
    gameDir: env.GAME_DIR || '',
    model: env.MODEL || 'anthropic/claude-haiku-5.5',
    baseURL: (env.OPENAI_BASE_URL || 'https://openrouter.ai/api/v1').replace(/\/+$/, ''),
    apiKey: key,
    origins: (env.ALLOWED_ORIGINS || DEFAULT_ORIGINS).split(',').map((s) => s.trim()).filter(Boolean),
    perIp: num('RATE_PER_IP', 120),
    window: num('RATE_WINDOW_MS', 3600_000),
    dailyCap: num('DAILY_CAP', 2000),
    timeout: num('UPSTREAM_TIMEOUT_MS', 30_000),
    maxBody: num('MAX_BODY', 8192),
    cacheMax: num('CACHE_MAX', 1000),
  };
}

export function originAllowed(origin, allowed) {
  if (!origin || typeof origin !== 'string') return false;
  let u;
  try { u = new URL(origin); } catch { return false; }
  if (u.origin !== origin) return false;
  for (const a of allowed) {
    if (a === origin) return true;
    const m = /^(https?):\/\/\*\.(.+)$/.exec(a);
    if (m && u.protocol === `${m[1]}:` && u.hostname.endsWith(`.${m[2]}`) && !u.port) return true;
    if ((a === 'http://localhost' || a === 'http://127.0.0.1') && u.protocol === 'http:' && u.hostname === new URL(a).hostname) return true;
  }
  return false;
}

export async function createRelay(cfg = configFromEnv()) {
  const games = new Map();
  if (cfg.gameDir) {
    for (const d of readdirSync(cfg.gameDir, { withFileTypes: true })) {
      if (d.isDirectory() && existsSync(join(cfg.gameDir, d.name, 'scenario.toml'))) games.set(d.name, await loadGameDir(join(cfg.gameDir, d.name), { map: false }));
    }
  }
  const hits = new Map();
  const cache = new Map();
  let day = '';
  let today = 0;
  const limited = (ip) => {
    const now = Date.now();
    const h = (hits.get(ip) || []).filter((t) => now - t < cfg.window);
    h.push(now);
    hits.set(ip, h);
    return h.length > cfg.perIp;
  };
  async function ask(messages) {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), cfg.timeout);
    try {
      const res = await fetch(`${cfg.baseURL}/chat/completions`, {
        method: 'POST', signal: ctl.signal,
        headers: { authorization: `Bearer ${cfg.apiKey}`, 'content-type': 'application/json', 'X-OpenRouter-Title': 'OpenCongress relay' },
        body: JSON.stringify(chatBody(messages, cfg.model)),
      });
      if (!res.ok) return { status: res.status === 429 ? 429 : 502 };
      const data = await res.json();
      const content = data?.choices?.[0]?.message?.content;
      return content ? { content } : { status: 502 };
    } catch { return { status: 504 }; } finally { clearTimeout(timer); }
  }
  const server = http.createServer(async (req, res) => {
    const origin = req.headers.origin;
    const ok = originAllowed(origin, cfg.origins);
    const send = (status, body) => {
      const h = { 'content-type': 'application/json', vary: 'origin' };
      if (ok) Object.assign(h, { 'access-control-allow-origin': origin, 'access-control-allow-methods': 'GET, POST', 'access-control-allow-headers': 'content-type' });
      res.writeHead(status, h);
      res.end(JSON.stringify(body));
    };
    if (req.method === 'OPTIONS') return send(ok ? 204 : 403, {});
    if (req.method === 'GET' && req.url === '/healthz') return send(200, { ok: true, model: cfg.model, key: !!cfg.apiKey, scenarios: [...games.keys()] });
    if (req.method !== 'POST' || req.url !== '/envoy') return send(404, { error: 'not found' });
    if (!ok) return send(403, { error: 'origin' });
    const ip = (req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();
    if (limited(ip)) return send(429, { error: 'rate' });
    let raw = '';
    for await (const chunk of req) { raw += chunk; if (raw.length > cfg.maxBody) return send(413, { error: 'size' }); }
    let body;
    try { body = JSON.parse(raw); } catch { return send(400, { error: 'json' }); }
    const G = games.get(body && body.scenario);
    const checked = G && checkJob(G, body);
    if (!checked) return send(400, { error: 'job' });
    const messages = letterPrompt(G, checked.S, checked.job);
    const key = createHash('sha256').update(JSON.stringify(messages)).digest('hex');
    if (cache.has(key)) return send(200, { content: cache.get(key), cached: true });
    if (!cfg.apiKey) return send(503, { error: 'no model' });
    const d = new Date().toISOString().slice(0, 10);
    if (d !== day) { day = d; today = 0; }
    if (++today > cfg.dailyCap) return send(429, { error: 'daily' });
    const r = await ask(messages);
    if (!r.content) return send(r.status || 502, { error: 'upstream' });
    cache.set(key, r.content);
    if (cache.size > cfg.cacheMax) cache.delete(cache.keys().next().value);
    return send(200, { content: r.content });
  });
  return { server, games, cfg };
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const cfg = configFromEnv();
  const { server, games } = await createRelay(cfg);
  server.listen(cfg.port, () => console.log(`opencongress relay on :${cfg.port}, model ${cfg.model}, key ${cfg.apiKey ? 'yes' : 'no'}, scenarios ${[...games.keys()].join(', ') || 'none'}`));
}
