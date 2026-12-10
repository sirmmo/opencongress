// Rule-based envoys. A bot knows its own hand (its objectives), the public record, and what its
// spies and intercepted letters told it; nothing else. From those it:
//   - values a clause by how much of its hand it would gain (or lose), less the hope of something
//     better on the same issue later (a hope that fades as sessions run out and the war clock
//     runs), plus the public's view at home, favours owed, the proposer's reputation, balls, a
//     mediator's standing, and the facts on the ground (an occupier's claim is easier to accept);
//   - guesses what the others want from their public claims, what they proposed, signed and
//     rejected, and its intelligence (better with `insight`);
//   - drafts packages: what it wants, alone when the signers seem willing, sweetened with what a
//     reluctant signer wants otherwise (log-rolling), and answers letters with agreement, a
//     counter-offer or a refusal; it promises, and (rarely, at the harder levels) reneges;
//   - signs, signs on condition ("I sign 4 if you sign 7"), waits or rejects;
//   - spends on balls, spies, gifts and favours now and then; ratifies the treaty when it beats war.
// Levels (scenario [[bot]], defaults in src/game.js): accept (the margin it asks for), patience,
// bluff, renege, insight, proposals (drafts a session), spend, logroll, noise, help (goodwill
// towards human players, for the gentle presets), hold (how long it holds out: the margin falls as
// brink^hold, so a high hold concedes only at the brink), block (how hard it works against the power
// visibly ahead), overplay (how much it misjudges the brink: a cunning bot sometimes waits too long).
//
// Bargaining, not charity: a bot signs a package only when its net value is clearly positive. What
// is merely harmless it signs on condition that a package it wants passes too ("I sign 4 if you sign
// 7"), or it waits; what hurts its aims it binds to a compensation, or rejects. Near the brink (the
// last sessions, or the war clock near collapse) its margin falls and it concedes. When it refuses
// a person's offer or package it says why: what would hurt it, or that there is nothing in it for it.
//
// Decisions are deterministic for a given state and private context (their randomness is seeded by
// the congress seed, the power and the phase), so a seeded game replays the same.
import { seedFrom, rand } from './rng.js';
import {
  handShare, netPublic, publicValue, capacity, packageProblem, clauseOn, signersOf, toSign, warTreaty, promiseBroken, treatyFor,
} from './congress.js';

const sig = (x) => 1 / (1 + Math.exp(-x));

/** A bot's private context: { p, hand, level?, intel: [hints], inbox: [letters], promised: [], received: [] }. */
export function botLevel(G, S, ctx) {
  return G.bots[ctx.level || S.difficulty] || G.bots.normal;
}

/** Points (0–100 scale) of its hand a set of clauses adds to the treaty as it would stand (src/congress.js treatyFor). */
const bases = new WeakMap();
/** The treaty as it would stand now (cached while the state does not move on). */
function baseTreaty(G, S) {
  const key = `${S.phaseNo}:${S.treaty.length}:${S.log.length}`;
  const c = bases.get(S);
  if (c && c.key === key) return c.t;
  const t = treatyFor(G, S);
  bases.set(S, { key, t });
  return t;
}

export function gain(G, S, hand, clauses) {
  if (!clauses.length) return 0;
  const before = handShare(G, hand, baseTreaty(G, S));
  const after = handShare(G, hand, treatyFor(G, S, [...S.treaty, ...clauses]));
  return (after - before) * 100;
}

/** How much the congress has left: 1 at the start, 0 at the end or at the edge of war. */
export function hope(G, S, L) {
  const time = 1 - (S.round - 1) / Math.max(1, S.roundsMax - 1);
  const war = S.toggles.war_clock ? 1 - Math.min(1, S.clock / G.war.collapse_at) : 1;
  return Math.max(0, Math.min(1, time * war)) * L.patience * 2;
}

/** What settling these clauses' slots now gives up: the best other clause of each slot, times hope. */
function optionLoss(G, S, hand, clauses, L) {
  const h = hope(G, S, L);
  if (!h) return 0;
  let loss = 0;
  for (const id of clauses) {
    const c = G.clauses[id];
    const mine = gain(G, S, hand, [id]);
    let best = 0;
    for (const other of G.slots[c.slot]) if (other !== id && clauseOn(G, S, other)) best = Math.max(best, gain(G, S, hand, [other]));
    loss += Math.max(0, best - Math.max(0, mine)) * h;
  }
  return loss;
}

