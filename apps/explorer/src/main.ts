import { formatYear } from '../../../packages/core/src/dates.ts';
import { regionExtentAt, yearToY, yToYear, type DisplayList } from '../../../packages/render/src/displaylist.ts';
import type { Folio, FolioEntry } from '../../../packages/render/src/folio.ts';
import { Viewer, type ViewState } from './viewer.ts';
import { Panel } from './panel.ts';
import { Moment, type MapSize } from './moment.ts';
import { Contents, keyOf, type Tab } from './contents.ts';
import { inkAt, inked, readInks } from './inks.ts';
import { RULE } from './marks.ts';
import { amp, inEras, plainDates } from './words.ts';
import { Meanwhile, roundYear } from './meanwhile.ts';
import { birthYear, renderLifetime } from './lifetime.ts';
import type { LensInks } from './atlas-worker.ts';
import { ask } from './ask.ts';
import { discoveries } from './discover.ts';
import { bindFrame } from './frame.ts';
import { Plate } from './plate.ts';
import { Beside } from './beside.ts';
import { initialPage, createMuseum } from './museum.ts';
import { renderCredits } from './credits.ts';
import { Saved } from './saved.ts';
import { readPlace, writePlace, type Known, type Place } from './share.ts';
import { copyText, cut, download, lay, picture, unlay, type Sheet } from './print.ts';
import { Watch } from './watch.ts';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const remember = (key: string, value: string) => { try { localStorage.setItem(key, value); } catch { /* private mode */ } };
const recall = (key: string) => { try { return localStorage.getItem(key); } catch { return null; } };
const root = document.documentElement;
const RED = '#B8392D';
const phone = () => window.innerWidth < 720;
// A second, explicitly requested sheet needs room for both margins and a readable chart.
const roomForBoth = () => window.innerWidth >= 1200;

// ?sheet=<id> picks a sheet (default: the whole world poster); see content/sheets/.
const SHEET = new URLSearchParams(location.search).get('sheet') ?? 'world';
// Everything is fetched relative to where the site is served (a subpath on GitHub Pages).
const BASE = import.meta.env.BASE_URL;
const CHART = `${BASE}chart/${SHEET}`;

// ---- the title page: the line under the title is drawn as the chart arrives; then the page is turned.
const opening = $('opening');
const atlas = $('atlas');
const world = SHEET === 'world';
const lastView = () => world ? recall('mt-view') : null;
initialPage(world);
/** Say what went wrong where the subtitle was, with a way to try again. */
const failed = (why: string) => {
  if (opening.classList.contains('done')) return;
  if (atlas.inert) initialPage(world);
  const p = opening.querySelector('.sub')!, retry = Object.assign(document.createElement('button'), { type: 'button', className: 'word', innerHTML: `<span>Try again${RULE}</span>` });
  retry.addEventListener('click', () => location.reload());
  p.replaceChildren(`${why} `, retry);
};
const progress = (part: number) => {
  opening.style.setProperty('--part', String(Math.max(part, Number(opening.style.getPropertyValue('--part')) || 0)));
  if (part < 1 || opening.classList.contains('done')) return;
  opening.classList.add('done');
  setTimeout(() => opening.remove(), 800);
};

// Every build rewrites these files, so always revalidate rather than trust a cached copy.
const fresh = { cache: 'no-cache' } as const;
// The chart is fetched once as bytes: parsed here and handed to every tile worker, instead of each
// worker downloading its own copy.
const [chartBytes, folio]: [ArrayBuffer, Folio] = await Promise.all([
  ask(`${CHART}.json`, fresh).then((r) => r.arrayBuffer()),
  ask(`${CHART}.folio.json`, fresh).then((r) => r.json()),
]).catch((err) => { failed("The chart didn't load."); throw err; });
progress(0.3);
const dl = JSON.parse(new TextDecoder().decode(chartBytes)) as DisplayList;
const inks = readInks(dl, new Set(folio.lanes.map((l) => l.id)));

// ---- what is drawn beyond the content. `on` holds every switched-on layer: the engravings (on by default,
// decision 30), at most one lens ("lens:<id>"), any threads ("thread:<id>") and, under a lens that recolours
// the states, at most one colour shown alone ("only:<colour>").
const on = new Set<string>();
const held = (kind: string) => { for (const l of on) if (l.startsWith(`${kind}:`)) return l.slice(kind.length + 1); return null; };
const activeLens = () => dl.lenses?.find((l) => l.id === held('lens')) ?? null;
const lensColor = (id: string) => dl.lenses?.find((l) => l.id === id)?.color;
/** The ink a lane is wearing on the chart right now, at a year. */
const inkOf = (laneId: string, year?: number) => inkAt(inks.get(laneId), held('lens'), year === undefined ? Infinity : yearToY(dl, year));

const viewer = new Viewer($<HTMLCanvasElement>('view'), dl, folio, inks, chartBytes, $('status'));
viewer.onProgress = progress;
viewer.onFail = () => failed("This browser couldn't draw the chart.");
const panel = new Panel($('folio'), folio, (id, fly) => select(id || null, fly), inkOf, lensColor);

