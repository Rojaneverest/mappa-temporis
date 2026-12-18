// The moment: the bottom-left corner of the frame says when you are. The year under the pointer, its age,
// and the world as it was (Cliopatria, Seshat Global History Databank, CC BY 4.0), in the colours the chart is
// wearing. Loading, projecting and drawing the borders happen in a worker (atlas-worker.ts).
import { formatYear } from '../../../packages/core/src/dates.ts';
import type { FromAtlas, LensInks, MapView, ToAtlas } from './atlas-worker.ts';
import { RULE, word } from './marks.ts';
import './geography.css';

const quiet = (text: string, size: string, title: string, more = '') => `<button type="button" class="word quiet${more}" data-size="${size}" title="${title}"><span>${text}${RULE}</span></button>`;

export type MapSize = 'folded' | 'small' | 'large';
export interface Age { name: string; top: number; bottom: number }

export class Moment {
  private el: HTMLElement;
  private worker: Worker | null = null;
  private canvas: HTMLCanvasElement;
  private origin: HTMLElement;
  private yearEl: HTMLElement;
  private ageEl: HTMLElement;
  private eraEl: HTMLElement;
  private placeEl: HTMLElement;
  private ages: Age[];
  private indexUrl: string;
  private sent = '';
  private inks: LensInks | null = null;
  private now = { year: 0, y: 0, focus: null as string | null };
  private hoverLane: string | null = null;
  size: MapSize = 'small';
  /** The map's own view, once it has been moved (decision 90); null while it shows the whole world. */
  view: MapView | null = null;
  /** Another year whose borders are drawn in red over this year's. */
  get comparisonYear() { return this.other; }
  private other: number | null = null;
  private moreEl!: HTMLElement;
  private shown: Extract<FromAtlas, { type: 'state' }> | null = null;
  /** Clicking or tapping a state that has a lane picks that lane. */
  onPickLane: (laneId: string) => void = () => {};
  /** A state is pointed at on the map (null: none): the chart marks its lane. */
  onHoverLane: (laneId: string | null) => void = () => {};
  /** The map was moved or zoomed, or put back. */
  onView: () => void = () => {};
  /** The year the moment shows changed (the scale of years under the map follows it). */
  onShown: (year: number) => void = () => {};
  onExplore: (year: number) => void = () => {};
  onSize: (size: MapSize) => void = () => {};

  constructor(el: HTMLElement, ages: Age[], indexUrl: string) {
    this.el = el;
    this.ages = ages;
    this.indexUrl = indexUrl;
    // The map is a sheet of its own: on the world sheet it hangs above the year strip, which stays where it is.
    el.innerHTML = `
      <div class="map"><canvas role="img" aria-label="The world in this year"></canvas><p class="credit">Borders: Cliopatria (Seshat), CC BY 4.0</p>
        <div class="map-foot"><p class="where"><span class="age"></span><span class="place"></span></p>
          <p class="map-tools">${quiet('larger', 'large', '')}${quiet('fold', 'folded', 'Fold the map away (A)')}</p></div>
        <div class="watch"></div><div class="map-more"></div></div>
      <div class="when"><div class="date"><span class="origin">At center</span><span class="era"></span><output class="year"></output></div>
        <button type="button" class="explore"><span>Explore year${RULE}</span></button>
        ${quiet('World map', 'small', 'The world in this year (A)', ' unfold')}</div>`;
    this.canvas = el.querySelector('canvas')!;
    el.querySelector('.explore')!.addEventListener('click', () => this.onExplore(this.now.year));
    this.origin = el.querySelector('.origin')!;
    this.yearEl = el.querySelector('.year')!;
    this.ageEl = el.querySelector('.age')!;
    this.eraEl = el.querySelector('.era')!;
    this.placeEl = el.querySelector('.place')!;
    el.addEventListener('click', (e) => {
      const t = (e.target as HTMLElement).closest('button');
      // "World map" opens the map and, pressed again, folds it; "larger" goes back to the corner from large.
      const want = t?.dataset.size as MapSize | undefined;
      if (t && want) this.resize(t.classList.contains('unfold') && this.size !== 'folded' ? 'folded' : this.size === 'large' && want === 'large' ? 'small' : want);
      else if (t?.dataset.hold !== undefined) this.compare(this.other === null ? Math.min(this.now.year, this.shown?.newest ?? this.now.year) : null);
      else if (t?.dataset.today !== undefined) this.compare(this.other === this.shown?.newest ? null : this.shown?.newest ?? null);
      else if (t?.dataset.whole !== undefined) this.post({ type: 'fit', lane: null });
    });
    this.moreEl = el.querySelector('.map-more')!;
    this.canvas.tabIndex = 0;
    this.canvas.setAttribute('aria-label', 'The world in this year. Drag to move it, scroll or pinch to zoom, double-click a state to fit it, 0 for the whole world.');
    this.bindGestures();    // Its corner is cut to the room there is, so the map follows its sheet rather than the window.
    let was = 0;
    new ResizeObserver(() => { const { w } = this.box(); if (w && w !== was) { was = w; this.fit(); } }).observe(this.canvas.parentElement!);
  }