/** The facts on the ground: accepting an occupier's claim is easier; giving up what you hold is harder. */
function ground(G, S, p, clauses) {
  let v = 0;
  for (const id of clauses) {
    const c = G.clauses[id];
    if (!c.region || !['cede', 'keep', 'restore'].includes(c.kind)) continue;
    const r = S.regions[c.region];
    const occ = r.occupier;
    const force = Object.values(r.forces).reduce((a, b) => a + b, 0) || 1;
    if (occ === c.to && p !== c.to) v += 1.5 * Math.min(2, (r.forces[occ] || 1) / force * 2);
    if (occ === p && c.to !== p) v -= 2.5;
  }
  return v;
}

/** Who is visibly ahead: the great power (other than p) with the most public gains in the treaty, if clearly ahead. */
export function leader(G, S, p) {
  const gains = G.majors.map((q) => ({ q, v: netPublic(G, S.treaty, q) }));
  const others = gains.filter((x) => x.q !== p).sort((a, b) => b.v - a.v);
  if (!others.length) return null;
  const mean = gains.reduce((s, x) => s + x.v, 0) / gains.length;
  return others[0].v - mean >= 2 ? others[0].q : null;
}

/** The bot's whole valuation of a package (points; above its threshold it signs). */
export function value(G, S, ctx, k) {
  const L = botLevel(G, S, ctx);
  const p = ctx.p;
  let u = gain(G, S, ctx.hand, k.clauses) - optionLoss(G, S, ctx.hand, k.clauses, L);
  u += netPublic(G, k.clauses, p) * (S.toggles.opinion ? 0.8 : 0.3);
  u += ground(G, S, p, k.clauses);
  if (k.by && k.by !== p) {
    u += (S.affinity[p][k.by] || 0) * 0.3;
    if (S.toggles.favours) u += Math.min(3, S.owe[p][k.by] || 0) * 0.8;
    u += (S.powers[k.by].reputation - 60) / 15;
    if (S.seats[k.by] === 'human') u += L.help * 4;
    if (S.balls.some((b) => b.round === S.round && b.host === k.by && b.guests.includes(p))) u += 1.5;
  }
  if (k.mediator) u += 1.5;
  // A blocking coalition: what makes the leader stronger is worth less.
  const lead = L.block ? leader(G, S, p) : null;
  if (lead) u -= L.block * Math.max(0, netPublic(G, k.clauses, lead));
  if (S.calls.some((c) => c.target === p && c.pkg === k.id)) u += 3;
  if ((ctx.promised || []).some((pr) => pr.terms.k === 'sign' && (pr.terms.pkg === k.id || (pr.terms.clauses || []).every((c) => k.clauses.includes(c))))) u += 8 * (1 - L.renege * 3);
  return u;
}

/** How close the brink seems (0 to 1): the last session, or the war clock at collapse. A bot that overplays misjudges it. */
export function brink(G, S, ctx) {
  const L = botLevel(G, S, ctx);
  const time = S.roundsMax > 1 ? (S.round - 1) / (S.roundsMax - 1) : 1;
  const misjudge = L.overplay ? rand(stream(S, ctx.p, 'brink')) * L.overplay : 0;
  const war = S.toggles.war_clock ? Math.max(0, S.clock - misjudge * G.war.collapse_at) / G.war.collapse_at : 0;
  const tired = (S.powers[ctx.p].exhaustion || 0) * 0.03;
  return Math.max(0, Math.min(1, Math.max(time - misjudge * 0.5, war) + tired));
}

/** The margin a bot asks for: high while there is time, falling as brink^hold, and below zero at the brink. */
export function threshold(G, S, ctx) {
  const L = botLevel(G, S, ctx);
  const b = brink(G, S, ctx);
  const minor = !G.powers[ctx.p].major;
  return L.accept * 20 * (1 - b ** (L.hold || 1)) - b * 4 - (minor ? 5 : 0);
}