function select(id: string | null, fly: boolean | 'instant' = false) {
  if (id && id !== panel.current) step();
  if (id !== plate.current) plate.close();
  viewer.indicate(null);
  const era = id && folio.entries[id]?.kind === 'era';
  // An age is marked rather than flown to: ten centuries of every region have no middle worth landing on.
  if (era) setAge(id);
  else if (!id && age && panel.current === age) setAge(null);
  viewer.select(era ? null : id);
  panel.show(id);
  if (era && fly) findAge(id);
  else if (id && fly) {
    const e = folio.entries[id]!;
    if (e.kind === 'thread' && !on.has(id)) { on.add(id); applyLayers(); } // nothing to see there otherwise
    // Land with some surroundings in view: about a century around an event, more around a lane.
    const [x, y, w, h] = e.box;
    const pad = e.kind === 'lane' || e.kind === 'thread' ? [400, 200] : [900, 700];
    viewer.flyTo([x - pad[0]!, y - pad[1]!, w + 2 * pad[0]!, h + 2 * pad[1]!], { maxZ: e.kind === 'event' || e.kind === 'image' ? 11 : 5, instant: fly === 'instant' });
  } else if (id && !era && !phone() && folio.entries[id]) viewer.reveal(folio.entries[id]!.box);
  writeHash();
}
viewer.onPick = (ref) => {
  // On empty paper, or with Escape, whatever was opened last is put away: a picture, a page, the index, a marked age.
  if (plate.open) { plate.close(); return; }
  if (ref || panel.current) select(ref);
  else if (contents.open) contents.toggle(false);
  else setAge(null);
};

/** The age marked across the chart, if any (it is not kept between visits). */
let age: string | null = null;
function setAge(id: string | null) {
  if (age === id) return;
  age = id;
  const e = id ? folio.entries[id] : undefined;
  viewer.setAge(e ? { top: e.box[1], bottom: e.box[1] + e.box[3], color: e.color ?? '#A88432', label: `${e.title}, ${plainDates(e.dates)}` } : null);
  contents.set({ age: id });
  writeHash();
}
/** The chart stays where it is while a good part of the age can be seen. If not, it slides, without zooming, to the
 *  nearest great event of that age, so there is always something to see. */
function findAge(id: string) {
  const [, top, , h] = folio.entries[id]!.box, { cx } = viewer.view;
  if (viewer.shows(top, top + h)) return;
  const near = Object.values(folio.entries).filter((e) => e.kind === 'event' && e.drawn && e.box[1] >= top && e.box[1] <= top + h)
    .sort((a, b) => Number(a.prominence > 2) - Number(b.prominence > 2) || Math.abs(a.box[0] - cx) - Math.abs(b.box[0] - cx))[0];
  viewer.slideTo(near ? near.box[0] + near.box[2] / 2 : cx, near ? near.box[1] + near.box[3] / 2 : top + h / 2);
}

// ---- deep links: #v=<cx>,<cy>,<zoom>&s=<id>&at=<x>,<y>
// `at` is where the item stood when the link was made. Every build can move things, so a link's view
// is only trusted while its item is still there; otherwise the link goes to wherever the item is now.
const placeOf = (id: string) => folio.entries[id]!.box.slice(0, 2).map(Math.round).join(',');
let hashTimer = 0;
/** A "meanwhile" page holds its year across the chart for as long as it is open. */
function pinnedYear(): number | null {
  const c = panel.current;
  return c?.startsWith('meanwhile:') && Number.isFinite(Number(c.slice(10))) ? Number(c.slice(10)) : null;
}
function syncPin() { viewer.setPinned(pinnedYear()); }
/** What the chart holds, to check an address against (share.ts): anything else in a link is left out. */
const known: Known = {
  page: (id) => !!folio.entries[id] || id === 'credits' || id === 'lifetime'
    || (/^meanwhile:-?\d+$/.test(id) && Number(id.slice(10)) >= dl.time.year0 && Number(id.slice(10)) <= dl.time.year1),
  lens: (id) => !!dl.lenses?.some((l) => l.id === id),
  colours: (id) => dl.lenses?.find((l) => l.id === id)?.forms?.map((f) => f.color) ?? [],
  thread: (id) => folio.threads.some((t) => t.id === id),
  lane: (id) => folio.lanes.some((l) => l.id === id),
  age: (id) => folio.entries[id]?.kind === 'era',
  width: dl.width,
  height: dl.height,
};
/** The address of the chart as it is now (decision 89): its view, page, lens, threads, comparison, map and age. */
function hashNow(): string {
  const c = panel.current;
  return writePlace({
    view: viewer.view, page: c ?? undefined, at: c && folio.entries[c] ? placeOf(c) : undefined,
    lens: held('lens'), only: held('only'), threads: [...on].filter((l) => l.startsWith('thread:')).map((l) => l.slice(7)),
    comparisonYear: moment.comparisonYear,
    follow: panel.following, beside: panel.beside, map: moment.size, age, world: moment.size === 'folded' ? null : mapView(),
  });
}
/**
 * Retracing (decision 84): a deliberate step (another page, a flight, a jump to a region, an age or the whole of time)
 * starts a new entry in the browser's history, so Back and Forward return to the views before and after it. Panning
 * and zooming only rewrite the entry you are on. Going back must not itself become a step.
 */
let pushNext = false, retracing = false;
function step() {
  if (atlas.inert || retracing) return;
  clearTimeout(hashTimer);
  history.replaceState(null, '', `#${hashNow()}`);
  pushNext = true;
}
function writeHash() {
  clearTimeout(hashTimer);
  syncPin();
  if (atlas.inert) return;
  hashTimer = window.setTimeout(() => {
    if (atlas.inert) return;
    const hash = hashNow();
    if (pushNext && hash !== location.hash.slice(1)) history.pushState(null, '', `#${hash}`);
    else history.replaceState(null, '', `#${hash}`);
    pushNext = false;
    if (world) remember('mt-view', hash);
    const c = panel.current, name = !c ? '' : folio.entries[c]?.title ?? (c === 'credits' ? 'Credits' : c.startsWith('meanwhile:') ? `Around ${formatYear(Number(c.slice(10)))}` : 'Your lifetime');
    document.title = name ? `${name} – Mappa Temporis` : 'Mappa Temporis';
    saved.visited(c);
  }, 250);
}
viewer.onViewChange = writeHash;

