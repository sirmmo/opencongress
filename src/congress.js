// The congress: its public state and its rules. Everything here is public: every browser of a
// room (and the hot seat, and a replay) builds the same state from the same commands, and the
// state never holds a power's objectives or its letters' words, only what everyone at a congress
// could see: who wrote to whom, what was tabled, who signed, what the treaty says, where the armies
// stand. A power's hand is drawn from its own secret salt (committed by hash at the start, shown
// at the end, src/secret.js); a letter's words travel sealed to its readers (src/seal.js).
//
// A congress runs in sessions (rounds). Each session:
//   talks   letters (offers, promises, threats), influence (balls, spies, gifts, favours called
//           in, troops mobilised), and drafts of packages of clauses. At the end the drafts are
//           tabled in the order of precedence, up to the agenda's size.
//   sign    every power a tabled package affects signs it, signs it on condition that other
//           packages pass ("I sign 4 if you sign 7"), rejects it, or waits. A package whose
//           signers have all signed (and whose conditions hold) enters the treaty.
//   then    the war clock: a session that passed nothing costs every power money, opinion and
//           exhaustion, and moves the clock on; past `resume_at` the front shifts (seeded,
//           weighted by the forces in place); at `collapse_at` the congress collapses into war.
// After the last session: the plenary (every major power ratifies or refuses the whole treaty),
// then the reveal (each power shows its salt; hands, hints and promises are checked) and the score.
//
// Commands ({ t, p, ...} where p is the power acting; `ts` the server's time, for timers):
//   commit {hash}                  a power's commitment to its secret salt (phase commit)
//   msg {to, kind, size, promise?} a letter's envelope: to whom, not what; promise = {hash, due}
//   propose {clauses}              a draft package           withdraw {draft}
//   act {a: ball|spy|bribe|favour|mobilise, ...}            intel {n, hash}  (answer to a spy)
//   sign {pkg, if?}  reject {pkg}  denounce {n, terms, salt}  say {text}  seat {as}
//   done {}                        finished with this phase  advance {phase} (the timer ran out)
//   ratify {yes}                   in the plenary            reveal {salt}
import { rand, seedFrom, weighted } from './rng.js';
import { sha256, canonical } from './sha256.js';
import { resolveToggles } from './game.js';

const TERRITORIAL = ['cede', 'keep', 'restore'];
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const r1 = (x) => Math.round(x * 10) / 10;

// ---------------------------------------------------------------------------------------------
// Secrets: commitments, hands, hints, promises (pure functions of salts; no randomness here)

/** A power's commitment to its salt. */
export const commitOf = (power, salt) => sha256(canonical({ power, salt }));
/** A promise's commitment: its terms and a salt only the two parties know. */
export const promiseHash = (terms, salt) => sha256(canonical({ terms, salt }));

/** A power's hand from a seed (hex): its fixed objectives and `drawCount` drawn by weight. */
export function dealHand(G, power, seedHex) {
  const P = G.powers[power];
  const st = { rng: parseInt(seedHex.slice(0, 8), 16) >>> 0 };
  const hand = [...P.fixed];
  const pool = P.pool.filter((id) => !G.objectives[id].fixed && G.objectives[id].draw > 0);
  for (let i = 0; i < P.drawCount && pool.length; i++) {
    const k = weighted(st, pool.map((id) => G.objectives[id].drawWeight ?? G.objectives[id].draw));
    hand.push(pool[k]);
    pool.splice(k, 1);
  }
  return hand;
}

/** The hand a salt gives in this congress (the deal mixes every power's commitment in). */
export function handFor(G, S, power, salt) {
  return dealHand(G, power, sha256(`${salt}:${S.deal}`));
}

/** What a spy (exact) or an intercepted letter (the issue only) learns about `power`'s hand. */
export function hintFor(G, S, power, hand, salt, n) {
  const it = S.intel[n];
  const pick = parseInt(sha256(`${salt}:hint:${n}`).slice(0, 8), 16) % hand.length;
  const o = G.objectives[hand[pick]];
  const exact = it.kind === 'spy' && S.toggles.hints;
  return { n, power, level: exact ? 'exact' : 'issue', objective: exact ? o.id : null, issue: o.issue, kind: o.kind };
}
/** The hint's commitment, with a nonce from the salt so it cannot be guessed from the few hands there are. */
export const hintHash = (hint, salt) => sha256(canonical({ hint, nonce: sha256(`${salt}:nonce:${hint.n}`) }));

// ---------------------------------------------------------------------------------------------
// Clauses and their public weight

/** How a clause looks to a power's public at home: a gain (+) or a loss (−). */
export function publicValue(G, c, p) {
  if (c.public && p in c.public) return c.public[p];
  if (TERRITORIAL.includes(c.kind)) {
    const v = (G.regions[c.region]?.value ?? 1) * c.part;
    if (p === c.to && p !== c.from) return v;
    if (p === c.from && c.from !== c.to) return -v;
  }
  return 0;
}
export const netPublic = (G, clauses, p) => clauses.reduce((s, id) => s + publicValue(G, G.clauses[id], p), 0);

/** Is a clause available under the toggles in force? */
export function clauseOn(G, S, id) {
  const c = G.clauses[id];
  if (!c) return false;
  if (c.toggle && S.toggles[c.toggle] === false) return false;
  const iss = G.issues[c.issue];
  if (iss && iss.toggle && S.toggles[iss.toggle] === false) return false;
  return true;
}

/** How much a power may concede in one package, as its public at home allows. */
export function capacity(G, S, p) {
  if (!S.toggles.opinion) return Infinity;
  return Math.max(0, (S.powers[p].opinion - G.opinion.floor) / G.opinion.step);
}

/** The table a clause is negotiated at (null for a congress at one table). */
export const venueOf = (G, id) => G.issues[G.clauses[id].issue]?.venue || null;

