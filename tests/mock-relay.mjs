// An in-memory stand-in for a Lilienstern realtime room (docs: REALTIME.md in Lilienstern), with
// the client interface of src/realtime.js that src/online.js uses: join, on, send, claim, setMeta,
// now, you, host, room, peers. Every event gets the room's next seq and goes to every client, its
// sender too, asynchronously and in order; a client joining late gets the kept events first.
// `relay.wire` keeps everything that went over it, to check that no secret ever travels in clear.
export class MockRelay {
  constructor() { this.rooms = new Map(); this.wire = []; this.t = 1_000_000; }
  client(name) { return new MockClient(this, name); }
}

class MockClient {
  constructor(relay, name) {
    this.relay = relay; this.name = name; this.token = `tok${name}`; this.you = 0; this.host = 0; this.room = '';
    this.peers = new Map(); this.claims = new Map(); this._on = {}; this._q = Promise.resolve(); this.connected = false;
  }
  on(n, fn) { (this._on[n] = this._on[n] || []).push(fn); return () => {}; }
  _emit(n, ...a) { for (const fn of this._on[n] || []) fn(...a); }
  now() { return this.relay.t; }
  async join(code) {
    let room = code ? this.relay.rooms.get(code) : null;
    if (code && !room) throw Object.assign(new Error('no-room'), { code: 'no-room' });
    if (!room) {
      room = { code: `R${this.relay.rooms.size + 1}`, events: [], clients: [], next: 1, host: 0, meta: {}, claims: new Map() };
      this.relay.rooms.set(room.code, room);
    }
    this.r = room; this.room = room.code; this.you = room.next++;
    if (!room.host) room.host = this.you;
    room.clients.push(this);
    for (const c of room.clients) { c.host = room.host; c.peers.set(this.you, { id: this.you, name: this.name, on: true }); this.peers.set(c.you, { id: c.you, name: c.name, on: true }); }
    this.connected = true;
    const past = [...room.events];
    for (const e of past) this._deliver(e);
    this._post(0, 'join', { name: this.name }, this.you);
    return { room: room.code, you: this.you, host: room.host };
  }
  _deliver(e) { this._q = this._q.then(() => new Promise((res) => setImmediate(() => { this._emit('event', e); res(); }))); }
  _post(from, type, data, as = from) {
    const room = this.r;
    const e = { seq: room.events.length + 1, ts: this.relay.t, from: as, type, data: JSON.parse(JSON.stringify(data)) };
    if (JSON.stringify(data).length > 2048) throw new Error(`event over 2 KB: ${type}`);
    room.events.push(e);
    this.relay.wire.push(JSON.stringify(e));
    for (const c of room.clients) c._deliver(e);
  }
  send(type, data) {
    // The server's limit: 20 events a second, 40 in a burst (a token bucket); more are refused.
    const now = Date.now();
    this.bucket = Math.min(40, (this.bucket ?? 40) + ((now - (this.last ?? now)) / 1000) * 20);
    this.last = now;
    if (this.bucket < 1) { this.relay.refused = (this.relay.refused || 0) + 1; return; }
    this.bucket -= 1;
    this._post(this.you, type, data);
  }
  setMeta(meta) { this.r.meta = meta; }
  async claim(res, data = null) {
    const room = this.r;
    if (room.claims.has(res)) return { ok: room.claims.get(res) === this.you, owner: room.claims.get(res) };
    room.claims.set(res, this.you);
    for (const c of room.clients) c.claims.set(res, this.you);
    this._post(this.you, 'claim', { res, data });
    return { ok: true, owner: this.you };
  }
  /** Settles: waits until every client has handled every event so far. */
  async idle() { let n; do { n = this.r.events.length; await Promise.all(this.r.clients.map((c) => c._q)); await new Promise((r) => setImmediate(r)); } while (n !== this.r.events.length); }
}
