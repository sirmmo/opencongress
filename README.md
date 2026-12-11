# OpenCongress

An engine for games about the diplomacy at the end of a war, where everything is data. Each player
is a power's envoy at a peace congress with **secret objectives**; the armies stand where the
ceasefire left them; and the score is how much of your objectives ends up in the treaty everyone
signs. Partial gains count partially. The rules, the bots and the secrets are the engine's; the
powers, lands, issues, clauses, objectives, events and texts are a scenario folder of TOML and
scripts.

The first game: **[Plenipotentiaries](https://ingmmo.com/plenipotentiaries/)** ([sirmmo/plenipotentiaries](https://github.com/sirmmo/plenipotentiaries)),
with six congresses from Westphalia (1648) to Paris (1919).
Documentation: **[ingmmo.com/opencongress](https://ingmmo.com/opencongress/)** (built from `docs/`).

## What it is

- **Scenarios as data** (`src/game.js`, [FORMAT.md](FORMAT.md)): `scenario.toml` with `include`s,
  `params.toml` (`$name`), `.pax` event scripts, `i18n/<lang>.toml`, a `map.json`. Checked against
  a JSON Schema (`schema/scenario.schema.json`, `src/schema.js`) and then every cross-reference;
  every error names its file and line.
- **Objectives** with weights, **partial forms** (Saxony whole: 1, its north: 0.65) and **avoid**
  forms (what spoils them); each power's hand is its fixed historical aims plus a weighted draw from
  its pool.
- **Clauses** of fourteen kinds (cede, keep, restore, indemnity, guarantee, recognise, marry,
  demilitarise, trade, principle, precedence, neutral, league, title), grouped by issue, exclusive by
  slot, each with the powers that must sign it and how it looks to each public at home.
- **A session** (`src/congress.js`): talks (letters, influence, drafts), then the drafts are
  tabled by **precedence** up to the agenda's size, then **signatures**: sign, sign on condition
  (**package deals**: "I sign 4 if you sign 7", resolved as a fixpoint), reject or wait. A package
  enters the treaty when every power it affects has signed.
- **The war clock**: a session that passes nothing costs every power money, opinion and exhaustion;
  past `resume_at` the **front shifts**, drawn from the seed and weighted by the forces in place;
  at `collapse_at` the congress collapses and a final war is simulated from the front. What the
  treaty leaves open stays with its occupier, at `score.status_quo` (possession, unrecognised).
- **Influence**, each a toggle: favours owed and called in, gifts (that may become scandals),
  dynastic marriages, spies and intercepted letters (hints about others' objectives), public opinion
  at home (which limits what an envoy may concede), balls, precedence, mediators, mobilisation.
- **Powers not at the table** (`seated = false`, Germany at Paris in 1919) receive the treaty at the
  end and accept or refuse it by how much they lose; **measured aims** (`measure = "peace"`, an honest
  broker's; `"progress"`, a mediator's); **two venues** (Münster and Osnabrück) for one treaty.
- **Promises** bind no one, as in life, but each is committed by a hash in the public record: the
  recipient can later prove a broken one, at a reputation cost to the promiser everyone sees.
- **The score**: the share of your objectives' weight in the treaty, a **durable-peace bonus** for
  all if no great power ends humiliated, a little for opinion at home; a collapse halves everything
  and takes a penalty. The plenary ratifies the treaty or sends it to war.
- **Rule-based bots** (`src/bots.js`) at three levels that bargain: a package is signed only when it
  is clearly worth it (a margin high while there is time, falling at the brink); what is merely
  harmless is traded with a conditional signature on something the bot wants, or left to wait; what
  hurts its aims is rejected, and a person is told why (or what the bot would add). Bots guess the
  others' aims from public claims, behaviour and intelligence, log-roll packages, work against the
  power visibly ahead, hold out longer at the harder levels and, when cunning, sometimes misjudge the
  brink, so a congress can collapse into war. `[hand] conflict` makes clashing aims come up more often.
- **Envoys who write** (`src/envoy.js`, opt-in): a language model writes a bot's letter in character,
  from the decision the rule bot already took; it cannot sign, invent clauses or make promises bind.
  Through the player's own OpenRouter key (`src/openrouter.js`, OAuth PKCE, from OpenColumns) or
  the relay (`relay/server.mjs`), which builds the same prompt from its own copy of the scenario.
- **Play**: on one device (`src/local.js`: solo, hot seat, simulation) or online on Lilienstern's
  realtime rooms (`src/online.js`), with **sealed letters** and **committed hands** (below).
- **Pure and seeded**: the public state is JSON with its generator inside; a congress is its seed
  and its command log, replayed to the same FNV fingerprint.

## Secrets, online

The relay of a realtime room sends every event to every browser, so a curious player could read
everything in the browser's tools. OpenCongress keeps the public state public and the secrets out of
it, with no change to the server:

- **Hands**: each power draws its hand from its own random salt. At the start it publishes only
  `sha256(power, salt)`; the deal mixes every commitment in (`sha256(salt : sha256(all commitments))`).
  At the end each power shows its salt; every browser recomputes the hands and checks them.
- **Letters**: each browser makes an ECDH P-256 key pair and publishes the public half; a letter's
  body is sealed with AES-256-GCM for each reader (`src/seal.js`). The room sees envelopes: who wrote
  to whom, when, how long. A promise's terms travel sealed; only its hash is public.
- **Intelligence**: a spy's target answers with a hint sealed for the spy and a commitment to it,
  salted from its own secret; at the reveal every hint is checked against the hand.
- **Threat model, plainly**: protected are the hands, the letters' words and the hints, against the
  relay and other players reading. Not protected: the metadata (who writes to whom); the bots' hands
  from the host's browser, which runs them (and from the deputy who holds them in escrow, to take
  over if the host leaves); a modified client that refuses to answer a spy or tries many salts before
  committing (only the last to commit could gain, and only on the deal); players talking elsewhere.
  Commitments make lies visible at the end, not impossible.
- **Why the realtime rooms**: they carry any small ordered event, claim seats first-come and keep
  the log for late joiners; the lockstep rooms keep a whitelist of command shapes per game. The
  realtime rooms live in memory for at most a day, so a congress spread over several days would need
  the lockstep server's store (an additive server change, not made).

## Layout

| | |
|---|---|
| `src/` | `game.js` (loading), `scenario-schema.js` + `schema.js`, `script.js` (`.pax`), `congress.js` (state, rules, scoring), `bots.js`, `local.js`, `online.js`, `seal.js`, `sha256.js`, `envoy.js`, `index.js`; from the family: `toml.js`, `params.js`, `rng.js`, `fingerprint.js`, `i18n.js` (OpenStrata), `realtime.js` (Lilienstern), `openrouter.js` (OpenColumns); `node.js` and `browser.js` (loaders) |
| `examples/tiny/` | a three-kingdom congress over two provinces, a fortress and an indemnity |
| `relay/` | the envoy relay, its Dockerfile, a mock of OpenRouter for tests |
| `tests/` | rules, scoring, war, events, bots, replays, secrecy over a stand-in relay (`tests/mock-relay.mjs`), the relay |
| `tools/` | `check.mjs` (load a scenario), `simulate.mjs` (bot congresses), `schema.mjs` (write the JSON Schema) |
| `docs/` | the documentation site: `build.mjs`, `template.html`, `style.css`, `pages/`, `fonts/` (`cd docs && npm ci && node build.mjs` → `_site/`) |

## Use

```js
import { loadGameDir } from 'opencongress/src/node.js';
import { LocalCongress, simulate } from 'opencongress/src/local.js';

const G = await loadGameDir('examples/tiny');
const c = new LocalCongress(G, { seed: 7, seats: { north: 'human' } }).start();
c.run();                                            // the bots act; now it is north's turn
c.do({ t: 'propose', p: 'north', clauses: ['hills-half', 'indemnity-low'] });
c.letter('north', ['east'], 'offer', { text: 'Half the hills, and a small sum?', offer: ['hills-half', 'indemnity-low'] });
c.do({ t: 'done', p: 'north' }); c.run();          // to the signatures
console.log(c.S.packages, c.view('north').me.hand);
console.log(simulate(G, { seed: 1, difficulty: 'hard' }).S.result);
```

```sh
docker run --rm -u $(id -u):$(id -g) -v $PWD:/w -w /w node:22-slim npm test
node tools/check.mjs examples/tiny
node tools/simulate.mjs examples/tiny 20
GAME_DIR=../plenipotentiaries/game OPENROUTER_API_KEY=… node relay/server.mjs     # the relay
```

The relay is configured like Column Inches' (origins, `RATE_PER_IP`, `DAILY_CAP`, `MODEL`, the key
from the Docker secret `openrouter_key`); a letter is about 900 tokens in and 180 out, so a congress
of 40 bot letters costs 40 × (900 × input price + 180 × output price).

## Licence

GPL-3.0-or-later. Copied modules keep their origin in their first line.
