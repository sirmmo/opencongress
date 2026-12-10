// OpenCongress's event scripts (`.pax`), in the family of Lilienstern's .lil, OpenSignalbox's .sbx
// and OpenRogue's .rog: blocks from `event <name>` to `end`, one statement per line, `#` comments.
//
//   event napoleon-returns
//       toggle napoleon            # only while this toggle is on
//       on round                   # a hook: start, round (each session's start), stall (a session
//                                  #   that passed nothing), passed (one that passed something), end
//       round 6                    # only in that session (or: from 4, until 8)
//       weight 2                   # a random event: each session, up to agenda.events_per_round
//                                  #   of the eligible weighted events are drawn, by weight
//       once                       # at most once a congress
//       after other-event          # only once that event has fired
//       if clock atLeast 2 and treaty.count atMost 6
//       chance 0.5                 # a seeded draw, when the conditions before it hold
//       do message napoleon-landed # effects, in order
//   end
//
// Quantities: round, rounds, clock, stalled, passed, treaty.count, treaty.has.<clause>,
// slot.<slot> (1 when settled), opinion.<power>, money.<power>, exhaustion.<power>,
// reputation.<power>, occupier.<region> (a power id), var.<name>, toggle.<id>, fired.<event>.
// Comparisons: is, isNot, atLeast, atMost, greater, less.
//
// Effects: message <key> [args], opinion|money|exhaustion|reputation <power|all|majors> add N,
// clock add N, front <id> on|off, occupy <region> <power>, forces <region> <power> add N,
// deadline in N (the congress must end within N more sessions), rounds add N,
// var <name> set|add N, affinity <power> <power> add N, table <clause> [<clause>...] (a package put
// on the agenda by the event), collapse.

export class ScriptError extends Error {}
export const HOOKS = ['start', 'round', 'stall', 'passed', 'end', 'refused'];
export const CMPS = ['is', 'isNot', 'atLeast', 'atMost', 'greater', 'less'];
export const EFFECTS = ['message', 'opinion', 'money', 'exhaustion', 'reputation', 'clock', 'front', 'occupy', 'forces', 'deadline', 'rounds', 'var', 'affinity', 'table', 'collapse'];

const num = (w) => (w !== undefined && /^[+-]?\d+(\.\d+)?$/.test(w) ? Number(w) : null);

