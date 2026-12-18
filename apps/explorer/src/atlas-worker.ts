// Atlas worker: loads the Cliopatria era files, sorts and projects the borders, and engraves the map onto an
// OffscreenCanvas, so none of that work competes with panning on the main thread. It is drawn as an atlas of 1800 would
// (decision 71): lines that follow the coast into the sea, dotted borders, and hand colouring gathered at the edges.
import { geoEqualEarth, geoPath, geoContains } from 'd3-geo';
import { feature } from 'topojson-client';
import type { Feature, FeatureCollection, Geometry, Position } from 'geojson';
import type { Topology, GeometryCollection } from 'topojson-specification';
import { ask } from './ask.ts';

interface PolityProps { n: string; f: number; t: number; l?: string; c?: string }
type Polity = Feature<Geometry, PolityProps>;
/** What each lane wears under the lens that is on: colours from each height on the chart down. */
export type LensInks = Record<string, [number, string][]>;

export type ToAtlas =
  | { type: 'init'; canvas: OffscreenCanvas; indexUrl: string; w: number; h: number; dpr: number }
  | { type: 'size'; w: number; h: number }
  | { type: 'set'; year: number; y: number; focus: string | null }
  | { type: 'lens'; inks: LensInks | null }
  | { type: 'hover'; x: number; y: number }
  | { type: 'leave' }
  /** The map's own view (decision 90): moved by a drag, zoomed at a point, put back to the whole world, fitted to a state. */
  | { type: 'pan'; dx: number; dy: number }
  | { type: 'zoom'; x: number; y: number; f: number }
  | { type: 'view'; view: MapView | null }
  | { type: 'fit'; lane: string | null }
  /** A press or a tap: which state is there. */
  | { type: 'pick'; x: number; y: number }
  /** Another year's borders, drawn over this year's in red (null: none). */
  | { type: 'compare'; year: number | null };

/** Where the map looks: the longitude and latitude at its middle, and how far it is zoomed (1: the whole world). */
export interface MapView { lon: number; lat: number; z: number }

export type FromAtlas =
  | { type: 'state'; year: number; name: string | null; focused: string | null; newest: number | null; hoverLane: string | null; view: MapView | null; states: number; compared: number | null }
  | { type: 'picked'; lane: string | null; name: string | null };

const INK = '#2B2420', RED = '#B8392D';
/** The land is a shade lighter than the sheet; a state without a lane wears a plain brown. */
const LAND = 'rgba(255, 250, 238, 0.5)', UNLINKED = '#A8966F';
let W = 0, H = 0, dpr = 2;
let ctx: OffscreenCanvasRenderingContext2D;
const projection = geoEqualEarth();
let path: ReturnType<typeof geoPath>;
/** Every outline at this size, ready to be drawn again and again. */
let shapes = new Map<object, Path2D>();
/** The states have a sheet of their own: a small one laid over an empire hides what is under it. */
let states: OffscreenCanvasRenderingContext2D;
/** Line weights grow a little with the map. */
let k = 1;
/** The land: the same for every year, drawn once per size. */
let base: OffscreenCanvas | null = null;
let land: FeatureCollection | null = null;
let polities: Polity[] = [];
let year = 0;
let height = 0;
let focus: string | null = null;
let inks: LensInks | null = null;
let hoverPolity: Polity | null = null;
let drawn = '';
let scheduled = false;
/** The map's own view; null while it shows the whole world. */
let view: MapView | null = null;
/** The whole world's projection at this size, which the view scales and moves. */
let whole = { scale: 1, translate: [0, 0] as [number, number] };
/** Another year whose borders are drawn over this one's, and those borders. */
let other: number | null = null;
let others: Polity[] = [];

const chunks: { from: number; to: number; url: string; polities?: Polity[]; loading?: Promise<void> }[] = [];
let current: (typeof chunks)[number] | null = null;
const post = (msg: FromAtlas) => (self as unknown as Worker).postMessage(msg);

