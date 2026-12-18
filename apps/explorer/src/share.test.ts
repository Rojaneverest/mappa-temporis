import { describe, expect, it } from 'vitest';
import { readPlace, writePlace, type Known, type Place } from './share.ts';

const known: Known = {
  page: (id) => ['han', 'roman-empire', 'credits', 'lifetime'].includes(id) || /^meanwhile:-?\d+$/.test(id),
  lens: (id) => ['war', 'power'].includes(id),
  colours: (lens) => (lens === 'power' ? ['#B8392D', '#3A6EA5'] : []),
  thread: (id) => ['silk-road', 'paper'].includes(id),
  lane: (id) => ['han', 'roman-empire'].includes(id),
  age: (id) => id === 'era:classical',
  width: 120000,
  height: 60000,
};

describe('the address of a view', () => {
  it('restores the second set of borders, including 1 BCE, only for open maps', () => {
    for (const comparisonYear of [-43, 0, 2024]) {
      const place: Place = { map: 'large', comparisonYear };
      expect(readPlace(writePlace(place), known)).toEqual(place);
    }
    for (const s of ['m=large&borders=NaN', 'm=small&borders=9000', 'm=folded&borders=1']) expect(readPlace(s, known).comparisonYear).toBeUndefined();
  });
  it('keeps an old link as it was', () => {
    const old = 'v=40000,22600,3.00&s=han&at=103848,34270';
    expect(readPlace(old, known)).toEqual({ view: { cx: 40000, cy: 22600, z: 3 }, page: 'han', at: '103848,34270' });
    expect(writePlace(readPlace(old, known))).toBe(old);
  });
  it('carries a comparison, a lens, threads, a followed thread, the map and an age, and reads them back', () => {
    const place: Place = { view: { cx: 50000, cy: 23000, z: 4 }, page: 'han', at: '1,2', lens: 'power', only: '#3A6EA5', threads: ['silk-road'], follow: 'silk-road', beside: 'roman-empire', map: 'small', age: 'era:classical', world: { lon: 80, lat: 30, z: 2 } };
    const hash = writePlace(place);
    expect(hash).toBe('v=50000,23000,4.00&s=han&at=1,2&l=power&o=3A6EA5&t=silk-road&f=silk-road&b=roman-empire&m=small&a=era:classical&w=80.0,30.0,2.00');
    expect(readPlace(hash, known)).toEqual(place);
  });
  it('drops what this chart does not hold, and what is not a number', () => {
    const p = readPlace('v=1,NaN,3&s=atlantis&l=astrology&t=silk-road,nowhere&f=nowhere&b=atlantis&m=huge&a=era:future&w=0,0,x', known);
    expect(p).toEqual({ lens: null, threads: ['silk-road'], follow: null, beside: null, age: null });
  });
  it('keeps the camera on the chart', () => {
    expect(readPlace('v=-5,9e9,1e9', known).view).toEqual({ cx: 0, cy: 60000, z: 1e4 });
    expect(readPlace('v=10,10,0', known).view).toBeUndefined();
  });
  it('holds a year across the chart as a page', () => {
    expect(readPlace('s=meanwhile:-43', known).page).toBe('meanwhile:-43');
    expect(readPlace('s=meanwhile:soon', known).page).toBeUndefined();
  });
  it('never writes anything personal', () => {
    const hash = writePlace({ view: { cx: 1, cy: 2, z: 1 }, page: 'lifetime' });
    expect(hash).toBe('v=1,2,1.00&s=lifetime');
    expect(hash).not.toMatch(/born|19\d\d|20\d\d/);
  });
});