/**
 * Go to an address. `whole`: the address is the whole state (going back or forward, a saved view), so what it leaves
 * out is off. Otherwise (a link opened in a new tab, an old link) what it leaves out stays as this browser had it.
 */
function readHash(opened = false, hash = location.hash.slice(1), travel = false, whole = false) {
  const p = readPlace(hash, known), s = p.page, v = p.view;
  const view = () => { if (v) { if (travel) viewer.glideTo(v); else viewer.setView(v); } };
  drawPlace(p, whole);
  // The state kept beside comes last: its page says it is kept.
  const besides = () => {
    if (!whole && p.beside === undefined) return;
    const b = p.beside ?? null;
    if ((panel.beside ?? null) !== b) { if (b) keepBeside(b); else beside.hide(); }
  };
  if (s && folio.entries[s] && (!v || p.at !== placeOf(s))) { view(); select(s, opened ? 'instant' : true); besides(); return; }
  // First the page, then the view: how far the paper can be pulled depends on what lies over it.
  if (s === 'credits') void showCredits();
  else if (s === 'lifetime') { if (born) showLifetime(false); }
  else if (s?.startsWith('meanwhile:')) showMeanwhile(Number(s.slice(10)));
  else select(s && folio.entries[s] ? s : null);
  besides();
  view();
}
/** The map's own view, when it has been moved from where the year puts it (moment.ts). */
function mapView(): Place['world'] { return moment.view; }
function setMapView(w: Place['world']) { if (JSON.stringify(w ?? null) !== JSON.stringify(moment.view)) moment.look(w ?? null); }
/** What an address draws: the lens, the threads, the thread followed, the map and the age marked. */
function drawPlace(p: Place, whole: boolean) {
  const layers = [...on].sort().join();
  if (whole || p.lens !== undefined) {
    for (const l of [...on]) if (l.startsWith('lens:') || l.startsWith('only:')) on.delete(l);
    if (p.lens) { on.add(`lens:${p.lens}`); if (p.only) on.add(`only:${p.only}`); }
  }
  if (whole || p.threads !== undefined) {
    for (const l of [...on]) if (l.startsWith('thread:')) on.delete(l);
    for (const t of p.threads ?? []) on.add(`thread:${t}`);
  }
  if ([...on].sort().join() !== layers) applyLayers();
  if (whole || p.follow !== undefined) panel.following = p.follow ?? null;
  if (whole || p.map !== undefined) { const m = p.map ?? 'folded'; if (moment.size !== m) moment.resize(m); }
  if ((whole || p.map !== undefined) && moment.comparisonYear !== (p.comparisonYear ?? null)) moment.compare(p.comparisonYear ?? null);
  if (whole || p.world !== undefined) setMapView(p.world ?? null);
  if (whole || p.age !== undefined) setAge(p.age ?? null);
}

const THIS_YEAR = new Date().getFullYear();
/** Your lifetime (decision 69): kept in this browser only, never in a link. */
let born = birthYear(recall('mt-born') ?? '', THIS_YEAR);
for (const l of JSON.parse(recall('mt-layers') ?? '[]') as string[]) if (folio.threads.some((t) => `thread:${t.id}` === l)) on.add(l);
if (recall('mt-atmosphere') !== 'off') on.add('atmosphere');
const storedLens = recall('mt-lens');
if (storedLens && dl.lenses?.some((l) => l.id === storedLens)) on.add(`lens:${storedLens}`);

// ---- top left: the index, behind the rose; and, while it is shut, the lens that is on with its key.
const guide = $('guide');
function dismissGuide() {
  if (guide.hidden) return;
  guide.hidden = true;
  remember('mt-guided', '1');
}
function offerGuide() {
  if (!world || recall('mt-guided') || storedLens || !guide.hidden) return;
  guide.hidden = false;
  for (const event of ['pointerdown', 'wheel', 'keydown', 'hashchange']) {
    window.addEventListener(event, dismissGuide, { once: true, passive: true });
  }
}

const rose = $<HTMLButtonElement>('rose');
const keyEl = $('key');
let keyOpen = recall('mt-key') === 'open';
const contents = new Contents($('index'), dl, folio, (e: FolioEntry) => (e.kind === 'thread' ? folio.threads.find((t) => `thread:${t.id}` === e.id)?.color : e.color) ?? lensColor({ conflict: 'war', treaty: 'power', spread: 'religion' }[e.kind as string] ?? '') ?? (e.laneId ? inkOf(e.laneId, e.kind === 'lane' ? undefined : e.years?.[0]) : '#6B5F55'),
  { first: dl.time.year0, last: dl.time.year1 });

