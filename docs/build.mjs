// Builds the documentation site into _site/ from docs/pages/*.md: each page in the template, with a
// contents sidebar; the reference tables generated from the engine itself (the defaults, the toggles,
// the clause kinds, the script hooks, comparisons and effects), so they cannot drift from the code; a
// congress among bots in the example scenario, played by the engine as the site is built; the
// example scenario, to read and download.
//
//   cd docs && npm ci && node build.mjs     # then serve _site/ (python3 -m http.server -d ../_site)
import { readFileSync, writeFileSync, mkdirSync, cpSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Marked } from 'marked';
import { DEFAULTS, ENGINE_TOGGLES, KINDS } from '../src/game.js';
import { HOOKS, CMPS, EFFECTS } from '../src/script.js';
import { loadGameDir } from '../src/node.js';
import { simulate } from '../src/local.js';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..');
const out = join(root, '_site');
const repo = 'https://github.com/sirmmo/opencongress';
const { version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));

const PAGES = [
  ['index', 'Introduction'],
  ['playing', 'How a congress plays'],
  ['scenarios', 'Writing a scenario'],
  ['bots', 'Bots and envoys'],
  ['online', 'Online, and secrets'],
  ['congresses', 'The congresses'],
  ['credits', 'Credits'],
];

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const val = (v) => `<code>${esc(typeof v === 'string' ? `"${v}"` : JSON.stringify(v).replace(/,/g, ', '))}</code>`;
const list = (xs) => xs.map((x) => `<code>${esc(x)}</code>`).join(', ');

// A congress among bots in the example scenario, played as the site is built.
const G = await loadGameDir(join(root, 'examples', 'tiny'), { map: false });
const name = (p) => G.powers[p]?.name?.en || p;
const clause = (id) => G.clauses[id]?.short?.en || G.clauses[id]?.text?.en || id;
function chronicle(seed) {
  const c = simulate(G, { seed, difficulty: 'normal' });
  const S = c.S;
  const lines = [];
  for (const l of S.log) {
    const a = l.a || {};
    const k = S.packages.find((x) => x.id === a.pkg);
    const say = {
      session: () => `Session ${l.r} opens.`,
      tabled: () => `On the agenda: ${(a.pkgs || []).map((id) => { const x = S.packages.find((y) => y.id === id); return `package ${id} (${(x?.clauses || []).map(clause).join('; ')})`; }).join(', ')}.`,
      passed: () => `Passed: package ${a.pkg}, signed by ${(k?.signers || []).map(name).join(', ')}.`,
      failed: () => `Rejected: package ${a.pkg}${a.by ? ` by ${[].concat(a.by).map(name).join(', ')}` : ''}.`,
      stalled: () => `Nothing passed: the war clock moves to ${a.clock}.`,
      front: () => `The front moves: ${a.region} passes from ${name(a.from)} to ${name(a.to)}.`,
      event: () => `Event: ${a.key}.`,
      collapse: () => 'The congress collapses into war.',
      concluded: () => `The plenary ratifies the treaty (${a.yes} of ${a.of}).`,
    }[l.k];
    if (say) lines.push(`${String(l.r).padStart(2)}  ${say()}`);
  }
  const R = S.result;
  lines.push('', 'Scores (share of each power\'s instructions in the treaty, then the total out of 100):');
  for (const p of R.ranking) lines.push(`    ${name(p).padEnd(12)} base ${String(R.powers[p].base).padStart(5)}   total ${String(R.powers[p].total).padStart(5)}`);
  lines.push(`    durable peace: ${R.durable ? 'yes' : 'no'}; collapsed: ${R.collapsed ? 'yes' : 'no'}`);
  return lines.join('\n');
}

