import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import YAML from 'yaml';

// The title page has its quotations in the page itself, so that they stand there before the chart has loaded.
const root = join(import.meta.dirname, '../../..');
const page = readFileSync(join(root, 'apps/explorer/index.html'), 'utf8');
const { covers } = YAML.parse(readFileSync(join(root, 'content/atmosphere.yaml'), 'utf8')) as { covers: { plate: string; voice: string }[] };
const { voices } = YAML.parse(readFileSync(join(root, 'content/voices.yaml'), 'utf8')) as { voices: { id: string; text: string; speaker: string }[] };

describe('the title page', () => {
  it('says what the chart says, word for word', () => {
    for (const c of covers) {
      const v = voices.find((q) => q.id === c.voice)!;
      expect(page).toContain(`['${c.plate}', '${v.text.replace(/'/g, "\\'")}', '${v.speaker}`);
    }
  });
  it('shows every cover there is', () => {
    expect(page.match(/\['atm-/g)?.length).toBe(covers.length);
  });
});
