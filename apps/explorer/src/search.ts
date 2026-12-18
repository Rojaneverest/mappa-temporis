// Finding things: every lane, event, person, voice, object and thread in the Folio (including the ones kept off the
// canvas), the lenses, the regions of the chart, and any year or period. Small enough to search in memory, instantly.
// (The field is in contents.ts.)
import type { Folio, FolioEntry } from '../../../packages/render/src/folio.ts';

const fold = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '');
const wordsOf = (s: string) => s.split(/[^a-z0-9]+/).filter(Boolean);
/** Words that only join others: not looked for on their own, and not what a lens or region is called. */
const LINKS = new Set(['the', 'of', 'and', 'in', 'a', 'history']);

/** A place as people name it, and the forms the chart's lanes use for it ("Rome" for the Roman Empire). */
const FORMS: Record<string, string[]> = {
  rome: ['roman'], china: ['chinese'], greece: ['greek'], france: ['french', 'frankish'], england: ['english'], britain: ['british'],
  spain: ['spanish'], turkey: ['turkish', 'ottoman'], germany: ['german'], netherlands: ['dutch'], holland: ['dutch'],
  byzantium: ['byzantine'], arabia: ['arab'], persia: ['persian'], iran: ['persian'],
};

/** Without a plural s: "Mongols", "Vikings", "Americas". */
const single = (w: string) => (w.length > 4 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w);

/**
 * The ways a typed word may stand in a name, each with what it costs: itself and its singular for nothing, the forms
 * above a little, so that "China" finds the People's Republic before "Chinese rule in the north".
 */
function forms(t: string): [string, number][] {
  const out: [string, number][] = [[t, 0]];
  if (single(t) !== t) out.push([single(t), 0]);
  for (const [f] of out.slice()) for (const g of FORMS[f] ?? []) out.push([g, 2]);
  return out;
}

/**
 * How well one typed word stands in a name: the whole name, its first word, a whole word anywhere (all three "name"
 * it), then the start of the name or of a word, then anywhere in it, then only in what is said about it.
 */
const NAMES = 6;
function fit(v: string, title: string, words: string[], extra: string): number {
  if (title === v) return 10;
  if (words[0] === v) return 8;
  if (words.includes(v)) return NAMES;
  if (title.startsWith(v)) return 5;
  if (words.some((w) => w.startsWith(v))) return 4;
  if (title.includes(v)) return 2;
  return extra.includes(v) ? 1 : 0;
}

/** A typed year ("1492", "500 bc", "10,000 BCE") as an astronomical year, if it is one. */
export function typedYear(text: string): number | null {
  const m = /^\s*(\d{1,2},\d{3}|\d{1,5})\s*(bce?|ce|ad)?\s*$/i.exec(text);
  if (!m) return null;
  const n = Number(m[1]!.replace(',', ''));
  if (!n) return null;
  return /^b/i.test(m[2] ?? '') ? 1 - n : n;
}

/**
 * A typed period, as its middle year and its name: a century ("5th century BCE", "15th c."), or the hundred or ten
 * years written as "the 1400s" or "1960s".
 */
export function typedPeriod(text: string): { year: number; label: string } | null {
  const t = text.trim().toLowerCase().replace(/^the\s+/, '');
  const c = /^(\d{1,2})\s*(st|nd|rd|th)?\s*(century|cent\.?|c\.?)\s*(bce?|ce|ad)?$/.exec(t);
  if (c) {
    const n = Number(c[1]);
    if (!n || n > 21) return null;
    const bce = /^b/.test(c[4] ?? ''), ord = `${n}${c[2] ?? (n % 10 === 1 && n !== 11 ? 'st' : n % 10 === 2 && n !== 12 ? 'nd' : n % 10 === 3 && n !== 13 ? 'rd' : 'th')}`;
    // The 5th century BCE runs from 500 to 401 BCE; the 5th century from 401 to 500.
    return { year: bce ? 1 - (n * 100 - 50) : n * 100 - 50, label: `The ${ord} century${bce ? ' BCE' : ''}` };
  }
  const s = /^(\d{1,4})0s$/.exec(t);
  if (s) {
    const start = Number(s[1]) * 10;
    if (!start) return null;
    const hundred = start % 100 === 0;
    return { year: start + (hundred ? 50 : 5), label: `The ${start}s` };
  }
  return null;
}

export interface LensLike { id: string; name: string; note: string; color: string }
export interface RegionLike { name: string; short?: string }

export type Hit =
  | { kind: 'year'; year: number; label?: string }
  | { kind: 'lens'; lens: LensLike }
  | { kind: 'region'; index: number; name: string }
  | { kind: 'entry'; e: FolioEntry };