self.onmessage = (e: MessageEvent<ToAtlas>) => {
  const m = e.data;
  if (m.type === 'init') void init(m);
  else if (m.type === 'size') { if (ctx) resize(m.w, m.h); }
  else if (m.type === 'lens') { inks = m.inks; drawn = ''; schedule(); }
  else if (m.type === 'set') {
    year = Math.round(m.year);
    height = m.y;
    focus = m.focus;
    if (chunks.length && (!current || year < current.from || year > current.to)) void ensure(year);
    schedule();
  } else if (m.type === 'hover') {
    const ll = projection.invert?.([m.x, m.y]);
    const hit = ll ? alive().reverse().find((p) => geoContains(p, ll)) ?? null : null;
    if (hit !== hoverPolity) { hoverPolity = hit; schedule(); }
  } else if (m.type === 'leave' && hoverPolity) { hoverPolity = null; schedule(); }
  else if (m.type === 'pan') { if (ctx) look(moved(m.dx, m.dy)); }
  else if (m.type === 'zoom') { if (ctx) look(zoomed(m.x, m.y, m.f)); }
  else if (m.type === 'view') { if (ctx) look(m.view); else view = m.view; }
  else if (m.type === 'fit') { if (ctx) look(m.lane ? fitted(m.lane) : null); }
  else if (m.type === 'pick') {
    const ll = projection.invert?.([m.x, m.y]);
    const hit = ll ? alive().reverse().find((p) => geoContains(p, ll)) ?? null : null;
    post({ type: 'picked', lane: hit?.properties.l ?? null, name: hit?.properties.n ?? null });
  } else if (m.type === 'compare') { other = m.year === null ? null : Math.round(m.year); void compare(); }
};

const clampView = (v: MapView): MapView | null => v.z <= 1.001 ? null : { lon: ((v.lon + 540) % 360) - 180, lat: Math.max(-70, Math.min(80, v.lat)), z: Math.min(12, v.z) };
/** The view after a drag of so many pixels. */
function moved(dx: number, dy: number): MapView | null {
  const ll = projection.invert?.([W / 2 - dx, H / 2 - dy]);
  return ll ? clampView({ lon: ll[0], lat: ll[1], z: view?.z ?? 1 }) : view;
}
/** The view after zooming by f, keeping the place under (x, y) where it is. */
function zoomed(x: number, y: number, f: number): MapView | null {
  const at = projection.invert?.([x, y]), z = Math.min(12, Math.max(1, (view?.z ?? 1) * f));
  if (!at || z <= 1.001) return null;
  const centre = projection.invert?.([W / 2, H / 2])!;
  aim({ lon: centre[0], lat: centre[1], z });
  const [px, py] = projection(at)!, c = projection.invert?.([W / 2 + px - x, H / 2 + py - y]);
  return c ? clampView({ lon: c[0], lat: c[1], z }) : null;
}
/** The view that frames a state of this year, with a margin; the whole world if it has none. */
function fitted(lane: string): MapView | null {
  const p = alive().filter((q) => q.properties.l === lane);
  if (!p.length) return null;
  aim(null);
  const g = { type: 'FeatureCollection', features: p } as FeatureCollection;
  const [[x0, y0], [x1, y1]] = geoPath(projection).bounds(g), c = projection.invert?.([(x0 + x1) / 2, (y0 + y1) / 2]);
  const z = Math.min(8, 0.8 / Math.max((x1 - x0) / W, (y1 - y0) / H, 1e-3));
  return c ? clampView({ lon: c[0], lat: c[1], z }) : null;
}
/** Point the projection at a view (null: the whole world). */
function aim(v: MapView | null) {
  projection.scale(whole.scale * (v?.z ?? 1)).translate(whole.translate);
  if (v) {
    const [x, y] = projection([v.lon, v.lat])!, [tx, ty] = projection.translate();
    projection.translate([tx + W / 2 - x, ty + H / 2 - y]);
  }
}
/** Look somewhere else: project everything again. */
function look(v: MapView | null) {
  view = v;
  aim(v);
  path = geoPath(projection).digits(1);
  shapes = new Map();
  base = null;
  drawn = '';
  schedule();
}
/** Load the borders of the other year, if one is asked for. */
async function compare() {
  drawn = '';
  if (other === null) { others = []; schedule(); return; }
  others = [];
  schedule();
  const requested = other, y = Math.min(requested, newest), c = chunks.find((x) => y >= x.from && y <= x.to);
  if (!c) { others = []; schedule(); return; }
  try { await load(c); } catch { return; }
  if (other !== requested) return;
  others = c.polities!.filter((p) => p.properties.f <= y && p.properties.t >= y);
  drawn = '';
  schedule();
}

