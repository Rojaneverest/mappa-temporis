// Compile content/ into the display list for the explorer.
//
//   1. load + validate + lint the YAML
//   2. tracks: chains of succession share a track; related lanes sit close   (packages/layout/tracks)
//   3. columns: each chain is a straight column that takes room only while alive (packages/layout/columns)
//   4. draw the frame, lanes, names, relations; mark everything on a collision grid
//   5. place labels and images by priority (P1 first), sliding/demoting when crowded
//   6. enforce density budgets per screen-sized window at each zoom level     (packages/layout/budget)
//   7. emit the display list; text is measured with the same Skia engine the renderer uses
import { readFileSync, readdirSync, writeFileSync, mkdirSync, copyFileSync, statSync, existsSync, rmSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import YAML from 'yaml';
import subsetFont from 'subset-font';
import type { CanvasKit, FontCollection } from 'canvaskit-wasm';
import { AtmosphereFile, DailyFile, FieldFile, LaneFile, LensContent as LensContentSchema, LensFile, MarginsFile, NotesFile, PeopleFile, Sheet, ThreadFile, VoicesFile, WhyFile, type Lane, type LaneImage, type LensContent, type Person, type Prominence, type Voice } from '../packages/core/src/schema.ts';
import { loadSheet } from '../packages/core/src/sheet.ts';
import { parseDate, parseSpan, formatDate, formatSpan, formatYear, roundYears } from '../packages/core/src/dates.ts';
import { makeTimescale, yearToYOf, yToYearOf, upyAt } from '../packages/core/src/timescale.ts';
import { INK, INK_SOFT, PAPER, laneColor, mix, PIGMENTS } from '../packages/core/src/palette.ts';
import { FONT_FILES, registerFonts } from '../packages/render/src/fonts.ts';
import { measure, type TextSpec } from '../packages/render/src/text.ts';
import { fadeAt } from '../packages/render/src/painter.ts';
import type { DisplayList, Fade, ImageItem, Item, PathItem, TextItem, TextRole } from '../packages/render/src/displaylist.ts';
import { assignTracks, type RelationKind, type TrackLane } from '../packages/layout/src/tracks.ts';
import { criticalPath, layoutColumns, packedWidth, type ColumnItem } from '../packages/layout/src/columns.ts';
import { Grid } from '../packages/layout/src/grid.ts';
import { overBudget, type BudgetMark } from '../packages/layout/src/budget.ts';
import { sourceLink, type Folio, type FolioEntry } from '../packages/render/src/folio.ts';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'apps/explorer/public');
/** Which sheet to build: content/sheets/<id>.yaml */
const SHEET_ID = process.argv[2] ?? 'classical-world';
const require = createRequire(import.meta.url);

// ---------------------------------------------------------------- design constants (world units)
const UNITS_PER_YEAR = 10;
const HEADER = 2400;
const FOOTER = 900;
const REGION_GAP = 200;
const GROUP_GAP = 80;
/** Lane width per weight step. */
const WEIGHT_W = [0, 30, 110, 180, 300, 440, 620];
/** Peoples and language families are a line of dots, so they keep one slim width (decision 60). */
const PEOPLE_W: Record<Prominence, number> = { 1: 130, 2: 110, 3: 90, 4: 50, 5: 0 };
const DEFAULT_WEIGHT: Record<Prominence, number> = { 1: 6, 2: 4, 3: 3, 4: 1, 5: 1 };
/** Screen width (CSS px) landmark lanes never drop below when zoomed out (decision 29). */
const LANE_MIN_PX: Partial<Record<Prominence, number>> = { 1: 7, 2: 3.5 };
/** Atmosphere engravings (decisions 30, 40): longest side per size, faint ink, visible at every zoom. */
const ENGRAVING_SIZE = { s: 2400, m: 3500, l: 5000 };
const ENGRAVING_ALPHA = 0.13;
/** Most of an engraving's box must be open paper. */
const ENGRAVING_MAX_OCCUPIED = 0.1;
/** A track is: margin, its widest lane, a gap, then label space. Thin lanes get thin tracks. */
const TRACK_MARGIN = 40;
const TRACK_GAP = 50;
// Rich by default (decisions 46–47): one event-text size band, readable (≥ 9 px) at the era view
// (s = 0.1); labels wrap narrow, 3–5 words a line. Below ~5 px the painter greeks text, so nothing
// fades to blank paper except the P4 whispers.
const LABEL_SPACE: Record<Prominence, number> = { 1: 320, 2: 280, 3: 240, 4: 120, 5: 0 };
const LABEL_SIZE: Record<Prominence, number> = { 1: 120, 2: 105, 3: 90, 4: 70, 5: 0 };
const LABEL_MAX_W: Record<Prominence, number> = { 1: 880, 2: 800, 3: 720, 4: 600, 5: 0 };
const IMAGE_LONG: Record<Prominence, number> = { 1: 2000, 2: 1400, 3: 900, 4: 0, 5: 0 };
/** A picture belongs beside its own lane: with another lane in between, it seems to be the neighbour's.
 *  So a smaller picture on the right side of the fence beats a large one across it: [size, lanes crossed]. */
const PICTURE_TRIES: [number, number][] = [[1, 0], [0.8, 0], [0.64, 0], [0.5, 0], [0.4, 0], [0.32, 0], [0.8, 1], [0.64, 1], [0.5, 1], [0.4, 1], [0.8, 99], [0.64, 99], [0.5, 99], [0.4, 99], [0.3, 99]];
/** Share of its labels' full width a lane reserves beside it (decision 62). Less than 1, because labels find
 *  free paper further out by themselves; at 1 the sheet is a fifth wider and half of that room stays empty. */
const LABEL_ROOM = 0.8;
/** The least room beside a stretch of lane with a major (P1–P2) event: tick, gap and a 320-unit wrap. */
const MAJOR_LABEL_ROOM = 430;
/** How far a quiet label may slide from its date, in units; landmark and major labels a quarter further. */
const LABEL_SLIDE = 450;
/** How far from its lane a label may stand, joined by a leader line. */
const LABEL_REACHES = [0, 200, 450, 800, 1200, 1700, 2200];
const slides: number[] = [];
const triesCache = new Map<number, { reach: number; dy: number }[]>();
/** Voices are set smaller than events of the same prominence. */
const VOICE_SCALE = 0.72;
const CAPTION_SIZE: Record<Prominence, number> = { 1: 64, 2: 54, 3: 46, 4: 0, 5: 0 };
const LABEL_FADE: Record<Prominence, Fade | undefined> = { 1: undefined, 2: undefined, 3: undefined, 4: [0.05, 0.08], 5: undefined };
const IMAGE_FADE: Record<Prominence, Fade | undefined> = { 1: undefined, 2: undefined, 3: [0.025, 0.04], 4: undefined, 5: undefined };
const LANE_NAME_FADE: Record<Prominence, Fade | undefined> = { 1: undefined, 2: undefined, 3: undefined, 4: [0.05, 0.08], 5: undefined };
/** A label or image may slide this far from its date before it is demoted. */
const MAX_SLIDE_YEARS = 28;
/** Density budgets per 1440×900 screen (decision 46). */
const BUDGET = { viewW: 1440, viewH: 900, labels: 220, images: 25 };

// ---------------------------------------------------------------- load content
const loadYaml = (path: string): unknown => YAML.parse(readFileSync(path, 'utf8'));
function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? walk(p) : f.endsWith('.yaml') ? [p] : [];
  });
}

const sheet = loadSheet(ROOT, SHEET_ID);
const margins = sheet.margins ? MarginsFile.parse(loadYaml(join(ROOT, 'content/margins.yaml'))) : undefined;
/** The left margin carries years, era names and turning points; the right one years and, optionally, the margins. */
const MARGIN_L = sheet.margins ? 3300 : 1700;
const MARGIN_R = sheet.margins ? 4300 : 1100;
const lanes: Lane[] = walk(join(ROOT, 'content/lanes')).flatMap((f) => {
  const parsed = LaneFile.safeParse(loadYaml(f));
  if (!parsed.success) {
    console.error(`✗ ${f}\n${parsed.error.issues.map((i) => `  ${i.path.join('.')}: ${i.message}`).join('\n')}`);
    process.exit(1);
  }
  return parsed.data.lanes;
});
const laneById = new Map(lanes.map((l) => [l.id, l]));
const people: Person[] = existsSync(join(ROOT, 'content/people'))
  ? walk(join(ROOT, 'content/people')).flatMap((f) => PeopleFile.parse(loadYaml(f)).people) : [];
const voices: Voice[] = existsSync(join(ROOT, 'content/voices.yaml')) ? VoicesFile.parse(loadYaml(join(ROOT, 'content/voices.yaml'))).voices : [];
const dailyCards = existsSync(join(ROOT, 'content/daily-life.yaml')) ? DailyFile.parse(loadYaml(join(ROOT, 'content/daily-life.yaml'))).cards : [];
const personById = new Map(people.map((p) => [p.id, p]));
const peopleOnLane = new Map<string, number>();
for (const p of people) if (p.prominence <= 4) peopleOnLane.set(p.lane, (peopleOnLane.get(p.lane) ?? 0) + 1);
const voicesOnLane = new Map<string, number>();
for (const v of voices) if (v.prominence <= 4) voicesOnLane.set(v.lane, (voicesOnLane.get(v.lane) ?? 0) + 1);
const lensDefs = existsSync(join(ROOT, 'content/lenses.yaml')) ? LensFile.parse(loadYaml(join(ROOT, 'content/lenses.yaml'))).lenses : [];
/** The lenses an item belongs to, from its themes. */
const lensesOf = (themes: string[]) => lensDefs.filter((l) => l.themes.some((t) => themes.includes(t))).map((l) => l.id);
/** Lens content (decision 59): content/lenses/<id>.yaml, drawn only while that lens is on. */
const lensContents: LensContent[] = existsSync(join(ROOT, 'content/lenses'))
  ? readdirSync(join(ROOT, 'content/lenses')).filter((f) => f.endsWith('.yaml')).map((f) => LensContentSchema.parse(loadYaml(join(ROOT, 'content/lenses', f)))) : [];
/** Not in the legend: a state without a working government keeps the receding tint. */
const NO_GOVERNMENT = { id: 'none', name: 'No central government', color: '#CFC6B4', note: 'No one government ruled the whole country.' };
{
  // Every id a lens file points at must exist.
  const eventIds = new Set(lanes.flatMap((l) => l.events.map((e) => e.id)));
  const bad: string[] = [];
  for (const c of lensContents) {
    const imgs = new Set(c.images.map((i) => i.id));
    const lane = (id: string, where: string) => { if (!laneById.has(id)) bad.push(`${c.lens}: ${where} → unknown lane ${id}`); };
    for (const k of c.conflicts) k.lanes.forEach((id) => lane(id, k.id));
    for (const a of c.arrows) { lane(a.from, `arrow ${a.label}`); lane(a.to, `arrow ${a.label}`); }
    for (const i of c.images) lane(i.lane, i.id);
    for (const k of c.cards) { lane(k.lane, k.id); if (k.image && !imgs.has(k.image)) bad.push(`${c.lens}: ${k.id} → unknown picture ${k.image}`); }
    for (const id of Object.keys(c.notes)) {
      if (!eventIds.has(id)) bad.push(`${c.lens}: note for unknown event ${id}`);
      if (lensContents.some((o) => o !== c && o.notes[id])) bad.push(`${c.lens}: event ${id} is explained by two lenses`);
    }
    for (const id of c.coincidences) if (!eventIds.has(id)) bad.push(`${c.lens}: coincidence with unknown event ${id}`);
    for (const id of Object.keys(c.remarks)) if (!c.states[id]) bad.push(`${c.lens}: remark on ${id}, which has no colour`);
    for (const t of c.treaties) t.lanes.forEach((id) => lane(id, t.id));
    for (const s of c.spreads) [...(s.from ? [s.from] : []), ...s.to].forEach((id) => lane(id, s.id));
    const forms = new Set([...c.forms.map((f) => f.id), NO_GOVERNMENT.id]);
    for (const [id, g] of Object.entries(c.states)) {
      lane(id, 'states');
      const l = laneById.get(id);
      const steps = typeof g === 'string' ? { start: g } : g;
      if (!('start' in steps)) bad.push(`${c.lens}: ${id} has no form at its start`);
      let last = -Infinity;
      for (const [at, form] of Object.entries(steps)) {
        if (!forms.has(form)) bad.push(`${c.lens}: ${id} → unknown form "${form}"`);
        if (at === 'start' || !l) continue;
        const y = parseDate(at).year, sp = parseSpan(l.span);
        if (y <= sp.start.year || y > sp.end.year) bad.push(`${c.lens}: ${id} changes in ${at}, outside ${l.span}`);
        if (y <= last) bad.push(`${c.lens}: ${id}: ${at} is out of order`);
        last = y;
      }
    }
  }
  if (bad.length) { console.error(`✗ lens content:\n  ${bad.join('\n  ')}`); process.exit(1); }
}
/** Which lenses each lane takes part in: its events (P1–P3) in the lens's themes, plus the lens's own content. */
const lensLanes = new Map<string, string[]>();
const addLensLane = (laneId: string, lens: string) => { const a = lensLanes.get(laneId) ?? []; if (!a.includes(lens)) a.push(lens); lensLanes.set(laneId, a); };
for (const l of lanes) for (const e of l.events) if (e.prominence <= 3) for (const id of lensesOf(e.themes)) addLensLane(l.id, id);
for (const c of lensContents) {
  for (const k of c.conflicts) for (const id of k.lanes) addLensLane(id, c.lens);
  for (const a of c.arrows) { addLensLane(a.from, c.lens); addLensLane(a.to, c.lens); }
  // Where a lens says how each state was governed, those states are the lens's lanes, and only those.
  if (Object.keys(c.states).length) for (const l of lanes) {
    lensLanes.set(l.id, (lensLanes.get(l.id) ?? []).filter((id) => id !== c.lens));
    if (c.states[l.id]) addLensLane(l.id, c.lens);
  }
}
/** What a state is coloured by, per lens: each form with the year it began (decision 66). */
type CourseStep = { from: number; form: { id: string; name: string; color: string; note: string } };
const coursesOf = (laneId: string): [string, CourseStep[]][] => lensContents.flatMap((c) => {
  const g = c.states[laneId];
  if (!g) return [];
  const form = (id: string) => c.forms.find((f) => f.id === id) ?? NO_GOVERNMENT;
  return [[c.lens, Object.entries(typeof g === 'string' ? { start: g } : g).map(([at, id]) => ({ from: at === 'start' ? -Infinity : parseDate(at).year, form: form(id) }))]];
});
/** A lane mark's colours under such a lens, from the top down (`shade` adjusts the form's colour). */
const tintsOf = (laneId: string, shade: (color: string) => string = (x) => x): Item['tints'] => {
  const all = coursesOf(laneId);
  return all.length ? Object.fromEntries(all.map(([lens, steps]) => [lens, steps.map((s) => [s.from === -Infinity ? -1e6 : Math.round(Y(s.from)), shade(s.form.color)] as [number, string])])) : undefined;
};
/** The one colour a mark at world y takes under such a lens. */
const tintAt = (laneId: string, y: number, shade: (color: string) => string = (x) => x): Item['tints'] => {
  const t = tintsOf(laneId, shade);
  return t && Object.fromEntries(Object.entries(t).map(([lens, steps]) => [lens, [[-1e6, steps.filter(([from]) => from <= y).at(-1)![1]]]]));
};
/** Lettering on a lane: pale on the deep colours, dark on the light ones. */
const lettering = (color: string) => (luminance(color) < 0.335 ? '#FFFDF6' : mix(color, INK, 0.75));
/** Why and what it changed, for events the lenses explain (shown in the Folio whatever the lens). */
const eventNotes = new Map<string, LensContent['notes'][string]>(lensContents.flatMap((c) => Object.entries(c.notes)));
// An event that stands for a whole war (same article, inside its years) is explained by that war's text.
for (const c of lensContents) for (const k of c.conflicts) {
  const sp = parseSpan(k.span);
  for (const l of lanes) for (const e of l.events) {
    const y = parseDate(e.date).year;
    if (!eventNotes.has(e.id) && y >= sp.start.year && y <= sp.end.year && e.sources.some((s) => k.sources.includes(s))) eventNotes.set(e.id, { cause: k.cause, consequence: k.consequence });
  }
}
// The same for an event that is itself a treaty.
for (const c of lensContents) for (const t of c.treaties) for (const id of t.lanes) for (const e of laneById.get(id)?.events ?? []) {
  if (!eventNotes.has(e.id) && isTreatyEvent(e, t)) eventNotes.set(e.id, { cause: t.cause, consequence: t.consequence, ask: 'happened' });
}
// And for an event that is the arrival of a faith: same lane, same moment.
for (const c of lensContents) for (const s of c.spreads) for (const id of s.to) for (const e of laneById.get(id)?.events ?? []) {
  if (!eventNotes.has(e.id) && isArrivalEvent(c.lens, e, s)) eventNotes.set(e.id, { cause: s.cause, consequence: s.consequence, ask: 'happened' });
}
function isArrivalEvent(lens: string, e: Lane['events'][number], s: LensContent['spreads'][number]): boolean {
  return e.prominence <= 3 && Math.abs(parseDate(e.date).year - parseDate(s.date).year) <= 2 && lensesOf(e.themes).includes(lens);
}
function isTreatyEvent(e: Lane['events'][number], t: LensContent['treaties'][number]): boolean {
  return Math.abs(parseDate(e.date).year - parseDate(t.date).year) <= 1 && e.sources.some((s) => t.sources.includes(s));
}
// Everything else that matters is explained in why.yaml.
const why = WhyFile.parse(loadYaml(join(ROOT, 'content/why.yaml'))).why;
const whyTwice = Object.keys(why).filter((id) => lensContents.some((c) => c.notes[id]));
for (const [id, w] of Object.entries(why)) if (!eventNotes.has(id)) eventNotes.set(id, { ...w, ask: 'happened' });
/** Our own words on the landmarks: every P1 lane has some, and every P1 event that no lens explains. */
const notes = NotesFile.parse(loadYaml(join(ROOT, 'content/notes.yaml')));
{
  const events = new Map(lanes.flatMap((l) => l.events.map((e) => [e.id, e] as const)));
  const bad = [
    ...Object.keys(notes.lanes).filter((id) => !laneById.has(id)).map((id) => `unknown lane ${id}`),
    ...Object.keys(notes.events).filter((id) => !events.has(id)).map((id) => `unknown event ${id}`),
    ...lanes.filter((l) => l.prominence === 1 && !notes.lanes[l.id]).map((l) => `landmark lane ${l.id} has no note`),
    ...Object.keys(why).filter((id) => !events.has(id)).map((id) => `why.yaml: unknown event ${id}`),
    ...whyTwice.map((id) => `why.yaml: ${id} is already explained in a lens`),
    ...[...events.values()].filter((e) => e.prominence === 2 && !notes.events[e.id] && !eventNotes.has(e.id)).map((e) => `major event ${e.id} has no why (content/why.yaml)`),
    ...[...events.values()].filter((e) => e.prominence === 1 && !notes.events[e.id] && !eventNotes.has(e.id)).map((e) => `landmark event ${e.id} has no note`),
  ];
  if (bad.length) { console.error(`✗ content/notes.yaml and why.yaml:\n  ${bad.join('\n  ')}`); process.exit(1); }
}
/** The receding tint of a lane colour under a lens it isn't part of: greyed and lightened, still solid. */
const recede = (color: string) => mix(mix(color, INK_SOFT, 0.35), PAPER, 0.62);
/** Movements and zones, the field between the lanes (decisions 52, 60). */
const field = existsSync(join(ROOT, 'content/field.yaml')) ? FieldFile.parse(loadYaml(join(ROOT, 'content/field.yaml'))) : FieldFile.parse({});
const lensCount = new Map<string, number>();
const groupOf = (l: Lane) => l.group ?? l.region;
const manifestPath = join(OUT, 'img/manifest.json');
const manifest: Record<string, { width: number; height: number; sizes: number[]; treatment: 'cutout' | 'plate' | 'backdrop' | 'coin'; credit: string; license: string; title: string; url: string }> =
  existsSync(manifestPath) ? JSON.parse(readFileSync(manifestPath, 'utf8')) : {};
lint();

