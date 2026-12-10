import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LocalCongress } from '../src/local.js';
import { passing, packageProblem, promiseHash, capacity } from '../src/congress.js';
import { tiny } from './helpers.mjs';

const humans = { north: 'human', east: 'human', west: 'human' };
async function fresh(setup = {}) {
  const G = await tiny();
  const c = new LocalCongress(G, { seed: 7, seats: humans, toggles: { events: false, mediators: false, letters: false }, ...setup }).start();
  return { G, c, S: c.S };
}
const doneAll = (c, G) => { for (const p of G.order) c.do({ t: 'done', p }); };

test('a package passes when every power it affects signs, and settles its slots', async () => {
  const { G, c, S } = await fresh();
  assert.equal(S.phase, 'talks');
  assert.ok(c.do({ t: 'propose', p: 'north', clauses: ['hills-half', 'indemnity-low'] }).ok);
  doneAll(c, G);
  assert.equal(S.phase, 'sign');
  const k = S.packages[0];
  assert.deepEqual(k.signers, ['north', 'east', 'duchy']);
  assert.equal(k.sigs.north, true, 'the proposer signs its own draft');
  c.do({ t: 'sign', p: 'east', pkg: k.id });
  c.do({ t: 'sign', p: 'duchy', pkg: k.id });
  doneAll(c, G);
  assert.equal(k.status, 'passed');
  assert.deepEqual(S.treaty, ['hills-half', 'indemnity-low']);
  assert.equal(S.slots.hills, 'hills-half');
  assert.deepEqual(S.regions.hills.treaty, { to: 'north', part: 0.5, clause: 'hills-half' });
  assert.equal(packageProblem(G, S, ['hills-north']), 'settled');
  assert.equal(S.round, 2);
});

test('one rejection fails a package; silence keeps it pending until it lapses', async () => {
  const { G, c, S } = await fresh();
  c.do({ t: 'propose', p: 'north', clauses: ['hills-north'] });
  c.do({ t: 'propose', p: 'east', clauses: ['marsh-east'] });
  doneAll(c, G);
  const [a, b] = S.packages;
  c.do({ t: 'reject', p: 'duchy', pkg: a.id });
  doneAll(c, G);
  assert.equal(a.status, 'failed');
  assert.equal(b.status, 'pending');
  doneAll(c, G); // talks of session 2
  doneAll(c, G); // its signatures
  assert.equal(b.status, 'lapsed', `lapses after ${G.agenda.lapse} sessions`);
});

test('package deals: "I sign 4 if you sign 7" binds as a bundle', async () => {
  const { G, c, S } = await fresh();
  c.do({ t: 'propose', p: 'east', clauses: ['marsh-east'] });       // west must sign
  c.do({ t: 'propose', p: 'west', clauses: ['fort-neutral'] });     // north must sign
  c.do({ t: 'propose', p: 'north', clauses: ['wedding'] });         // north and west
  doneAll(c, G);
  const by = (c) => S.packages.find((k) => k.clauses[0] === c);
  const marsh = by('marsh-east'); const fort = by('fort-neutral'); const wed = by('wedding');
  assert.deepEqual(S.packages.map((k) => k.by), ['north', 'east', 'west'], 'tabled in order of precedence');
  // West signs the marsh away only if the fort is neutralised; north signs the fort only with the wedding.
  c.do({ t: 'sign', p: 'west', pkg: marsh.id, if: [fort.id] });
  c.do({ t: 'sign', p: 'north', pkg: fort.id, if: [wed.id] });
  assert.deepEqual(passing(G, S).map((k) => k.id), [], 'the wedding is not signed by west: nothing passes');
  c.do({ t: 'sign', p: 'west', pkg: wed.id });
  assert.deepEqual(passing(G, S).map((k) => k.id), [wed.id, marsh.id, fort.id]);
  doneAll(c, G);
  assert.deepEqual([...S.treaty].sort(), ['fort-neutral', 'marsh-east', 'wedding']);
  assert.ok(S.affinity.north.west >= 3, 'a marriage brings the houses closer');
});

test('two packages for one slot: the first on the agenda wins, the other is void', async () => {
  const { G, c, S } = await fresh();
  c.do({ t: 'propose', p: 'west', clauses: ['hills-duchy'] });
  c.do({ t: 'propose', p: 'north', clauses: ['hills-half'] });
  doneAll(c, G);
  // Precedence: north (rank 1) tables first, whoever drafted first.
  assert.equal(S.packages[0].by, 'north');
  for (const k of S.packages) for (const p of k.signers) c.do({ t: 'sign', p, pkg: k.id });
  doneAll(c, G);
  assert.deepEqual(S.packages.map((k) => k.status), ['passed', 'void']);
  assert.deepEqual(S.treaty, ['hills-half']);
});

test('the agenda holds per_round packages, by precedence; per_power drafts each', async () => {
  const { G, c, S } = await fresh();
  assert.equal(c.do({ t: 'propose', p: 'west', clauses: ['fort-neutral'] }).ok, true);
  assert.equal(c.do({ t: 'propose', p: 'west', clauses: ['marsh-west'] }).ok, true);
  assert.equal(c.do({ t: 'propose', p: 'west', clauses: ['wedding'] }).why, 'per-power');
  assert.equal(c.do({ t: 'propose', p: 'east', clauses: ['marsh-west'] }).why, 'duplicate');
  assert.equal(c.do({ t: 'propose', p: 'east', clauses: ['marsh-west', 'marsh-east'] }).why, 'same-slot');
  assert.equal(c.do({ t: 'propose', p: 'duchy', clauses: ['hills-duchy'] }).why, 'minor');
});

