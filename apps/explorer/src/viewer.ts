// The deep-zoom viewer: camera, input, tile scheduling across a worker pool, GPU compositing of
// paper + ink tiles, picking, and the frame: year ruler, region names and the heads of the lanes.
import type { DisplayList, Item } from '../../../packages/render/src/displaylist.ts';
import { yToYear, yearToY, regionExtentAt } from '../../../packages/render/src/displaylist.ts';
import type { Folio } from '../../../packages/render/src/folio.ts';
import { paperPixels, MOTTLE_OCTAVES, mottleOpacity, fadeAt, stepBack } from '../../../packages/render/src/painter.ts';
import { PAPER, INK, INK_SOFT } from '../../../packages/core/src/palette.ts';
import { formatYear, roundYears } from '../../../packages/core/src/dates.ts';
import type { FromWorker, ToWorker } from './tile-worker.ts';
import { Picker } from './picker.ts';
import { FONT_FILES } from '../../../packages/render/src/fonts.ts';
import { inkAt, type LaneInk } from './inks.ts';
import { ask } from './ask.ts';

/** Tile edge in CSS pixels. */
const TILE = 256;
const MAX_SCALE = 1.2;
const MAX_TILES = 260;
const HEADER_H = 42;
/** The frame's double line, from the chart's edge to the outside of its fine line. */
const FRAME_OUT = 4.9;
/** A reader who asks for less motion gets every change at once: flights land, zooms apply, sheets are simply there. */
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const LANE_HEADER_H = 26;
const RED = '#B8392D';
/** The frame is lettered like the interface (decision 71): names in carved capitals, everything else in the book face. */
const SERIF = "'Book UI', Georgia, serif", CAPS = "'Cinzel UI', 'Book UI', Georgia, serif";
interface CachedTile { bitmap: ImageBitmap; used: number }
type Slot = { w: Worker; busy: boolean; ready: boolean; failed?: boolean; excerpt?: (bitmap?: ImageBitmap) => void };

export interface ViewState { cx: number; cy: number; z: number }
/** How much of each side of the screen is covered by sheets: the camera keeps to what is left. */
export interface Insets { l: number; r: number; b: number }

/** An age as the chart marks it: from one height of the sheet to another, in its own colour. */
export interface Age { top: number; bottom: number; color: string; label: string }

export class Viewer {
  private ctx: CanvasRenderingContext2D;
  private dpr = Math.min(2, window.devicePixelRatio || 1);
  private cssW = 0;
  private cssH = 0;
  /** The year ruler is slimmer on a phone. */
  private rulerW = 64;
  /** Camera: world coordinate at the viewport's top-left, and CSS pixels per world unit. */
  private x0 = 0;
  private y0 = 0;
  private s = 0.05;
  private fitScale = 0.05;
  /** Until the user moves the camera, keep the opening view (also fixes loading in a hidden tab). */
  private userMoved = false;

  private workers: Slot[] = [];
  private cache = new Map<string, CachedTile>();
  private inflight = new Set<string>();
  private queue: { id: string; k: number; i: number; j: number; pri: number }[] = [];
  private frame = 0;
  private dirty = true;
  private renderMs: number[] = [];
  private showStats = false;
  private cursor: { x: number; y: number } | null = null;
  /** Height on screen of the year being held while the pointer visits the map. */
  private held: number | null = null;
  /** A zoom being eased in (double click, + and −): a new gesture stops it. */
  private zooming: number | null = null;
  private velocity = { x: 0, y: 0 };
  private patterns: { mottle: CanvasPattern; grain: CanvasPattern } | null = null;
  private status: HTMLElement;
  private dl: DisplayList;
  private folio: Folio;
  private inks: Map<string, LaneInk>;
  private canvas: HTMLCanvasElement;
  private picker: Picker;
  private hover: string | null = null;
  private selected: string | null = null;
  private flight: number | null = null;
  /** Sheets over the chart: where they are heading, and where they are now (they slide). */
  private insetGoal: Insets = { l: 0, r: 0, b: 0 };
  private inset: Insets = { l: 0, r: 0, b: 0 };
  private insetFrom: { at: number; inset: Insets } | null = null;
  /** Display-list items by the id they belong to, for drawing what is pointed at. */
  private byRef = new Map<string, number[]>();
  private shapes = new Map<number, Path2D>();
  private laneAt = new Map<string, Folio['lanes'][number]>();
  /** Optional layers switched on, and a generation counter so tiles from an older state are ignored. */
  private layers = new Set<string>();
  private gen = 0;
  /** Tiles from before the last layer switch, shown until their replacements arrive. */
  private stale = new Map<string, CachedTile>();
  /** Height of the frozen header last drawn (region names, plus lane names when zoomed in). */
  private hudH = 0;
  /** The lane-name row: its height now, the height it is going to, and where its easing began. */
  private headAt = 0;
  private headTo = -1;
  private headFrom: { at: number; from: number } | null = null;
  /** A stretch of years marked across the whole chart (your lifetime). */
  private band: { from: number; to: number; label: string } | null = null;
  /** The year a page is about ("meanwhile"): held by a line across the chart while the page is open. */
  private pinned: number | null = null;
  /** The age that is marked: its stretch of the sheet, with everything before and after it stepping back. */
  private age: Age | null = null;

  /** Called when the user picks something on the chart (or empty paper: null). */
  onPick: (ref: string | null) => void = () => {};
  /** Called with the year when the year ruler is clicked. */
  onRulerClick: (year: number) => void = () => {};
  /** Called (debounced by the caller) whenever the camera settles somewhere new. */
  onViewChange: (v: ViewState) => void = () => {};
  /** Called every frame drawn: the year (and height) under the cursor, or at the centre, and what is hovered / selected. */
  onFocus: (year: number, y: number, hover: string | null, selected: string | null, pointing: boolean) => void = () => {};
  /** Called when the pointer comes to rest on something, or leaves it: what, where, and how large its words are on screen. */
  onPoint: (ref: string | null, x: number, y: number, textPx: number | null) => void = () => {};
  /** Called as the chart gets ready: 0 to 1, where 1 is the first view drawn. */
  onProgress: (part: number) => void = () => {};
  /** Called when nothing can be drawn at all: the fonts or the drawing engine never arrived. */
  onFail: () => void = () => {};

  constructor(canvas: HTMLCanvasElement, dl: DisplayList, folio: Folio, inks: Map<string, LaneInk>, chartBytes: ArrayBuffer, status: HTMLElement) {
    this.canvas = canvas;
    this.dl = dl;
    this.folio = folio;
    this.inks = inks;
    this.status = status;
    this.picker = new Picker(dl);
    dl.items.forEach((it, i) => { if (it.ref) (this.byRef.get(it.ref) ?? this.byRef.set(it.ref, []).get(it.ref)!).push(i); });
    for (const l of folio.lanes) this.laneAt.set(l.id, l);
    this.ctx = canvas.getContext('2d', { alpha: false })!;
    this.resize();
    this.fit();
    this.makePaper();
    // Tiles take ~5–10 ms each, so four workers keep up; each holds its own copy of the chart and pictures.
    const n = Math.max(2, Math.min(4, (navigator.hardwareConcurrency || 4) - 1));
    // Fonts, like the chart, are downloaded once and copied to each worker.
    const fonts = Promise.all(FONT_FILES.map((f) => ask(`${import.meta.env.BASE_URL}${dl.fonts}${f.file}`).then((r) => r.arrayBuffer())));
    fonts.catch(() => this.onFail());
    // The same files give the side panel its native names, in every script the chart knows.
    void fonts.then((bufs) => {
      this.onProgress(0.5);
      FONT_FILES.forEach((f, i) => { if (f.family.startsWith('Noto')) void new FontFace(f.family, bufs[i]!.slice(0)).load().then((face) => document.fonts.add(face)).catch(() => {}); });
    });
    // The frame is lettered in the interface's own faces: draw it again once they are here.
    void Promise.all([`600 16px ${CAPS}`, `600 14px ${SERIF}`, `italic 600 14px ${SERIF}`].map((f) => document.fonts.load(f))).then(() => { this.dirty = true; });
    for (let i = 0; i < n; i++) {
      const w = new Worker(new URL('./tile-worker.ts', import.meta.url), { type: 'module' });
      const slot: Slot = { w, busy: false, ready: false };
      w.onmessage = (e: MessageEvent<FromWorker>) => this.onWorker(slot, e.data);
      void fonts.then((bufs) => {
        const chart = chartBytes.slice(0);
        const copies = bufs.map((b) => b.slice(0));
        w.postMessage({ type: 'init', chart, fonts: copies } satisfies ToWorker, [chart, ...copies]);
      });
      this.workers.push(slot);
    }
    this.bindInput();
    const onResize = () => {
      // Keep the same world point centred at the same absolute scale.
      const keep = this.userMoved ? { cx: this.x0 + this.cssW / 2 / this.s, cy: this.y0 + this.cssH / 2 / this.s } : null;
      this.resize();
      if (keep) {
        this.x0 = keep.cx - this.cssW / 2 / this.s;
        this.y0 = keep.cy - this.cssH / 2 / this.s;
        this.clamp();
      } else this.fit();
      this.dirty = true;
    };
    window.addEventListener('resize', onResize);
    new ResizeObserver(onResize).observe(canvas);
    const loop = () => { this.tick(); requestAnimationFrame(loop); };
    requestAnimationFrame(loop);
  }