// ---------------------------------------------------------------- Skia for measuring
const CanvasKitInit = require('canvaskit-wasm/bin/canvaskit.js');
const ckDir = dirname(require.resolve('canvaskit-wasm/bin/canvaskit.wasm'));
const ck: CanvasKit = await CanvasKitInit({ locateFile: (f: string) => join(ckDir, f) });
const fontBuffers = new Map<string, ArrayBuffer>();
for (const { file } of FONT_FILES) {
  const b = readFileSync(join(ROOT, 'assets/fonts', file));
  fontBuffers.set(file, b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
}
const fonts: FontCollection = ck.FontCollection.Make();
fonts.setDefaultFontManager(registerFonts(ck, fontBuffers));
fonts.enableFontFallback();
// Every native name must be drawable: each character needs a glyph in one of our fonts.
{
  const faces = [...fontBuffers.values()].map((b) => ck.Typeface.MakeTypefaceFromData(b)!).filter(Boolean);
  const missing: string[] = [];
  for (const l of [...lanes, ...people]) {
    if (!l.endonym) continue;
    for (const ch of new Set([...l.endonym.text].filter((c) => /[^\s\p{M}\u200d\u200c·]/u.test(c)))) {
      if (!faces.some((f) => f.getGlyphIDs(ch)[0] !== 0)) missing.push(`${l.id}: '${ch}' U+${ch.codePointAt(0)!.toString(16).toUpperCase()}`);
    }
  }
  for (const f of faces) f.delete();
  if (missing.length) {
    console.error(`✗ native names with characters no font can draw:\n  ${missing.join('\n  ')}`);
    process.exit(1);
  }
}

// ---------------------------------------------------------------- frame & tracks
const win = parseSpan(sheet.window);
const year0 = win.start.year;
const year1 = win.end.year;
// Piecewise time: each scaled stretch takes `factor` times the main scale's space per year —
// sparse deep time is squeezed, the crowded recent centuries are given room.
const timeParts: { year0: number; year1: number; upy: number }[] = [];
{
  const cuts = sheet.scale.map((c) => { const sp = parseSpan(c.span); return { a: Math.max(year0, sp.start.year), b: Math.min(year1, sp.end.year + 1), upy: UNITS_PER_YEAR * c.factor }; })
    .filter((c) => c.b > c.a).sort((p, q) => p.a - q.a);
  let at = year0;
  for (const c of cuts) {
    if (c.a > at) timeParts.push({ year0: at, year1: c.a, upy: UNITS_PER_YEAR });
    timeParts.push({ year0: c.a, year1: c.b, upy: c.upy });
    at = c.b;
  }
  if (at < year1) timeParts.push({ year0: at, year1, upy: UNITS_PER_YEAR });
}
const timeSegs = makeTimescale(HEADER, timeParts);
const Y = (year: number) => yearToYOf(timeSegs, year);
const yearAt = (y: number) => yToYearOf(timeSegs, y);
const upy = (year: number) => upyAt(timeSegs, year);
const yTop = Y(year0);
const yBottom = Y(year1);
const height = yBottom + FOOTER;

// A sheet shows its regions; when a region lists groups, only those groups.
const sheetRegions = new Map(sheet.regions.map((r) => [r.id, r.groups]));
const inSheet = (l: Lane) => sheetRegions.has(l.region) && (!sheetRegions.get(l.region)!.length || sheetRegions.get(l.region)!.includes(groupOf(l)));
const visibleLanes = lanes.filter((l) => {
  const s = parseSpan(l.span);
  return inSheet(l) && l.prominence !== 5 && s.end.year >= year0 && s.start.year <= year1;
});

/** Room a lane needs beside it: a little for a bare lane, more where its labels crowd, enough for a big image. */
function labelDemand(l: Lane, from = year0, to = year1): { right: number; left: number } {
  const sp = parseSpan(l.span);
  const a = Math.max(from, sp.start.year), b = Math.min(to, sp.end.year + 1);
  if (b <= a) return { right: 60, left: 0 };
  const inside = (d: string) => { const y = parseDate(d).year; return y >= a && y <= b; };
  const count = l.events.filter((e) => e.prominence <= 4 && inside(e.date)).length
    + ((peopleOnLane.get(l.id) ?? 0) + (voicesOnLane.get(l.id) ?? 0)) * (b - a) / Math.max(1, Math.min(year1, sp.end.year + 1) - Math.max(year0, sp.start.year))
    + 2 * l.images.filter((i) => manifest[i.id] && i.prominence <= 3 && inside(i.date)).length;
  // Labels per century of sheet height: a side holds ~3.5 three-line labels a century at the main scale.
  const perCentury = count / ((Y(b) - Y(a)) / (100 * UNITS_PER_YEAR));
  const wanted = count === 0 ? 60 : 100 + 230 * perCentury;
  const side = LABEL_MAX_W[l.prominence] + 80;
  const forLabels = Math.min(side, wanted) * LABEL_ROOM;
  // The busiest lanes (a modern state, Athens) also keep room on their left.
  const left = Math.min(side, Math.max(0, wanted - side));
  const bigImage = Math.max(0, ...l.images.filter((i) => manifest[i.id] && i.prominence <= 3).map((i) => {
    const asset = manifest[i.id]!;
    const long = IMAGE_LONG[i.prominence];
    return asset.width >= asset.height ? long : long * (asset.width / asset.height);
  }));
  // A major label needs the narrowest wrap that still reads, or it has nowhere to stand beside its lane.
  const major = l.events.some((e) => e.prominence <= 2 && inside(e.date)) ? MAJOR_LABEL_ROOM : 0;
  // Pictures may spill into open paper, so they only ask for part of their width.
  return { right: Math.max(forLabels, major, LABEL_ROOM * Math.min(bigImage * 0.5, LABEL_SPACE[l.prominence]), LABEL_ROOM * LABEL_SPACE[l.prominence] * 0.5), left: left * LABEL_ROOM };
}

/**
 * Territory over time (decision 57, content/power.json from Cliopatria): P1–P3 lanes swell at their
 * height and thin in decline — a lane is at full width at its own peak and never below 40% of it —
 * and the very largest empires are drawn a little wider than modest ones.
 */
const powerFile = existsSync(join(ROOT, 'content/power.json'))
  ? JSON.parse(readFileSync(join(ROOT, 'content/power.json'), 'utf8')) as { step: number; lanes: Record<string, [number, number][]> } : { step: 10, lanes: {} };
const powerCache = new Map<string, { peak: number; scale: number; at: (yr: number) => number } | null>();
function powerOf(l: Lane) {
  if (powerCache.has(l.id)) return powerCache.get(l.id)!;
  const rows = l.prominence <= 3 && l.basis !== 'people' ? powerFile.lanes[l.id] : undefined;
  let out: { peak: number; scale: number; at: (yr: number) => number } | null = null;
  if (rows && rows.length >= 3) {
    // Smooth over ±20 years so a border redrawn in one decade doesn't make the lane twitch.
    const smooth = rows.map(([y], i) => [y, rows.slice(Math.max(0, i - 2), i + 3).reduce((a, r) => a + r[1], 0) / rows.slice(Math.max(0, i - 2), i + 3).length] as [number, number]);
    const peak = Math.max(...smooth.map((r) => r[1]));
    if (peak >= 50_000) {
      const scale = Math.min(1.15, Math.max(0.8, 0.85 + 0.15 * Math.log10(peak / 1e6)));
      const at = (yr: number) => {
        const i = smooth.findIndex((r) => r[0] >= yr);
        const v = i <= 0 ? smooth[i === 0 ? 0 : smooth.length - 1]![1]
          : smooth[i - 1]![1] + (smooth[i]![1] - smooth[i - 1]![1]) * ((yr - smooth[i - 1]![0]) / (smooth[i]![0] - smooth[i - 1]![0]));
        return scale * (0.4 + 0.6 * Math.sqrt(Math.max(0, v) / peak));
      };
      out = { peak, scale, at };
    }
  }
  powerCache.set(l.id, out);
  return out;
}

/** Widest width a lane reaches in any of its segments. */
function laneMaxW(l: Lane): number {
  if (l.basis === 'people') return PEOPLE_W[l.prominence];
  const base = WEIGHT_W[DEFAULT_WEIGHT[l.prominence]]!;
  return Math.max(base, ...l.segments.map((s) => (s.weight ? WEIGHT_W[s.weight]! : base))) * Math.max(1, powerOf(l)?.scale ?? 1);
}

interface RegionLayout {
  id: string; name: string; short?: string;
  /** The region's extent sampled down the sheet (only where it has lanes). */
  samples: { y: number; x0: number; x1: number }[];
  /** Left and right limits over all time. */
  x0: number; x1: number;
}
/** How strongly a relation pulls two columns together when ordering them (decision 56). */
const REL_PULL: Record<RelationKind, number> = { succeeds: 3, becomes: 3, 'splits-into': 3, 'merges-into': 2, conquers: 1.5, influences: 0.6 };
const regionIndex = new Map(sheet.regions.map((r, i) => [r.id, i]));
interface Column { id: string; region: string; laneW: number; lanes: Lane[]; leftRoom: number }
/** Column of every lane, and where the lane's centre sits inside it. */
const columnOf = new Map<string, Column>();
const columns: Column[] = [];
const colItems: ColumnItem[] = [];
// Slid labels and rounded ends reach past a lane's dates; columns keep clear of that too.
const COLUMN_PAD = MAX_SLIDE_YEARS * 0.3 * UNITS_PER_YEAR;
/** Where a long lane's label room is worked out afresh: the changes of time scale, and two in antiquity. */
const DEMAND_CUTS = [-1000, 0, 1000, 1500, 1800, 1900];
/** The column of some successive lanes, and the room it asks for over time. */
function makeColumn(id: string, chain: string, region: string, ri: number, members: Lane[], order = 0): { col: Column; item: ColumnItem } {
  const laneW = Math.max(...members.map(laneMaxW));
  // A long life is asked stretch by stretch: a people with one event a millennium may have ten in the 20th century.
  const stretches = members.flatMap((l) => {
    const sp = parseSpan(l.span);
    const a = Math.max(year0, sp.start.year), b = Math.min(year1, sp.end.year + 1);
    const cuts = [a, ...DEMAND_CUTS.filter((y) => y > a + 40 && y < b - 40), b];
    return cuts.slice(1).map((to, i) => ({ a: cuts[i]!, b: to, demand: labelDemand(l, cuts[i]!, to) }));
  });
  const leftRoom = Math.max(...stretches.map((s) => s.demand.left));
  const spans = stretches.map((s) => ({
    y0: Y(s.a) - COLUMN_PAD, y1: Y(s.b) + COLUMN_PAD,
    need: TRACK_MARGIN + leftRoom + laneW + TRACK_GAP + s.demand.right,
  }));
  const life = members.reduce((n, l) => { const sp = parseSpan(l.span); return n + Math.min(year1, sp.end.year) - Math.max(year0, sp.start.year); }, 0);
  return { col: { id, region, laneW, lanes: members, leftRoom }, item: { id, chain, order, region: ri, group: groupOf(members[0]!), spans, weight: 1 + Math.max(0, life) / 400 } };
}
sheet.regions.forEach((r, ri) => {
  const rl = visibleLanes.filter((l) => l.region === r.id);
  if (!rl.length) return;
  // Groups west → east as the sheet lists them; unlisted groups follow in order of appearance.
  const groupOrder = [...new Set([...r.groups, ...rl.map(groupOf)])];
  const tl: TrackLane[] = rl.map((l) => {
    const s = parseSpan(l.span);
    return {
      id: l.id, group: groupOf(l), start: s.start.year, end: s.end.year + 1,
      weight: ({ 1: 6, 2: 4, 3: 2, 4: 1, 5: 0 } as const)[l.prominence], pin: l.column,
      relations: l.relations.map((rel) => ({ type: rel.type as RelationKind, targets: rel.lanes ?? (rel.lane ? [rel.lane] : []) })),
    };
  });
  const assignment = assignTracks(tl, groupOrder);
  // A succession chain is one straight column (decision 48); tracks only order the columns west → east.
  const regionItems: { track: number; item: ColumnItem }[] = [];
  const byChain = new Map<number, Lane[]>();
  for (const ids of assignment.tracks) for (const id of ids) {
    const c = assignment.chainOf.get(id)!;
    if (!byChain.has(c)) byChain.set(c, []);
    byChain.get(c)!.push(laneById.get(id)!);
  }
  for (const [chain, members] of byChain) {
    const id = `${r.id}#${chain}`;
    const { col, item } = makeColumn(id, id, r.id, ri, [...members].sort((a, b) => parseSpan(a.span).start.year - parseSpan(b.span).start.year));
    columns.push(col);
    for (const l of members) columnOf.set(l.id, col);
    regionItems.push({ track: assignment.trackOf.get(members[0]!.id)!, item });
  }
  // Tracks were ordered for relations (related lanes side by side). Straight columns in a fixed order
  // form staircases, so after that, move single columns wherever that narrows the region a lot. Related
  // columns pull together (Rome beside Byzantium), relations to another region pull a column to the
  // edge that faces it, and every step away from the track order costs a little.
  regionItems.sort((p, q) => p.track - q.track || Math.min(...p.item.spans.map((v) => v.y0)) - Math.min(...q.item.spans.map((v) => v.y0)));
  const home = new Map(regionItems.map((r, i) => [r.item.id, i]));
  const colIdOf = (laneId: string) => { const l = laneById.get(laneId); return l && l.region === r.id ? `${r.id}#${assignment.chainOf.get(laneId)}` : undefined; };
  const pairs = new Map<string, number>();
  const pull = new Map<string, number>(); // net pull towards the east (+) or west (−) edge
  for (const l of rl) {
    const a = colIdOf(l.id)!;
    for (const rel of l.relations) for (const t of rel.lanes ?? (rel.lane ? [rel.lane] : [])) {
      const other = laneById.get(t);
      if (!other) continue;
      const w = REL_PULL[rel.type];
      const b = colIdOf(t);
      if (b && b !== a) { const key = a < b ? `${a}|${b}` : `${b}|${a}`; pairs.set(key, (pairs.get(key) ?? 0) + w); }
      else if (!b) {
        const dir = Math.sign(regionIndex.get(other.region)! - ri);
        pull.set(a, (pull.get(a) ?? 0) + dir * w);
      }
    }
  }
  let seq = regionItems.map((r) => r.item);
  const keyed = (order: ColumnItem[]) => order.map((item, i) => ({ ...item, order: (ri * 1000 + i) * 1e5 }));
  const cost = (order: ColumnItem[]) => {
    const pos = new Map(order.map((it, i) => [it.id, i]));
    let c = packedWidth(keyed(order), { regionGap: REGION_GAP, groupGap: GROUP_GAP }) + 90 * order.reduce((acc, it, i) => acc + Math.abs(i - home.get(it.id)!), 0);
    for (const [key, w] of pairs) { const [a, b] = key.split('|') as [string, string]; c += 220 * w * Math.max(0, Math.abs(pos.get(a)! - pos.get(b)!) - 1); }
    for (const [id, w] of pull) c += 140 * Math.abs(w) * (w > 0 ? order.length - 1 - pos.get(id)! : pos.get(id)!);
    return c;
  };
  let best = cost(seq);
  for (let improved = true, rounds = 0; improved && rounds < 6; rounds++) {
    improved = false;
    for (let from = 0; from < seq.length; from++) {
      for (let to = 0; to < seq.length; to++) {
        if (to === from) continue;
        const next = [...seq];
        const [moved] = next.splice(from, 1);
        next.splice(to, 0, moved!);
        const c = cost(next);
        if (c < best - 1) { best = c; seq = next; improved = true; }
      }
    }
  }
  colItems.push(...keyed(seq));
});
// A straight column for every chain makes staircases: one long chain holds its place for two thousand
// years and everything east of it steps around it. Where a chain lies on the path that sets the sheet's
// width, it may step sideways at a handover (Qin → Han), drawn as a branch (decision 62). Each cut must
// earn its bend by narrowing the sheet.
const JOG_MIN_GAIN = 250;
const gaps = { regionGap: REGION_GAP, groupGap: GROUP_GAP };
for (let cuts = 0; cuts < 120; cuts++) {
  const { width: now, path } = criticalPath(colItems, gaps);
  let best: { gain: number; at: number; parts: ReturnType<typeof makeColumn>[] } | null = null;
  for (const id of path) {
    const at = colItems.findIndex((c) => c.id === id), item = colItems[at]!, col = columns.find((c) => c.id === id)!;
    for (let k = 1; k < col.lanes.length; k++) {
      const parts = [col.lanes.slice(0, k), col.lanes.slice(k)].map((m, i) => makeColumn(`${id}${i ? `/${m[0]!.id}` : ''}`, item.chain!, col.region, item.region, m, item.order + i));
      const next = [...colItems.slice(0, at), ...parts.map((p) => p.item), ...colItems.slice(at + 1)];
      const gain = now - packedWidth(next, gaps);
      if (!best || gain > best.gain) best = { gain, at, parts };
    }
  }
  if (!best || best.gain < JOG_MIN_GAIN) break;
  const old = colItems[best.at]!.id;
  colItems.splice(best.at, 1, ...best.parts.map((p) => p.item));
  columns.splice(columns.findIndex((c) => c.id === old), 1, ...best.parts.map((p) => p.col));
  for (const { col } of best.parts) for (const l of col.lanes) columnOf.set(l.id, col);
  if (process.env.VERBOSE) console.log(`  jog before ${best.parts[1]!.col.lanes[0]!.id}: −${Math.round(best.gain)} units (${Math.round(now - best.gain)} wide)`);
}
// Columns joined by a split or a succession sit side by side where the layout allows (decision 56).
const colPairs: [string, string, number][] = [];
for (const l of visibleLanes) for (const rel of l.relations) for (const t of rel.lanes ?? (rel.lane ? [rel.lane] : [])) {
  const a = columnOf.get(l.id), b = columnOf.get(t);
  if (!a || !b || a === b) continue;
  colPairs.push([a.id, b.id, rel.type === 'conquers' || rel.type === 'influences' ? 0.25 : 0.8]);
}
const colLayout = layoutColumns({ items: colItems, regionGap: REGION_GAP, groupGap: GROUP_GAP, step: 300, pairs: colPairs });
if (process.env.DIAG) sheet.regions.forEach((r, ri) => {
  const l = layoutColumns({ items: colItems.filter((c) => c.region === ri), regionGap: REGION_GAP, groupGap: GROUP_GAP, step: 300 });
  console.log(`  ${r.id.padEnd(16)} busiest ${Math.round(l.busiest)} packed ${Math.round(l.packed)}`);
});
const colX = new Map([...colLayout.x].map(([id, x]) => [id, MARGIN_L + x]));
const width = MARGIN_L + colLayout.width + MARGIN_R;
if (process.env.VERBOSE) console.log(`  columns: ${columns.length}, busiest moment ${Math.round(colLayout.busiest)}, packed ${Math.round(colLayout.packed)}, laid out ${Math.round(colLayout.width)} wide`);
// Region extents down the sheet, for the frozen headers and the engravings.
const regionLayouts: RegionLayout[] = [];
for (const r of sheet.regions) {
  const cols = colItems.filter((c) => columns.find((k) => k.id === c.id)!.region === r.id);
  if (!cols.length) continue;
  const samples: RegionLayout['samples'] = [];
  for (let y = yTop; y <= yBottom; y += 600) {
    let x0 = Infinity, x1 = -Infinity;
    for (const c of cols) for (const sp of c.spans) {
      if (y < sp.y0 + COLUMN_PAD || y > sp.y1 - COLUMN_PAD) continue;
      x0 = Math.min(x0, colX.get(c.id)!);
      x1 = Math.max(x1, colX.get(c.id)! + sp.need);
    }
    if (x0 < x1) samples.push({ y: Math.round(y), x0: Math.round(x0), x1: Math.round(x1) });
  }
  regionLayouts.push({ id: r.id, name: r.name, short: r.short, samples, x0: Math.min(...samples.map((q) => q.x0)), x1: Math.max(...samples.map((q) => q.x1)) });
}
/** A region's extent over a y range (the union of its samples there). */
function regionExtent(r: RegionLayout, ya: number, yb: number): [number, number] | null {
  const inside = r.samples.filter((q) => q.y >= ya - 300 && q.y <= yb + 300);
  return inside.length ? [Math.min(...inside.map((q) => q.x0)), Math.max(...inside.map((q) => q.x1))] : null;
}
const regionById = new Map(regionLayouts.map((r) => [r.id, r]));

const grid = new Grid(width, height, 16);
const layers = { substrate: [] as Item[], atmosphere: [] as Item[], grid: [] as Item[], bands: [] as Item[], links: [] as Item[], lanes: [] as Item[], images: [] as Item[], marks: [] as Item[], text: [] as Item[], lens: [] as Item[], threads: [] as Item[] };
const stats = { lanes: visibleLanes.length, events: 0, drawnEvents: 0, images: 0, drawnImages: 0, picturesAtHome: 0, grown: 0, slid: 0, demoted: 0, archived: 0, budgetDemotions: 0, engravings: 0, engravingsSkipped: 0, people: 0, voices: 0, drawnPeople: 0, drawnVoices: 0 };

function text(spec: TextSpec & { x: number; y: number; rot?: 0 | -90; fade?: Fade; alpha?: number; ref?: string; layer?: string; tints?: Item['tints'] }): TextItem {
  // The label face has no ʻokina and borrows one that stands too wide: the opening quote is the same shape.
  if (spec.role !== 'endonym') spec = { ...spec, text: spec.text.replace(/ʻ/g, '‘') };
  // The Bactrian letter sho looks exactly like thorn, which our book face does have.
  else spec = { ...spec, text: spec.text.replace(/Ϸ/g, 'Þ') };
  const m = measure(ck, fonts, spec);
  const t: TextItem = { k: 'text', ...spec, lines: m.lines, lineH: m.lineH, h: m.h };
  t.b = spec.rot === -90 ? [spec.x, spec.y, spec.x + m.h, spec.y + spec.w] : [spec.x, spec.y, spec.x + spec.w, spec.y + m.h];
  return t;
}
const fitWidth = (spec: Omit<TextSpec, 'w'>) => measure(ck, fonts, { ...spec, w: 1e6 }).longest;

// ---------------------------------------------------------------- frame: title, regions, eras, grid
// The sheet's own title stands in the top margin, large enough to be read with the whole wall in view (decision 71).
{
  const room = (width - MARGIN_L - MARGIN_R) * 0.46;
  const size = Math.min(1560, (1560 * room) / fitWidth({ role: 'title', text: sheet.title, size: 1560, color: INK, align: 'left' }));
  const w = Math.ceil(fitWidth({ role: 'title', text: sheet.title, size, color: INK, align: 'left' })) + 40, x = MARGIN_L - 60, base = 1560;
  layers.text.push(text({ role: 'title', text: sheet.title, size, color: INK, align: 'left', w, x, y: base - size * 1.02 }));
  const x2 = x + w + size * 0.5, sub = size * 0.36;
  layers.text.push(text({ role: 'subtitle', text: sheet.subtitle, size: sub, color: INK_SOFT, align: 'left', w: width, x: x2, y: base - size * 0.74 }));
  layers.text.push(text({
    role: 'specimen', size: sub * 0.56, color: INK_SOFT, align: 'left', w: width, x: x2, y: base - size * 0.2,
    text: 'Names in their own scripts: Sumer 𒆠𒂗𒄀 · Egypt 𓆎𓅓𓏏𓊖 · Persia 𐎱𐎠𐎼𐎿 · Hellas ΕΛΛΑΣ · Han 漢 · Aksum አክሱም',
  }));
}
grid.mark(0, 0, width, yTop - 40);

// Region names over the columns they hold at the top of the sheet (the frozen headers follow them down).
for (const r of regionLayouts) {
  const first = r.samples[0]!;
  const x0 = first.x0, x1 = first.x1, rw = x1 - x0;
  if (first.y > yTop + 2000 || rw < 600) continue;
  const name = r.name.toUpperCase();
  const size = Math.min(190, (190 * (rw - 80)) / fitWidth({ role: 'region', text: name, size: 190, color: INK, align: 'center' }));
  layers.text.push(text({ role: 'region', text: name, size, color: INK, align: 'center', w: rw, x: x0, y: HEADER - 330 - size }));
  layers.grid.push({ k: 'line', x1: x0, y1: HEADER - 260, x2: x1, y2: HEADER - 260, stroke: INK, sw: 6, b: [x0, HEADER - 263, x1, HEADER - 257] });
}
grid.mark(0, yTop, MARGIN_L - 10, yBottom - yTop);
grid.mark(width - MARGIN_R + 10, yTop, MARGIN_R, yBottom - yTop);
// Nothing hangs below today.
grid.mark(0, yBottom + 20, width, FOOTER - 20);

const fullX0 = MARGIN_L - 260;
const fullX1 = width - MARGIN_R + 200;
const majorCenturies = new Set(roundYears(year0, year1, 500));
for (const seg of timeSegs) {
  // Century lines in the main scale; millennium lines where time is compressed; half-centuries where it is expanded.
  const step = seg.upy * 100 < 600 ? 1000 : seg.upy * 50 >= 900 ? 50 : 100;
  for (const yr of roundYears(Math.ceil(seg.year0), Math.floor(seg.year1 - 1e-9), step)) {
    const yy = Y(yr);
    const major = step === 1000 || majorCenturies.has(yr);
    layers.grid.push({ k: 'line', x1: fullX0, y1: yy, x2: fullX1, y2: yy, stroke: '#FFFDF6', sw: major ? 2.2 : 1.4, hair: true, alpha: 0.85, b: [fullX0, yy - 2, fullX1, yy + 2] });
    const label = formatYear(yr, { forceEra: true });
    layers.text.push(text({ role: 'year', text: label, size: 100, color: INK_SOFT, align: 'right', w: 700, x: MARGIN_L - 1000, y: yy - 60 }));
    layers.text.push(text({ role: 'year', text: label, size: 100, color: INK_SOFT, align: 'left', w: 700, x: width - MARGIN_R + 260, y: yy - 60 }));
  }
}
// Scale changes are marked in the margins only (decision 58): a small double rule beside the year.
for (let i = 1; i < timeSegs.length; i++) {
  if (timeSegs[i]!.upy === timeSegs[i - 1]!.upy) continue;
  const yy = timeSegs[i]!.y0;
  for (const [xa, xb] of [[MARGIN_L - 270, MARGIN_L - 120], [width - MARGIN_R + 100, width - MARGIN_R + 230]] as const) {
    for (const dy of [-10, 10]) layers.bands.push({ k: 'line', x1: xa, y1: yy + dy, x2: xb, y2: yy + dy, stroke: INK_SOFT, sw: 1, hair: true, alpha: 0.7, b: [xa, yy + dy - 2, xb, yy + dy + 2] });
  }
}
for (const c of sheet.scale) {
  if (!c.label) continue;
  const yy = Y(Math.max(parseSpan(c.span).start.year, year0));
  // Under the year labels, so it never sits beneath an era map.
  layers.text.push(sheet.margins
    ? text({ role: 'caption', text: c.label, size: 40, color: INK_SOFT, align: 'right', w: 560, x: MARGIN_L - 860, y: yy + 40 })
    : text({ role: 'caption', text: c.label, size: 54, color: INK_SOFT, align: 'right', w: 1400, x: MARGIN_L - 1580, y: yy + 50 }));
}

const eraBoxes: Record<string, [number, number, number, number]> = {};
const eraRules: number[] = [];
const turningTitles: { title: string; ref: string; y0: number; y1: number }[] = [];
const TP_FADE: Fade = [0.07, 0.1];
const eraMapEntries: FolioEntry[] = [];
for (const era of sheet.eras) {
  const span = parseSpan(era.span);
  const a = Math.max(span.start.year, year0);
  const b = Math.min(span.end.year + 1, year1);
  if (b <= a) continue;
  const ref = `era:${era.id}`;
  eraBoxes[era.id] = [0, Y(a), width, Y(b) - Y(a)];
  if (span.start.year > year0) {
    layers.bands.push({ k: 'rect', x: fullX0 - 900, y: Y(a) - 4, w: fullX1 - fullX0 + 1100, h: 8, fill: INK_SOFT, alpha: 0.55, b: [fullX0 - 900, Y(a) - 4, fullX1 + 200, Y(a) + 4] });
    // Labels and pictures keep clear of the rule instead of being struck through by it.
    eraRules.push(Y(a));
  }
  const len = Y(b) - Y(a);
  // Substrate: each era tints the paper very faintly; neighbours cross-fade over a feathered seam.
  if (era.tint) {
    const F = Math.min(900, len * 0.2);
    const top = a > year0 ? Y(a) - F : Y(a);
    const bot = b < year1 ? Y(b) + F : Y(b);
    const H = bot - top;
    const fIn = a > year0 ? (2 * F) / H : 0;
    const fOut = b < year1 ? (2 * F) / H : 0;
    const light = era.tint.toUpperCase() === '#FFFFFF';
    layers.substrate.push({
      k: 'path', d: `M 0 ${top} H ${width} V ${bot} H 0 Z`, fill: era.tint, alpha: light ? 0.4 : 0.1, multiply: !light,
      grad: { y0: top, y1: bot, stops: [[0, fIn ? 0 : 1], [fIn, 1], [1 - fOut, 1], [1, fOut ? 0 : 1]] },
      b: [0, top, width, bot],
    });
  }
  const name = era.name.toUpperCase();
  // One line, shrunk to the era's height: a second line would run over the era's map beside it.
  const eraW = (z: number) => fitWidth({ role: 'era', text: name, size: z, color: INK, align: 'center' }) + 60;
  const size = Math.min(300, 300 * ((len - 160) / eraW(300)));
  if (size > 60) {
    const w = eraW(size);
    layers.text.push(text({ role: 'era', text: name, size, color: INK, align: 'center', w, x: 240, y: Y(a) + (len - w) / 2, rot: -90, ref }));
  }
  if (era.turningPoint) {
    const tp = parseSpan(era.turningPoint.span);
    const ta = Y(Math.max(tp.start.year, year0));
    const tb = Y(Math.min(tp.end.year + 1, year1));
    layers.bands.push({ k: 'rect', x: fullX0, y: ta, w: fullX1 - fullX0, h: tb - ta, fill: '#7A6A58', alpha: 0.11, multiply: true, b: [fullX0, ta, fullX1, tb] });
    // Named across the chart (decision 52); the titles are placed once the lanes are drawn.
    turningTitles.push({ title: (era.turningPoint.title ?? era.turningPoint.label).toUpperCase(), ref, y0: ta, y1: tb });
  }
  // "The world as they saw it": the era's map, printed into the left margin.
  const asset = era.map && sheet.margins ? manifest[era.map.id] : undefined;
  if (era.map && asset) {
    const colR = MARGIN_L - 1000;
    const top = Y(a) + 260;
    const avail = Y(b) - 420 - top;
    let w = 1700, h = (w * asset.height) / asset.width;
    if (h > avail) { h = avail; w = (h * asset.width) / asset.height; }
    if (h > 300) {
      const x = colR - w;
      const img: ImageItem = { k: 'image', id: era.map.id, x, y: top, w, h, sizes: asset.sizes, treatment: 'backdrop', alpha: 0.7, ref: era.map.id, b: [x, top, colR, top + h] };
      layers.images.push(img);
      const cap = text({ role: 'caption', text: `The world as they saw it — ${era.map.caption}`, size: 46, color: INK_SOFT, align: 'right', w: 1400, x: colR - 1400, y: top + h + 40, fade: TP_FADE, ref: era.map.id });
      layers.text.push(cap);
      eraMapEntries.push({
        id: era.map.id, kind: 'image', title: era.map.caption, dates: formatDate(parseDate(era.map.date)), region: 'The whole world', laneId: '', laneName: '',
        prominence: 2, drawn: true, sources: [{ label: asset.credit, url: asset.url }],
        image: { caption: era.map.caption, title: asset.title, credit: asset.credit, license: asset.license, url: asset.url, sizes: asset.sizes, width: asset.width, height: asset.height, treatment: 'plate' },
        box: [x, top, w, h + 40 + cap.h],
      });
    }
  }
}

// ---------------------------------------------------------------- margins: people and climate
const marginEntries: FolioEntry[] = [];
if (margins) {
  const xR = width - MARGIN_R;
  const fadeLabels: Fade = [0.08, 0.12];
  // Climate ribbons: overlapping episodes take side-by-side sub-ribbons; names stack beside them.
  const CLIMATE_COLOR = { warm: '#C0623A', cold: '#3F74A8', dry: '#C49A4A', wet: '#3E8C78' } as const;
  const ribX = xR + 960;
  const RIB_W = 90;
  const cols: number[] = [];
  const eps = margins.climate.map((c) => ({ c, sp: parseSpan(c.span) }))
    .map(({ c, sp }) => ({ c, a: Math.max(year0, sp.start.year), b: Math.min(year1, sp.end.year + 1) }))
    .filter((e) => e.b > e.a).sort((p, q) => p.a - q.a);
  let labelFloor = -Infinity;
  layers.text.push(text({ role: 'region', text: 'CLIMATE', size: 64, color: INK, align: 'left', w: 900, x: ribX, y: yTop - 170 }));
  for (const e of eps) {
    let col = cols.findIndex((end) => end <= e.a);
    if (col < 0) { col = cols.length; cols.push(0); }
    cols[col] = e.b;
    const ref = `climate:${e.c.id}`;
    const y0 = Y(e.a);
    const h = Math.max(Y(e.b) - y0, 60);
    const x = ribX + col * (RIB_W + 16);
    layers.bands.push({ k: 'rect', x, y: y0, w: RIB_W, h, r: 18, fill: CLIMATE_COLOR[e.c.kind], alpha: 0.55, ref, b: [x, y0, x + RIB_W, y0 + h] });
    const ly = Math.max(y0, labelFloor + 20);
    const lx = ribX + 3 * (RIB_W + 16) + 30;
    const t = text({ role: 'label', text: e.c.name, size: 80, color: CLIMATE_COLOR[e.c.kind], align: 'left', w: 900, x: lx, y: ly, fade: fadeLabels, ref });
    layers.text.push(t);
    if (ly > y0 + 40) layers.bands.push({ k: 'line', x1: x + RIB_W, y1: y0 + 20, x2: lx - 8, y2: ly + 36, stroke: CLIMATE_COLOR[e.c.kind], sw: 1, hair: true, alpha: 0.6, fade: fadeLabels, b: [x + RIB_W, y0, lx, ly + 40] });
    labelFloor = ly + t.h;
    marginEntries.push({
      id: ref, kind: 'climate', title: e.c.name, dates: formatSpan(parseSpan(e.c.span)), region: 'The whole world', laneId: '', laneName: '',
      prominence: 2, drawn: true, note: e.c.note, wikipedia: e.c.sources.find((s) => s.startsWith('wikipedia:'))?.slice(10),
      sources: e.c.sources.map(sourceLink), box: [x - 40, y0, lx + 820 - x, Math.max(h, t.h)],
    });
  }
  // World population on a log scale, 1 million → 10 billion.
  const popX0 = xR + 2350;
  const POP_W = 1750;
  const px = (m: number) => popX0 + (Math.log10(m) / 4) * POP_W;
  const pts = margins.population.points.map(([d, m]) => ({ year: parseDate(d).year, m })).filter((p) => p.year >= year0 && p.year <= year1);
  // Interpolate log-linearly every few years so the curve follows the time scale's changes.
  const curve: [number, number][] = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const p = pts[i]!, q = pts[i + 1]!;
    const steps = Math.max(1, Math.ceil((Y(q.year) - Y(p.year)) / 120));
    for (let k = 0; k < steps; k++) {
      const t = k / steps;
      const yr = p.year + (q.year - p.year) * t;
      curve.push([px(10 ** (Math.log10(p.m) + (Math.log10(q.m) - Math.log10(p.m)) * t)), Y(yr)]);
    }
  }
  const last = pts[pts.length - 1]!;
  curve.push([px(last.m), Y(last.year)]);
  const r = (v: number) => Math.round(v);
  const line = curve.map(([x, y], i) => `${i ? 'L' : 'M'} ${r(x)} ${r(y)}`).join(' ');
  const yA = curve[0]![1], yB = curve[curve.length - 1]![1];
  layers.bands.push({ k: 'path', d: `${line} L ${popX0} ${r(yB)} L ${popX0} ${r(yA)} Z`, fill: '#5A4A3A', alpha: 0.07, multiply: true, ref: 'population', b: [popX0, yA, popX0 + POP_W, yB] });
  layers.bands.push({ k: 'path', d: line, stroke: '#5A4A3A', sw: 1.8, hair: true, alpha: 0.6, ref: 'population', b: [popX0, yA, popX0 + POP_W, yB] });
  layers.text.push(text({ role: 'region', text: 'PEOPLE', size: 64, color: INK, align: 'left', w: 1400, x: popX0, y: yTop - 170, ref: 'population' }));
  // Log gridlines, with their values repeated at the top of every era.
  const ticks: [number, string][] = [[1, '1 M'], [10, '10 M'], [100, '100 M'], [1000, '1 B'], [10000, '10 B']];
  for (const [m] of ticks) {
    const x = px(m);
    layers.grid.push({ k: 'line', x1: x, y1: yTop, x2: x, y2: yBottom, stroke: INK_SOFT, sw: 1, hair: true, alpha: 0.35, dash: [6, 10], b: [x - 2, yTop, x + 2, yBottom] });
  }
  for (const era of sheet.eras) {
    const ya = Y(Math.max(parseSpan(era.span).start.year, year0));
    for (const [m, lab] of ticks) layers.text.push(text({ role: 'year', text: lab, size: 44, color: INK_SOFT, align: 'center', w: 240, x: px(m) - 120, y: ya + 40, fade: [0.12, 0.18] }));
  }
  for (const c of margins.population.callouts) {
    const yr = parseDate(c.year).year;
    if (yr < year0 || yr > year1) continue;
    const yy = Y(yr);
    const near = curve.reduce((best, p) => (Math.abs(p[1] - yy) < Math.abs(best[1] - yy) ? p : best), curve[0]!);
    // Beside the curve, on whichever side has room.
    const left = near[0] - popX0 > 900;
    const lx = left ? near[0] - 40 - 760 : near[0] + 40;
    layers.bands.push({ k: 'path', d: `M ${r(near[0]) - 9} ${r(near[1])} a 9 9 0 1 0 18 0 a 9 9 0 1 0 -18 0`, fill: INK, alpha: 0.8, ref: 'population', b: [near[0] - 9, near[1] - 9, near[0] + 9, near[1] + 9] });
    layers.text.push(text({ role: 'label', text: c.label, size: 56, color: INK, align: left ? 'right' : 'left', w: 760, x: lx, y: yy + 20, fade: fadeLabels, ref: 'population' }));
  }
  marginEntries.push({
    id: 'population', kind: 'population', title: 'How many people?', dates: `${formatYear(pts[0]!.year)} – ${formatYear(last.year)}`, region: 'The whole world',
    laneId: '', laneName: '', prominence: 2, drawn: true, note: margins.population.note, wikipedia: 'Estimates_of_historical_world_population',
    sources: margins.population.sources.map(sourceLink), box: [popX0, yA, POP_W, yB - yA],
  });
}