/** The signers of a set of clauses, in the scenario's order. */
export function signersOf(G, clauses) {
  const s = new Set(clauses.flatMap((id) => G.clauses[id].signers));
  return G.order.filter((p) => s.has(p));
}

/** Why a set of clauses cannot be a package now (or null). */
export function packageProblem(G, S, clauses) {
  if (!Array.isArray(clauses) || !clauses.length) return 'empty';
  if (clauses.length > G.agenda.max_clauses) return 'too-many';
  const slots = new Set();
  for (const id of clauses) {
    if (!G.clauses[id]) return 'unknown';
    if (!clauseOn(G, S, id)) return 'off';
    const slot = G.clauses[id].slot;
    if (S.slots[slot]) return 'settled';
    if (slots.has(slot)) return 'same-slot';
    slots.add(slot);
  }
  if (new Set(clauses.map((id) => venueOf(G, id)).filter(Boolean)).size > 1) return 'venues';
  const key = [...clauses].sort().join('|');
  const same = (x) => [...x.clauses].sort().join('|') === key;
  if (S.drafts.some(same) || S.packages.some((k) => k.status === 'pending' && same(k))) return 'duplicate';
  return null;
}

// ---------------------------------------------------------------------------------------------
// The state

/**
 * A new congress. setup: seed, preset, toggles (overrides), difficulty, rounds, speed, timer
 * (seconds a phase, 0 = none), seats ({ power: 'human' | 'bot' }).
 */
export function createCongress(G, setup = {}) {
  const preset = setup.preset && G.presets[setup.preset] ? G.presets[setup.preset] : null;
  const toggles = resolveToggles(G, setup.preset, setup.toggles || {});
  const seed = String(setup.seed ?? 1);
  const S = {
    v: 1, scenario: G.scenario.id, seed, rng: seedFrom(`congress:${seed}`),
    preset: setup.preset || null, toggles,
    difficulty: setup.difficulty || preset?.difficulty || 'normal',
    roundsMax: setup.rounds || preset?.rounds || G.scenario.rounds,
    speed: setup.speed ?? preset?.speed ?? 1,
    timer: toggles.timers ? (setup.timer ?? preset?.timer ?? 0) : 0,
    round: 0, phase: 'commit', phaseNo: 0, ends: 0,
    seats: {}, powers: {}, regions: {}, fronts: {},
    drafts: [], packages: [], treaty: [], slots: {},
    clock: 0, stalled: 0, owe: {}, affinity: {}, calls: [], balls: [], mail: [], promises: [], intel: [],
    acted: {}, precedence: [...G.players], log: [], vars: {}, fired: {}, deal: null, n: 0,
    collapsed: false, concluded: false, result: null, deadline: 0,
  };
  for (const p of G.order) {
    const P = G.powers[p];
    S.seats[p] = P.playable ? (setup.seats?.[p] || 'bot') : 'bot';
    S.powers[p] = { money: P.money, opinion: P.opinion, reputation: P.reputation, exhaustion: 0, commit: null, salt: null, hand: null, tampered: false, done: false, ratify: null };
    S.owe[p] = {};
    S.affinity[p] = {};
    for (const q of G.order) if (q !== p) { S.owe[p][q] = 0; S.affinity[p][q] = 0; }
    S.acted[p] = {};
  }
  for (const r of Object.values(G.regions)) S.regions[r.id] = { occupier: r.occupier, forces: { ...r.forces }, treaty: null };
  for (const f of Object.values(G.fronts)) S.fronts[f.id] = { active: f.active };
  logIt(S, 'open', { scenario: G.scenario.id });
  return S;
}

function logIt(S, k, a = {}) { S.log.push({ r: S.round, k, a }); }

/** The powers that must still act in this phase. */
export function waitingFor(G, S) {
  if (S.phase === 'commit') return G.order.filter((p) => !S.powers[p].commit);
  if (S.phase === 'talks' || S.phase === 'sign') return G.order.filter((p) => !S.powers[p].done);
  if (S.phase === 'plenary') return G.majors.filter((p) => S.powers[p].ratify === null);
  if (S.phase === 'reveal') return G.order.filter((p) => !S.powers[p].salt);
  return [];
}

/** Packages a power must decide on in this sign phase. */
export const toSign = (S, p) => S.packages.filter((k) => k.status === 'pending' && k.signers.includes(p) && k.sigs[p] === undefined);

// ---------------------------------------------------------------------------------------------
// Applying a command