function setLens(id: string | null) {
  for (const l of [...on]) if (l.startsWith('lens:') || l.startsWith('only:')) on.delete(l);
  if (id) on.add(`lens:${id}`);
  applyLayers();
}
function setOnly(color: string | null) {
  for (const l of [...on]) if (l.startsWith('only:')) on.delete(l);
  if (color) on.add(`only:${color}`);
  applyLayers();
}
function renderKey() {
  const l = activeLens();
  keyEl.classList.toggle('on', !!l && !contents.open);
  keyEl.inert = !l || contents.open;
  if (!l) return;
  const folds = !!l.forms?.length;
  keyEl.innerHTML = `<div class="row held" style="${inked(l.color)}"><i class="patch"></i><span class="name">${amp(l.name)}</span>
    ${folds ? `<button type="button" class="toggle-key" aria-expanded="${keyOpen}">${keyOpen ? 'Hide key' : 'Key'}</button>` : ''}
    <button type="button" class="off" aria-label="Clear lens">Clear</button></div>${folds && keyOpen ? keyOf(l, held('only')) : ''}`;
}
keyEl.addEventListener('click', (e) => {
  const t = (e.target as HTMLElement).closest<HTMLElement>('button');
  if (!t) return;
  if (t.classList.contains('off')) { setLens(null); rose.focus(); return; }
  else if (t.dataset.only) setOnly(held('only') === t.dataset.only ? null : t.dataset.only);
  else { keyOpen = !keyOpen; remember('mt-key', keyOpen ? 'open' : 'closed'); renderKey(); layout(); }
  const controls = keyEl.querySelectorAll('button');
  [...controls].find((button) => button.dataset.only === t.dataset.only)?.focus({ preventScroll: true });
});

/** What every lane wears under the lens that is on, for the map: its form, its own colour, or the faded tint. */
function lensInks(): LensInks | null {
  const lens = held('lens'), only = held('only');
  if (!lens) return null;
  const FADED = '#C6B798';
  return Object.fromEntries([...inks].map(([id, i]) => [id, (i.tints[lens]?.length ? i.tints[lens]! : [[-1e6, i.lenses.has(lens) ? i.color : FADED] as [number, string]]).map(([y, c]) => [y, only && c !== only ? FADED : c] as [number, string])]));
}

function applyLayers() {
  viewer.setLayers(on);
  const lens = held('lens');
  root.style.setProperty('--needle', activeLens()?.color ?? RED);
  contents.set({ lens, threads: new Set([...on].filter((l) => l.startsWith('thread:')).map((l) => l.slice(7))), engravings: on.has('atmosphere'), born, age });
  renderKey();
  moment.setInks(lensInks());
  layout();
  if (lens !== panel.lens) { panel.lens = lens; if (panel.current && folio.entries[panel.current]) panel.show(panel.current, true); }
  remember('mt-layers', JSON.stringify([...on].filter((l) => l.startsWith('thread:'))));
  remember('mt-atmosphere', on.has('atmosphere') ? 'on' : 'off');
  remember('mt-lens', lens ?? '');
  writeHash();
}

contents.onLens = (id) => {
  if (phone() && id) keyOpen = false;
  setLens(id);
  if (phone() && id) { contents.toggle(false); rose.focus(); }
};
contents.onKey = () => {
  keyOpen = true;
  contents.toggle(false);
  keyEl.querySelector<HTMLButtonElement>('.toggle-key')?.focus();
};
contents.onEngravings = (yes) => { if (yes) on.add('atmosphere'); else on.delete('atmosphere'); applyLayers(); };
contents.onPick = (id, year) => { select(id, true); if (year !== undefined) toYear(id, year); panel.offerResults(); };
/** A state found by a question about a year ("China in 1200") is shown at that year, not as a whole. */
function toYear(id: string, year: number) {
  const e = folio.entries[id];
  if (!e || e.kind !== 'lane') return;
  const [x, , w] = e.box, y = yearToY(dl, year);
  viewer.flyTo([x - 400, y - 900, w + 800, 1800], { maxZ: 5 });
}
// A lens or a region found by name: the index steps aside so the chart can show it.
contents.near = () => viewer.centerYear;

// ---- the reader's own page (saved.ts, decision 88): views saved by name, notes, the pages opened lately, and
// the way back to where the last visit ended. Kept in this browser only; a view is only ever an address.
const saved = new Saved(folio);
/** What an address shows, in words: its page, or the region and year at its middle. */
function describe(hash: string): string {
  const p = new URLSearchParams(hash), s = p.get('s'), v = p.get('v')?.split(',').map(Number);
  const e = s ? folio.entries[s] : undefined;
  if (e) return e.title;
  if (s?.startsWith('meanwhile:') && Number.isFinite(Number(s.slice(10)))) return `Around ${formatYear(Number(s.slice(10)))}`;
  if (!v || v.length !== 3 || !v.every(Number.isFinite)) return 'The chart';
  const region = dl.regions.find((r) => { const [a, b] = regionExtentAt(r, v[1]!) ?? [r.x0, r.x1]; return v[0]! >= a && v[0]! <= b; });
  return `${region?.name ?? 'The chart'}, ${formatYear(roundYear(yToYear(dl, v[1]!)))}`;
}
saved.now = () => { const hash = hashNow(); return { hash, name: describe(hash), year: Math.round(viewer.centerYear) }; };
saved.nameOf = describe;
saved.yearOf = (hash) => {
  const v = new URLSearchParams(hash).get('v')?.split(',').map(Number);
  return v && v.length === 3 && v.every(Number.isFinite) ? formatYear(roundYear(yToYear(dl, v[1]!))) : '';
};
saved.onGo = (hash) => { step(); if (phone()) contents.toggle(false); readHash(false, hash, true, true); };
saved.onOpen = (id) => { if (phone()) contents.toggle(false); select(id, true); };
saved.onForgotten = () => { setBorn(null); contents.forgetRecent(); };
contents.setOwn(saved);

