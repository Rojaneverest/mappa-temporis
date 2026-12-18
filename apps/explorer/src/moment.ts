// The moment: the bottom-left corner of the frame says when you are. The year under the pointer, its age,
// and the world as it was (Cliopatria, Seshat Global History Databank, CC BY 4.0), in the colours the chart is
// wearing. Loading, projecting and drawing the borders happen in a worker (atlas-worker.ts).
import { formatYear } from '../../../packages/core/src/dates.ts';
import type { FromAtlas, LensInks, ToAtlas } from './atlas-worker.ts';
import { RULE } from './marks.ts';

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
  /** The map's own view, once it has been moved (decision 90); null while the year alone places it. */
  view: { lon: number; lat: number; z: number } | null = null;
  /** Clicking a state that has a lane picks that lane. */
  onPickLane: (laneId: string) => void = () => {};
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
          <p class="map-tools">${quiet('larger', 'large', '')}${quiet('fold', 'folded', 'Fold the map away (A)')}</p></div></div>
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
      else if (e.target === this.canvas && this.hoverLane) this.onPickLane(this.hoverLane);
    });
    // Pointer moves arrive far more often than frames: forward at most one per frame.
    let pending: { x: number; y: number } | null = null;
    this.canvas.addEventListener('pointermove', (e) => {
      const r = this.canvas.getBoundingClientRect();
      if (!pending) requestAnimationFrame(() => { if (pending) this.post({ type: 'hover', ...pending }); pending = null; });
      pending = { x: e.clientX - r.left, y: e.clientY - r.top };
    });
    this.canvas.addEventListener('pointerleave', () => { pending = null; this.post({ type: 'leave' }); });
    // Its corner is cut to the room there is, so the map follows its sheet rather than the window.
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
      this.hoverLane = e.data.hoverLane;
      this.canvas.style.cursor = e.data.hoverLane ? 'pointer' : '';
      this.placeEl.textContent = e.data.name ?? '';
    };
    const off = this.canvas.transferControlToOffscreen();
    this.post({ type: 'init', canvas: off, indexUrl: new URL(this.indexUrl, location.href).href, w, h, dpr }, [off]);
    this.post({ type: 'lens', inks: this.inks });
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
  look(w: { lon: number; lat: number; z: number }) {
    this.view = w;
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
  }
}
