// Loads a scenario folder and reports what is in it, or every problem with its file and line:
//   node tools/check.mjs <scenario folder>
import { loadGameDir } from '../src/node.js';

const dir = process.argv[2];
if (!dir) { console.error('usage: node tools/check.mjs <scenario folder>'); process.exit(2); }
try {
  const G = await loadGameDir(dir, { map: false });
  const n = (o) => Object.keys(o).length;
  console.log(`${G.scenario.id}: ${G.majors.length} great powers (${G.majors.join(', ')}), ${G.minors.length} lesser states, ${n(G.regions)} regions, ${n(G.fronts)} fronts, ${n(G.issues)} issues, ${n(G.clauses)} clauses (${Object.values(G.clauses).filter((c) => c.historical).length} historical), ${n(G.objectives)} objectives, ${G.events.length} events, ${n(G.presets)} presets, ${n(G.toggles)} toggles`);
  for (const p of G.majors) console.log(`  ${p}: ${G.powers[p].fixed.length} fixed aims, draws ${G.powers[p].drawCount} of ${G.powers[p].pool.length - G.powers[p].fixed.length}`);
} catch (e) {
  console.error(e.message);
  process.exit(1);
}
