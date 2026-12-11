# Bots and envoys

## The bots

Every power without a person is played by a rule-based bot. Bots know only what a player in their
seat would know: their own hand, the public record, the letters they received and what their spies
found. Three levels (easy, normal, hard) change how much they ask for, how long they hold out, how
well they guess, and how often they misjudge.

- **Valuing a package.** A bot asks what the package does for its own instructions, what it costs
  at home, and whether it helps the power that seems to be winning.
- **Signing.** It signs a package that is clearly worth it. The margin it wants is high while there is
  time and falls as the war clock nears the end: at the brink, a modest gain is enough.
- **Trading.** A package that is merely harmless is signed on condition that something the bot wants
  passes too, or left to wait. A package that hurts its aims is rejected, and a person is told why
  (or what the bot would need added).
- **Guessing.** Bots guess the others' aims from their public claims, from how they sign, and from
  intelligence. They draft packages that pair what they want with what a signer seems to want
  (log-rolling), and they work against a power visibly ahead.
- **Misjudging.** At the harder levels a bot sometimes overplays its hand at the brink, so a
  congress can collapse into war even among bots.

A scenario may tune the levels (`[[bot]]`: how much a bot accepts, its patience, bluff, insight,
how many proposals it makes, how it spends).

## Envoys who write

Optionally, a language model writes a bot's letters in character. It is given the decision the bot
has already taken (sign, refuse, what it offers, what it wants added), the power's manner from the
scenario's `persona`, and the letter it is answering. It writes words only:

- it cannot sign, reject or propose anything; the rule bot did that;
- it cannot invent clauses: offers are lists of clause ids, checked against the scenario;
- its promises bind nothing: only the rule bot's commands change the state;
- it is told not to quote real people; its letters are shown as game text.

It runs through the player's own OpenRouter key (the browser talks to OpenRouter directly; the key
stays in the browser) or through a relay that holds a key and builds the prompt itself from its own
copy of the scenario, so a client cannot make it say anything else. It is off unless the player
turns it on, and the game is complete without it.
