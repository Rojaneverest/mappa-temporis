import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import YAML from 'yaml';

// The title page names its pictures itself, so that one can load before the chart has.
const root = join(import.meta.dirname, '../../..');
it('the title page shows every cover there is', () => {
  const { covers } = YAML.parse(readFileSync(join(root, 'content/atmosphere.yaml'), 'utf8')) as { covers: { plate: string }[] };
  expect(readFileSync(join(root, 'apps/explorer/index.html'), 'utf8').match(/'(atm-[a-z-]+)'/g)).toEqual(covers.map((c) => `'${c.plate}'`));
});
