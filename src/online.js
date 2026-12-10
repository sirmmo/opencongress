// An online congress on the Lilienstern realtime server (`/rt`, src/realtime.js): every browser
// runs the same rules on the room's ordered events, and the secrets stay with their owners.
//
// Why the realtime rooms and not the lockstep rooms (`/ws`): the lockstep server keeps a whitelist
// of command shapes for its games (adding a game means changing the server), while the realtime
// rooms carry any small JSON event, in one order, to everyone, with first-come claims for seats.
// The congress needs exactly that, and no server change. (The realtime rooms live in memory for at
// most 24 hours: a congress over days would need the lockstep server's store.)
//
// What travels (each an ordered event, at most 2 KB):
//   key   {pub}                     a browser's public key (ECDH P-256), once per peer
//   begin {setup}                   the host starts the congress: scenario, seed, preset, toggles,
//                                   seats (claimed seats are people, the rest bots)
//   cmds  {cs}                      several commands in order (the server allows 20 events a second,
//                                   40 in a burst: everything goes out through a paced queue that
//                                   packs consecutive commands into one event)
//   cmd   {c}                       a public command of the rules (src/congress.js); a person may
//                                   only command the power whose seat they claimed (`seat:<power>`),
//                                   the host commands the bots; `advance` is anyone's
//   env   {ref, to, from, iv, ct}   a letter's (or a hint's) body, sealed for the power `to`
//   escrow {to, iv, ct}             the host's bots' salts, sealed for its deputy (who takes the bots
//                                   over if the host leaves)
//
// The threat model, plainly: the relay and every browser see every event. They see who wrote to
// whom, when and how long, what is tabled and signed; not what a letter says, nor a power's hand
// (only a SHA-256 commitment to its salt, shown at the end and checked, with every hint given and
// every promise denounced). A curious player with the browser's tools sees only their own secrets.
// What this does not stop: the host's browser runs the bots, so the host (and the deputy) could read
// the bots' hands; a modified client could refuse to answer a spy, or draw its hand again and again
// by trying salts before committing (the deal mixes in every commitment, so only the last to
// commit could try); and players can always talk elsewhere. Commitments make any lie about a hand
// or a hint visible at the end, not impossible.
import { createCongress, apply, commitOf, handFor, hintFor, hintHash, promiseHash, waitingFor } from './congress.js';
import { decide } from './bots.js';
import { makeKeys, keysFromJwk, sharedKey, seal, unseal } from './seal.js';
import { randomSalt } from './local.js';
import { fingerprint } from './fingerprint.js';

export const SERVER = 'wss://lilienstern.fantasymaps.org/rt';
export const ROOM_VERSION = 1;
const ref = () => randomSalt().slice(0, 12);

export class OnlineCongress {
  /**
   * @param {object} G the scenario
   * @param {object} rt a Realtime (src/realtime.js) or anything with its interface, not yet in a room
   * @param {object} opts store ({ get(k), set(k, v) } for this browser's secrets; default memory),
   *   game (the room's game id), onChange(), onLetter(letter, power), onIntel(hint), onError(e)
   */
  constructor(G, rt, opts = {}) {
    this.G = G;
    this.rt = rt;
    this.opts = opts;
    const mem = new Map();
    this.store = opts.store || { get: (k) => mem.get(k), set: (k, v) => mem.set(k, v) };
    this.S = null;
    this.setup = null;
    this.keys = new Map();          // peer id -> public key
    this.seatOwner = {};            // power -> peer id
    this.streamHost = 0;
    this.me = null;                 // { priv, pub, jwk }
    this.priv = {};                 // power -> { salt, hand, inbox, intel, promised, received } (mine and the bots I run)
    this.botSalts = null;           // the bots' salts, when I run them (or hold them in escrow)
    this.refs = new Map();          // letter ref -> mail n
    this.waitingEnv = [];
    this.sent = new Set();          // `${what}:${phaseNo}:${power}` already sent
    this.log = [];
    this.q = Promise.resolve();
    this.outbox = [];             // [type, data]: sent in order, paced (see pump)
    this.pumping = null;
    rt.on('event', (e) => { this.q = this.q.then(() => this._event(e)).catch((err) => opts.onError?.(err)); });
  }

  get you() { return this.rt.you; }
  get isHost() { return this.rt.host === this.rt.you; }
  key(k) { return `oc:${this.rt.room}:${this.rt.token || 'me'}:${k}`; }