// ---- taking the chart away (print.ts, decision 89): a link, a printed sheet, a picture; each with its sources.
const linkNow = () => `${location.origin}${location.pathname}${location.search}#${hashNow()}`;
type Credit = { title: string; credit: string; license: string };
let manifest: Record<string, Credit> | null = null;
/** Where the pictures come from, read the first time a sheet may need it. */
const sources = () => manifest ? Promise.resolve(manifest)
  : fetch(`${BASE}img/manifest.json`).then((r) => r.json() as Promise<Record<string, Credit>>).then((m) => (manifest = m)).catch(() => ({} as Record<string, Credit>));
/** The chart as drawn now, cut to its frame, with what to print around it. */
function sheetNow(): { chart: HTMLCanvasElement; sheet: Sheet } {
  const canvas = $<HTMLCanvasElement>('view'), b = viewer.bounds, v = viewer.view, k = viewer.scale;
  const W = canvas.clientWidth, H = canvas.clientHeight, x0 = v.cx - W / 2 / k, y0 = v.cy - H / 2 / k;
  // The ruler, then the chart in sight (not what lies under the index), then a state kept beside it, as on screen.
  const ruler = parseFloat(getComputedStyle(root).getPropertyValue('--ruler')) || 64;
  const strip = beside.lane ? $('beside').querySelector<HTMLElement>('.strip') : null, at = canvas.getBoundingClientRect();
  const side = strip?.getBoundingClientRect(), from = (b.left - x0) * k, to = side ? side.right - at.left : (b.right - x0) * k + 6;
  const chart = cut(canvas, [[0, ruler], [from, Math.min(W, to)]], Math.min(H, (b.bottom - y0) * k + 6));
  if (strip && side) {
    // The strip is its own canvas: printed where it stands, shifted left by what was cut out under the index.
    const ctx = chart.getContext('2d')!, d = canvas.width / Math.max(1, W), shift = from - ruler;
    const sx = (side.left - at.left - shift) * d, sy = (side.top - at.top) * d;
    ctx.save();
    ctx.beginPath();
    ctx.rect(sx, sy, side.width * d, side.height * d);
    ctx.clip();
    for (const c of strip.querySelectorAll('canvas')) {
      const r = c.getBoundingClientRect();
      if (getComputedStyle(c).visibility !== 'hidden' && c.width) ctx.drawImage(c, (r.left - at.left - shift) * d, (r.top - at.top) * d, r.width * d, r.height * d);
    }
    ctx.restore();
    ctx.fillStyle = '#2B2420';
    ctx.font = `600 ${Math.round(13 * d)}px 'Book UI', Georgia, serif`;
    ctx.fillText(beside.lane!.name, sx + 8 * d, sy - 8 * d);
  }
  const credits = [...new Set(dl.items.flatMap((it) => {
    if (it.k !== 'image' || !it.b || (it.layer && !on.has(it.layer))) return [];
    if (it.b[0] > b.right || it.b[2] < b.left || it.b[1] > b.bottom || it.b[3] < b.top) return [];
    const m = manifest?.[it.id], e = folio.entries[it.ref ?? '']?.image, plate = folio.plates[it.id];
    const name = plate?.caption ?? e?.caption ?? m?.title ?? it.id, by = m ?? e;
    return [by ? `${name} (${by.credit}, ${by.license})` : `${name} (see Credits)`];
  }))];
  return { chart, sheet: { title: describe(hashNow()), years: `${formatYear(roundYear(yToYear(dl, b.top)))} – ${formatYear(roundYear(yToYear(dl, b.bottom)))}`, url: linkNow(), credits } };
}
saved.link = linkNow;
saved.onCopy = copyText;
saved.onPrint = () => { void sources().then(() => window.print()); };
saved.onPicture = () => {
  void sources().then(() => {
    const { chart, sheet } = sheetNow();
    download(picture(chart, sheet), `mappa-temporis-${sheet.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}.png`);
  });
};
// The browser's own printing (⌘P) prints the same sheet.
window.addEventListener('beforeprint', () => { const { chart, sheet } = sheetNow(); lay(chart, sheet); });
window.addEventListener('afterprint', unlay);
contents.onFoundLens = (id) => { setLens(id); contents.toggle(false); };
contents.onRegion = (i, year) => {
  step();
  contents.toggle(false);
  const r = dl.regions[i]!, cy = yearToY(dl, year ?? viewer.centerYear), [x0, x1] = regionExtentAt(r, cy) ?? [r.x0, r.x1];
  viewer.slideTo((x0 + x1) / 2, cy);
};
panel.onResults = () => {
  select(null);
  contents.focus();
};
contents.onAge = (id) => {
  if (age === id) { if (panel.current === id) select(null); setAge(null); return; }
  if (panel.current && folio.entries[panel.current]?.kind === 'era') select(null);
  if (phone()) contents.toggle(false);
  setAge(id);
  findAge(id);
};
contents.onRead = (id) => select(id);
contents.onCredits = () => { if (phone()) contents.toggle(false); void showCredits(); };
async function showCredits() {
  if (panel.current !== 'credits') step();
  viewer.select(null);
  panel.showHtml('credits', await renderCredits(`${BASE}img/manifest.json`, new Map([
    ...Object.values(folio.entries).flatMap((e) => (e.image ? [[e.picture ?? e.id, e.image.caption] as [string, string]] : [])),
    ...Object.entries(folio.plates).map(([id, p]) => [id, p.caption] as [string, string]),
  ])));
  writeHash();
}
contents.onThread = (id) => {
  const key = `thread:${id}`;
  if (on.has(key)) { on.delete(key); if (panel.following === id) panel.following = null; applyLayers(); if (panel.current === key) select(null); return; }
  if (phone()) contents.toggle(false);
  on.add(key);
  applyLayers();
  select(key, true);
};
contents.onExample = (id) => follow(id);
contents.onYear = (year, fromSearch) => {
  showMeanwhile(year);
  if (fromSearch) panel.offerResults();
  const y = yearToY(dl, year), v = viewer.view;
  viewer.flyTo([v.cx - 5000, y - 1500, 10000, 3000], { maxZ: 8 });
};
contents.onToggle = (open) => {
  rose.setAttribute('aria-expanded', String(open));
  rose.title = open ? 'Close the index (.)' : 'The index: find, lenses, threads, ages (.)';
  remember('mt-tools', open ? 'open' : 'closed');
  // On a small screen one sheet at a time.
  if (open && !roomForBoth() && panel.current) select(null);
  if (open) dismissGuide();
  renderKey();
  layout();
};
rose.addEventListener('click', () => contents.toggle());

