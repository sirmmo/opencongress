import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createCongress, objectiveShare, handShare, scoreCongress, warTreaty, humiliated } from '../src/congress.js';
import { tiny } from './helpers.mjs';

test('partial forms count partially; avoided clauses spoil', async () => {
  const G = await tiny();
  const o = G.objectives;
  assert.equal(objectiveShare(G, o['north-hills'], new Set()), 0);
  assert.equal(objectiveShare(G, o['north-hills'], new Set(['hills-half'])), 0.5);
  assert.equal(objectiveShare(G, o['north-hills'], new Set(['hills-north'])), 1);
  assert.equal(objectiveShare(G, o['north-no-indemnity'], new Set()), 1, 'nothing paid: achieved');
  assert.equal(objectiveShare(G, o['north-no-indemnity'], new Set(['indemnity-low'])), 0.6);
  assert.equal(objectiveShare(G, o['north-no-indemnity'], new Set(['indemnity-high'])), 0);
  // Share of the hand's weight: 30 x 0.5 + 15 x 0.6 out of 45.
  assert.equal(handShare(G, ['north-hills', 'north-no-indemnity'], new Set(['hills-half', 'indemnity-low'])), (15 + 9) / 45);
});

test('the score: share of weight, durable peace, opinion, refusal', async () => {
  const G = await tiny();
  const S = createCongress(G, { seed: 1 });
  S.treaty = ['hills-half', 'indemnity-low'];
  S.powers.north.opinion = 75;
  S.powers.east.ratify = false;
  const r = scoreCongress(G, S, { north: ['north-hills', 'north-no-indemnity'], east: ['east-marsh', 'east-money'] });
  assert.equal(r.durable, true, 'nobody humiliated');
  assert.equal(r.powers.north.base, 53.3);
  assert.equal(r.powers.north.opinion, 2.5);
  assert.equal(r.powers.north.durable, G.score.durable_bonus);
  assert.equal(r.powers.north.total, 53.3 + 2.5 + G.score.durable_bonus);
  assert.equal(r.powers.east.refuse, -G.score.refuse_penalty);
  // The marsh question is left open and east's army holds the marsh: possession, unrecognised, counts one half.
  assert.equal(r.powers.east.base, r1((30 * G.score.status_quo + 20 * 0.5) / 50 * 100));
  assert.deepEqual(r.standing, ['marsh-east']);
  assert.equal(r.powers.west, null, 'no hand known: no score');
  assert.deepEqual(r.ranking, ['north', 'east']);
});
const r1 = (x) => Math.round(x * 10) / 10;

test('a humiliated power spoils the durable-peace bonus for everyone (when it is on)', async () => {
  const G = await tiny();
  const S = createCongress(G, { seed: 1 });
  S.treaty = ['hills-north', 'indemnity-high', 'marsh-east'];
  assert.equal(humiliated(G, S, 'west'), false);
  S.treaty.push('rank-arrival');
  const r = scoreCongress(G, S, { north: ['north-hills'] });
  assert.equal(r.durable, true);
  const S2 = createCongress(G, { seed: 1, toggles: { durable: false } });
  S2.treaty = S.treaty;
  assert.equal(scoreCongress(G, S2, { north: ['north-hills'] }).powers.north.durable, 0);
  // West loses the marsh (−2) and north pays (−2): with a threshold of 2 both are humiliated.
  const H = { ...G, score: { ...G.score, humiliation: 2 } };
  assert.equal(humiliated(H, S, 'west'), true);
  assert.equal(scoreCongress(H, S, { north: ['north-hills'] }).durable, false);
});

test('a collapse scores the war: what each army holds, halved, less the penalty', async () => {
  const G = await tiny();
  const S = createCongress(G, { seed: 1 });
  S.collapsed = true;
  assert.deepEqual([...warTreaty(G, S)].sort(), ['hills-north', 'marsh-east'], 'the occupiers keep what they hold');
  const r = scoreCongress(G, S, { north: ['north-hills'], west: ['west-marsh'] });
  assert.equal(r.powers.north.total, 100 * G.score.collapse_share - G.score.collapse_penalty + r.powers.north.opinion);
  assert.equal(r.powers.west.total, 0, 'never below nothing');
  assert.equal(r.powers.west.raw, -G.score.collapse_penalty + r.powers.west.opinion);
  assert.equal(r.durable, false);
});

test('what the treaty leaves open stays with the occupier, at the status-quo share', async () => {
  const G = await tiny();
  const S = createCongress(G, { seed: 1 });
  const { treatyFor } = await import('../src/congress.js');
  const t = treatyFor(G, S);
  assert.equal(t.get('hills-north'), G.score.status_quo, 'north holds the hills');
  assert.equal(t.get('marsh-east'), G.score.status_quo, 'east holds the marsh');
  assert.equal(objectiveShare(G, G.objectives['north-hills'], t), G.score.status_quo);
  assert.equal(objectiveShare(G, G.objectives['east-hills-free'], t), 1 - G.score.status_quo, 'avoiding a cession is only half safe while an army stands there');
  S.treaty = ['hills-duchy'];
  assert.equal(treatyFor(G, S).has('hills-north'), false, 'settled: the treaty decides');
});

test('a score is out of 100: bonuses fill what the instructions missed, never more', async () => {
  const G = await tiny();
  const S = createCongress(G, { seed: 1 });
  S.treaty = ['hills-north', 'wedding'];
  S.powers.north.opinion = 100;
  const r = scoreCongress(G, S, { north: ['north-hills', 'north-wedding'] });
  assert.equal(r.powers.north.base, 100);
  assert.ok(r.powers.north.raw > 100);
  assert.equal(r.powers.north.total, 100);
});