/** A guess at what another power thinks of a set of clauses (points-like), from public signs and intel. */
export function guess(G, S, ctx, q, clauses) {
  const L = botLevel(G, S, ctx);
  const P = G.powers[q];
  let u = 0;
  for (const id of clauses) {
    const c = G.clauses[id];
    u += publicValue(G, c, q) * 1.5;
    if (P.claims.includes(id)) u += 6;
    else if (P.claims.some((x) => G.clauses[x] && G.clauses[x].slot === c.slot)) u -= 3;
    let seen = 0;
    for (const k of S.packages) {
      if (!k.clauses.includes(id)) continue;
      if (k.by === q) seen += 4;
      if (k.sigs[q] === false) seen -= 3;
      else if (k.sigs[q]) seen += 2;
    }
    for (const h of ctx.intel || []) {
      if (h.power !== q) continue;
      if (h.objective) {
        const o = G.objectives[h.objective];
        for (const f of o.forms) if (f.clause === id) seen += 8 * f.share;
        for (const f of o.avoid) if (f.clause === id) seen -= 8 * f.share;
      } else if (h.issue === c.issue && c.to === q) seen += 2;
    }
    u += seen * L.insight;
  }
  return u;
}

/** A bot's seeded randomness for this phase. */
function stream(S, p, salt = '') { return { rng: seedFrom(`${S.seed}:${p}:${S.phaseNo}:${salt}`) }; }

/** The drafts a bot would make: [{ clauses, score }] best first. */
export function plan(G, S, ctx, n = 3) {
  const L = botLevel(G, S, ctx);
  const p = ctx.p;
  const open = Object.values(G.clauses).filter((c) => clauseOn(G, S, c.id) && !S.slots[c.slot]);
  const mine = open.map((c) => ({ id: c.id, g: gain(G, S, ctx.hand, [c.id]) })).filter((x) => x.g > 0.5).sort((a, b) => b.g - a.g).slice(0, 8);
  const cands = [];
  const consider = (clauses) => {
    if (packageProblem(G, S, clauses)) return;
    const k = { clauses, by: p };
    const own = value(G, S, ctx, k);
    if (own <= 0) return;
    let pr = 1;
    for (const q of signersOf(G, clauses)) if (q !== p) pr *= sig((guess(G, S, ctx, q, clauses) + 2) / 3);
    cands.push({ clauses, score: own * pr, own, pr });
  };
  for (const m of mine) {
    consider([m.id]);
    if (L.logroll > 0) {
      // Sweeten for the most reluctant signer: something it seems to want that costs little.
      const sign = signersOf(G, [m.id]).filter((q) => q !== p);
      const reluctant = sign.map((q) => ({ q, v: guess(G, S, ctx, q, [m.id]) })).sort((a, b) => a.v - b.v)[0];
      if (reluctant && reluctant.v < 2) {
        const sweet = open.filter((c) => c.slot !== G.clauses[m.id].slot)
          .map((c) => ({ id: c.id, v: guess(G, S, ctx, reluctant.q, [c.id]) * L.logroll + gain(G, S, ctx.hand, [c.id]) }))
          .filter((x) => x.v > 1).sort((a, b) => b.v - a.v).slice(0, 3);
        for (const s of sweet) consider([m.id, s.id]);
      }
    }
  }
  const seen = new Set();
  return cands.sort((a, b) => b.score - a.score).filter((c) => { const key = [...c.clauses].sort().join('|'); if (seen.has(key)) return false; seen.add(key); return true; }).slice(0, n);
}

/** Answers a letter's offer: { answer: 'agree' | 'counter' | 'refuse', clauses?, promise? }. */
export function answerOffer(G, S, ctx, from, clauses) {
  const why = packageProblem(G, { ...S, drafts: [] }, clauses);
  if (why && why !== 'duplicate') return { answer: 'refuse', why };
  const k = { clauses, by: from };
  const u = value(G, S, ctx, k);
  const t = threshold(G, S, ctx);
  if (u >= t) return { answer: 'agree', clauses, promise: { k: 'sign', clauses, due: S.round + 1 } };
  const hurts = clauses.filter((id) => gain(G, S, ctx.hand, [id]) < -0.5 || publicValue(G, G.clauses[id], ctx.p) < 0);
  // A counter-offer: add what it wants most that the other may bear (reciprocity).
  const open = Object.values(G.clauses).filter((c) => clauseOn(G, S, c.id) && !S.slots[c.slot] && !clauses.some((x) => G.clauses[x].slot === c.slot));
  const keep = clauses.filter((id) => !hurts.includes(id) || clauses.length === 1);
  const best = open.map((c) => ({ id: c.id, g: gain(G, S, ctx.hand, [c.id]), o: guess(G, S, ctx, from, [c.id]) }))
    .filter((x) => x.g > 0 && x.o > -4).sort((a, b) => b.g - a.g);
  for (const base of [clauses, keep]) {
    for (const b of best.slice(0, 3)) {
      if (base.length >= G.agenda.max_clauses) break;
      const more = [...base, b.id];
      if (!packageProblem(G, { ...S, drafts: [] }, more) && value(G, S, ctx, { clauses: more, by: from }) >= t) return { answer: 'counter', clauses: more, added: [b.id], hurts };
    }
  }
  return { answer: 'refuse', hurts, little: !hurts.length };
}