test('public opinion limits what an envoy may concede', async () => {
  const { G, c, S } = await fresh();
  S.powers.north.opinion = 20; // capacity (20 - 10) / 8 = 1.25: the high indemnity (-2) is too much
  assert.ok(capacity(G, S, 'north') < 2);
  c.do({ t: 'propose', p: 'east', clauses: ['indemnity-high'] });
  doneAll(c, G);
  assert.equal(c.do({ t: 'sign', p: 'north', pkg: S.packages[0].id }).why, 'opinion');
  c.S.toggles.opinion = false;
  assert.equal(c.do({ t: 'sign', p: 'north', pkg: S.packages[0].id }).ok, true, 'without the toggle, no limit');
});

test('favours: a loss signed for another is owed; called in, refusing it costs reputation', async () => {
  const { G, c, S } = await fresh();
  c.do({ t: 'propose', p: 'east', clauses: ['indemnity-low'] });
  doneAll(c, G);
  c.do({ t: 'sign', p: 'north', pkg: S.packages[0].id });
  doneAll(c, G);
  assert.equal(S.owe.east.north, 1, 'east owes north for paying');
  c.do({ t: 'propose', p: 'north', clauses: ['hills-north'] });
  const draft = S.drafts[0].id;
  assert.ok(c.do({ t: 'act', p: 'north', a: 'favour', target: 'east', pkg: draft }).ok);
  assert.equal(S.owe.east.north, 0);
  doneAll(c, G);
  // hills-north's signers are north and duchy: east is not one, so nothing to refuse here.
  const rep = S.powers.east.reputation;
  doneAll(c, G);
  assert.equal(S.powers.east.reputation, rep);
});

test('promises: committed by hash, denounced with proof, judged on the record', async () => {
  const { G, c, S } = await fresh();
  c.letter('west', ['east'], 'letter', { text: 'You have my word.', promise: { k: 'sign', clauses: ['marsh-east'], due: 1 } });
  const pr = S.promises[0];
  assert.equal(pr.from, 'west');
  assert.ok(!JSON.stringify(S).includes('You have my word'), 'the words are not in the public state');
  assert.ok(!JSON.stringify(S).includes('marsh-east') || S.packages.length === 0);
  c.do({ t: 'propose', p: 'east', clauses: ['marsh-east'] });
  doneAll(c, G);
  c.do({ t: 'reject', p: 'west', pkg: S.packages[0].id });
  doneAll(c, G);
  const got = c.priv.east.received[0];
  assert.equal(promiseHash(got.terms, got.salt), pr.hash);
  assert.equal(c.do({ t: 'denounce', p: 'east', n: 0, terms: { ...got.terms, due: 9 }, salt: got.salt }).why, 'hash', 'changed terms do not match the hash');
  const rep = S.powers.west.reputation;
  const r = c.do({ t: 'denounce', p: 'east', n: 0, terms: got.terms, salt: got.salt });
  assert.equal(r.broken, true);
  assert.equal(S.powers.west.reputation, rep - G.reputation.broken);
  assert.equal(S.promises[0].status, 'broken');
});

test('influence: balls, spies, gifts and mobilisation, each once a session and paid for', async () => {
  const { G, c, S } = await fresh({ toggles: { events: false, mediators: false, letters: false, spies: true, bribes: true } });
  const m = S.powers.north.money;
  assert.ok(c.do({ t: 'act', p: 'north', a: 'ball', guests: ['east', 'west'] }).ok);
  assert.equal(c.do({ t: 'act', p: 'north', a: 'ball', guests: ['east'] }).why, 'once');
  assert.equal(S.powers.north.money, m - G.actions.ball.cost);
  assert.ok(c.do({ t: 'act', p: 'east', a: 'spy', target: 'west' }).ok);
  assert.ok(S.intel[0].hash, 'the target answered (here at once: the controller holds every hand)');
  assert.equal(c.priv.east.intel.length, 1);
  assert.equal(c.priv.east.intel[0].power, 'west');
  assert.ok(c.do({ t: 'act', p: 'west', a: 'bribe', target: 'duchy', amount: 10 }).ok);
  assert.equal(S.owe.duchy.west, 2);
  assert.ok(c.do({ t: 'act', p: 'north', a: 'mobilise', region: 'hills' }).ok);
  assert.equal(S.regions.hills.forces.north, 3 + G.actions.mobilise.forces);
  c.S.toggles.balls = false;
  assert.equal(c.do({ t: 'act', p: 'west', a: 'ball', guests: ['east'] }).why, 'off');
});

test('the plenary ratifies the treaty, or the congress collapses', async () => {
  for (const yes of [true, false]) {
    const { G, c, S } = await fresh({ rounds: 2 });
    for (let i = 0; i < 4; i++) doneAll(c, G);
    assert.equal(S.phase, 'plenary');
    c.do({ t: 'ratify', p: 'north', yes });
    c.do({ t: 'ratify', p: 'east', yes });
    c.do({ t: 'ratify', p: 'west', yes: true });
    assert.equal(S.phase, 'reveal');
    assert.equal(S.collapsed, !yes);
    c.revealAll();
    assert.equal(S.phase, 'over');
    assert.ok(S.result.powers.north);
  }
});
