// Finding things: every lane, event, person, voice, object and thread in the Folio, including the ones kept
// off the canvas, and any year. Small enough to search in memory, instantly. (The field is in contents.ts.)
import type { Folio, FolioEntry } from '../../../packages/render/src/folio.ts';

const fold = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '');

interface Doc { e: FolioEntry; title: string; words: string[]; extra: string }

/** A typed year ("1492", "500 bc", "10,000 BCE") as an astronomical year, if it is one. */
export function typedYear(text: string): number | null {
  const m = /^\s*(\d{1,2},\d{3}|\d{1,5})\s*(bce?|ce|ad)?\s*$/i.exec(text);
  if (!m) return null;
  const n = Number(m[1]!.replace(',', ''));
  if (!n) return null;
  return /^b/i.test(m[2] ?? '') ? 1 - n : n;
}

export class Search {
  private docs: Doc[];

  constructor(folio: Folio) {
    this.docs = Object.values(folio.entries).map((e) => {
      const title = fold(e.title);
      return { e, title, words: title.split(/[^a-z0-9]+/).filter(Boolean), extra: fold(`${e.laneName} ${e.region} ${e.endonym?.text ?? ''} ${e.endonym?.translit ?? ''} ${e.dates} ${e.role ?? ''} ${e.quote ? `${e.quote.speaker} ${e.quote.text}` : ''}`) };
    });
  }

  find(text: string, limit = 16): FolioEntry[] {
    const q = fold(text.trim());
    if (!q) return [];
    const terms = q.split(/\s+/);
    const scored: [number, Doc][] = [];
    for (const d of this.docs) {
      let score = 0;
      for (const t of terms) {
        if (d.title.startsWith(t)) score += 6;
        else if (d.words.some((w) => w.startsWith(t))) score += 4;
        else if (d.title.includes(t)) score += 2;
        else if (d.extra.includes(t)) score += 1;
        else { score = 0; break; }
      }
      if (!score) continue;
      // Prefer the big things, and things you can see on the chart.
      score += (5 - d.e.prominence) * 0.4 + (d.e.kind === 'lane' ? 1 : 0) + (d.e.drawn ? 0.3 : 0);
      scored.push([score, d]);
    }
    // An arrival or a treaty often has an event of the same name on its lane: once is enough.
    const seen = new Set<string>();
    return scored.sort((a, b) => b[0] - a[0]).map(([, d]) => d).filter((d) => { const key = `${d.title}|${d.e.years?.[0]}`; return seen.has(key) ? false : !!seen.add(key); }).slice(0, limit).map((d) => d.e);
  }
}