  private post(msg: ToAtlas, transfer: Transferable[] = []) { this.worker?.postMessage(msg, transfer); }

  /** The map's size on screen, from its sheet. */
  private box() {
    const w = this.canvas.parentElement!.clientWidth;
    return { w, h: Math.round(w * 0.47) };
  }

  /** The map is fetched the first time there is something to see of it, not before. */
  private start(w: number, h: number) {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    this.canvas.style.height = `${h}px`;
    this.worker = new Worker(new URL('./atlas-worker.ts', import.meta.url), { type: 'module' });
    this.worker.onmessage = (e: MessageEvent<FromAtlas>) => {
      const m = e.data;
      if (m.type === 'picked') { if (m.lane) this.onPickLane(m.lane); return; }
      if (m.hoverLane !== this.hoverLane) { this.hoverLane = m.hoverLane; this.onHoverLane(m.hoverLane); }
      this.canvas.style.cursor = m.hoverLane ? 'pointer' : '';
      this.placeEl.textContent = m.name ?? '';
      const moved = JSON.stringify(m.view) !== JSON.stringify(this.view);
      this.view = m.view;
      this.shown = m;
      this.renderMore();
      if (moved) this.onView();
    };
    const off = this.canvas.transferControlToOffscreen();
    this.post({ type: 'init', canvas: off, indexUrl: new URL(this.indexUrl, location.href).href, w, h, dpr }, [off]);
    this.post({ type: 'lens', inks: this.inks });
    if (this.view) this.post({ type: 'view', view: this.view });
    if (this.other !== null) this.post({ type: 'compare', year: this.other });
    this.sent = '';
    this.set(this.now.year, this.now.y, this.now.focus);
  }

  private fit() {
    const { w, h } = this.box();
    if (this.size === 'folded' || !w) return; // folded away, or standing aside for the index
    if (!this.worker) { this.start(w, h); return; }
    this.canvas.style.height = `${h}px`;
    this.post({ type: 'size', w, h });
  }

  resize(size: MapSize) {
    this.size = size;
    this.el.dataset.size = size;
    const larger = this.el.querySelector('[data-size="large"]') as HTMLButtonElement;
    larger.innerHTML = `<span>${size === 'large' ? 'smaller' : 'larger'}${RULE}</span>`;
    larger.title = size === 'large' ? 'Back to the corner' : 'A closer look at the borders';
    if (size === 'folded') this.placeEl.textContent = '';
    const unfold = this.el.querySelector('.unfold') as HTMLButtonElement;
    unfold.setAttribute('aria-pressed', String(size !== 'folded'));
    unfold.title = size === 'folded' ? 'The world in this year (A)' : 'Fold the map away (A)';
    this.onSize(size);
    this.fit();
  }

