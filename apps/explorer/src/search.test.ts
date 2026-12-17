import { describe, expect, it } from 'vitest';
import { typedYear } from './search.ts';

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
