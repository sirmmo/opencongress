# The scenario format

A scenario is a folder. Everything a congress needs is in it; the engine holds no history.
`examples/tiny/` is a complete small one; Plenipotentiaries' `game/vienna/` and `game/lodi/` are full ones.

```
scenario.toml      the scenario (it may `include` other TOML files of the same shape)
params.toml        numbers used as $name anywhere in the TOML and the scripts
*.pax              event scripts, listed in `scripts`
i18n/<lang>.toml   texts of the events (event.<key>), one table per language
map.json           the base map, if [scenario] map names it
```

Errors name the file and the line: first the JSON Schema (`schema/scenario.schema.json`), then every
reference (a clause naming a region that does not exist, an event naming an unknown toggle…).
A text is a string or a table of languages: `name = { en = "Saxony", it = "Sassonia" }`.

## [scenario]

`id`, `name`, `dates`, `intro`, `year`, `map` (file), `style` (for the game's look), `language`,
`languages`, `rounds` (sessions), `calendar` (a label per session), `seats_max`.

## [war], [score], [hand], [agenda], [opinion], [reputation]

| | keys (defaults) |
|---|---|
| `[war]` | `resume_at` 2 (the front starts to move), `collapse_at` 8, `speed` 1, `stall_money` 2, `stall_opinion` 3, `stall_exhaustion` 1, `shift` 0.25 (chance scale of a front shift), `final_rounds` 3 (shifts after a collapse), `upkeep` 0.25 (money per unit of forces in a stalled session), `progress` 1 (packages a session must pass to count as progress) |
| `[score]` | `durable_bonus` 5, `humiliation` 6 (net public loss that humiliates), `opinion_bonus` 5, `collapse_penalty` 15, `collapse_share` 0.5, `status_quo` 0.5 (an open land question counts for its occupier at this share), `par` 50, `refuse_penalty` 5 |
| `[hand]` | `draw` 3 (objectives drawn besides the fixed ones) |
| `[agenda]` | `per_round` 6 (packages tabled a session), `per_power` 2 (drafts a power may make), `max_clauses` 3, `lapse` 2 (sessions a package waits), `events_per_round` 1 (weighted events drawn) |
| `[opinion]` | `per_point` 2 (opinion per point of public value), `floor` 10, `step` 8 (an envoy may concede `(opinion − floor) / step` in one package), `ball` 1 |
| `[reputation]` | `start` 60, `broken` 15, `false_accusation` 5, `ingratitude` 4, `refuse_treaty` 8 |

## [[power]]

`id`, `name`, `adjective`, `envoy`, `envoys` (who negotiated, for the dossier), `title`, `colour`
(`#rrggbb`), `major` (true: a great power at the table; false: a lesser state, a bot), `playable`
(a lesser state people may play at bigger tables), `rank` (precedence), `money`, `opinion`,
`reputation`, `capital` (a region), `claims` (clauses it says in public it wants: what the bots
guess from), `persona` (manner, for the language-model envoys; no quotations), `draw`, `note`, `source`.

A power with `seated = false` is not at the table (Germany at Paris in 1919): it has no hand, signs
nothing (it is dropped from every clause's signers) and plays no part in the sessions. When the
sessions end (after the plenary, if there is one) it receives the treaty: it accepts a net public
loss up to `tolerance` (default twice `score.humiliation`); beyond it, it refuses with chance
`min(1, excess / tolerance) × defiance` (`defiance` 0–1, default 1). The log says `received` or
`received-refused`, `var.refused.<power>` is 1 on a refusal, and the scenario's events `on refused`
decide what follows (a blockade, an occupation, a collapse). A great power not at the table
(`major = true`) counts for a durable peace: humiliating it spoils the bonus for everyone.

## [[region]] and [[front]]

Region: `id`, `name`, `lat`, `lon`, `sovereign` (the power it belongs to in law), `occupier` (who
holds it), `forces` (`{ power = n }`), `front`, `value` (public weight of a cession; 0 for a
capital or a landmark), `label` (n, s, e, w…), `note`, `source`.

Front: `id`, `name`, `sides` (two lists of powers), `active`. On an active front, in a session past
`resume_at`, each region may change hands with chance `shift × enemy / (own + enemy)` forces.

## [[issue]] and [[clause]]

Issue: `id`, `name`, `about`, `source`, `regions`, `toggle`, `order`.

Clause: `id`, `issue`, `kind`, `slot` (clauses sharing a slot exclude each other; default: the
issue), `region` and `regions` (a territorial clause settles them), `from`, `to`, `part` (0–1),
`amount`, `by` and `of` (guarantee, recognise), `powers` (marriage), `signers` (who must sign; the
default depends on the kind: a cession needs the sovereign, the receiver and the occupier; a principle
every great power), `also` (more signers), `public` (`{ power = value }` how it looks at home; left
out, a cession counts the region's value), `historical`, `compromise` (mediators table these),
`short`, `text`, `toggle`, `source`.

Kinds: `cede`, `keep`, `restore` (territorial: they assign their regions to `to`), `indemnity`,
`guarantee`, `recognise`, `marry` (needs the marriages toggle; brings the houses closer), `demilitarise`,
`trade`, `principle`, `precedence` (once in the treaty, precedence rotates), `neutral`, `league`, `title`.

## [[objective]]

`id`, `power`, `kind` (territory, fortress, indemnity, dynasty, guarantee, principle, trade,
prestige, security, marriage), `weight`, `fixed` (always in the hand) or `draw` (weight in the
draw), `forms` (`[{ clause, share }]`: the best present form counts), `avoid` (`[{ clause, share }]`:
the worst present one spoils that share), `name`, `hint`, `issue`, `source`.

A measured objective has `measure` instead of forms: `peace` is the share of great powers (at the
table or not) the treaty does not humiliate (an honest broker's aim); `progress` with `of = n` is the
clauses signed out of n (a mediator's wish for a settlement). Avoid clauses still spoil it.

An objective's share is `max(form shares present) × (1 − max(avoid shares present))`; with no
forms, it starts at 1. A power's score is the weighted share of its hand × 100, plus the bonuses.

## [[venue]]

`id`, `name`, `about`, `source`. A congress held at two tables (Münster and Osnabrück): an issue
names its `venue`, and a package may not mix clauses of two venues (issues without one go with any).
The treaty is still one: what passed at either table is in it.

## [[action]], [[mediator]], [[toggle]], [[preset]], [[bot]], [[history]]

- Action (influence): `id` one of ball, spy, bribe, favour, mobilise, letters, with `cost`, `chance`
  (of a spy caught or a gift found out), `reputation`, `opinion`, `goodwill`, `guests`, `forces`,
  `clock`, `amounts`, `per_round`, `bonus` (`{ power = n }` extra intercepted letters).
- Mediator: `id`, `name`, `power`, `toggle`, `every` (sessions), `about`, `source`. A mediator tables
  the most fought-over `compromise` clause still open.
- Toggle: `id`, `default`, `group`, `needs`, `name`, `about`. The engine's own toggles: favours,
  bribes, marriages, spies, letters, opinion, balls, precedence, mediators, threats, durable,
  home_opinion, war_clock, front, events, plenary, package_deals, open_aims, hints, promises, llm, timers,
  guide (the rules ignore it: it tells a game's interface to show new players what to do next).
- Preset: `id`, `name`, `about`, `toggles`, `difficulty`, `rounds`, `speed`, `timer`.
- Bot level (overrides the defaults easy, normal, hard): `accept`, `patience`, `bluff`, `renege`,
  `insight`, `proposals`, `spend`, `logroll`, `noise`, `help`.
- History: `power`, `text`, `clauses` (what really happened, for the debrief), `source`.

## Event scripts (.pax)

```
event napoleon
    toggle napoleon           # only while the toggle is on
    on round                  # start, round, stall, passed, end, refused
    round 6                   # in that session (or: from 4, until 8)
    weight 2                  # a random event, drawn among the eligible weighted ones
    once
    after murat-war
    if clock atLeast 2 and slot.saxony is 0
    chance 0.5
    do message napoleon       # i18n: event.napoleon
    do opinion france add -12
    do deadline in 3
end
```

Quantities (`var.refused.<power>` after a power not at the table answered): `round`, `rounds`, `clock`, `stalled`, `passed`, `treaty.count`, `treaty.has.<clause>`,
`slot.<slot>`, `opinion|money|exhaustion|reputation.<power>`, `occupier.<region>`, `var.<name>`,
`toggle.<id>`, `fired.<event>`. Comparisons: `is`, `isNot`, `atLeast`, `atMost`, `greater`, `less`.

Hooks: `start`, `round`, `stall`, `passed`, `end`, and `refused` (a power not at the table refused
the treaty).

Effects: `message <key> [args]`, `opinion|money|exhaustion|reputation <power|all|majors> add N`,
`clock add N`, `front <id> on|off`, `occupy <region> <power>`, `forces <region> <power> add N`,
`deadline in N`, `rounds add N`, `var <name> set|add N`, `affinity <a> <b> add N`,
`table <clause>…` (puts a package on the agenda), `collapse`.

## map.json

`{ projection: { type: "equirect", lonMin, latMax, lat0, k, width, height }, land, lakes, rivers: [{ name, d }], states: [{ name, name_en, d, ohm_relation, start_date, end_date }], fillRule, credits }`:
SVG path data in map units, x = (lon − lonMin) · cos(lat0) · k, y = (latMax − lat) · k.

## Commands

The public commands (`apply(G, S, cmd)`), each `{ t, p, … }`: `commit`, `msg`, `say`, `propose`,
`withdraw`, `act`, `intel`, `sign`, `reject`, `denounce`, `done`, `advance`, `ratify`, `reveal`,
`seat`. A refused command changes nothing and says why (`{ ok: false, why }`).
