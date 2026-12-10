// Loading a scenario folder, the way the family's engines (Lilienstern, OpenColumns, OpenStrata,
// OpenSignalbox) load a game folder:
//
//   scenario.toml   the scenario: powers, regions and fronts, issues and the clauses that settle
//                   them, objectives (with their weights and partial forms), influence actions,
//                   mediators, toggles and presets, bot levels, the historical outcome; `include`
//                   adds more files of the same kind
//   params.toml     its numbers, used as $name anywhere in the TOML and the scripts
//   *.pax           event scripts (src/script.js)
//   i18n/<lang>.toml  texts, one table per language (src/i18n.js), read flat
//   map.json        the base map (projection, land, lakes, rivers), if [scenario] map names it
//
// `loadGame(read, opts)` takes a function that reads a file of the folder by name (from disk in
// Node, by fetch in a browser) and gives back the scenario, checked: first against the schema
// (src/scenario-schema.js), then every cross-reference; every error names its file and key.
import { parseToml } from './toml.js';
import { readParams, applyParams, substitute } from './params.js';
import { compileScript, checkScripts } from './script.js';
import { validate } from './schema.js';
import { SCHEMA } from './scenario-schema.js';

export class GameError extends Error {
  constructor(errors) {
    super(errors.length === 1 ? errors[0] : `${errors.length} problems:\n  ${errors.join('\n  ')}`);
    this.errors = errors;
  }
}

const list = (x) => (x === undefined ? [] : Array.isArray(x) ? x : [x]);
const text = (x) => (x === undefined ? null : typeof x === 'string' ? { en: x } : x);

/** What a scenario.toml may leave out. */
export const DEFAULTS = {
  scenario: { language: 'en', languages: ['en'], rounds: 8, calendar: [], seats_min: 1, seats_max: 8, style: 'plain', year: 0, map: '' },
  war: { resume_at: 2, collapse_at: 8, speed: 1, stall_money: 2, stall_opinion: 3, stall_exhaustion: 1, shift: 0.25, final_rounds: 3, upkeep: 0.25, progress: 1 },
  score: { durable_bonus: 5, humiliation: 6, opinion_bonus: 5, collapse_penalty: 15, collapse_share: 0.5, par: 50, refuse_penalty: 5, status_quo: 0.5 },
  hand: { draw: 3, conflict: 1 },
  agenda: { per_round: 6, per_power: 2, max_clauses: 3, lapse: 2, events_per_round: 1 },
  opinion: { per_point: 2, floor: 10, step: 8, ball: 1, bribe_found: 6 },
  reputation: { start: 60, broken: 15, false_accusation: 5, ingratitude: 4, bribe_found: 10, spy_caught: 6, refuse_treaty: 8 },
  action: {
    ball: { cost: 6, guests: 2, goodwill: 2, opinion: 1 },
    spy: { cost: 5, chance: 0.25, reputation: 6 },
    bribe: { amounts: [5, 10, 20], chance: 0.2, reputation: 10, opinion: 6 },
    favour: {},
    mobilise: { cost: 6, forces: 2, clock: 0.5, reputation: 2, opinion: 2 },
    letters: { per_round: 1, bonus: {} },
  },
  bot: {
    easy: { accept: 0.3, patience: 0.4, bluff: 0, renege: 0, insight: 0.3, proposals: 1, spend: 0.2, logroll: 0.6, noise: 0.6, help: 0.6, hold: 1, block: 0.35, overplay: 0 },
    normal: { accept: 0.55, patience: 0.5, bluff: 0.1, renege: 0.05, insight: 0.6, proposals: 2, spend: 0.4, logroll: 1, noise: 0.25, help: 0.2, hold: 2.5, block: 0.5, overplay: 0.03 },
    hard: { accept: 0.6, patience: 0.6, bluff: 0.2, renege: 0.12, insight: 0.9, proposals: 2, spend: 0.6, logroll: 1.2, noise: 0.08, help: 0, hold: 3, block: 0.9, overplay: 0.05 },
  },
};