  /** Opens a room; returns its code. */
  async host(meta = {}) {
    const w = await this.rt.join('');
    await this._keys();
    this.rt.setMeta?.({ v: ROOM_VERSION, scenario: this.G.scenario.id, ...meta });
    return w.room;
  }

  /** Joins a room by its code; returns the welcome. */
  async join(code) {
    const w = await this.rt.join(code);
    await this._keys();
    return w;
  }

  async _keys() {
    const saved = this.store.get(this.key('jwk'));
    this.me = saved ? await keysFromJwk(JSON.parse(saved)) : await makeKeys();
    if (!saved) this.store.set(this.key('jwk'), JSON.stringify(this.me.jwk));
    this.post('key', { pub: this.me.pub });
  }

  /** Claims a power's seat (first come wins). */
  async sit(power) {
    const r = await this.rt.claim(`seat:${power}`);
    return r.ok;
  }

  /** The power this browser plays, if any. */
  get power() { return Object.keys(this.seatOwner).find((p) => this.seatOwner[p] === this.rt.you) || null; }

  /** The host starts the congress with the seats claimed so far (the others are bots). */
  begin(setup) {
    const seats = {};
    for (const p of this.G.players) seats[p] = this.seatOwner[p] ? 'human' : 'bot';
    this.post('begin', { setup: { ...setup, seats } });
  }

  /** Sends a public command for my power (or, as host, a bot's). */
  command(c) { this.post('cmd', c); }

  /** Queues an event; the pump sends them in order, at most `rate` a second, packing commands. */
  post(type, data) {
    this.outbox.push([type, data]);
    if (!this.pumping) this.pumping = setTimeout(() => this.pump(), 0);
  }
  pump() {
    this.pumping = null;
    if (!this.outbox.length) return;
    const [type, data] = this.outbox.shift();
    if (type === 'cmd') {
      const cs = [data];
      let size = JSON.stringify(data).length;
      while (this.outbox.length && this.outbox[0][0] === 'cmd') {
        const n = JSON.stringify(this.outbox[0][1]).length;
        if (size + n > 1600) break;
        cs.push(this.outbox.shift()[1]);
        size += n;
      }
      if (cs.length === 1) this.rt.send('cmd', { c: cs[0] }); else this.rt.send('cmds', { cs });
    } else this.rt.send(type, data);
    if (this.outbox.length) this.pumping = setTimeout(() => this.pump(), this.opts.pace ?? 70);
  }

  /** Writes a letter from `p` (mine, or a bot's as host): the envelope in public, the body sealed for each reader. */
  async letter(p, to, kind, body = {}) {
    const r = ref();
    const b = { ...body };
    let promise;
    if (b.promise && this.S.toggles.promises && to.length === 1) {
      const salt = randomSalt();
      const terms = { ...b.promise, due: b.promise.due ?? this.S.round + 1 };
      b.promise = terms;
      b.promiseSalt = salt;
      promise = { hash: promiseHash(terms, salt), due: terms.due };
      this.priv[p]?.promised.push({ ref: r, to: to[0], terms, salt });
    } else delete b.promise;
    const text = JSON.stringify(b);
    this.command({ t: 'msg', p, to, kind, size: text.length, ref: r, promise });
    for (const q of to) {
      const holder = this.holderOf(q);
      const pub = this.keys.get(holder);
      if (!pub) continue;
      const env = await seal(await sharedKey(this.me.priv, pub), b, `${r}|${q}`);
      this.post('env', { ref: r, to: q, from: p, ...env });
    }
  }

  /** The peer that reads a power's letters: its seat's holder, or the host for a bot. */
  holderOf(q) {
    if (this.S && this.S.seats[q] === 'human') return this.seatOwner[q] || 0;
    return this.streamHost || this.rt.host;
  }

  view(p = this.power) { return { S: this.S, me: this.priv[p] || null, power: p }; }
  fingerprint() { return this.S ? fingerprint(this.S) : ''; }

  // -------------------------------------------------------------------------------------------

