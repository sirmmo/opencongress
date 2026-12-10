import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LocalCongress } from '../src/local.js';
import { frontShift, createCongress } from '../src/congress.js';
import { tiny } from './helpers.mjs';

const humans = { north: 'human', east: 'human', west: 'human' };
const idle = (c, G) => { for (const p of G.order) c.do({ t: 'done', p }); };

test('a session without progress costs every power and moves the clock; the front shifts past resume_at', async () => {
  const G = await tiny();
  const c = new LocalCongress(G, { seed: 3, seats: humans, toggles: { events: false, mediators: false, letters: false } }).start();
  const S = c.S;
  const m0 = S.powers.north.money;
  idle(c, G); idle(c, G);
  assert.equal(S.clock, 1);
  assert.equal(S.stalled, 1);
  assert.ok(S.powers.north.money < m0);
  assert.equal(S.powers.north.exhaustion, 1);
  assert.equal(S.powers.north.opinion, G.powers.north.opinion - G.war.stall_opinion);
  for (let i = 0; i < 6 && S.phase !== 'reveal'; i++) { idle(c, G); idle(c, G); }
  assert.ok(S.clock >= G.war.collapse_at || S.round === S.roundsMax);
  assert.ok(S.log.some((l) => l.k === 'stalled'));
});

test('the front is drawn with the seed, weighted by the forces in place', async () => {
  const G = await tiny();
  const runs = (seed) => {
    const S = createCongress(G, { seed });
    const out = [];
    for (let i = 0; i < 20; i++) out.push(...frontShift(G, S, 1).map((s) => `${i}:${s.region}:${s.to}`));
    return out;
  };
  assert.deepEqual(runs(5), runs(5), 'the same seed, the same war');
  assert.notDeepEqual(runs(5), runs(6));
  // The hills: north 3 against east 1, so east takes them less often than north would take the marsh (east 2, north 1).
  let hills = 0; let marsh = 0;
  for (let s = 0; s < 400; s++) {
    const S = createCongress(G, { seed: `w${s}` });
    for (const x of frontShift(G, S, 1)) { if (x.region === 'hills') hills++; else marsh++; }
  }
  assert.ok(hills < marsh, `hills ${hills} < marsh ${marsh}`);
  assert.ok(Math.abs(hills / 400 - G.war.shift * 0.25) < 0.05);
});

test('without the war clock toggle, nothing moves', async () => {
  const G = await tiny();
  const c = new LocalCongress(G, { seed: 3, seats: humans, toggles: { war_clock: false, events: false } }).start();
  for (let i = 0; i < 6; i++) idle(c, G);
  assert.equal(c.S.clock, 0);
  assert.equal(c.S.powers.north.exhaustion, 0);
});

test('events: scripted and weighted, seeded, switchable', async () => {
  const G = await tiny();
  const c = new LocalCongress(G, { seed: 3, seats: humans, toggles: { mediators: false } }).start();
  for (let i = 0; i < 8 && ['talks', 'sign'].includes(c.S.phase); i++) idle(c, G);
  assert.ok(c.S.fired.kings, 'the deadline arrives in session 4');
  assert.equal(c.S.roundsMax, 6);
  const off = new LocalCongress(G, { seed: 3, seats: humans, toggles: { events: false } }).start();
  for (let i = 0; i < 8; i++) idle(off, G);
  assert.deepEqual(off.S.fired, {});
});