// ---------------------------------------------------------------- lanes
interface PlacedLane {
  lane: Lane;
  region: RegionLayout;
  track: number;
  top: number;
  bottom: number;
  cxAt: (y: number) => number;
  halfAt: (y: number) => number;
}
const placed = new Map<string, PlacedLane>();
const SAMPLE_YEARS = 3;
const r1 = (v: number) => Math.round(v * 10) / 10;

/** Archaeology: a lighter, solid tint of the same pigment; legend: lighter still (decision 58). */
const basisTint = (color: string, basis: Lane['basis']) => (basis === 'archaeology' ? mix(color, PAPER, 0.35) : basis === 'legend' ? mix(color, PAPER, 0.5) : color);

/** A people or language family (decision 60): a line of round dots with its name set into the line. */
function drawPeople(lane: Lane, color: string, inLens: string[], cx: number, top: number, bottom: number, w: number): void {
  const ink = mix(color, INK, 0.5);
  const size = lane.prominence <= 2 ? 170 : 130;
  const nameW = fitWidth({ role: 'lane-major', text: lane.name, size, color: ink, align: 'center' }) + 10;
  const len = bottom - top;
  const named = len > nameW + 500;
  const ny = (top + bottom) / 2 - nameW / 2;
  const line = (a: number, b: number) => `M ${r1(cx)} ${r1(a)} L ${r1(cx)} ${r1(b)}`;
  const stretches: [number, number][] = named ? [[top + w / 2, ny - w], [ny + nameW + w, bottom - w / 2]] : [[top + w / 2, bottom - w / 2]];
  for (const [a, b] of stretches) {
    const box: [number, number, number, number] = [cx - w / 2, a - w / 2, cx + w / 2, b + w / 2];
    layers.lanes.push({ k: 'path', d: line(a, b), stroke: color, sw: w, dash: [0.01, w * 1.75], ref: lane.id, lens: inLens, alt: recede(color), tints: tintsOf(lane.id), b: box });
    grid.mark(box[0], box[1], w, box[3] - box[1], 14);
  }
  // Zoomed out, a finer dotted line keeps the people visible until the dots themselves are large enough.
  const px = LANE_MIN_PX[lane.prominence] ?? 2;
  layers.lanes.push({ k: 'path', d: line(top, bottom), stroke: color, sw: px * 0.8, hair: true, dash: [0.01, px * 1.6], lens: inLens, alt: recede(color), tints: tintsOf(lane.id), fadeOut: [px * 0.5 / w, px / w], b: [cx - 200, top, cx + 200, bottom] });
  if (named) {
    layers.text.push(text({ role: 'lane-major', text: lane.name, size, color: ink, align: 'center', w: nameW, x: cx - size / 2, y: ny, rot: -90, ref: lane.id, tints: tintAt(lane.id, ny + nameW / 2, (c) => mix(c, INK, 0.5)) }));
    grid.mark(cx - size * 0.6, ny, size * 1.2, nameW, 14);
  }
}

/** Smooth cubic path through points (Catmull–Rom), continuing an existing path. */
function spline(pts: [number, number][]): string {
  const out: string[] = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i - 1] ?? pts[i]!, p1 = pts[i]!, p2 = pts[i + 1]!, p3 = pts[i + 2] ?? p2;
    const c1 = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6] as const;
    const c2 = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6] as const;
    out.push(`C ${r1(c1[0])} ${r1(c1[1])} ${r1(c2[0])} ${r1(c2[1])} ${r1(p2[0])} ${r1(p2[1])}`);
  }
  return out.join(' ');
}