  async _event(e) {
    const d = e.data || {};
    switch (e.type) {
      case 'join': if (!this.streamHost) this.streamHost = e.from; break;
      case 'host': this.streamHost = d.id; if (d.id === this.rt.you) await this._takeBots(); break;
      case 'claim': {
        const m = /^seat:(.+)$/.exec(d.res || '');
        if (m && this.G.powers[m[1]] && !this.seatOwner[m[1]]) this.seatOwner[m[1]] = e.from;
        break;
      }
      case 'release': {
        const m = /^seat:(.+)$/.exec(d.res || '');
        if (m && this.seatOwner[m[1]] === d.owner) delete this.seatOwner[m[1]];
        break;
      }
      case 'key': if (typeof d.pub === 'string' && !this.keys.has(e.from)) this.keys.set(e.from, d.pub); break;
      case 'begin': {
        if (this.S || e.from !== this.streamHost || !d.setup) break;
        this.setup = d.setup;
        this.S = createCongress(this.G, d.setup);
        for (const p of this.G.order) if (this.S.seats[p] === 'human' && this.seatOwner[p] === this.rt.you) this.priv[p] = this._side(p);
        if (e.from === this.rt.you) this._loadBots(true);
        break;
      }
      case 'cmd': case 'cmds': {
        if (!this.S) break;
        const cs = e.type === 'cmd' ? [d.c] : Array.isArray(d.cs) ? d.cs.slice(0, 60) : [];
        for (const c of cs) await this._apply(c, e);
        break;
      }
      case 'env': {
        if (!this.S) break;
        this.waitingEnv.push({ ...d, peer: e.from });
        await this._flushEnv();
        break;
      }
      case 'escrow': {
        if (d.to !== this.rt.you) break;
        const pub = this.keys.get(e.from);
        if (!pub) break;
        const v = await unseal(await sharedKey(this.me.priv, pub, 'opencongress-escrow'), d, `escrow|${d.to}`);
        if (v && v.bots) { this.botSalts = v.bots; this.store.set(this.key('bots'), JSON.stringify(v.bots)); }
        break;
      }
      default: break;
    }
    if (!this.waitingEnv.length || e.type !== 'env') await this._react();
    this.opts.onChange?.();
  }

  async _apply(c, e) {
    if (!c || typeof c !== 'object') return;
    const p = c.p;
    const allowed = c.t === 'advance' || (this.S.seats[p] === 'human' ? this.seatOwner[p] === e.from : e.from === this.streamHost);
    if (!allowed) return;
    const r = apply(this.G, this.S, { ...c, ts: e.ts });
    if (!r.ok) return;
    this.log.push({ ...c, ts: e.ts });
    if (c.t === 'msg' && c.ref) { this.refs.set(c.ref, r.n); await this._flushEnv(); }
    if (this.S.deal) for (const [p2, side] of Object.entries(this.priv)) if (!side.hand && side.salt) side.hand = handFor(this.G, this.S, p2, side.salt);
  }

  _side(p) {
    let salt = this.store.get(this.key(`salt:${p}`));
    if (!salt) { salt = randomSalt(); this.store.set(this.key(`salt:${p}`), salt); }
    return { salt, hand: null, inbox: [], intel: [], promised: [], received: [], sent: [] };
  }

  _loadBots(create) {
    const saved = this.store.get(this.key('bots'));
    let bots = saved ? JSON.parse(saved) : this.botSalts;
    if (!bots && create) {
      bots = {};
      for (const p of this.G.order) if (this.S.seats[p] === 'bot') bots[p] = randomSalt();
      this.store.set(this.key('bots'), JSON.stringify(bots));
    }
    if (!bots) return;
    this.botSalts = bots;
    for (const [p, salt] of Object.entries(bots)) if (!this.priv[p]) this.priv[p] = { salt, hand: null, inbox: [], intel: [], promised: [], received: [], sent: [] };
  }

  async _takeBots() {
    if (!this.S) return;
    this._loadBots(false);
    if (this.S.deal) for (const [p, side] of Object.entries(this.priv)) if (!side.hand) side.hand = handFor(this.G, this.S, p, side.salt);
  }