/** The lines of a script: [{ no, words }] without comments and blank lines. */
function lines(text) {
  const out = [];
  text.split('\n').forEach((raw, i) => {
    const s = raw.replace(/#.*$/, '').trim();
    if (s) out.push({ no: i + 1, words: s.split(/\s+/) });
  });
  return out;
}

/** Compiles a `.pax` file into its events. */
export function compileScript(file, text) {
  const out = [];
  let ev = null;
  for (const l of lines(text)) {
    const w = l.words;
    const err = (m) => new ScriptError(`${file}:${l.no}: ${ev ? `event ${ev.name}: ` : ''}${m}`);
    if (!ev) {
      if (w[0] !== 'event' || !w[1] || w.length !== 2) throw err(`expected "event <name>", found ${JSON.stringify(w.join(' '))}`);
      if (!/^[a-z0-9][a-z0-9_-]*$/i.test(w[1])) throw err(`${JSON.stringify(w[1])} is not a name`);
      if (out.some((e) => e.name === w[1])) throw err(`event ${w[1]} is declared twice`);
      ev = { name: w[1], file, line: l.no, on: null, round: null, from: null, until: null, weight: 0, once: false, after: null, toggle: null, steps: [] };
      continue;
    }
    switch (w[0]) {
      case 'end':
        if (w.length !== 1) throw err('end takes nothing');
        if (!ev.on) ev.on = 'round';
        if (!ev.steps.some((s) => s.t === 'do')) throw err('an event needs at least one `do`');
        out.push(ev);
        ev = null;
        break;
      case 'on':
        if (!HOOKS.includes(w[1])) throw err(`unknown hook ${JSON.stringify(w[1])} (hooks: ${HOOKS.join(', ')})`);
        ev.on = w[1];
        break;
      case 'round': case 'from': case 'until': {
        const n = num(w[1]);
        if (n === null || n < 1) throw err(`${w[0]} needs a session number`);
        ev[w[0]] = n;
        break;
      }
      case 'weight': {
        const n = num(w[1]);
        if (n === null || n <= 0) throw err('weight needs a number above 0');
        ev.weight = n;
        break;
      }
      case 'once': ev.once = true; break;
      case 'after': if (!w[1]) throw err('after needs an event name'); ev.after = w[1]; break;
      case 'toggle': if (!w[1]) throw err('toggle needs a toggle id'); ev.toggle = w[1]; break;
      case 'if': ev.steps.push({ t: 'if', c: conds(w.slice(1), err) }); break;
      case 'chance': {
        const p = num(w[1]);
        if (p === null || p < 0 || p > 1) throw err('chance needs a number from 0 to 1');
        ev.steps.push({ t: 'chance', p });
        break;
      }
      case 'do': ev.steps.push({ t: 'do', e: effect(w.slice(1), err) }); break;
      default: throw err(`unknown statement ${JSON.stringify(w.join(' '))}`);
    }
  }
  if (ev) throw new ScriptError(`${file}: event ${ev.name} is not closed with end`);
  return out;
}

function conds(words, err) {
  const out = [];
  let cur = [];
  for (const w of [...words, 'and']) {
    if (w === 'and') {
      if (cur.length !== 3) throw err(`a condition is <quantity> <comparison> <value>, found ${JSON.stringify(cur.join(' '))}`);
      if (!CMPS.includes(cur[1])) throw err(`unknown comparison ${JSON.stringify(cur[1])} (${CMPS.join(', ')})`);
      const v = num(cur[2]);
      out.push({ q: cur[0], cmp: cur[1], v: v === null ? cur[2] : v });
      cur = [];
    } else cur.push(w);
  }
  return out;
}

function effect(w, err) {
  if (!EFFECTS.includes(w[0])) throw err(`unknown effect ${JSON.stringify(w[0])} (${EFFECTS.join(', ')})`);
  const n = (i) => { const x = num(w[i]); if (x === null) throw err(`${w[0]}: expected a number, found ${JSON.stringify(w[i])}`); return x; };
  switch (w[0]) {
    case 'message': if (!w[1]) throw err('message <key> [args]'); return { t: 'message', key: w[1], args: w.slice(2) };
    case 'opinion': case 'money': case 'exhaustion': case 'reputation':
      if (!w[1] || w[2] !== 'add') throw err(`${w[0]} <power|all|majors> add <n>`);
      return { t: 'stat', stat: w[0], who: w[1], n: n(3) };
    case 'clock': if (w[1] !== 'add') throw err('clock add <n>'); return { t: 'clock', n: n(2) };
    case 'front': if (!w[1] || !['on', 'off'].includes(w[2])) throw err('front <id> on|off'); return { t: 'front', id: w[1], on: w[2] === 'on' };
    case 'occupy': if (!w[1] || !w[2]) throw err('occupy <region> <power>'); return { t: 'occupy', region: w[1], power: w[2] };
    case 'forces': if (!w[1] || !w[2] || w[3] !== 'add') throw err('forces <region> <power> add <n>'); return { t: 'forces', region: w[1], power: w[2], n: n(4) };
    case 'deadline': if (w[1] !== 'in') throw err('deadline in <sessions>'); return { t: 'deadline', n: n(2) };
    case 'rounds': if (w[1] !== 'add') throw err('rounds add <n>'); return { t: 'rounds', n: n(2) };
    case 'var': if (!w[1] || !['set', 'add'].includes(w[2])) throw err('var <name> set|add <n>'); return { t: 'var', name: w[1], op: w[2], n: n(3) };
    case 'affinity': if (!w[1] || !w[2] || w[3] !== 'add') throw err('affinity <power> <power> add <n>'); return { t: 'affinity', a: w[1], b: w[2], n: n(4) };
    case 'table': if (w.length < 2) throw err('table <clause> [<clause>...]'); return { t: 'table', clauses: w.slice(1) };
    case 'collapse': return { t: 'collapse' };
    default: throw err('?');
  }
}

/** Every power, region, front, clause and toggle an event names must exist: a list of problems. */
export function checkScripts(G, events) {
  const out = [];
  const where = (e) => `${e.file}:${e.line}: event ${e.name}`;
  const isPower = (p) => !!G.powers[p];
  const who = (p) => p === 'all' || p === 'majors' || isPower(p);
  for (const e of events) {
    if (e.toggle && !G.toggles[e.toggle]) out.push(`${where(e)}: toggle ${e.toggle} is not a toggle`);
    if (e.after && !events.some((x) => x.name === e.after)) out.push(`${where(e)}: after ${e.after}: no such event`);
    for (const s of e.steps) {
      if (s.t === 'if') {
        for (const c of s.c) {
          const [head, ...rest] = c.q.split('.');
          const arg = rest.join('.');
          const ok = {
            round: !arg, rounds: !arg, clock: !arg, stalled: !arg, passed: !arg,
            treaty: arg === 'count' || (arg.startsWith('has.') && !!G.clauses[arg.slice(4)]),
            slot: !!arg, opinion: isPower(arg), money: isPower(arg), exhaustion: isPower(arg), reputation: isPower(arg),
            occupier: !!G.regions[arg], var: !!arg, toggle: !!G.toggles[arg], fired: events.some((x) => x.name === arg),
          }[head];
          if (!ok) out.push(`${where(e)}: unknown quantity ${c.q}`);
        }
      }
      if (s.t !== 'do') continue;
      const f = s.e;
      if (f.t === 'stat' && !who(f.who)) out.push(`${where(e)}: ${f.who} is not a power (or all, majors)`);
      if (f.t === 'front' && !G.fronts[f.id]) out.push(`${where(e)}: front ${f.id} is not a front`);
      if ((f.t === 'occupy' || f.t === 'forces') && !G.regions[f.region]) out.push(`${where(e)}: region ${f.region} is not a region`);
      if ((f.t === 'occupy' || f.t === 'forces') && !isPower(f.power)) out.push(`${where(e)}: ${f.power} is not a power`);
      if (f.t === 'affinity' && (!isPower(f.a) || !isPower(f.b))) out.push(`${where(e)}: affinity needs two powers`);
      if (f.t === 'table') for (const c of f.clauses) if (!G.clauses[c]) out.push(`${where(e)}: clause ${c} is not a clause`);
    }
  }
  return out;
}