/**
 * What a bot does in the current phase: { cmds: [commands], letters: [{ to, kind, body }] }.
 * The controller sends the commands in order, the letters sealed, and then { t: 'done' }.
 */
export function decide(G, S, ctx) {
  const L = botLevel(G, S, ctx);
  const p = ctx.p;
  const me = S.powers[p];
  const st = stream(S, p);
  const cmds = [];
  const letters = [];
  const major = G.powers[p].playable;

  if (S.phase === 'talks') {
    // Promises received and broken: denounce them.
    for (const pr of ctx.received || []) {
      const pub = S.promises[pr.n];
      if (pub && pub.status === 'open' && promiseBroken(G, S, pub.from, pr.terms) === true) cmds.push({ t: 'denounce', p, n: pr.n, terms: pr.terms, salt: pr.salt });
    }
    // Letters: offers from others.
    for (const m of ctx.inbox || []) {
      if (m.round !== S.round || m.answered || !m.body || !Array.isArray(m.body.offer)) continue;
      m.answered = true;
      const a = answerOffer(G, S, ctx, m.from, m.body.offer);
      const template = a.answer === 'refuse' ? (a.little ? 'bot.refuse-little' : 'bot.refuse-hurts') : `bot.${a.answer}`;
      letters.push({ to: [m.from], kind: 'reply', body: { reply: a.answer, offer: a.clauses || m.body.offer, re: m.n, template, promise: a.promise || null, hurts: a.hurts || [], added: a.added || [] } });
    }
    if (major) {
      const drafts = plan(G, S, ctx, L.proposals + 1);
      let made = 0;
      const slots = new Set();
      for (const d of drafts) {
        if (made >= Math.min(L.proposals, G.agenda.per_power)) break;
        // Two drafts of its own on the same question would only cancel each other out.
        const ss = d.clauses.map((id) => G.clauses[id].slot);
        if (ss.some((s) => slots.has(s))) continue;
        ss.forEach((s) => slots.add(s));
        cmds.push({ t: 'propose', p, clauses: d.clauses });
        made++;
        // Tell human signers of its first draft, and (sometimes) overstate one's interest: a
        // little bluff. One letter a session at most to each person, so the post stays readable.
        for (const q of signersOf(G, d.clauses)) {
          if (made > 1 || q === p || S.seats[q] !== 'human' || letters.some((l) => l.to[0] === q)) continue;
          if (guess(G, S, ctx, q, d.clauses) > 4 && rand(st) < 0.5) continue;
          const bluff = rand(st) < L.bluff;
          letters.push({ to: [q], kind: 'offer', body: { offer: d.clauses, template: bluff ? 'bot.insist' : 'bot.propose', bluff } });
        }
      }
      // Influence.
      const top = drafts[0];
      const blockers = top ? signersOf(G, top.clauses).filter((q) => q !== p && guess(G, S, ctx, q, top.clauses) < 0) : [];
      if (S.toggles.balls && blockers.length && me.money > G.actions.ball.cost * 3 && rand(st) < L.spend * 0.6) {
        cmds.push({ t: 'act', p, a: 'ball', guests: blockers.slice(0, G.actions.ball.guests) });
      }
      if (S.toggles.spies && me.money > G.actions.spy.cost * 2 && rand(st) < L.spend * 0.5) {
        const rivals = G.players.filter((q) => q !== p).map((q) => ({ q, n: S.packages.filter((k) => k.by === p && k.sigs[q] === false).length + (blockers.includes(q) ? 1 : 0) }))
          .sort((a, b) => b.n - a.n || G.order.indexOf(a.q) - G.order.indexOf(b.q));
        if (rivals.length) cmds.push({ t: 'act', p, a: 'spy', target: rivals[0].q });
      }
      if (S.toggles.bribes && rand(st) < L.spend * 0.3) {
        const minor = blockers.find((q) => !G.powers[q].major);
        const amount = G.actions.bribe.amounts[1] ?? G.actions.bribe.amounts[0];
        if (minor && me.money > amount * 2) cmds.push({ t: 'act', p, a: 'bribe', target: minor, amount });
      }
      if (S.toggles.favours) {
        for (const k of S.packages.filter((x) => x.status === 'pending' && x.by === p)) {
          for (const q of k.signers) if (q !== p && k.sigs[q] === undefined && S.owe[q][p] >= 1 && !S.calls.some((c) => c.by === p && c.target === q && c.pkg === k.id)) cmds.push({ t: 'act', p, a: 'favour', target: q, pkg: k.id });
        }
      }
      if (S.toggles.threats && rand(st) < L.spend * 0.15 && me.money > G.actions.mobilise.cost * 3) {
        const held = Object.keys(G.regions).find((id) => G.regions[id].front && S.fronts[G.regions[id].front]?.active && S.regions[id].occupier === p);
        if (held) cmds.push({ t: 'act', p, a: 'mobilise', region: held });
      }
    }
  }

  if (S.phase === 'sign') {
    const t = threshold(G, S, ctx);
    const mine = toSign(S, p);
    const vals = new Map(S.packages.filter((k) => k.status === 'pending').map((k) => [k.id, value(G, S, ctx, k) + (rand(st) * 2 - 1) * L.noise * 4]));
    const b = brink(G, S, ctx);
    for (const k of mine) {
      const u = vals.get(k.id);
      const net = netPublic(G, k.clauses, p);
      const canSign = !(net < 0 && -net > capacity(G, S, p));
      // Clearly worth it: sign. (A threshold that is high early and falls at the brink.)
      if (u >= t && canSign) { cmds.push({ t: 'sign', p, pkg: k.id }); continue; }
      // Not enough on its own: bind it to a package it wants, which the proposer must sign too.
      if (canSign && S.toggles.package_deals && k.by && u >= t - 12 * Math.max(0.4, L.logroll)) {
        const partner = S.packages
          .filter((q) => q.id !== k.id && q.status === 'pending' && q.signers.includes(k.by) && (vals.get(q.id) ?? -99) > 2 && u + vals.get(q.id) >= t)
          .sort((a, c) => vals.get(c.id) - vals.get(a.id))[0];
        if (partner) { cmds.push({ t: 'sign', p, pkg: k.id, if: [partner.id] }); continue; }
      }
      // What hurts its aims, or a session too late to wait: reject it; otherwise wait and see.
      const last = S.round >= S.roundsMax;
      if (u < t - 6 * (1 - b) - 2 || last || !canSign) {
        cmds.push({ t: 'reject', p, pkg: k.id });
        // Tell a person why (once a package): what hurts, or that there is nothing in it.
        if (k.by && S.seats[k.by] === 'human' && !letters.some((l) => l.to[0] === k.by)) {
          const hurts = k.clauses.filter((id) => gain(G, S, ctx.hand, [id]) < -0.5 || publicValue(G, G.clauses[id], p) < 0);
          letters.push({ to: [k.by], kind: 'reply', body: { reply: 'reject', offer: k.clauses, pkg: k.id, template: hurts.length ? 'bot.reject-hurts' : 'bot.reject-little', hurts } });
        }
      }
    }
  }

  if (S.phase === 'plenary' && G.powers[p].major && me.ratify === null) {
    const treaty = handShare(G, ctx.hand, treatyFor(G, S)) * 100;
    const war = handShare(G, ctx.hand, warTreaty(G, S)) * 100 * G.score.collapse_share - G.score.collapse_penalty;
    // A cunning envoy that feels cheated may overplay its hand and refuse: the war it risks is real.
    const lead = leader(G, S, p);
    const sore = lead && netPublic(G, S.treaty, p) < netPublic(G, S.treaty, lead) - 6;
    cmds.push({ t: 'ratify', p, yes: treaty >= war - 2 && !(sore && rand(st) < (L.overplay || 0)) });
  }
  return { cmds, letters };
}
