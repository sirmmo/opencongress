// Loading a scenario folder in a browser, by fetch: loadGameUrl(new URL('game/vienna/', location.href)).
import { loadGame } from './game.js';

export function loadGameUrl(base, opts = {}) {
  return loadGame(async (name) => {
    const res = await fetch(new URL(name, base));
    if (!res.ok) throw new Error(`${name}: ${res.status} (ENOENT)`);
    return res.text();
  }, opts);
}
