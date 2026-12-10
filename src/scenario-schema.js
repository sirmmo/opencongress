// The schema of a scenario folder's TOML (after `include`s are merged), as JSON Schema. The same
// object is published as schema/scenario.schema.json (tools/schema.mjs writes it; a test checks
// that the two agree), for editors and other tools.

const text = { $ref: '#/$defs/text' };
const id = { $ref: '#/$defs/id' };
const ids = { type: 'array', items: id };
const num = { type: 'number' };

export const SCHEMA = {
  $schema: 'https://json-schema.org/draft/2020-12/schema',
  $id: 'https://ingmmo.com/opencongress/scenario.schema.json',
  title: 'OpenCongress scenario',
  type: 'object',
  $defs: {
    id: { type: 'string', pattern: '^[a-z0-9][a-z0-9_-]{0,47}$' },
    text: {
      description: 'a text: a string, or one per language ({ en = "...", it = "..." })',
      anyOf: [{ type: 'string' }, { type: 'object', additionalProperties: { type: 'string' } }],
    },
    share: {
      type: 'object', required: ['clause'], additionalProperties: false,
      properties: { clause: id, share: { type: 'number', minimum: 0, maximum: 1 } },
    },
  },
  properties: {
    include: { type: 'array', items: { type: 'string' } },
    scripts: { type: 'array', items: { type: 'string' } },
    scenario: {
      type: 'object', required: ['id', 'name'], additionalProperties: false,
      properties: {
        id, name: text, dates: text, intro: text, year: { type: 'integer' }, map: { type: 'string' }, style: { type: 'string' },
        language: { type: 'string' }, languages: { type: 'array', items: { type: 'string' } },
        rounds: { type: 'integer', minimum: 2, maximum: 30 }, calendar: { type: 'array', items: text },
        seats_min: { type: 'integer', minimum: 1 }, seats_max: { type: 'integer', maximum: 8 }, sources: text,
      },
    },
    war: {
      type: 'object', additionalProperties: false,
      properties: {
        resume_at: num, collapse_at: num, speed: num, stall_money: num, stall_opinion: num, stall_exhaustion: num,
        shift: num, final_rounds: { type: 'integer', minimum: 0 }, upkeep: num, progress: { type: 'integer', minimum: 1 },
      },
    },
    score: {
      type: 'object', additionalProperties: false,
      properties: {
        durable_bonus: num, humiliation: num, opinion_bonus: num, collapse_penalty: num, collapse_share: num,
        par: num, refuse_penalty: num, status_quo: { type: 'number', minimum: 0, maximum: 1 },
      },
    },
    hand: { type: 'object', additionalProperties: false, properties: { draw: { type: 'integer', minimum: 0, maximum: 12 }, conflict: { type: 'number', minimum: 1 } } },
    agenda: {
      type: 'object', additionalProperties: false,
      properties: {
        per_round: { type: 'integer', minimum: 1 }, per_power: { type: 'integer', minimum: 1 }, max_clauses: { type: 'integer', minimum: 1, maximum: 6 },
        lapse: { type: 'integer', minimum: 1 }, events_per_round: { type: 'integer', minimum: 0 },
      },
    },
    opinion: {
      type: 'object', additionalProperties: false,
      properties: { per_point: num, floor: num, step: num, ball: num, bribe_found: num },
    },
    reputation: {
      type: 'object', additionalProperties: false,
      properties: { start: num, broken: num, false_accusation: num, ingratitude: num, bribe_found: num, spy_caught: num, refuse_treaty: num },
    },
    power: {
      type: 'array',
      items: {
        type: 'object', required: ['id', 'name'], additionalProperties: false,
        properties: {
          id, name: text, adjective: text, envoy: text, envoys: text, title: text, colour: { type: 'string', pattern: '^#[0-9a-fA-F]{6}$' },
          major: { type: 'boolean' }, rank: { type: 'integer' }, money: num, opinion: { type: 'number', minimum: 0, maximum: 100 },
          reputation: { type: 'number', minimum: 0, maximum: 100 }, persona: text, claims: ids, capital: id, seal: { type: 'string' },
          draw: { type: 'integer', minimum: 0, maximum: 12 }, note: text, mediator: { type: 'boolean' }, source: { type: 'string' }, playable: { type: 'boolean' },
          seated: { type: 'boolean' }, tolerance: { type: 'number', minimum: 0 }, defiance: { type: 'number', minimum: 0, maximum: 1 },
        },
      },
    },
    region: {
      type: 'array',
      items: {
        type: 'object', required: ['id', 'name', 'lat', 'lon'], additionalProperties: false,
        properties: {
          id, name: text, lat: { type: 'number', minimum: -90, maximum: 90 }, lon: { type: 'number', minimum: -180, maximum: 180 },
          sovereign: { type: 'string' }, occupier: { type: 'string' }, forces: { type: 'object', additionalProperties: { type: 'number', minimum: 0 } },
          front: { type: 'string' }, value: num, note: text, source: { type: 'string' }, label: { type: 'string', enum: ['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw'] },
          minor: { type: 'boolean' },
        },
      },
    },
    front: {
      type: 'array',
      items: {
        type: 'object', required: ['id', 'sides'], additionalProperties: false,
        properties: { id, name: text, sides: { type: 'array', minItems: 2, maxItems: 2, items: ids }, active: { type: 'boolean' } },
      },
    },
    issue: {
      type: 'array',
      items: {
        type: 'object', required: ['id', 'name'], additionalProperties: false,
        properties: { id, name: text, about: text, source: { type: 'string' }, regions: ids, toggle: id, order: { type: 'integer' }, venue: id },
      },
    },
    clause: {
      type: 'array',
      items: {
        type: 'object', required: ['id', 'issue', 'kind'], additionalProperties: false,
        properties: {
          id, issue: id, kind: { type: 'string', enum: ['cede', 'keep', 'restore', 'indemnity', 'guarantee', 'recognise', 'marry', 'demilitarise', 'trade', 'principle', 'precedence', 'neutral', 'league', 'title'] },
          slot: { type: 'string' }, region: id, regions: ids, from: id, to: id, part: { type: 'number', minimum: 0, maximum: 1 }, amount: num,
          by: ids, of: id, powers: ids, signers: ids, also: ids, public: { type: 'object', additionalProperties: num },
          historical: { type: 'boolean' }, compromise: { type: 'boolean' }, text: text, short: text, toggle: id, source: { type: 'string' },
        },
      },
    },
    objective: {
      type: 'array',
      items: {
        type: 'object', required: ['id', 'power', 'kind', 'weight'], additionalProperties: false,
        properties: {
          id, power: id, kind: { type: 'string', enum: ['territory', 'fortress', 'indemnity', 'dynasty', 'guarantee', 'principle', 'trade', 'prestige', 'security', 'marriage'] },
          weight: { type: 'number', minimum: 1, maximum: 100 }, fixed: { type: 'boolean' }, draw: { type: 'number', minimum: 0 },
          forms: { type: 'array', items: { $ref: '#/$defs/share' } }, avoid: { type: 'array', items: { $ref: '#/$defs/share' } },
          name: text, hint: text, source: { type: 'string' }, issue: id,
          measure: { type: 'string', enum: ['peace', 'progress'] }, of: { type: 'integer', minimum: 1 },
        },
      },
    },
    action: {
      type: 'array',
      items: {
        type: 'object', required: ['id'], additionalProperties: false,
        properties: {
          id: { type: 'string', enum: ['ball', 'spy', 'bribe', 'favour', 'mobilise', 'letters'] }, toggle: id, cost: num, chance: num,
          reputation: num, opinion: num, goodwill: num, guests: { type: 'integer', minimum: 1 }, forces: num, clock: num,
          amounts: { type: 'array', items: num }, per_round: { type: 'integer', minimum: 0 }, name: text, about: text,
          bonus: { type: 'object', additionalProperties: { type: 'integer' } },
        },
      },
    },
    venue: {
      type: 'array',
      items: {
        type: 'object', required: ['id', 'name'], additionalProperties: false,
        properties: { id, name: text, about: text, source: { type: 'string' } },
      },
    },
    mediator: {
      type: 'array',
      items: {
        type: 'object', required: ['id', 'name'], additionalProperties: false,
        properties: { id, name: text, power: id, toggle: id, every: { type: 'integer', minimum: 1 }, about: text, source: { type: 'string' } },
      },
    },
    toggle: {
      type: 'array',
      items: {
        type: 'object', required: ['id'], additionalProperties: false,
        properties: { id, default: { type: 'boolean' }, group: { type: 'string' }, needs: ids, name: text, about: text },
      },
    },
    preset: {
      type: 'array',
      items: {
        type: 'object', required: ['id'], additionalProperties: false,
        properties: {
          id, name: text, about: text, toggles: { type: 'object', additionalProperties: { type: 'boolean' } },
          difficulty: { type: 'string' }, rounds: { type: 'integer' }, speed: num, timer: { type: 'integer', minimum: 0 },
        },
      },
    },
    bot: {
      type: 'array',
      items: {
        type: 'object', required: ['id'], additionalProperties: false,
        properties: {
          id, name: text, accept: num, patience: num, bluff: num, renege: num, insight: num, proposals: { type: 'integer', minimum: 0 },
          spend: num, logroll: num, noise: num, help: num, hold: num, block: num, overplay: num,
        },
      },
    },
    history: {
      type: 'array',
      items: {
        type: 'object', required: ['power', 'text'], additionalProperties: false,
        properties: { power: id, text, clauses: ids, source: { type: 'string' } },
      },
    },
  },
  additionalProperties: false,
};
