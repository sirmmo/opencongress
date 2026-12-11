# Online, and secrets

A congress can be played by several people, each on their own device, in a room on
[Lilienstern](https://github.com/sirmmo/lilienstern)'s realtime server. The server relays every event
to every browser and keeps the log for late joiners; it knows nothing of congresses. Every browser
runs the same rules on the same commands and checks that it reaches the same state (a fingerprint).

A relay that sends everything to everyone means a curious player could read everything in the
browser's developer tools. So the public state is public, and the secrets are kept out of it.

## Hands: committed, then revealed

Each power draws its hand from a random **salt** of its own. At the start it publishes only a
commitment, `sha256(power, salt)`; the deal mixes every commitment in, so no one can choose a salt
after seeing the others'. At the end each power shows its salt, and every browser recomputes the
hands and checks them against the commitments.

## Letters: sealed

Each browser makes an ECDH P-256 key pair and publishes the public half. A letter's body is sealed
with AES-256-GCM for each reader. The room sees envelopes: who wrote to whom, when, and how long the
letter was. A promise's terms travel sealed; only its hash is public, so the recipient can later
prove it was broken.

## Spies: answered under commitment

A spy's target answers with a hint sealed for the spy and a commitment to it; at the reveal every
hint is checked against the hand it came from.

## What this protects, and what it does not

Protected: the hands, the words of the letters and the spies' hints, against the relay and against
other players reading the traffic.

Not protected, plainly:

- the **metadata**: who writes to whom, and when;
- the **bots' hands** from the host's browser, which runs the bots (and from the deputy who holds
  them in escrow, to take over if the host leaves);
- a **modified client** that refuses to answer a spy, or tries many salts before committing (only
  the last to commit could gain anything, and only on the deal);
- players **talking elsewhere**.

Commitments make lies visible at the end, not impossible during the game. For a friendly table that
is the right trade; it is not a protocol for real negotiations.

## The room

The realtime rooms carry small ordered events, claim seats first-come and keep the log for late
joiners. They live in memory for at most a day, so a congress spread over several days would need
a persistent store on the server. Messages are paced to stay under the server's rate limit.
