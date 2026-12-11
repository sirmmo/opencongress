# How a congress plays

A congress has a number of **sessions** (nine at Vienna, a different number elsewhere). Each
session has two phases, the **talks** and the **signatures**. After the last session the great
powers may meet in a **plenary** to ratify the treaty as a whole; then everyone's instructions are
revealed and scored.

## Your instructions

At the start each envoy receives a hand of objectives. Each has a **weight** (how much it counts)
and one or more **forms**: the clauses that achieve it, each with a share. "Saxony restored whole to
its king" may count fully, "the north of Saxony to Prussia" a third. Some objectives also have
**avoid** forms: clauses that spoil them if they are in the treaty.

A land the treaty does not settle stays, in part, with whoever's troops hold it: possession counts,
but less than a signature. So nobody starts at zero, and armies on the move change the score.

## The talks

- **Letters** go to one or more envoys: words, an offer of clauses, and, if promises are on, a
  promise to sign something by a given session. Promises bind no one, but each is committed in the
  public record, so a broken one can be proved later.
- **Drafts**: each envoy may draft a few **packages** of up to three clauses (the scenario sets how many). A package passes only
  if every power it affects signs it, so a good package gives each signer something.
- **Influence**, each a switch: a **ball** (goodwill with the guests), a **spy** (a hint of another
  power's aims; spies can be caught), **gifts** (that may become scandals), calling in a **favour**
  (owed for an earlier concession), **mobilising** troops (pressure, at a cost in reputation and on
  the war clock), **marriages** between houses.

When the talks end, the drafts go on the **agenda** in order of **precedence** (rank among the
envoys; a treaty on precedence makes it rotate), mediators' compromises first, up to the agenda's
size. The rest wait for the next session.

## The signatures

For each package it must sign, an envoy chooses: **sign**, **sign if** (only if another package
passes too: the engine resolves these conditions together, as a fixpoint), **reject**, or leave it.
A package signed by every signer passes into the treaty, and its clauses' slots are closed: once
Saxony is settled, no other clause about Saxony can pass. An unsigned package may wait a session or
two, then lapses.

**Public opinion at home** limits how much an envoy may concede in one package: the lower it is, the
smaller the concession the public will accept. Every clause has a public value for each power (a
cession costs the land's value).

## The war clock

A session in which nothing passes costs every power money, opinion and exhaustion, and moves the
war clock on. Past the middle, the war resumes in the background: on an active front each region
may change hands, by chance weighted by the forces in it. When the clock is full the congress
collapses: the front moves a few more times, and each land goes to whoever holds it.

## The end

If the plenary is on, the great powers ratify or refuse the treaty; more than half must ratify, or
the congress collapses. Refusing costs reputation and a little score. A power **not at the table**
(Germany at Paris in 1919) then receives the treaty and accepts or refuses it, depending on how
much it loses; what follows a refusal is the scenario's to say.

Each envoy then reveals the salt its hand was dealt from; every browser checks the hands, and the
scores are read:

- the **base**: the weighted share of the hand's objectives the treaty achieves, out of 100;
- a **durable-peace bonus** for everyone, if no great power (at the table or not) is humiliated;
- a little for **opinion at home**; a penalty for refusing the treaty;
- after a collapse, half the base and a penalty.

## A congress among bots

The example scenario (`examples/tiny`: three kingdoms and a duchy, two provinces, a fortress and an
indemnity), played by the engine's bots at the normal level when this site was built:

<!-- sim:tiny -->