// ---- bottom left: the moment. The year and age under the pointer, and the world as it was.
const ages = Object.values(folio.entries).filter((e) => e.kind === 'era').map((e) => ({ id:e.id, name: e.title, top: e.box[1], bottom: e.box[1] + e.box[3] })).sort((a, b) => a.top - b.top);
const moment = new Moment($('moment'), ages, `${BASE}atlas/${SHEET}.atlas.json`);
const laneOf = (ref: string | null) => {
  const e = ref ? folio.entries[ref] : undefined;
  return e ? (e.kind === 'lane' ? e.id : e.laneId || null) : null;
};
const frame = world ? bindFrame(viewer, dl, folio, ages, id => select(id, true), step) : null;
let cursorYear: number | null = null;
viewer.onFocus = (year, y, hover, selected, pointing) => {
  cursorYear = Math.round(year);
  frame?.update();
  beside.update();
  // A held year (a "meanwhile" page is open) is the moment everywhere: the line, the strip and the map agree on it.
  const held = pinnedYear();
  if (held !== null) moment.set(held, yearToY(dl, held), laneOf(selected), 'held');
  // The folded year's link stays put while the pointer travels to it.
  else if (moment.size === 'folded') {
    const center = viewer.centerYear;
    moment.set(center, yearToY(dl, center), laneOf(selected));
  } else moment.set(year, y, laneOf(hover) ?? laneOf(selected), pointing ? 'pointer' : 'center');
  // The ruler marks the middle only while the strip gives the middle's year.
  viewer.markCenter(held === null && (moment.size === 'folded' || !pointing));
};
moment.onExplore = (year) => showMeanwhile(year);
// The map and the chart point at each other: a state pointed at on the map is marked on the chart (decision 90).
moment.onHoverLane = (lane) => viewer.indicate(lane && folio.entries[lane] ? lane : null);
moment.onView = () => writeHash();
// ---- watching time pass (watch.ts, decision 91): a scale of years, steps and play, under the map.
const watch = new Watch($('moment').querySelector<HTMLElement>('.watch')!, {
  years: [dl.time.year0, dl.time.year1], yOf: (year) => yearToY(dl, year), yearOf: (y) => yToYear(dl, y),
  view: () => viewer.view, center: () => viewer.centerYear, go: (v) => viewer.setView(v),
  // A year held by a "meanwhile" page lets go, so that the strip and the map follow the chart.
  starting: () => { if (pinnedYear() !== null) select(null); },
});
moment.onShown = (year) => watch.show(year);
moment.onPickLane = (laneId) => select(laneId, true);
moment.onSize = (size) => {
  remember('mt-map', size);
  writeHash();
  viewer.refreshFocus();
  if (size !== 'folded' && contents.open) contents.toggle(false);
  layout();
};

// ---- the sheets share the screen: the chart keeps to what they leave open.
const folioEl = $('folio'), indexEl = $('index'), momentEl = $('moment');
panel.onToggle = (open) => {
  syncPin();
  // A new page completes the selection. The index can still be reopened explicitly.
  const keepYear = !open && phone() && root.classList.contains('picked') ? viewer.centerYear : null;
  if (open && phone() && keyOpen) { keyOpen = false; renderKey(); }
  if (open && contents.open) contents.toggle(false);
  layout();
  if (keepYear !== null) viewer.seek(yearToY(dl,keepYear));
};
const mapEl = momentEl.querySelector<HTMLElement>('.map')!;
// The map's sheet grows a line when it has something to say about its borders: the corner is laid out again.
let mapH = 0;
new ResizeObserver(() => { if (mapEl.offsetHeight !== mapH) { mapH = mapEl.offsetHeight; layout(); } }).observe(mapEl);