  // ------------------------------------------------------------------ camera
  /**
   * Window size changes also change the "fit" reference scale that zoom factors are measured against.
   * Fit means *cover*: the paper fills the screen and is the furthest you can zoom out (decision 28).
   */
  private resize() {
    this.cssW = Math.max(1, this.canvas.clientWidth);
    this.cssH = Math.max(1, this.canvas.clientHeight);
    this.canvas.width = Math.round(this.cssW * this.dpr);
    this.canvas.height = Math.round(this.cssH * this.dpr);
    // Narrow, in the compact lettering: the years need no more, and the chart gets the rest.
    this.rulerW = this.cssW < 720 ? 56 : 64;
    document.documentElement.style.setProperty('--ruler', `${this.rulerW}px`);
    this.fitScale = Math.max(1e-4, Math.max((this.cssW - this.rulerW) / this.dl.width, (this.cssH - HEADER_H) / this.dl.height));
  }

  /** The opening view: the paper filling the screen, from the top of time. */
  fit() {
    this.s = this.fitScale;
    this.x0 = -(this.rulerW + this.inset.l) / this.s;
    this.y0 = -HEADER_H / this.s;
    this.clamp();
    this.dirty = true;
  }

  zoomBy(factor: number) {
    if (!factor) { this.overview(); return; }
    const { x, y } = this.middle;
    this.animateZoom(x, y, factor);
  }

  /** Bounds of the exposed paper, in chart coordinates. */
  get bounds() {
    return {
      left: this.x0 + (this.rulerW + this.inset.l) / this.s,
      right: this.x0 + (this.cssW - this.inset.r) / this.s,
      top: this.y0 + this.hudH / this.s,
      bottom: this.y0 + (this.cssH - this.inset.b) / this.s,
    };
  }

  /** Compose the first view relative to the actual lanes and scale of this sheet. */
  openAt(x: number, y: number, scale: number, travel = false) {
    const v = { cx: x - this.rulerW / (2 * scale), cy: y - (HEADER_H - this.insetGoal.b) / (2 * scale), z: scale / this.fitScale };
    if (travel) this.glideTo(v); else this.setView(v);
  }

  /** Travel to a saved view (going back, going home), as a flight; at once for a reader who asks for less motion. */
  glideTo(v: ViewState) {
    const at = { x: this.cssW / 2, y: this.cssH / 2 };
    this.velocity = { x: 0, y: 0 };
    this.glide({ s: this.s, cx: this.x0 + at.x / this.s, cy: this.y0 + at.y / this.s }, { s: Math.min(MAX_SCALE, Math.max(this.fitScale, v.z * this.fitScale)), cx: v.cx, cy: v.cy }, at);
  }

  /** All of time, from where you are: out to the smallest scale, keeping the longitude, as a flight. */
  overview() {
    const at = this.middle;
    this.velocity = { x: 0, y: 0 };
    this.glide({ s: this.s, cx: this.x0 + at.x / this.s, cy: this.y0 + at.y / this.s }, { s: this.fitScale, cx: this.x0 + at.x / this.s, cy: this.dl.height / 2 }, at);
  }

  /** Keep a chosen thing in sight when a sheet opens over the chart: slide just far enough, at the same scale. */
  reveal(box: [number, number, number, number]) {
    const g = this.insetGoal, left = this.rulerW + g.l + 24, right = this.cssW - g.r - FRAME_OUT - 24;
    const a = (box[0] - this.x0) * this.s, b = (box[0] + box[2] - this.x0) * this.s;
    if (right - left < 80 || (a >= left && b <= right)) return;
    const dx = b - a > right - left ? (a + b - left - right) / 2 : b > right ? b - right : a - left;
    const at = { x: this.cssW / 2, y: this.cssH / 2 }, from = { s: this.s, cx: this.x0 + at.x / this.s, cy: this.y0 + at.y / this.s };
    this.glide(from, { ...from, cx: from.cx + dx / this.s }, at);
  }

  /** Scrub vertically without changing longitude or magnification. */
  seek(y: number) {
    this.settle();
    this.stopFlight();
    this.velocity = { x: 0, y: 0 };
    this.y0 = y - this.middle.y / this.s;
    this.moved();
  }

  /** Keep the camera on the paper: never smaller than the screen, never past its edges. */
  private clamp() {
    this.s = Math.min(MAX_SCALE, Math.max(this.fitScale, this.s));
    [this.x0, this.y0] = this.within(this.s, this.x0, this.y0, this.inset);
  }

  /** The nearest place to a camera's corner where no bare table shows beside the paper. Only a sheet that covers a
   *  whole side lets the paper be pulled out from under it. */
  private within(s: number, x0: number, y0: number, inset: Insets): [number, number] {
    const fitAxis = (v: number, lead: number, screen: number, size: number) => {
      const lo = -lead / s, hi = size - screen / s;
      return hi < lo ? (lo + hi) / 2 : Math.min(hi, Math.max(lo, v));
    };
    return [fitAxis(x0, this.rulerW + inset.l, this.cssW - inset.r, this.dl.width), fitAxis(y0, HEADER_H, this.cssH - inset.b, this.dl.height)];
  }

  /** The middle of the chart that isn't covered by a sheet, in screen pixels. */
  private get middle(): { x: number; y: number } {
    return { x: (this.rulerW + this.inset.l + this.cssW - this.inset.r) / 2, y: (HEADER_H + this.cssH - this.inset.b) / 2 };
  }

  /** The year at a height on screen. */
  yearAt(py: number): number {
    return yToYear(this.dl, this.y0 + py / this.s);
  }

  refreshFocus() { this.dirty = true; }

  /** The year at the middle of the screen. */
  get centerYear(): number {
    return Math.max(this.dl.time.year0, Math.min(this.dl.time.year1, Math.round(this.yearAt(this.middle.y))));
  }

  /** Corners that fill the left side between them: flights land beside them, though the paper still runs under them. */
  aimLeft = 0;

  /** Sheets have opened or closed: slide the safe area along with them. */
  setInsets(goal: Insets) {
    const g = this.insetGoal;
    if (g.l === goal.l && g.r === goal.r && g.b === goal.b) return;
    this.insetFrom = calm() ? null : { at: performance.now(), inset: { ...this.inset } };
    this.insetGoal = goal;
    if (!this.insetFrom) this.inset = { ...goal };
    this.dirty = true;
  }

  /** A jump lands before the sheets have finished sliding in or out: count them as there already. */
  private settle() {
    if (this.insetFrom) { this.inset = { ...this.insetGoal }; this.insetFrom = null; }
  }

  get view(): ViewState {
    return { cx: this.x0 + this.cssW / 2 / this.s, cy: this.y0 + this.cssH / 2 / this.s, z: this.s / this.fitScale };
  }

  setView(v: ViewState) {
    this.stopFlight();
    this.velocity = { x: 0, y: 0 };
    this.settle();
    this.s = Math.min(MAX_SCALE, Math.max(this.fitScale, v.z * this.fitScale));
    this.x0 = v.cx - this.cssW / 2 / this.s;
    this.y0 = v.cy - this.cssH / 2 / this.s;
    this.clamp();
    this.userMoved = true;
    this.dirty = true;
  }

  private moved() {
    this.clamp();
    this.userMoved = true;
    this.dirty = true;
    this.onViewChange(this.view);
  }

  private zoomAt(px: number, py: number, factor: number) {
    const s = Math.min(MAX_SCALE, Math.max(this.fitScale, this.s * factor));
    const wx = this.x0 + px / this.s;
    const wy = this.y0 + py / this.s;
    this.s = s;
    this.x0 = wx - px / s;
    this.y0 = wy - py / s;
    this.moved();
  }

