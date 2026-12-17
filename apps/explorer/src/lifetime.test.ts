import { describe, expect, it } from 'vitest';
import type { Folio, FolioEntry } from '../../../packages/render/src/folio.ts';
import { birthYear, lifetimeFacts } from './lifetime.ts';

const entry = (id: string, kind: FolioEntry['kind'], years: [number, number], prominence = 2, dates = String(years[0])) =>
  ({ id, kind, title: id, dates, years, prominence, region: '', laneId: '', laneName: '', drawn: true, sources: [], box: [0, 0, 0, 0] }) as FolioEntry;
const folio = (...es: FolioEntry[]): Folio => ({ entries: Object.fromEntries(es.map((e) => [e.id, e])), lanes: [], threads: [], plates: {}, pages: {} });

describe('your lifetime', () => {
  it('accepts only a year someone alive could be born in', () => {
    expect(birthYear('1990', 2026)).toBe(1990);
    expect(birthYear(' 1990 ', 2026)).toBe(1990);
    for (const bad of ['', '90', '1066', '2026', '2030', '19900', 'abcd']) expect(birthYear(bad, 2026)).toBeNull();
  });
  it('finds what happened since, and what was as far back at birth', () => {
    const f = lifetimeFacts(folio(entry('dna', 'event', [1953, 1953]), entry('wall', 'event', [1989, 1989]), entry('mandela-votes', 'event', [1994, 1994]), entry('faint', 'event', [2000, 2000], 4), entry('rounded', 'event', [1995, 1995], 2, 'c. 1995')), 1990, 2026);
    expect(f.age).toBe(36);
    expect(f.events.map((e) => e.id)).toEqual(['mandela-votes']);
    expect(f.mirror?.id).toBe('dna');
  });
  it('lists people who were alive at the birth and have died since', () => {
    const f = lifetimeFacts(folio(entry('mandela', 'person', [1918, 2013], 1), entry('gone', 'person', [1900, 1980]), entry('living', 'person', [1950, 2026])), 1990, 2026);
    expect(f.shared.map((s) => [s.person.id, s.until])).toEqual([['mandela', 23]]);
  });
});
