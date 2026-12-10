// An online congress over a stand-in of the realtime relay: three browsers (a host and two
// guests), bots in the empty seats. Every browser must build the same congress; and no browser,
// nor the relay, may ever hold another power's hand, salt, letters or hints in clear.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MockRelay } from './mock-relay.mjs';
import { OnlineCongress } from '../src/online.js';
import { waitingFor } from '../src/congress.js';
import { tiny } from './helpers.mjs';

async function room() {
  const G = await tiny();
  const relay = new MockRelay();
  const host = new OnlineCongress(G, relay.client('host'), { pace: 55 });
  const ann = new OnlineCongress(G, relay.client('ann'), { pace: 55 });
  const bob = new OnlineCongress(G, relay.client('bob'), { pace: 55 });
  const code = await host.host();
  await ann.join(code);
  await bob.join(code);
  const all = [host, ann, bob];
  const settle = async () => {
    for (let i = 0; i < 100; i++) {
      const n = relay.wire.length;
      await host.rt.idle();
      await Promise.all(all.map((o) => o.q));
      await new Promise((r) => setTimeout(r, 120));
      if (relay.wire.length === n && all.every((o) => !o.outbox.length)) return;
    }
  };
  await settle();
  assert.ok(await host.sit('north'));
  assert.ok(await ann.sit('east'));
  assert.equal(await bob.sit('east'), false, 'first come wins a seat');
  assert.ok(await bob.sit('west'));
  await settle();
  host.begin({ seed: 'online-1', toggles: { spies: true, letters: true, bribes: true }, rounds: 4 });
  await settle();
  return { G, relay, host, ann, bob, all, settle };
}

test('three browsers and a bot play one congress: the same state everywhere', async () => {
  const { G, relay, host, ann, bob, all, settle } = await room();
  assert.equal(host.S.phase, 'talks', 'everyone committed; the hands are dealt');
  for (const o of all) assert.ok(o.priv[o.power].hand.length >= 1);
  assert.deepEqual(Object.keys(host.priv).sort(), ['duchy', 'north'], 'the host runs the bot (the duchy)');
  // Talks: a sealed letter with a promise, an offer, a spy.
  await ann.letter('east', ['west'], 'letter', { text: 'East will pay for the marsh.', promise: { k: 'sign', clauses: ['fort-neutral'] } });
  bob.command({ t: 'act', p: 'west', a: 'spy', target: 'north' });
  ann.command({ t: 'propose', p: 'east', clauses: ['marsh-east'] });
  host.command({ t: 'propose', p: 'north', clauses: ['hills-half'] });
  await settle();
  assert.equal(bob.priv.west.inbox[0].body.text, 'East will pay for the marsh.');
  assert.equal(bob.priv.west.received.length, 1);
  assert.equal(host.priv.north.inbox.length, 0, 'the host did not get it');
  assert.ok(bob.priv.west.intel.some((h) => h.power === 'north' && h.via === 'spy'), 'the spy came back with a hint, sealed for west');
  // Play the congress to its end: everyone says done, signs what affects them, ratifies.
  for (let guard = 0; guard < 200 && host.S.phase !== 'over'; guard++) {
    const S = host.S;
    for (const o of all) {
      const p = o.power;
      if (!waitingFor(G, S).includes(p)) continue;
      if (S.phase === 'sign') for (const k of S.packages) if (k.status === 'pending' && k.signers.includes(p) && k.sigs[p] === undefined) o.command({ t: 'sign', p, pkg: k.id });
      if (S.phase === 'plenary') o.command({ t: 'ratify', p, yes: true });
      else if (S.phase === 'talks' || S.phase === 'sign') o.command({ t: 'done', p });
    }
    await settle();
  }
  assert.equal(host.S.phase, 'over');
  assert.equal(relay.refused || 0, 0, 'nothing was refused by the rate limit');
  const fp = host.fingerprint();
  for (const o of all) assert.equal(o.fingerprint(), fp, 'every browser agrees');
  assert.ok(host.S.treaty.length >= 1);
  for (const p of G.order) assert.equal(host.S.powers[p].tampered, false, `${p}'s hand matched its commitment`);
  assert.ok(host.S.intel.filter((it) => it.hash).every((it) => it.true === true), 'every hint checked true at the reveal');
  assert.ok(host.S.result.powers.east && host.S.result.powers.west && host.S.result.powers.north);
});

test('secrecy: before the reveal nobody holds another power\'s hand, salt or letters in clear', async () => {
  const { G, relay, host, ann, bob, all, settle } = await room();
  const secret = 'Meet me at the ball, I shall give up the fort.';
  await bob.letter('west', ['north'], 'letter', { text: secret, offer: ['fort-neutral'] });
  ann.command({ t: 'act', p: 'east', a: 'spy', target: 'west' });
  await settle();
  const sides = Object.fromEntries(all.map((o) => [o.power, o]));
  const salts = Object.fromEntries(all.map((o) => [o.power, o.priv[o.power].salt]));
  const hands = Object.fromEntries(all.map((o) => [o.power, o.priv[o.power].hand]));
  const wire = relay.wire.join('\n');
  assert.ok(!wire.includes(secret), 'the relay never carries a letter in clear');
  for (const p of Object.keys(salts)) assert.ok(!wire.includes(salts[p]), `the relay never carries ${p}'s salt before the reveal`);
  for (const [p, o] of Object.entries(sides)) {
    // Everything this browser holds: the public state, its own private side, its other memory.
    const held = JSON.stringify({ S: o.S, log: o.log, priv: Object.fromEntries(Object.entries(o.priv).filter(([q]) => q === p)), env: o.waitingEnv });
    for (const q of Object.keys(salts)) {
      if (q === p) continue;
      assert.ok(!held.includes(salts[q]), `${p} does not hold ${q}'s salt`);
      assert.ok(!JSON.stringify(o.S).includes(JSON.stringify(hands[q])), `${p}'s public state does not list ${q}'s hand`);
    }
    if (p !== 'north' && p !== 'west') assert.ok(!held.includes(secret), `${p} cannot read west's letter to north`);
  }
  assert.equal(host.priv.north.inbox[0].body.text, secret, 'north, its reader, can');
  // East's hint about west reached east only.
  assert.equal(ann.priv.east.intel.filter((h) => h.via === 'spy').length, 1);
  assert.ok(!bob.priv.west.intel.some((h) => h.via === 'spy'));
  // A browser cannot command another's power: the rules ignore it everywhere.
  const before = host.fingerprint();
  ann.rt.send('cmd', { c: { t: 'propose', p: 'west', clauses: ['marsh-west'] } });
  await settle();
  assert.equal(host.fingerprint(), before);
  assert.equal(host.S.drafts.filter((d) => d.by === 'west').length, 0);
});

test('a browser that reloads rebuilds the congress from the room and its own kept secrets', async () => {
  const { G, relay, host, ann, settle } = await room();
  await ann.letter('east', ['north'], 'letter', { text: 'Before the reload.' });
  await settle();
  // The same person (token and stored secrets) comes back in a new page.
  const again = new OnlineCongress(G, relay.client('ann'), { store: ann.store });
  again.rt.token = ann.rt.token;
  await again.join(host.rt.room);
  await settle();
  await again.q;
  assert.equal(again.fingerprint(), host.fingerprint());
});
