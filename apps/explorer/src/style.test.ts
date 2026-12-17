import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('./style.css', import.meta.url), 'utf8');

describe('the interface\'s typefaces', () => {
  const families = [...css.matchAll(/@font-face\s*\{[^}]*?font-family:\s*'([^']+)'/g)].map((m) => m[1]!);
  it('have names that survive the minifier, which drops the quotes', () => {
    expect(families.length).toBeGreaterThan(2);
    const reserved = /^(serif|sans-serif|monospace|cursive|fantasy|system-ui|math|emoji|ui-.*|inherit|initial|unset|default|revert)$/i;
    expect(families.filter((f) => f.split(/\s+/).some((word) => reserved.test(word)))).toEqual([]);
  });
});
