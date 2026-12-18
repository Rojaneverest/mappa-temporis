import { existsSync } from 'node:fs';
import { expect, it } from 'vitest';
import type { FolioEntry } from '../../../packages/render/src/folio.ts';
import { illustrated, portraits, sharedYears } from './collection.ts';

it('can load every featured portrait at cover resolution before the chart arrives', () => {
  for (const [id] of portraits) {
    expect(existsSync(new URL(`../public/img/${id}/1024.webp`, import.meta.url)), id).toBe(true);
  }
});

it('only links to chapters with a text and either a print or a collection object', () => {
  const entry: FolioEntry = {
    id: 'han', title: 'Han dynasty', kind: 'lane', dates: '', region: '', laneId: 'han', laneName: '',
    prominence: 1, drawn: true, sources: [], box: [0,0,0,0], note: 'Introduction',
  };
  expect(illustrated({ ...entry, images: [] })).toBe(false);
  expect(illustrated({ ...entry, images: ['han-lacquer-bowl'] })).toBe(true);
  expect(illustrated({ ...entry, plate: 'plate' })).toBe(true);
  expect(illustrated({ ...entry, note: undefined, plate: 'plate' })).toBe(false);
});

it('keeps the comparison in the overlap of Rome and Han, including 1 BCE', () => {
  const lanes = [{ years: [-26,395] }, { years: [-201,220] }] satisfies Pick<FolioEntry,'years'>[];
  expect(sharedYears(lanes,0)).toEqual({ from:-26, to:220, year:0 });
  expect(sharedYears(lanes,220).year).toBe(220);
  expect(sharedYears(lanes,221).year).toBe(117);
  expect(sharedYears(lanes,NaN).year).toBe(117);
});