for (const lane of visibleLanes) {
  const region = regionById.get(lane.region)!;
  const col = columnOf.get(lane.id)!;
  const track = columns.indexOf(col);
  const span = parseSpan(lane.span);
  const startY = Math.max(span.start.year, year0);
  const endY = Math.min(span.end.year + 1, year1);
  const top = Y(startY), bottom = Y(endY);
  const clippedTop = span.start.year < year0, clippedBottom = span.end.year + 1 > year1;
  const defaultW = lane.basis === 'people' ? PEOPLE_W[lane.prominence] : WEIGHT_W[DEFAULT_WEIGHT[lane.prominence]]!;
  const segs = (lane.segments.length ? lane.segments : [{ name: lane.name, span: lane.span, style: 'normal' as const, weight: undefined }]).map((s) => {
    const sp = parseSpan(s.span);
    return { ...s, a: sp.start.year, b: sp.end.year + 1, w: s.weight ? WEIGHT_W[s.weight]! : defaultW };
  });
  // Width over time, with smooth tapers where segments change width.
  const TAPER = 8;
  const power = powerOf(lane);
  const segWidthAt = (yr: number) => {
    let i = segs.findIndex((s) => yr < s.b);
    if (i === -1) i = segs.length - 1;
    const s = segs[i]!, next = segs[i + 1], prev = segs[i - 1];
    if (next && yr > s.b - TAPER) return s.w + (next.w - s.w) * smooth01((yr - (s.b - TAPER)) / (2 * TAPER));
    if (prev && yr < s.a + TAPER) return prev.w + (s.w - prev.w) * smooth01((yr - (s.a - TAPER)) / (2 * TAPER));
    return s.w;
  };
  // Rounded to 4 units so steady stretches stay single straight segments in the outline.
  const widthAtYear = power ? (yr: number) => Math.round((segWidthAt(yr) * power.at(yr)) / 4) * 4 : segWidthAt;
  const colLeft = colX.get(col.id)!;
  const cxAtYear = (_yr: number) => colLeft + TRACK_MARGIN + col.leftRoom + col.laneW / 2;
  const cxAt = (y: number) => cxAtYear(yearAt(y));
  const halfAt = (y: number) => widthAtYear(Math.min(endY - 0.01, Math.max(startY, yearAt(y)))) / 2;
  placed.set(lane.id, { lane, region, track, top, bottom, cxAt, halfAt });

  // ---- outline: sampled edges joined by smooth curves, rounded caps unless clipped by the window
  const wTop = widthAtYear(startY), wBot = widthAtYear(endY - 0.01);
  const rTop = clippedTop ? 0 : Math.min(wTop / 2, 70);
  const rBot = clippedBottom ? 0 : Math.min(wBot / 2, 70);
  const inner: number[] = [yearAt(top + rTop)];
  for (let yr = Math.ceil(yearAt(top + rTop) / SAMPLE_YEARS) * SAMPLE_YEARS; Y(yr) < bottom - rBot; yr += SAMPLE_YEARS) if (Y(yr) > top + rTop) inner.push(yr);
  inner.push(yearAt(bottom - rBot));
  const wAt = (yr: number) => widthAtYear(Math.min(endY - 0.01, yr));
  // Straight stretches need no intermediate points: keep only where width or position changes.
  const sig = (yr: number) => `${r1(wAt(yr))}:${r1(cxAtYear(yr))}`;
  for (let i = inner.length - 2; i >= 1; i--) {
    if (sig(inner[i - 1]!) === sig(inner[i]!) && sig(inner[i]!) === sig(inner[i + 1]!)) inner.splice(i, 1);
  }
  const right = inner.map((yr) => [cxAtYear(yr) + wAt(yr) / 2, Y(yr)] as [number, number]);
  const left = inner.map((yr) => [cxAtYear(yr) - wAt(yr) / 2, Y(yr)] as [number, number]).reverse();
  const cTop = cxAtYear(startY), cBot = cxAtYear(endY);
  const d = [
    `M ${r1(cTop - wTop / 2 + rTop)} ${r1(top)}`,
    `L ${r1(cTop + wTop / 2 - rTop)} ${r1(top)}`,
    `Q ${r1(right[0]![0])} ${r1(top)} ${r1(right[0]![0])} ${r1(right[0]![1])}`,
    spline(right),
    `Q ${r1(right[right.length - 1]![0])} ${r1(bottom)} ${r1(cBot + wBot / 2 - rBot)} ${r1(bottom)}`,
    `L ${r1(cBot - wBot / 2 + rBot)} ${r1(bottom)}`,
    `Q ${r1(left[0]![0])} ${r1(bottom)} ${r1(left[0]![0])} ${r1(left[0]![1])}`,
    spline(left),
    `Q ${r1(left[left.length - 1]![0])} ${r1(top)} ${r1(cTop - wTop / 2 + rTop)} ${r1(top)}`,
    'Z',
  ].join(' ');
  const xs = [...right, ...left].map((p) => p[0]);
  const bbox: [number, number, number, number] = [Math.min(...xs), top, Math.max(...xs), bottom];

  const len = bottom - top;
  // Flat ink (decision 58): no blend modes, so a branch meeting its lane never doubles the colour.
  // Known only from archaeology: a lighter, solid tint of the same pigment; legend: lighter still,
  // with a dotted edge.
  const baseColor = laneColor(lane.sphere, lane.prominence);
  const color = basisTint(baseColor, lane.basis);
  const inLens = lensLanes.get(lane.id) ?? [];
  if (lane.basis === 'people') { drawPeople(lane, color, inLens, cxAt(top), top, bottom, defaultW); continue; }
  const lanePath: PathItem = { k: 'path', d, fill: color, ref: lane.id, lens: inLens, alt: recede(color), tints: tintsOf(lane.id), b: bbox };
  layers.lanes.push(lanePath);
  // Uncertain dates: the bar ends at the probable date and trails off in a few dots towards the
  // earliest (or latest) possible one.
  const dots = (from: number, to: number, w: number) => {
    const r = Math.max(6, Math.min(w * 0.16, 34));
    const step = r * 3.2, dir = Math.sign(to - from), n = Math.min(5, Math.floor(Math.abs(to - from) / step));
    if (n < 1) return;
    const cx = cxAt(from);
    const circles = Array.from({ length: n }, (_, i) => {
      const y = from + dir * (i + 1) * step;
      return `M ${r1(cx - r)} ${r1(y)} a ${r1(r)} ${r1(r)} 0 1 0 ${r1(2 * r)} 0 a ${r1(r)} ${r1(r)} 0 1 0 ${r1(-2 * r)} 0`;
    }).join(' ');
    grid.mark(cx - r, Math.min(from, to), 2 * r, Math.abs(to - from), 14);
    layers.lanes.push({ k: 'path', d: circles, fill: color, alpha: 0.85, ref: lane.id, lens: inLens, alt: recede(color), tints: tintsOf(lane.id), b: [cx - r, Math.min(from, to) - r, cx + r, Math.max(from, to) + r] });
  };
  if (span.start.circa && !clippedTop && span.start.earliest < span.start.year) dots(top, Math.max(Y(Math.max(year0, span.start.earliest)), top - 420), wTop);
  if (span.end.circa && !clippedBottom && span.end.latest > span.end.year) dots(bottom, Math.min(Y(Math.min(year1, span.end.latest + 1)), bottom + 420), wBot);
  // Zoomed out, a centre stroke keeps the lane at its minimum screen width; it fades once the lane is wider.
  const minPx = LANE_MIN_PX[lane.prominence];
  if (minPx) {
    const narrowest = Math.min(...segs.filter((s) => s.style !== 'interregnum').map((s) => s.w));
    const centres = inner.map((yr) => [cxAtYear(yr), Y(yr)] as [number, number]);
    const pad = 300;
    layers.lanes.push({
      k: 'path', d: `M ${r1(centres[0]![0])} ${r1(centres[0]![1])} ${spline(centres)}`, stroke: color, sw: minPx, hair: true, lens: inLens, alt: recede(color), tints: tintsOf(lane.id),
      fadeOut: [minPx / narrowest, (minPx / narrowest) * 1.6],
      b: [bbox[0] - pad, top, bbox[2] + pad, bottom],
    });
  }
  if (lane.basis === 'legend') {
    layers.lanes.push({ k: 'path', d, stroke: mix(PIGMENTS[lane.sphere]!.hex, INK, 0.3), sw: 1.2, hair: true, dash: [1.5, 4], alpha: 0.6, tints: tintsOf(lane.id, (c) => mix(c, INK, 0.3)), b: bbox });
  }
  for (const s of segs.filter((s) => s.style === 'interregnum')) {
    const a = Y(s.a), b = Y(s.b), c = cxAt((a + b) / 2);
    layers.lanes.push({ k: 'rect', x: c - s.w / 2, y: a, w: s.w, h: b - a, fill: PAPER, alpha: 0.55, b: [c - s.w / 2, a, c + s.w / 2, b] });
  }
  for (let yy = top; yy < bottom; yy += 48) {
    const h = Math.min(48, bottom - yy), half = halfAt(yy + h / 2), c = cxAt(yy + h / 2);
    grid.mark(c - half, yy, half * 2, h, 14);
  }

  // ---- names
  const pigment = PIGMENTS[lane.sphere]!.hex;
  // White on the pigments, ink on the yellows and on pale (archaeology) tints.
  const onLane = luminance(color) < 0.335 ? '#FFFDF6' : mix(pigment, INK, 0.75);
  const onLaneAt = (y: number) => tintAt(lane.id, y, lettering);
  let reservedTop = top + (rTop || 40);
  const chars = lane.endonym ? [...lane.endonym.text] : [];
  const sealSize = Math.min(wTop * 0.52, 160);
  const sealH = chars.length * sealSize * 1.08 + sealSize * 0.5;
  if (lane.endonym && /\p{Script=Han}/u.test(lane.endonym.text) && wTop >= 90 && !clippedTop && len > sealH * 2.2) {
    // CJK endonyms stack vertically in a small seal at the head of the lane.
    const size = sealSize;
    const sealW = size * 1.45;
    const sy = top + Math.max(rTop, 30) + 20;
    const sx = cxAt(sy + sealH / 2) - sealW / 2;
    layers.marks.push({ k: 'rect', x: sx, y: sy, w: sealW, h: sealH, r: size * 0.12, fill: PAPER, stroke: mix(pigment, INK, 0.2), sw: size * 0.06, alpha: 0.95, ref: lane.id, b: [sx, sy, sx + sealW, sy + sealH] });
    layers.text.push(text({ role: 'endonym', text: chars.join('\n'), size, color: mix(pigment, INK, 0.2), align: 'center', w: sealW, x: sx, y: sy + size * 0.22, ref: lane.id }));
    reservedTop = sy + sealH + 40;
  } else if (lane.endonym && !/\p{Script=Han}/u.test(lane.endonym.text) && wTop >= 56 && !clippedTop) {
    // Other scripts: the name as its people wrote it, set vertically at the head of the lane.
    const size = Math.min(wTop * 0.4, 100);
    const w = fitWidth({ role: 'endonym', text: lane.endonym.text, size, color: onLane, align: 'center' }) + 10;
    const at = top + Math.max(rTop, 30) + 20;
    if (len > w * 3 + 400) {
      layers.text.push(text({ role: 'endonym', text: lane.endonym.text, size, color: onLane, align: 'center', w, x: cxAt(at + w / 2) - size * 0.6, y: at, rot: -90, alpha: 0.85, fade: [0.06, 0.1], ref: lane.id, tints: onLaneAt(at + w / 2) }));
      reservedTop = at + w + 50;
    }
  }

  /** The stretch of [a, b] of length `need` where the lane drifts least, so straight vertical text stays inside it. */
  const steadiest = (a: number, b: number, need: number) => {
    let best = { y: a + (b - a - need) / 2, drift: Infinity };
    for (let y = a; y + need <= b; y += 24) {
      let lo = Infinity, hi = -Infinity;
      for (let t = y; t <= y + need; t += 24) { const c = cxAt(t); lo = Math.min(lo, c); hi = Math.max(hi, c); }
      const drift = hi - lo + Math.abs(y + need / 2 - (a + b) / 2) * 0.02;
      if (drift < best.drift) best = { y, drift };
    }
    return { y: best.y, cx: cxAt(best.y + need / 2) };
  };

  const bounds = segs.map((s) => ({ ...s, ya: Y(Math.max(s.a, year0)), yb: Y(Math.min(s.b, year1)) })).filter((s) => s.yb > s.ya);
  const segNamed = lane.segments.length > 1;
  const longest = bounds.reduce((m, s, i) => (s.yb - s.ya > bounds[m]!.yb - bounds[m]!.ya ? i : m), 0);
  bounds.forEach((s, i) => {
    const a = Math.max(s.ya, i === 0 ? reservedTop : s.ya) + 30;
    const b = s.yb - 30;
    const room = b - a;
    if (room < 200) return;
    const isMain = i === longest;
    if (lane.prominence === 4) {
      if (!isMain) return;
      const size = 60;
      const w = Math.min(room, fitWidth({ role: 'whisper', text: lane.name, size, color: INK_SOFT, align: 'left' }) + 4);
      const at = steadiest(a, b, w);
      layers.text.push(text({ role: 'whisper', text: lane.name, size, color: INK_SOFT, align: 'left', w, x: at.cx + s.w / 2 + 6, y: at.y, rot: -90, fade: LANE_NAME_FADE[4], ref: lane.id }));
      grid.mark(at.cx + s.w / 2 + 6, at.y, size * 1.3, w, 6);
      return;
    }
    const subName = segNamed && s.name !== lane.name ? s.name : undefined;
    if (isMain) {
      let size = Math.min(subName ? s.w * 0.46 : s.w * 0.6, lane.prominence === 1 ? 400 : 240);
      const role: TextRole = lane.prominence <= 2 ? 'lane-major' : 'lane-minor';
      let w = fitWidth({ role, text: lane.name, size, color: onLane, align: 'center' }) + 10;
      if (w > room) { size *= room / w; w = room; }
      const gap = subName ? s.w * 0.07 : 0;
      const subSize = subName ? Math.min(s.w * 0.2, 90) : 0;
      const blockW = size * 1.2 + gap + subSize * 1.2;
      const at = steadiest(a, b, w);
      const x = at.cx - blockW / 2;
      layers.text.push(text({ role, text: lane.name, size, color: onLane, align: 'center', w, x, y: at.y, rot: -90, fade: LANE_NAME_FADE[lane.prominence], ref: lane.id, tints: onLaneAt(at.y + w / 2) }));
      if (subName) {
        const sw = Math.min(room, fitWidth({ role: 'segment', text: subName, size: subSize, color: onLane, align: 'center' }) + 10);
        layers.text.push(text({ role: 'segment', text: subName, size: subSize, color: onLane, align: 'center', w: sw, x: x + size * 1.2 + gap, y: at.y + (w - sw) / 2, rot: -90, fade: [0.07, 0.11], alpha: 0.9, ref: lane.id, tints: onLaneAt(at.y + w / 2) }));
      }
    } else if (subName) {
      // Shrink a long name to its stretch rather than breaking it over two lines.
      let size = Math.min(s.w * 0.5, 110);
      const full = fitWidth({ role: 'segment', text: subName, size, color: onLane, align: 'center' }) + 10;
      if (full > room) size *= (room / full) * 0.98;
      // (A very short phase stays in the Folio: tiny print on the lane helps nobody.)
      if (size < 44 && full > room) return;
      if (size < 24) return;
      const w = Math.min(room, fitWidth({ role: 'segment', text: subName, size, color: onLane, align: 'center' }) + 10);
      const at = steadiest(a, b, w);
      layers.text.push(text({ role: 'segment', text: subName, size, color: onLane, align: 'center', w, x: at.cx - size * 0.6, y: at.y, rot: -90, fade: [0.07, 0.11], alpha: 0.9, ref: lane.id, tints: onLaneAt(at.y + w / 2) }));
    }
  });
}

// ---------------------------------------------------------------- relations
/** Longest conquest / influence arrow and branch drawn (decision 58). */
const MAX_ARROW = 4000;
const MAX_BRANCH = 6000;
const ARROW = (x: number, yy: number, dir: 1 | -1, size: number) =>
  `M ${x} ${yy} L ${x - dir * size} ${yy - size * 0.55} L ${x - dir * size} ${yy + size * 0.55} Z`;

/**
 * A branch (decision 56): a split, a succession or a merge between two columns, drawn like the
 * poster's forks — a bar leaving the earlier lane, a 45° corner, and a drop into the later lane, as
 * wide as the narrower of the two and in the later lane's colour, under the lanes themselves.
 */
function drawBranch(from: PlacedLane, to: PlacedLane, at: number): void {
  const ya = Math.min(from.bottom, Math.max(from.top, at));
  const yb = Math.max(to.top, Math.min(to.bottom, at));
  const xa = from.cxAt(ya), xb = to.cxAt(yb), dx = xb - xa;
  if (Math.abs(dx) < 1) return;
  const w = Math.max(24, Math.min(from.halfAt(ya - 1) * 2, to.halfAt(yb + 1) * 2));
  const color = laneColor(to.lane.sphere, to.lane.prominence);
  // A branch across half a region would cut through every lane between: the Folio links those instead.
  if (Math.abs(dx) > MAX_BRANCH) return;
  const sgn = Math.sign(dx);
  const yBar = Math.min(ya, yb) - w / 2;
  const c = Math.min(Math.abs(dx), w * 1.2 + 40);
  const yEnd = Math.max(yb + Math.min(w, 120), yBar + c + 10);
  const centre = ck.Path.MakeFromSVGString(`M ${xa} ${yBar} L ${xb - sgn * c} ${yBar} L ${xb} ${yBar + c} L ${xb} ${yEnd}`)!;
  const outline = centre.makeStroked({ width: w, join: ck.StrokeJoin.Round, cap: ck.StrokeCap.Butt })!;
  const d = outline.toSVGString();
  centre.delete();
  outline.delete();
  const x0 = Math.min(xa, xb) - w, x1 = Math.max(xa, xb) + w;
  const ink = basisTint(color, to.lane.basis);
  // Out of a people (or into one) the branch is dotted, like the people's own line.
  if (from.lane.basis === 'people' || to.lane.basis === 'people') {
    const dot = Math.min(w, 70);
    layers.links.push({ k: 'path', d: `M ${r1(xa)} ${r1(yBar)} L ${r1(xb - sgn * c)} ${r1(yBar)} L ${r1(xb)} ${r1(yBar + c)} L ${r1(xb)} ${r1(yEnd)}`, stroke: ink, sw: dot, dash: [0.01, dot * 1.75], ref: to.lane.id, lens: lensLanes.get(to.lane.id) ?? [], alt: recede(ink), tints: tintAt(to.lane.id, yEnd), b: [x0, yBar - w / 2, x1, yEnd] });
    grid.mark(Math.min(xa, xb), yBar - dot / 2, Math.abs(dx), dot, 8);
    grid.mark(xb - dot / 2, yBar, dot, yEnd - yBar, 8);
    return;
  }
  layers.links.push({ k: 'path', d, fill: ink, ref: to.lane.id, lens: lensLanes.get(to.lane.id) ?? [], alt: recede(ink), tints: tintAt(to.lane.id, yEnd), b: [x0, yBar - w / 2, x1, yEnd] });
  grid.mark(Math.min(xa, xb), yBar - w / 2, Math.abs(dx), w, 8);
  grid.mark(xb - w / 2, yBar, w, yEnd - yBar, 8);
}

/** A conquest, influence or merge: an arrow across the gap with its few words above it, where they fit. */
/** Every conquest / influence / merge, and what of it the chart drew (the lens passes draw the rest). */
const relArrows: { from: PlacedLane; to: PlacedLane; type: string; at: number; label?: string; line: boolean; caption: boolean; told: boolean }[] = [];
function drawArrow(from: PlacedLane, to: PlacedLane, type: string, at: number, label?: string): void {
  const log = { from, to, type, at, label, line: false, caption: false, told: false };
  relArrows.push(log);
  const yy = type === 'merges-into' ? Math.min(at, from.bottom) + 40 : at;
  const dir: 1 | -1 = to.cxAt(yy) > from.cxAt(yy) ? 1 : -1;
  const x1 = from.cxAt(yy) + dir * from.halfAt(yy);
  const x2 = to.cxAt(yy) - dir * (to.halfAt(yy) + 10);
  // A long arrow cuts across every lane between: leave those to the event labels and the Folio.
  if (Math.abs(x2 - x1) > MAX_ARROW) return;
  log.line = true;
  const color = mix(laneColor(from.lane.sphere, Math.min(3, from.lane.prominence) as Prominence), INK, 0.25);
  const d = type === 'merges-into'
    ? `M ${from.cxAt(yy - 80)} ${yy - 80} C ${from.cxAt(yy)} ${yy} ${x2 - dir * 120} ${yy} ${x2} ${yy}`
    : `M ${x1} ${yy} L ${x2} ${yy}`;
  const fade: Fade | undefined = undefined;
  layers.links.push({ k: 'path', d, stroke: color, sw: 1.6, hair: true, dash: type === 'influences' ? [6, 5] : undefined, alpha: 0.8, fade, ref: from.lane.id, b: [Math.min(x1, x2) - 20, yy - 90, Math.max(x1, x2) + 20, yy + 30] });
  layers.links.push({ k: 'path', d: ARROW(x2 + dir * 10, yy, dir, 46), fill: color, alpha: 0.9, fade, b: [Math.min(x2 - 70, x2 + 70), yy - 40, Math.max(x2 - 70, x2 + 70), yy + 40] });
  grid.mark(Math.min(x1, x2), yy - 14, Math.abs(x2 - x1), 28);
  // An event on either lane at the same moment already tells the story: no second caption.
  const year = yearAt(at);
  const told = [from, to].some((q) => q.lane.events.some((e) => e.prominence <= 3 && Math.abs(parseDate(e.date).year - year) <= 5));
  log.told = told;
  if (!label || told) return;
  // Above the line, as near the arrowhead as there is room; a long gap may take two lines.
  const size = LABEL_SIZE[3];
  const span = Math.abs(x2 - x1) - 160;
  const wrap = Math.min(1100, Math.max(420, span));
  const m = measure(ck, fonts, { role: 'label', text: label, size, color: INK, align: dir === 1 ? 'right' : 'left', w: wrap });
  const w = Math.ceil(m.longest) + 6;
  if (w > span + 120) return;
  for (let k = 0; k <= 8; k++) {
    const shift = (k / 8) * Math.max(0, span - w);
    const x = dir === 1 ? x2 - 80 - w - shift : x2 + 80 + shift;
    const top = yy - 24 - m.h;
    if (!grid.isFree(x, top, w, m.h + 10)) continue;
    grid.mark(x, top, w, m.h + 10, 6);
    layers.text.push(text({ role: 'label', text: label, size, color: mix(color, INK, 0.5), align: dir === 1 ? 'right' : 'left', w, x, y: top, fade, ref: from.lane.id }));
    log.caption = true;
    return;
  }
}

const drawnLinks = new Set<string>();
for (const p of placed.values()) {
  for (const rel of p.lane.relations) {
    const at = Y(parseDate(rel.at).year);
    const targets = (rel.lanes ?? (rel.lane ? [rel.lane] : [])).map((id) => placed.get(id)).filter((t): t is PlacedLane => !!t);
    for (const t of targets) {
      if (rel.type === 'conquers' || rel.type === 'influences' || rel.type === 'merges-into') { drawArrow(p, t, rel.type, at, rel.label); continue; }
      // A succession or split between two columns (one column carries its own chain straight on).
      const [from, to] = rel.type === 'succeeds' ? [t, p] : [p, t];
      const key = `${from.lane.id}>${to.lane.id}`;
      if (from.track === to.track || drawnLinks.has(key)) continue;
      drawnLinks.add(key);
      drawBranch(from, to, at);
    }
  }
}

// Era rules: labels and pictures keep clear of them.
for (const y of eraRules) grid.mark(MARGIN_L, y - 34, width - MARGIN_L - MARGIN_R, 68);
// ---------------------------------------------------------------- the field: turning points, zones, movements
// What fills the open paper between the lanes (decisions 52, 60). Titles are spaced capitals set
// where the paper is free: turning points repeat across their band, a zone is a pale box named in its
// own corner, and a movement floats among the lanes it touched.
const FIELD_INK = mix(INK_SOFT, INK, 0.1);
const fieldEntries: FolioEntry[] = [];
/** Every field title placed so far: two never crowd each other, or they read as one. */
const titleBoxes: [number, number, number, number][] = [];
const crowds = (x: number, y: number, w: number, h: number) =>
  titleBoxes.some(([bx, by, bw, bh]) => x < bx + bw + 500 && bx < x + w + 500 && y < by + bh + 420 && by < y + h + 420);
/** Zone boxes, so a title sits inside one or outside it, never across its edge. */
const zoneBoxes: [number, number, number, number][] = [];
const straddles = (x: number, y: number, w: number, h: number) =>
  zoneBoxes.some(([a, b, c, d]) => x < c && x + w > a && y < d && y + h > b && !(x >= a && x + w <= c && y >= b && y + h <= d));
/**
 * Set a title in the free paper of an area: the largest size that fits, on one line or stacked word by
 * word, at the spot that scores best (`cost`, lower is better). Marks the grid it was placed on.
 */
function placeTitle(g: Grid, title: string, area: [number, number, number, number], sizes: number[], cost: (x: number, y: number, w: number, h: number) => number, role: TextRole = 'movement', tail = 0): { x: number; y: number; w: number; h: number; size: number } | null {
  const words = title.split(/\s+/);
  const [ax0, ay0, ax1, ay1] = area;
  for (const size of sizes) {
    const widthOf = (t: string) => fitWidth({ role, text: t, size, color: INK, align: 'center' });
    // Every way of breaking the title evenly, from one line to one word a line.
    const wraps = new Map<number, number>();
    for (let n = 1; n <= words.length; n++) {
      const per = Math.ceil(words.length / n);
      const lines = Array.from({ length: Math.ceil(words.length / per) }, (_, i) => words.slice(i * per, (i + 1) * per).join(' '));
      const w = Math.ceil(Math.max(...lines.map(widthOf)) * 1.03) + 24;
      const h = measure(ck, fonts, { role, text: title, size, color: INK, align: 'center', w }).h + tail * size;
      if (!wraps.has(w)) wraps.set(w, h);
    }
    let best: { x: number; y: number; w: number; h: number; size: number; c: number } | null = null;
    for (const [w, h] of wraps) {
      for (let y = ay0; y + h <= ay1; y += 60) for (let x = ax0; x + w <= ax1; x += 80) {
        const c = cost(x, y, w, h);
        if (best && c >= best.c) continue;
        if (crowds(x, y, w, h) || straddles(x, y, w, h)) continue;
        if (g.isFree(x - 24, y - 16, w + 48, h + 32)) best = { x, y, w, h, size, c };
      }
    }
    if (best) { g.mark(best.x, best.y, best.w, best.h, 40); titleBoxes.push([best.x, best.y, best.w, best.h]); return best; }
  }
  return null;
}
const fieldX0 = MARGIN_L + 40, fieldX1 = width - MARGIN_R - 40;

