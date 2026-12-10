// Envoys who write their own letters, in character, with a language model (opt-in).
//
// The model only writes words. Every decision (what to propose, sign, reject, promise) is the rule
// bot's (src/bots.js), taken before the model is asked; the model is told what was decided and
// writes the letter that carries it. It cannot add clauses, sign, or make a promise binding: its
// text is checked (length, no markup) and shown as the envoy's words, and a promise in it binds
// as little as a person's would. Without a model, or when the model fails, the game's own letter
// templates are used: everything degrades to the rule-based envoys.
//
// Two ways to a model, as in Column Inches: the player's own OpenRouter account
// (src/openrouter.js, OAuth PKCE, the key in memory only), or the game's relay (relay/server.mjs),
// which holds the game's key and asks the same prompt. The prompt is built here, the same for both.
import { named } from './i18n.js';

export const LIMITS = { text: 700, history: 6, quoteless: true };

const LANGS = { en: 'English', it: 'Italian', de: 'German', fr: 'French' };

/** The words of a clause as the envoy may cite it. */
export function clauseWords(G, id, lang) {
  const c = G.clauses[id];
  return c ? named(c.short || c.text, lang) || id : id;
}

/**
 * The chat messages that ask a model for one letter. `job`: { from, to, kind, body (the bot's
 * decision: offer, reply, template, promise), history: [{ from, text }], lang }.
 */
export function letterPrompt(G, S, job) {
  const lang = job.lang || G.language;
  const P = G.powers[job.from];
  const Q = G.powers[job.to];
  const b = job.body || {};
  const clauses = (b.offer || []).map((id) => `- ${clauseWords(G, id, 'en')}`).join('\n');
  const decision = {
    'bot.propose': 'You are proposing the package of clauses below and ask the reader to sign it.',
    'bot.insist': 'You are proposing the package below and, as a negotiating tactic, you overstate how much it matters to you.',
    'bot.agree': 'You accept the reader\'s proposal below and say you will sign it if it is tabled.',
    'bot.counter': 'You cannot accept the reader\'s proposal as it stands, because it gives your sovereign nothing; you will sign it if the clauses you add (listed as "you add") are included.',
    'bot.refuse': 'You decline the reader\'s proposal below, politely and firmly.',
    'bot.refuse-hurts': 'You decline the reader\'s proposal below because some of its clauses (listed as "it would cost you") harm your sovereign; say so plainly and invite another arrangement.',
    'bot.refuse-little': 'You decline the reader\'s proposal below because there is nothing in it for your sovereign; invite them to offer something in return.',
    'bot.reject-hurts': 'You explain why you rejected the reader\'s package below at the signing: some of its clauses (listed as "it would cost you") harm your sovereign.',
    'bot.reject-little': 'You explain why you rejected the reader\'s package below at the signing: it gave your sovereign nothing; it could be bound to something for you.',
    'bot.ball': 'You invite the reader to a ball you are giving.',
    'bot.threat': 'You warn the reader that your armies are ready, without any explicit threat of a date.',
  }[b.template] || 'You write a short diplomatic letter.';
  const cal = G.scenario.calendar[S.round - 1];
  const system = [
    `You write one short letter in a strategy game set at ${named(G.scenario.name, 'en')} (${named(G.scenario.dates, 'en')}).`,
    `You are ${named(P.envoy, 'en') || named(P.name, 'en')}, envoy of ${named(P.name, 'en')}. Manner: ${named(P.persona, 'en') || 'courteous'}.`,
    'Write in character, in the register of a diplomatic letter of the period, but in plain modern language a player can read quickly.',
    'Rules: do not quote real historical people, invent no quotations, and do not attribute words to anyone; you speak only for yourself.',
    'Do not invent clauses, places, offers or promises beyond the decision you are given; mention only the clauses listed.',
    'No markdown, no lists, no headings. At most 90 words. Sign with your title only.',
    `Write in ${LANGS[lang] || 'English'}.`,
    'Answer with JSON: {"text": "<the letter>"}.',
  ].join('\n');
  const user = [
    `Session ${S.round} of ${S.roundsMax}${cal ? ` (${named(cal, 'en')})` : ''}. War clock ${S.clock} of ${G.war.collapse_at}.`,
    `You write to ${named(Q.envoy, 'en') || 'the envoy'} of ${named(Q.name, 'en')}.`,
    decision,
    clauses ? `The clauses:\n${clauses}` : '',
    (b.hurts || []).length ? `It would cost you:\n${b.hurts.map((id) => `- ${clauseWords(G, id, 'en')}`).join('\n')}` : '',
    (b.added || []).length ? `You add:\n${b.added.map((id) => `- ${clauseWords(G, id, 'en')}`).join('\n')}` : '',
    b.promise ? 'You give your word to sign it (a promise, not binding until the treaty).' : '',
    (job.history || []).slice(-LIMITS.history).length ? `Earlier letters between you:\n${job.history.slice(-LIMITS.history).map((h) => `${h.from}: ${String(h.text).slice(0, 300)}`).join('\n')}` : '',
  ].filter(Boolean).join('\n\n');
  return [{ role: 'system', content: system }, { role: 'user', content: user }];
}