// ---- reading (decision 85): a name in a page or in the found list is marked on the chart while the pointer rests on
// it; a picture opens larger over the chart beside its page; a state can be kept beside the chart.
const named = (t: EventTarget | null) => {
  const a = (t as HTMLElement | null)?.closest?.<HTMLElement>('[data-go], [data-ref]');
  const id = a?.dataset.go ?? a?.dataset.ref;
  return id && folio.entries[id]?.box ? id : null;
};
for (const el of [folioEl, indexEl]) {
  el.addEventListener('pointerover', (e) => viewer.indicate(named(e.target)));
  el.addEventListener('pointerleave', () => viewer.indicate(null));
  el.addEventListener('focusin', (e) => viewer.indicate(named(e.target)));
  el.addEventListener('focusout', () => viewer.indicate(null));
}
const plate = new Plate($('plate'));
panel.onEnlarge = (id) => { const e = folio.entries[id]; if (e?.image) plate.show(e); };
const beside = new Beside($('beside'), viewer);
function keepBeside(id: string | null) {
  const e = id ? folio.entries[id] : undefined, l = id ? folio.lanes.find((x) => x.id === id) : undefined;
  if (e && phone() && moment.size !== 'folded') moment.resize('folded');
  if (e) beside.show({ id: e.id, name: e.title, cx: l ? l.cx : e.box[0] + e.box[2] / 2 });
  panel.beside = e ? e.id : null;
  if (panel.current && folio.entries[panel.current]) panel.show(panel.current, true);
  layout();
  writeHash();
}
panel.onBeside = keepBeside;
beside.onClose = () => keepBeside(null);
function layout() {
  const picked = folioEl.classList.contains('open');
  momentEl.inert = phone() && (picked || contents.open);
  root.classList.toggle('picked', picked);
  // On the world sheet the year strip is always there, the width of the chart, and the chart stands on it; the map,
  // when it is open, hangs above the strip like any other sheet laid on the chart.
  const strip = world && !phone();
  viewer.setInsets(phone()
    ? { l: 0, r: beside.width, b: picked ? folioEl.offsetHeight : momentEl.offsetHeight }
    : { l: contents.open ? indexEl.offsetWidth : 0, r: (picked ? folioEl.offsetWidth : 0) + beside.width, b: strip ? momentEl.offsetHeight : 0 });
  // The index, or the key, reaches down to the moment. When it needs the room, the map (never the year) steps aside.
  const keyH = keyEl.classList.contains('on') ? keyEl.scrollHeight : 0;
  root.style.setProperty('--key-h', `${keyH}px`);
  momentEl.classList.remove('aside');
  const sheet = strip ? mapEl : momentEl, sheetH = () => (strip ? mapEl.offsetHeight : momentEl.offsetHeight);
  const left = momentEl.offsetTop - (strip ? mapEl.offsetHeight : 0) - indexEl.offsetTop;
  if (!phone() && moment.size !== 'folded' && (contents.open ? moment.size === 'large' || contents.height > left : keyH > left)) momentEl.classList.add('aside');
  root.style.setProperty('--moment-h', `${momentEl.offsetHeight + (strip ? mapEl.offsetHeight : 0)}px`);
  // With the key above and the map below, the left column is as good as shut: fly beside it.
  const corners = keyH + sheetH(), room = window.innerWidth - sheet.getBoundingClientRect().right - (picked ? folioEl.offsetWidth : 0);
  viewer.aimLeft = !phone() && sheetH() > 0 && corners > atlas.clientHeight * 0.42 && room > 280 ? sheet.offsetWidth : 0;
}
contents.onPage = () => layout();
window.addEventListener('resize', () => {
  if (!roomForBoth() && contents.open && panel.current) select(null);
  layout();
});
// A pinch over a sheet must not blow up the whole page: neither as a wheel with the control key, nor, in Safari,
// as a gesture.
window.addEventListener('wheel', (e) => { if (e.ctrlKey) e.preventDefault(); }, { passive: false });
document.addEventListener('gesturestart', (e) => e.preventDefault());

// ---- what is pointed at, named beside the pointer wherever the chart's own words are too small to read.
const tip = $('tip');
let tipTimer = 0;
viewer.onPoint = (ref, x, y, textPx) => {
  clearTimeout(tipTimer);
  const e = ref ? folio.entries[ref] : undefined;
  if (!e || (textPx !== null && textPx >= 10 && e.kind !== 'lane')) { tip.classList.remove('on'); return; }
  const show = () => {
    if (tip.dataset.ref !== ref) { tip.innerHTML = `${amp(e.title)}<span>${inEras(plainDates(e.dates))}</span>`; tip.dataset.ref = ref!; }
    const w = tip.offsetWidth, h = tip.offsetHeight;
    tip.style.transform = `translate(${Math.round(x + 18 + w > atlas.clientWidth - 8 ? x - w - 14 : x + 18)}px, ${Math.round(y + 20 + h > atlas.clientHeight - 8 ? y - h - 14 : y + 20)}px)`;
    tip.classList.add('on');
  };
  if (tip.classList.contains('on')) show(); else tipTimer = window.setTimeout(show, 90);
};

// ---- threads: follow a story across regions (Phase 4)
/** Follow a thread: draw it, and step from its first stop; the sheet's bar leads to the rest. */
function follow(threadId: string | null) {
  panel.following = threadId;
  if (!threadId) { if (panel.current) panel.show(panel.current, true); return; }
  if (!on.has(`thread:${threadId}`)) { on.add(`thread:${threadId}`); applyLayers(); }
  const first = folio.threads.find((t) => t.id === threadId)?.events[0];
  if (first) select(first, true);
}
panel.onFollow = follow;

// ---- meanwhile: everything at one year (Phase 4). Opened from the moment, with Y (the year under the
// cursor), by typing a year in the index, or by clicking the year ruler.
const meanwhile = new Meanwhile(folio, dl.regions.map((r) => r.name), inkOf);
let cameFrom: string | null = null;
function showMeanwhile(year: number) {
  if (panel.current !== `meanwhile:${year}`) step();
  // It leads back to the page it was opened from, also after some steps through the years.
  if (!panel.current?.startsWith('meanwhile:')) cameFrom = panel.current && folio.entries[panel.current] ? panel.current : null;
  viewer.select(null);
  panel.showHtml(`meanwhile:${year}`, meanwhile.render(year, cameFrom ? folio.entries[cameFrom] : undefined));
  if (phone()) viewer.seek(yearToY(dl,year));
  writeHash();
}
panel.onMeanwhile = showMeanwhile;
panel.digest = (e, year) => meanwhile.digest(e, year);
viewer.onRulerClick = (year) => showMeanwhile(roundYear(year)); // pointed at by hand; a typed year is meant exactly