/** Applies a command; returns { ok } or { ok: false, why }. Never throws on a bad command. */
export function apply(G, S, cmd) {
  const no = (why) => ({ ok: false, why });
  if (!cmd || typeof cmd !== 'object' || typeof cmd.t !== 'string') return no('bad');
  const p = cmd.p;
  if (!S.powers[p] && cmd.t !== 'advance') return no('power');
  if (S.phase === 'over') return no('over');
  const me = S.powers[p];
  switch (cmd.t) {
    case 'commit': {
      if (S.phase !== 'commit' || me.commit || typeof cmd.hash !== 'string' || !/^[0-9a-f]{64}$/.test(cmd.hash)) return no('commit');
      me.commit = cmd.hash;
      if (G.order.every((q) => S.powers[q].commit)) {
        S.deal = sha256(G.order.map((q) => S.powers[q].commit).join(''));
        runHook(G, S, 'start');
        startRound(G, S, cmd.ts);
      }
      return { ok: true };
    }
    case 'seat': {
      if (!['human', 'bot'].includes(cmd.as) || !G.powers[p].playable) return no('seat');
      S.seats[p] = cmd.as;
      return { ok: true };
    }
    case 'msg': {
      if (!['talks', 'sign', 'plenary'].includes(S.phase)) return no('phase');
      const to = Array.isArray(cmd.to) ? cmd.to.filter((q) => S.powers[q] && q !== p) : [];
      if (!to.length || to.length > 4) return no('to');
      const kind = ['letter', 'offer', 'ball', 'threat', 'reply'].includes(cmd.kind) ? cmd.kind : 'letter';
      const m = { n: S.mail.length, from: p, to, kind, round: S.round, size: Math.min(9999, Math.max(0, cmd.size | 0)) };
      if (typeof cmd.ref === 'string') m.ref = cmd.ref.slice(0, 16);
      if (cmd.promise && S.toggles.promises && typeof cmd.promise.hash === 'string' && /^[0-9a-f]{64}$/.test(cmd.promise.hash) && to.length === 1) {
        const due = clamp(cmd.promise.due | 0, S.round, S.roundsMax + 1);
        m.promise = S.promises.length;
        S.promises.push({ n: S.promises.length, from: p, to: to[0], hash: cmd.promise.hash, due, round: S.round, mail: m.n, status: 'open' });
      }
      S.mail.push(m);
      return { ok: true, n: m.n };
    }
    case 'say': {
      if (!['talks', 'sign', 'plenary'].includes(S.phase) || typeof cmd.text !== 'string') return no('phase');
      logIt(S, 'say', { p, text: cmd.text.slice(0, 280) });
      return { ok: true };
    }
    case 'propose': {
      if (S.phase !== 'talks') return no('phase');
      if (!G.powers[p].playable) return no('minor');
      if (S.drafts.filter((d) => d.by === p).length >= G.agenda.per_power) return no('per-power');
      const clauses = Array.isArray(cmd.clauses) ? cmd.clauses.map(String) : [];
      const why = packageProblem(G, S, clauses);
      if (why) return no(why);
      S.drafts.push({ id: ++S.n, by: p, clauses, round: S.round });
      return { ok: true, id: S.n };
    }
    case 'withdraw': {
      const i = S.drafts.findIndex((d) => d.id === cmd.draft && d.by === p);
      if (S.phase !== 'talks' || i < 0) return no('draft');
      S.drafts.splice(i, 1);
      return { ok: true };
    }
    case 'act': return act(G, S, p, cmd);
    case 'intel': {
      const it = S.intel[cmd.n];
      if (!it || it.target !== p || it.hash || typeof cmd.hash !== 'string') return no('intel');
      it.hash = cmd.hash;
      return { ok: true };
    }
    case 'sign': case 'reject': {
      if (S.phase !== 'sign') return no('phase');
      const k = S.packages.find((x) => x.id === cmd.pkg);
      if (!k || k.status !== 'pending' || !k.signers.includes(p)) return no('pkg');
      if (cmd.t === 'reject') { k.sigs[p] = false; return { ok: true }; }
      const net = netPublic(G, k.clauses, p);
      if (net < 0 && -net > capacity(G, S, p)) return no('opinion');
      let cond = Array.isArray(cmd.if) ? cmd.if.filter((id) => id !== k.id && S.packages.some((x) => x.id === id && x.status === 'pending')) : [];
      if (cond.length && !S.toggles.package_deals) return no('deals-off');
      k.sigs[p] = cond.length ? { if: cond } : true;
      return { ok: true };
    }
    case 'denounce': return denounce(G, S, p, cmd);
    case 'done': {
      if (S.phase !== 'talks' && S.phase !== 'sign') return no('phase');
      me.done = true;
      if (G.order.every((q) => S.powers[q].done)) endPhase(G, S, cmd.ts);
      return { ok: true };
    }
    case 'advance': {
      if (cmd.phase !== S.phaseNo) return no('stale');
      if (S.ends && (cmd.ts || 0) < S.ends && !cmd.force) return no('early');
      if (S.phase === 'talks' || S.phase === 'sign') { endPhase(G, S, cmd.ts); return { ok: true }; }
      if (S.phase === 'plenary') { for (const q of G.majors) if (S.powers[q].ratify === null) S.powers[q].ratify = true; endPlenary(G, S, cmd.ts); return { ok: true }; }
      if (S.phase === 'reveal') { finish(G, S); return { ok: true }; }
      return no('phase');
    }
    case 'ratify': {
      if (S.phase !== 'plenary' || !G.powers[p].major || me.ratify !== null) return no('phase');
      me.ratify = !!cmd.yes;
      if (G.majors.every((q) => S.powers[q].ratify !== null)) endPlenary(G, S, cmd.ts);
      return { ok: true };
    }
    case 'reveal': {
      if (S.phase !== 'reveal' || me.salt || typeof cmd.salt !== 'string') return no('phase');
      me.salt = cmd.salt;
      if (commitOf(p, cmd.salt) !== me.commit) { me.tampered = true; me.hand = []; } else me.hand = handFor(G, S, p, cmd.salt);
      for (const it of S.intel) {
        if (it.target !== p || !it.hash || me.tampered) continue;
        it.true = hintHash(hintFor(G, S, p, me.hand, cmd.salt, it.n), cmd.salt) === it.hash;
      }
      if (G.order.every((q) => S.powers[q].salt)) finish(G, S);
      return { ok: true };
    }
    default: return no('unknown');
  }
}

// ---------------------------------------------------------------------------------------------
// Influence

