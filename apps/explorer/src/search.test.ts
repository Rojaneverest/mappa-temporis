import { describe, expect, it } from 'vitest';
import type { Folio, FolioEntry } from '../../../packages/render/src/folio.ts';
import { Search, typedPeriod, typedYear, type Hit } from './search.ts';

describe('a typed year', () => {
  it('is read as people write it', () => {
    expect(typedYear('1492')).toBe(1492);
    expect(typedYear('500 bc')).toBe(-499);
    expect(typedYear('10,000 BCE')).toBe(-9999);
    expect(typedYear('117 AD')).toBe(117);
    expect(typedYear(' 1 bce ')).toBe(0);
  });
  it('is not seen where there is none', () => {
    for (const t of ['', '0', 'rome', 'henry 8', '1492 columbus', '123456']) expect(typedYear(t)).toBeNull();
  });
});

describe('a typed period', () => {
  it('is a century or a run of years, found by its middle', () => {
    expect(typedPeriod('5th century BCE')).toEqual({ year: -449, label: 'The 5th century BCE' });
    expect(typedPeriod('the 5th century')).toEqual({ year: 450, label: 'The 5th century' });
    expect(typedPeriod('15th c.')).toEqual({ year: 1450, label: 'The 15th century' });
    expect(typedPeriod('1 century')).toEqual({ year: 50, label: 'The 1st century' });
    expect(typedPeriod('1400s')).toEqual({ year: 1450, label: 'The 1400s' });
    expect(typedPeriod('the 1960s')).toEqual({ year: 1965, label: 'The 1960s' });
  });
  it('is not seen where there is none', () => {
    for (const t of ['', 'rome', '1492', '0s', '22nd century', 'century']) expect(typedPeriod(t)).toBeNull();
  });
});

const entry = (id: string, kind: FolioEntry['kind'], title: string, prominence: number, years: [number, number]): FolioEntry =>
  ({ id, kind, title, dates: '', years, region: 'Europe', laneId: kind === 'lane' ? id : '', laneName: '', prominence, drawn: true, sources: [], box: [0, 0, 1, 1] });
const folio = { entries: Object.fromEntries([
  entry('roman-republic', 'lane', 'Roman Republic', 1, [-508, -26]),
  entry('roman-empire', 'lane', 'Roman Empire', 1, [-26, 395]),
  entry('e-temple', 'event', 'Rome destroys the Second Temple', 2, [70, 70]),
  entry('mongol-empire', 'lane', 'Mongol Empire', 1, [1206, 1368]),
  entry('e-baghdad', 'event', 'Mongols sack Baghdad', 2, [1258, 1258]),
  entry('wari', 'lane', 'Wari', 2, [600, 1000]),
  entry('tp-air', 'turning-point', 'War in the air', 2, [1914, 1918]),
  entry('british-na', 'lane', 'British North America', 2, [1607, 1783]),
].map((e) => [e.id, e])), lanes: [], threads: [], plates: {}, pages: {} } as unknown as Folio;
const search = new Search(folio, [{ id: 'war', name: 'War & conquest', note: 'Battles, conquests and the empires they built and broke.', color: '#a33' }],
  [{ name: 'Europe' }, { name: 'The Americas', short: 'Americas' }]);
const named = (h: Hit) => (h.kind === 'entry' ? h.e.id : h.kind === 'lens' ? `lens:${h.lens.id}` : h.kind === 'region' ? `region:${h.name}` : String(h.year));

describe('finding', () => {
  it('names a state by its place: Rome finds the Roman lanes before what happened in Rome', () => {
    expect(search.find('Rome').map(named).slice(0, 2).sort()).toEqual(['roman-empire', 'roman-republic']);
    expect(search.find('Rome').map(named).indexOf('e-temple')).toBe(2);
  });
  it('settles a tie with the year on screen', () => {
    expect(search.find('Rome', { near: -100 }).map(named)[0]).toBe('roman-republic');
    expect(search.find('Rome', { near: 100 }).map(named)[0]).toBe('roman-empire');
  });
  it('reads a plural as its singular', () => {
    expect(search.find('Mongols').map(named)[0]).toBe('mongol-empire');
  });
  it('offers a lens by the word for its theme, and ranks whole words above the start of one', () => {
    const war = search.find('war').map(named);
    expect(war[0]).toBe('lens:war');
    expect(war.indexOf('tp-air')).toBeLessThan(war.indexOf('wari'));
  });
  it('offers a region before the things that only share its name', () => {
    expect(search.find('Europe').map(named)[0]).toBe('region:Europe');
    expect(search.find('america').map(named)[0]).toBe('region:The Americas');
  });
});