/** Fill the sheet with the inhabited world: the empty poles and the far Pacific may run off its edges. */
function resize(w: number, h: number) {
  W = w; H = h;
  ctx.canvas.width = Math.round(W * dpr);
  ctx.canvas.height = Math.round(H * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  projection.rotate([-11, 0]).fitExtent([[W * 0.012, 0], [W * 0.988, H]], { type: 'MultiPoint', coordinates: [[-168, 8], [189, 8]] });
  const [, top] = projection([0, 79])!, [, bottom] = projection([0, -56])!;
  const [tx, ty] = projection.translate();
  projection.translate([tx, ty + (H - (bottom - top)) / 2 - top]);
  whole = { scale: projection.scale(), translate: projection.translate() as [number, number] };
  aim(view);
  path = geoPath(projection).digits(1);
  shapes = new Map();
  k = Math.min(1.5, Math.max(0.62, W / 560));
  states = new OffscreenCanvas(ctx.canvas.width, ctx.canvas.height).getContext('2d')!;
  base = null;
  drawn = '';
  schedule();
}

async function init(m: Extract<ToAtlas, { type: 'init' }>) {
  dpr = m.dpr;
  // The names of the seas are lettered like the rest of the interface.
  const face = new FontFace('Book UI', `url(${import.meta.env.BASE_URL}fonts/ui/serif-i.woff2)`, { style: 'italic' });
  void face.load().then(() => { (self as unknown as { fonts: FontFaceSet }).fonts.add(face); base = null; drawn = ''; schedule(); }).catch(() => {});
  ctx = m.canvas.getContext('2d')!;
  resize(m.w, m.h);
  const folder = new URL(m.indexUrl.replace(/\.atlas\.json$/, '/'));
  const index = await ask(m.indexUrl, { cache: 'no-cache' }).then((r) => r.json()) as { newest?: number; chunks: { from: number; to: number; url: string }[] };
  // Use the dataset cutoff even before its final chunk has loaded.
  newest = index.newest ?? Math.min(2024, index.chunks.at(-1)!.to);
  chunks.push(...index.chunks.map((c) => ({ ...c, url: new URL(c.url, folder).href })));
  await ensure(year);
  if (other !== null) void compare();
}

/** Load (once) the era file covering a year and make it current; then warm its neighbours. */
async function ensure(y: number) {
  const i = Math.max(0, chunks.findIndex((x) => y >= x.from && y <= x.to));
  const c = chunks.find((x) => y >= x.from && y <= x.to) ?? (y < (chunks[0]?.from ?? 0) ? chunks[0] : chunks[chunks.length - 1]);
  if (!c) return;
  current = c;
  try { await load(c); } catch { if (current === c) current = null; return; } // the next year asks again
  if (current === c) { polities = c.polities!; drawn = ''; schedule(); }
  // Panning usually continues: have the next and previous eras ready.
  for (const n of [chunks[i + 1], chunks[i - 1]]) if (n) load(n).catch(() => {});
}

function load(c: (typeof chunks)[number]) {
  c.loading ??= ask(c.url).then((r) => r.json()).then((topo: Topology<{ polities: GeometryCollection<PolityProps>; land: GeometryCollection }>) => {
    const areaPath = geoPath(projection);
    c.polities = (feature(topo, topo.objects.polities) as FeatureCollection<Geometry, PolityProps>).features
      // Smaller shapes last, so vassals and city-states sit on top of the empires around them.
      .map((p) => ({ p, a: areaPath.area(p) ?? 0 })).sort((a, b) => b.a - a.a).map(({ p }) => p);
    if (!land) { land = lived(feature(topo, topo.objects.land) as FeatureCollection); base = null; }
  }).catch((err) => { c.loading = undefined; throw err; }); // asked for again the next time it is needed
  return c.loading;
}

/** The land without Antarctica, which nobody here ever held: its coast would only fringe the foot of the map. */
function lived(all: FeatureCollection): FeatureCollection {
  const north = (rings: Position[][]) => rings[0]!.some(([, lat]) => lat! > -58);
  return { ...all, features: all.features.flatMap((f) => {
    const g = f.geometry;
    if (g.type === 'Polygon') return north(g.coordinates) ? [f] : [];
    return g.type === 'MultiPolygon' ? [{ ...f, geometry: { ...g, coordinates: g.coordinates.filter(north) } }] : [f];
  }) };
}

/** The last year Cliopatria maps; after it the map keeps its borders (and says so). */
let newest = -Infinity;
const alive = () => { const y = Math.min(year, newest); return polities.filter((p) => p.properties.f <= y && p.properties.t >= y); };

/** A state wears the colour of its lane on the chart at this height, lens and all. */
function colorOf(p: Polity): string {
  const own = p.properties.c ?? UNLINKED, steps = p.properties.l ? inks?.[p.properties.l] : undefined;
  if (!inks) return own;
  if (!steps) return UNLINKED;
  return (steps.filter(([from]) => from <= height).at(-1) ?? steps[0]!)[1];
}

/** Coalesce: however many updates arrive while busy, draw once with the latest state. */
function schedule() {
  if (scheduled) return;
  scheduled = true;
  setTimeout(() => { scheduled = false; draw(); }, 0);
}

const shapeOf = (of: Polity | FeatureCollection): Path2D => {
  let d = shapes.get(of);
  if (!d) shapes.set(of, (d = new Path2D(path(of) ?? '')));
  return d;
};

/** The land, and the sea around it: lines that follow the coast, fainter as they leave it. */
function drawBase() {
  base = new OffscreenCanvas(ctx.canvas.width, ctx.canvas.height);
  const b = base.getContext('2d')!;
  b.scale(dpr, dpr);
  if (!land) return;
  const coast = shapeOf(land);
  b.lineJoin = 'round';
  b.strokeStyle = INK;
  for (const [reach, strength] of [[13, 0.16], [9.4, 0.26], [6.2, 0.4], [3.4, 0.6]] as const) {
    b.globalAlpha = strength;
    b.lineWidth = (reach + 0.9) * k;
    b.stroke(coast);
    b.globalAlpha = 1;
    b.globalCompositeOperation = 'destination-out';
    b.lineWidth = reach * k;
    b.stroke(coast);
    b.globalCompositeOperation = 'source-over';
  }
  b.globalCompositeOperation = 'destination-out';
  b.fill(coast);
  b.globalCompositeOperation = 'source-over';
  b.fillStyle = LAND;
  b.fill(coast);
  b.lineWidth = 0.8 * k;
  b.stroke(coast);
  if (W > 500) {
    // Seas are named in italics, where there is room for it.
    b.fillStyle = 'rgba(43, 36, 32, 0.72)';
    b.font = "italic 400 15.5px 'Book UI', Georgia, serif";
    if ('letterSpacing' in b) b.letterSpacing = '2px';
    b.textAlign = 'center';
    for (const [sea, at] of [['Pacific Ocean', [-141, 2]], ['Atlantic Ocean', [-43, 28]], ['Indian Ocean', [80, -20]]] as [string, [number, number]][]) b.fillText(sea, ...projection(at)!);
  }
}

function draw() {
  if (!ctx) return;
  const key = `${year}|${focus}|${hoverPolity?.properties.n}|${polities.length}|${inks ? Math.round(height / 40) : ''}|${other}|${others.length}`;
  if (key === drawn) return;
  drawn = key;
  if (!base) drawBase();
  const now = alive(), focusOn = !!focus && now.some((p) => p.properties.l === focus);
  states.setTransform(1, 0, 0, 1, 0, 0);
  states.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  states.setTransform(dpr, 0, 0, dpr, 0, 0);
  states.lineJoin = states.lineCap = 'round';
  for (const p of now) {
    const d = shapeOf(p), mine = focusOn && p.properties.l === focus, dim = focusOn && !mine, plain = !p.properties.l;
    // Pale in the middle, and gathered along the border, where the brush stopped.
    states.save();
    states.clip(d);
    states.globalCompositeOperation = 'destination-out';
    states.fill(d);
    states.globalCompositeOperation = 'source-over';
    states.fillStyle = states.strokeStyle = colorOf(p);
    states.globalAlpha = mine ? 0.55 : dim ? 0.09 : plain ? 0.1 : 0.24;
    states.fill(d);
    states.globalAlpha = mine ? 0.95 : dim ? 0.32 : plain ? 0.4 : 0.8;
    states.lineWidth = (mine ? 8 : 5.6) * k;
    states.stroke(d);
    states.restore();
    states.strokeStyle = INK;
    states.globalAlpha = dim ? 0.55 : 0.85;
    states.lineWidth = (mine ? 1.1 : 0.62) * k;
    states.setLineDash(mine ? [] : [1.1 * k, 1.6 * k]);
    states.stroke(d);
    states.globalAlpha = 1;
  }
  states.setLineDash([]);
  // Another year's borders, in red over this year's: what was gained and lost between them.
  if (other !== null && other !== year) {
    states.strokeStyle = RED;
    states.globalAlpha = 0.85;
    states.lineWidth = 0.9 * k;
    states.setLineDash([3.2 * k, 2.2 * k]);
    for (const p of others) states.stroke(shapeOf(p));
    states.setLineDash([]);
    states.globalAlpha = 1;
  }
  if (hoverPolity) { states.strokeStyle = RED; states.lineWidth = 1.5 * k; states.stroke(shapeOf(hoverPolity)); }
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  ctx.drawImage(base!, 0, 0);
  ctx.drawImage(states.canvas, 0, 0);
  ctx.restore();
  const focused = focusOn ? now.find((p) => p.properties.l === focus)?.properties.n ?? null : null;
  const name = hoverPolity?.properties.n ?? focused;
  post({ type: 'state', year, name, focused, newest: Number.isFinite(newest) ? newest : null, hoverLane: hoverPolity?.properties.l ?? null, view, states: now.length, compared: other !== null && other !== year ? others.length : null });
}