function act(G, S, p, cmd) {
  const no = (why) => ({ ok: false, why });
  if (S.phase !== 'talks' && S.phase !== 'sign') return no('phase');
  const A = G.actions[cmd.a];
  if (!A || (A.toggle && !S.toggles[A.toggle])) return no('off');
  const me = S.powers[p];
  const other = (q) => S.powers[q] && q !== p;
  const once = (k) => { if (S.acted[p][k] === S.round) return false; S.acted[p][k] = S.round; return true; };
  switch (cmd.a) {
    case 'ball': {
      const guests = [...new Set(Array.isArray(cmd.guests) ? cmd.guests : [])].filter(other);
      if (!guests.length || guests.length > A.guests) return no('guests');
      if (me.money < A.cost) return no('money');
      if (!once('ball')) return no('once');
      me.money -= A.cost;
      me.opinion = clamp(me.opinion + (A.opinion || 0), 0, 100);
      for (const q of guests) { S.affinity[p][q] += A.goodwill; S.affinity[q][p] += A.goodwill; }
      S.balls.push({ round: S.round, host: p, guests });
      logIt(S, 'ball', { p, guests });
      return { ok: true };
    }
    case 'spy': {
      if (!other(cmd.target)) return no('target');
      if (me.money < A.cost) return no('money');
      if (!once('spy')) return no('once');
      me.money -= A.cost;
      const n = S.intel.length;
      S.intel.push({ n, by: p, target: cmd.target, kind: 'spy', round: S.round, hash: null });
      if (rand(S) < A.chance) {
        me.reputation = clamp(me.reputation - A.reputation, 0, 100);
        S.affinity[cmd.target][p] -= 2;
        logIt(S, 'spy-caught', { p, target: cmd.target });
      }
      return { ok: true, n };
    }
    case 'bribe': {
      const amount = Number(cmd.amount);
      if (!other(cmd.target) || !A.amounts.includes(amount)) return no('amount');
      if (me.money < amount) return no('money');
      if (!once('bribe')) return no('once');
      me.money -= amount;
      S.powers[cmd.target].money += amount;
      S.owe[cmd.target][p] += Math.max(1, Math.round(amount / 5));
      if (rand(S) < A.chance) {
        me.reputation = clamp(me.reputation - A.reputation, 0, 100);
        me.opinion = clamp(me.opinion - A.opinion, 0, 100);
        logIt(S, 'bribe-found', { p, target: cmd.target, amount });
      } else logIt(S, 'gift', { p, target: cmd.target, amount });
      return { ok: true };
    }
    case 'favour': {
      const q = cmd.target;
      if (!other(q) || !(S.owe[q][p] >= 1)) return no('owed');
      const k = S.packages.find((x) => x.id === cmd.pkg && x.status === 'pending') || S.drafts.find((x) => x.id === cmd.pkg);
      if (!k) return no('pkg');
      if (S.calls.some((c) => c.by === p && c.target === q && c.pkg === k.id)) return no('once');
      S.owe[q][p] -= 1;
      S.calls.push({ by: p, target: q, pkg: k.id, round: S.round });
      logIt(S, 'favour', { p, target: q, pkg: k.id });
      return { ok: true };
    }
    case 'mobilise': {
      const r = S.regions[cmd.region];
      const g = G.regions[cmd.region];
      if (!r || !g.front || !S.fronts[g.front]?.active || !G.fronts[g.front].sides.some((s) => s.includes(p))) return no('region');
      if (me.money < A.cost) return no('money');
      if (!once('mobilise')) return no('once');
      me.money -= A.cost;
      r.forces[p] = (r.forces[p] || 0) + A.forces;
      if (S.toggles.war_clock) S.clock = r1(S.clock + A.clock * S.speed);
      me.reputation = clamp(me.reputation - A.reputation, 0, 100);
      me.opinion = clamp(me.opinion + A.opinion, 0, 100);
      logIt(S, 'mobilise', { p, region: cmd.region, n: A.forces });
      return { ok: true };
    }
    default: return no('unknown');
  }
}

// ---------------------------------------------------------------------------------------------
// Promises

/** Was a promise broken, judging by the public record? null while it cannot be judged yet. */
export function promiseBroken(G, S, from, terms) {
  const due = terms.due ?? S.roundsMax;
  const late = S.round > due || ['plenary', 'reveal', 'over'].includes(S.phase);
  const has = (k) => (terms.clauses || []).every((c) => k.clauses.includes(c));
  switch (terms.k) {
    case 'sign': {
      // Sign a package with these clauses (or this package).
      const ks = S.packages.filter((k) => (terms.pkg ? k.id === terms.pkg : has(k)) && k.signers.includes(from));
      if (ks.some((k) => k.sigs[from] === false)) return true;
      if (ks.some((k) => k.status === 'passed' || k.sigs[from])) return false;
      return late ? ks.length > 0 : null;
    }
    case 'propose': {
      if ([...S.drafts, ...S.packages].some((k) => k.by === from && has(k))) return false;
      return late ? true : null;
    }
    case 'not-sign': {
      if (S.packages.some((k) => has(k) && k.sigs[from] && k.status !== 'void')) return true;
      return late ? false : null;
    }
    case 'ratify': {
      const v = S.powers[from].ratify;
      return v === null ? null : !v;
    }
    default: return null;
  }
}

function denounce(G, S, p, cmd) {
  const no = (why) => ({ ok: false, why });
  const pr = S.promises[cmd.n];
  if (!pr || pr.to !== p || pr.status !== 'open' || !cmd.terms || typeof cmd.salt !== 'string') return no('promise');
  if (promiseHash(cmd.terms, cmd.salt) !== pr.hash) return no('hash');
  const broken = promiseBroken(G, S, pr.from, cmd.terms);
  if (broken === null) return no('early');
  pr.terms = cmd.terms;
  if (broken) {
    pr.status = 'broken';
    S.powers[pr.from].reputation = clamp(S.powers[pr.from].reputation - G.reputation.broken, 0, 100);
    S.affinity[p][pr.from] -= 3;
    logIt(S, 'broken', { p: pr.from, to: p, n: pr.n });
  } else {
    pr.status = 'kept';
    S.powers[p].reputation = clamp(S.powers[p].reputation - G.reputation.false_accusation, 0, 100);
    logIt(S, 'false-accusation', { p, against: pr.from, n: pr.n });
  }
  return { ok: true, broken };
}

