import type { FolioEntry } from '../../../packages/render/src/folio.ts';

// The cover can be printed before the folio arrives. Titles are short forms for its caption.
export const portraits = [
  ['augustus-portrait', 'Portrait of Augustus', 'c. 20 CE', '#922635'],
  ['akkadian-head', 'A king from Nineveh', 'c. 2250 BCE', '#59726e'],
  ['silla-crown', 'Gold crown of Silla', 'c. 500 CE', '#213e56'],
] as const;

export const illustrated = (e: FolioEntry) =>
  e.kind === 'lane' && !!e.note && !!(e.plate || e.images?.length);

// Keep the slider on astronomical years, so 1 BCE (0) sits immediately before 1 CE.
export function sharedYears(lanes: Pick<FolioEntry, 'years'>[], start: number) {
  const from = Math.max(...lanes.map(l => l.years![0]));
  const to = Math.min(...lanes.map(l => l.years![1]));
  const year = Number.isInteger(start) && start >= from && start <= to ? start : 117;
  return { from, to, year };
}

