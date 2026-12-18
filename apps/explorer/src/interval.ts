export type Span = [number, number];

/** Elapsed years, not a count of inclusive calendar labels. The atlas uses astronomical years. */
export function interval(a: Span, b: Span) {
  const start = Math.max(a[0],b[0]), end = Math.min(a[1],b[1]);
  return { start, end, years: Math.abs(end-start), overlaps: end >= start };
}