// ---------------------------------------------------------------------------------------------
// Phases

function setPhase(S, phase, ts) {
  S.phase = phase;
  S.phaseNo++;
  S.ends = S.timer && (phase === 'talks' || phase === 'sign' || phase === 'plenary') ? (ts || 0) + S.timer * 1000 : 0;
  for (const p of Object.keys(S.powers)) S.powers[p].done = false;
}

function startRound(G, S, ts) {
  S.round++;
  if (S.round > S.roundsMax) { S.round = S.roundsMax; endSessions(G, S, ts); return; }
  // Precedence: by rank until the treaty settles precedence, then in turn; in turn throughout
  // when the protocol toggle is off.
  const fair = !S.toggles.precedence || S.treaty.some((id) => G.clauses[id].kind === 'precedence');
  const base = [...G.players];
  if (fair) { const k = (S.round - 1) % base.length; S.precedence = [...base.slice(k), ...base.slice(0, k)]; } else S.precedence = base;
  setPhase(S, 'talks', ts);
  logIt(S, 'session', { round: S.round });
  runHook(G, S, 'round');
  if (S.toggles.letters) {
    const A = G.actions.letters;
    for (const p of G.players) {
      const n = (A.per_round || 0) + (A.bonus?.[p] || 0);
      for (let i = 0; i < n; i++) {
        const others = G.players.filter((q) => q !== p);
        const target = others[Math.floor(rand(S) * others.length)];
        S.intel.push({ n: S.intel.length, by: p, target, kind: 'letter', round: S.round, hash: null });
      }
    }
  }
  if (S.toggles.mediators) mediate(G, S);
}

/** A mediator tables a compromise: an unsettled slot's compromise clause, the most fought-over first. */
function mediate(G, S) {
  for (const m of Object.values(G.mediators)) {
    if (m.toggle && !S.toggles[m.toggle]) continue;
    if ((S.round - 1) % m.every !== 0 || S.round === 1) continue;
    const heat = (slot) => S.packages.filter((k) => k.status === 'failed' && k.clauses.some((c) => G.clauses[c].slot === slot)).length;
    const cands = Object.values(G.clauses).filter((c) => c.compromise && clauseOn(G, S, c.id) && !S.slots[c.slot] && !packageProblem(G, S, [c.id]));
    if (!cands.length) continue;
    cands.sort((a, b) => heat(b.slot) - heat(a.slot) || (G.issues[a.issue].order - G.issues[b.issue].order) || a.id.localeCompare(b.id));
    S.drafts.push({ id: ++S.n, by: m.power || null, mediator: m.id, clauses: [cands[0].id], round: S.round });
    logIt(S, 'mediator', { m: m.id, clause: cands[0].id });
  }
}

function endPhase(G, S, ts) {
  if (S.phase === 'talks') {
    // The agenda: mediators' drafts first, then by precedence, then in the order drafted.
    const rank = (d) => (d.mediator ? -1 : d.by ? S.precedence.indexOf(d.by) : 99);
    const drafts = S.drafts.map((d, i) => ({ d, i })).sort((a, b) => rank(a.d) - rank(b.d) || a.i - b.i).map((x) => x.d);
    const tabled = [];
    const slots = new Set(Object.keys(S.slots));
    for (const d of drafts) {
      if (tabled.length >= G.agenda.per_round) { logIt(S, 'not-reached', { p: d.by, draft: d.id }); continue; }
      if (packageProblem(G, { ...S, drafts: [] }, d.clauses)) continue;
      const k = { id: d.id, by: d.by, mediator: d.mediator || null, clauses: d.clauses, round: S.round, signers: signersOf(G, d.clauses), sigs: {}, status: 'pending', age: 0, order: S.packages.length };
      if (d.by && k.signers.includes(d.by)) {
        const net = netPublic(G, k.clauses, d.by);
        if (!(net < 0 && -net > capacity(G, S, d.by))) k.sigs[d.by] = true;
      }
      S.packages.push(k);
      tabled.push(k.id);
      d.clauses.forEach((c) => slots.add(G.clauses[c].slot));
    }
    S.drafts = [];
    logIt(S, 'tabled', { pkgs: tabled });
    setPhase(S, 'sign', ts);
    return;
  }
  if (S.phase === 'sign') { resolve(G, S); if (S.phase === 'sign') startRound(G, S, ts); }
}

/** The packages that pass: every signer signed, conditions met, no two settling the same slot. */
export function passing(G, S) {
  let set = S.packages.filter((k) => k.status === 'pending' && k.signers.every((p) => k.sigs[p] && k.sigs[p] !== false));
  for (;;) {
    const ids = new Set(set.map((k) => k.id));
    let next = set.filter((k) => k.signers.every((p) => k.sigs[p] === true || k.sigs[p].if.every((id) => ids.has(id))));
    const slots = new Set();
    next = next.sort((a, b) => a.order - b.order).filter((k) => {
      const ss = k.clauses.map((c) => G.clauses[c].slot);
      if (ss.some((s) => slots.has(s) || S.slots[s])) return false;
      ss.forEach((s) => slots.add(s));
      return true;
    });
    if (next.length === set.length) return next;
    set = next;
  }
}

