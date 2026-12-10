// Writes schema/scenario.schema.json from src/scenario-schema.js: node tools/schema.mjs
import { writeFileSync } from 'node:fs';
import { SCHEMA } from '../src/scenario-schema.js';
writeFileSync(new URL('../schema/scenario.schema.json', import.meta.url), `${JSON.stringify(SCHEMA, null, 2)}\n`);
