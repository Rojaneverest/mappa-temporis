// Date check: does the year we give an event appear in the Wikipedia article it cites? A "c." date also
// passes on a nearby year or the matching century. A miss is a question, not a verdict: the article may say
// it in words, or the event may need a better source. Asks in batches, slowly, honouring the rate limit.
//
//   node scripts/check-dates.ts                 every event
//   node scripts/check-dates.ts wider.yaml      only lane files whose path contains this
//   node scripts/check-dates.ts --since main    only events added or changed since a git ref
//
// Wikipedia allows about 25 long articles a minute, so the whole chart takes an hour or more the first time.
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import YAML from 'yaml';
import { LaneFile } from '../packages/core/src/schema.ts';
import { parseDate } from '../packages/core/src/dates.ts';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const since = process.argv[2] === '--since' ? process.argv[3] ?? 'main' : null;
const only = since ? '' : process.argv[2] ?? '';
const walk = (d: string): string[] => readdirSync(d).flatMap((f) => { const p = join(d, f); return statSync(p).isDirectory() ? walk(p) : f.endsWith('.yaml') ? [p] : []; });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** What a lane file said at a git ref: the events already checked then. */
function before(file: string): Set<string> {
  if (!since) return new Set();
  try {
    const old = execFileSync('git', ['show', `${since}:${relative(ROOT, file)}`], { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    return new Set(LaneFile.parse(YAML.parse(old)).lanes.flatMap((l) => l.events.map((e) => `${e.id}|${e.date}|${e.sources.join()}`)));
  } catch { return new Set(); } // a new file
}

interface Check { lane: string; id: string; date: string; label: string; titles: string[] }
const checks: Check[] = walk(join(ROOT, 'content/lanes')).filter((f) => f.includes(only)).flatMap((f) => {
  const known = before(f);
  return LaneFile.parse(YAML.parse(readFileSync(f, 'utf8'))).lanes.flatMap((l) => l.events.filter((e) => !known.has(`${e.id}|${e.date}|${e.sources.join()}`)).map((e) => ({
    lane: l.id, id: e.id, date: e.date, label: e.label,
    titles: e.sources.filter((s) => s.startsWith('wikipedia:')).map((s) => s.slice(10).split('#')[0]!.replace(/_/g, ' ')),
  })));
});

interface Page { title: string; missing?: boolean; revisions?: { slots: { main: { content: string } } }[] }
interface Answer { error?: unknown; query: { pages: Page[]; normalized?: { from: string; to: string }[]; redirects?: { from: string; to: string }[] } }
const text = new Map<string, string>();
async function fetchTexts(titles: string[]): Promise<void> {
  for (let attempt = 1; attempt <= 8; attempt++) {
    const r = await fetch('https://en.wikipedia.org/w/api.php', {
      method: 'POST',
      headers: { 'User-Agent': 'source-link-checker/1.0', 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ action: 'query', format: 'json', formatversion: '2', redirects: '1', prop: 'revisions', rvprop: 'content', rvslots: 'main', titles: titles.join('|') }),
    });
    const j = r.ok ? await r.json() as Answer : undefined;
    if (j && !j.error) {
      const step = new Map([...(j.query.normalized ?? []), ...(j.query.redirects ?? [])].map((x) => [x.from, x.to]));
      const pages = new Map(j.query.pages.map((p) => [p.title, p.revisions?.[0]?.slots.main.content ?? '']));
      for (const t of titles) {
        let to = t;
        for (let i = 0; i < 4 && step.has(to); i++) to = step.get(to)!;
        text.set(t, pages.get(to) ?? '');
      }
      return;
    }
    await sleep(((Number(r.headers.get('retry-after')) || 30) + 5) * 1000);
  }
  throw new Error('Wikipedia kept refusing; try again later');
}

const ordinal = (n: number) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'}`;
function found(body: string, date: string): boolean {
  const { year } = parseDate(date);
  const bce = year <= 0;
  const n = bce ? 1 - year : year;
  const has = (y: number) => new RegExp(`(?<![\\d,.])${y >= 1000 && bce ? `(?:${y}|${String(y).replace(/(\d{3})$/, ',$1')})` : y}(?![\\d])`).test(body);
  if (has(n)) return true;
  if (!/^c\.|\dth|\dst|\dnd|\drd/.test(date)) return false;
  const near = Math.max(10, Math.round(n * 0.03));
  for (let y = n - near; y <= n + near; y++) if (has(y)) return true;
  const c = Math.floor((n - 1) / 100) + 1;
  return [c, c + 1].some((k) => new RegExp(`\\b${ordinal(k)}[\\s-–]`, 'i').test(body));
}

// Articles are kept between runs (.cache is not in git): a second run only asks for new ones.
const CACHE = join(ROOT, '.cache/articles');
mkdirSync(CACHE, { recursive: true });
const cachePath = (t: string) => join(CACHE, `${encodeURIComponent(t).slice(0, 200)}.txt`);
const titles = [...new Set(checks.flatMap((c) => c.titles))];
for (const t of titles) if (existsSync(cachePath(t))) text.set(t, readFileSync(cachePath(t), 'utf8'));
let wanted = titles.filter((t) => !text.get(t));
// Long articles crowd each other out of one answer, so whatever came back empty is asked again in smaller batches.
for (const size of [20, 5, 1]) {
  for (let i = 0; i < wanted.length; i += size) {
    const batch = wanted.slice(i, i + size);
    await fetchTexts(batch);
    for (const t of batch) if (text.get(t)) writeFileSync(cachePath(t), text.get(t)!);
    console.error(`  ${Math.min(i + size, wanted.length)} of ${wanted.length} articles`);
    await sleep(3000);
  }
  wanted = wanted.filter((t) => !text.get(t));
}
const misses = checks.filter((c) => c.titles.length && !c.titles.some((t) => found(text.get(t) ?? '', c.date)));
for (const c of misses) console.log(`  ${c.titles.every((t) => !text.get(t)) ? 'NO PAGE ' : ''}${c.lane}/${c.id}  ${c.date}  "${c.label}"  (${c.titles.join(', ')})`);
console.log(`${checks.length} events checked against ${titles.length} articles; ${misses.length} with a date the article does not mention`);
