import { test } from 'node:test';
import assert from 'node:assert/strict';
import { simulate } from '../src/local.js';
import { tiny } from './helpers.mjs';

test('bots finish congresses at every level, and do not always deadlock', async () => {
  const G = await tiny();
  for (const difficulty of ['easy', 'normal', 'hard']) {
    let treaties = 0; let collapsed = 0;
    for (let s = 0; s < 12; s++) {
      const c = simulate(G, { seed: `b${s}`, difficulty });
      assert.equal(c.S.phase, 'over', `${difficulty} ${s} finished`);
      if (c.S.treaty.length >= 2) treaties++;
      if (c.S.collapsed) collapsed++;
    }
    assert.ok(treaties >= 8, `${difficulty}: ${treaties}/12 congresses made a treaty`);
    assert.ok(collapsed <= 4, `${difficulty}: ${collapsed}/12 collapsed`);
  }
});

test('bots bargain: a clear gain is signed, a harmless package is traded, a harmful one refused with reasons', async () => {
  const { LocalCongress } = await import('../src/local.js');
  const { decide, answerOffer, threshold } = await import('../src/bots.js');
  const G = await tiny();
  const c = new LocalCongress(G, { seed: 'bargain', seats: { north: 'human', east: 'human', west: 'human' }, toggles: { events: false, mediators: false } }).start();
  const S = c.S;
  // East's hand has the marsh; the hills to north would hurt east's security (if drawn), the marsh to east is its fixed aim.
  c.priv.east.hand = ['east-marsh', 'east-hills-free'];
  const ctx = { p: 'east', hand: c.priv.east.hand, level: 'hard' };
  const t = threshold(G, S, ctx);
  assert.ok(t > 5, 'early in the congress a cunning bot asks for a clear margin');
  assert.equal(answerOffer(G, S, ctx, 'north', ['marsh-east']).answer, 'agree');
  const r = answerOffer(G, S, ctx, 'north', ['hills-north']);
  assert.equal(r.answer === 'agree', false);
  assert.ok((r.hurts || []).includes('hills-north') || r.answer === 'counter', 'it says what hurts it, or asks for something');
  // In the signatures: north's harmful package is rejected (or bound), with a letter to the person who proposed it.
  c.do({ t: 'propose', p: 'north', clauses: ['hills-north'] });
  for (const p of G.order) c.do({ t: 'done', p });
  const k = S.packages.find((x) => x.clauses[0] === 'hills-north');
  if (k.signers.includes('east')) {
    const d = decide(G, S, { ...ctx, inbox: [], received: [] });
    const cmd = d.cmds.find((x) => x.pkg === k.id);
    assert.ok(!cmd || cmd.t === 'reject' || cmd.if, 'never a plain signature on what hurts it');
  }
  // At the brink the margin falls below zero.
  S.round = S.roundsMax; S.clock = G.war.collapse_at - 0.1;
  assert.ok(threshold(G, S, { ...ctx, level: 'easy' }) < 0);
});

test('objectives that clash with another power\'s are drawn more often ([hand] conflict)', async () => {
  const { loadGame } = await import('../src/game.js');
  const { readFileSync } = await import('node:fs');
  const dir = new URL('../examples/tiny/', import.meta.url).pathname;
  const read = (n) => { const t = readFileSync(dir + n, 'utf8'); return n === 'scenario.toml' ? t.replace('[hand]\ndraw = 2', '[hand]\ndraw = 2\nconflict = 3') : t; };
  const G = await loadGame(read);
  assert.equal(G.objectives['north-no-indemnity'].clash, true, 'north fears what east wants');
  assert.equal(G.objectives['north-no-indemnity'].drawWeight, 3);
  assert.equal(G.objectives['east-rank'].clash, true);
});
