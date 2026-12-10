import { test } from 'node:test';
import assert from 'node:assert/strict';
import { simulate, replay } from '../src/local.js';
import { fingerprint } from '../src/fingerprint.js';
import { tiny } from './helpers.mjs';

test('a seeded congress replays from its command log to the same fingerprint', async () => {
  const G = await tiny();
  for (const difficulty of ['easy', 'normal', 'hard']) {
    const setup = { seed: `replay-${difficulty}`, difficulty, toggles: { spies: true, bribes: true } };
    const a = simulate(G, setup);
    const b = simulate(G, setup);
    assert.equal(a.fingerprint(), b.fingerprint(), 'the same seed, the same congress');
    assert.equal(a.S.phase, 'over');
    const seats = Object.fromEntries(G.majors.map((p) => [p, 'bot']));
    const r = replay(G, { ...setup, seats }, a.log);
    assert.equal(fingerprint(r.S), a.fingerprint(), `${difficulty}: the log alone rebuilds it`);
    assert.ok(!Object.values(a.S.powers).some((p) => p.tampered), 'every hand matched its commitment');
    assert.ok(a.S.intel.every((it) => it.true !== false), 'every hint was true');
  }
});
