// The address of a view (decision 89): everything needed to see the same chart in another browser. The camera, the
// page that is open (and where its item stood), the lens and the colour shown alone under it, the threads drawn, the
// thread being followed (its current stop is the open page), the state kept beside the chart, the map's size and
// the age marked. Old addresses (#v=…&s=…&at=…) read as before. Nothing personal is ever written: no year of birth,
// no saved names or notes, no searches.
//
//   v=<cx>,<cy>,<zoom>  s=<page>  at=<x>,<y>  l=<lens>  o=<colour>  t=<thread>,<thread>  f=<thread>  b=<lane>
//   m=small|large  a=<age>  w=<lon>,<lat>,<zoom> (the map's own view, when it has been moved)
export type MapSize = 'folded' | 'small' | 'large';

export interface Place {
  view?: { cx: number; cy: number; z: number };
  page?: string;
  at?: string;
  lens?: string | null;
  only?: string | null;
  threads?: string[];
  follow?: string | null;
  beside?: string | null;
  map?: MapSize;
  comparisonYear?: number | null;
  age?: string | null;
  /** The map's own view: longitude and latitude at its middle, and its zoom. */
  world?: { lon: number; lat: number; z: number } | null;
}

/** What the chart holds, to check an address against: anything it does not hold is left out. */
export interface Known {
  page(id: string): boolean;
  lens(id: string): boolean;
  colours(lens: string): string[];
  thread(id: string): boolean;
  lane(id: string): boolean;
  age(id: string): boolean;
  width: number;
  height: number;
}

const finite = (xs: number[]) => xs.every(Number.isFinite);
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const enc = (s: string) => encodeURIComponent(s).replace(/%3A/gi, ':').replace(/%2C/gi, ',');

/** The address of a place, in a fixed order; what is at its default is left out, so a plain view stays short. */
export function writePlace(p: Place): string {
  const out: string[] = [];
  if (p.view) out.push(`v=${Math.round(p.view.cx)},${Math.round(p.view.cy)},${p.view.z.toFixed(2)}`);
  if (p.page) out.push(`s=${encodeURIComponent(p.page)}`);
  if (p.page && p.at) out.push(`at=${p.at}`);
  if (p.lens) out.push(`l=${enc(p.lens)}`);
  if (p.lens && p.only) out.push(`o=${enc(p.only.replace(/^#/, ''))}`);
  if (p.threads?.length) out.push(`t=${p.threads.map(enc).join(',')}`);
  if (p.follow) out.push(`f=${enc(p.follow)}`);
  if (p.beside) out.push(`b=${enc(p.beside)}`);
  if (p.map && p.map !== 'folded') out.push(`m=${p.map}`);
  if (p.age) out.push(`a=${enc(p.age)}`);
  if (p.world && p.map && p.map !== 'folded') out.push(`w=${p.world.lon.toFixed(1)},${p.world.lat.toFixed(1)},${p.world.z.toFixed(2)}`);
  if (p.comparisonYear != null && p.map && p.map !== 'folded') out.push(`borders=${p.comparisonYear}`);
  return out.join('&');
}

/**
 * Read an address. A part that is there and good is returned; a part that is missing is left undefined (the reader
 * decides what that means); a part that is there but names nothing on this chart, or is not a number, is dropped.
 */
export function readPlace(hash: string, known: Known): Place {
  const q = new URLSearchParams(hash.replace(/^#/, '')), out: Place = {};
  const v = q.get('v')?.split(',').map(Number);
  if (v && v.length === 3 && finite(v) && v[2]! > 0) out.view = { cx: clamp(v[0]!, 0, known.width), cy: clamp(v[1]!, 0, known.height), z: clamp(v[2]!, 0.01, 1e4) };
  const s = q.get('s');
  if (s && known.page(s)) {
    out.page = s;
    const at = q.get('at')?.split(',').map(Number);
    if (at && at.length === 2 && finite(at)) out.at = at.map(Math.round).join(',');
  }
  if (q.has('l')) {
    const l = q.get('l')!;
    out.lens = l && known.lens(l) ? l : null;
    const o = q.get('o');
    if (out.lens && o && /^[0-9a-f]{3,8}$/i.test(o)) {
      const c = known.colours(out.lens).find((k) => k.replace(/^#/, '').toLowerCase() === o.toLowerCase());
      out.only = c ?? null;
    }
  }
  if (q.has('t')) out.threads = [...new Set(q.get('t')!.split(',').filter((t) => t && known.thread(t)))];
  if (q.has('f')) { const f = q.get('f')!; out.follow = known.thread(f) ? f : null; }
  if (out.follow && !(out.threads ??= []).includes(out.follow)) out.threads.push(out.follow);
  if (q.has('b')) { const b = q.get('b')!; out.beside = known.lane(b) ? b : null; }
  const m = q.get('m');
  if (m === 'small' || m === 'large' || m === 'folded') out.map = m;
  if (q.has('a')) { const a = q.get('a')!; out.age = known.age(a) ? a : null; }
  const borders = q.get('borders');
  if (out.map && out.map !== 'folded' && borders && /^-?\d{1,4}$/.test(borders) && Number(borders) <= 2026) out.comparisonYear = Number(borders);
  const w = q.get('w')?.split(',').map(Number);
  if (w && w.length === 3 && finite(w)) out.world = { lon: clamp(w[0]!, -180, 180), lat: clamp(w[1]!, -85, 85), z: clamp(w[2]!, 1, 12) };
  return out;
}