// Turning points: the band's title, once every screen-width or so, inside the band or just under it.
const BAND_EVERY = 13000;
/** Titles that stay on under a lens, so the lens passes keep off them. */
const fixedTitles: [number, number, number, number][] = [];
function placeTurningTitles(): void { for (const t of turningTitles) {
  const n = Math.max(1, Math.round((fieldX1 - fieldX0) / BAND_EVERY));
  for (let i = 0; i < n; i++) {
    const cx = fieldX0 + ((i + 0.5) / n) * (fieldX1 - fieldX0), reach = (BAND_EVERY / 2) * 0.8;
    const spot = placeTitle(grid, t.title, [Math.max(fieldX0, cx - reach), t.y0 - 60, Math.min(fieldX1, cx + reach), Math.max(t.y1 + 260, t.y0 + 620)], [230, 190, 150],
      (x, y, w, h) => Math.abs(x + w / 2 - cx) * 0.15 + Math.abs(y + h / 2 - (t.y0 + t.y1) / 2) + h * 0.5);
    if (!spot) { if (process.env.VERBOSE) console.warn(`  ↓ no room for a "${t.title}" title near x ${Math.round(cx)}`); continue; }
    layers.text.push(text({ role: 'movement', text: t.title, size: spot.size, color: mix(INK_SOFT, INK, 0.35), align: 'center', w: spot.w, x: spot.x, y: spot.y, ref: t.ref }));
    fixedTitles.push([spot.x, spot.y, spot.w, spot.h]);
  }
} }

/** How far a zone's box reaches past its outer lanes. */
const ZONE_PAD = 950;
/** Items of the field that fall in this sheet, with the box around the lanes they name. */
function fieldArea(id: string, span: string, ids: string[], pad: number) {
  const sp = parseSpan(span);
  const a = Math.max(year0, sp.start.year), b = Math.min(year1, sp.end.year + 1);
  const ps = ids.map((l) => placed.get(l)).filter((q): q is PlacedLane => !!q);
  if (b <= a || !ps.length) return null;
  const near = ps.filter((q) => q.top < Y(b) && q.bottom > Y(a));
  if (!near.length) { console.warn(`  ! ${id}: none of its lanes is alive in ${span}`); return null; }
  const x0 = Math.max(fieldX0, Math.min(...near.map((q) => q.cxAt(Y(a)) - q.halfAt(Y(a)))) - pad);
  const x1 = Math.min(fieldX1, Math.max(...near.map((q) => q.cxAt(Y(a)) + q.halfAt(Y(a)))) + pad);
  return { sp, x0, x1, ya: Y(a), yb: Y(b), ps: near };
}
for (const z of field.zones) { const at = fieldArea(z.id, z.span, z.lanes, ZONE_PAD); if (at) zoneBoxes.push([at.x0, at.ya, at.x1, at.yb]); }
const fieldEntry = (m: { id: string; name: string; note: string; themes: string[]; sources: string[] }, kind: 'movement' | 'zone', prominence: number, at: NonNullable<ReturnType<typeof fieldArea>>, box: [number, number, number, number], drawn = true): FolioEntry => ({
  id: m.id, kind, title: m.name, dates: formatSpan(at.sp), years: [at.sp.start.year, at.sp.end.year], region: kind === 'zone' ? at.ps[0]!.region.name : 'Across the chart', laneId: '', laneName: '',
  prominence, drawn, note: m.note, themes: m.themes, involved: at.ps.map((q) => ({ laneId: q.lane.id, laneName: q.lane.name })),
  wikipedia: m.sources.find((x) => x.startsWith('wikipedia:'))?.slice(10), sources: m.sources.map(sourceLink), box,
});

// Zones: a pale box behind a region's lanes for one period, named inside at the top.
function placeZones(): void { for (const z of field.zones) {
  const at = fieldArea(z.id, z.span, z.lanes, ZONE_PAD);
  if (!at) continue;
  const { x0, x1, ya, yb } = at;
  const spot = placeTitle(grid, z.name.toUpperCase(), [x0 + 60, ya + 40, x1 - 60, yb - 30], [190, 160, 130, 105], (x, y, _w, h) => (y - ya) + h * 0.4 + (x - x0) * 0.05);
  // A box nobody can read is only a grey patch: without room for its name a zone stays in the Folio.
  if (!spot) { console.warn(`  ↓ no room for zone ${z.id}`); fieldEntries.push(fieldEntry(z, 'zone', 2, at, [x0, ya, x1 - x0, yb - ya], false)); continue; }
  layers.bands.push({ k: 'path', d: `M ${r1(x0 + 60)} ${r1(ya)} H ${r1(x1 - 60)} Q ${r1(x1)} ${r1(ya)} ${r1(x1)} ${r1(ya + 60)} V ${r1(yb - 60)} Q ${r1(x1)} ${r1(yb)} ${r1(x1 - 60)} ${r1(yb)} H ${r1(x0 + 60)} Q ${r1(x0)} ${r1(yb)} ${r1(x0)} ${r1(yb - 60)} V ${r1(ya + 60)} Q ${r1(x0)} ${r1(ya)} ${r1(x0 + 60)} ${r1(ya)} Z`, fill: '#6B5F55', alpha: 0.1, ref: z.id, b: [x0, ya, x1, yb] });
  layers.text.push(text({ role: 'movement', text: z.name.toUpperCase(), size: spot.size, color: FIELD_INK, align: 'center', w: spot.w, x: spot.x, y: spot.y, ref: z.id }));
  fixedTitles.push([spot.x, spot.y, spot.w, spot.h]);
  fieldEntries.push(fieldEntry(z, 'zone', 2, at, [x0, ya, x1 - x0, yb - ya]));
} }

// Movements: after the landmark labels and pictures, before the rest (called from the label loop).
const MOVEMENT_SIZES: Record<1 | 2 | 3, number[]> = { 1: [380, 330, 280, 230, 190, 155, 130, 105], 2: [270, 230, 190, 155, 130, 105], 3: [200, 160, 130, 105] };
const movementBoxes: { box: [number, number, number, number]; lens: string[] }[] = [];
function placeMovements(which: (p: number) => boolean): void {
  for (const m of field.movements.filter((q) => which(q.prominence)).sort((a, b) => a.prominence - b.prominence)) {
    const at = fieldArea(m.id, m.span, m.lanes, 1500);
    if (!at) continue;
    const { x0, x1, ya, yb } = at;
    const cx = (x0 + x1) / 2, cy = (ya + yb) / 2;
    // Beside one of its own lanes (two may have other regions between them), a little off the lane's
    // edge so its labels keep their room, and near the middle of its time.
    const beside = (x: number, w: number) => Math.min(...at.ps.map((q) => {
      const d = Math.max(0, Math.abs(x + w / 2 - q.cxAt(cy)) - w / 2 - q.halfAt(cy));
      return d < 350 ? (350 - d) * 0.6 : (d - 350) * 1.5;
    }));
    const title = m.name.toUpperCase();
    const spot = placeTitle(grid, title, [x0, ya, x1, Math.max(yb, ya + 900)], MOVEMENT_SIZES[m.prominence], (x, y, w, h) => beside(x, w) + Math.abs(x + w / 2 - cx) * 0.08 + Math.abs(y + h / 2 - cy) * 0.6);
    if (!spot) {
      console.warn(`  ↓ no room for movement ${m.id}`);
      fieldEntries.push(fieldEntry(m, 'movement', m.prominence, at, [x0, ya, x1 - x0, yb - ya], false));
      continue;
    }
    const lens = lensesOf(m.themes);
    layers.text.push({ ...text({ role: 'movement', text: title, size: spot.size, color: FIELD_INK, align: 'center', w: spot.w, x: spot.x, y: spot.y, ref: m.id }), lk: 'label', lens });
    const box: [number, number, number, number] = [spot.x, spot.y, spot.w, spot.h];
    movementBoxes.push({ box, lens });
    fieldEntries.push(fieldEntry(m, 'movement', m.prominence, at, box));
  }
}

/** The few voices set large (decision 71): in the book face's italic, on open paper near their lane and their date. */
const VOICE_SIZES = [250, 215, 185, 160, 135];
const largeVoices = new Map<string, [number, number, number, number]>();
function placeVoices(): void {
  for (const v of voices.filter((q) => q.large)) {
    const p = placed.get(v.lane), year = parseDate(v.date).year;
    if (!p || year < year0 || year > year1) continue;
    const y = Y(year), cx = p.cxAt(y), words = `“${v.text}”`;
    const spot = placeTitle(grid, words, [Math.max(fieldX0, cx - 6500), Math.max(yTop + 60, y - 1500), Math.min(fieldX1, cx + 6500), Math.min(yBottom - 60, y + 2600)], VOICE_SIZES,
      (x, yy, w, h) => Math.max(0, Math.abs(x + w / 2 - cx) - w / 2 - p.halfAt(y) - 250) + Math.abs(yy + h * 0.4 - y) * 0.9 + Math.abs(w / h - 3.4) * 120, 'caption', 0.72);
    if (!spot) { console.warn(`  ↓ no open paper for the voice ${v.id}`); continue; }
    const lens = lensesOf(v.themes), h = spot.h - 0.72 * spot.size;
    layers.text.push({ ...text({ role: 'caption', text: words, size: spot.size, color: FIELD_INK, align: 'center', w: spot.w, x: spot.x, y: spot.y, ref: v.id }), lk: 'label', lens });
    layers.text.push({ ...text({ role: 'specimen', text: v.speaker, size: spot.size * 0.46, color: INK_SOFT, align: 'center', w: spot.w, x: spot.x, y: spot.y + h + spot.size * 0.12, ref: v.id }), lk: 'label', lens });
    largeVoices.set(v.id, [spot.x, spot.y, spot.w, spot.h]);
    stats.voices++;
    stats.drawnVoices++;
  }
}

/** The chart's structure before any label or picture: where the lens passes start from. */
const structureGrid = grid.clone();

// ---------------------------------------------------------------- labels & images, by priority
interface Placement {
  kind: 'label' | 'image';
  /** Pictures: take a larger size in place, if the paper around is free. */
  grow?: () => boolean;
  id: string;
  /** Labels: the lenses they belong to. */
  lens?: string[];
  prom: Prominence;
  box: [number, number, number, number]; // x, y, w, h
  emit: (prom: Prominence) => Item[];
}
const placements: Placement[] = [];
/** Labels that found no room at any prominence, by their original prominence (they stay in the Folio). */
const lostByProm: Record<number, number> = { 1: 0, 2: 0, 3: 0, 4: 0 };

/** What a label says and how it looks: an event, a person (with a lifetime bar) or a voice (a quotation). */
interface LabelSpec {
  id: string;
  text: string;
  pre?: string;
  /** Overrides the prominence's text role (voices are set in the italic caption face). */
  role?: TextRole;
  /** People: birth and death, drawn as a bar beside the lane. */
  life?: [number, number];
  /** Lenses that light this label up. */
  lens: string[];
}
type Job =
  | { kind: 'label'; prom: Prominence; yy: number; lane: PlacedLane; spec: LabelSpec }
  | { kind: 'image'; prom: Prominence; yy: number; lane: PlacedLane; img: LaneImage };
const jobs: Job[] = [];
for (const p of placed.values()) {
  for (const ev of p.lane.events) {
    stats.events++;
    if (ev.prominence === 5) { stats.archived++; continue; }
    const d = parseDate(ev.date);
    if (d.year < year0 || d.year > year1) continue;
    jobs.push({ kind: 'label', prom: ev.prominence, yy: Y(d.year), lane: p, // No date on the canvas (decision 51): the label's height is its date; the Folio and hover give it.
    spec: { id: ev.id, text: ev.label, lens: lensesOf(ev.themes) } });
  }
  for (const img of p.lane.images) {
    stats.images++;
    if (!manifest[img.id]) { console.warn(`  ! image ${img.id} not processed yet (run scripts/images/pipeline.ts)`); continue; }
    if (img.prominence >= 4) { stats.archived++; continue; }
    const shown = parseDate(img.date).year;
    if (shown < year0 || shown > year1) continue;
    jobs.push({ kind: 'image', prom: img.prominence, yy: Y(parseDate(img.date).year), lane: p, img });
  }
}
// People sit beside their lane at the height of their working life; voices at their date.
for (const who of people) {
  const p = placed.get(who.lane);
  if (!p) continue;
  if (who.prominence === 5) { stats.archived++; continue; }
  const life = parseSpan(who.life);
  if (life.end.year < year0 || life.start.year > year1) continue;
  const prime = life.start.year + (life.end.year - life.start.year) * 0.65;
  const yy = Math.min(p.bottom - 20, Math.max(p.top + 20, Y(Math.max(year0, Math.min(year1, prime)))));
  stats.people++;
  jobs.push({ kind: 'label', prom: who.prominence, yy, lane: p, spec: { id: who.id, text: `${who.name}, ${who.role}`, pre: formatSpan(life), life: [life.start.year, life.end.year + 1], lens: lensesOf(who.themes) } });
}
for (const v of voices) {
  const p = placed.get(v.lane);
  if (!p || v.large) continue;
  if (v.prominence === 5) { stats.archived++; continue; }
  const d = parseDate(v.date);
  if (d.year < year0 || d.year > year1) continue;
  stats.voices++;
  jobs.push({ kind: 'label', prom: v.prominence, yy: Y(d.year), lane: p, spec: { id: v.id, text: `“${v.text}” — ${v.speaker}`, role: 'caption', lens: lensesOf(v.themes) } });
}
// Words before pictures: P1–P2 labels, then P1–P2 images, then P3 labels, P3 images, P4 labels.
const rank = (j: Job) => (j.kind === 'label' ? (j.prom <= 2 ? 0 : j.prom === 3 ? 2 : 4) : j.prom <= 2 ? 1 : 3);
jobs.sort((a, b) => rank(a) - rank(b) || a.prom - b.prom || a.yy - b.yy);
// The field's titles go in after the landmark labels and pictures, before everything quieter.
let stage = 0;
for (const job of jobs) {
  if (stage < 1 && rank(job) >= 2) { placeMovements((p) => p === 1); placeZones(); placeTurningTitles(); placeMovements((p) => p > 1); placeVoices(); stage = 1; }
  if (job.kind === 'label') placeLabel(job.lane, job.spec, job.yy, job.prom);
  else placeImage(job.lane, job.img, job.yy, job.prom);
}

// Last, pictures take up paper nobody else wanted, landmarks first.
for (const q of placements.filter((r) => r.grow).sort((a, b) => a.prom - b.prom)) if (q.grow!()) stats.grown++;

function labelStyle(prom: Prominence) {
  return {
    size: LABEL_SIZE[prom],
    role: (prom === 1 ? 'label-strong' : prom === 4 ? 'whisper' : 'label') as TextRole,
    color: prom === 4 ? INK_SOFT : INK,
    fade: LABEL_FADE[prom],
  };
}

/** Spots to try for a label, best first: how far out from the lane, and how far from its date. */
function labelTries(maxSlide: number): { reach: number; dy: number }[] {
  let tries = triesCache.get(maxSlide);
  if (!tries) {
    tries = [];
    for (const reach of LABEL_REACHES) for (let k = -Math.floor((maxSlide * 0.6) / 12); k * 12 <= maxSlide; k++) tries.push({ reach, dy: k * 12 });
    // Earlier than its date reads worse than later (the label hangs below its tick).
    const cost = (t: { reach: number; dy: number }) => (t.dy < 0 ? -t.dy * 1.4 : t.dy) + t.reach * 0.5;
    tries.sort((a, b) => cost(a) - cost(b));
    triesCache.set(maxSlide, tries);
  }
  return tries;
}

function placeLabel(p: PlacedLane, ev: LabelSpec, yy: number, prom: Prominence, orig: Prominence = prom): void {
  if (prom > 4) { stats.archived++; return; }
  const st = { ...labelStyle(prom), ...(ev.role ? { role: ev.role } : {}) };
  // Quotations are a quieter, smaller italic: they are for the century zoom.
  if (ev.role === 'caption') st.size *= VOICE_SCALE;
  const pre = ev.pre;
  const tick = prom <= 2 ? 44 : 30;
  // Major labels may travel further from their date before giving up their place.
  const maxSlide = LABEL_SLIDE * (prom <= 2 ? 1.25 : 1);
  // Measurements are cached per wrap width (rounded), since sliding re-asks often.
  const measured = new Map<number, ReturnType<typeof measure>>();
  const measureAt = (w: number, align: 'left' | 'right') => {
    const key = Math.floor(w / 20) * 20 * (align === 'left' ? 1 : -1);
    let m = measured.get(key);
    if (!m) { m = measure(ck, fonts, { role: st.role, text: ev.text, pre, size: st.size, color: st.color, align, w: Math.abs(key) }); measured.set(key, m); }
    return { m, w: Math.abs(key) };
  };
  // Never wrap narrower than the longest word (no mid-word breaks), with room for the rounding in measureAt.
  const longestWord = Math.max(...`${pre ?? ''} ${ev.text}`.split(/\s+/).filter(Boolean).map((word) => fitWidth({ role: st.role, text: word, size: st.size, color: st.color, align: 'left' })));
  const minWrap = Math.max(Math.min(320, LABEL_MAX_W[prom]), longestWord + 22);
  /** A spot beside the lane on one side, `reach` past the usual gap, shifted `shift` from the date. */
  const tryAt = (side: 1 | -1, reach: number, shift: number) => {
    const edge = side === 1 ? p.cxAt(yy) + p.halfAt(yy) : p.cxAt(yy) - p.halfAt(yy);
    const near = edge + side * (tick + 50);
    const x0 = near + side * reach;
    // A label set out from its lane needs a clear path for its leader line.
    if (reach && !grid.isFree(Math.min(near, x0), yy + shift - 8, reach, 16)) return null;
    const bandTop = yy - st.size * 0.6 + shift;
    // A label may borrow empty room from the next track; the grid keeps it off lanes and other labels.
    const run = (side === 1 ? grid.freeRunRight(x0, bandTop, st.size * 1.2, LABEL_MAX_W[prom]) : grid.freeRunLeft(x0, bandTop, st.size * 1.2, LABEL_MAX_W[prom])) - 30;
    // As wide as the free run allows, else wrapped narrower: a slim block fits where a wide one does not.
    for (const cap of [LABEL_MAX_W[prom], 560, 430]) {
      const avail = Math.min(cap, run);
      if (avail < minWrap || (cap < LABEL_MAX_W[prom] && avail < cap)) continue;
      const { m } = measureAt(avail, side === 1 ? 'left' : 'right');
      const w = Math.ceil(m.longest) + 4;
      const x = side === 1 ? x0 : x0 - w;
      const top = yy - m.lineH / 2 + shift;
      if (grid.isFree(x, top, w, m.h)) return { x, top, w, h: m.h, lineH: m.lineH, side, reach };
    }
    return null;
  };
  // Nearest first, where a step sideways (with a leader line) costs less than a slide in time: the
  // label's height is its date, so it should stay close to it.
  const findSpot = () => {
    for (const c of labelTries(maxSlide)) {
      const found = tryAt(1, c.reach, c.dy) ?? tryAt(-1, c.reach, c.dy);
      if (found) return found;
    }
    return null;
  };
  const spot = findSpot();
  if (!spot) {
    // No room near its date: one step quieter, and eventually off the canvas into the Folio.
    stats.demoted++;
    if (process.env.VERBOSE) console.warn(`  ↓ P${prom}→P${prom + 1} (no room): ${ev.id}`);
    if (prom === 4) { stats.archived++; lostByProm[orig]!++; if (process.env.VERBOSE) console.warn(`  ↓ archived (no room): ${ev.id} @ ${p.lane.id}`); return; }
    placeLabel(p, ev, yy, (prom + 1) as Prominence, orig);
    return;
  }
  grid.mark(spot.x, spot.top, spot.w, spot.h, 10);
  if (spot.reach) grid.mark(Math.min(spot.x, p.cxAt(yy)), yy - 8, Math.abs(spot.x - p.cxAt(yy)), 16);
  if (Math.abs(spot.top + spot.lineH / 2 - yy) > 4) stats.slid++;
  slides.push(Math.abs(spot.top + spot.lineH / 2 - yy) / upy(yearAt(yy)));
  if (ev.life) stats.drawnPeople++; else if (ev.role === 'caption') stats.drawnVoices++; else stats.drawnEvents++;
  for (const id of ev.lens) lensCount.set(id, (lensCount.get(id) ?? 0) + 1);
  // A lifetime bar runs beside the lane from birth to death, where the paper is free.
  const laneEdgeAt = (y: number) => (spot.side === 1 ? p.cxAt(y) + p.halfAt(y) : p.cxAt(y) - p.halfAt(y));
  let bar: { x: number; a: number; b: number } | null = null;
  if (ev.life) {
    const a = Math.max(p.top, Y(Math.max(year0, ev.life[0]))), b = Math.min(p.bottom, Y(Math.min(year1, ev.life[1])));
    const x = laneEdgeAt(yy) + spot.side * 8;
    if (b - a > 20 && grid.isFree(x - 3, a, 6, b - a)) { bar = { x, a, b }; grid.mark(x - 3, a, 6, b - a); }
  }
  placements.push({
    kind: 'label', id: ev.id, prom, lens: ev.lens,
    box: [spot.x, spot.top, spot.w, spot.h],
    emit(current) {
      const s = labelStyle(current);
      const anchorY = spot.top + spot.lineH / 2;
      const laneEdge = spot.side === 1 ? p.cxAt(yy) + p.halfAt(yy) : p.cxAt(yy) - p.halfAt(yy);
      const tickEnd = laneEdge + spot.side * (current <= 2 ? 44 : 30);
      const labelEdge = spot.side === 1 ? spot.x - 10 : spot.x + spot.w + 10;
      // A label slid off its date is joined by a square bracket: down the lane edge, a 45° corner,
      // then straight across (decision 58) — never a loose curve over other ink.
      const dyL = anchorY - yy;
      const corner = Math.min(Math.abs(dyL), Math.abs(labelEdge - tickEnd) / 2, 24) * Math.sign(dyL);
      const lead = Math.abs(dyL) > 4
        ? `M ${tickEnd} ${yy} L ${tickEnd} ${anchorY - corner} L ${tickEnd + spot.side * Math.abs(corner)} ${anchorY} L ${labelEdge} ${anchorY}`
        : `M ${tickEnd} ${yy} L ${labelEdge} ${yy}`;
      const role = ev.role ?? s.role;
      const lifeBar: Item[] = bar ? [
        { k: 'line', x1: bar.x, y1: bar.a, x2: bar.x, y2: bar.b, stroke: INK_SOFT, sw: 1.6, hair: true, alpha: 0.5, fade: s.fade, ref: ev.id, b: [bar.x - 3, bar.a, bar.x + 3, bar.b] },
        { k: 'line', x1: bar.x - 5, y1: bar.a, x2: bar.x + 5, y2: bar.a, stroke: INK_SOFT, sw: 1.2, hair: true, alpha: 0.5, fade: s.fade, b: [bar.x - 6, bar.a - 2, bar.x + 6, bar.a + 2] },
        { k: 'line', x1: bar.x - 5, y1: bar.b, x2: bar.x + 5, y2: bar.b, stroke: INK_SOFT, sw: 1.2, hair: true, alpha: 0.5, fade: s.fade, b: [bar.x - 6, bar.b - 2, bar.x + 6, bar.b + 2] },
      ] : [];
      // A lens dot on the lane edge for every lens this label belongs to: visible from the wall view.
      const dotX = laneEdge + spot.side * 7;
      const dots: Item[] = ev.lens.map((id) => ({
        k: 'rect', x: dotX, y: yy, w: 0, h: 0, dot: 3.6, fill: lensDefs.find((l) => l.id === id)!.color, stroke: PAPER, sw: 1.5,
        alpha: 0.95, layer: `lens:${id}`, fadeOut: [0.06, 0.1], b: [dotX - 400, yy - 400, dotX + 400, yy + 400],
      }));
      const tagged = (items: Item[]) => items.map((it) => ({ ...it, lk: 'label' as const, lens: ev.lens }));
      return [
        ...dots,
        ...tagged([
        ...lifeBar,
        { k: 'line', x1: laneEdge, y1: yy, x2: tickEnd, y2: yy, stroke: INK, sw: current <= 2 ? 3 : 2, alpha: 0.8, fade: s.fade, b: [Math.min(laneEdge, tickEnd), yy - 3, Math.max(laneEdge, tickEnd), yy + 3] },
        { k: 'path', d: lead, stroke: INK_SOFT, sw: 1, hair: true, alpha: 0.55, fade: s.fade, b: [Math.min(tickEnd, labelEdge) - 4, Math.min(yy, anchorY) - 4, Math.max(tickEnd, labelEdge) + 4, Math.max(yy, anchorY) + 4] },
        text({ role, text: ev.text, pre, size: ev.role === 'caption' ? s.size * VOICE_SCALE : s.size, color: s.color, align: spot.side === 1 ? 'left' : 'right', w: spot.w, x: spot.x, y: spot.top, fade: s.fade, ref: ev.id }),
        ]),
      ];
    },
  });
}

