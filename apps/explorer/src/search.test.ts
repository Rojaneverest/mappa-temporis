import { describe, expect, it } from 'vitest';
import type { Folio, FolioEntry } from '../../../packages/render/src/folio.ts';
import { Search, asked, shelfOf, slips, typedPeriod, typedYear, type Hit } from './search.ts';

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

const entry = (id: string, kind: FolioEntry['kind'], title: string, prominence: number, years: [number, number], more: Partial<FolioEntry> = {}): FolioEntry =>
  ({ id, kind, title, dates: `${years[0]} – ${years[1]}`, years, region: 'Europe', laneId: kind === 'lane' ? id : '', laneName: '', prominence, drawn: true, sources: [], box: [0, 0, 1, 1], ...more });
const EAST = { region: 'East Asia' };
const folio = { entries: Object.fromEntries([
  entry('roman-republic', 'lane', 'Roman Republic', 1, [-508, -26]),
  entry('roman-empire', 'lane', 'Roman Empire', 1, [-26, 395]),
  entry('e-temple', 'event', 'Rome destroys the Second Temple', 2, [70, 70]),
  entry('mongol-empire', 'lane', 'Mongol Empire', 1, [1206, 1368]),
  entry('e-baghdad', 'event', 'Mongols sack Baghdad', 2, [1258, 1258]),
  entry('wari', 'lane', 'Wari', 2, [600, 1000]),
  entry('tp-air', 'turning-point', 'War in the air', 2, [1914, 1918]),
  entry('british-na', 'lane', 'British North America', 2, [1607, 1783]),
  entry('c-ww2', 'conflict', 'The Second World War', 1, [1939, 1945]),
  entry('poland-1939', 'event', 'Germany invades Poland: the Second World War begins', 1, [1939, 1939]),
  entry('cuba-1962', 'event', 'The Cuban Missile Crisis — the closest the world came to nuclear war', 2, [1962, 1962]),
  entry('p-caesar', 'person', 'Julius Caesar', 2, [-99, -43]),
  entry('e-alesia', 'event', 'Vercingetorix surrenders to Caesar at Alesia', 3, [-51, -51]),
  entry('han', 'lane', 'Han dynasty', 1, [-201, 220], { ...EAST, endonym: { text: '漢', translit: 'Hàn' } }),
  entry('e-envoys', 'event', 'Parthia and Han China exchange envoys', 3, [-114, -114], EAST),
  entry('song', 'lane', 'Song dynasty', 1, [960, 1279], EAST),
  entry('prc', 'lane', "People's Republic of China", 1, [1949, 2026], EAST),
  entry('england', 'lane', 'Kingdom of England', 2, [927, 1707]),
  entry('e-columbus', 'event', 'Columbus sails west for Castile', 1, [1492, 1492]),
  entry('al-andalus', 'lane', 'Al-Andalus', 1, [711, 1492]),
  entry('byzantium', 'lane', 'Eastern Roman Empire (Byzantium)', 1, [395, 1453]),
].map((e) => [e.id, e])), lanes: [], threads: [], plates: {}, pages: {} } as unknown as Folio;
const search = new Search(folio, [{ id: 'war', name: 'War & conquest', note: 'Battles, conquests and the empires they built and broke.', color: '#a33' }],
  [{ name: 'Europe' }, { name: 'The Americas', short: 'Americas' }]);
const named = (h: Hit) => (h.kind === 'entry' ? h.e.id : h.kind === 'lens' ? `lens:${h.lens.id}` : h.kind === 'region' ? `region:${h.name}` : String(h.year));

describe('finding', () => {
  it('names a state by its place: Rome finds the Roman lanes before what happened in Rome', () => {
    expect(search.find('Rome').map(named).slice(0, 2).sort()).toEqual(['roman-empire', 'roman-republic']);
    const rome = search.find('Rome').map(named);
    expect(rome.indexOf('e-temple')).toBeGreaterThan(rome.indexOf('byzantium'));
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

describe('finding what people really type', () => {
  it('reads an abbreviation or a number as the name: WWII, World War 2 and the Second World War agree', () => {
    const second = search.find('Second World War').map(named);
    expect(second[0]).toBe('c-ww2');
    for (const q of ['WWII', 'WW2', 'World War 2', 'world war II', 'the 2nd World War']) expect(search.find(q).map(named)).toEqual(second);
    expect(second).not.toContain('cuba-1962');
  });
  it('mends a slip of the hand, and says so', () => {
    const look = search.look('Julius Ceasar');
    expect(look.mended).toBe('julius caesar');
    expect(named(look.found[0]!.hit)).toBe('p-caesar');
    expect(search.look('Ceaser').found.map((f) => named(f.hit))).toContain('e-alesia');
    expect(search.look('Julius Caesar').mended).toBeUndefined();
  });
  it('finds a dynasty by its country, before an event that names both', () => {
    expect(search.find('Han China').map(named).slice(0, 2)).toEqual(['han', 'e-envoys']);
  });
  it('finds a state by another name for it', () => {
    expect(search.find('Byzantine').map(named)[0]).toBe('byzantium');
    expect(search.find('HRE').map(named)).toEqual([]);
  });
  it('finds a native name as written', () => {
    expect(search.find('漢').map(named)[0]).toBe('han');
    expect(search.find('Hàn').map(named)[0]).toBe('han');
  });
  it('leaves out a word that finds nothing, and says which', () => {
    const look = search.look('Tudor England');
    expect(look.dropped).toEqual(['tudor']);
    expect(named(look.found[0]!.hit)).toBe('england');
  });
  it('answers a plain question by its subject, and a year by what happened in it', () => {
    expect(search.find('who was Julius Caesar').map(named)[0]).toBe('p-caesar');
    expect(search.find('what happened in 1492').map(named)).toEqual(['e-columbus']);
    expect(search.find('1492').map(named)).toEqual(['e-columbus']);
  });
  it('finds a land at a year among the states of that time', () => {
    const look = search.look('China in 1200');
    expect(look.year).toBe(1200);
    expect(named(look.found[0]!.hit)).toBe('song');
    expect(look.found.map((f) => named(f.hit)).indexOf('prc')).toBeGreaterThan(0);
  });
  it('sorts what it finds onto shelves', () => {
    expect(search.find('Rome').map((h) => shelfOf(h))[0]).toBe('states');
    expect(shelfOf({ kind: 'region', index: 0, name: 'Europe' })).toBe('ways');
    expect(shelfOf(search.find('Julius Caesar')[0]!)).toBe('lives');
  });
});

describe('a question', () => {
  it('is read for its subject and its year', () => {
    expect(asked('What happened in 1492?')).toEqual({ subject: '1492', year: 1492 });
    expect(asked('China in 1200')).toEqual({ subject: 'china', year: 1200 });
    expect(asked('the world in 500 BCE')).toEqual({ subject: '500 bce', year: -499 });
    expect(asked('Rome around 100 CE')).toEqual({ subject: 'rome', year: 100 });
    expect(asked('the world wars')).toEqual({ subject: 'the world wars', year: null });
  });
});

describe('a slip', () => {
  it('counts a swapped pair once', () => {
    expect(slips('ceasar', 'caesar', 2)).toBe(1);
    expect(slips('ghengis', 'genghis', 2)).toBe(2);
    expect(slips('rome', 'carthage', 2)).toBe(3);
  });
});
