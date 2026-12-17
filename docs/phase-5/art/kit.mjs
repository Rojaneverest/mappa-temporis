// The drawing kit for the samples: an engraved hand for the interface's marks.
export const INK = '#2B2420', RED = '#B8392D', PAPER = '#EFE6D2';
const xy = (a, r) => { const t = (a - 90) * Math.PI / 180; return [+(Math.cos(t) * r).toFixed(2), +(Math.sin(t) * r).toFixed(2)]; };
const P = (pts) => 'M' + pts.map((p) => p.join(' ')).join('L') + 'Z';
/** A compass rose as on a sea chart: split points, half in ink, half in paper with the engraver's lines. */
export function rose(size, { north = RED, fine = size > 90 } = {}) {
  const sw = fine ? .55 : 1.1, out = [];
  const point = (a, L, ri, step, dark = INK, light = PAPER) => {
    const tip = xy(a, L), l = xy(a - step, ri), r = xy(a + step, ri);
    out.push(`<path d="${P([[0, 0], l, tip])}" fill="${dark}" stroke="${dark}" stroke-width="${sw * .5}" stroke-linejoin="round"/><path d="${P([[0, 0], tip, r])}" fill="${light}" stroke="${dark}" stroke-width="${sw}" stroke-linejoin="round"/>`);
    if (fine) for (let k = 1; k <= 5; k++) { const t = k / 6, b = [r[0] * t, r[1] * t], e = [tip[0] + (r[0] - tip[0]) * (t * .94 + .03), tip[1] + (r[1] - tip[1]) * (t * .94 + .03)]; out.push(`<path d="M${b.map((v) => v.toFixed(2))}L${e.map((v) => v.toFixed(2))}" stroke="${dark}" stroke-width=".28" opacity=".7"/>`); }
  };
  out.push(`<circle r="47" fill="none" stroke="${INK}" stroke-width="${fine ? .9 : 1.7}"/>`);
  if (fine) { out.push(`<circle r="43" fill="none" stroke="${INK}" stroke-width=".5"/>`); for (let i = 0; i < 32; i += 2) { const a0 = i * 11.25, a1 = a0 + 11.25; out.push(`<path d="M${xy(a0, 47)}A47 47 0 0 1 ${xy(a1, 47)}L${xy(a1, 43)}A43 43 0 0 0 ${xy(a0, 43)}Z" fill="${INK}"/>`); } }
  if (fine) for (let i = 0; i < 8; i++) point(22.5 + i * 45, 30, 9, 11);
  for (let i = 0; i < 4; i++) point(45 + i * 90, fine ? 39 : 33, fine ? 12 : 11, 22.5);
  for (let i = 1; i < 4; i++) point(i * 90, 43, fine ? 13 : 13, fine ? 30 : 34);
  point(0, 43, 13, fine ? 30 : 34, north, PAPER);
  if (!fine) out.push(`<path d="${P([xy(0, 43), xy(34, 13), [0, 0]])}" fill="${PAPER}" stroke="${north}" stroke-width="${sw}" stroke-linejoin="round"/>`);
  out.push(`<circle r="${fine ? 4.6 : 4.4}" fill="${PAPER}" stroke="${INK}" stroke-width="${fine ? .8 : 1.6}"/>${fine ? `<circle r="2" fill="${INK}"/>` : ''}`);
  // North is now: a small flame beyond the ring.
  if (fine) out.push(`<path d="M0 -60C2.6 -56 3.4 -53.4 0 -48.600C-3.400 -53.400 -2.600 -56 0 -60Z" fill="${north}"/><path d="M-1.200 -49.500C-5.500 -51 -7.500 -54.500 -6 -57.500C-5.200 -54.800 -3.200 -53.600 -1.600 -52.500M1.200 -49.500C5.500 -51 7.500 -54.500 6 -57.500C5.200 -54.800 3.200 -53.600 1.600 -52.500" fill="none" stroke="${north}" stroke-width="1" stroke-linecap="round"/>`);
  const v = fine ? 62 : 49; return `<svg viewBox="${-v} ${-v} ${2 * v} ${2 * v}" width="${size}" height="${size}" style="display:block;overflow:visible">${out.join('')}</svg>`;
}
/** The swelled rule: the printer's line that is thick in the middle and fine at its ends. */
export const rule = (w, h = 3.2, c = INK) => `<svg viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" style="display:block"><path d="M0 ${h / 2}Q${w / 2} ${-h * .12} ${w} ${h / 2}Q${w / 2} ${h * 1.12} 0 ${h / 2}Z" fill="${c}"/></svg>`;
/** A reading glass with a turned handle. */
export const glass = (s, c = INK) => `<svg viewBox="0 0 32 32" width="${s}" height="${s}" style="display:block"><g fill="none" stroke="${c}" stroke-linecap="round"><circle cx="13" cy="12.500" r="9.600" stroke-width="1.500"/><circle cx="13" cy="12.500" r="7.700" stroke-width=".7"/><path d="M8.200 11.200A5.300 5.300 0 0 1 12 7.500M9.700 12A3.900 3.900 0 0 1 12.400 9.200" stroke-width=".8"/><path d="M19.800 19.300l1.700 1.700" stroke-width="2"/><path d="M21.300 22.500l1.600-1.600 6.600 6.200c.9.900.8 1.700.2 2.300s-1.500.7-2.300-.2z" fill="${c}" stroke-width=".8"/><path d="M23.600 23.800l1.500-1.500M25.500 25.700l1.500-1.500M27.300 27.600l1.400-1.400" stroke="${PAPER}" stroke-width=".7"/></g></svg>`;
/** A patch of hand colouring: pale in the middle, gathered at the edge, inside an inked line. */
let n = 0;
export const patch = (c, w = 24, h = 14) => { const id = `pt${n++}`, d = `M.9 1.500L${w - .7} .8L${w - .4} ${h - 1.100}L1.300 ${h - .6}Z`; return `<svg viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" style="display:block;flex:none;overflow:visible"><clipPath id="${id}"><path d="${d}"/></clipPath><path d="${d}" fill="${c}" fill-opacity=".34"/><path d="${d}" clip-path="url(#${id})" fill="none" stroke="${c}" stroke-opacity=".82" stroke-width="6.500"/><path d="${d}" fill="none" stroke="${INK}" stroke-width=".9" stroke-linejoin="round"/></svg>`; };
/** The scale of the sheet, as on a map: black and white by turns. */
export function scale(w, labels, at) { const s = w / (labels.length - 1), o = []; labels.forEach((l, i) => { const x = 6 + i * s; if (i < labels.length - 1) for (let k = 0; k < 4; k++) o.push(`<rect x="${x + k * s / 4}" y="${(k + i * 4) % 2 ? 4 : 0}" width="${s / 4}" height="4" fill="${INK}"/>`); o.push(`<path d="M${x} -3V11" stroke="${INK}" stroke-width="1"/>`); }); const x = 6 + at * s;
  return `<svg viewBox="0 -12 ${w + 12} 24" width="${w + 12}" height="24" style="display:block;overflow:visible"><rect x="6" y="0" width="${w}" height="8" fill="${PAPER}" stroke="${INK}" stroke-width=".9"/>${o.join('')}<path d="M${x} -2.500L${x - 4.500} -11.500Q${x} -9.500 ${x + 4.500} -11.500Z" fill="${RED}"/></svg>`; }
/** When it happened, as an engraver shades: the closer the strokes, the more there is. */
export const shade = (bins, w = 84, h = 9, c = INK) => { const m = Math.max(...bins), bw = w / bins.length; let d = ''; bins.forEach((b, i) => { const k = b ? Math.max(1, Math.round(Math.sqrt(b / m) * 5)) : 0; for (let j = 0; j < k; j++) d += `M${(i * bw + (j + .5) * bw / k).toFixed(1)} 0V${h}`; }); return `<svg viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" style="display:block;flex:none"><path d="${d}" stroke="${c}" stroke-width=".55" fill="none"/></svg>`; };
export const FS = '/@fs/Users/rojanthapa/Desktop/Projects/mappa-temporis/assets/fonts/';
export const FACES = `@font-face{font-family:SS4;src:url(${FS}SourceSerif4.ttf);font-weight:200 900}@font-face{font-family:SS4;src:url(${FS}SourceSerif4-Italic.ttf);font-weight:200 900;font-style:italic}@font-face{font-family:Cinz;src:url(${FS}Cinzel.ttf);font-weight:400 900}@font-face{font-family:PlexC;src:url(${FS}PlexCond-Regular.ttf)}`;