function placeImage(p: PlacedLane, img: LaneImage, yy: number, prom: Prominence, attempt = 0): void {
  const [shrink, maxCrossed] = PICTURE_TRIES[attempt]!;
  const asset = manifest[img.id]!;
  const long = IMAGE_LONG[prom] * shrink;
  const aspect = asset.width / asset.height;
  const w = aspect >= 1 ? long : long * aspect;
  const h = aspect >= 1 ? long / aspect : long;
  const capSize = CAPTION_SIZE[prom];
  const capW = Math.max(w, 520);
  const cap = measure(ck, fonts, { role: 'caption', text: img.caption, size: capSize, color: INK_SOFT, align: 'center', w: capW });
  const boxW = Math.max(w, capW), boxH = h + capSize * 0.6 + cap.h + capSize;
  const m = asset.treatment === 'plate' ? Math.max(w, h) * 0.05 : 0;
  // Candidates beside the lane on either side, near the date; the nearest free spot wins.
  const candidates: { x: number; y: number; cost: number }[] = [];
  // It may slide along the lane as long as its date still falls beside the picture, or just past its edge
  // (so a picture dated to an era's first year can stand clear of the era's rule).
  const maxSlide = MAX_SLIDE_YEARS * 1.5 * UNITS_PER_YEAR;
  for (let dy = -Math.max(maxSlide * 0.4, boxH * 0.65); dy <= Math.max(maxSlide, boxH * 0.65); dy += 30) {
    const top = yy - boxH / 2 + dy;
    const right = p.cxAt(yy) + p.halfAt(yy) + 60 + m;
    const left = p.cxAt(yy) - p.halfAt(yy) - 60 - m - boxW;
    // Beside a crowded lane (the United States) a picture may stand further out.
    for (let dx = 0; dx <= (maxCrossed > 1 ? 4800 : 3200); dx += 50) {
      candidates.push({ x: right + dx, y: top, cost: Math.abs(dy) + dx * 0.6 });
      candidates.push({ x: left - dx, y: top, cost: Math.abs(dy) + dx * 0.6 + 120 });
    }
  }
  candidates.sort((a, b) => a.cost - b.cost);
  const crossed = (c: { x: number; y: number }) => {
    const my = c.y + boxH / 2, mx = c.x + boxW / 2, own = p.cxAt(my);
    let n = 0;
    for (const q of placed.values()) if (q !== p && my > q.top && my < q.bottom && (q.cxAt(my) - own) * (q.cxAt(my) - mx) < 0) n++;
    return n;
  };
  const spot = candidates.find((c) => grid.isFree(c.x - m, c.y - m, boxW + 2 * m, boxH + 2 * m) && crossed(c) <= maxCrossed);
  if (!spot) {
    if (attempt + 1 < PICTURE_TRIES.length) return placeImage(p, img, yy, prom, attempt + 1);
    stats.demoted++;
    console.warn(`  ↓ image without room: ${img.id}`);
    return;
  }
  grid.mark(spot.x - m, spot.y - m, boxW + 2 * m, boxH + 2 * m, 24);
  stats.drawnImages++;
  if (maxCrossed === 0) stats.picturesAtHome++;
  else if (process.env.VERBOSE) console.log(`  picture ${img.id} stands ${crossed(spot)} lanes from ${p.lane.id}`);
  // Where the picture and its caption sit; `grow` may enlarge it once everything else has its place.
  let at = { x: spot.x, y: spot.y, w, h, capW, capH: cap.h, boxW, boxH, m };
  const side = spot.x + boxW / 2 > p.cxAt(spot.y + boxH / 2) ? 1 : -1;
  const placement: Placement = {
    kind: 'image', id: img.id, prom,
    box: [spot.x, spot.y, boxW, boxH],
    grow() {
      // Up to its full size and a little over; coins stay coins.
      const most = (asset.treatment === 'coin' ? 1 : prom === 1 ? 1.3 : 1.45) / shrink;
      for (let scale = most; scale > 1.08; scale -= 0.12) {
        const nw = w * scale, nh = h * scale, ncw = Math.max(nw, 520);
        const c = measure(ck, fonts, { role: 'caption', text: img.caption, size: capSize, color: INK_SOFT, align: 'center', w: ncw });
        const bw = Math.max(nw, ncw), bh = nh + capSize * 0.6 + c.h + capSize, nm = asset.treatment === 'plate' ? Math.max(nw, nh) * 0.05 : 0;
        // Outward from the lane, and up and down from where it is.
        const inner = side === 1 ? at.x - at.m : at.x + at.boxW + at.m;
        const x = side === 1 ? inner + nm : inner - nm - bw;
        for (const k of [0.5, 0.25, 0.75, 0, 1]) {
          const y = at.y - (bh - at.boxH) * k;
          // The paper already held by this picture counts as free: test only the ring around it.
          const o = { x0: at.x - at.m - 41, y0: at.y - at.m - 41, x1: at.x + at.boxW + at.m + 41, y1: at.y + at.boxH + at.m + 41 };
          const n = { x0: x - nm - 24, y0: y - nm - 24, x1: x + bw + nm + 24, y1: y + bh + nm + 24 };
          const free = (x0: number, y0: number, x1: number, y1: number) => x1 <= x0 || y1 <= y0 || grid.isFree(x0, y0, x1 - x0, y1 - y0);
          const left = Math.max(n.x0, o.x0), right = Math.min(n.x1, o.x1);
          if (!free(n.x0, n.y0, o.x0, n.y1) || !free(o.x1, n.y0, n.x1, n.y1) || !free(left, n.y0, right, o.y0) || !free(left, o.y1, right, n.y1)) continue;
          at = { x, y, w: nw, h: nh, capW: ncw, capH: c.h, boxW: bw, boxH: bh, m: nm };
          grid.mark(x - nm, y - nm, bw + 2 * nm, bh + 2 * nm, 24);
          placement.box = [x, y, bw, bh];
          return true;
        }
      }
      return false;
    },
    emit(current) {
      const fade = IMAGE_FADE[current];
      const capFade: Fade = fade ? [fade[0] * 2.2, fade[1] * 2.2] : [0.06, 0.09];
      const ix = at.x + (at.boxW - at.w) / 2, cx = at.x + (at.boxW - at.capW) / 2;
      const item: ImageItem = { k: 'image', id: img.id, x: ix, y: at.y, w: at.w, h: at.h, sizes: asset.sizes, treatment: asset.treatment, fade, ref: img.id, b: [ix - at.m * 1.6, at.y - at.m * 1.6, ix + at.w + at.m * 1.6, at.y + at.h + at.m * 1.6] };
      const capY = at.y + at.h + capSize * 0.6 + at.m;
      return [
        item,
        text({ role: 'caption', text: img.caption, size: capSize, color: INK_SOFT, align: 'center', w: at.capW, x: cx, y: capY, fade: capFade, ref: img.id }),
        text({ role: 'whisper', text: `${asset.credit} · ${asset.license}`, size: Math.max(7, capSize * 0.42), color: INK_SOFT, align: 'center', w: at.capW, x: cx, y: capY + at.capH + 4, fade: [0.5, 0.8], alpha: 0.8, ref: img.id }),
      ];
    },
  };
  placements.push(placement);
}

// ---------------------------------------------------------------- density budgets
// Checkpoints: the cover (wall) view, then the overview, era and century zooms.
const coverS = Math.max(BUDGET.viewW / width, BUDGET.viewH / height);
for (const s of [coverS, 0.06, 0.1, 0.2]) {
  for (let round = 0; round < 8; round++) {
    const marksOf = (kind: Placement['kind']): BudgetMark[] => placements.filter((p) => p.kind === kind).map((p) => ({
      id: p.id, x: p.box[0], y: p.box[1], w: p.box[2], h: p.box[3], prominence: p.prom,
      readableAt: kind === 'label'
        ? (sc) => LABEL_SIZE[p.prom] * sc >= 8 && fadeAt(LABEL_FADE[p.prom], sc) >= 0.5
        : (sc) => Math.max(p.box[2], p.box[3]) * sc >= 60 && fadeAt(IMAGE_FADE[p.prom], sc) >= 0.5,
    }));
    const over = [
      ...overBudget(marksOf('label'), { s, viewW: BUDGET.viewW, viewH: BUDGET.viewH, maxReadable: BUDGET.labels }),
      ...overBudget(marksOf('image'), { s, viewW: BUDGET.viewW, viewH: BUDGET.viewH, maxReadable: BUDGET.images }),
    ];
    if (!over.length) break;
    for (const id of over) {
      const i = placements.findIndex((p) => p.id === id);
      const p = placements[i]!;
      stats.budgetDemotions++;
      if (p.prom >= 4 || (p.kind === 'image' && p.prom >= 3)) { placements.splice(i, 1); stats.archived++; }
      else p.prom = (p.prom + 1) as Prominence;
    }
  }
}
for (const p of placements) {
  for (const it of p.emit(p.prom)) (it.k === 'image' ? layers.images : it.k === 'text' ? layers.text : layers.marks).push(it);
}