  private panBy(dx: number, dy: number) {
    this.x0 -= dx / this.s;
    this.y0 -= dy / this.s;
    this.moved();
  }

  /** Smoothly fly (or, with `instant`, jump) so that the world box [x, y, w, h] fills a comfortable part of the open chart. */
  flyTo(box: [number, number, number, number], opts: { maxZ?: number; instant?: boolean } = {}) {
    // Aim for the part of the chart the sheets leave open, where they will be when the flight lands.
    const g = this.insetGoal, left = this.rulerW + Math.max(g.l, this.aimLeft), right = this.cssW - g.r, bottom = this.cssH - g.b;
    const usableW = Math.max(120, right - left - 80), usableH = Math.max(120, bottom - HEADER_H - LANE_HEADER_H - 60);
    let s = Math.min(usableW / Math.max(box[2], 1), usableH / Math.max(box[3], 1));
    s = Math.min(MAX_SCALE, (opts.maxZ ?? 40) * this.fitScale, Math.max(this.fitScale, s));
    const at = { x: (left + right) / 2, y: (HEADER_H + LANE_HEADER_H / 2 + bottom) / 2 };
    const target = { s, cx: box[0] + box[2] / 2, cy: box[1] + box[3] / 2 };
    this.glide({ s: this.s, cx: this.x0 + at.x / this.s, cy: this.y0 + at.y / this.s }, target, at, opts.instant);
  }

  private stopFlight() {
    if (this.flight) cancelAnimationFrame(this.flight);
    if (this.zooming) cancelAnimationFrame(this.zooming);
    this.flight = this.zooming = null;
  }

  /** Travel from one camera to another, both given as the world point under the screen point `at`. */
  private glide(from: { s: number; cx: number; cy: number }, target: { s: number; cx: number; cy: number }, at: { x: number; y: number }, instant = false) {
    // Aim only for where the camera can stand, or it would jerk back on landing.
    const [tx, ty] = this.within(target.s, target.cx - at.x / target.s, target.cy - at.y / target.s, this.insetGoal);
    target = { s: target.s, cx: tx + at.x / target.s, cy: ty + at.y / target.s };
    // Zoom out a little mid-flight when travelling far, like a map.
    const dist = Math.hypot(target.cx - from.cx, target.cy - from.cy);
    const peak = Math.min(from.s, target.s, (Math.min(this.cssW, this.cssH) * 0.9) / Math.max(dist, 1));
    const start = performance.now();
    const dur = Math.min(1400, 450 + Math.sqrt(dist * from.s) * 18);
    this.stopFlight();
    const step = (now: number) => {
      const t = Math.min(1, (now - start) / dur);
      const e = t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
      const logS = Math.log(from.s) * (1 - e) + Math.log(target.s) * e;
      const dip = Math.sin(Math.PI * e) * Math.max(0, Math.log(Math.min(from.s, target.s)) - Math.log(peak));
      this.s = Math.exp(logS - dip);
      this.x0 = from.cx + (target.cx - from.cx) * e - at.x / this.s;
      this.y0 = from.cy + (target.cy - from.cy) * e - at.y / this.s;
      this.dirty = true;
      if (t < 1) this.flight = requestAnimationFrame(step);
      else { this.flight = null; this.moved(); }
    };
    if (instant || calm()) {
      this.settle();
      step(Infinity);
    } else this.flight = requestAnimationFrame(step);
  }

  /** The scale in CSS pixels per chart unit. */
  get scale(): number { return this.s; }

  /** Something named in a page or a list, marked on the chart while the pointer rests on its name. */
  private indicated: string | null = null;
  indicate(ref: string | null) {
    if (ref === this.indicated) return;
    this.indicated = ref;
    this.dirty = true;
  }

  /** Whether the strip gives the middle's year: then the middle is marked on the ruler. */
  private center = true;
  markCenter(on: boolean) {
    if (on === this.center) return;
    this.center = on;
    this.dirty = true;
  }

  /** Hold a year with a line across the chart (null lets it go). Travel sideways along it to see one moment everywhere. */
  setPinned(year: number | null) {
    if (year === this.pinned) return;
    this.pinned = year;
    this.dirty = true;
  }

  setBand(band: { from: number; to: number; label: string } | null) {
    this.band = band;
    this.dirty = true;
  }

  setAge(age: Age | null) {
    this.age = age;
    this.dirty = true;
  }

  /** Is a good part of a stretch of the sheet on screen? */
  shows(top: number, bottom: number): boolean {
    const a = this.y0 + HEADER_H / this.s, b = this.y0 + (this.cssH - this.insetGoal.b) / this.s;
    return Math.min(b, bottom) - Math.max(a, top) >= 0.4 * Math.min(b - a, bottom - top);
  }

  /** Bring a point to the middle of the open chart without zooming. */
  slideTo(cx: number, cy: number) {
    const g = this.insetGoal, at = { x: (this.rulerW + g.l + this.cssW - g.r) / 2, y: (HEADER_H + this.cssH - g.b) / 2 };
    this.glide({ s: this.s, cx: this.x0 + at.x / this.s, cy: this.y0 + at.y / this.s }, { s: this.s, cx, cy }, at);
  }

  setLayers(layers: Iterable<string>) {
    this.layers = new Set(layers);
    this.picker.layers = this.layers;
    this.gen++;
    for (const t of this.stale.values()) t.bitmap.close();
    // Re-key current tiles without their generation so drawTile can still find them.
    this.stale = new Map([...this.cache].map(([id, t]) => [id.slice(id.indexOf('/') + 1), t]));
    this.cache.clear();
    this.inflight.clear();
    this.queue = [];
    this.dirty = true;
  }

  /** The lens switched on, if any. */
  private get lens(): string | null {
    for (const l of this.layers) if (l.startsWith('lens:')) return l.slice(5);
    return null;
  }

  select(ref: string | null) {
    this.selected = ref;
    this.dirty = true;
  }

  // ------------------------------------------------------------------ input
  private toWorld(px: number, py: number) {
    return { x: this.x0 + px / this.s, y: this.y0 + py / this.s };
  }

