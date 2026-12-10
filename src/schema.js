// A small JSON Schema validator (the subset schema/scenario.schema.json uses: type, enum, const,
// required, properties, additionalProperties, items, minItems, maxItems, minimum, maximum,
// pattern, minLength, maxLength, oneOf, anyOf, $ref to #/$defs). Every scenario file is checked
// against the schema before the loader's own cross-checks; an error names the file, the line (when
// the TOML reader knows it) and the path inside the value.

const TYPES = {
  object: (x) => x !== null && typeof x === 'object' && !Array.isArray(x),
  array: (x) => Array.isArray(x),
  string: (x) => typeof x === 'string',
  number: (x) => typeof x === 'number' && Number.isFinite(x),
  integer: (x) => Number.isInteger(x),
  boolean: (x) => typeof x === 'boolean',
  null: (x) => x === null,
};

/** Validates `value` against `schema` (with `root` for $ref). Returns a list of "path: problem". */
export function validate(value, schema, root = schema, path = '') {
  const out = [];
  const here = path || '(top)';
  if (schema.$ref) {
    const m = /^#\/\$defs\/(.+)$/.exec(schema.$ref);
    if (!m || !root.$defs || !root.$defs[m[1]]) return [`${here}: unknown $ref ${schema.$ref}`];
    return validate(value, root.$defs[m[1]], root, path);
  }
  if (schema.oneOf || schema.anyOf) {
    const alts = schema.oneOf || schema.anyOf;
    const fits = alts.filter((s) => validate(value, s, root, path).length === 0).length;
    if (schema.oneOf ? fits !== 1 : fits < 1) {
      const first = validate(value, alts[0], root, path);
      out.push(fits === 0 ? `${here}: ${schema.description || 'fits none of the allowed shapes'}${first.length ? ` (${first[0]})` : ''}` : `${here}: fits more than one shape`);
    }
    return out;
  }
  if (schema.type) {
    const types = Array.isArray(schema.type) ? schema.type : [schema.type];
    if (!types.some((t) => TYPES[t](value))) return [`${here}: should be ${types.join(' or ')}, is ${JSON.stringify(value)?.slice(0, 40)}`];
  }
  if (schema.const !== undefined && value !== schema.const) out.push(`${here}: should be ${JSON.stringify(schema.const)}`);
  if (schema.enum && !schema.enum.includes(value)) out.push(`${here}: ${JSON.stringify(value)} is not one of ${schema.enum.join(', ')}`);
  if (typeof value === 'number') {
    if (schema.minimum !== undefined && value < schema.minimum) out.push(`${here}: ${value} is below ${schema.minimum}`);
    if (schema.maximum !== undefined && value > schema.maximum) out.push(`${here}: ${value} is above ${schema.maximum}`);
  }
  if (typeof value === 'string') {
    if (schema.pattern && !new RegExp(schema.pattern).test(value)) out.push(`${here}: ${JSON.stringify(value)} does not match ${schema.pattern}`);
    if (schema.minLength !== undefined && value.length < schema.minLength) out.push(`${here}: too short`);
    if (schema.maxLength !== undefined && value.length > schema.maxLength) out.push(`${here}: longer than ${schema.maxLength}`);
  }
  if (Array.isArray(value)) {
    if (schema.minItems !== undefined && value.length < schema.minItems) out.push(`${here}: needs at least ${schema.minItems} items`);
    if (schema.maxItems !== undefined && value.length > schema.maxItems) out.push(`${here}: at most ${schema.maxItems} items`);
    if (schema.items) value.forEach((v, i) => out.push(...validate(v, schema.items, root, `${path}[${i}]`)));
  }
  if (TYPES.object(value)) {
    for (const k of schema.required || []) if (!(k in value)) out.push(`${here}: ${k} is required`);
    const props = schema.properties || {};
    for (const [k, v] of Object.entries(value)) {
      const p = path ? `${path}.${k}` : k;
      if (props[k]) out.push(...validate(v, props[k], root, p));
      else if (schema.additionalProperties === false) out.push(`${p}: unknown key (allowed: ${Object.keys(props).join(', ')})`);
      else if (schema.additionalProperties && typeof schema.additionalProperties === 'object') out.push(...validate(v, schema.additionalProperties, root, p));
    }
  }
  return out;
}