const GENERATED = {
  defaults: () => {
    const rows = [];
    for (const [k, d] of Object.entries(DEFAULTS)) {
      const nested = Object.values(d).every((v) => v && typeof v === 'object' && !Array.isArray(v));
      for (const [label, o] of nested ? Object.entries(d).map(([kk, v]) => [`${k}.${kk}`, v]) : [[k, d]]) {
        rows.push(`<tr><td><code>[${label}]</code></td><td>${Object.entries(o).map(([kk, v]) => `<code>${kk}</code> = ${val(v)}`).join(', ') || '—'}</td></tr>`);
      }
    }
    return `<div class="table"><table><thead><tr><th>Table</th><th>Defaults</th></tr></thead><tbody>\n${rows.join('\n')}\n</tbody></table></div>`;
  },
  toggles: () => `<div class="table"><table><thead><tr><th>Toggle</th><th>Group</th><th>On by default</th></tr></thead><tbody>\n${ENGINE_TOGGLES.map(([id, group, def = true]) => `<tr><td><code>${id}</code></td><td>${group}</td><td>${def ? 'yes' : 'no'}</td></tr>`).join('\n')}\n</tbody></table></div>`,
  kinds: () => `<p>Clause kinds: ${list(KINDS)}.</p>`,
  script: () => `<p>Hooks: ${list(HOOKS)}. Comparisons: ${list(CMPS)}. Effects: ${list(EFFECTS)}.</p>`,
  'sim:tiny': () => `<pre class="sim">${esc(chronicle('docs'))}</pre>`,
};

const slug = (text) => text.toLowerCase().replace(/<[^>]+>/g, '').replace(/&(#\d+|[a-z]+);/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const template = readFileSync(join(here, 'template.html'), 'utf8');

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
const used = new Set();
for (const [page, title] of PAGES) {
  const toc = [];
  const marked = new Marked({
    renderer: {
      heading({ tokens, depth }) {
        const html = this.parser.parseInline(tokens);
        const id = slug(html);
        if (depth === 2 || depth === 3) toc.push({ depth, id, html });
        if (depth === 1) return `<h1>${html}</h1>\n`;
        return `<h${depth} id="${id}"><a class="anchor" href="#${id}" aria-hidden="true">#</a>${html}</h${depth}>\n`;
      },
    },
  });
  const md = readFileSync(join(here, 'pages', `${page}.md`), 'utf8');
  let body = marked.parse(md).replaceAll('<table>', '<div class="table"><table>').replaceAll('</table>', '</table></div>');
  body = body.replace(/<!--\s*([\w:-]+)\s*-->/g, (m, k) => {
    if (!GENERATED[k]) throw new Error(`${page}.md: nothing generates <!-- ${k} -->`);
    used.add(k);
    return GENERATED[k]();
  });
  const nav = PAGES.map(([n, t]) => `<a href="${n === 'index' ? './' : `${n}.html`}"${n === page ? ' aria-current="page"' : ''}>${t}</a>`).join('\n');
  const contents = toc.map((t) => `<a class="d${t.depth}" href="#${t.id}">${t.html.replace(/<\/?code>/g, '')}</a>`).join('\n');
  const i = PAGES.findIndex(([n]) => n === page);
  const next = PAGES[i + 1] ? `<a class="next" href="${PAGES[i + 1][0]}.html">Next: ${PAGES[i + 1][1]} →</a>` : '';
  const html = template
    .replaceAll('{{title}}', page === 'index' ? 'OpenCongress' : `${title} · OpenCongress`)
    .replaceAll('{{repo}}', repo)
    .replaceAll('{{version}}', version)
    .replace('{{nav}}', nav)
    .replace('{{contents}}', contents)
    .replace('{{content}}', body)
    .replace('{{next}}', next)
    .replace('{{page}}', page);
  writeFileSync(join(out, page === 'index' ? 'index.html' : `${page}.html`), html);
}
for (const k of Object.keys(GENERATED)) if (!used.has(k)) throw new Error(`no page includes <!-- ${k} -->`);

cpSync(join(here, 'style.css'), join(out, 'style.css'));
cpSync(join(here, 'fonts'), join(out, 'fonts'), { recursive: true });
cpSync(join(root, 'examples', 'tiny'), join(out, 'examples', 'tiny'), { recursive: true });
cpSync(join(root, 'schema', 'scenario.schema.json'), join(out, 'scenario.schema.json'));
writeFileSync(join(out, '.nojekyll'), '');
console.log(`_site: OpenCongress ${version}, ${PAGES.length} pages`);