function resolve(G, S) {
  const pass = passing(G, S);
  for (const k of pass) {
    k.status = 'passed';
    for (const id of k.clauses) {
      const c = G.clauses[id];
      S.treaty.push(id);
      S.slots[c.slot] = id;
      if (TERRITORIAL.includes(c.kind)) for (const r of c.regions) S.regions[r].treaty = { to: c.to, part: c.part, clause: id };
      for (const p of G.order) {
        const v = publicValue(G, c, p);
        if (v && S.toggles.opinion) S.powers[p].opinion = clamp(r1(S.powers[p].opinion + v * G.opinion.per_point), 0, 100);
      }
      if (c.kind === 'marry') {
        const [a, b] = c.powers;
        S.affinity[a][b] += 3; S.affinity[b][a] += 3; S.owe[a][b] += 1; S.owe[b][a] += 1;
      }
    }
    if (k.by && S.toggles.favours) for (const s of k.signers) if (s !== k.by && netPublic(G, k.clauses, s) < 0) S.owe[k.by][s] += 1;
    logIt(S, 'passed', { pkg: k.id, clauses: k.clauses });
  }
  for (const k of S.packages) {
    if (k.status !== 'pending') continue;
    const against = k.signers.filter((p) => k.sigs[p] === false);
    if (against.length) {
      k.status = 'failed';
      logIt(S, 'failed', { pkg: k.id, by: against });
      for (const c of S.calls) {
        if (c.pkg !== k.id || !against.includes(c.target)) continue;
        S.powers[c.target].reputation = clamp(S.powers[c.target].reputation - G.reputation.ingratitude, 0, 100);
        logIt(S, 'ingratitude', { p: c.target, by: c.by });
      }
    } else if (k.clauses.some((c) => S.slots[G.clauses[c].slot])) k.status = 'void';
    else if (++k.age >= G.agenda.lapse) { k.status = 'lapsed'; logIt(S, 'lapsed', { pkg: k.id }); }
  }
  // The war clock.
  const progress = pass.length >= G.war.progress;
  if (progress) {
    S.stalled = 0;
    if (S.toggles.war_clock) S.clock = Math.max(0, r1(S.clock - 0.5 * S.speed));
    runHook(G, S, 'passed');
  } else {
    S.stalled++;
    if (S.toggles.war_clock) {
      S.clock = r1(S.clock + G.war.speed * S.speed);
      for (const p of G.players) {
        const me = S.powers[p];
        const troops = Object.values(S.regions).reduce((s, r) => s + (r.forces[p] || 0), 0);
        me.money = r1(me.money - G.war.stall_money * S.speed - G.war.upkeep * troops);
        if (S.toggles.opinion) me.opinion = clamp(r1(me.opinion - G.war.stall_opinion * S.speed), 0, 100);
        me.exhaustion = r1(me.exhaustion + G.war.stall_exhaustion * S.speed);
      }
      logIt(S, 'stalled', { clock: S.clock });
      if (S.toggles.front && S.clock >= G.war.resume_at) frontShift(G, S, 1);
    }
    runHook(G, S, 'stall');
  }
  if (S.toggles.war_clock && S.clock >= G.war.collapse_at) S.pendingCollapse = true;
  if (S.pendingCollapse) collapse(G, S);
}

/** The front moves: each region on an active front may change hands, by the forces in it. */
export function frontShift(G, S, mult) {
  const shifts = [];
  for (const id of Object.keys(G.regions)) {
    const g = G.regions[id];
    if (!g.front || !S.fronts[g.front]?.active) continue;
    const r = S.regions[id];
    const sides = G.fronts[g.front].sides;
    const own = sides.findIndex((s) => s.includes(r.occupier));
    if (own < 0) continue;
    const force = (side) => side.reduce((s, p) => s + (r.forces[p] || 0), 0);
    const mine = force(sides[own]);
    const enemy = force(sides[1 - own]);
    if (enemy <= 0) continue;
    const chance = G.war.shift * mult * enemy / (mine + enemy);
    if (rand(S) < chance) {
      const best = sides[1 - own].filter((p) => (r.forces[p] || 0) > 0).sort((a, b) => (r.forces[b] || 0) - (r.forces[a] || 0) || G.order.indexOf(a) - G.order.indexOf(b))[0];
      shifts.push({ region: id, from: r.occupier, to: best });
      r.occupier = best;
      for (const p of sides[own]) if (r.forces[p]) r.forces[p] = Math.max(0, r.forces[p] - 1);
      logIt(S, 'front', { region: id, from: shifts.at(-1).from, to: best });
    }
  }
  return shifts;
}

function collapse(G, S) {
  S.pendingCollapse = false;
  S.collapsed = true;
  for (const f of Object.keys(S.fronts)) S.fronts[f].active = true;
  for (let i = 0; i < G.war.final_rounds; i++) frontShift(G, S, 2);
  logIt(S, 'collapse', {});
  runHook(G, S, 'end');
  setPhase(S, 'reveal', 0);
}

/**
 * The powers not at the table receive the treaty. Each accepts a net public loss up to its tolerance;
 * beyond it, it refuses with chance min(1, excess / tolerance) × defiance. A refusal runs the
 * scenario's `refused` events (var refused.<power> is 1), which decide what follows.
 */
export function receive(G, S) {
  for (const p of G.absent || []) {
    const P = G.powers[p];
    const loss = Math.max(0, -netPublic(G, S.treaty, p));
    const tol = P.tolerance ?? G.score.humiliation * 2;
    const chance = loss <= tol ? 0 : Math.min(1, (loss - tol) / Math.max(1, tol)) * P.defiance;
    const refuses = chance > 0 && rand(S) < chance;
    S.vars[`refused.${p}`] = refuses ? 1 : 0;
    logIt(S, refuses ? 'received-refused' : 'received', { p, loss: r1(loss) });
    if (refuses) runHook(G, S, 'refused');
  }
}

/** The absent powers receive the treaty; true if what follows their answer collapses the peace. */
function delivered(G, S) {
  if (!G.absent?.length) return false;
  receive(G, S);
  if (!S.pendingCollapse) return false;
  collapse(G, S);
  return true;
}

function endSessions(G, S, ts) {
  if (S.toggles.plenary && !S.collapsed) { setPhase(S, 'plenary', ts); logIt(S, 'plenary', {}); return; }
  if (!S.collapsed && delivered(G, S)) return;
  S.concluded = !S.collapsed;
  runHook(G, S, 'end');
  setPhase(S, 'reveal', ts);
}

