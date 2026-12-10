// Loading a scenario folder from disk, in Node: loadGameDir('path/to/scenario', { params: { ... } }).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadGame } from './game.js';

export function loadGameDir(dir, opts = {}) {
  return loadGame((name) => readFileSync(join(dir, name), 'utf8'), opts);
}
