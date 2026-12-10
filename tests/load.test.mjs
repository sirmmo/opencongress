import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loadGame, GameError, resolveToggles } from '../src/game.js';
import { validate } from '../src/schema.js';
import { SCHEMA } from '../src/scenario-schema.js';
import { tiny, TINY } from './helpers.mjs';

const files = (over = {}) => (name) => {
  if (name in over) { if (over[name] === null) throw new Error(`${name} ENOENT`); return over[name]; }
  return readFileSync(TINY + name, 'utf8');
};

test('the example scenario loads, with defaults and derived signers', async () => {
  const G = await tiny();
  assert.deepEqual(G.majors, ['north', 'east', 'west']);
  assert.deepEqual(G.minors, ['duchy']);
  assert.deepEqual(G.clauses['hills-north'].signers, ['north', 'duchy'], 'cede: the sovereign, the receiver (the occupier)');
  assert.deepEqual(G.clauses['marsh-west'].signers, ['east', 'west'], 'restore: from the occupier to the sovereign');
  assert.deepEqual(G.clauses['rank-arrival'].signers, ['north', 'east', 'west'], 'a principle: every major power');
  assert.equal(G.powers.north.drawCount, 2);
  assert.ok(G.toggles.spies && G.toggles.storm);
  assert.equal(G.events.length, 2);
});

test('params override and unknown params fail', async () => {
  const G = await tiny({ params: { rounds: 9 } });
  assert.equal(G.scenario.rounds, 9);
  await assert.rejects(tiny({ params: { nope: 1 } }), /unknown parameter/);
});

test('the schema catches a wrong shape and names the file and line', async () => {
  const bad = readFileSync(TINY + 'scenario.toml', 'utf8').replace('kind = "demilitarise"', 'kind = "annex"');
  await assert.rejects(loadGame(files({ 'scenario.toml': bad })), (e) => e instanceof GameError && /scenario\.toml:\d+: clause\[\d+\]\.kind: "annex" is not one of/.test(e.message));
});

test('cross-references are checked', async () => {
  const bad = readFileSync(TINY + 'objectives.toml', 'utf8').replace('clause = "wedding" }]\nsource = "TINY-3"', 'clause = "elopement" }]\nsource = "TINY-3"');
  await assert.rejects(loadGame(files({ 'objectives.toml': bad })), /clause elopement is not a clause/);
  const ev = readFileSync(TINY + 'events.pax', 'utf8').replace('do clock add 1', 'do occupy atlantis north');
  await assert.rejects(loadGame(files({ 'events.pax': ev })), /events\.pax:\d+: event storm: region atlantis is not a region/);
  const syntax = readFileSync(TINY + 'events.pax', 'utf8').replace('chance 0.5', 'perhaps 0.5');
  await assert.rejects(loadGame(files({ 'events.pax': syntax })), /events\.pax:\d+: event storm: unknown statement/);
});

test('schema/scenario.schema.json is the schema the loader uses', () => {
  const file = JSON.parse(readFileSync(new URL('../schema/scenario.schema.json', import.meta.url), 'utf8'));
  assert.deepEqual(file, JSON.parse(JSON.stringify(SCHEMA)));
  assert.deepEqual(validate({ power: [{ id: 'x', name: 'X', colour: 'red' }] }, SCHEMA), ['power[0].colour: "red" does not match ^#[0-9a-fA-F]{6}$']);
});

test('toggles: defaults, presets, overrides and needs', async () => {
  const G = await tiny();
  const t = resolveToggles(G, 'salon', { llm: true });
  assert.equal(t.spies, false);
  assert.equal(t.open_aims, true);
  assert.equal(t.llm, true);
  assert.equal(resolveToggles(G, null, {}).spies, true);
});