// ---------------------------------------------------------------- lens content (decision 59)
// Each lens with its own content gets a second layout pass, on its own layer, drawn only while the lens
// is on. It starts from the chart's structure (lanes, branches, arrows, era rules) plus the lens's own
// labels: everything else is faded or hidden under the lens, so its room is free for the lens's
// conflicts, arrows, pictures and turning-point cards.
const LENS_ARROW_MAX = 30000;
/** Signatories further apart than this are not joined by a line (decision 66). */
const TREATY_REACH = 4500;
const lensEntries: FolioEntry[] = [];
const lensPlaced = new Map<string, [number, number, number, number]>();
for (const c of lensContents) {
  const def = lensDefs.find((l) => l.id === c.lens);
  if (!def) { console.warn(`  ! lens content for unknown lens ${c.lens}`); continue; }
  const layer = `lens:${c.lens}`;
  const g = structureGrid.clone();
  for (const p of placements) if (p.kind === 'label' && p.lens?.includes(c.lens)) g.mark(p.box[0], p.box[1], p.box[2], p.box[3], 10);
  for (const b of fixedTitles) g.mark(b[0], b[1], b[2], b[3], 20);
  for (const m of movementBoxes) if (m.lens.includes(c.lens)) g.mark(m.box[0], m.box[1], m.box[2], m.box[3], 20);
  const ink = mix(def.color, INK, 0.35);
  const lensText = (spec: Parameters<typeof text>[0]) => ({ ...text(spec), layer } as Item);

  // Conflicts: a soft band across the lanes involved, named in spaced capitals.
  for (const k of [...c.conflicts].sort((a, b) => a.prominence - b.prominence)) {
    const sp = parseSpan(k.span);
    const a = Math.max(year0, sp.start.year), b = Math.min(year1, sp.end.year + 1);
    const ps = k.lanes.map((id) => placed.get(id)).filter((q): q is PlacedLane => !!q);
    if (b <= a || !ps.length) { if (b > a) console.warn(`  ! conflict ${k.id}: none of its lanes are drawn`); continue; }
    const ya = Y(a), yb = Math.max(Y(b), Y(a) + 120);
    const mid = (ya + yb) / 2;
    const x0 = Math.min(...ps.map((q) => q.cxAt(mid) - q.halfAt(mid))) - 220;
    const x1 = Math.max(...ps.map((q) => q.cxAt(mid) + q.halfAt(mid))) + 220;
    layers.bands.push({ k: 'rect', x: x0, y: ya, w: x1 - x0, h: yb - ya, r: 60, fill: def.color, alpha: k.prominence <= 1 ? 0.11 : 0.08, layer, ref: k.id, b: [x0, ya, x1, yb] });
    // The name in spaced capitals inside the band, on open paper: largest size that fits, never
    // wrapped inside a word.
    const name = k.name.toUpperCase();
    let placedName: { x: number; y: number; w: number; size: number } | null = null;
    // Inside the band first; then just around it (short wars are thin bands). A narrow wrap stacks
    // the words so the name can stand between lanes.
    const areas: [number, number, number, number][] = [[x0 + 60, x1 - 60, ya + 30, Math.max(yb - 20, ya + 30)], [x0 - 1600, x1 + 1600, ya - 700, yb + 400], [x0 - 3200, x1 + 3200, ya - 1100, yb + 900]];
    // A wide band crosses lanes that took no part, so the name stands beside one that did: the first
    // listed (where it was fought) if it can, then any. A name that fits nowhere near them is left out; the band still opens.
    const sideGap = (x: number, w: number, of: PlacedLane[]) => Math.min(...of.map((q) => Math.max(0, q.cxAt(mid) - q.halfAt(mid) - x - w, x - q.cxAt(mid) - q.halfAt(mid))));
    const tries = ([[500, ps.slice(0, 1)], [500, ps], [800, ps]] as [number, PlacedLane[]][]).flatMap(([gap, of]) => areas.slice(0, of.length < ps.length ? 2 : 3).map((area) => ({ area, gap, of })));
    search: for (const { area: [ax0, ax1, ay0, ay1], gap, of } of tries) {
      for (const size of k.prominence <= 1 ? [240, 190, 150, 120, 95, 80] : [190, 150, 120, 100, 80]) {
        const longestWord = Math.max(...name.split(/\s+/).map((word) => fitWidth({ role: 'region', text: word, size, color: ink, align: 'left' })));
        for (const wrap of [Math.max(longestWord + 20, Math.min(x1 - x0 - 120, 2600)), longestWord + 20]) {
          const m = measure(ck, fonts, { role: 'region', text: name, size, color: ink, align: 'left', w: wrap });
          // Wide letter-spacing renders a hair differently in each browser: leave slack so a line never re-breaks.
          const w = Math.ceil(m.longest * 1.04) + 24;
          let best: { x: number; y: number; d: number } | null = null;
          for (let y = ay0; y + m.h <= Math.max(ay1, ay0 + m.h); y += 50) {
            for (let x = ax0; x + w <= Math.max(ax1, ax0 + w); x += 70) {
              const side = sideGap(x, w, of);
              if (side > gap || !g.isFree(x, y, w, m.h)) continue;
              // Nearest to the band's start and to a lane that fought.
              const d = Math.hypot(Math.max(0, x0 - x, x + w - x1), Math.max(0, ya - y, y + m.h - yb)) + Math.abs(y - ya) * 0.1 + side * 0.5;
              if (!best || d < best.d) best = { x, y, d };
            }
          }
          if (best) { placedName = { x: best.x, y: best.y, w, size }; g.mark(best.x, best.y, w, m.h, 20); break search; }
        }
      }
    }
    if (placedName) layers.lens.push(lensText({ role: 'region', text: name, size: placedName.size, color: ink, align: 'left', w: placedName.w, x: placedName.x, y: placedName.y, ref: k.id }));
    else console.warn(`  ↓ no room for the name of ${k.id}`);
    lensPlaced.set(k.id, [x0, ya, x1 - x0, yb - ya]);
    lensEntries.push({
      id: k.id, kind: 'conflict', title: k.name, dates: formatSpan(sp), years: [sp.start.year, sp.end.year], region: 'Across the chart',
      laneId: ps[0]!.lane.id, laneName: ps[0]!.lane.name, prominence: k.prominence, drawn: true, sides: k.sides, cause: k.cause, consequence: k.consequence,
      involved: ps.map((q) => ({ laneId: q.lane.id, laneName: q.lane.name })), themes: def.themes,
      wikipedia: k.sources.find((x) => x.startsWith('wikipedia:'))?.slice(10), sources: k.sources.map(sourceLink), box: [x0, ya, x1 - x0, yb - ya],
    });
  }

  // Treaties: a thin line at the year of signing, with a ring on every lane that signed. Signatories a
  // long way apart are not joined by a rule across the chart: each group carries the treaty's name.
  let unnamed = 0;
  const treatyBlocks = [...placements.filter((p) => p.kind === 'label' && p.lens?.includes(c.lens)).map((p) => p.box), ...fixedTitles, ...movementBoxes.filter((m) => m.lens.includes(c.lens)).map((m) => m.box)];
  const links = [
    ...c.treaties.map((t) => ({ ...t, kind: 'treaty' as const, from: undefined as string | undefined, tells: (e: Lane['events'][number]) => e.prominence <= 3 && isTreatyEvent(e, t) })),
    ...c.spreads.map((s) => ({ ...s, kind: 'spread' as const, lanes: s.to, tells: (e: Lane['events'][number]) => isArrivalEvent(c.lens, e, s) })),
  ];
  for (const t of links.sort((a, b) => a.prominence - b.prominence)) {
    const d = parseDate(t.date);
    const yy = Y(d.year);
    const ps = t.lanes.map((id) => placed.get(id)).filter((q): q is PlacedLane => !!q && q.top <= yy + 60 && q.bottom >= yy - 60).sort((a, b) => a.cxAt(yy) - b.cxAt(yy));
    if (d.year < year0 || d.year > year1 || !ps.length) continue;
    const groups: PlacedLane[][] = [];
    for (const q of ps) {
      const last = groups.at(-1)?.at(-1);
      if (t.kind === 'treaty' && last && q.cxAt(yy) - last.cxAt(yy) <= TREATY_REACH) groups.at(-1)!.push(q); else groups.push([q]);
    }
    for (const grp of groups) {
      // A faith that came from nearby gets an arrow from where it came.
      const from = t.from ? placed.get(t.from) : undefined;
      const near = from && from.top <= yy + 60 && from.bottom >= yy - 600 && Math.abs(from.cxAt(yy) - grp[0]!.cxAt(yy)) <= TREATY_REACH ? from : undefined;
      const ends = [...(near ? [near.cxAt(yy)] : []), grp[0]!.cxAt(yy), grp.at(-1)!.cxAt(yy)];
      const xa = Math.min(...ends), xb = Math.max(...ends);
      // The line stops short of any lettering in its way, and waits for the era view: at the wall the colours speak.
      let runs: [number, number][] = xb > xa ? [[xa, xb]] : [];
      for (const [bx, by, bw, bh] of treatyBlocks) if (by < yy + 10 && by + bh > yy - 10) runs = runs.flatMap(([a, b]): [number, number][] => (bx - 24 >= b || bx + bw + 24 <= a ? [[a, b]] : [[a, bx - 24], [bx + bw + 24, b]])).filter(([a, b]) => b - a > 60);
      if (runs.length) layers.links.push({ k: 'path', d: runs.map(([a, b]) => `M ${r1(a)} ${r1(yy)} L ${r1(b)} ${r1(yy)}`).join(' '), stroke: ink, sw: 1.4, hair: true, alpha: 0.7, fade: [0.025, 0.045], layer, ref: t.id, b: [xa, yy - 30, xb, yy + 30] });
      for (const q of grp) layers.lens.push({ k: 'rect', x: q.cxAt(yy), y: yy, w: 0, h: 0, dot: 5, fill: PAPER, stroke: ink, sw: 2.2, fade: [0.025, 0.045], layer, ref: t.id, b: [q.cxAt(yy) - 400, yy - 400, q.cxAt(yy) + 400, yy + 400] });
      if (near && runs.length) {
        const q = grp[0]!, dir: 1 | -1 = q.cxAt(yy) > near.cxAt(yy) ? 1 : -1, tip = q.cxAt(yy) - dir * (q.halfAt(yy) + 6);
        layers.links.push({ k: 'path', d: ARROW(tip, yy, dir, 60), fill: ink, alpha: 0.85, fade: [0.025, 0.045], layer, ref: t.id, b: [tip - 80, yy - 40, tip + 80, yy + 40] });
      }
      // An event that is this treaty already names it here.
      if (grp.some((q) => q.lane.events.some((e) => t.tells(e) && placements.some((pl) => pl.id === e.id)))) continue;
      let done = false;
      for (const size of t.prominence <= 1 ? [84, 64, 48] : [64, 48, 38]) {
        const pre = `${formatDate(d)}  `;
        const m = measure(ck, fonts, { role: 'label-strong', text: t.name, pre, size, color: ink, align: 'left', w: size * 11 });
        const w = Math.ceil(m.longest * 1.02) + 8;
        let best: { x: number; y: number; cost: number; q: PlacedLane; side: 1 | -1 } | null = null;
        for (const q of grp) for (const side of [1, -1] as const) for (let dy = -480; dy <= 480; dy += 24) for (const off of [40, 160, 320]) {
          const x = side === 1 ? q.cxAt(yy) + q.halfAt(yy) + off : q.cxAt(yy) - q.halfAt(yy) - off - w;
          const y = yy + dy - m.h / 2;
          // Beside its line, not on it.
          if (y < yy + 12 && y + m.h > yy - 12 && xb > xa && x + w > xa && x < xb) continue;
          const cost = Math.abs(dy) + off * 0.6;
          if ((best && cost >= best.cost) || !g.isFree(x, y, w, m.h)) continue;
          best = { x, y, cost, q, side };
        }
        if (!best) continue;
        const { x, y, q, side } = best;
        g.mark(x, y, w, m.h, 14);
        const edge = q.cxAt(yy) + side * q.halfAt(yy), tick = edge + side * 18, ly = y + m.lineH / 2, label = side === 1 ? x - 8 : x + w + 8;
        layers.lens.push({ k: 'path', d: `M ${r1(edge)} ${r1(yy)} L ${r1(tick)} ${r1(yy)} L ${r1(tick)} ${r1(ly)} L ${r1(label)} ${r1(ly)}`, stroke: ink, sw: 1, hair: true, alpha: 0.7, fade: [0.05, 0.09], layer, b: [Math.min(edge, label) - 4, Math.min(yy, ly) - 4, Math.max(edge, label) + 4, Math.max(yy, ly) + 4] });
        layers.lens.push(lensText({ role: 'label-strong', text: t.name, pre, size, color: ink, align: side === 1 ? 'left' : 'right', w, x, y, ref: t.id }));
        done = true;
        break;
      }
      if (!done) { unnamed++; if (process.env.VERBOSE) console.warn(`  ↓ no room for the name of ${t.id} beside ${grp[0]!.lane.id}`); }
    }
    const box: [number, number, number, number] = [groups[0]![0]!.cxAt(yy) - 1200, yy - 700, 2400, 1400];
    lensEntries.push({
      id: t.id, kind: t.kind, title: t.name, dates: formatDate(d), years: [d.year, d.year], region: 'Across the chart', laneId: ps[0]!.lane.id, laneName: ps[0]!.lane.name,
      prominence: t.prominence, drawn: true, cause: t.cause, consequence: t.consequence, themes: def.themes,
      involved: [...(t.from ? [t.from] : []), ...t.lanes].map((id) => ({ laneId: id, laneName: laneById.get(id)!.name })),
      wikipedia: t.sources.find((x) => x.startsWith('wikipedia:'))?.slice(10), sources: t.sources.map(sourceLink), box,
    });
  }

  // Arrows: the lens's own, plus conquests the chart left out (too long) or left without words.
  const lensArrows = [
    ...c.arrows.map((a) => ({ from: placed.get(a.from), to: placed.get(a.to), at: Y(parseDate(a.at).year), label: a.label as string | undefined, line: true, caption: true })),
    // (An event at the same moment already tells it: no second caption, under the lens either.)
    ...(c.lens === 'war' ? relArrows.filter((r) => r.type === 'conquers').map((r) => ({ from: r.from, to: r.to, at: r.at, label: r.label, line: !r.line, caption: !r.caption && !r.told })) : []),
  ];
  for (const a of lensArrows) {
    if (!a.from || !a.to) continue;
    const yy = a.at;
    const dir: 1 | -1 = a.to.cxAt(yy) > a.from.cxAt(yy) ? 1 : -1;
    const x1 = a.from.cxAt(yy) + dir * a.from.halfAt(yy), x2 = a.to.cxAt(yy) - dir * (a.to.halfAt(yy) + 10);
    if (Math.abs(x2 - x1) > LENS_ARROW_MAX || Math.abs(x2 - x1) < 60) continue;
    if (a.line) {
      layers.links.push({ k: 'path', d: `M ${r1(x1)} ${r1(yy)} L ${r1(x2)} ${r1(yy)}`, stroke: ink, sw: 2, hair: true, alpha: 0.85, layer, b: [Math.min(x1, x2), yy - 30, Math.max(x1, x2), yy + 30] });
      layers.links.push({ k: 'path', d: ARROW(x2 + dir * 10, yy, dir, 52), fill: ink, alpha: 0.9, layer, b: [x2 - 80, yy - 40, x2 + 80, yy + 40] });
    }
    if (!a.caption || !a.label) continue;
    const yr = yearAt(yy);
    if ([a.from, a.to].some((q) => q.lane.events.some((e) => e.prominence <= 3 && Math.abs(parseDate(e.date).year - yr) <= 5))) continue;
    const size = LABEL_SIZE[3];
    const span = Math.abs(x2 - x1) - 160;
    const m = measure(ck, fonts, { role: 'label', text: a.label, size, color: ink, align: dir === 1 ? 'right' : 'left', w: Math.min(1100, Math.max(420, span)) });
    const w = Math.ceil(m.longest) + 6;
    if (w > span + 120) continue;
    for (let k = 0; k <= 10; k++) {
      const x = dir === 1 ? x2 - 80 - w - (k / 10) * Math.max(0, span - w) : x2 + 80 + (k / 10) * Math.max(0, span - w);
      const top = yy - 24 - m.h;
      if (!g.isFree(x, top, w, m.h + 10)) continue;
      g.mark(x, top, w, m.h + 10, 6);
      layers.lens.push(lensText({ role: 'label', text: a.label, size, color: ink, align: dir === 1 ? 'right' : 'left', w, x, y: top, ref: a.from.lane.id }));
      break;
    }
  }

  // Pictures and turning-point cards, beside their lane near their date.
  const placeLensPicture = (p: PlacedLane, img: LaneImage, yy: number, card?: { id: string; title: string; text: string }) => {
    const asset = manifest[img.id];
    if (!asset) { console.warn(`  ! lens image ${img.id} not processed yet (run pnpm images)`); return false; }
    for (const shrink of [1, 0.82, 0.66, 0.52, 0.42, 0.33, 0.27]) {
      const long = IMAGE_LONG[card ? 2 : img.prominence] * shrink;
      const aspect = asset.width / asset.height;
      const w = aspect >= 1 ? long : long * aspect, h = aspect >= 1 ? long / aspect : long;
      const capSize = card ? 0 : CAPTION_SIZE[img.prominence];
      // Words narrow with the picture, down to a column that still reads.
      const textW = Math.max(w, card ? Math.max(shrink < 0.3 ? 500 : 620, 900 * shrink) : Math.max(380, 520 * shrink));
      const title = card ? measure(ck, fonts, { role: 'label-strong', text: card.title, size: LABEL_SIZE[1], color: ink, align: 'left', w: textW }) : null;
      const body = card ? measure(ck, fonts, { role: 'label', text: card.text, size: LABEL_SIZE[3], color: INK, align: 'left', w: textW }) : measure(ck, fonts, { role: 'caption', text: img.caption, size: capSize, color: INK_SOFT, align: 'center', w: textW });
      const boxW = Math.max(w, textW), boxH = h + 40 + (title ? title.h + 16 : 0) + body.h + 30;
      const m = asset.treatment === 'plate' ? Math.max(w, h) * 0.05 : 0;
      const cands: { x: number; y: number; cost: number }[] = [];
      for (let dy = -1400; dy <= 2400; dy += 50) for (let dx = 0; dx <= (card ? 3400 : 2600); dx += 70) {
        const top = yy - boxH / 2 + dy;
        cands.push({ x: p.cxAt(yy) + p.halfAt(yy) + 80 + m + dx, y: top, cost: Math.abs(dy) + dx * 0.6 });
        cands.push({ x: p.cxAt(yy) - p.halfAt(yy) - 80 - m - boxW - dx, y: top, cost: Math.abs(dy) + dx * 0.6 + 100 });
      }
      cands.sort((u, v) => u.cost - v.cost);
      const spot = cands.find((q) => g.isFree(q.x - m, q.y - m, boxW + 2 * m, boxH + 2 * m));
      if (!spot) continue;
      g.mark(spot.x - m, spot.y - m, boxW + 2 * m, boxH + 2 * m, 30);
      const ref = card?.id ?? img.id;
      const ix = spot.x + (card ? 0 : (boxW - w) / 2);
      layers.lens.push({ k: 'image', id: img.id, x: ix, y: spot.y, w, h, sizes: asset.sizes, treatment: asset.treatment, layer, ref, b: [ix - m * 1.6, spot.y - m * 1.6, ix + w + m * 1.6, spot.y + h + m * 1.6] });
      let ty = spot.y + h + 40;
      if (card && title) {
        layers.lens.push(lensText({ role: 'label-strong', text: card.title, size: LABEL_SIZE[1], color: ink, align: 'left', w: textW, x: spot.x, y: ty, ref }));
        ty += title.h + 16;
        layers.lens.push(lensText({ role: 'label', text: card.text, size: LABEL_SIZE[3], color: INK, align: 'left', w: textW, x: spot.x, y: ty, ref }));
      } else {
        layers.lens.push(lensText({ role: 'caption', text: img.caption, size: capSize, color: INK_SOFT, align: 'center', w: textW, x: spot.x + (boxW - textW) / 2, y: ty, ref }));
        layers.lens.push(lensText({ role: 'whisper', text: `${asset.credit} · ${asset.license}`, size: Math.max(7, capSize * 0.42), color: INK_SOFT, align: 'center', w: textW, x: spot.x + (boxW - textW) / 2, y: ty + body.h + 4, fade: [0.5, 0.8], alpha: 0.8, ref }));
      }
      lensPlaced.set(ref, [spot.x, spot.y, boxW, boxH]);
      return true;
    }
    console.warn(`  ↓ lens picture without room: ${card?.id ?? img.id}`);
    return false;
  };
  const imgById = new Map(c.images.map((i) => [i.id, i]));
  const cardImages = new Set(c.cards.map((k) => k.image).filter(Boolean));
  for (const k of c.cards) {
    const p = placed.get(k.lane), img = k.image ? imgById.get(k.image) : undefined;
    if (!p || !img) { console.warn(`  ! card ${k.id}: lane or picture missing`); continue; }
    const d = parseDate(k.date);
    if (d.year < year0 || d.year > year1) continue;
    placeLensPicture(p, img, Y(d.year), { id: k.id, title: k.title, text: k.text });
    const asset = manifest[img.id];
    lensEntries.push({
      id: k.id, kind: 'turning-point', title: k.title, dates: formatDate(d), years: [d.year, d.year], region: p.region.name, laneId: p.lane.id, laneName: p.lane.name,
      prominence: 1, drawn: lensPlaced.has(k.id), note: k.text, cause: k.cause, consequence: k.consequence, themes: def.themes, lensName: def.name,
      wikipedia: k.sources.find((x) => x.startsWith('wikipedia:'))?.slice(10), sources: k.sources.map(sourceLink), box: lensPlaced.get(k.id) ?? [p.cxAt(Y(d.year)), Y(d.year), 400, 400],
      picture: img.id,
      image: asset ? { caption: img.caption, title: img.caption, credit: asset.credit, license: asset.license, url: asset.url, sizes: asset.sizes, width: asset.width, height: asset.height, treatment: asset.treatment } : undefined,
    });
  }
  for (const img of [...c.images].filter((i) => !cardImages.has(i.id)).sort((a, b) => a.prominence - b.prominence)) {
    const p = placed.get(img.lane);
    const d = parseDate(img.date);
    if (!p || d.year < year0 || d.year > year1) continue;
    placeLensPicture(p, img, Y(Math.min(Math.max(d.year, yearAt(p.top)), yearAt(p.bottom))));
    const asset = manifest[img.id];
    if (asset) lensEntries.push({
      id: img.id, kind: 'image', title: img.caption, dates: formatDate(d), years: [d.year, d.year], region: p.region.name, laneId: p.lane.id, laneName: p.lane.name,
      prominence: img.prominence, drawn: lensPlaced.has(img.id), sources: [{ label: asset.credit, url: asset.url }], themes: def.themes,
      box: lensPlaced.get(img.id) ?? [p.cxAt(Y(d.year)), Y(d.year), 400, 400],
      image: { caption: img.caption, title: img.caption, credit: asset.credit, license: asset.license, url: asset.url, sizes: asset.sizes, width: asset.width, height: asset.height, treatment: asset.treatment },
    });
  }
  const shown = layers.lens.filter((it) => it.layer === layer && it.k === 'image').length;
  console.log(`  lens ${c.lens}: ${c.conflicts.length} conflicts · ${c.treaties.length} treaties · ${c.spreads.length} spreads (${unnamed} names without room) · ${Object.keys(c.states).length} states coloured · ${shown} pictures and cards · ${Object.keys(c.notes).length} notes`);
}

// ---------------------------------------------------------------- atmosphere: engravings in the open paper
// Placed last, into whatever room the content left: each one takes an empty spot inside its region and span, beside
// its own state if it can, shrinking if it must, and is skipped (with a note) if there is no room at all. Those with
// the fewest places to go choose first.
const { engravings: atmosphere, plates: plateDefs, pages: indexPages } = AtmosphereFile.parse(loadYaml(join(ROOT, 'content/atmosphere.yaml')));
const occupied = grid.occupancy(4);
const engravingBoxes: [number, number, number, number][] = [];
const overlapsEngraving = (x: number, y: number, w: number, h: number, gap: number) =>
  engravingBoxes.some(([bx, by, bw, bh]) => x < bx + bw + gap && bx < x + w + gap && y < by + bh + gap && by < y + h + gap);
interface Spot { x: number; y: number; w: number; h: number; occ: number }
/** Every place an engraving could take at a size (1 = as large as it wants), with how much is already written there. */
function spotsFor(e: (typeof atmosphere)[number], f: number, slack: number, ya: number, yb: number, rx0: number, rx1: number): Spot[] {
  const asset = manifest[e.id]!, out: Spot[] = [];
  const k = (ENGRAVING_SIZE[e.size] * f) / Math.max(asset.width, asset.height), w = asset.width * k, h = asset.height * k;
  if (h > yb - ya || w > rx1 - rx0) return out;
  const step = Math.max(150, Math.min(w, h) / 8);
  for (let y = ya; y + h <= yb; y += step) {
    for (let x = rx0; x + w <= rx1; x += step) {
      const occ = occupied(x, y, w, h);
      if (occ <= ENGRAVING_MAX_OCCUPIED * slack) out.push({ x, y, w, h, occ });
    }
  }
  return out;
}
const waiting = atmosphere.flatMap((e) => {
  const region = regionById.get(e.region), sp = parseSpan(e.span);
  if (!region || !manifest[e.id] || sp.end.year < year0 || sp.start.year > year1) return [];
  const ya = Y(Math.max(year0, sp.start.year)), yb = Y(Math.min(year1, sp.end.year + 1)), ext = regionExtent(region, ya, yb);
  return [{ e, ya, yb, ext, room: ext ? spotsFor(e, 0.7, 1, ya, yb, ...ext).length : 0 }];
}).sort((a, b) => a.room - b.room);
for (const { e, ya, yb, ext } of waiting) {
  const asset = manifest[e.id]!;
  const homes = e.lanes.map((id) => placed.get(id)).filter((p) => !!p);
  /** How far a spot is from its own state, as that state stands at the spot's date. */
  const away = (s: Spot) => {
    const mid = s.y + s.h / 2;
    return homes.length ? Math.min(...homes.map((p) => { const x = p.cxAt(Math.min(Math.max(mid, p.top), p.bottom)); return Math.max(0, s.x - x, x - s.x - s.w) + Math.max(0, p.top - mid, mid - p.bottom); })) : 0;
  };
  // Prefer the emptiest spot, then the nearest to home, then the middle of the span.
  const score = (s: Spot) => s.occ + Math.abs(s.y + s.h / 2 - (ya + yb) / 2) / (yb - ya) * 0.02 + Math.min(away(s) / 40000, 0.2);
  let best: Spot | undefined;
  // Strict passes first; crowded columns get more lenient ones (a little overlap, then small vignettes set closer).
  // Those with a home try beside it before they try anywhere else, though the largest don't shrink much for it.
  const passes: [size: number, slack: number, gap: number][] = [[1, 1, 400], [0.85, 1, 400], [0.7, 1, 400], [0.55, 1, 400], [0.55, 2, 400], [0.45, 2, 300], [0.36, 1.6, 200], [0.28, 1.6, 200]];
  for (const reach of homes.length ? [2200, Infinity] : [Infinity]) {
    for (const [f, slack, gap] of ext ? passes : []) {
      if (reach < Infinity && f < (e.size === 'l' ? 0.7 : 0.45)) break;
      best = spotsFor(e, f, slack, ya, yb, ...ext!).filter((s) => away(s) <= reach && !overlapsEngraving(s.x, s.y, s.w, s.h, gap))
        .reduce<Spot | undefined>((a, b) => (a && score(a) <= score(b) ? a : b), undefined);
      if (best) break;
    }
    if (best) break;
  }
  if (!best) { console.log(`  · no room for engraving ${e.id} in ${e.region}`); stats.engravingsSkipped++; continue; }
  const { x, y, w, h } = best;
  engravingBoxes.push([x, y, w, h]);
  layers.atmosphere.push({
    k: 'image', id: e.id, x, y, w, h, sizes: asset.sizes, treatment: 'backdrop',
    alpha: ENGRAVING_ALPHA, layer: 'atmosphere', b: [x, y, x + w, y + h],
  });
  stats.engravings++;
}

// ---------------------------------------------------------------- plates: the same engravings, for the interface
// Lenses, threads, ages and states name one; only those that are named (and fetched) are shipped.
const plateCaption = new Map([...atmosphere, ...plateDefs, ...sheet.eras.flatMap((e) => (e.map ? [e.map] : []))].map((p) => [p.id, p.caption] as const));
const plateOfLane = new Map([...plateDefs, ...atmosphere].flatMap((p) => p.lanes.map((l) => [l, p.id] as const)).reverse());
const plates: Folio['plates'] = {};
function usePlate(id?: string): string | undefined {
  if (!id) return undefined;
  if (!plateCaption.has(id)) throw new Error(`no engraving called ${id} in content/atmosphere.yaml`);
  const m = manifest[id];
  if (!m) { console.log(`  · engraving ${id} not fetched yet (pnpm images)`); return undefined; }
  plates[id] ??= { caption: plateCaption.get(id)!, w: m.width, h: m.height, sizes: m.sizes };
  return id;
}

// ---------------------------------------------------------------- threads (optional layers)
const threadDefs = ThreadFile.parse(loadYaml(join(ROOT, 'content/threads.yaml'))).threads;
const threadsOut: Folio['threads'] = [];
for (const th of threadDefs) {
  // Each stop is where the event touches its lane: right edge, at its date.
  const stops = [...placed.values()].flatMap((p) => p.lane.events
    .filter((e) => (e.thread === th.id || e.threads.includes(th.id)) && parseDate(e.date).year >= year0 && parseDate(e.date).year <= year1)
    .map((e) => { const yy = Y(parseDate(e.date).year); return { id: e.id, x: p.cxAt(yy) + p.halfAt(yy), y: yy }; }))
    .sort((a, b) => a.y - b.y);
  if (stops.length < 2) continue;
  const layer = `thread:${th.id}`;
  const d = [`M ${r1(stops[0]!.x)} ${r1(stops[0]!.y)}`, ...stops.slice(1).map((st, i) => {
    const prev = stops[i]!;
    const my = (prev.y + st.y) / 2;
    return `C ${r1(prev.x)} ${r1(my)} ${r1(st.x)} ${r1(my)} ${r1(st.x)} ${r1(st.y)}`;
  })].join(' ');
  const xs = stops.map((st) => st.x), ys = stops.map((st) => st.y);
  const box: [number, number, number, number] = [Math.min(...xs) - 40, Math.min(...ys) - 40, Math.max(...xs) + 40, Math.max(...ys) + 40];
  // A thread is a quiet line of dots between its stops, not a rule across the chart.
  layers.threads.push({ k: 'path', d, stroke: th.color, sw: 3.2, hair: true, dash: [0.01, 7], alpha: 0.75, layer, ref: layer, b: box });
  for (const st of stops) {
    layers.threads.push({ k: 'rect', x: st.x - 22, y: st.y - 22, w: 44, h: 44, r: 22, fill: th.color, stroke: PAPER, sw: 6, alpha: 0.95, layer, ref: st.id, b: [st.x - 25, st.y - 25, st.x + 25, st.y + 25] });
  }
  const first = stops[0]!;
  layers.threads.push(text({ role: 'caption', text: th.name, size: 64, color: th.color, align: 'left', w: 900, x: first.x + 40, y: first.y - 110, layer, ref: layer } as Parameters<typeof text>[0]));
  threadsOut.push({ id: th.id, name: th.name, color: th.color, note: th.note, plate: usePlate(th.plate), events: stops.map((st) => st.id), box: [box[0], box[1], box[2] - box[0], box[3] - box[1]] });
}

