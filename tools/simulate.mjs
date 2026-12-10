// Bot-against-bot congresses of a scenario: node tools/simulate.mjs <scenario folder> [runs=10] [preset]
// Prints each congress's treaty size, whether it collapsed, and the great powers' scores.
import { loadGameDir } from '../src/node.js';
import { simulate } from '../src/local.js';

const [dir, runs = 10, preset] = process.argv.slice(2);
const G = await loadGameDir(dir, { map: false });
for (const level of ['easy', 'normal', 'hard']) {
  const sums = Object.fromEntries(G.majors.map((p) => [p, 0]));
  let collapsed = 0;
  for (let s = 0; s < Number(runs); s++) {
    const c = simulate(G, { seed: `sim-${level}-${s}`, difficulty: level, preset });
    if (c.S.collapsed) collapsed++;
    for (const p of G.majors) sums[p] += c.S.result.powers[p].total;
  }
  console.log(`${level}: collapsed ${collapsed}/${runs};`, G.majors.map((p) => `${p} ${(sums[p] / runs).toFixed(1)}`).join(', '));
}
