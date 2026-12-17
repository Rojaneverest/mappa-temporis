import { describe, expect, it } from 'vitest';
import { again } from './ask.ts';

describe('asking again', () => {
  it('gets there when the second answer is good', async () => {
    let n = 0;
    expect(await again(async () => { if (++n < 2) throw new Error('503'); return 'map'; }, 4, 1)).toBe('map');
    expect(n).toBe(2);
  });
  it('gives up after four tries and says why', async () => {
    let n = 0;
    await expect(again(async () => { n++; throw new Error('503'); }, 4, 1)).rejects.toThrow('503');
    expect(n).toBe(4);
  });
});
