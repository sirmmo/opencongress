// A congress on one device: solo against bots, the hot seat (people pass the device; the page
// shows each only their own view, behind a privacy screen), and the simulator and the tests. It
// holds the public state (src/congress.js) and, apart, each power's private side: its salt and
// hand, the letters it received (their words), the hints its spies brought, the promises it made
// and received. `view(p)` is everything power p may see; nothing in the public state or in another
// power's view ever holds p's hand or p's letters.
//
// Online, src/online.js plays the same part with the private sides spread over the browsers and
// the letters sealed (src/seal.js); the rules and the bots are the same.
import { createCongress, apply, commitOf, handFor, hintFor, hintHash, promiseHash, waitingFor } from './congress.js';
import { decide } from './bots.js';
import { sha256 } from './sha256.js';
import { fingerprint } from './fingerprint.js';

/** A random salt (128 bits, hex) from the platform's cryptographic generator. */
export function randomSalt() {
  const b = new Uint8Array(16);
  globalThis.crypto.getRandomValues(b);
  return Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
}

export class LocalCongress {
  /**
   * @param {object} G a loaded scenario
   * @param {object} setup see createCongress (seed, preset, toggles, difficulty, rounds, seats...)
   * @param {object} opts salts: 'seeded' (from the seed: replays; the default) or 'random';
   *   clock: () => ms (for timers; default 0, so a replay is exact); onLetter(letter, to)
   */
  constructor(G, setup = {}, opts = {}) {
    this.G = G;
    this.setup = setup;
    this.opts = opts;
    this.S = createCongress(G, setup);
    this.log = [];
    this.priv = {};
    for (const p of G.order) this.priv[p] = { salt: null, hand: null, inbox: [], intel: [], promised: [], received: [], sent: [] };
    this.salt = 0;
  }

  now() { return this.opts.clock ? this.opts.clock() : 0; }

  /** Applies a command, keeping it in the log when it counts. */
  do(cmd) {
    const c = { ...cmd, ts: cmd.ts ?? this.now() };
    const r = apply(this.G, this.S, c);
    if (r.ok) {
      this.log.push(c);
      if (!this.answering && this.S.intel.some((it) => !it.hash)) this.answerIntel();
    }
    return r;
  }

  /** Every power commits to its salt; the hands are dealt once all have. */
  start() {
    for (const p of this.G.order) {
      const salt = this.opts.salts === 'random' ? randomSalt() : sha256(`local:${this.S.seed}:${p}`);
      this.priv[p].salt = salt;
      this.do({ t: 'commit', p, hash: commitOf(p, salt) });
    }
    for (const p of this.G.order) this.priv[p].hand = handFor(this.G, this.S, p, this.priv[p].salt);
    this.answerIntel();
    return this;
  }

  /**
   * Sends a letter from p: its envelope goes into the public record, its body (text, offer,
   * promise...) only to the readers. A promise in the body ({ k, clauses | pkg, due }) is
   * committed by hash in the record, so the reader can later prove it was made.
   */
  letter(p, to, kind, body = {}) {
    const b = { ...body };
    let promise = null;
    if (b.promise && this.S.toggles.promises && to.length === 1) {
      const salt = this.opts.salts === 'random' ? randomSalt() : sha256(`promise:${this.S.seed}:${p}:${this.salt++}`);
      promise = { terms: { ...b.promise, due: b.promise.due ?? this.S.round + 1 }, salt };
      b.promise = promise.terms;
      b.promiseSalt = salt;
    } else delete b.promise;
    const r = this.do({ t: 'msg', p, to, kind, size: JSON.stringify(b).length, promise: promise ? { hash: promiseHash(promise.terms, promise.salt), due: promise.terms.due } : undefined });
    if (!r.ok) return r;
    const m = this.S.mail[r.n];
    const letter = { n: r.n, from: p, to: m.to, kind, round: this.S.round, body: b, promise: m.promise ?? null };
    this.priv[p].sent.push(letter);
    if (promise) this.priv[p].promised.push({ n: m.promise, to: m.to[0], terms: promise.terms, salt: promise.salt });
    for (const q of m.to) {
      this.priv[q].inbox.push({ ...letter, body: { ...b } });
      if (promise) this.priv[q].received.push({ n: m.promise, from: p, terms: promise.terms, salt: promise.salt });
      this.opts.onLetter?.(letter, q);
    }
    return r;
  }

  /** Answers every spy and intercepted letter: the target's side computes the hint and commits to it. */
  answerIntel() {
    this.answering = true;
    for (const it of this.S.intel) {
      if (it.hash) continue;
      const t = this.priv[it.target];
      if (!t.hand) continue;
      const hint = hintFor(this.G, this.S, it.target, t.hand, t.salt, it.n);
      this.do({ t: 'intel', p: it.target, n: it.n, hash: hintHash(hint, t.salt) });
      this.priv[it.by].intel.push({ ...hint, round: it.round, via: it.kind });
    }
    this.answering = false;
  }

  /** A bot's private context. */
  ctx(p) {
    const me = this.priv[p];
    return { p, hand: me.hand, level: this.setup.levels?.[p], intel: me.intel, inbox: me.inbox, promised: me.promised, received: me.received };
  }

  /** The bots act in the current phase (all of them, or `only`), then say they are done. */
  botsAct(only = null) {
    const S = this.S;
    const who = (only || this.G.order).filter((p) => S.seats[p] === 'bot' && waitingFor(this.G, S).includes(p));
    if (S.phase === 'reveal') { this.revealAll(); return; }
    const phase = S.phaseNo;
    for (const p of who) {
      if (S.phaseNo !== phase) return;
      const { cmds, letters } = decide(this.G, S, this.ctx(p));
      for (const c of cmds) this.do(c);
      for (const l of letters) this.letter(p, l.to, l.kind, l.body);
      this.answerIntel();
      if (S.phase === 'talks' || S.phase === 'sign') this.do({ t: 'done', p });
    }
    this.answerIntel();
  }

  /** Everyone shows their salt (in the reveal phase). */
  revealAll() {
    for (const p of this.G.order) if (!this.S.powers[p].salt) this.do({ t: 'reveal', p, salt: this.priv[p].salt });
  }

  /** Runs bots until a human must act or the congress is over (humans done count as waiting). */
  run(limit = 1000) {
    for (let i = 0; i < limit && this.S.phase !== 'over'; i++) {
      const before = `${this.S.phaseNo}:${this.log.length}`;
      this.botsAct();
      if (this.S.phase === 'reveal') this.revealAll();
      if (`${this.S.phaseNo}:${this.log.length}` === before) break;
    }
    return this;
  }

  /** What power p may see: the public state and its own private side. */
  view(p) {
    return { S: this.S, me: this.priv[p], power: p };
  }

  fingerprint() { return fingerprint(this.S); }
}

/** A whole congress with bots in every seat, for the simulator and the tests. */
export function simulate(G, setup = {}) {
  const seats = Object.fromEntries(G.players.map((p) => [p, 'bot']));
  const c = new LocalCongress(G, { ...setup, seats }).start();
  c.run(5000);
  return c;
}

/** Replays a command log on a fresh congress (the same setup): the same fingerprint, or a mismatch. */
export function replay(G, setup, log) {
  const c = new LocalCongress(G, setup);
  for (const cmd of log) apply(G, c.S, cmd);
  return c;
}