  async _flushEnv() {
    const keep = [];
    for (const d of this.waitingEnv) {
      const isLetter = !String(d.ref).startsWith('i');
      const n = isLetter ? this.refs.get(d.ref) : Number(String(d.ref).slice(1));
      if (n === undefined) { keep.push(d); continue; }
      const side = this.priv[d.to];
      if (!side) continue;                 // not for me: it stays sealed
      const pub = this.keys.get(d.peer);
      if (!pub) continue;
      const body = await unseal(await sharedKey(this.me.priv, pub), d, `${d.ref}|${d.to}`);
      if (!body) continue;
      if (isLetter) {
        const m = this.S.mail[n];
        if (!m || m.from !== d.from) continue;
        const letter = { n, from: m.from, to: m.to, kind: m.kind, round: m.round, body, promise: m.promise ?? null };
        side.inbox.push(letter);
        if (body.promise && m.promise !== undefined) side.received.push({ n: m.promise, from: m.from, terms: body.promise, salt: body.promiseSalt });
        this.opts.onLetter?.(letter, d.to);
      } else {
        side.intel.push(body);
        this.opts.onIntel?.(body, d.to);
      }
    }
    this.waitingEnv = keep;
  }

  _once(what, p) {
    const k = `${what}:${this.S.phaseNo}:${p}`;
    if (this.sent.has(k)) return false;
    this.sent.add(k);
    return true;
  }

  /** What this browser does after each event: commit, answer spies, run its bots, reveal, keep time. */
  async _react() {
    const S = this.S;
    if (!S || S.phase === 'over') return;
    const mine = Object.keys(this.priv);
    for (const p of mine) {
      const side = this.priv[p];
      if (S.phase === 'commit' && !S.powers[p].commit && this._once('commit', p)) this.command({ t: 'commit', p, hash: commitOf(p, side.salt) });
      if (S.phase === 'reveal' && !S.powers[p].salt && this._once('reveal', p)) this.command({ t: 'reveal', p, salt: side.salt });
      if (!side.hand) continue;
      for (const it of S.intel) {
        if (it.target !== p || it.hash || this.sent.has(`intel:${it.n}`)) continue;
        this.sent.add(`intel:${it.n}`);
        const core = hintFor(this.G, S, p, side.hand, side.salt, it.n);
        const hint = { ...core, round: it.round, via: it.kind };
        this.command({ t: 'intel', p, n: it.n, hash: hintHash(core, side.salt) });
        const pub = this.keys.get(this.holderOf(it.by));
        if (pub) this.post('env', { ref: `i${it.n}`, to: it.by, from: p, ...(await seal(await sharedKey(this.me.priv, pub), hint, `i${it.n}|${it.by}`)) });
      }
    }
    if (this.isHost) {
      // Escrow the bots' salts with the deputy (the longest-present other person), once each.
      const deputy = [...(this.rt.peers?.values?.() || [])].filter((x) => x.id !== this.rt.you && x.on !== false).sort((a, b) => a.id - b.id)[0];
      if (this.botSalts && deputy && this.keys.get(deputy.id) && !this.sent.has(`escrow:${deputy.id}`)) {
        this.sent.add(`escrow:${deputy.id}`);
        const env = await seal(await sharedKey(this.me.priv, this.keys.get(deputy.id), 'opencongress-escrow'), { bots: this.botSalts }, `escrow|${deputy.id}`);
        this.post('escrow', { to: deputy.id, ...env });
      }
      if (['talks', 'sign', 'plenary'].includes(S.phase)) {
        for (const p of waitingFor(this.G, S)) {
          if (S.seats[p] !== 'bot' || !this.priv[p]?.hand || !this._once('bot', p)) continue;
          const side = this.priv[p];
          const { cmds, letters } = decide(this.G, S, { p, hand: side.hand, intel: side.intel, inbox: side.inbox, promised: side.promised, received: side.received });
          for (const c of cmds) this.command(c);
          for (const l of letters) {
            // A model may write the letter's words (never its terms): see src/envoy.js.
            if (this.opts.voice && S.toggles.llm && S.seats[l.to[0]] === 'human') {
              const text = await this.opts.voice(S, { from: p, to: l.to[0], kind: l.kind, body: l.body, lang: this.opts.lang || this.G.language }).catch(() => null);
              if (text) l.body = { ...l.body, text, voiced: true };
            }
            await this.letter(p, l.to, l.kind, l.body);
          }
          if (S.phase !== 'plenary') this.command({ t: 'done', p });
        }
      }
    }
    // The clock: when a phase's time is up, the host says so (anyone, a little later).
    if (S.ends && this.rt.now && this.rt.now() >= S.ends + (this.isHost ? 0 : 3000) && this._once('advance', 'all')) this.command({ t: 'advance', phase: S.phaseNo });
  }

  /** Called now and then by the page (e.g. every second) so the timers run without events. */
  tick() { this.q = this.q.then(() => this._react()); return this.q; }
}
