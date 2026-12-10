import { loadGameDir } from '../src/node.js';
export const TINY = new URL('../examples/tiny/', import.meta.url).pathname;
let cached = null;
export async function tiny(opts) { if (!opts) { cached = cached || await loadGameDir(TINY); return cached; } return loadGameDir(TINY, opts); }