/** The engine's own toggles: every feature can be switched (a scenario may add its own). */
export const ENGINE_TOGGLES = [
  ['favours', 'influence'], ['bribes', 'influence'], ['marriages', 'influence'], ['spies', 'influence'], ['letters', 'influence'],
  ['opinion', 'influence'], ['balls', 'influence'], ['precedence', 'influence'], ['mediators', 'influence'], ['threats', 'influence'],
  ['durable', 'scoring'], ['home_opinion', 'scoring'], ['war_clock', 'war'], ['front', 'war'], ['events', 'events'],
  ['plenary', 'rules'], ['package_deals', 'rules'], ['open_aims', 'information', false], ['hints', 'information'],
  ['promises', 'rules'], ['llm', 'envoys', false], ['timers', 'rules', false], ['guide', 'information'],
];

/** Kinds of clause and who signs each by default (a clause's `signers` overrides). */
export const KINDS = ['cede', 'keep', 'restore', 'indemnity', 'guarantee', 'recognise', 'marry', 'demilitarise', 'trade', 'principle', 'precedence', 'neutral', 'league', 'title'];
const TERRITORIAL = ['cede', 'keep', 'restore'];

/** Reads a scenario folder. `read(name)` gives a file's text (or a promise of it). */
export async function loadGame(read, opts = {}) {
  const errors = [];
  let params = {};
  try { params = readParams(await read('params.toml'), 'params.toml'); } catch (e) {
    if (!/ENOENT|404/.test(String(e.message))) throw e;
  }
  params = applyParams(params, opts.params || {});
  const docs = [];
  const readToml = async (file) => {
    const t = substitute(params, file, await read(file));
    const { value, lines } = parseToml(t, file);
    docs.push({ file, value, lines });
    for (const inc of list(value.include)) if (inc) await readToml(inc);
  };
  await readToml('scenario.toml');

  // The schema, file by file (each file holds part of the whole).
  for (const d of docs) {
    for (const p of validate(d.value, SCHEMA)) {
      const key = p.split(':')[0].replace(/\[(\d+)\]/g, '.$1');
      const line = d.lines.get(key) || d.lines.get(key.split('.').slice(0, 2).join('.'));
      errors.push(`${d.file}${line ? `:${line}` : ''}: ${p}`);
    }
  }
  if (errors.length) throw new GameError(errors);

  const root = docs[0].value;
  const all = (key) => docs.flatMap((d) => list(d.value[key]).map((x, i) => ({ x, file: d.file, line: d.lines.get(`${key}.${i}`) })));
  const bad = (it, msg) => errors.push(`${it.file}${it.line ? `:${it.line}` : ''}: ${msg}`);
  const declare = (key, make) => {
    const out = {};
    for (const it of all(key)) {
      if (out[it.x.id]) { bad(it, `${key} ${it.x.id} is declared twice`); continue; }
      const v = make(it.x, it);
      if (v) out[it.x.id] = { id: it.x.id, ...v };
    }
    return out;
  };
  const merged = (k) => Object.assign({}, ...docs.map((d) => d.value[k] || {}));

  const G = { params, version: 1 };
  G.scenario = { ...DEFAULTS.scenario, ...merged('scenario') };
  G.scenario.name = text(G.scenario.name);
  G.scenario.dates = text(G.scenario.dates);
  G.scenario.intro = text(G.scenario.intro);
  G.scenario.sources = text(G.scenario.sources);
  G.scenario.calendar = G.scenario.calendar.map(text);
  G.language = G.scenario.language;
  G.languages = G.scenario.languages;
  G.war = { ...DEFAULTS.war, ...merged('war') };
  G.score = { ...DEFAULTS.score, ...merged('score') };
  G.hand = { ...DEFAULTS.hand, ...merged('hand') };
  G.agenda = { ...DEFAULTS.agenda, ...merged('agenda') };
  G.opinion = { ...DEFAULTS.opinion, ...merged('opinion') };
  G.reputation = { ...DEFAULTS.reputation, ...merged('reputation') };

  G.powers = declare('power', (x) => ({
    name: text(x.name), adjective: text(x.adjective) || text(x.name), envoy: text(x.envoy), envoys: text(x.envoys), title: text(x.title),
    colour: x.colour || '#777777', major: x.major !== false, rank: x.rank ?? 99, money: x.money ?? 30, opinion: x.opinion ?? 55,
    reputation: x.reputation ?? G.reputation.start, persona: text(x.persona), claims: list(x.claims), capital: x.capital || null,
    seal: x.seal || '', draw: x.draw ?? null, note: text(x.note), mediator: !!x.mediator, source: x.source || '',
    seated: x.seated !== false, playable: x.seated !== false && (x.major !== false || !!x.playable),
    // A power not at the table (seated = false) receives the treaty at the end: it accepts a net public
    // loss up to `tolerance`; beyond it, it refuses with a chance that grows with the excess (`defiance`).
    tolerance: x.tolerance ?? null, defiance: x.defiance ?? 1,
  }));
  // Powers not at the table: they sign nothing, play no part in the sessions, and receive the treaty.
  G.absent = Object.values(G.powers).filter((p) => !p.seated).sort((a, b) => a.rank - b.rank || a.id.localeCompare(b.id)).map((p) => p.id);
  G.order = Object.values(G.powers).filter((p) => p.seated).sort((a, b) => a.rank - b.rank || a.id.localeCompare(b.id)).map((p) => p.id);
  G.majors = G.order.filter((p) => G.powers[p].major);
  G.minors = G.order.filter((p) => !G.powers[p].major);
  // The powers people may play: the major powers, then any minor marked playable (for tables of 6 to 8).
  G.players = [...G.majors, ...G.minors.filter((p) => G.powers[p].playable)];
  if (G.majors.length < 2) errors.push('scenario.toml: a scenario needs at least two major powers ([[power]] with major = true)');

  G.fronts = declare('front', (x, it) => {
    for (const side of x.sides) for (const p of side) if (!G.powers[p]) bad(it, `front ${x.id}: ${p} is not a power`);
    return { name: text(x.name), sides: x.sides, active: x.active !== false };
  });
  G.regions = declare('region', (x, it) => {
    for (const k of ['sovereign', 'occupier']) if (x[k] && !G.powers[x[k]]) bad(it, `region ${x.id}: ${k} ${x[k]} is not a power`);
    for (const p of Object.keys(x.forces || {})) if (!G.powers[p]) bad(it, `region ${x.id}: forces of ${p}, which is not a power`);
    if (x.front && !G.fronts[x.front]) bad(it, `region ${x.id}: front ${x.front} is not a front`);
    return {
      name: text(x.name), lat: x.lat, lon: x.lon, sovereign: x.sovereign || '', occupier: x.occupier || x.sovereign || '',
      forces: x.forces || {}, front: x.front || '', value: x.value ?? 1, note: text(x.note), source: x.source || '', label: x.label || 'e', minor: !!x.minor,
    };
  });
  for (const p of Object.values(G.powers)) if (p.capital && !G.regions[p.capital]) errors.push(`scenario.toml: power ${p.id}: capital ${p.capital} is not a region`);

  // Toggles: the engine's, then the scenario's (which may also change an engine toggle's default).
  G.toggles = {};
  for (const [id, group, def = true] of ENGINE_TOGGLES) G.toggles[id] = { id, group, default: def, needs: [], name: null, about: null, engine: true };
  for (const it of all('toggle')) {
    const x = it.x;
    G.toggles[x.id] = { ...(G.toggles[x.id] || { group: 'scenario', engine: false }), id: x.id, default: x.default ?? G.toggles[x.id]?.default ?? true, group: x.group || G.toggles[x.id]?.group || 'scenario', needs: list(x.needs), name: text(x.name), about: text(x.about) };
  }
  for (const t of Object.values(G.toggles)) for (const n of t.needs) if (!G.toggles[n]) errors.push(`scenario.toml: toggle ${t.id}: needs ${n}, which is not a toggle`);

  // Venues: a congress held at two tables (Münster and Osnabrück). A package is negotiated at one.
  G.venues = declare('venue', (x) => ({ name: text(x.name), about: text(x.about), source: x.source || '' }));
  G.issues = declare('issue', (x, it) => {
    for (const r of list(x.regions)) if (!G.regions[r]) bad(it, `issue ${x.id}: region ${r} is not a region`);
    if (x.toggle && !G.toggles[x.toggle]) bad(it, `issue ${x.id}: toggle ${x.toggle} is not a toggle`);
    if (x.venue && !G.venues[x.venue]) bad(it, `issue ${x.id}: venue ${x.venue} is not a venue`);
    return { name: text(x.name), about: text(x.about), source: x.source || '', regions: list(x.regions), toggle: x.toggle || null, order: x.order ?? 0, venue: x.venue || null };
  });

  G.clauses = declare('clause', (x, it) => {
    const where = `clause ${x.id}`;
    if (!G.issues[x.issue]) bad(it, `${where}: issue ${x.issue} is not an issue`);
    for (const k of ['from', 'to', 'of']) if (x[k] && !G.powers[x[k]]) bad(it, `${where}: ${k} ${x[k]} is not a power`);
    for (const k of ['by', 'powers', 'signers', 'also']) for (const p of list(x[k])) if (!G.powers[p]) bad(it, `${where}: ${k}: ${p} is not a power`);
    for (const p of Object.keys(x.public || {})) if (!G.powers[p]) bad(it, `${where}: public: ${p} is not a power`);
    if (x.region && !G.regions[x.region]) bad(it, `${where}: region ${x.region} is not a region`);
    for (const r of list(x.regions)) if (!G.regions[r]) bad(it, `${where}: region ${r} is not a region`);
    if (TERRITORIAL.includes(x.kind) && (!x.region || !x.to)) bad(it, `${where}: a ${x.kind} clause needs a region and to`);
    if (x.kind === 'indemnity' && (!x.from || !x.to || !(x.amount >= 0))) bad(it, `${where}: an indemnity needs from, to and amount`);
    if (x.kind === 'marry' && list(x.powers).length !== 2) bad(it, `${where}: a marriage needs powers = [a, b]`);
    if (x.toggle && !G.toggles[x.toggle]) bad(it, `${where}: toggle ${x.toggle} is not a toggle`);
    const region = x.region ? G.regions[x.region] : null;
    const from = x.from || (region ? (x.kind === 'restore' ? region.occupier : region.sovereign) : '') || '';
    const c = {
      issue: x.issue, kind: x.kind, slot: x.slot || x.issue, region: x.region || null, regions: [...(x.region ? [x.region] : []), ...list(x.regions)],
      from: from || null, to: x.to || null, part: x.part ?? 1, amount: x.amount ?? 0, by: list(x.by), of: x.of || null, powers: list(x.powers),
      public: x.public || {}, historical: !!x.historical, compromise: !!x.compromise, text: text(x.text), short: text(x.short), toggle: x.toggle || (x.kind === 'marry' ? 'marriages' : null), source: x.source || '',
    };
    c.signers = x.signers ? [...x.signers] : defaultSigners(G, c, region);
    for (const p of list(x.also)) if (!c.signers.includes(p)) c.signers.push(p);
    c.signers = G.order.filter((p) => c.signers.includes(p));
    if (!c.signers.length) bad(it, `${where}: nobody signs it`);
    return c;
  });
  G.slots = {};
  for (const c of Object.values(G.clauses)) (G.slots[c.slot] = G.slots[c.slot] || []).push(c.id);

  const shares = (arr, it, key) => (arr || []).map((f) => {
    if (!G.clauses[f.clause]) bad(it, `objective ${it.x.id}: ${key}: clause ${f.clause} is not a clause`);
    return { clause: f.clause, share: f.share ?? 1 };
  });
  G.objectives = declare('objective', (x, it) => {
    if (!G.powers[x.power]) bad(it, `objective ${x.id}: power ${x.power} is not a power`);
    if (!G.powers[x.power]?.seated && G.powers[x.power]) bad(it, `objective ${x.id}: ${x.power} is not at the table (seated = false) and has no hand`);
    if (!x.measure && !(x.forms || []).length && !(x.avoid || []).length) bad(it, `objective ${x.id}: needs forms (clauses that achieve it), avoid (clauses that spoil it) or a measure`);
    if (x.measure === 'progress' && !x.of) bad(it, `objective ${x.id}: measure progress needs of (how many clauses make it whole)`);
    if (x.issue && !G.issues[x.issue]) bad(it, `objective ${x.id}: issue ${x.issue} is not an issue`);
    const forms = shares(x.forms, it, 'forms');
    const avoid = shares(x.avoid, it, 'avoid');
    const issue = x.issue || G.clauses[(forms[0] || avoid[0] || {}).clause]?.issue || null;
    return {
      power: x.power, kind: x.kind, weight: x.weight, fixed: !!x.fixed, draw: x.draw ?? (x.fixed ? 0 : 1), forms, avoid, issue,
      name: text(x.name), hint: text(x.hint), source: x.source || '',
      ...(x.measure ? { measure: x.measure, of: x.of ?? null } : {}),
    };
  });
  // Objectives that collide with another power's (a clause one wants and another avoids, or two
  // clauses of one slot wanted by different powers) are drawn [hand] conflict times as often.
  const wants = new Map(); const fears = new Map();
  for (const o of Object.values(G.objectives)) {
    for (const f of o.forms) { const c = G.clauses[f.clause]; if (!c) continue; (wants.get(c.slot) || wants.set(c.slot, []).get(c.slot)).push({ p: o.power, c: c.id }); }
    for (const f of o.avoid) (fears.get(f.clause) || fears.set(f.clause, []).get(f.clause)).push(o.power);
  }
  for (const o of Object.values(G.objectives)) {
    const clash = o.forms.some((f) => {
      const c = G.clauses[f.clause];
      return c && ((fears.get(c.id) || []).some((q) => q !== o.power) || (wants.get(c.slot) || []).some((x) => x.p !== o.power && x.c !== c.id));
    }) || o.avoid.some((f) => (wants.get(G.clauses[f.clause]?.slot) || []).some((x) => x.p !== o.power && x.c === f.clause));
    o.clash = clash;
    o.drawWeight = o.draw * (clash ? G.hand.conflict : 1);
  }
  for (const p of Object.values(G.powers)) {
    const pool = Object.values(G.objectives).filter((o) => o.power === p.id);
    p.pool = pool.map((o) => o.id);
    p.fixed = pool.filter((o) => o.fixed).map((o) => o.id);
    const draw = p.draw ?? (p.major ? G.hand.draw : p.playable ? 1 : 0);
    p.drawCount = Math.min(draw, pool.filter((o) => !o.fixed && o.draw > 0).length);
    if (p.major && p.seated && !pool.length) errors.push(`scenario.toml: power ${p.id} has no objectives`);
  }

  G.actions = {};
  for (const [id, d] of Object.entries(DEFAULTS.action)) G.actions[id] = { id, toggle: { ball: 'balls', spy: 'spies', bribe: 'bribes', favour: 'favours', mobilise: 'threats', letters: 'letters' }[id], ...d, name: null, about: null };
  for (const it of all('action')) {
    const x = it.x;
    G.actions[x.id] = { ...G.actions[x.id], ...x, name: text(x.name), about: text(x.about) };
    if (x.toggle && !G.toggles[x.toggle]) bad(it, `action ${x.id}: toggle ${x.toggle} is not a toggle`);
    for (const p of Object.keys(x.bonus || {})) if (!G.powers[p]) bad(it, `action ${x.id}: bonus for ${p}, which is not a power`);
  }

  G.mediators = declare('mediator', (x, it) => {
    if (x.power && !G.powers[x.power]) bad(it, `mediator ${x.id}: ${x.power} is not a power`);
    if (x.toggle && !G.toggles[x.toggle]) bad(it, `mediator ${x.id}: toggle ${x.toggle} is not a toggle`);
    return { name: text(x.name), power: x.power || null, toggle: x.toggle || 'mediators', every: x.every || 1, about: text(x.about), source: x.source || '' };
  });

  G.presets = declare('preset', (x, it) => {
    const on = {};
    for (const [k, v] of Object.entries(x.toggles || {})) {
      if (!G.toggles[k]) bad(it, `preset ${x.id}: there is no toggle ${k}`);
      else on[k] = v;
    }
    return { name: text(x.name), about: text(x.about), toggles: on, difficulty: x.difficulty || null, rounds: x.rounds || null, speed: x.speed ?? null, timer: x.timer ?? null };
  });

  G.bots = {};
  for (const [id, d] of Object.entries(DEFAULTS.bot)) G.bots[id] = { id, ...d, name: null };
  for (const it of all('bot')) G.bots[it.x.id] = { ...(G.bots[it.x.id] || DEFAULTS.bot.normal), ...it.x, name: text(it.x.name) };

  G.history = all('history').map((it) => {
    const x = it.x;
    if (!G.powers[x.power]) bad(it, `history: ${x.power} is not a power`);
    for (const c of list(x.clauses)) if (!G.clauses[c]) bad(it, `history ${x.power}: clause ${c} is not a clause`);
    return { power: x.power, text: text(x.text), clauses: list(x.clauses), source: x.source || '' };
  });

  // Scripts.
  G.events = [];
  for (const f of list(root.scripts)) {
    try { G.events.push(...compileScript(f, substitute(params, f, await read(f)))); } catch (e) { errors.push(e.message); }
  }
  errors.push(...checkScripts(G, G.events));

  // Texts.
  G.texts = {};
  for (const lang of G.languages) {
    try {
      const { value } = parseToml(await read(`i18n/${lang}.toml`), `i18n/${lang}.toml`);
      G.texts[lang] = flatten(value);
    } catch (e) {
      if (!/ENOENT|404/.test(String(e.message))) errors.push(e.message);
      G.texts[lang] = {};
    }
  }
  if (G.scenario.map && opts.map !== false) {
    try { G.map = JSON.parse(await read(G.scenario.map)); } catch (e) { errors.push(`${G.scenario.map}: ${e.message}`); }
  }
  if (errors.length) throw new GameError(errors);
  return G;
}