  private bindInput() {
    const c = this.canvas;
    // Safari on a Mac sends a trackpad pinch as gesture events, not as a wheel with the control key; while one lasts,
    // any wheel it also sends is ignored, so the pinch is never counted twice.
    let gesture: number | null = null;
    type Pinch = Event & { scale: number; clientX: number; clientY: number };
    c.addEventListener('gesturestart', (e) => { e.preventDefault(); this.stopFlight(); gesture = 1; });
    c.addEventListener('gesturechange', (e) => {
      e.preventDefault();
      const g = e as Pinch, r = c.getBoundingClientRect();
      if (gesture && g.scale > 0) this.zoomAt(g.clientX - r.left, g.clientY - r.top, g.scale / gesture);
      gesture = g.scale;
    });
    c.addEventListener('gestureend', (e) => { e.preventDefault(); gesture = null; });
    c.addEventListener('wheel', (e) => {
      e.preventDefault();
      if (gesture && e.ctrlKey) return;
      this.stopFlight();
      const r = c.getBoundingClientRect();
      const px = e.clientX - r.left, py = e.clientY - r.top;
      const lines = e.deltaMode === 1 ? 33 : 1;
      if (e.ctrlKey) {
        this.zoomAt(px, py, Math.exp(-e.deltaY * lines * 0.012)); // trackpad pinch
      } else if (e.deltaMode === 0 && (Math.abs(e.deltaX) > 0.5 || Math.abs(e.deltaY) < 40)) {
        this.panBy(-e.deltaX, -e.deltaY); // trackpad two-finger scroll
      } else {
        this.zoomAt(px, py, Math.exp(-e.deltaY * lines * 0.0025)); // mouse wheel
      }
    }, { passive: false });

    let drag: { x: number; y: number; t: number; sx: number; sy: number } | null = null;
    // Touchscreens send two pointer streams for a pinch. Route them through the same
    // point-anchored zoom as the trackpad and suppress the tap when either finger lifts.
    const fingers = new Map<number, PointerEvent>();
    c.addEventListener('pointerdown', (e) => {
      this.stopFlight();
      this.point(null);
      c.setPointerCapture(e.pointerId);
      if (e.pointerType === 'touch') fingers.set(e.pointerId, e);
      drag = { x: e.clientX, y: e.clientY, t: performance.now(), sx: e.clientX, sy: e.clientY };
      this.velocity = { x: 0, y: 0 };
      c.classList.add('dragging');
    });
    c.addEventListener('pointermove', (e) => {
      const r = c.getBoundingClientRect();
      const px = e.clientX - r.left, py = e.clientY - r.top;
      if (fingers.has(e.pointerId)) {
        const last = fingers.get(e.pointerId)!;
        fingers.set(e.pointerId, e);
        if (fingers.size > 1) {
          const other = [...fingers.values()].find(p => p.pointerId !== e.pointerId)!;
          const span = (p: PointerEvent) => Math.hypot(other.clientX - p.clientX, other.clientY - p.clientY);
          if (span(last) > 0 && span(e) > 0) this.zoomAt(other.clientX - r.left, other.clientY - r.top, span(e) / span(last));
          return;
        }
      }
      // A finger has no hover: it would leave its line and highlight behind.
      this.cursor = e.pointerType === 'touch' ? null : { x: px, y: py };
      this.dirty = true;
      if (!drag) {
        const w = this.toWorld(px, py);
        const onRuler = px <= this.rulerW && py > this.hudH;
        const hit = !onRuler && py > this.hudH && e.pointerType !== 'touch' ? this.picker.pick(w.x, w.y, this.s) : null;
        const ref = hit?.ref ?? null;
        if (ref !== this.hover) this.hover = ref;
        c.style.cursor = ref || onRuler ? 'pointer' : '';
        this.point(ref, px, py, hit?.item.k === 'text' ? hit.item.size * this.s : null);
        return;
      }
      const now = performance.now();
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      const dt = Math.max(1, now - drag.t);
      this.velocity = { x: 0.8 * (dx / dt) + 0.2 * this.velocity.x, y: 0.8 * (dy / dt) + 0.2 * this.velocity.y };
      this.panBy(dx, dy);
      drag = { ...drag, x: e.clientX, y: e.clientY, t: now };
    });
    const end = (e: PointerEvent) => {
      if (fingers.size > 1) drag = null;
      fingers.delete(e.pointerId);
      if (drag) {
        const still = Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) < 4;
        if (performance.now() - drag.t > 80 || still || calm()) this.velocity = { x: 0, y: 0 };
        if (still && e.type === 'pointerup') {
          const r = c.getBoundingClientRect();
          const px = e.clientX - r.left, py = e.clientY - r.top;
          const w = this.toWorld(px, py);
          if (px <= this.rulerW && py > this.hudH) this.onRulerClick(Math.round(yToYear(this.dl, w.y)));
          else {
            const hit = px > this.rulerW && py > this.hudH ? this.picker.pick(w.x, w.y, this.s) : null;
            this.onPick(hit?.ref ?? null);
          }
        }
      }
      drag = null;
      c.classList.remove('dragging');
    };
    c.addEventListener('pointerup', end);
    c.addEventListener('pointercancel', end);
    c.addEventListener('pointerleave', (e) => {
      // Moving onto the map of that moment keeps the moment: the year must not jump away from under the pointer.
      this.held = (e.relatedTarget as HTMLElement | null)?.closest?.('#moment') && this.cursor ? this.cursor.y : null;
      this.cursor = null;
      this.hover = null;
      this.point(null);
      this.dirty = true;
    });
    c.addEventListener('dblclick', (e) => {
      const r = c.getBoundingClientRect();
      this.animateZoom(e.clientX - r.left, e.clientY - r.top, e.shiftKey ? 0.5 : 2);
    });
    window.addEventListener('keydown', (e) => {
      const at = e.target as HTMLElement;
      if (at?.closest?.('dialog') || e.defaultPrevented || c.closest('[inert]') || at?.closest?.('input, textarea')) return;
      // Inside a page, a list or the strip, the arrow keys are the reader's: they scroll or move there, not the chart.
      if (e.key.startsWith('Arrow') && at?.closest?.('.sheet')) return;
      const step = 120;
      if (e.key === '0') this.zoomBy(0);
      else if (e.key === '+' || e.key === '=') this.zoomBy(2);
      else if (e.key === '-') this.zoomBy(0.5);
      else if (e.key === 'ArrowLeft') this.panBy(step, 0);
      else if (e.key === 'ArrowRight') this.panBy(-step, 0);
      else if (e.key === 'ArrowUp') this.panBy(0, step);
      else if (e.key === 'ArrowDown') this.panBy(0, -step);
      else if (e.key === 'd' || e.key === 'D') { this.showStats = !this.showStats; this.status.hidden = !this.showStats; this.dirty = true; }
      else if (e.key === 'Escape') this.onPick(null);
    });
  }

  private pointed: string | null = null;
  private point(ref: string | null, x = 0, y = 0, textPx: number | null = null) {
    if (!ref && !this.pointed) return;
    this.pointed = ref;
    this.onPoint(ref, x, y, textPx);
  }

  private animateZoom(px: number, py: number, factor: number) {
    this.stopFlight();
    this.velocity = { x: 0, y: 0 };
    if (calm()) { this.zoomAt(px, py, factor); return; }
    const start = performance.now();
    let applied = 1;
    const step = (now: number) => {
      const t = Math.min(1, (now - start) / 260);
      const eased = 1 - (1 - t) ** 3;
      const target = factor ** eased;
      this.zoomAt(px, py, target / applied);
      applied = target;
      this.zooming = t < 1 ? requestAnimationFrame(step) : null;
    };
    this.zooming = requestAnimationFrame(step);
  }

  // ------------------------------------------------------------------ tiles
  /** Pyramid level for the current scale: tiles are rendered at 2^k CSS px per unit, never blurrier than now. */
  private levelFor(s: number) {
    return Math.max(-9, Math.min(Math.ceil(Math.log2(MAX_SCALE)), Math.ceil(Math.log2(s) - 1e-9)));
  }

  private visibleTiles(k: number) {
    const tw = TILE / 2 ** k;
    const i0 = Math.floor(this.x0 / tw), i1 = Math.floor((this.x0 + this.cssW / this.s) / tw);
    const j0 = Math.floor(this.y0 / tw), j1 = Math.floor((this.y0 + this.cssH / this.s) / tw);
    const out: { i: number; j: number }[] = [];
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      if ((i + 1) * tw < 0 || i * tw > this.dl.width || (j + 1) * tw < 0 || j * tw > this.dl.height) continue;
      out.push({ i, j });
    }
    return out;
  }

  private request(k: number, tiles: { i: number; j: number }[]) {
    const cx = this.x0 + this.cssW / this.s / 2, cy = this.y0 + this.cssH / this.s / 2;
    const tw = TILE / 2 ** k;
    this.queue = tiles
      .map(({ i, j }) => ({ id: `${this.gen}/${k}/${i}/${j}`, k, i, j, pri: Math.hypot((i + 0.5) * tw - cx, (j + 0.5) * tw - cy) }))
      .filter((t) => !this.cache.has(t.id) && !this.inflight.has(t.id))
      .sort((a, b) => a.pri - b.pri);
    this.pump();
  }

  // The comparison borrows idle tile workers. Its two strips have no camera, cache or picking state.
  private excerpts = new Map<HTMLCanvasElement, () => void>();
  private latestExcerpt = new WeakMap<HTMLCanvasElement, () => void>();
  excerpt(canvas: HTMLCanvasElement, x: number, y: number, zoom: number, done?: () => void) {
    const w = Math.round(canvas.clientWidth * this.dpr), h = Math.round(canvas.clientHeight * this.dpr);
    const s = zoom * this.dpr;
    const submit = () => {
      const slot = this.workers.find((worker) => worker.ready && !worker.busy);
      if (!slot) return;
      this.excerpts.delete(canvas);
      if (!canvas.isConnected || !w || !h) return;
      slot.busy = true;
      slot.excerpt = (bitmap) => {
        if (this.latestExcerpt.get(canvas) !== submit) { bitmap?.close(); return; }
        if (!bitmap) { canvas.classList.add('unavailable'); canvas.setAttribute('aria-label', 'Chart unavailable'); return; }
        if (canvas.isConnected) {
          canvas.width = w;
          canvas.height = h;
          canvas.getContext('2d')!.drawImage(bitmap, 0, 0);
          canvas.classList.add('printed');
          done?.();
        }
        bitmap.close();
      };
      slot.w.postMessage({ type: 'tile', id: 'excerpt', x0: x - w / s / 2, y0: y, s, zoom, w, h, layers: ['atmosphere'] } satisfies ToWorker);
    };
    this.latestExcerpt.set(canvas, submit);
    this.excerpts.set(canvas, submit);
    this.pump();
  }

  private pump() {
    for (const submit of this.excerpts.values()) submit();
    for (const slot of this.workers) {
      if (!slot.ready || slot.busy) continue;
      const job = this.queue.shift();
      if (!job) return;
      const sDev = 2 ** job.k * this.dpr;
      const tw = TILE / 2 ** job.k;
      const size = Math.round(TILE * this.dpr);
      slot.busy = true;
      this.inflight.add(job.id);
      slot.w.postMessage({ type: 'tile', id: job.id, x0: job.i * tw, y0: job.j * tw, s: sDev, zoom: 2 ** job.k, w: size, h: size, layers: [...this.layers] } satisfies ToWorker);
    }
  }

  private onWorker(slot: Slot, msg: FromWorker) {
    if (msg.type === 'ready') { slot.ready = true; this.onProgress(0.75); this.dirty = true; this.pump(); return; }
    if (slot.excerpt) {
      slot.excerpt(msg.type === 'tile' ? msg.bitmap : undefined);
      slot.excerpt = undefined;
      slot.busy = false;
      this.pump();
      return;
    }
    if (msg.type === 'error') {
      console.error('tile worker:', msg.message);
      slot.busy = false;
      slot.failed = !slot.ready; // it never got going
      if (this.workers.every((w) => w.failed)) this.onFail();
      return;
    }
    slot.busy = false;
    this.inflight.delete(msg.id);
    if (!msg.id.startsWith(`${this.gen}/`)) { msg.bitmap.close(); this.pump(); return; }
    this.cache.set(msg.id, { bitmap: msg.bitmap, used: this.frame });
    this.renderMs.push(msg.ms);
    if (this.renderMs.length > 200) this.renderMs.shift();
    this.evict();
    this.dirty = true;
    this.pump();
    if (!this.opened && !this.inflight.size && !this.queue.length) { this.opened = true; this.onProgress(1); }
  }
  private opened = false;

  private evict() {
    if (this.cache.size <= MAX_TILES) return;
    const entries = [...this.cache.entries()].sort((a, b) => a[1].used - b[1].used);
    for (const [id, t] of entries.slice(0, this.cache.size - MAX_TILES)) {
      t.bitmap.close();
      this.cache.delete(id);
    }
  }

  // ------------------------------------------------------------------ drawing
  private makePaper() {
    const px = paperPixels();
    const toCanvas = ({ size, data }: { size: number; data: Uint8Array }) => {
      const c = document.createElement('canvas');
      c.width = c.height = size;
      c.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(data), size, size), 0, 0);
      return c;
    };
    const grain = toCanvas(px.grain);
    this.patterns = {
      mottle: this.ctx.createPattern(toCanvas(px.mottle), 'repeat')!,
      grain: this.ctx.createPattern(grain, 'repeat')!,
    };
    // The margins around the canvas (masthead, overview, year strip) wear the same grain, one texel to a device pixel.
    const rootStyle = document.documentElement.style;
    rootStyle.setProperty('--grain', `url(${grain.toDataURL()})`);
    rootStyle.setProperty('--grain-size', `${px.grain.size / this.dpr}px`);
  }

  private tick() {
    this.frame++;
    if (Math.abs(this.velocity.x) + Math.abs(this.velocity.y) > 0.02 && !this.canvas.classList.contains('dragging')) {
      this.panBy(this.velocity.x * 16, this.velocity.y * 16);
      this.velocity.x *= 0.92;
      this.velocity.y *= 0.92;
    }
    if (this.insetFrom) {
      const t = Math.min(1, (performance.now() - this.insetFrom.at) / 280), e = 1 - (1 - t) ** 3, a = this.insetFrom.inset, g = this.insetGoal;
      this.inset = { l: a.l + (g.l - a.l) * e, r: a.r + (g.r - a.r) * e, b: a.b + (g.b - a.b) * e };
      if (t === 1) this.insetFrom = null;
      this.dirty = true;
    }
    if (!this.dirty) return;
    this.dirty = false;
    if (!this.flight) this.clamp();
    this.draw();
  }

  private draw() {
    const { ctx, dpr } = this;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.globalAlpha = 1;
    ctx.fillStyle = PAPER;
    ctx.fillRect(0, 0, this.cssW, this.cssH);

    const k = this.levelFor(this.s);
    const tiles = this.visibleTiles(k);
    this.request(k, tiles);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    for (const { i, j } of tiles) this.drawTile(k, i, j);

    this.drawPaperTexture();
    this.drawAge();
    this.drawBand();
    if (this.selected) this.drawPointed(this.selected, RED);
    if (this.hover && this.hover !== this.selected) this.drawPointed(this.hover, INK);
    if (this.indicated && this.indicated !== this.selected && this.indicated !== this.hover) this.drawPointed(this.indicated, INK);
    this.drawFrame();
    if (this.indicated) this.drawBeyond(this.indicated);
    if (this.showStats) this.drawStats(k);
    const pointerY = this.held ?? (this.cursor && this.cursor.y > this.hudH ? this.cursor.y : null);
    const focusY = pointerY ?? this.middle.y;
    const wy = this.y0 + focusY / this.s;
    const year = Math.min(this.dl.time.year1, Math.max(this.dl.time.year0, yToYear(this.dl, wy)));
    this.onFocus(year, wy, this.hover, this.selected, pointerY !== null);
  }

  /** Draw tile (k,i,j), or the best coarser ancestor's matching region while it renders. */
  private drawTile(k: number, i: number, j: number) {
    const tw = TILE / 2 ** k;
    const sx = (i * tw - this.x0) * this.s, sy = (j * tw - this.y0) * this.s;
    const ex = ((i + 1) * tw - this.x0) * this.s, ey = ((j + 1) * tw - this.y0) * this.s;
    const x = Math.floor(sx), y = Math.floor(sy), w = Math.ceil(ex) - x, h = Math.ceil(ey) - y;
    const own = this.cache.get(`${this.gen}/${k}/${i}/${j}`);
    if (own) {
      own.used = this.frame;
      this.ctx.drawImage(own.bitmap, x, y, w, h);
      return;
    }
    const old = this.stale.get(`${k}/${i}/${j}`);
    if (old) {
      this.ctx.drawImage(old.bitmap, x, y, w, h);
      return;
    }
    for (let up = 1; up <= 6; up++) {
      const f = 2 ** up;
      const pi = Math.floor(i / f), pj = Math.floor(j / f);
      const parent = this.cache.get(`${this.gen}/${k - up}/${pi}/${pj}`);
      if (!parent) continue;
      parent.used = this.frame;
      const src = parent.bitmap.width / f;
      this.ctx.drawImage(parent.bitmap, (i - pi * f) * src, (j - pj * f) * src, src, src, x, y, w, h);
      return;
    }
  }

  private drawPaperTexture() {
    if (!this.patterns) return;
    const { ctx } = this;
    for (const octave of MOTTLE_OCTAVES) {
      const opacity = mottleOpacity(octave, this.s);
      if (opacity < 0.01) continue;
      const k = octave[0] * this.s;
      this.patterns.mottle.setTransform(new DOMMatrix().translate(-this.x0 * this.s, -this.y0 * this.s).scale(k, k));
      ctx.globalAlpha = opacity;
      ctx.fillStyle = this.patterns.mottle;
      ctx.fillRect(0, 0, this.cssW, this.cssH);
    }
    this.patterns.grain.setTransform(new DOMMatrix().scale(1 / this.dpr, 1 / this.dpr));
    ctx.globalAlpha = 1;
    ctx.fillStyle = this.patterns.grain;
    ctx.fillRect(0, 0, this.cssW, this.cssH);
  }

  private shape(i: number): Path2D {
    let p = this.shapes.get(i);
    if (!p) this.shapes.set(i, (p = new Path2D((this.dl.items[i] as Extract<Item, { k: 'path' }>).d)));
    return p;
  }

  /**
   * Mark what is pointed at, or picked, by its own shape: a lane gets an edge of ink, and swells when it is too thin to
   * show one; words are underlined; a picture gets a frame; an event also gets its ring on the lane at its date.
   */
  private drawPointed(ref: string, color: string) {
    const { ctx, s } = this;
    const entry = this.folio.entries[ref], lens = this.lens;
    ctx.save();
    ctx.translate(-this.x0 * s, -this.y0 * s);
    ctx.scale(s, s);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    const ink = entry?.kind === 'lane' ? this.inks.get(ref) : undefined;
    if (ink) {
      const it = this.dl.items[ink.item] as Extract<Item, { k: 'path' }>, b = it.b!, w = (b[2] - b[0]) * s;
      if (it.fill) {
        const p = this.shape(ink.item), thin = w < 16, grow = thin ? Math.max(1.6, (7 - w) / 2) : 0;
        // The edge stands just outside the lane, so its name and colour stay whole.
        ctx.save();
        const outside = new Path2D();
        outside.rect(b[0] - 60 / s, b[1] - 60 / s, b[2] - b[0] + 120 / s, b[3] - b[1] + 120 / s);
        outside.addPath(p);
        ctx.clip(outside, 'evenodd');
        for (const [stroke, reach] of [[color, 4.1], [PAPER, 1.6]] as const) {
          ctx.strokeStyle = stroke;
          ctx.lineWidth = (2 * (grow + reach)) / s;
          ctx.stroke(p);
        }
        ctx.restore();
        if (thin) {
          // Too slim to carry an edge: the lane itself is drawn again, a little stouter, in its own colours.
          const steps = lens ? ink.tints[lens] : undefined;
          for (const [from, c] of steps?.length ? steps : [[-Infinity, inkAt(ink, lens)] as [number, string]]) {
            ctx.save();
            if (from > b[1]) { ctx.beginPath(); ctx.rect(b[0] - 1e4, from, b[2] - b[0] + 2e4, 1e6); ctx.clip(); }
            ctx.fillStyle = ctx.strokeStyle = this.alone(c);
            ctx.lineWidth = (2 * grow) / s;
            ctx.stroke(p);
            ctx.fill(p);
            ctx.restore();
          }
        }
      } else {
        // A people is a line of dots: a long ring around them.
        const half = Math.max(5 / s, (it.hair ? 0 : (it.sw ?? 0) / 2) + 4 / s), cx = (b[0] + b[2]) / 2;
        ctx.strokeStyle = color;
        ctx.lineWidth = 1.9 / s;
        ctx.beginPath();
        ctx.roundRect(cx - half, b[1], half * 2, b[3] - b[1], half);
        ctx.stroke();
      }
    } else {
      const lane = entry && this.laneAt.get(entry.laneId);
      const framed = !!entry?.image;
      for (const i of this.byRef.get(ref) ?? []) {
        const it = this.dl.items[i]!;
        if ((it.layer && !this.layers.has(it.layer)) || fadeAt(it.fade, s) < 0.3) continue;
        if (it.k === 'text') {
          const px = it.size * s;
          // A picture is framed; its words are left in peace.
          if (px < 2.2 || framed) continue;
          ctx.fillStyle = color;
          const t = Math.max(1 / s, it.size * 0.06);
          ctx.save();
          if (it.rot === -90) { ctx.translate(it.x, it.y + it.w); ctx.rotate(-Math.PI / 2); } else ctx.translate(it.x, it.y);
          it.lines.forEach((lw, k) => ctx.fillRect(it.align === 'center' ? (it.w - lw) / 2 : it.align === 'right' ? it.w - lw : 0, k * it.lineH + it.lineH * 0.9, lw, t));
          ctx.restore();
        } else if (it.k === 'image') {
          const m = it.treatment === 'plate' ? Math.max(it.w, it.h) * 0.035 : 0;
          ctx.strokeStyle = color;
          ctx.lineWidth = 2.4 / s;
          ctx.strokeRect(it.x - m - 1.2 / s, it.y - m - 1.2 / s, it.w + 2 * m + 2.4 / s, it.h + 2 * m + 2.4 / s);
        } else if (it.k === 'rect' && it.dot) {
          this.ring(it.x, it.y, it.dot + 2, color);
        } else if (it.k === 'rect') {
          ctx.strokeStyle = color;
          ctx.lineWidth = 1.8 / s;
          ctx.beginPath();
          ctx.roundRect(it.x, it.y, it.w, it.h, it.r ?? 0);
          ctx.stroke();
        }
      }
      // Where it happened: a ring at the edge of its lane, at its date, where the line to its words begins.
      if (lane && entry.years && entry.kind === 'event') {
        const y = yearToY(this.dl, entry.years[0]), words = (this.byRef.get(ref) ?? []).map((i) => this.dl.items[i]!).find((it) => it.k === 'text');
        if (y >= lane.top - 200 && y <= lane.bottom + 200) this.ring(this.edgeOf(lane, y, words && words.k === 'text' && words.x + words.w / 2 < lane.cx ? -1 : 1), y, 5, color);
      }
    }
    ctx.restore();
  }

  /** While one colour of the lens is seen alone, every other steps back. */
  private alone(color: string): string {
    for (const l of this.layers) if (l.startsWith('only:')) return l.slice(5) === color ? color : stepBack(color);
    return color;
  }

  /** Where a lane's side runs at a height: half its width changes as it swells and thins. */
  private edgeOf(lane: Folio['lanes'][number], y: number, side: 1 | -1): number {
    const key = `${lane.id}|${Math.round(y)}|${side}`, known = this.edges.get(key);
    if (known !== undefined) return known;
    const ink = this.inks.get(lane.id), it = ink && this.dl.items[ink.item];
    let x = lane.cx;
    if (it?.k === 'path' && it.fill) {
      const { ctx } = this, p = this.shape(ink!.item), yy = Math.min(lane.bottom - 2, Math.max(lane.top + 2, y));
      let a = 0, b = (it.b![2] - it.b![0]) / 2 + 2;
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      for (let k = 0; k < 12; k++) { const m = (a + b) / 2; if (ctx.isPointInPath(p, lane.cx + side * m, yy)) a = m; else b = m; }
      ctx.restore();
      x = lane.cx + side * a;
    }
    this.edges.set(key, x);
    return x;
  }
  private edges = new Map<string, number>();

  /** A ring of a fixed size on screen, in world space. */
  private ring(x: number, y: number, r: number, color: string) {
    const { ctx, s } = this;
    ctx.beginPath();
    ctx.arc(x, y, r / s, 0, Math.PI * 2);
    ctx.fillStyle = PAPER;
    ctx.fill();
    ctx.strokeStyle = color;
    ctx.lineWidth = 2.4 / s;
    ctx.stroke();
  }

  /** An age: its years keep their strength on a wash of its colour, and all other years step back. */
  private drawAge() {
    if (!this.age) return;
    const { ctx } = this, { top, bottom, color, label } = this.age, R = this.rulerW, W = this.cssW - R;
    const a = Math.max(0, (top - this.y0) * this.s), b = Math.min(this.cssH, (bottom - this.y0) * this.s);
    ctx.fillStyle = 'rgba(239, 230, 210, 0.6)';
    ctx.fillRect(R, 0, W, Math.max(0, Math.min(a, this.cssH)));
    if (b < this.cssH) ctx.fillRect(R, Math.max(0, b), W, this.cssH - Math.max(0, b));
    if (b <= a) return;
    ctx.save();
    ctx.globalCompositeOperation = 'multiply';
    ctx.globalAlpha = 0.16;
    ctx.fillStyle = color;
    ctx.fillRect(R, a, W, b - a);
    ctx.restore();
    ctx.fillStyle = INK;
    for (const y of [(top - this.y0) * this.s, (bottom - this.y0) * this.s]) if (y > 0 && y < this.cssH) ctx.fillRect(R, y - 0.6, W, 1.2);
    // Its name stays at the top of what can be seen of it.
    const h = 25, y = Math.max(a + 9, this.hudH + 9);
    if (y + h < b) this.slip(label, y, h, INK);
  }

  /** A name on a slip of paper, at the side the chart is open. */
  private slip(label: string, y: number, h: number, ink: string) {
    const { ctx } = this;
    ctx.font = `italic 600 14.5px ${SERIF}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const w = ctx.measureText(label).width + 24, x = this.rulerW + Math.max(this.inset.l, 0) + 12;
    ctx.fillStyle = 'rgba(43, 36, 32, 0.13)';
    ctx.fillRect(x + 2.5, y + 2.5, w, h);
    ctx.fillStyle = '#F7F0E1';
    ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = ink;
    ctx.globalAlpha = 0.6;
    ctx.lineWidth = 0.8;
    ctx.strokeRect(x, y, w, h);
    ctx.globalAlpha = 1;
    ctx.fillStyle = ink;
    ctx.fillText(label, x + w / 2, y + h / 2 + 1);
  }

  private drawBand() {
    if (!this.band) return;
    const { ctx } = this, { from, to, label } = this.band;
    const a = (yearToY(this.dl, from) - this.y0) * this.s, b = Math.max(a + 2, (yearToY(this.dl, to) - this.y0) * this.s);
    if (b < 0 || a > this.cssH) return;
    ctx.fillStyle = 'rgba(184, 57, 45, 0.08)';
    ctx.fillRect(this.rulerW, a, this.cssW - this.rulerW, b - a);
    ctx.fillStyle = RED;
    ctx.fillRect(this.rulerW, a, this.cssW - this.rulerW, 1.5);
    // Its name stands on the line of birth.
    this.slip(label, a - 11.5, 23, RED);
  }

  /**
   * Something named in a page but out of sight: a small ink arrowhead on the inside of the frame, on the line from the
   * middle of the open chart towards it, says which way to go.
   */
  private drawBeyond(ref: string) {
    const box = this.folio.entries[ref]?.box;
    if (!box) return;
    const g = this.inset, L = this.rulerW + g.l + 14, R = this.cssW - g.r - FRAME_OUT - 14, T = this.hudH + 14, B = this.cssH - g.b - FRAME_OUT - 14;
    const cx = (box[0] + box[2] / 2 - this.x0) * this.s, cy = (box[1] + box[3] / 2 - this.y0) * this.s;
    const seen = (box[0] - this.x0) * this.s < R && (box[0] + box[2] - this.x0) * this.s > L && (box[1] - this.y0) * this.s < B && (box[1] + box[3] - this.y0) * this.s > T;
    if (seen || R - L < 40 || B - T < 40) return;
    const mx = (L + R) / 2, my = (T + B) / 2, dx = cx - mx, dy = cy - my;
    const k = Math.min(dx ? (dx > 0 ? R - mx : L - mx) / dx : Infinity, dy ? (dy > 0 ? B - my : T - my) / dy : Infinity);
    const { ctx } = this;
    ctx.save();
    ctx.translate(mx + dx * k, my + dy * k);
    ctx.rotate(Math.atan2(dy, dx));
    ctx.fillStyle = INK;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(-13, -7);
    ctx.lineTo(-9, 0);
    ctx.lineTo(-13, 7);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  // ------------------------------------------------------------------ the frame
  /** The frame is one opaque sheet of the same paper: region names and lane heads above, the years at the side. */
  private drawFrame() {
    const { ctx } = this;
    const R = this.rulerW, lens = this.lens;
    const yOf = (year: number) => (yearToY(this.dl, year) - this.y0) * this.s;

    // Heads of the lanes: when a lane's own name has scrolled away, keep it at the top.
    const z = this.s / this.fitScale;
    const viewTop = this.y0 + (HEADER_H + LANE_HEADER_H) / this.s;
    const viewBottom = this.y0 + this.cssH / this.s;
    const laneHeads = z < 2.2 ? [] : this.folio.lanes.filter((l) =>
      l.top < viewTop && l.bottom > viewTop + 40 / this.s && l.bottom < Infinity && l.top < viewBottom && l.prominence <= (z < 6 ? 2 : z < 15 ? 3 : 4));
    // Names keep a clear margin from the frame's right edge, as they do from the ruler.
    const leftEdge = R + this.inset.l + 8, rightEdge = this.cssW - this.inset.r - 18;
    // The weightier lanes choose first; a name that would touch one already there is left out. The row is only
    // drawn, and only takes its room, when at least one name is set in it.
    ctx.font = `600 14px ${SERIF}`;
    const heads = [...laneHeads].sort((a, b) => a.prominence - b.prominence || a.cx - b.cx).reduce<{ l: (typeof laneHeads)[number]; x: number; w: number }[]>((kept, l) => {
      const x = (l.cx - this.x0) * this.s, w = ctx.measureText(l.name).width;
      if (x - w / 2 < leftEdge || x + w / 2 > rightEdge || kept.some((k) => Math.abs(k.x - x) < (k.w + w) / 2 + 12)) return kept;
      kept.push({ l, x, w });
      return kept;
    }, []).sort((a, b) => a.x - b.x);
    // The row of lane names eases in and out as the scale passes the point where they appear, rather than jumping; the
    // sheets, which hang from the frame, follow it by their own short transition to the height it is going to.
    const want = heads.length ? LANE_HEADER_H : 0;
    if (want !== this.headTo) {
      this.headTo = want;
      this.headFrom = { at: performance.now(), from: this.headAt };
      document.documentElement.style.setProperty('--hud-h', `${HEADER_H + want}px`);
    }
    if (this.headFrom) {
      const t = calm() ? 1 : Math.min(1, (performance.now() - this.headFrom.at) / 180), e = 1 - (1 - t) ** 3;
      this.headAt = this.headFrom.from + (want - this.headFrom.from) * e;
      if (t < 1) this.dirty = true; else this.headFrom = null;
    }
    const headerH = HEADER_H + Math.round(this.headAt);
    this.hudH = headerH;

    ctx.fillStyle = PAPER;
    ctx.fillRect(0, 0, this.cssW, headerH);
    ctx.fillRect(0, headerH, R, this.cssH - headerH);
    if (this.patterns) {
      ctx.fillStyle = this.patterns.grain;
      ctx.fillRect(0, 0, this.cssW, headerH);
      ctx.fillRect(0, headerH, R, this.cssH - headerH);
    }

    // Region names, over the part of their column that can be seen; any that would collide are left out.
    ctx.textBaseline = 'middle';
    const midY = this.y0 + this.middle.y / this.s;
    const columns = this.dl.regions.flatMap((r) => {
      const ext = regionExtentAt(r, midY);
      if (!ext) return [];
      // How much of the column shows is measured to the frame; the name itself keeps the wider margin.
      const a = Math.max(leftEdge, (ext[0] - this.x0) * this.s), b = Math.min(rightEdge + 10, (ext[1] - this.x0) * this.s);
      return b - a < 44 ? [] : [{ r, a, b }];
    });
    // All in one size, the largest at which every column keeps its own; a name may lean a little over its edges.
    for (const size of [16, 14.5, 13, 11.5]) {
      const last = size === 11.5;
      let right = -Infinity;
      const names = columns.map(({ r, a, b }) => {
        const name = [r.name, r.short ?? r.name].find((n) => this.carved(n, size) <= b - a - 6) ?? r.short ?? r.name, w = this.carved(name, size);
        const x = Math.min(rightEdge - w, Math.max(leftEdge, (a + b - w) / 2)), fits = w <= (b - a) * 1.3 && x >= right + 14;
        if (fits) right = x + w;
        return { name, x, fits };
      });
      if (!last && names.some((n) => !n.fits)) continue;
      for (const n of names) if (n.fits) this.carve(n.name, n.x, HEADER_H / 2 - 2.5, size);
      break;
    }
    if (heads.length) {
      ctx.font = `600 14px ${SERIF}`;
      ctx.textAlign = 'center';
      let last = -Infinity;
      ctx.globalAlpha = Math.min(1, this.headAt / LANE_HEADER_H);
      for (const l of heads) {
        if (l.x < last) continue;
        last = l.x;
        ctx.fillStyle = INK;
        ctx.fillText(l.l.name, l.x, HEADER_H + LANE_HEADER_H / 2 - 10);
        // The lane itself reaches up into the frame, in the ink it wears at the top of the view.
        const ink = this.inks.get(l.l.id), item = ink && this.dl.items[ink.item]!;
        const lw = Math.max(5, Math.min(26, item ? (item.b![2] - item.b![0]) * this.s * 0.8 : 5));
        ctx.fillStyle = this.alone(inkAt(ink, lens, viewTop));
        const r = Math.min(5, lw / 2);
        ctx.beginPath();
        ctx.roundRect(l.x - lw / 2, headerH - 12.5, lw, 7.5, [r, r, 0, 0]);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    }

    // The years: a short stroke for each, a shorter one for those between. Steps adapt to the local scale, as each
    // stretch of the time axis has its own.
    const steps = [1, 5, 10, 25, 50, 100, 250, 500, 1000, 2500, 5000];
    const yTop = yToYear(this.dl, this.y0 + headerH / this.s);
    const yBot = yToYear(this.dl, this.y0 + this.cssH / this.s);
    const t = this.dl.time;
    const parts = t.segments ?? [{ year0: t.year0, year1: t.year1, upy: t.unitsPerYear }];
    const tagY = this.cursor && this.cursor.y > headerH ? this.cursor.y : null;
    // The ticks hang from the outer line of the frame; the years stand beside them.
    const slim = R < 68, size = slim ? 12 : 13.5, long = slim ? 6 : 9, short = slim ? 3 : 5;
    const edge = R - FRAME_OUT, right = edge - long - 3, bottom = this.cssH - this.inset.b;
    const pinY = this.pinned === null ? null : yOf(this.pinned), pinShown = pinY !== null && pinY > headerH + 6 && pinY < bottom - FRAME_OUT;
    const tags = [tagY, pinShown ? pinY : null].filter((v): v is number => v !== null);
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, headerH, R, bottom - headerH);
    ctx.clip();
    ctx.textAlign = 'right';
    let lastLabel = -Infinity;
    for (const seg of parts) {
      const a = Math.max(seg.year0, yTop, t.year0), b = Math.min(seg.year1 - 1e-9, yBot, t.year1);
      if (b < a) continue;
      const pxPerYear = seg.upy * this.s;
      const step = steps.find((st) => st * pxPerYear >= 46) ?? 5000;
      const minor = steps.find((st) => st * pxPerYear >= 9) ?? step;
      const majors = new Set(roundYears(Math.ceil(a), Math.floor(b), step));
      for (const yr of roundYears(Math.ceil(a), Math.floor(b), minor)) {
        const py = Math.round(yOf(yr)) + 0.5;
        if (py < headerH + 6) continue;
        const major = majors.has(yr) && py - lastLabel >= 16;
        ctx.fillStyle = major ? INK : 'rgba(43, 36, 32, 0.38)';
        ctx.fillRect(edge - (major ? long : short), py - 0.5, major ? long : short, 1);
        if (!major) continue;
        lastLabel = py;
        // The year under the pointer, and a held year, take the place of any year they would cover.
        if (tags.some((ty) => Math.abs(ty - py) < 17)) continue;
        this.letterYear(yr, right, py + 0.5, size, INK, INK_SOFT);
      }
    }
    if (this.band) {
      const a = yOf(this.band.from), b = yOf(this.band.to);
      ctx.fillStyle = RED;
      ctx.fillRect(edge - 4, a, 4, Math.max(2, b - a));
    }
    // The middle of the chart, whose year the strip gives: a small red diamond on the ruler's edge, like the strip's.
    if (this.center) {
      ctx.save();
      ctx.translate(edge - 3.5, Math.round(this.middle.y) + 0.5);
      ctx.rotate(Math.PI / 4);
      ctx.fillStyle = RED;
      ctx.fillRect(-2.5, -2.5, 5, 5);
      ctx.restore();
    }
    // A held year: its number in red at the ruler, unless the pointer's own stands there.
    if (pinShown && !(tagY !== null && Math.abs(tagY - pinY!) < 17)) {
      ctx.fillStyle = RED;
      ctx.fillRect(edge - long, pinY! - 0.75, long, 1.5);
      this.letterYear(this.pinned!, right, pinY! + 0.5, size + 0.5, RED, RED);
    }
    // The year under the pointer, in red, with a hairline across the chart.
    if (tagY !== null) {
      const yr = Math.round(yToYear(this.dl, this.y0 + tagY / this.s));
      if (yr >= t.year0 && yr <= t.year1) {
        ctx.fillStyle = RED;
        ctx.fillRect(edge - long, tagY - 0.75, long, 1.5);
        this.letterYear(yr, right, tagY + 0.5, size + 0.5, RED, RED);
      }
    }
    ctx.restore();
    // The held year's line is firm and stays; the pointer's is a hairline that follows the hand.
    if (pinShown) {
      ctx.fillStyle = 'rgba(184, 57, 45, 0.85)';
      ctx.fillRect(R, pinY! - 0.5, this.cssW - FRAME_OUT - R, 1);
    }
    if (tagY !== null && tagY < bottom - FRAME_OUT) {
      ctx.fillStyle = 'rgba(184, 57, 45, 0.55)';
      ctx.fillRect(R, tagY, this.cssW - FRAME_OUT - R, 0.75);
    }
    this.drawNeatline(R, headerH, this.cssW, bottom);
  }

  /**
   * The map's border, closed on all four sides: a firm line against the chart and a fine one outside it. Nothing else
   * divides the sheet; the margins beyond it are the same paper. At the left and top the lines lie in the margin; at
   * the right and bottom, where the canvas ends, on the chart's own edge.
   */
  private drawNeatline(left: number, top: number, right: number, bottom: number) {
    const { ctx } = this, OUT = FRAME_OUT, FIRM = 2.6, FINE = 0.8;
    const edges: [number, number, number, number][] = [[right - OUT, top - OUT, OUT, bottom - top + OUT], [left - OUT, bottom - OUT, right - left + OUT, OUT]];
    ctx.fillStyle = PAPER;
    for (const r of edges) ctx.fillRect(...r);
    if (this.patterns) {
      ctx.fillStyle = this.patterns.grain;
      for (const r of edges) ctx.fillRect(...r);
    }
    ctx.fillStyle = INK;
    const ring = (x0: number, y0: number, x1: number, y1: number, w: number) => {
      ctx.fillRect(x0, y0, x1 - x0, w);
      ctx.fillRect(x0, y1 - w, x1 - x0, w);
      ctx.fillRect(x0, y0, w, y1 - y0);
      ctx.fillRect(x1 - w, y0, w, y1 - y0);
    };
    ring(left - OUT, top - OUT, right, bottom, FINE);
    ring(left - FIRM, top - FIRM, right - (OUT - FIRM), bottom - (OUT - FIRM), FIRM);
  }

  /** A name in carved capitals, drawn from its left end; its ampersand in the book face's italic. */
  private carve(name: string, x: number, y: number, size: number, measure = false): number {
    const { ctx } = this;
    ctx.textAlign = 'left';
    ctx.fillStyle = INK;
    const gap = 0.18 * size;
    name.split(' & ').forEach((part, i) => {
      if (i) {
        track(ctx, 0);
        ctx.font = `italic 500 ${size * 1.08}px ${SERIF}`;
        x += gap * 1.6;
        if (!measure) ctx.fillText('&', x, y);
        x += ctx.measureText('&').width + gap * 2.4;
      }
      ctx.font = `600 ${size}px ${CAPS}`;
      track(ctx, gap);
      if (!measure) ctx.fillText(part, x, y);
      x += ctx.measureText(part).width;
    });
    track(ctx, 0);
    return x - gap; // tracking also follows the last letter
  }
  private widths = new Map<string, number>();
  private carved(name: string, size: number): number {
    const key = `${name}|${size}`, ready = document.fonts.check(`600 16px ${CAPS}`);
    let w = this.widths.get(key);
    if (w === undefined) { w = this.carve(name, 0, 0, size, true); if (ready) this.widths.set(key, w); }
    return w;
  }

  /** A year on the ruler, set from its right end: BCE beside it in small letters, or under it where there is no room. */
  private letterYear(yr: number, right: number, y: number, size: number, ink: string, soft: string) {
    const { ctx } = this, [n, era] = yearParts(yr), bold = `600 ${size}px ${SERIF}`, light = `500 ${size - 4}px ${SERIF}`;
    ctx.textAlign = 'right';
    ctx.font = light;
    const ew = era ? ctx.measureText(era).width + 2.5 : 0;
    ctx.font = bold;
    const beside = !!era && right - ew - ctx.measureText(n).width >= 2;
    ctx.fillStyle = ink;
    ctx.fillText(n, beside ? right - ew : right, y);
    if (!era) return;
    ctx.font = light;
    ctx.fillStyle = soft;
    ctx.fillText(era, right, beside ? y + 1 : y + size * 0.86);
  }

  /** Timings of the tile workers (D), for debugging. */
  private drawStats(k: number) {
    const sorted = [...this.renderMs].sort((a, b) => a - b), at = (q: number) => (sorted[Math.floor(sorted.length * q)] ?? 0).toFixed(1);
    this.status.textContent = `level ${k} · tiles ${this.cache.size} cached, ${this.inflight.size} rendering, ${this.queue.length} queued\nrender median ${at(0.5)} ms · p95 ${at(0.95)} ms · ${this.workers.length} workers`;
  }
}

/** Letter-spacing on the canvas, where the browser has it (the names still read without). */
function track(ctx: CanvasRenderingContext2D, px: number) {
  if ('letterSpacing' in ctx) ctx.letterSpacing = `${px}px`;
}

/** A year for the ruler: "1594", or "10,000" with a small "BCE" after it. */
function yearParts(yr: number): [string, string] {
  const t = formatYear(yr);
  return t.endsWith(' BCE') ? [Number(t.slice(0, -4)).toLocaleString('en-US').replace(/^(\d),(\d{3})$/, '$1$2'), 'BCE'] : [t.replace(' CE', ''), ''];
}
