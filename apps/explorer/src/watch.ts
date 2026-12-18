// Watching time pass (decision 91), under the world map: a scale of years to drag the chart through, steps back and
// on, and "play", which carries the chart down through the years at a chosen pace while the map redraws its borders.
// Nothing moves until it is asked to. It stops at the last year, when the page is hidden, and the moment anything
// else moves the chart (a drag, a flight, a search). With reduced motion it steps once a second instead of gliding.
// It rewrites the address as it goes but never adds a page to the browser's history.
import { formatYear } from '../../../packages/core/src/dates.ts';
import { word } from './marks.ts';
import { windowFor } from './meanwhile.ts';
import './watch.css';

export interface ViewLike { cx: number; cy: number; z: number }
export interface Chart {
  /** The first and last year of the chart. */
  years: [number, number];
  yOf: (year: number) => number;
  yearOf: (y: number) => number;
  view: () => ViewLike;
  center: () => number;
  go: (v: ViewLike) => void;
  /** Play or a drag is starting: a year held by a page lets go, so that the map follows the chart. */
  starting: () => void;
}

/** Paces, in years a second. */
const PACES = [1, 2, 5, 10, 25, 50, 100, 250, 500];
/** Years marked on the scale, as on the scale of years in the margin. */
const MARKS = [-2999, -999, 1, 1000, 1500, 1800];
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const pace = (n: number) => (n === 1 ? 'a year a second' : n === 100 ? 'a century a second' : `${n} years a second`);
const eras = (s: string) => s.replace(/ (BCE|CE)$/, ' <span class="ce">$1</span>');

export class Watch {
  private el: HTMLElement;
  private scale: HTMLElement;
  private mark: HTMLElement;
  private chart: Chart;
  private year = 0;
  private rate: number | null = null;
  private frame = 0;
  private timer = 0;
  /** Where the chart was put last, to see whether anything else has moved it since. */
  private put: ViewLike | null = null;
  /** The chart's middle at the start of a run, and its year: every later year is reached from there. */
  private from: { cy: number; year: number } | null = null;
  private exact = 0;

  constructor(el: HTMLElement, chart: Chart) {
    this.el = el;
    this.chart = chart;
    const [first, last] = chart.years, at = (year: number) => `${this.frac(year) * 100}%`;
    el.innerHTML = `<div class="scale" role="slider" tabindex="0" aria-label="The year of the chart and the map" aria-valuemin="${first}" aria-valuemax="${last}">
        <i class="line"></i>${MARKS.filter((y) => y > first && y < last).map((y) => `<i class="tick" style="left:${at(y)}"><b>${eras(formatYear(y))}</b></i>`).join('')}<i class="mark"></i></div>
      <p class="deck">${word('back', 'data-back')}${word('play', 'data-play aria-pressed="false"')}${word('on', 'data-on')}<span class="sep" aria-hidden="true"></span>${word('slower', 'data-slower')}${word('faster', 'data-faster')}<span class="pace"></span></p>`;
    this.scale = el.querySelector('.scale')!;
    this.mark = el.querySelector('.mark')!;
    el.addEventListener('click', (e) => {
      const t = (e.target as HTMLElement).closest<HTMLElement>('button');
      if (!t) return;
      if (t.dataset.play !== undefined) this.toggle();
      else if (t.dataset.back !== undefined) this.step(-1);
      else if (t.dataset.on !== undefined) this.step(1);
      else if (t.dataset.slower !== undefined) this.faster(-1);
      else if (t.dataset.faster !== undefined) this.faster(1);
    });
    this.bindScale();
    // The scale's years are lettered only where there is room for them.
    new ResizeObserver(() => this.letter()).observe(this.scale);
    document.addEventListener('visibilitychange', () => { if (document.hidden) this.pause(); });
    this.show(chart.center());
  }

  /** Hide a year's name that would touch the one before it. */
  private letter() {
    let end = -Infinity;
    for (const b of this.scale.querySelectorAll<HTMLElement>('.tick b')) {
      b.style.visibility = '';
      const r = b.getBoundingClientRect();
      if (!r.width) continue;
      if (r.left < end + 6) b.style.visibility = 'hidden'; else end = r.right;
    }
  }

  /** Where a year stands along the scale, as on the chart: recent centuries have more room. */
  private frac(year: number): number {
    const [first, last] = this.chart.years, a = this.chart.yOf(first), b = this.chart.yOf(last);
    return (this.chart.yOf(Math.max(first, Math.min(last, year))) - a) / (b - a);
  }

  get playing(): boolean { return this.frame !== 0 || this.timer !== 0; }

  /** The year the chart and the map show, from outside: the scale follows it. */
  show(year: number) {
    this.year = year;
    this.mark.style.left = `${this.frac(year) * 100}%`;
    this.scale.setAttribute('aria-valuenow', String(Math.round(year)));
    this.scale.setAttribute('aria-valuetext', formatYear(Math.round(year)));
    this.renderDeck();
  }

  private paceNow(): number {
    if (this.rate) return this.rate;
    const w = windowFor(this.year);
    return PACES.reduce((a, b) => (Math.abs(b - w) < Math.abs(a - w) ? b : a));
  }