function defaultSigners(G, c, region) {
  const out = new Set();
  const add = (p) => { if (p && G.powers[p]) out.add(p); };
  switch (c.kind) {
    case 'cede': case 'keep': case 'restore':
      add(c.from); add(c.to); if (region) { add(region.sovereign); add(region.occupier); }
      break;
    case 'indemnity': case 'trade': add(c.from); add(c.to); break;
    case 'guarantee': case 'recognise': c.by.forEach(add); add(c.of); break;
    case 'marry': c.powers.forEach(add); break;
    case 'demilitarise': if (region) { add(region.sovereign); add(region.occupier); } c.powers.forEach(add); break;
    default: G.majors.forEach(add);
  }
  if (!out.size) G.majors.forEach(add);
  return [...out];
}

function flatten(obj, prefix = '', out = {}) {
  for (const [k, v] of Object.entries(obj)) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === 'object' && !Array.isArray(v)) flatten(v, key, out);
    else out[key] = v;
  }
  return out;
}

/** The toggles in force: the defaults, a preset's, then single overrides; a toggle whose needs are off is off. */
export function resolveToggles(G, preset, overrides = {}) {
  const on = {};
  for (const t of Object.values(G.toggles)) on[t.id] = t.default;
  if (preset && G.presets[preset]) Object.assign(on, G.presets[preset].toggles);
  for (const [k, v] of Object.entries(overrides)) if (k in on) on[k] = !!v;
  let changed = true;
  while (changed) {
    changed = false;
    for (const t of Object.values(G.toggles)) if (on[t.id] && t.needs.some((n) => !on[n])) { on[t.id] = false; changed = true; }
  }
  return on;
}
