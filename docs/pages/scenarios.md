# Writing a scenario

A scenario is a folder. Everything a congress needs is in it; the engine holds no history.
[`examples/tiny/`](examples/tiny/scenario.toml) is a complete small one; Plenipotentiaries' folders
(`game/vienna/`, `game/paris/`…) are full ones. The complete reference is
[FORMAT.md](https://github.com/sirmmo/opencongress/blob/main/FORMAT.md); this page is the tour.

```
scenario.toml      the scenario (it may `include` other TOML files of the same shape)
params.toml        numbers used as $name anywhere in the TOML and the scripts
*.pax              event scripts, listed in `scripts`
i18n/<lang>.toml   texts of the events (event.<key>), one table per language
map.json           the base map, if [scenario] map names it
```

Every file is checked first against a JSON Schema ([scenario.schema.json](scenario.schema.json), for
editors too), then every cross-reference (a clause naming a region that does not exist, an event
naming an unknown toggle). Errors name the file and the line. A text is a string or a table of
languages: `name = { en = "Saxony", it = "Sassonia", de = "Sachsen" }`.

## Powers

`[[power]]`: an id, names, the envoy (and the envoys who really negotiated, for the dossier), a
colour, `major` (a great power at the table) or a lesser state (played by a bot, or by a person at
bigger tables if `playable`), rank, money, opinion, reputation, a capital, public `claims` (what the
bots guess from) and a `persona` for the language-model envoys (a manner, never a quotation).

A power with `seated = false` is **not at the table**: it has no hand, signs nothing, and receives
the treaty at the end. It accepts a net public loss up to its `tolerance`; beyond that, it refuses
with a chance that grows with the excess (`defiance`). The scenario's events `on refused` say what
follows. A great power not at the table counts for the durable peace.

## Lands and fronts

`[[region]]`: a place with its latitude and longitude, its sovereign in law, its occupier, the
forces in it, its front and its public value. `[[front]]`: two sides of powers; on an active front,
past `resume_at`, regions change hands by chance weighted by forces.

## Issues and clauses

`[[issue]]` groups clauses (the Polish question, the Rhine). `[[clause]]`: a kind, a slot (clauses of
one slot exclude each other; by default the issue), the regions it settles, who gives and who
receives, who must sign (by default from the kind: a cession needs the sovereign, the receiver and
the occupier; a principle every great power), its public value for each power, whether it is
`historical`, whether a mediator may table it as a `compromise`.

<!-- kinds -->

A congress held at two tables (Münster and Osnabrück in 1648) declares `[[venue]]`s and gives each
issue its venue: a package is negotiated at one table, and the treaty is still one.

## Objectives

`[[objective]]`: its power, kind, weight, `fixed` (always in the hand) or a `draw` weight, its
`forms` and `avoid` lists of `{ clause, share }`, a name, a hint for spies, a source key. An
objective's share is the best present form's share, times one minus the worst present avoid's share.
A **measured** objective has `measure = "peace"` (the share of great powers the treaty leaves
unhumiliated: an honest broker's aim) or `measure = "progress"` with `of = n` (clauses signed out of
n: a mediator's wish for a settlement).

## Events

Event scripts (`.pax`) run at hooks, under conditions, with chances; random events are drawn by
weight each session:

```
event napoleon
    toggle napoleon           # only while the toggle is on
    on round                  # start, round, stall, passed, end, refused
    round 6                   # in that session (or: from 4, until 8)
    weight 2                  # a random event, drawn among the eligible weighted ones
    once
    if clock atLeast 2 and slot.saxony is 0
    chance 0.5
    do message napoleon       # i18n: event.napoleon
    do opinion france add -12
    do deadline in 3
end
```

<!-- script -->

## Switches, presets, numbers

Every feature is a toggle; a scenario may add its own (an event, an issue) and presets set them
together with a bot level, a number of sessions and a speed. The engine's own toggles:

<!-- toggles -->

The numbers of the rules and their defaults, any of which a scenario may set:

<!-- defaults -->

## The map

`map.json` holds SVG path data in map units on an equirectangular projection: land, lakes, rivers
and, optionally, the states of the time. Plenipotentiaries builds its maps from
[Natural Earth](https://www.naturalearthdata.com/) (public domain) and
[OpenHistoricalMap](https://www.openhistoricalmap.org/) (CC0) with the Python scripts in its
`tools/maps/`.

## Checking

```sh
node tools/check.mjs path/to/scenario         # loads it: schema, references, scripts
node tools/simulate.mjs path/to/scenario 20   # bot congresses at each level: collapses, scores
```