// ---- your lifetime: a year of birth marks your years across the chart
function setBorn(year: number | null) {
  born = year;
  remember('mt-born', year ? String(year) : '');
  viewer.setBand(year ? { from: year, to: THIS_YEAR + 1, label: `Your lifetime, from ${year}` } : null);
  contents.set({ born });
}
function showLifetime(fly: boolean) {
  if (panel.current !== 'lifetime') step();
  viewer.select(null);
  panel.showHtml('lifetime', renderLifetime(folio, born!, THIS_YEAR), RED);
  if (fly) {
    const a = yearToY(dl, born!), b = yearToY(dl, Math.min(THIS_YEAR + 1, dl.time.year1));
    viewer.flyTo([viewer.view.cx - 1500, a - (b - a) * 0.25, 3000, (b - a) * 1.35]);
  }
  writeHash();
}
contents.onBorn = (text) => {
  if (!text) { setBorn(null); if (panel.current === 'lifetime') select(null); return true; }
  const y = birthYear(text, THIS_YEAR);
  if (!y) return false;
  setBorn(y);
  if (phone()) contents.toggle(false);
  showLifetime(true);
  return true;
};

// ---- keys. Escape empties the find field, then closes the index; only then does it reach the chart (and put the
// sheet away).
window.addEventListener('keydown', (e) => {
  if ($<HTMLDialogElement>('discoveries').open || atlas.inert || e.key !== 'Escape' || !contents.open) return;
  e.stopImmediatePropagation();
  contents.back();
  if (!contents.open) rose.focus({ preventScroll: true });
}, true);
const typing = (e: KeyboardEvent) => !!(e.target as HTMLElement).closest?.('input, textarea');
const page = (tab: Tab) => { if (contents.open && contents.page === tab) contents.toggle(false); else contents.toggle(true, tab); };
const foldMap = () => moment.resize(moment.size === 'folded' ? 'small' : 'folded');
window.addEventListener('keydown', (e) => {
  if ($<HTMLDialogElement>('discoveries').open) return;
  if (((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') || (!typing(e) && e.key === '/')) {
    e.preventDefault();
    searchAtlas();
    return;
  }
  if (atlas.inert || typing(e) || e.metaKey || e.ctrlKey || e.altKey) return;
  const act: Record<string, () => void> = {
    '.': () => contents.toggle(), '0': step,
    k: () => page('lenses'), t: () => page('threads'), l: () => page('time'), s: () => page('saved'),
    a: foldMap, y: () => showMeanwhile(roundYear(cursorYear ?? viewer.centerYear)),
  };
  act[e.key.toLowerCase()]?.();
});

// ---- begin
setBorn(born);
if (world) discoveries(folio, viewer, {
  open: id => { contents.toggle(false); setAge(null); select(id,true); },
  year: year => { contents.toggle(false); setAge(null); contents.onYear(year, false); },
  overview: () => { step(); select(null); contents.toggle(false); viewer.overview(); },
  follow: id => { contents.toggle(false); setAge(null); follow(id); },
  current: () => panel.current,
});
const freshOpening = world && (!location.hash || location.hash === '#home');
moment.resize(freshOpening ? 'folded' : (recall('mt-map') as MapSize | null) ?? 'folded');
applyLayers();
contents.toggle(!freshOpening && recall('mt-tools') === 'open' && !phone());
const museum = world ? createMuseum(folio, {
  y: year => yearToY(dl, year),
  paint: (canvas,x,y,scale) => viewer.excerpt(canvas,x,y,scale),
}) : null;

function searchAtlas() {
  if (atlas.inert) {
    history.pushState(null,'','#timeline');
    navigate();
  }
  contents.focus();
}
$('search-all').addEventListener('click', searchAtlas);
// The frame's words are pressed like every other word in the atlas: the swelled rule comes under them on the way in.
for (const id of ['search-all', 'rose']) $(id).querySelector('span')!.insertAdjacentHTML('beforeend', RULE);

function navigate(first = false) {
  clearTimeout(hashTimer);
  if (museum?.(lastView(), first)) return;
  const hash = location.hash.slice(1);
  const thread = new URLSearchParams(hash).get('follow');
  if (frame && (!hash || hash === 'home')) {
    contents.toggle(false);
    if (panel.current) select(null);
    setAge(null);
    if (moment.size !== 'folded') moment.resize('folded');
    frame.open(!first);
    clearTimeout(hashTimer);
    offerGuide();
  } else if (thread && folio.threads.some(t=>t.id === thread)) follow(thread);
  else if (hash === 'resume') readHash(true, lastView() ?? '', false, true);
  else if (hash === 'timeline') { offerGuide(); writeHash(); }
  else readHash(first, location.hash.slice(1), !first, !first);
  layout();
}
// Arriving is not a step either: the address you came by is where you are.
retracing = true;
try { navigate(true); } finally { retracing = false; }
window.addEventListener('hashchange', () => {
  retracing = true;
  try { navigate(); } finally { retracing = false; }
});

// Handy for debugging from the console.
Object.assign(window, { viewer });
