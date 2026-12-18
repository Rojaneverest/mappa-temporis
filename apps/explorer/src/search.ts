// Finding things: every lane, event, person, voice, object and thread in the Folio (including the ones kept off the
// canvas), the lenses, the regions of the chart, and any year or period. Small enough to search in memory, instantly.
// It forgives what people really type: abbreviations ("WWII"), other spellings ("Peking", "Moghul"), slips of the
// hand ("Julius Ceasar"), a dynasty named with its country ("Han China") and plain questions ("who was Akbar").
// (The field is in contents.ts.)
import type { Folio, FolioEntry } from '../../../packages/render/src/folio.ts';

/** Lower case, without accents or apostrophes: "Kievan Rus'" is "kievan rus", "Hàn" is "han". */
export const fold = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/['’ʻʼ`]/g, '');
/** Words in any script: a native name (漢, Ῥώμη) is looked for as typed. */
const wordsOf = (s: string) => s.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
/** Words that only join others: not looked for on their own, and not what a lens or region is called. */
const LINKS = new Set(['the', 'of', 'and', 'in', 'a', 'history']);

/** A place as people name it, and the forms the chart's lanes use for it ("Rome" for the Roman Empire). */
const FORMS: Record<string, string[]> = {
  rome: ['roman'], china: ['chinese'], greece: ['greek'], france: ['french', 'frankish'], england: ['english'], britain: ['british'],
  spain: ['spanish'], turkey: ['turkish', 'ottoman'], germany: ['german'], netherlands: ['dutch'], holland: ['dutch'],
  byzantium: ['byzantine'], arabia: ['arab'], persia: ['persian', 'iran'], iran: ['persian'], egypt: ['egyptian'], japan: ['japanese'],
  india: ['indian'], korea: ['korean'], russia: ['russian'], mongolia: ['mongol'], maya: ['mayan'], inca: ['incan'], aztec: ['mexica'],
};
// And back again: "Chinese" finds China, "Ottoman" finds Turkey.
for (const [place, kin] of Object.entries(FORMS)) for (const k of kin) (FORMS[k] ??= []).includes(place) || FORMS[k]!.push(place);

/** The same name spelled another way: older romanisations and other transliterations, as the chart writes them. */
const SPELLED: Record<string, string[]> = {
  sung: ['song'], chou: ['zhou'], chin: ['qin'], ching: ['qing'], mogul: ['mughal'], moghul: ['mughal'], mughul: ['mughal'],
  chinggis: ['genghis'], chingis: ['genghis'], jenghiz: ['genghis'], tamerlane: ['timur'], tamburlaine: ['timur'],
  mohammed: ['muhammad'], mohammad: ['muhammad'], muhammed: ['muhammad'], mahomet: ['muhammad'], koran: ['quran'], moslem: ['muslim'],
  byzantine: ['byzantium'], kongzi: ['confucius'], mengzi: ['mencius'], laotzu: ['laozi'], inka: ['inca'], norse: ['vikings'], norsemen: ['vikings'],
  nippon: ['japan'], cathay: ['china'], hindustan: ['india'], muscovy: ['russia'], suleyman: ['suleiman'], mehmet: ['mehmed'], salahuddin: ['saladin'],
};
/** Places that have changed their names: either finds the other. */
for (const [a, b] of [['peking', 'beijing'], ['nanking', 'nanjing'], ['canton', 'guangzhou'], ['bombay', 'mumbai'], ['calcutta', 'kolkata'],
  ['madras', 'chennai'], ['constantinople', 'istanbul'], ['siam', 'thailand'], ['burma', 'myanmar'], ['kiev', 'kyiv'], ['edo', 'tokyo'],
  ['formosa', 'taiwan'], ['dahomey', 'benin'], ['abyssinia', 'ethiopia'], ['saigon', 'vietnam'], ['batavia', 'jakarta']] as const) {
  (SPELLED[a] ??= []).push(b);
  (SPELLED[b] ??= []).push(a);
}

/** Countries and lands, and the region of the chart they lie in: "Ming China" is the Ming dynasty of East Asia. */
const PLACES: Record<string, string> = {};
for (const [region, places] of Object.entries({
  'east asia': 'china chinese japan japanese korea korean manchuria taiwan',
  'south asia': 'india indian pakistan bengal nepal tibet tibetan',
  'the mediterranean & near east': 'persia persian iran egypt egyptian iraq mesopotamia syria anatolia turkey israel palestine levant arabia arab judea babylon assyria lebanon',
  europe: 'england english britain british france french germany german italy italian spain spanish poland russia russian greece greek scotland ireland portugal netherlands scandinavia hungary austria',
  'the americas': 'mexico peru brazil canada andes andean mesoamerica caribbean',
  africa: 'mali ethiopia nigeria congo sahara sahel zimbabwe kenya sudan morocco',
  'southeast asia': 'vietnam thailand cambodia indonesia java burma malaysia philippines',
  'the steppe & central asia': 'mongolia kazakhstan siberia afghanistan uzbekistan',
  oceania: 'australia polynesia hawaii zealand',
})) for (const p of places.split(' ')) PLACES[p] = region;

/**
 * Names written as several words, or as letters: each typed form, and how the chart says it (with what that costs,
 * when the chart's word is a neighbour rather than the same thing). A form starting with ^ counts only as the whole
 * question, so "us" is the United States but "Jesus" is not.
 */
const SAME: [string[], [string, number][]][] = [
  [['wwii', 'ww2', 'ww ii', 'world war 2', 'world war ii', 'world war two', '2nd world war', 'second world war'], [['second world war', 0]]],
  [['wwi', 'ww1', 'ww i', 'world war 1', 'world war i', 'world war one', '1st world war', 'first world war', 'great war'], [['first world war', 0]]],
  [['ussr', 'soviet union', 'soviets'], [['soviet union', 0], ['russia', 1]]],
  [['usa', 'united states of america', '^us', '^the us', '^america'], [['united states', 0]]],
  [['uk', 'great britain', '^gb'], [['united kingdom', 0]]],
  [['hre'], [['holy roman empire', 0]]],
  [['prc', 'communist china', 'red china'], [['peoples republic of china', 0]]],
  [['roc', 'nationalist china'], [['republic of china', 0]]],
  [['eu'], [['european union', 0]]],
  [['drc', 'zaire'], [['dr congo', 0]]],
  [['byzantine empire', 'byzantium'], [['eastern roman empire', 0]]],
  [['ancient egypt', 'pharaohs', 'pharaonic egypt'], [['egypt', 0], ['old kingdom egypt', 1], ['new kingdom egypt', 1]]],
  [['ancient greece', 'classical greece'], [['greek city states', 0], ['athens', 1]]],
  [['ancient rome'], [['roman republic', 0], ['roman empire', 0]]],
  [['fall of rome', 'fall of the roman empire', 'rome falls', 'rome fall', 'rome fell'], [['western roman empire', 0]]],
  [['lao tzu', 'lao tse'], [['laozi', 0]]],
  [['mao tse tung', 'chairman mao'], [['mao zedong', 0]]],
  [['ceylon'], [['sri lanka', 0]]],
  [['new zealand'], [['aotearoa new zealand', 0]]],
  [['mesoamerica'], [['maya', 1], ['aztec empire', 1], ['olmecs', 1]]],
  [['bubonic plague'], [['black death', 0]]],
];
/** A question asked of the index: only its subject is looked for ("who was Julius Caesar", "what happened in 1492"). */
const ASKING = /^(?:(?:who|what|where|when|which|how)(?: (?:is|was|were|are|did|do|does|happened|happening|ruled|lived|began|begin|started))*|tell me about|show me|find|look up|the world(?= (?:in|around|during|at) ))\s+/;
/** "China in 1200", "Rome around 100 CE": a subject, and the year to look for it in. */
const AT_YEAR = /^(.*?)\s*\b(?:in|around|about|during|at|c|circa|by)\s+(\d{1,2},\d{3}|\d{1,5})\s*(bce?|ce|ad)?$/;

/** Without a plural s: "Mongols", "Vikings", "Americas". */
const single = (w: string) => (w.length > 4 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w);

/**
 * The ways a typed word may stand in a name, each with what it costs: itself and its singular for nothing, another
 * spelling a little, the forms above a little more, so that "China" finds the People's Republic before "Chinese
 * rule in the north".
 */
function forms(t: string): [string, number][] {
  const out: [string, number][] = [[t, 0]];
  if (single(t) !== t) out.push([single(t), 0]);
  for (const [f] of out.slice()) for (const g of SPELLED[f] ?? []) out.push([g, 1]);
  for (const [f, c] of out.slice()) for (const g of FORMS[f] ?? []) out.push([g, c + 2]);
  return out;
}

/** Edit distance with a swapped pair counted as one slip ("ceasar"); gives up past `max`. */
export function slips(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let older: number[] = [], prev = Array.from({ length: b.length + 1 }, (_, j) => j), cur: number[] = [];
  for (let i = 1; i <= a.length; i++) {
    cur = [i];
    let low = i;
    for (let j = 1; j <= b.length; j++) {
      let v = Math.min(prev[j]! + 1, cur[j - 1]! + 1, prev[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, older[j - 2]! + 1);
      cur[j] = v;
      low = Math.min(low, v);
    }
    if (low > max) return max + 1;
    [older, prev] = [prev, cur];
  }
  return prev[b.length]!;
}

/**
 * How well one typed word stands in a name: the whole name, its first word, a whole word anywhere (all three "name"
 * it), then the start of the name or of a word, then anywhere in it, then only in what is said about it.
 */
const NAMES = 6, CONTEXT = 4;
const NUMBER = /^\d+$/;
function fit(v: string, d: Doc): number {
  // A number is a whole number or nothing: the 2 of "World War 2" is not the 2 in 1962.
  if (NUMBER.test(v)) return d.words.includes(v) ? NAMES : (d.numbers ??= new Set(d.extra.match(/\d+/g) ?? [])).has(v) ? 1 : 0;
  if (d.title === v) return 10;
  if (d.words[0] === v || d.stems[0] === v) return 8;
  if (d.words.includes(v) || d.stems.includes(v)) return NAMES;
  if (d.title.startsWith(v)) return 5;
  if (d.words.some((w) => w.startsWith(v))) return 4;
  if (d.title.includes(v)) return 2;
  return d.extra.includes(v) ? 1 : 0;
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

/**
 * What a question is about, and the year it names if it names one: "what happened in 1492" is 1492, "China in 1200"
 * is China at 1200, "who was Akbar" is Akbar. Anything else is itself.
 */
export function asked(text: string): { subject: string; year: number | null } {
  let t = text.trim().toLowerCase().replace(/[?!.]+$/, '').replace(/\s+/g, ' ');
  t = t.replace(ASKING, '').replace(/^(?:in|around|during|at) (?=\d|the )/, '');
  const m = AT_YEAR.exec(t);
  if (m && m[1]) return { subject: m[1], year: typedYear(`${m[2]} ${m[3] ?? ''}`) };
  return { subject: t, year: typedYear(t) };
}

export interface LensLike { id: string; name: string; note: string; color: string }
export interface RegionLike { name: string; short?: string }

export type Hit =
  | { kind: 'year'; year: number; label?: string }
  | { kind: 'lens'; lens: LensLike }
  | { kind: 'region'; index: number; name: string }
  | { kind: 'entry'; e: FolioEntry };

/** The shelves the index sorts its finds onto. */
export type Shelf = 'ways' | 'states' | 'events' | 'lives' | 'pictures';
export const SHELVES: Record<Shelf, string> = { ways: 'Regions & themes', states: 'States & peoples', events: 'Events', lives: 'Lives & voices', pictures: 'Pictures' };
export function shelfOf(h: Hit): Shelf {
  if (h.kind !== 'entry') return 'ways';
  const k = h.e.kind;
  return k === 'lane' || k === 'zone' || k === 'movement' ? 'states' : k === 'thread' || k === 'era' ? 'ways'
    : k === 'person' || k === 'voice' || k === 'daily' ? 'lives' : k === 'image' ? 'pictures' : 'events';
}

export interface Found { hit: Hit; score: number }
export interface Look {
  found: Found[];
  /** The words that were looked for instead, when some typed ones are not in the atlas ("julius caesar"). */
  mended?: string;
  /** When nothing is found: other things to type that would find something. */
  perhaps?: string[];
  /** Typed words that find nothing, and were left out. */
  dropped?: string[];
  /** A year the question named ("China in 1200"). */
  year?: number;
}

interface Doc { hit: Hit; title: string; words: string[]; stems: string[]; extra: string; numbers?: Set<string>; context?: Set<string>; lands?: Set<string>; strong?: Set<string>; weak?: string[] }

export class Search {
  private docs: Doc[];
  /** Every word a name in the atlas is made of, with how often it is used: what a slip is mended towards. */
  private vocab = new Map<string, number>();
  private sorted: string[] = [];

  constructor(folio: Folio, lenses: LensLike[] = [], regions: RegionLike[] = []) {
    const doc = (hit: Hit, name: string, extra = ''): Doc => {
      const title = fold(name), words = wordsOf(title);
      return { hit, title, words, stems: words.map(single), extra };
    };
    const lands = new Map<string, string[]>();
    for (const [p, r] of Object.entries(PLACES)) lands.set(r, [...(lands.get(r) ?? []), p]);
    this.docs = Object.values(folio.entries).map((e) => {
      const d = doc({ kind: 'entry', e }, e.title, fold(`${e.laneName} ${e.region} ${e.endonym?.text ?? ''} ${e.endonym?.translit ?? ''} ${e.dates} ${e.role ?? ''} ${e.quote ? `${e.quote.speaker} ${e.quote.text}` : ''}`));
      // What is said about a state or an event places it: "Han China" is the Han dynasty, whose note speaks of China.
      d.lands = new Set([...wordsOf(fold(e.region)), ...(lands.get(fold(e.region)) ?? [])]);
      d.context = new Set([...wordsOf(fold(`${e.note ?? ''} ${e.laneName}`)).flatMap((w) => [w, single(w)]), ...d.lands]);
      return d;
    });
    // A lens answers to its own name and id ("war", "faith", "religion"), and, more quietly, to the words of its note.
    for (const lens of lenses) {
      const d = doc({ kind: 'lens', lens }, lens.name);
      d.strong = new Set([...d.words, ...wordsOf(fold(lens.id))].filter((w) => w.length > 2 && !LINKS.has(w)));
      d.weak = wordsOf(fold(lens.note));
      this.docs.push(d);
    }
    regions.forEach((r, index) => {
      const d = doc({ kind: 'region', index, name: r.name }, r.name);
      d.strong = new Set([...d.words, ...wordsOf(fold(r.short ?? ''))].filter((w) => w.length > 2 && !LINKS.has(w)).flatMap((w) => [w, single(w)]));
      this.docs.push(d);
    });
    const count = (w: string) => this.vocab.set(w, (this.vocab.get(w) ?? 0) + 1);
    for (const d of this.docs) {
      for (const w of d.words) count(w);
      if (d.hit.kind === 'entry') for (const w of wordsOf(fold(`${d.hit.e.endonym?.translit ?? ''}`))) count(w);
    }
    for (const w of [...Object.keys(FORMS), ...Object.keys(SPELLED), ...SAME.flatMap(([from]) => from.flatMap((f) => wordsOf(f)))]) count(w);
    this.sorted = [...this.vocab.keys()].sort();
  }

  /** Up to `limit` things, best first; `near` (the year on screen) settles ties in favour of what existed then. */
  find(text: string, opts: { limit?: number; near?: number } = {}): Hit[] {
    return this.look(text, opts).found.map((f) => f.hit);
  }

  /** Everything found, with how well, and what was looked for instead of what was typed. */
  look(text: string, opts: { limit?: number; near?: number } = {}): Look {
    const { subject, year } = asked(text);
    const flat = wordsOf(fold(subject)).join(' ').replace(/\b(?:[a-z] )+[a-z]\b/g, (m) => m.replace(/ /g, ''));
    if (!flat) return { found: [] };
    const near = year ?? opts.near, out: Look = { found: [] };
    // "China in 1200" asks about a year; "1492" is only a year, and things dated then are found by their dates.
    const at = year !== null && typedYear(subject) === null;
    if (year !== null) out.year = year;
    if (year !== null && !at) {
      // Only a year: what happened in it, the great things first.
      out.found = this.docs.filter((d) => d.hit.kind === 'entry' && d.hit.e.years?.[0] === year && d.hit.e.kind !== 'lane')
        .map((d) => ({ hit: d.hit, score: 5 - (d.hit as Extract<Hit, { kind: 'entry' }>).e.prominence }))
        .sort((a, b) => b.score - a.score).slice(0, opts.limit ?? 16);
      return out;
    }
    let found = this.score(flat, near, at);
    const typed = flat.split(' ');
    if (!found.length) {
      // Nothing for those words: mend the ones the atlas does not know into the nearest it does, and look again.
      const mended = typed.map((t, i) => this.mend(t, i === typed.length - 1) ?? t);
      if (mended.some((m, i) => m !== typed[i])) {
        found = this.score(mended.join(' '), near, at, true);
        if (found.length) out.mended = mended.join(' ');
      }
    }
    if (!found.length && typed.length > 1) {
      // Still nothing: leave out the words that find nothing even alone ("Tudor England" is England).
      const kept = typed.filter((t) => LINKS.has(t) || this.score(t, near, at).length);
      if (kept.some((t) => !LINKS.has(t)) && kept.length < typed.length) {
        found = this.score(kept.join(' '), near, at);
        if (found.length) { out.mended = kept.join(' '); out.dropped = typed.filter((t) => !kept.includes(t)); }
      }
    }
    if (!found.length) out.perhaps = this.perhaps(typed, near);
    // An arrival or a treaty often has an event of the same name on its lane: once is enough.
    const seen = new Set<string>();
    out.found = found.filter(({ hit }) => {
      const key = `${hit.kind}|${hit.kind === 'entry' ? fold(hit.e.title) : hit.kind === 'lens' ? hit.lens.id : hit.kind === 'region' ? hit.index : ''}|${hit.kind === 'entry' ? hit.e.years?.[0] : ''}`;
      return seen.has(key) ? false : !!seen.add(key);
    }).slice(0, opts.limit ?? 16);
    return out;
  }

  /** The other ways to say these words ("wwii" as "second world war"), each with what it costs. */
  private variants(flat: string): [string, number][] {
    const out: [string, number][] = [[flat, 0]];
    for (const [from, to] of SAME) for (const f of from) {
      const whole = f.startsWith('^'), p = whole ? f.slice(1) : f;
      if (whole ? flat !== p : !` ${flat} `.includes(` ${p} `)) continue;
      for (const [t, cost] of to) out.push([whole ? t : ` ${flat} `.replace(` ${p} `, ` ${t} `).trim(), cost]);
    }
    return out;
  }

  private score(flat: string, near?: number, at = false, strict = false): Found[] {
    const best = new Map<Doc, number>();
    for (const [q, cost] of this.variants(flat)) {
      const terms = q.split(' ').filter((t, _, all) => all.length === 1 || !LINKS.has(t));
      if (!terms.length) continue;
      for (const d of this.docs) {
        const named = d.strong ? this.named(d, terms) : 0;
        // A region asked about at a year ("Europe in 1500") is the answer itself.
        const s = (d.strong ? named + (named && at && d.hit.kind === 'region' ? 6 : 0) : this.entry(d, q, terms, near, at, strict)) - cost;
        if (s > 0 && s > (best.get(d) ?? 0)) best.set(d, s);
      }
    }
    return [...best].sort((a, b) => b[1] - a[1]).map(([d, score]) => ({ hit: d.hit, score }));
  }

  /** The word in the atlas nearest a typed one it does not know, if one is near enough to be a slip. */
  private mend(t: string, last: boolean): string | null {
    if (t.length < 4 || /\d/.test(t) || this.vocab.has(t) || this.vocab.has(single(t)) || this.begins(t, last)) return null;
    const max = t.length >= 6 ? 2 : 1;
    let best: string | null = null, bestD = max + 1, bestN = 0;
    for (const [w, n] of this.vocab) {
      if (w.length < 3 || Math.abs(w.length - t.length) > max) continue;
      const n0 = slips(t, w, max);
      if (n0 > max) continue;
      const d = n0 - (w[0] === t[0] ? 0.5 : 0);
      if (d < bestD || (d === bestD && n > bestN)) [best, bestD, bestN] = [w, d, n];
    }
    return best;
  }

  /** For a question that finds nothing: the same words with the strangest one swapped for names it is like. */
  private perhaps(typed: string[], near?: number): string[] {
    const odd = typed.filter((t) => !LINKS.has(t) && !/\d/.test(t) && !this.score(t, near).length).sort((a, b) => b.length - a.length)[0];
    if (!odd || odd.length < 3) return [];
    const max = Math.max(2, Math.ceil(odd.length / 3));
    return [...this.vocab].filter(([w]) => w.length >= 3 && Math.abs(w.length - odd.length) <= max)
      .map(([w, n]) => [w, slips(odd, w, max) - (w[0] === odd[0] ? 0.5 : 0) - Math.min(n, 20) / 100] as const)
      .filter(([, d]) => d <= max).sort((a, b) => a[1] - b[1]).slice(0, 6)
      .map(([w]) => typed.map((t) => (t === odd ? w : t)).join(' ')).filter((q) => this.score(q, near).length).slice(0, 3);
  }

  /** Whether some word in the atlas begins with this one (it may still be being typed). */
  private begins(t: string, last: boolean): boolean {
    if (!last && t.length < 5) return false;
    let lo = 0, hi = this.sorted.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (this.sorted[mid]! < t) lo = mid + 1; else hi = mid; }
    return !!this.sorted[lo]?.startsWith(t);
  }

  /** A lens or a region: every word typed must be one of its words, or begin one; a lens may also be found by its note. */
  private named(d: Doc, terms: string[]): number {
    let score = 0;
    for (const t of terms) {
      const vs = forms(t).map(([v]) => v);
      const best = vs.some((v) => d.strong!.has(v)) ? 9 : vs.some((v) => v.length >= 3 && [...d.strong!].some((w) => w.startsWith(v))) ? 6
        : d.hit.kind === 'region' && vs.some((v) => PLACES[v] === d.title) ? 5
        : d.weak && vs.some((v) => v.length >= 4 && d.weak!.some((w) => w === v || w === `${v}s` || w.startsWith(v))) ? 3 : 0;
      if (!best) return 0;
      score += best;
    }
    // A region or a lens is a way into the whole chart: it goes before the things that merely share its name.
    return score + (d.hit.kind === 'region' ? 4 : 3);
  }

  /**
   * A thing in the Folio. Every typed word must stand in its name or in what it is called elsewhere; one may instead
   * place it ("Han China"), unless the words were mended (`strict`). Asked about a year ("China in 1200"), a state
   * of that time is found by its land alone.
   */
  private entry(d: Doc, q: string, terms: string[], near?: number, at = false, strict = false): number {
    const e = (d.hit as Extract<Hit, { kind: 'entry' }>).e;
    let score = 0, named = true, direct = false;
    const alive = !!(near !== undefined && e.years && e.years[0] <= near && near <= e.years[1]);
    const atYear = at && e.kind === 'lane' && alive;
    for (const t of terms) {
      let best = 0, whole = false, placed = false;
      for (const [v, cost] of forms(t)) {
        const f = fit(v, d);
        if (f) best = Math.max(best, f - cost);
        if (f - cost > 0) direct = true;
        if (f >= NAMES) whole = true;
        // Not in the name, but in what is said of it: "China" for the Han dynasty.
        else if (!strict && f <= 1 && v.length >= 4 && (atYear ? d.lands : d.context)?.has(v)) placed = true;
      }
      if (placed && best < CONTEXT) best = CONTEXT;
      if (!best) return 0;
      if (!whole && !placed) named = false;
      score += best;
    }
    if (!direct && !atYear) return 0;
    if (terms.length > 1 && d.title.includes(q)) score += d.title === q || d.title === `the ${q}` ? 5 : 3;
    // Prefer the big things, and things you can see on the chart; a state the words name comes before what befell it.
    score += (5 - e.prominence) * 0.4 + (e.drawn ? 0.3 : 0) + (e.kind === 'lane' ? 1 + (named ? 3 : 0) : 0);
    // A year asked for is the point of the question; the year on screen only settles ties.
    if (at) score += alive ? 6 : -4;
    else if (alive) score += 0.6;
    return score;
  }
}
