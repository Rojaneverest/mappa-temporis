// Every lane's ink, under every lens: what lets the interface (panel, map, headers, search) wear the same
// colours as the chart. Read once from the display list, which is where the chart's own colours are.
import type { DisplayList, PathItem } from '../../../packages/render/src/displaylist.ts';
import { hexToRgb } from '../../../packages/core/src/palette.ts';

export interface LaneInk {
  /** The lane's own pigment. */
  color: string;
  /** The grey tint it takes under a lens it has no part in. */
  faded: string;
  /** Lenses that keep the lane in colour. */
  lenses: ReadonlySet<string>;
  /** Lenses that recolour it: from each world y down, top first. */
  tints: Record<string, [number, string][]>;
  /** Index of the lane's outline in the display list (or of its dotted line, for a people). */
  item: number;
}

export function readInks(dl: DisplayList, laneIds: ReadonlySet<string>): Map<string, LaneInk> {
  const out = new Map<string, LaneInk & { h: number }>();
  dl.items.forEach((it, i) => {
    if (it.k !== 'path' || it.layer || !it.ref || !laneIds.has(it.ref) || !(it.fill || it.stroke)) return;
    // Branches and uncertain ends carry the lane's id too: the lane itself is the tallest of them.
    const h = it.b![3] - it.b![1], seen = out.get(it.ref);
    if (seen && seen.h >= h) return;
    const color = (it as PathItem).fill ?? (it as PathItem).stroke!;
    out.set(it.ref, { color, faded: it.alt ?? color, lenses: new Set(it.lens), tints: it.tints ?? {}, item: i, h });
  });
  return out;
}

/** The ink a lane wears at a height on the chart, with a lens on or off. */
export function inkAt(ink: LaneInk | undefined, lens: string | null, y = Infinity): string {
  if (!ink) return '#6B5F55';
  if (!lens) return ink.color;
  const steps = ink.tints[lens];
  if (steps?.length) return (steps.filter(([from]) => from <= y).at(-1) ?? steps[0]!)[1];
  return ink.lenses.has(lens) ? ink.color : ink.faded;
}

/** Lettering on an ink: pale on the deep ones, dark on the light ones (the chart's own rule). */
export function letteringOn(color: string): string {
  const [r, g, b] = hexToRgb(color).map((v) => { const c = v / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b < 0.335 ? '#FFFDF6' : '#2B2420';
}
