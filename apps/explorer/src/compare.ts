import { formatYear } from '../../../packages/core/src/dates.ts';
import type { Folio } from '../../../packages/render/src/folio.ts';
import { sharedYears } from './collection.ts';
import { amp, inEras } from './words.ts';

export interface Excerpt {
  y: (year: number) => number;
  paint: (canvas: HTMLCanvasElement, cx: number, top: number, scale: number) => void;
}

export function compare(page: HTMLElement, folio: Folio, excerpt: Excerpt, start: number) {
  const lanes = [folio.entries['roman-empire']!, folio.entries.han!];
  const range = sharedYears(lanes, start);
  const { from, to } = range;
  let year = range.year;
  page.innerHTML = `<section class="comparison">
    <header><a href="#timeline">← <span>Full timeline</span></a><h1>Meanwhile, in <i></i></h1><a class="elsewhere">Around the world ↗</a></header>
    <div class="pair">${lanes.map(l => `<div>
      <h2><span class="rubric">${amp(l.region)}</span><a href="#chapter=${l.id}">${amp(l.title)} ↗</a></h2>
      <div class="strip"><canvas aria-label="${amp(l.title)} timeline"></canvas><span></span></div>
      <a class="milestone"></a></div>`).join('')}
    </div>
    <label>${formatYear(from)}<input type="range" min="${from}" max="${to}" value="${year}" aria-label="Compare year">${formatYear(to)}</label>
  </section>`;
  const input = page.querySelector('input')!;
  const strips = [...page.querySelectorAll<HTMLCanvasElement>('canvas')];
  let scale = 0;
  function position() {
    const date = formatYear(year);
    input.setAttribute('aria-valuetext',date);
    page.querySelector('h1 i')!.textContent = date;
    page.querySelector<HTMLAnchorElement>('.elsewhere')!.href = `#s=meanwhile:${year}`;
    strips.forEach((canvas,i) => {
      canvas.style.transform = `translateY(${(excerpt.y(from)-excerpt.y(year))*scale}px)`;
      canvas.nextElementSibling!.textContent = date;
      const events = lanes[i]!.events!;
      const stop = events.findLast(ev => folio.entries[ev.id]!.years![0] <= year) ?? events[0]!;
      const link = canvas.parentElement!.nextElementSibling as HTMLAnchorElement;
      link.href = `#s=${stop.id}`;
      link.innerHTML = `<b>${inEras(stop.dates)}</b> ${amp(stop.label)} ↗`;
    });
  }
  // Render the entire shared span once. Both sheets then slide behind a fixed rule.
  function print() {
    const {clientWidth:w, clientHeight:h} = strips[0]!.parentElement!;
    scale = Math.min(.14,Math.max(.037,w / 5550));
    strips.forEach((canvas,i) => {
      const [x,,width] = lanes[i]!.box;
      canvas.style.height = `${Math.ceil(h + (excerpt.y(to)-excerpt.y(from))*scale)}px`;
      excerpt.paint(canvas,x+width/2 - w*.13/scale,excerpt.y(from)-h/(2*scale),scale);
    });
    position();
  }
  input.oninput = () => {
    year = Number(input.value);
    position();
    history.replaceState(null,'',`#compare=${year}`);
  };
  const resize = new ResizeObserver(print);
  resize.observe(strips[0]!.parentElement!);
  position();
  return () => resize.disconnect();
}