interface Doc { hit: Hit; title: string; words: string[]; extra: string; strong?: Set<string>; weak?: string[] }

export class Search {
  private docs: Doc[];

  constructor(folio: Folio, lenses: LensLike[] = [], regions: RegionLike[] = []) {
    this.docs = Object.values(folio.entries).map((e) => {
      const title = fold(e.title);
      return { hit: { kind: 'entry', e }, title, words: wordsOf(title), extra: fold(`${e.laneName} ${e.region} ${e.endonym?.text ?? ''} ${e.endonym?.translit ?? ''} ${e.dates} ${e.role ?? ''} ${e.quote ? `${e.quote.speaker} ${e.quote.text}` : ''}`) } satisfies Doc;
    });
    // A lens answers to its own name and id ("war", "faith", "religion"), and, more quietly, to the words of its note.
    for (const lens of lenses) {
      const title = fold(lens.name);
      this.docs.push({ hit: { kind: 'lens', lens }, title, words: wordsOf(title), extra: '', strong: new Set([...wordsOf(title), ...wordsOf(fold(lens.id))].filter((w) => w.length > 2 && !LINKS.has(w))), weak: wordsOf(fold(lens.note)) });
    }
    regions.forEach((r, index) => {
      const title = fold(r.name);
      this.docs.push({ hit: { kind: 'region', index, name: r.name }, title, words: wordsOf(title), extra: '', strong: new Set([...wordsOf(title), ...wordsOf(fold(r.short ?? ''))].filter((w) => w.length > 2 && !LINKS.has(w)).flatMap((w) => [w, single(w)])) });
    });
  }

  /** Up to `limit` things, best first; `near` (the year on screen) settles ties in favour of what existed then. */
  find(text: string, opts: { limit?: number; near?: number } = {}): Hit[] {
    const q = fold(text.trim());
    if (!q) return [];
    const terms = wordsOf(q).filter((t, i, all) => all.length === 1 || !LINKS.has(t));
    if (!terms.length) return [];
    const scored: [number, Doc][] = [];
    for (const d of this.docs) {
      const score = d.strong ? this.named(d, terms) : this.entry(d, q, terms, opts.near);
      if (score > 0) scored.push([score, d]);
    }
    // An arrival or a treaty often has an event of the same name on its lane: once is enough.
    const seen = new Set<string>();
    return scored.sort((a, b) => b[0] - a[0]).map(([, d]) => d).filter((d) => {
      const key = `${d.hit.kind}|${d.title}|${d.hit.kind === 'entry' ? d.hit.e.years?.[0] : ''}`;
      return seen.has(key) ? false : !!seen.add(key);
    }).slice(0, opts.limit ?? 16).map((d) => d.hit);
  }

  /** A lens or a region: every word typed must be one of its words, or begin one; a lens may also be found by its note. */
  private named(d: Doc, terms: string[]): number {
    let score = 0;
    for (const t of terms) {
      const vs = forms(t).map(([v]) => v);
      const best = vs.some((v) => d.strong!.has(v)) ? 9 : vs.some((v) => v.length >= 3 && [...d.strong!].some((w) => w.startsWith(v))) ? 6
        : d.weak && vs.some((v) => v.length >= 4 && d.weak!.some((w) => w === v || w === `${v}s` || w.startsWith(v))) ? 3 : 0;
      if (!best) return 0;
      score += best;
    }
    // A region or a lens is a way into the whole chart: it goes before the things that merely share its name.
    return score + (d.hit.kind === 'region' ? 4 : 3);
  }

  private entry(d: Doc, q: string, terms: string[], near?: number): number {
    const e = (d.hit as Extract<Hit, { kind: 'entry' }>).e;
    let score = 0, named = true;
    for (const t of terms) {
      let best = 0, whole = false;
      for (const [v, cost] of forms(t)) {
        const f = fit(v, d.title, d.words, d.extra);
        if (f) best = Math.max(best, f - cost);
        if (f >= NAMES) whole = true;
      }
      if (!best) return 0;
      if (!whole) named = false;
      score += best;
    }
    if (terms.length > 1 && d.title.includes(q)) score += d.title === q || d.title === `the ${q}` ? 5 : 3;
    // Prefer the big things, and things you can see on the chart; a state the words name comes before what befell it.
    score += (5 - e.prominence) * 0.4 + (e.drawn ? 0.3 : 0) + (e.kind === 'lane' ? 1 + (named ? 3 : 0) : 0);
    if (near !== undefined && e.years && e.years[0] <= near && near <= e.years[1]) score += 0.6;
    return score;
  }
}