function endPlenary(G, S, ts) {
  const yes = G.majors.filter((p) => S.powers[p].ratify).length;
  for (const p of G.majors) {
    if (S.powers[p].ratify === false) {
      S.powers[p].reputation = clamp(S.powers[p].reputation - G.reputation.refuse_treaty, 0, 100);
      logIt(S, 'refused', { p });
    }
  }
  if (yes * 2 > G.majors.length) {
    logIt(S, 'concluded', { yes, of: G.majors.length });
    if (delivered(G, S)) return;
    S.concluded = true;
    runHook(G, S, 'end');
    setPhase(S, 'reveal', ts);
  } else {
    logIt(S, 'plenary-failed', { yes, of: G.majors.length });
    collapse(G, S);
  }
}

function finish(G, S) {
  const hands = {};
  for (const p of G.order) if (S.powers[p].hand) hands[p] = S.powers[p].hand;
  S.result = scoreCongress(G, S, hands);
  S.phase = 'over';
  S.phaseNo++;
  logIt(S, 'over', {});
}

// ---------------------------------------------------------------------------------------------
// Events

function quantity(G, S, q) {
  const [head, ...rest] = q.split('.');
  const arg = rest.join('.');
  switch (head) {
    case 'round': return S.round;
    case 'rounds': return S.roundsMax;
    case 'clock': return S.clock;
    case 'stalled': return S.stalled;
    case 'passed': return S.packages.filter((k) => k.status === 'passed' && k.round === S.round).length;
    case 'treaty': return arg === 'count' ? S.treaty.length : S.treaty.includes(arg.slice(4)) ? 1 : 0;
    case 'slot': return S.slots[arg] ? 1 : 0;
    case 'opinion': case 'money': case 'exhaustion': case 'reputation': return S.powers[arg]?.[head] ?? 0;
    case 'occupier': return S.regions[arg]?.occupier ?? '';
    case 'var': return S.vars[arg] ?? 0;
    case 'toggle': return S.toggles[arg] ? 1 : 0;
    case 'fired': return S.fired[arg] ?? 0;
    default: return 0;
  }
}
const CMP = {
  is: (a, b) => a === b || String(a) === String(b), isNot: (a, b) => !(a === b || String(a) === String(b)),
  atLeast: (a, b) => a >= b, atMost: (a, b) => a <= b, greater: (a, b) => a > b, less: (a, b) => a < b,
};

function eligible(G, S, e) {
  if (e.toggle && !S.toggles[e.toggle]) return false;
  if (e.round !== null && S.round !== e.round) return false;
  if (e.from !== null && S.round < e.from) return false;
  if (e.until !== null && S.round > e.until) return false;
  if (e.once && S.fired[e.name]) return false;
  if (e.after && !S.fired[e.after]) return false;
  return true;
}

function runEvent(G, S, e) {
  let fired = false;
  for (const s of e.steps) {
    if (s.t === 'if' && !s.c.every((c) => CMP[c.cmp](quantity(G, S, c.q), c.v))) return fired;
    if (s.t === 'chance' && !(rand(S) < s.p)) return fired;
    if (s.t === 'do') {
      if (!fired) { fired = true; S.fired[e.name] = (S.fired[e.name] || 0) + 1; }
      effect(G, S, s.e, e);
    }
  }
  return fired;
}

function effect(G, S, f, e) {
  const who = (w) => (w === 'all' ? G.order : w === 'majors' ? G.majors : [w]);
  switch (f.t) {
    case 'message': logIt(S, 'event', { key: f.key, args: f.args, event: e.name }); break;
    case 'stat':
      for (const p of who(f.who)) {
        const me = S.powers[p];
        me[f.stat] = r1(me[f.stat] + f.n);
        if (f.stat === 'opinion' || f.stat === 'reputation') me[f.stat] = clamp(me[f.stat], 0, 100);
      }
      break;
    case 'clock': if (S.toggles.war_clock) S.clock = Math.max(0, r1(S.clock + f.n)); break;
    case 'front': S.fronts[f.id].active = f.on; break;
    case 'occupy': S.regions[f.region].occupier = f.power; break;
    case 'forces': S.regions[f.region].forces[f.power] = Math.max(0, (S.regions[f.region].forces[f.power] || 0) + f.n); break;
    case 'deadline': S.roundsMax = Math.min(S.roundsMax, S.round + f.n); S.deadline = S.roundsMax; logIt(S, 'deadline', { round: S.roundsMax }); break;
    case 'rounds': S.roundsMax = Math.max(S.round, S.roundsMax + f.n); break;
    case 'var': S.vars[f.name] = f.op === 'set' ? f.n : (S.vars[f.name] || 0) + f.n; break;
    case 'affinity': S.affinity[f.a][f.b] += f.n; S.affinity[f.b][f.a] += f.n; break;
    case 'table': {
      const clauses = f.clauses.filter((c) => clauseOn(G, S, c));
      if (clauses.length && !packageProblem(G, S, clauses)) S.drafts.push({ id: ++S.n, by: null, mediator: `event:${e.name}`, clauses, round: S.round });
      break;
    }
    case 'collapse': S.pendingCollapse = true; break;
    default: break;
  }
}

function runHook(G, S, hook) {
  if (!S.toggles.events) return;
  for (const e of G.events) if (e.on === hook && !e.weight && eligible(G, S, e)) runEvent(G, S, e);
  if (hook !== 'round') return;
  const pool = G.events.filter((e) => e.on === hook && e.weight && eligible(G, S, e));
  for (let i = 0; i < G.agenda.events_per_round && pool.length; i++) {
    const k = weighted(S, pool.map((e) => e.weight));
    runEvent(G, S, pool[k]);
    pool.splice(k, 1);
  }
}