export const SCHEMA = {
  name: 'letter',
  strict: true,
  schema: { type: 'object', additionalProperties: false, required: ['text'], properties: { text: { type: 'string' } } },
};

/** The request body for an OpenAI-compatible chat completion (OpenRouter). */
export function chatBody(messages, model, { structured = true, openrouter = true } = {}) {
  const body = { model, messages, temperature: 0.8, max_tokens: 400 };
  if (structured) body.response_format = { type: 'json_schema', json_schema: SCHEMA };
  if (openrouter && structured) body.provider = { require_parameters: true };
  return body;
}

/** What the game sends the relay: the scenario, the session, and the letter's job (no prompt). */
export function relayJob(G, S, job) {
  return {
    scenario: G.scenario.id, round: S.round, roundsMax: S.roundsMax, clock: S.clock,
    job: { from: job.from, to: job.to, kind: job.kind, lang: job.lang, body: { offer: job.body?.offer || [], hurts: job.body?.hurts || [], added: job.body?.added || [], template: job.body?.template || '', promise: !!job.body?.promise }, history: (job.history || []).slice(-LIMITS.history).map((h) => ({ from: String(h.from).slice(0, 24), text: String(h.text).slice(0, 300) })) },
  };
}

/** Checks a relay job against the scenario: the powers and clauses must exist. Returns the job or null. */
export function checkJob(G, req) {
  const j = req && req.job;
  if (!j || !G.powers[j.from] || !G.powers[j.to] || typeof j.body !== 'object') return null;
  const ids = (x) => (Array.isArray(x) ? x.filter((id) => G.clauses[id]).slice(0, 6) : []);
  const offer = ids(j.body.offer);
  const S = { round: Math.max(1, Math.min(30, req.round | 0)), roundsMax: Math.max(1, Math.min(30, req.roundsMax | 0)), clock: Number(req.clock) || 0 };
  return { S, job: { from: j.from, to: j.to, kind: String(j.kind || 'letter'), lang: G.languages.includes(j.lang) || LANGS[j.lang] ? j.lang : G.language, body: { offer, hurts: ids(j.body.hurts), added: ids(j.body.added), template: String(j.body.template || '').slice(0, 24), promise: !!j.body.promise }, history: Array.isArray(j.history) ? j.history.slice(-LIMITS.history).map((h) => ({ from: String(h.from || '').slice(0, 24), text: String(h.text || '').slice(0, 300) })) : [] } };
}

/** The letter's text from a model's answer, checked; or null. */
export function parseLetter(content) {
  if (typeof content !== 'string') return null;
  let s = content.trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '');
  let text = null;
  try { const v = JSON.parse(s); text = v && typeof v.text === 'string' ? v.text : null; } catch {
    const m = /\{[\s\S]*\}/.exec(s);
    if (m) { try { const v = JSON.parse(m[0]); text = typeof v.text === 'string' ? v.text : null; } catch { /* no */ } }
  }
  if (!text) return null;
  text = text.replace(/[*_#`>]/g, '').replace(/<[^>]*>/g, '').replace(/\n{3,}/g, '\n\n').trim();
  if (text.length < 10) return null;
  if (text.length > LIMITS.text) text = `${text.slice(0, LIMITS.text - 1).replace(/\s+\S*$/, '')}…`;
  return text;
}

/**
 * A voice for bot envoys: async (job) => text or null. `via`: { openrouter } (src/openrouter.js
 * client, connected) or { relay: 'https://…' } or { mock: (messages) => content }; `fetch`.
 */
export function createVoice(G, via = {}, opts = {}) {
  const f = opts.fetch || globalThis.fetch;
  let failures = 0;
  const voice = async (S, job) => {
    if (failures >= 3) return null;
    const messages = letterPrompt(G, S, job);
    let content = null;
    try {
      if (via.mock) content = await via.mock(messages, job);
      else if (via.openrouter?.connected) {
        const r = await via.openrouter.chat(chatBody(messages, via.openrouter.model));
        content = r.content || null;
        if (r.problem) voice.problem = r.problem;
      } else if (via.relay) {
        // The relay builds the same prompt itself from the job (it holds the scenario), so it is
        // never an open door to the model.
        const res = await f(`${via.relay.replace(/\/+$/, '')}/envoy`, {
          method: 'POST', headers: { 'content-type': 'application/json' },
          body: JSON.stringify(relayJob(G, S, job)),
        });
        if (res.ok) content = (await res.json()).content || null;
        else voice.problem = res.status === 429 ? 'rate' : 'fail';
      }
    } catch { voice.problem = 'fail'; }
    const text = parseLetter(content);
    if (!text) failures++; else failures = 0;
    return text;
  };
  voice.problem = null;
  return voice;
}