  /** Look at a place on the map (from a link). */
  look(w: MapView | null) {
    this.view = w;
    this.post({ type: 'view', view: w });
  }

  /** Draw another year's borders over this one's, in red (null: stop). */
  compare(year: number | null) {
    this.other = year;
    this.post({ type: 'compare', year });
    this.onView();
    this.renderMore();
  }

  /** Under the map: the other year, today's borders, the whole world, and what the borders can and cannot say. */
  private renderMore() {
    const m = this.shown, year = this.now.year, newest = m?.newest ?? 2024, fmt = (y: number) => formatYear(y).replace(/ (BCE|CE)$/, '<span class="ce"> $1</span>');
    const then = this.other === null
      ? `${word(`compare with ${fmt(year)}`, 'data-hold title="Keep this year\'s borders on the map, in red, while you travel"')}${m?.newest === 2024 && year < newest - 30 ? word('2024 borders', `data-today title="Draw the borders of ${newest} over these, in red"`) : ''}`
      : `<span class="other">${`The borders of ${fmt(Math.min(this.other, newest))}`} in red</span>${word('clear', 'data-hold')}`;
    const note = m && m.states === 0 && year < newest ? 'No states are mapped for this year: the record of borders begins about 3400 <span class="ce">BCE</span>.'
      : year > newest ? `Borders as they were in ${newest}.`
      : year < 1500 ? 'Borders this old are approximate; peoples without a state are not drawn.' : '';
    this.moreEl.innerHTML = `<p class="then">${then}${this.view ? word('whole world', 'data-whole title="Back to the whole world (0)"') : ''}</p>${note ? `<p class="note">${note}</p>` : ''}`;
  }

