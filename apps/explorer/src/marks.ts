// The interface's marks, drawn as one set for this chart (decision 71). Each has an ancestor in a printed atlas: the
// compass rose of a sea chart, a reading glass, the printer's pointing hand, the rule that swells in the middle, the
// black-and-white scale of a map, a patch of hand colouring in an inked line. Ink and paper only; colour comes from CSS.
const INK = 'var(--ink)', PAPER = 'var(--paper)';
const at = (deg: number, r: number) => { const t = ((deg - 90) * Math.PI) / 180; return [Math.cos(t) * r, Math.sin(t) * r].map((v) => +v.toFixed(2)) as [number, number]; };
const poly = (pts: [number, number][]) => `M${pts.map((p) => p.join(' ')).join('L')}Z`;

/**
 * The rose. Its points are split, half in ink and half in paper; `fine` adds what only a large one can carry: the
 * engraver's lines, the second ring of black and white, eight lesser points, and a leaf for the present at its head.
 */
export function rose(size: number, fine = size > 90): string {
  const sw = fine ? 0.55 : 1.15, star: string[] = [], ring: string[] = [];
  const point = (deg: number, long: number, inner: number, step: number, ink = INK) => {
    const tip = at(deg, long), l = at(deg - step, inner), r = at(deg + step, inner);
    star.push(`<path d="${poly([[0, 0], l, tip])}" fill="${ink}" stroke="${ink}" stroke-width="${sw * 0.5}"/><path d="${poly([[0, 0], tip, r])}" fill="${PAPER}" stroke="${ink}" stroke-width="${sw}"/>`);
    if (!fine) return;
    for (let k = 1; k <= 5; k++) {
      const t = k / 6, b = [r[0] * t, r[1] * t], e = [tip[0] + (r[0] - tip[0]) * (t * 0.94 + 0.03), tip[1] + (r[1] - tip[1]) * (t * 0.94 + 0.03)];
      star.push(`<path d="M${b.map((v) => v.toFixed(1)).join(' ')}L${e.map((v) => v.toFixed(1)).join(' ')}" stroke="${ink}" stroke-width=".28" opacity=".7"/>`);
    }
  };
  ring.push(`<circle r="47" fill="${PAPER}" stroke="${INK}" stroke-width="${fine ? 0.9 : 1.8}"/>`);
  if (fine) {
    ring.push(`<circle r="43" fill="none" stroke="${INK}" stroke-width=".5"/>`);
    for (let i = 0; i < 32; i += 2) ring.push(`<path d="M${at(i * 11.25, 47).join(' ')}A47 47 0 0 1 ${at(i * 11.25 + 11.25, 47).join(' ')}L${at(i * 11.25 + 11.25, 43).join(' ')}A43 43 0 0 0 ${at(i * 11.25, 43).join(' ')}Z" fill="${INK}"/>`);
    ring.push(`<g class="leaf"><path d="M0 -60C2.600 -56 3.400 -53.400 0 -48.600C-3.400 -53.400 -2.600 -56 0 -60Z" fill="var(--needle)"/><path d="M-1.200 -49.500C-5.500 -51 -7.500 -54.500 -6 -57.500C-5.200 -54.800 -3.200 -53.600 -1.600 -52.500M1.200 -49.500C5.500 -51 7.500 -54.500 6 -57.500C5.200 -54.800 3.200 -53.600 1.600 -52.500" fill="none" stroke="var(--needle)" stroke-linecap="round"/></g>`);
    for (let i = 0; i < 8; i++) point(22.5 + i * 45, 30, 9, 11);
  }
  for (let i = 0; i < 4; i++) point(45 + i * 90, fine ? 39 : 33, fine ? 12 : 11, 22.5);
  for (let i = 1; i <= 4; i++) point(i * 90, 43, 13, fine ? 30 : 34, i === 4 ? 'var(--needle)' : INK);
  const v = fine ? 62 : 49;
  return `<svg class="rose" viewBox="${-v} ${-v} ${2 * v} ${2 * v}" width="${size}" height="${size}" aria-hidden="true">${ring.join('')}<g class="star" stroke-linejoin="round">${star.join('')}<circle r="${fine ? 4.6 : 4.4}" fill="${PAPER}" stroke="${INK}" stroke-width="${fine ? 0.8 : 1.6}"/>${fine ? `<circle r="2" fill="${INK}"/>` : ''}</g></svg>`;
}