  private renderDeck() {
    const n = this.paceNow(), last = this.chart.years[1], play = this.el.querySelector<HTMLButtonElement>('[data-play]')!;
    play.querySelector('span')!.firstChild!.textContent = this.playing ? 'pause' : 'play';
    play.setAttribute('aria-pressed', String(this.playing));
    play.disabled = !this.playing && (this.year >= last || this.stuck);
    play.title = this.playing ? 'Stop here' : calm() ? `On through the years, a step each second (${pace(n)})` : `Carry the chart on through the years, ${pace(n)}`;
    this.el.querySelector<HTMLButtonElement>('[data-back]')!.title = `${n} ${n === 1 ? 'year' : 'years'} back`;
    this.el.querySelector<HTMLButtonElement>('[data-on]')!.title = `${n} ${n === 1 ? 'year' : 'years'} on`;
    this.el.querySelector('.pace')!.textContent = pace(n);
    this.el.querySelector<HTMLButtonElement>('[data-slower]')!.disabled = n <= PACES[0]!;
    this.el.querySelector<HTMLButtonElement>('[data-faster]')!.disabled = n >= PACES[PACES.length - 1]!;
  }

  private faster(d: number) {
    const i = PACES.indexOf(this.paceNow());
    this.rate = PACES[Math.max(0, Math.min(PACES.length - 1, i + d))]!;
    this.renderDeck();
  }

  /** Put the chart's middle at a year, from where this run began. */
  private goTo(year: number) {
    const [first, last] = this.chart.years, y = Math.max(first, Math.min(last, year)), v = this.chart.view();
    this.from ??= { cy: v.cy, year: this.chart.center() };
    this.exact = y;
    this.chart.go({ cx: v.cx, cy: this.from.cy + this.chart.yOf(y) - this.chart.yOf(this.from.year), z: v.z });
    this.put = this.chart.view();
    // The paper ends before the first and last years can stand in the middle: where the chart cannot follow, stop.
    const reached = this.chart.center();
    if (Math.abs(reached - y) > 1.5) this.exact = reached;
    this.stuck = y - reached > 1.5;
    this.show(this.exact);
  }
  /** The chart could not go as far on as asked: it is at the foot of its paper. */
  private stuck = false;

  /** Has the chart been moved by something other than this since it was put? */
  private disturbed(): boolean {
    const v = this.chart.view(), p = this.put;
    return !p || Math.abs(v.cx - p.cx) > 2 || Math.abs(v.cy - p.cy) > 2 || Math.abs(v.z - p.z) > 0.01;
  }

  private begin() {
    this.chart.starting();
    this.from = null;
    this.put = null;
    this.exact = this.chart.center();
  }

  /** A step back or on, by one second's worth of years at the pace. */
  step(d: number) {
    this.pause();
    this.begin();
    this.goTo(this.exact + d * this.paceNow());
  }

  toggle() {
    if (this.playing) this.pause(); else this.play();
  }

  play() {
    const last = this.chart.years[1];
    if (this.playing || this.year >= last) return;
    this.begin();
    this.goTo(this.exact);
    if (calm()) {
      // Reduced motion: one still step each second, no gliding.
      this.timer = window.setInterval(() => {
        if (this.disturbed()) { this.pause(); return; }
        this.goTo(this.exact + this.paceNow());
        if (this.exact >= last || this.stuck) this.pause();
      }, 1000);
    } else {
      let then = performance.now();
      const tick = (now: number) => {
        if (this.disturbed()) { this.pause(); return; }
        const dt = Math.min(0.5, (now - then) / 1000);
        then = now;
        this.goTo(this.exact + dt * this.paceNow());
        if (this.exact >= last || this.stuck) { this.pause(); return; }
        this.frame = requestAnimationFrame(tick);
      };
      this.frame = requestAnimationFrame(tick);
    }
    this.renderDeck();
  }

  pause() {
    cancelAnimationFrame(this.frame);
    clearInterval(this.timer);
    this.frame = this.timer = 0;
    this.renderDeck();
  }

  /** Drag along the scale, or press it, to put the chart at that year; the keys step through it. */
  private bindScale() {
    const s = this.scale, [first, last] = this.chart.years, yearAt = (x: number) => {
      const r = s.getBoundingClientRect(), f = Math.max(0, Math.min(1, (x - r.left) / r.width)), a = this.chart.yOf(first), b = this.chart.yOf(last);
      return Math.round(this.chart.yearOf(a + f * (b - a)));
    };
    let dragging = false;
    s.addEventListener('pointerdown', (e) => {
      if (e.button > 0) return;
      try { s.setPointerCapture(e.pointerId); } catch { /* already gone */ }
      dragging = true;
      s.classList.add('dragging');
      this.pause();
      this.begin();
      this.goTo(yearAt(e.clientX));
    });
    s.addEventListener('pointermove', (e) => { if (dragging) this.goTo(yearAt(e.clientX)); });
    const end = () => { dragging = false; s.classList.remove('dragging'); };
    s.addEventListener('pointerup', end);
    s.addEventListener('pointercancel', end);
    s.addEventListener('keydown', (e) => {
      const n = this.paceNow();
      const to: Record<string, number> = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1, PageUp: 10 * n, PageDown: -10 * n };
      let target: number | null = null;
      if (e.key in to) target = this.year + to[e.key]!;
      else if (e.key === 'Home') target = first;
      else if (e.key === 'End') target = last;
      else if (e.key === ' ') { e.preventDefault(); e.stopPropagation(); this.toggle(); return; }
      if (target === null) return;
      e.preventDefault();
      e.stopPropagation();
      this.pause();
      this.begin();
      this.goTo(target);
    });
  }
}
