# OpenCongress

An engine for games about the diplomacy at the end of a war. Each player is a power's envoy at a
peace congress. The armies stand where the ceasefire left them; every envoy carries **secret
instructions**; and the score is how much of those instructions ends up in the treaty that
everyone signs. Partial gains count partially, a peace that humiliates a great power is worth less
to everyone, and a congress that drags on can slide back into war.

The first game is **[Plenipotentiaries](https://ingmmo.com/plenipotentiaries/)**
([sirmmo/plenipotentiaries](https://github.com/sirmmo/plenipotentiaries)), with six congresses from
Westphalia (1648) to Paris (1919).

## What it is

- **Everything is data.** The engine knows the rules, the bots and how to keep secrets. A scenario
  is a folder: the powers and their envoys, the lands and who holds them, the issues and the
  clauses that could settle them, each power's objectives, events, texts in several languages and a
  map. Nothing historical is in the code.
- **Secret objectives, weighted.** Each power holds a hand of aims: a few fixed (what it
  historically wanted most) and a few drawn at random from a pool. An aim can be met in part (half
  a province is worth something) and spoiled by what it must avoid.
- **Packages and signatures.** Envoys draft packages of clauses; the first drafts by precedence go
  on the agenda; every power a package affects must sign it. A signature can be conditional ("I
  sign this if that passes too"), which is how deals are traded.
- **Influence.** Letters (with offers and promises), favours owed and called in, gifts, balls,
  spies and intercepted letters, dynastic marriages, mobilisation, mediators, public opinion at home.
  Each is a switch.
- **A war clock.** Every session that settles nothing costs everyone and moves the clock; past the
  middle, the front moves; at the end, the congress collapses into war and everyone scores badly.
- **Bots that bargain**, at three levels, and optionally **envoys who write**: a language model puts
  a bot's decision into a letter in character. It never decides anything.
- **One device or many.** Solo against bots, hot seat, or online in a shared room where the hands,
  the letters and the spies' reports stay secret.
- **Pure and seeded.** A congress is its seed and its list of commands; replayed, it reaches the
  same state, checked by a fingerprint.

## On this site

- [How a congress plays](playing.html): sessions, packages, signatures, influence, the war clock,
  the score, with a congress among bots played as this site was built.
- [Writing a scenario](scenarios.html): the folder, the TOML, the event scripts, the map; the
  defaults and switches, generated from the engine.
- [Bots and envoys](bots.html): how the bots decide, and what the language model may and may not do.
- [Online, and secrets](online.html): sealed letters, committed hands, and an honest threat model.
- [The congresses](congresses.html): the scenarios of Plenipotentiaries and where their history
  comes from.
- [Credits](credits.html): licences and data.

## Use it

```js
import { loadGameDir } from 'opencongress/src/node.js';
import { LocalCongress, simulate } from 'opencongress/src/local.js';

const G = await loadGameDir('examples/tiny');
const c = new LocalCongress(G, { seed: 7, seats: { north: 'human' } }).start();
c.run();                                            // the bots act; now it is north's turn
c.do({ t: 'propose', p: 'north', clauses: ['hills-half', 'indemnity-low'] });
c.do({ t: 'done', p: 'north' }); c.run();          // to the signatures
console.log(simulate(G, { seed: 1, difficulty: 'hard' }).S.result);
```

The engine is plain JavaScript modules with no dependencies, for browsers and Node. The source,
the tests and the example scenario are at [sirmmo/opencongress](https://github.com/sirmmo/opencongress); the full format reference
is [FORMAT.md](https://github.com/sirmmo/opencongress/blob/main/FORMAT.md).