/** The printer's hand: look here, go there. Drawn for this chart, so there is nobody to credit. */
export const HAND = `<svg class="hand" viewBox="0 0 66 32" aria-hidden="true"><g fill="${PAPER}" stroke="currentColor" stroke-width="2.300" stroke-linecap="round" stroke-linejoin="round"><path d="M1.200 4.800L7.400 3.600V28.200L1.200 27.200Z" fill="currentColor"/><path d="M7.400 4.600C9.600 3.800 11.600 3.900 13.400 5V26.400C11.600 27.500 9.600 27.800 7.400 27.200"/><path d="M13.400 6.400C17.600 3.200 22 2.200 26.600 2.900C30.400 3.500 33 5.200 36.400 5.700L60.300 5.600C64.300 5.700 64.600 11.300 60.600 11.600L43.200 12.200C45.700 13.300 45.300 17 42.300 17.300C44.500 18.600 43.700 22.100 40.800 22.200C42.400 23.700 41.300 26.800 38.200 26.900L27.600 27.500C21.600 27.600 17.400 26.600 13.400 24.800"/><g fill="none" stroke-width="1.800"><path d="M43.200 12.200C39.600 12 36 12.700 33.600 14.100M42.300 17.300C38.900 17.200 35.800 17.500 33.400 18.500M40.800 22.200C37.900 22.200 35.400 22.400 33.200 23.200M27.200 6.200C30.600 8.700 34.200 9 38.600 8.700C41.600 8.700 41.800 11.800 38.800 12.100C33.600 12.700 28.600 12.400 24.400 10.600"/></g></g></svg>`;

/** A reading glass with a turned handle. */
export const GLASS = `<svg class="glass" viewBox="0 0 32 32" aria-hidden="true"><g fill="none" stroke="${INK}" stroke-linecap="round"><circle cx="13" cy="12.500" r="9.600" stroke-width="1.500"/><circle cx="13" cy="12.500" r="7.700" stroke-width=".7"/><path d="M8.200 11.200A5.300 5.300 0 0 1 12 7.500M9.700 12A3.900 3.900 0 0 1 12.400 9.200" stroke-width=".8"/><path d="M19.800 19.300l1.700 1.700" stroke-width="2"/><path d="M21.300 22.500l1.600-1.600 6.600 6.200c.9.900.8 1.700.2 2.300s-1.500.7-2.300-.2z" fill="${INK}" stroke-width=".8"/><path d="M23.600 23.800l1.500-1.500M25.500 25.700l1.500-1.500M27.300 27.600l1.400-1.400" stroke="${PAPER}" stroke-width=".7"/></g></svg>`;

/** The swelled rule: fine at both ends, thick in the middle. Stretches to whatever it stands under. */
export const RULE = '<svg class="rule" viewBox="0 0 100 4" preserveAspectRatio="none" aria-hidden="true"><path d="M0 2Q50 -.5 100 2Q50 4.500 0 2Z" fill="currentColor"/></svg>';

/** A tick made with the pen, in its little printed box. */
export const TICK = '<svg class="tick" viewBox="0 0 24 24" aria-hidden="true"><path class="box" d="M4.300 4.700L18.900 4.100L19.500 18.700L4.700 19.300Z"/><path class="pen" d="M7.400 11.600C8.900 13 10 14.600 10.900 16.600C12.900 11.300 16.200 6.300 21.700 2.200C17.300 7.500 13.900 13.300 11.700 20C11 20.300 10.600 20.200 10.200 19.600C9.200 16.900 8 14.600 6.400 12.700C6.500 12 6.900 11.700 7.400 11.600Z"/></svg>';

/** A leaf that ends a page, the same one the rose wears. */
export const LEAF = '<svg class="leaf" viewBox="-9 -13 18 15" aria-hidden="true"><path d="M0 -12C2.600 -8 3.400 -5.400 0 -.6C-3.400 -5.400 -2.600 -8 0 -12Z"/><path d="M-1.200 -1.500C-5.500 -3 -7.500 -6.500 -6 -9.500C-5.200 -6.800 -3.200 -5.600 -1.600 -4.500M1.200 -1.500C5.500 -3 7.500 -6.500 6 -9.500C5.200 -6.800 3.200 -5.600 1.600 -4.500" fill="none" stroke="currentColor" stroke-linecap="round"/></svg>';

/** The scale of a sheet: black and white by turns, four to each stretch between two names. */
export function scaleBar(w: number, parts: number): string {
  const s = w / parts, out: string[] = [];
  for (let i = 0; i < parts; i++) for (let k = 0; k < 4; k++) out.push(`<rect x="${(i * s + (k * s) / 4).toFixed(1)}" y="${k % 2 ? 4 : 0}" width="${(s / 4).toFixed(1)}" height="4" fill="${INK}"/>`);
  for (let i = 0; i <= parts; i++) out.push(`<path d="M${(i * s).toFixed(1)} -3V11" stroke="${INK}"/>`);
  return `<svg class="bar" viewBox="-1 -4 ${w + 2} 16" width="${w + 2}" height="16" aria-hidden="true"><rect width="${w}" height="8" fill="${PAPER}" stroke="${INK}" stroke-width=".9"/>${out.join('')}</svg>`;
}

/** A word you can press, underlined by a swelled rule; `hand` points at it. */
export const word = (text: string, attrs = '', hand = false) => `<button type="button" class="word" ${attrs}>${hand ? HAND : ''}<span>${text}${RULE}</span></button>`;
