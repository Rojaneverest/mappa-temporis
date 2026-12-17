// Atlas worker: loads the Cliopatria era files, sorts and projects the borders, and draws the
// map onto an OffscreenCanvas, so none of that work competes with panning on the main thread.
import { geoEqualEarth, geoPath, geoContains } from 'd3-geo';
import { feature } from 'topojson-client';
import type { Feature, FeatureCollection, Geometry } from 'geojson';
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
  | { type: 'leave' };

export type FromAtlas = { type: 'state'; year: number; name: string | null; hoverLane: string | null };

// Land and sea are the same paper as the sheet around them: only the states carry ink.
const LAND = '#DDD1B8';
const UNLINKED = '#C6B798';
const SEAM = '#EFE6D2';
const INK = '#2B2420';
let W = 0, H = 0, dpr = 2;
let ctx: OffscreenCanvasRenderingContext2D;
const projection = geoEqualEarth();
let path: ReturnType<typeof geoPath>;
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
};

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
  path = geoPath(projection, ctx as unknown as CanvasRenderingContext2D);
  base = null;
  drawn = '';
  schedule();
}

async function init(m: Extract<ToAtlas, { type: 'init' }>) {
  dpr = m.dpr;
  ctx = m.canvas.getContext('2d')!;
  resize(m.w, m.h);
  const base = new URL(m.indexUrl.replace(/\.atlas\.json$/, '/'));
  const index = await ask(m.indexUrl, { cache: 'no-cache' }).then((r) => r.json()) as { chunks: { from: number; to: number; url: string }[] };
  chunks.push(...index.chunks.map((c) => ({ ...c, url: new URL(c.url, base).href })));
  await ensure(year);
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
    if (!land) { land = feature(topo, topo.objects.land) as FeatureCollection; base = null; }
  }).catch((err) => { c.loading = undefined; throw err; }); // asked for again the next time it is needed
  return c.loading;
}

const alive = () => polities.filter((p) => p.properties.f <= year && p.properties.t >= year);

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

function drawBase() {
  base = new OffscreenCanvas(ctx.canvas.width, ctx.canvas.height);
  const b = base.getContext('2d')!;
  b.scale(dpr, dpr);
  if (!land) return;
  b.beginPath(); geoPath(projection, b as unknown as CanvasRenderingContext2D)(land); b.fillStyle = LAND; b.fill();
}

function draw() {
  if (!ctx) return;
  const key = `${year}|${focus}|${hoverPolity?.properties.n}|${polities.length}|${inks ? Math.round(height / 40) : ''}`;
  if (key === drawn) return;
  drawn = key;
  if (!base) drawBase();
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  ctx.drawImage(base!, 0, 0);
  ctx.restore();
  const now = alive(), large = W > 500;
  const focusOn = !!focus && now.some((p) => p.properties.l === focus);
  ctx.lineJoin = 'round';
  for (const p of now) {
    const mine = p.properties.l === focus;
    ctx.beginPath(); path(p);
    ctx.globalAlpha = focusOn && !mine ? 0.28 : 1;
    ctx.fillStyle = colorOf(p);
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.strokeStyle = SEAM;
    ctx.lineWidth = large ? 0.9 : 0.6;
    ctx.stroke();
  }
  const outline = (p: Polity, width: number) => { ctx.beginPath(); path(p); ctx.strokeStyle = INK; ctx.lineWidth = width; ctx.stroke(); };
  for (const p of now) if (p.properties.l === focus) outline(p, large ? 2 : 1.5);
  if (hoverPolity) outline(hoverPolity, large ? 2 : 1.5);
  const name = hoverPolity?.properties.n ?? (focusOn ? now.find((p) => p.properties.l === focus)?.properties.n ?? null : null);
  post({ type: 'state', year, name, hoverLane: hoverPolity?.properties.l ?? null });
}
