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
