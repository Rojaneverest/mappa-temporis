import { describe, expect, it } from 'vitest';
import { isView, readBook } from './saved.ts';
import { lasting, load, save, text } from './store.ts';

const view = { id: 'a', name: 'Rome at its height', hash: 'v=40000,22600,3.00&s=roman-empire&at=1,2', year: 117, made: 1 };

describe('a saved view', () => {
  it('is only ever an address of the chart', () => {
    expect(isView(view)).toBe(true);
    for (const hash of ['javascript:alert(1)', 'v=1,2,3&born=1990"><b>', '', 'v=1 2 3']) expect(isView({ ...view, hash })).toBe(false);
  });
  it('is read from an older or damaged record without failing', () => {
    expect(readBook(null).views).toEqual([]);
    expect(readBook('{not json').views).toEqual([]);
    expect(readBook([view, { nonsense: true }]).views.map((v) => v.id)).toEqual(['a']);
    expect(readBook({ v: 1, views: [view, { ...view, id: 'b', year: 'soon' }] }).views.map((v) => v.id)).toEqual(['a']);
  });
  it('keeps its name, collection and note within bounds', () => {
    const [v] = readBook([{ ...view, name: '  ' + 'x'.repeat(200), folder: '  ', note: 'n'.repeat(5000) }]).views;
    expect(v!.name.length).toBe(80);
    expect(v!.folder).toBeUndefined();
    expect(v!.note!.length).toBe(2000);
    expect(readBook([{ ...view, name: '   ' }]).views[0]!.name).toBe('A view');
  });
});

describe('a browser that keeps nothing', () => {
  it('still remembers for the visit, and says it will not last', () => {
    expect(lasting()).toBe(false);
    expect(save('mt-views', { v: 1, views: [view] })).toBe(false);
    expect(load('mt-views', (v): v is { views: unknown[] } => !!v, { views: [] }).views).toHaveLength(1);
    expect(text('mt-view')).toBeNull();
  });
});
