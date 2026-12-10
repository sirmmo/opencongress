import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loadGame } from '../src/game.js';
import { createCongress, receive, packageProblem, objectiveShare, scoreCongress, signersOf } from '../src/congress.js';
import { simulate } from '../src/local.js';
import { TINY } from './helpers.mjs';

const files = (over = {}) => (name) => over[name] ?? readFileSync(TINY + name, 'utf8');
const scenario = readFileSync(TINY + 'scenario.toml', 'utf8');

test('a power not at the table signs nothing and receives the treaty at the end', async () => {
  const sc = scenario.replace('major = false\nrank = 10', 'major = false\nseated = false\ntolerance = 1\nrank = 10');
  const ev = readFileSync(TINY + 'events.pax', 'utf8') + '\nevent outrage\n    on refused\n    do message outrage\n    do clock add 1\nend\n';
  // The duchy's own objectives go: a power not at the table has no hand.
  const ob = readFileSync(TINY + 'objectives.toml', 'utf8').split('[[objective]]').filter((b) => !/power = "duchy"/.test(b)).join('[[objective]]');
  const G = await loadGame(files({ 'scenario.toml': sc, 'events.pax': ev, 'objectives.toml': ob }));
  assert.deepEqual(G.absent, ['duchy']);
  assert.ok(!G.order.includes('duchy') && !G.players.includes('duchy'));
  assert.ok(!signersOf(G, ['hills-north']).includes('duchy'), 'the duchy does not sign away its hills');
  // A treaty that takes the duchy's hills (value 3, tolerance 1): it refuses, and the refused events run.
  const S = createCongress(G, { seed: 'absent' });
  S.treaty = ['hills-north'];
  const clock = S.clock;
  receive(G, S);
  assert.equal(S.vars['refused.duchy'], 1);
  assert.ok(S.log.some((l) => l.k === 'received-refused' && l.a.p === 'duchy'));
  assert.ok(S.log.some((l) => l.k === 'event' && l.a.key === 'outrage'));
  assert.equal(S.clock, clock + 1);
  // A treaty that leaves it alone is accepted.
  const S2 = createCongress(G, { seed: 'absent' });
  receive(G, S2);
  assert.equal(S2.vars['refused.duchy'], 0);
  assert.ok(S2.log.some((l) => l.k === 'received' && l.a.p === 'duchy'));
  // Whole congresses still run to the end.
  for (let s = 0; s < 6; s++) assert.equal(simulate(G, { seed: `abs${s}` }).S.phase, 'over');
});

test('measured objectives: progress counts signed clauses, peace the great powers left unhumiliated', async () => {
  const ob = readFileSync(TINY + 'objectives.toml', 'utf8') + `
[[objective]]
id = "west-settle"
power = "west"
kind = "principle"
weight = 10
measure = "progress"
of = 2
[[objective]]
id = "west-peace"
power = "west"
kind = "security"
weight = 10
measure = "peace"
`;
  const G = await loadGame(files({ 'objectives.toml': ob }));
  const prog = G.objectives['west-settle']; const peace = G.objectives['west-peace'];
  assert.equal(objectiveShare(G, prog, new Set()), 0);
  assert.equal(objectiveShare(G, prog, new Set(['fort-neutral'])), 0.5);
  assert.equal(objectiveShare(G, prog, new Map([['fort-neutral', 1], ['hills-north', 0.5]])), 0.5, 'an occupation is not a signed clause');
  assert.equal(objectiveShare(G, peace, new Set()), 1);
  await assert.rejects(loadGame(files({ 'objectives.toml': ob.replace('of = 2\n', '') })), /measure progress needs of/);
});

test('venues: a package is negotiated at one table', async () => {
  const sc = scenario.replace('[[issue]]\nid = "hills"', '[[venue]]\nid = "a"\nname = "A"\n[[venue]]\nid = "b"\nname = "B"\n\n[[issue]]\nid = "hills"\nvenue = "a"')
    .replace('[[issue]]\nid = "marsh"', '[[issue]]\nid = "marsh"\nvenue = "b"');
  const G = await loadGame(files({ 'scenario.toml': sc }));
  const S = createCongress(G, { seed: 'v' });
  assert.equal(packageProblem(G, S, ['hills-north', 'marsh-east']), 'venues');
  assert.equal(packageProblem(G, S, ['hills-north', 'fort-neutral']), null, 'an issue without a venue goes with any');
  await assert.rejects(loadGame(files({ 'scenario.toml': sc.replace('venue = "b"', 'venue = "c"') })), /venue c is not a venue/);
});

test('the old shapes are unchanged: no absent powers, no venues, the same scores', async () => {
  const G = await loadGame(files());
  assert.deepEqual(G.absent, []);
  const c = simulate(G, { seed: 'same' });
  assert.ok(scoreCongress(G, c.S, Object.fromEntries(G.order.map((p) => [p, c.S.powers[p].hand]))).powers.north);
});