  /** Drag to move the map, wheel or pinch to zoom, double-click a state to fit it, a tap or click to pick it. */
  private bindGestures() {
    const c = this.canvas, at = (e: { clientX: number; clientY: number }) => { const r = c.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
    const down = new Map<number, { x: number; y: number }>();
    let travelled = 0, pinch = 0, hover: { x: number; y: number } | null = null;
    // Moves arrive far more often than frames: gather them, and send one of each kind per frame.
    let pan = { dx: 0, dy: 0 }, zoom: { x: number; y: number; f: number } | null = null, queued = false;
    const flush = () => {
      queued = false;
      if (pan.dx || pan.dy) this.post({ type: 'pan', ...pan });
      if (zoom) this.post({ type: 'zoom', ...zoom });
      if (hover && !down.size) this.post({ type: 'hover', ...hover });
      pan = { dx: 0, dy: 0 };
      zoom = null;
      hover = null;
    };
    const soon = () => { if (!queued) { queued = true; requestAnimationFrame(flush); } };
    const zoomAt = (x: number, y: number, f: number) => { zoom = zoom ? { x, y, f: zoom.f * f } : { x, y, f }; soon(); };
    const spread = () => { const [a, b] = [...down.values()]; return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0; };
    c.addEventListener('pointerdown', (e) => {
      if (e.button > 0) return;
      try { c.setPointerCapture(e.pointerId); } catch { /* already gone */ }
      down.set(e.pointerId, at(e));
      if (down.size === 1) travelled = 0;
      if (down.size === 2) pinch = spread();
    });
    c.addEventListener('pointermove', (e) => {
      const p = at(e), was = down.get(e.pointerId);
      if (!was) { hover = p; soon(); return; }
      down.set(e.pointerId, p);
      if (down.size === 1) {
        travelled += Math.hypot(p.x - was.x, p.y - was.y);
        if (travelled < 4) return;
        pan.dx += p.x - was.x;
        pan.dy += p.y - was.y;
        c.classList.add('moving');
        soon();
      } else if (down.size === 2) {
        const d = spread(), [a, b] = [...down.values()];
        if (pinch && d) zoomAt((a!.x + b!.x) / 2, (a!.y + b!.y) / 2, d / pinch);
        pinch = d;
        travelled = Infinity;
      }
    });
    const up = (e: PointerEvent) => {
      if (!down.has(e.pointerId)) return;
      down.delete(e.pointerId);
      if (!down.size) c.classList.remove('moving');
      // A press that did not travel is a pick: a click with a mouse, a tap with a finger.
      if (!down.size && travelled < 4 && e.type === 'pointerup') { const p = at(e); this.post({ type: 'pick', ...p }); }
    };
    c.addEventListener('pointerup', up);
    c.addEventListener('pointercancel', up);
    c.addEventListener('pointerleave', () => { if (!down.size) { hover = null; this.post({ type: 'leave' }); } });
    c.addEventListener('wheel', (e) => {
      e.preventDefault();
      const p = at(e);
      zoomAt(p.x, p.y, Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0018)));
    }, { passive: false });
    c.addEventListener('dblclick', (e) => {
      e.preventDefault();
      const p = at(e);
      // On a state with a lane: frame it. Elsewhere: closer, or (with shift) further.
      if (this.hoverLane && !e.shiftKey) this.post({ type: 'fit', lane: this.hoverLane });
      else zoomAt(p.x, p.y, e.shiftKey ? 0.5 : 2);
    });
    c.addEventListener('keydown', (e) => {
      const step = 60, mid = { x: c.clientWidth / 2, y: c.clientHeight / 2 };
      const act: Record<string, () => void> = {
        ArrowLeft: () => this.post({ type: 'pan', dx: step, dy: 0 }), ArrowRight: () => this.post({ type: 'pan', dx: -step, dy: 0 }),
        ArrowUp: () => this.post({ type: 'pan', dx: 0, dy: step }), ArrowDown: () => this.post({ type: 'pan', dx: 0, dy: -step }),
        '+': () => this.post({ type: 'zoom', ...mid, f: 1.5 }), '=': () => this.post({ type: 'zoom', ...mid, f: 1.5 }),
        '-': () => this.post({ type: 'zoom', ...mid, f: 1 / 1.5 }), '0': () => this.post({ type: 'fit', lane: null }),
        Enter: () => this.post({ type: 'pick', ...mid }),
      };
      const go = act[e.key];
      if (!go || e.metaKey || e.ctrlKey || e.altKey) return;
      e.preventDefault();
      e.stopPropagation();
      go();
    });
  }

  /** The colours the chart is wearing (null: its own). */
  setInks(inks: LensInks | null) {
    this.inks = inks;
    this.post({ type: 'lens', inks });
  }

  /** The year (astronomical), its height on the chart, the lane in focus, and where the year comes from: the middle of
   *  the chart, the pointer, or a year held by the page that is open. Only changes are passed on. */
  set(year: number, y: number, focus: string | null, origin: 'center' | 'pointer' | 'held' = 'center') {
    const label = { center: 'At center', pointer: 'At pointer', held: 'Held' }[origin];
    if (this.origin.textContent !== label) this.origin.textContent = label;
    const yr = Math.round(year);
    this.now = { year: yr, y, focus };
    const key = `${yr}|${focus}|${this.inks ? Math.round(y / 40) : ''}`;
    if (key === this.sent) return;
    this.sent = key;
    const [n, era] = formatYear(yr).split(' ');
    this.yearEl.innerHTML = `${Number(n) >= 10000 ? Number(n).toLocaleString('en-US') : n}${era === 'BCE' ? '<span class="ce">BCE</span>' : yr <= 999 ? '<span class="ce">CE</span>' : ''}`;
    const age = this.ages.find((a) => y < a.bottom) ?? this.ages[this.ages.length - 1];
    if (age && this.ageEl.textContent !== age.name) this.ageEl.textContent = age.name;
    if (age && this.eraEl.textContent !== age.name) this.eraEl.textContent = age.name;
    this.post({ type: 'set', year: yr, y, focus });
    this.onShown(yr);
  }
}
