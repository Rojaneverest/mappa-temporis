// Link check: does every Wikipedia page the content cites exist, and is it an article rather than a
// "may refer to" page? Asks the Wikipedia API in batches of 50, slowly, honouring its rate limit.
//
//   node scripts/check-links.ts            (about four minutes for ~2,400 titles)
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import YAML from 'yaml';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const walk = (d: string): string[] => readdirSync(d).flatMap((f) => { const p = join(d, f); return statSync(p).isDirectory() ? walk(p) : f.endsWith('.yaml') ? [p] : []; });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Cited title → the files that cite it. */
const cited = new Map<string, Set<string>>();
const visit = (x: unknown, file: string): void => {
  if (Array.isArray(x)) x.forEach((v) => visit(v, file));
  else if (x && typeof x === 'object') Object.values(x).forEach((v) => visit(v, file));
  else if (typeof x === 'string' && x.startsWith('wikipedia:')) {
    const title = x.slice(10).split('#')[0]!.replace(/_/g, ' ');
    (cited.get(title) ?? cited.set(title, new Set()).get(title)!).add(file);
  }
};
for (const f of walk(join(ROOT, 'content'))) visit(YAML.parse(readFileSync(f, 'utf8')), f.slice(ROOT.length + 1));

interface Page { title: string; missing?: boolean; invalid?: boolean; pageprops?: { disambiguation?: string } }
interface Answer { error?: { code: string }; query: { pages: Page[]; normalized?: { from: string; to: string }[]; redirects?: { from: string; to: string }[] } }

async function ask(titles: string[]): Promise<Answer['query']> {
  for (let attempt = 1; attempt <= 8; attempt++) {
    const r = await fetch('https://en.wikipedia.org/w/api.php', {
      method: 'POST',
      headers: { 'User-Agent': 'source-link-checker/1.0', 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ action: 'query', format: 'json', formatversion: '2', redirects: '1', maxlag: '5', prop: 'pageprops', ppprop: 'disambiguation', titles: titles.join('|') }),
    });
    if (r.ok) {
      const j = await r.json() as Answer;
      if (!j.error) return j.query;
    } else if (r.status !== 429 && r.status < 500) throw new Error(`Wikipedia answered ${r.status}`);
    await sleep(((Number(r.headers.get('retry-after')) || 30) + 5) * 1000);
  }
  throw new Error('Wikipedia kept refusing; try again later');
}

const titles = [...cited.keys()];
const bad: string[] = [];
for (let i = 0; i < titles.length; i += 50) {
  const q = await ask(titles.slice(i, i + 50));
  const back = new Map([...(q.normalized ?? []), ...(q.redirects ?? [])].map((x) => [x.to, x.from]));
  for (const p of q.pages) {
    if (!p.missing && !p.invalid && p.pageprops?.disambiguation === undefined) continue;
    let t = p.title;
    while (!cited.has(t) && back.has(t)) t = back.get(t)!;
    bad.push(`  ${p.missing || p.invalid ? 'missing        ' : 'disambiguation '} ${t}  (${[...(cited.get(t) ?? [])].join(', ')})`);
  }
  await sleep(4000);
}
console.log(`${titles.length} Wikipedia pages cited, ${bad.length} wrong${bad.length ? ':' : ''}`);
for (const b of bad) console.log(b);
process.exitCode = bad.length ? 1 : 0;