// ---------------------------------------------------------------------------------------------
// Scoring

/** How far a clause holds in a treaty: 1 if signed, a share for an occupation the treaty left standing (a Map), 0 if absent. */
const held = (treaty, id) => (treaty instanceof Map ? treaty.get(id) || 0 : treaty.has(id) ? 1 : 0);

/** How much of an objective a treaty achieves (0 to 1). `treaty` is a Set of clauses or a Map clause -> how far it holds. */
export function objectiveShare(G, o, treaty) {
  let s = o.measure ? measureShare(G, o, treaty) : o.forms.length ? 0 : 1;
  for (const f of o.forms) s = Math.max(s, f.share * held(treaty, f.clause));
  let lost = 0;
  for (const f of o.avoid) lost = Math.max(lost, f.share * held(treaty, f.clause));
  return s * (1 - lost);
}

/** The clauses a treaty (a Set, or a Map of how far each holds) signs outright. */
const signedOf = (treaty) => (treaty instanceof Map ? [...treaty].filter(([, f]) => f >= 1).map(([id]) => id) : [...treaty]);

/** The great powers whose humiliation spoils a durable peace: those at the table and those not. */
export const greatPowers = (G) => [...G.majors, ...(G.absent || []).filter((p) => G.powers[p].major)];

/**
 * A measured objective: `peace`, the share of great powers (at the table or not) the treaty does not
 * humiliate; `progress`, the clauses signed out of `of`. A mediator's aims (a balance, a settlement).
 */
function measureShare(G, o, treaty) {
  const signed = signedOf(treaty);
  if (o.measure === 'progress') return Math.min(1, signed.length / o.of);
  const all = greatPowers(G);
  return all.filter((p) => netPublic(G, signed, p) > -G.score.humiliation).length / all.length;
}

/**
 * The treaty as it will stand: its clauses, and, for every land question it leaves open, the
 * occupation as it is, held at score.status_quo (by default one half: possession, unrecognised).
 * The occupier's claim is the slot's whole cession to the power that holds the region.
 */
export function treatyFor(G, S, clauses = S.treaty) {
  const out = new Map(clauses.map((id) => [id, 1]));
  const q = G.score.status_quo;
  if (!q) return out;
  const settled = new Set(clauses.map((id) => G.clauses[id].slot));
  const seen = new Set();
  for (const c of Object.values(G.clauses)) {
    if (!TERRITORIAL.includes(c.kind) || c.part < 1 || settled.has(c.slot) || seen.has(c.slot) || !clauseOn(G, S, c.id)) continue;
    const occ = S.regions[c.region]?.occupier;
    if (occ && occ === c.to && occ !== c.from) { out.set(c.id, q); seen.add(c.slot); }
  }
  return out;
}

/** The share (0 to 1) of a hand's weight a set of clauses achieves. */
export function handShare(G, hand, treaty) {
  let w = 0; let got = 0;
  for (const id of hand) { const o = G.objectives[id]; w += o.weight; got += o.weight * objectiveShare(G, o, treaty); }
  return w ? got / w : 0;
}

/** What the war would leave if the congress collapsed: each region to whoever holds it. */
export function warTreaty(G, S) {
  const out = new Set();
  const slots = new Set();
  for (const c of Object.values(G.clauses)) {
    if (!TERRITORIAL.includes(c.kind) || c.part < 1 || slots.has(c.slot)) continue;
    if (S.regions[c.region].occupier === c.to) { out.add(c.id); slots.add(c.slot); }
  }
  return out;
}

export const humiliated = (G, S, p) => netPublic(G, S.treaty, p) <= -G.score.humiliation;

/** The score of every power whose hand is known: { powers: { p: {...} }, ranking }. */
export function scoreCongress(G, S, hands) {
  const treaty = S.collapsed ? warTreaty(G, S) : treatyFor(G, S);
  const durable = S.toggles.durable && !S.collapsed && greatPowers(G).every((p) => !humiliated(G, S, p));
  const out = { collapsed: S.collapsed, durable, powers: {}, ranking: [], standing: S.collapsed ? [] : [...treaty].filter(([, f]) => f < 1).map(([id]) => id) };
  for (const p of G.order) {
    const hand = hands[p];
    if (!hand) { out.powers[p] = null; continue; }
    const objectives = hand.map((id) => ({ id, weight: G.objectives[id].weight, share: r1(objectiveShare(G, G.objectives[id], treaty) * 10) / 10 }));
    const base = handShare(G, hand, treaty);
    const me = S.powers[p];
    const s = {
      objectives, base: r1(base * 100),
      collapse: S.collapsed ? -r1(base * 100 * (1 - G.score.collapse_share)) - G.score.collapse_penalty : 0,
      durable: durable && G.powers[p].playable ? G.score.durable_bonus : 0,
      opinion: S.toggles.home_opinion ? r1(((me.opinion - 50) / 50) * G.score.opinion_bonus) : 0,
      refuse: me.ratify === false ? -G.score.refuse_penalty : 0,
      humiliated: humiliated(G, S, p), tampered: me.tampered,
    };
    // Out of 100: the bonuses can make up what the instructions missed, never overflow it; a
    // collapse cannot take a score below nothing.
    s.raw = r1(s.base + s.collapse + s.durable + s.opinion + s.refuse);
    s.total = S.powers[p].tampered ? 0 : clamp(s.raw, 0, 100);
    out.powers[p] = s;
  }
  // Ranked: the great powers, and any lesser state a person played (bots' small states are listed apart).
  out.ranking = G.players.filter((p) => out.powers[p] && (G.powers[p].major || S.seats[p] === 'human')).sort((a, b) => out.powers[b].total - out.powers[a].total || G.order.indexOf(a) - G.order.indexOf(b));
  return out;
}
