// A state kept beside the chart (decision 85): a narrow strip of its column, printed by the chart's own workers at the
// chart's scale and held level with it, so that wherever you travel its years stand beside yours. Keep Rome beside
// you, go to Han: the two are read at the same years, as on the poster, without any second chart.
import type { Viewer } from './viewer.ts';
import { SHUT } from './marks.ts';
import { esc } from './words.ts';

interface Print { top: number; s: number; h: number }

export class Beside {
  private el: HTMLElement;
  private sheets: [HTMLCanvasElement, HTMLCanvasElement];
  private front = 0;
  private shown: Print | null = null;
  private asked: Print | null = null;
  private timer = 0;
  private viewer: Viewer;
  /** The state kept, with the centre line of its column. */
  lane: { id: string; name: string; cx: number } | null = null;
  onClose: () => void = () => {};

  constructor(el: HTMLElement, viewer: Viewer) {
    this.el = el;
    this.viewer = viewer;
    el.innerHTML = `<header><span class="name"></span><button type="button" class="shut" aria-label="Stop keeping this state beside the chart" title="Put it away">${SHUT}</button></header>
      <div class="comparison-print"><canvas aria-hidden="true"></canvas><canvas aria-hidden="true"></canvas></div>`;
    this.sheets = [...el.querySelectorAll('canvas')] as [HTMLCanvasElement, HTMLCanvasElement];
    el.querySelector('.shut')!.addEventListener('click', () => this.hide());
    new ResizeObserver(() => { this.shown = null; this.update(); }).observe(el.querySelector('.comparison-print')!);
  }

  /** Its width while it is out, for the chart to keep clear of it. */
  get width(): number { return this.lane ? this.el.offsetWidth : 0; }

  show(lane: { id: string; name: string; cx: number }) {
    this.lane = lane;
    this.el.querySelector('.name')!.innerHTML = esc(lane.name);
    this.el.setAttribute('aria-label', `${lane.name}, kept beside the chart`);
    this.el.hidden = false;
    this.shown = this.asked = null;
    for (const c of this.sheets) c.style.visibility = 'hidden';
    this.update();
  }

  hide() {
    if (!this.lane) return;
    this.lane = null;
    this.el.hidden = true;
    this.onClose();
  }

  /** On every move of the chart: keep the print level with it, and print anew when it runs short or the scale changed. */
  update() {
    if (!this.lane) return;
    const strip = this.el.querySelector<HTMLElement>('.comparison-print')!, H = strip.clientHeight;
    if (!H) return;
    const top = this.viewer.bounds.top, s = this.viewer.scale;
    const p = this.shown;
    if (p) {
      // Chart year y stands at (y - top) * s in the strip; in the print it stands at (y - p.top) * p.s.
      this.sheets[this.front]!.style.transform = `translateY(${(p.top - top) * s}px) scale(${s / p.s})`;
    }
    const short = !p || top < p.top + (0.3 * H) / p.s || top + H / s > p.top + (p.h - 0.3 * H) / p.s;
    const rescaled = !!p && Math.abs(s / p.s - 1) > 0.002;
    if (!short && !rescaled) return;
    // While the chart is still being zoomed, wait for it to settle; running short while panning prints at once.
    clearTimeout(this.timer);
    this.timer = window.setTimeout(() => this.print(), rescaled && !short ? 160 : 40);
  }

  private print() {
    if (!this.lane) return;
    const strip = this.el.querySelector<HTMLElement>('.comparison-print')!, H = strip.clientHeight, s = this.viewer.scale;
    const want: Print = { top: this.viewer.bounds.top - H / s, s, h: 3 * H };
    if (this.asked && this.asked.top === want.top && this.asked.s === want.s) return;
    this.asked = want;
    const back = this.sheets[1 - this.front]!;
    back.style.height = `${want.h}px`;
    back.style.transform = 'none';
    this.viewer.excerpt(back, this.lane.cx, want.top, s, () => {
      if (this.asked !== want) return;
      // The new print is ready: turn the sheets over, and set it level with wherever the chart is now.
      this.sheets[this.front]!.style.visibility = 'hidden';
      back.style.visibility = 'visible';
      this.front = 1 - this.front;
      this.shown = want;
      this.update();
    });
  }
}