// ---------------------------------------------------------------- lens roles
// Under a lens, lanes and their names dim a little, pictures more, labels outside the lens most.
const laneIds = new Set(lanes.map((l) => l.id));
const imageIds = new Set(lanes.flatMap((l) => l.images.map((i) => i.id)));
for (const it of [...layers.lanes, ...layers.links]) if (!it.layer) it.lk ??= 'lane';
for (const it of layers.images) if (!it.layer) it.lk ??= 'image';
for (const it of [...layers.text, ...layers.marks]) {
  if (it.lk || !it.ref) continue;
  if (laneIds.has(it.ref)) { it.lk = 'lane'; it.lens ??= lensLanes.get(it.ref) ?? []; }
  else if (imageIds.has(it.ref)) it.lk = 'image';
}

// ---------------------------------------------------------------- assemble & write
const items: Item[] = [layers.substrate, layers.atmosphere, layers.grid, layers.bands, layers.links, layers.lanes, layers.images, layers.marks, layers.text, layers.lens, layers.threads].flat();
for (const it of items) if (!it.b) throw new Error(`item without bbox: ${JSON.stringify(it).slice(0, 120)}`);

// ---------------------------------------------------------------- folio (side-panel data)
const folio: Folio = { entries: {}, lanes: [], threads: [], plates, pages: { lenses: usePlate(indexPages.lenses), threads: usePlate(indexPages.threads), time: usePlate(indexPages.time) } };
const dateYears = (s: string): [number, number] => { const d = parseDate(s); return [d.year, d.year]; };
const spanYears = (s: string): [number, number] => { const sp = parseSpan(s); return [sp.start.year, sp.end.year]; };
const placedBox = new Map(placements.map((p) => [p.id, p.box]));
for (const [id, box] of largeVoices) placedBox.set(id, box);
for (const lane of lanes) {
  const p = placed.get(lane.id);
  const region = sheet.regions.find((r) => r.id === lane.region)?.name ?? lane.region;
  const wiki = lane.sources.find((s) => s.startsWith('wikipedia:'))?.slice(10);
  const laneBox: [number, number, number, number] = p ? [p.cxAt(p.top) - 260, p.top, 1000, p.bottom - p.top] : [0, 0, 0, 0];
  if (p) folio.lanes.push({ id: lane.id, name: lane.name, cx: p.cxAt(p.top), top: p.top, bottom: p.bottom, prominence: lane.prominence });
  const entry: FolioEntry = {
    id: lane.id, kind: 'lane', title: lane.name, plate: usePlate(plateOfLane.get(lane.id)), dates: formatSpan(parseSpan(lane.span)), years: spanYears(lane.span), region, laneId: lane.id, laneName: lane.name,
    prominence: lane.prominence, drawn: !!p, basis: lane.basis, endonym: lane.endonym, wikidata: lane.wikidata, wikipedia: wiki, note: notes.lanes[lane.id],
    sources: [...lane.sources.map(sourceLink), ...coursesOf(lane.id).flatMap(([lens, steps]) => {
      const credit = lensContents.find((c) => c.lens === lens)?.statesCredit;
      const covered = credit && parseSpan(lane.span).end.year >= credit.from && steps.some((s, i) => (!credit.forms || credit.forms.includes(s.form.id)) && (steps[i + 1]?.from ?? Infinity) > credit.from);
      return covered ? [{ label: credit.label, url: credit.url }] : [];
    }), ...(lane.wikidata ? [sourceLink(`wikidata:${lane.wikidata}`)] : [])],
    segments: lane.segments.map((s) => ({ name: s.name, dates: formatSpan(parseSpan(s.span)) })),
    relations: lane.relations.flatMap((r) => (r.lanes ?? (r.lane ? [r.lane] : [])).map((id) => ({ type: r.type, laneId: id, laneName: laneById.get(id)?.name ?? id, dates: formatDate(parseDate(r.at)) }))),
    events: [...lane.events].sort((a, b) => parseDate(a.date).year - parseDate(b.date).year)
      .map((e) => ({ id: e.id, dates: formatDate(parseDate(e.date)), label: e.label, drawn: placedBox.has(e.id) })),
    courses: courses(lane),
    images: lane.images.filter((i) => manifest[i.id]).map((i) => i.id),
    people: people.filter((w) => w.lane === lane.id).sort((a, b) => parseSpan(a.life).start.year - parseSpan(b.life).start.year)
      .map((w) => ({ id: w.id, dates: formatSpan(parseSpan(w.life)), name: w.name, role: w.role, drawn: placedBox.has(w.id) })),
    voices: voices.filter((v) => v.lane === lane.id).map((v) => ({ id: v.id, dates: formatDate(parseDate(v.date)), text: v.text, speaker: v.speaker })),
    daily: dailyCards.filter((c) => c.lane === lane.id).map((c) => ({ id: c.id, dates: formatSpan(parseSpan(c.span)), title: c.title })),
    box: laneBox,
  };
  folio.entries[lane.id] = entry;
  const near = (year: number): [number, number, number, number] => (p ? [p.cxAt(Y(year)) - 200, Y(year) - 100, 600, 200] : laneBox);
  const wikiOf = (sources: string[]) => sources.find((x) => x.startsWith('wikipedia:'))?.slice(10);
  for (const w of people.filter((x) => x.lane === lane.id)) {
    const life = parseSpan(w.life);
    folio.entries[w.id] = {
      id: w.id, kind: 'person', title: w.name, dates: formatSpan(life), years: spanYears(w.life), region, laneId: lane.id, laneName: lane.name,
      prominence: w.prominence, drawn: placedBox.has(w.id), role: w.role, endonym: w.endonym, wikipedia: wikiOf(w.sources),
      sources: w.sources.map(sourceLink), box: placedBox.get(w.id) ?? near(Math.round((life.start.year + life.end.year) / 2)),
      events: lanes.flatMap((l) => l.events.filter((e) => e.people.includes(w.id)).map((e) => ({ id: e.id, dates: formatDate(parseDate(e.date)), label: e.label, drawn: placedBox.has(e.id) }))),
    };
  }
  for (const v of voices.filter((x) => x.lane === lane.id)) {
    folio.entries[v.id] = {
      id: v.id, kind: 'voice', title: `${v.speaker}: “${v.text.length > 60 ? v.text.slice(0, 57) + '…' : v.text}”`, dates: formatDate(parseDate(v.date)), years: dateYears(v.date), region, laneId: lane.id, laneName: lane.name,
      prominence: v.prominence, drawn: placedBox.has(v.id), quote: { text: v.text, speaker: v.speaker, work: v.work, translation: v.translation },
      sources: v.sources.map(sourceLink), box: placedBox.get(v.id) ?? near(parseDate(v.date).year),
    };
  }
  for (const c of dailyCards.filter((x) => x.lane === lane.id)) {
    const sp = parseSpan(c.span);
    folio.entries[c.id] = {
      id: c.id, kind: 'daily', title: c.title, dates: formatSpan(sp), years: spanYears(c.span), region, laneId: lane.id, laneName: lane.name,
      prominence: 5, drawn: false, note: c.text, sources: c.sources.map(sourceLink), box: near(Math.round((sp.start.year + sp.end.year) / 2)),
    };
  }
  for (const e of lane.events) {
    const box = placedBox.get(e.id) ?? (p ? [p.cxAt(Y(parseDate(e.date).year)) - 200, Y(parseDate(e.date).year) - 100, 600, 200] as [number, number, number, number] : laneBox);
    const ewiki = e.sources.find((s) => s.startsWith('wikipedia:'))?.slice(10);
    folio.entries[e.id] = {
      id: e.id, kind: 'event', title: e.label, dates: formatDate(parseDate(e.date)), years: dateYears(e.date), region, laneId: lane.id, laneName: lane.name,
      prominence: e.prominence, drawn: placedBox.has(e.id), confidence: e.confidence, themes: e.themes, wikipedia: ewiki, note: notes.events[e.id],
      sources: e.sources.map(sourceLink), box, ...eventNotes.get(e.id),
    };
  }
  for (const i of lane.images) {
    const a = manifest[i.id];
    if (!a) continue;
    folio.entries[i.id] = {
      id: i.id, kind: 'image', title: i.caption, dates: formatDate(parseDate(i.date)), years: dateYears(i.date), region, laneId: lane.id, laneName: lane.name,
      prominence: i.prominence, drawn: placedBox.has(i.id),
      sources: [{ label: a.credit, url: a.url }],
      image: { caption: i.caption, title: a.title, credit: a.credit, license: a.license, url: a.url, sizes: a.sizes, width: a.width, height: a.height, treatment: a.treatment },
      box: placedBox.get(i.id) ?? laneBox,
    };
  }
}

/** A state's government and faith over time, form by form, each change with the event that brought it. */
function courses(lane: Lane): FolioEntry['courses'] {
  const all = coursesOf(lane.id).map(([lens, steps]) => {
    const c = lensContents.find((x) => x.lens === lens)!;
    return { lens, heading: c.statesHeading, remark: c.remarks[lane.id], steps: courseSteps(lane, lens, steps) };
  });
  return all.length ? all : undefined;
}
function courseSteps(lane: Lane, lens: string, steps: CourseStep[]) {
  const sp = parseSpan(lane.span), now = new Date().getFullYear();
  // Only an event of the lens's own kind counts as what brought a change; a battle also explains rule from abroad or by force.
  const events = lane.events.filter((e) => e.prominence <= 4 && !lensContents.some((c) => c.coincidences.includes(e.id)));
  const explains = (e: Lane['events'][number], form: string) => lensesOf(e.themes).includes(lens) || e.themes.some((t) => (lens === 'power' && t === 'war' && ['abroad', 'party', 'none'].includes(form)));
  return steps.map((s, i) => {
    const from = s.from === -Infinity ? sp.start.year : s.from, to = steps[i + 1]?.from ?? sp.end.year;
    const by = s.from === -Infinity ? undefined : events.filter((e) => explains(e, s.form.id)).map((e) => ({ e, d: Math.abs(parseDate(e.date).year - s.from) })).filter((x) => x.d <= 1).sort((a, b) => a.d - b.d || a.e.prominence - b.e.prominence)[0]?.e;
    return {
      name: s.form.name, color: s.form.color, note: s.form.note,
      dates: to >= now - 1 && i === steps.length - 1 ? `${formatYear(from)} – today` : `${formatYear(from)} – ${formatYear(to)}`,
      event: by && { id: by.id, label: by.label },
    };
  });
}

folio.threads = threadsOut;
for (const era of sheet.eras) {
  if (!eraBoxes[era.id]) continue;
  folio.entries[`era:${era.id}`] = {
    id: `era:${era.id}`, kind: 'era', title: era.name, dates: formatSpan(parseSpan(era.span)), region: 'The whole world', laneId: '', laneName: '',
    prominence: 1, drawn: true, forces: era.forces, color: era.ink ?? era.tint, plate: usePlate(era.plate ?? era.map?.id),
    note: [era.turningPoint && `Turning point: ${era.turningPoint.label} (${formatSpan(parseSpan(era.turningPoint.span))}).`, era.note].filter(Boolean).join(' '),
    sources: era.sources.map(sourceLink), wikipedia: era.sources.find((s) => s.startsWith('wikipedia:'))?.slice(10), box: eraBoxes[era.id]!,
  };
}
for (const m of [...marginEntries, ...eraMapEntries, ...fieldEntries, ...lensEntries]) folio.entries[m.id] = m;
for (const th of threadsOut) {
  const evs = th.events.map((id) => folio.entries[id]!).filter(Boolean);
  folio.entries[`thread:${th.id}`] = {
    id: `thread:${th.id}`, kind: 'thread', title: th.name, dates: `${evs[0]?.dates} – ${evs[evs.length - 1]?.dates}`,
    region: 'Across regions', laneId: '', laneName: '', prominence: 2, drawn: true, sources: [], note: th.note,
    events: evs.map((e) => ({ id: e.id, dates: e.dates, label: `${e.title} (${e.laneName})`, drawn: e.drawn })),
    box: th.box,
  };
}

const dl: DisplayList = {
  version: 1,
  title: `${sheet.title} — ${sheet.subtitle}`,
  fonts: `fonts/${SHEET_ID}/`,
  width,
  height,
  time: { y0: HEADER, year0, year1, unitsPerYear: UNITS_PER_YEAR, segments: timeSegs.length > 1 ? timeSegs : undefined },
  regions: regionLayouts.map((r) => ({ x0: r.x0, x1: r.x1, name: r.name, short: r.short, samples: r.samples })),
  lenses: lensDefs.map((l) => ({ id: l.id, name: l.name, color: l.color, note: l.note, plate: usePlate(l.plate), count: lensCount.get(l.id) ?? 0, forms: lensContents.find((c) => c.lens === l.id)?.forms.map(({ name, color, note }) => ({ name, color, note })) })).map((l) => (l.forms?.length ? l : { ...l, forms: undefined })),
  items,
  stats: { ...stats, items: items.length },
};

mkdirSync(join(OUT, 'chart'), { recursive: true });
mkdirSync(join(OUT, 'fonts', SHEET_ID), { recursive: true });
mkdirSync(join(OUT, 'canvaskit'), { recursive: true });
writeFileSync(join(OUT, `chart/${SHEET_ID}.json`), JSON.stringify(dl));
writeFileSync(join(OUT, `chart/${SHEET_ID}.folio.json`), JSON.stringify(folio));
// Ship only the glyphs the chart uses (every font gets the same character set, so
// font fallback behaves exactly as it did when the build measured the text).
const used = new Set<string>(' 0123456789.,;:–—-·()[]’\'"?!/&BCEADc');
for (const it of items) if (it.k === 'text') for (const ch of (it.pre ?? '') + it.text) used.add(ch);
// Native names also stand in the side panel, drawn on the chart or not.
for (const l of lanes) for (const ch of l.endonym?.text ?? '') used.add(ch);
for (const p of people) for (const ch of p.endonym?.text ?? '') used.add(ch);
const charset = [...used].join('');
let fontBytes = 0;
for (const { file } of FONT_FILES) {
  const src = readFileSync(join(ROOT, 'assets/fonts', file));
  const out = await subsetFont(src, charset, { targetFormat: 'truetype' });
  writeFileSync(join(OUT, 'fonts', SHEET_ID, file), out);
  fontBytes += out.length;
}
// The interface is set in two of the chart's own faces (decision 71): the book face with every Latin, Greek and
// Cyrillic letter, because the side panel also shows text from Wikipedia, and the carved capitals. Their old-style
// figures and small capitals come along. The title page has eight names in eight scripts, each cut to those signs.
{
  const range = (a: number, b: number) => Array.from({ length: b - a + 1 }, (_, i) => String.fromCodePoint(a + i)).join('');
  const letters = [[0x20, 0x7e], [0xa0, 0x24f], [0x250, 0x2ff], [0x300, 0x36f], [0x370, 0x3ff], [0x400, 0x4ff], [0x1e00, 0x1fff], [0x2000, 0x206f], [0x2070, 0x209c], [0x20a0, 0x20bf], [0x2100, 0x214f], [0x2150, 0x218f], [0x2190, 0x21ff], [0x2200, 0x22ff]].map(([a, b]) => range(a!, b!)).join('');
  const latin = [[0x20, 0x7e], [0xa0, 0x17f], [0x1e00, 0x1eff], [0x2010, 0x2026], [0x2bb, 0x2bf]].map(([a, b]) => range(a!, b!)).join('');
  const keepFeatures = ['kern', 'liga', 'mark', 'mkmk', 'ccmp', 'locl', 'calt', 'onum', 'pnum', 'lnum', 'smcp', 'c2sc', 'case'];
  const ui: [string, string, string, object?][] = [
    ['SourceSerif4.ttf', 'serif', letters, { keepFeatures, variationAxes: { opsz: 17, wght: { min: 400, max: 700 } } }],
    ['SourceSerif4-Italic.ttf', 'serif-i', letters, { keepFeatures, variationAxes: { opsz: 17, wght: { min: 400, max: 600 } } }],
    ['Cinzel.ttf', 'cinzel', latin, { keepFeatures, variationAxes: { wght: { min: 500, max: 700 } } }],
    ['NotoSansCuneiform.ttf', 'names-cuneiform', '𒆠𒂗𒄀'], ['NotoSansEgyptianHieroglyphs.ttf', 'names-hieroglyphs', '𓆎𓅓𓏏𓊖'], ['NotoSansOldPersian.ttf', 'names-persian', '𐎱𐎠𐎼𐎿'],
    ['NotoSerifTC.ttf', 'names-han', '漢'], ['NotoSansEthiopic.ttf', 'names-ethiopic', 'አክሱም'], ['NotoSerifDevanagari.ttf', 'names-devanagari', 'भारत'], ['NotoNaskhArabic.ttf', 'names-arabic', 'العرب'],
  ];
  rmSync(join(OUT, 'fonts/ui'), { recursive: true, force: true });
  mkdirSync(join(OUT, 'fonts/ui'), { recursive: true });
  for (const [from, to, text, options] of ui) writeFileSync(join(OUT, 'fonts/ui', `${to}.woff2`), await subsetFont(readFileSync(join(ROOT, 'assets/fonts', from)), text, { targetFormat: 'woff2', ...options }));
}
copyFileSync(join(ckDir, 'canvaskit.wasm'), join(OUT, 'canvaskit/canvaskit.wasm'));

console.log(`✓ ${dl.title}`);
console.log(`  ${Math.round(width)} × ${Math.round(height)} units · ${items.length} marks · ${stats.lanes} lanes`);
console.log(`  fonts subset to ${used.size} characters: ${(fontBytes / 1024).toFixed(0)} KB`);
console.log(`  events ${stats.drawnEvents}/${stats.events} drawn (${stats.slid} slid off their date) · images ${stats.drawnImages}/${stats.images} (${stats.picturesAtHome} beside their own lane, ${stats.grown} enlarged into open paper) · ${stats.demoted} demoted for room · ${stats.budgetDemotions} budget demotions · ${stats.archived} archived · ${stats.engravings} engravings (${stats.engravingsSkipped} without room)`);
console.log(`  people ${stats.drawnPeople}/${stats.people} drawn · voices ${stats.drawnVoices}/${stats.voices} · daily-life cards ${dailyCards.length} (Folio only)`);
slides.sort((a, b) => a - b);
console.log(`  labels sit ${slides[Math.floor(slides.length / 2)]!.toFixed(0)} years from their date (median), 9 in 10 within ${slides[Math.floor(slides.length * 0.9)]!.toFixed(0)}`);
console.log(`  labels without room (Folio only), by prominence: ${[1, 2, 3, 4].map((p) => `P${p} ${lostByProm[p]}`).join(' · ')}`);

// ---------------------------------------------------------------- helpers & lints
function smooth01(t: number) {
  const c = Math.min(1, Math.max(0, t));
  return c * c * (3 - 2 * c);
}

function luminance(hex: string): number {
  const n = parseInt(hex.slice(1), 16);
  const lin = (v: number) => { const c = v / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * lin((n >> 16) & 255) + 0.7152 * lin((n >> 8) & 255) + 0.0722 * lin(n & 255);
}

function lint() {
  const problems: string[] = [];
  const threadIds = new Set(ThreadFile.parse(loadYaml(join(ROOT, 'content/threads.yaml'))).threads.map((t) => t.id));
  const ids = new Set<string>();
  for (const l of lanes) {
    for (const id of [l.id, ...l.events.map((e) => e.id), ...l.images.map((i) => i.id)]) {
      if (ids.has(id)) problems.push(`duplicate id "${id}"`);
      ids.add(id);
    }
    const span = parseSpan(l.span);
    for (const s of l.segments) {
      const ss = parseSpan(s.span);
      if (ss.start.year < span.start.year - 1 || ss.end.year > span.end.year + 1) problems.push(`${l.id}: segment "${s.name}" outside the lane's span`);
    }
    for (const e of [...l.events, ...l.images]) {
      const d = parseDate(e.date);
      if (d.latest < span.start.year - 1 || d.earliest > span.end.year + 1) problems.push(`${l.id}: ${e.id} (${e.date}) outside ${l.span}`);
    }
    for (const r of l.relations) for (const id of r.lanes ?? (r.lane ? [r.lane] : [])) if (!laneById.has(id)) problems.push(`${l.id}: relation to unknown lane "${id}"`);
    if (!PIGMENTS[l.sphere]) problems.push(`${l.id}: unknown sphere "${l.sphere}"`);
    for (const e of l.events) for (const t of [...(e.thread ? [e.thread] : []), ...e.threads]) if (!threadIds.has(t)) problems.push(`${e.id}: unknown thread "${t}"`);
    // People alive at their events (with the slack that 'c.' dates allow).
    for (const e of l.events) for (const pid of e.people) {
      const who = personById.get(pid);
      if (!who) { problems.push(`${e.id}: unknown person "${pid}"`); continue; }
      const life = parseSpan(who.life), d = parseDate(e.date);
      if (d.latest < life.start.earliest || d.earliest > life.end.latest) problems.push(`${e.id} (${e.date}) is outside ${who.name}'s life (${who.life})`);
    }
  }
  for (const f of [...field.movements, ...field.zones]) {
    if (ids.has(f.id)) problems.push(`duplicate id "${f.id}"`);
    ids.add(f.id);
    for (const id of f.lanes) if (!laneById.has(id)) problems.push(`${f.id}: unknown lane "${id}"`);
  }
  for (const x of [...people, ...voices, ...dailyCards]) {
    if (ids.has(x.id)) problems.push(`duplicate id "${x.id}"`);
    ids.add(x.id);
    if (!laneById.has(x.lane)) problems.push(`${x.id}: unknown lane "${x.lane}"`);
  }
  for (const p of people) {
    const life = parseSpan(p.life);
    if (life.end.year - life.start.year > 110) problems.push(`${p.id}: a life of ${life.end.year - life.start.year} years (${p.life})`);
  }
  for (const v of voices) {
    const lane = laneById.get(v.lane);
    if (!lane) continue;
    if (lane.prominence > 2) problems.push(`${v.id}: voices belong to landmark (P1–P2) lanes; ${lane.id} is P${lane.prominence}`);
    const span = parseSpan(lane.span), d = parseDate(v.date);
    if (d.latest < span.start.year - 1 || d.earliest > span.end.year + 1) problems.push(`${v.id} (${v.date}) outside ${lane.id} (${lane.span})`);
    if (v.text.split(/\s+/).length > 26) problems.push(`${v.id}: ${v.text.split(/\s+/).length} words — voices on the canvas stay short`);
  }
  if (problems.length) {
    console.error('✗ content lint failed:\n' + problems.map((p) => '  ' + p).join('\n'));
    process.exit(1);
  }
}
