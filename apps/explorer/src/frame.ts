import { formatYear } from '../../../packages/core/src/dates.ts';
import { yearToY, yToYear, type DisplayList } from '../../../packages/render/src/displaylist.ts';
import type { Folio } from '../../../packages/render/src/folio.ts';
import type { Age } from './moment.ts';
import type { Viewer } from './viewer.ts';
import { esc, plainDates } from './words.ts';

export function bindFrame(viewer: Viewer, dl: DisplayList, folio: Folio, ages: (Age & {id:string})[],
  ink: (id:string) => string, read: (id:string) => void) {
  const track = document.getElementById('chronology')!;
  const mark = document.getElementById('window-mark')!;
  const period = document.getElementById('period-name')!;
  const earlier = document.getElementById('earlier') as HTMLButtonElement;
  const later = document.getElementById('later') as HTMLButtonElement;
  document.getElementById('period')!.hidden = false;
  document.getElementById('overview')!.hidden = false;

  const ageMark = document.getElementById('age-mark')!;
  const hover = document.getElementById('chron-hover')!;
  const pct = (y: number) => `${(100*y/dl.height).toFixed(2)}%`;
  // A compressed print of the landmark lanes in the same vertical projection as the chart: the great states read as
  // threads; the rest of the chart would only be noise at this size.
  track.querySelector('svg')!.innerHTML = folio.lanes.filter(l => l.prominence <= 2).sort((a,b) => b.prominence-a.prominence).map(l =>
    `<path d="M${100*l.cx/dl.width} ${1000*l.top/dl.height}V${1000*Math.min(l.bottom,dl.height)/dl.height}" stroke="${ink(l.id)}" stroke-width="${l.prominence === 1 ? 2.2 : 1}"${l.prominence === 1 ? '' : ' opacity=".6"'} vector-effect="non-scaling-stroke"/>`
  ).join('') + ages.slice(1).map(a => `<path d="M0 ${1000*a.top/dl.height}h100" stroke="#463321" stroke-width=".6" stroke-dasharray="2 2" vector-effect="non-scaling-stroke"/>`).join('');
  // A few years, as on the ruler: they also show how the scale opens out towards today.
  const yearLabel = (year: number) => { const [n, era] = formatYear(year).split(' '); return `${n}${era === 'BCE' ? '<small class="under">BCE</small>' : year === 1 ? '<small>CE</small>' : ''}`; };
  const marks = [-2999, -999, 1, 1000, 1500, 1800].map(year => yearToY(dl,year));
  const years = document.getElementById('chron-years')!;
  years.innerHTML = marks.map(y => `<span style="top:${pct(y)}">${yearLabel(Math.round(yToYear(dl,y)))}</span>`).join('');
  track.setAttribute('aria-valuemin',String(dl.time.year0));
  track.setAttribute('aria-valuemax',String(dl.time.year1));
  let current = -1, lastYear = NaN;
  function update() {
    const b = viewer.bounds;
    mark.style.top = `${100*b.top/dl.height}%`;
    mark.style.height = `${100*(b.bottom-b.top)/dl.height}%`;
    mark.style.setProperty('--x', `${100*b.left/dl.width}%`);
    mark.style.setProperty('--w', `${100*(b.right-b.left)/dl.width}%`);
    const year = viewer.centerYear;
    if (lastYear === year) return;
    lastYear = year;
    track.setAttribute('aria-valuenow', String(year));
    track.setAttribute('aria-valuetext', formatYear(year));
    const y = yearToY(dl,year);
    const i = ages.findIndex(a => a.bottom > y);
    const index = i < 0 ? ages.length - 1 : i;
    if (index === current) return;
    current = index;
    const age = ages[current]!;
    ageMark.style.top = pct(age.top);
    ageMark.style.height = pct(age.bottom-age.top);
    period.innerHTML = `${esc(age.name)}<small>${esc(plainDates(folio.entries[age.id]!.dates))}</small>`;
    earlier.disabled = current === 0;
    later.disabled = current === ages.length-1;
  }
  function go(by: number) {
    const age = ages[current + by];
    if (!age) return;
    const b = viewer.bounds, cx = (b.left+b.right)/2, cy = (age.top+age.bottom)/2, half = (b.bottom-b.top)/2;
    // Where the camera can stand with the age in the middle, slide there at the same scale. Zoomed far out (or at
    // either end of time), it cannot: then the age comes up to fill the height, so the step is never dead.
    if (cy - half >= 0 && cy + half <= dl.height) { viewer.slideTo(cx, cy); return; }
    const h = age.bottom-age.top, w = h * (b.right-b.left) / (b.bottom-b.top) * .9;
    viewer.flyTo([cx - w/2, age.top, w, h]);
  }
  earlier.onclick = () => go(-1);
  later.onclick = () => go(1);
  period.onclick = () => { if (current >= 0) read(ages[current]!.id); };
  const at = (e: PointerEvent) => {
    const rect = track.getBoundingClientRect();
    return dl.height * (e.clientY - rect.top) / rect.height;
  };
  let offset = 0;
  track.onpointerdown = e => {
    track.setPointerCapture(e.pointerId);
    offset = e.target === mark ? at(e)-yearToY(dl,viewer.centerYear) : 0;
    viewer.seek(at(e)-offset);
  };
  // Hovering shows the year a click would bring to the middle; dragging the window moves it.
  track.onpointermove = e => {
    if (track.hasPointerCapture(e.pointerId)) { viewer.seek(at(e)-offset); hover.classList.remove('on'); return; }
    if (e.pointerType !== 'mouse' || e.target === mark) { hover.classList.remove('on'); return; }
    const y = Math.max(0, Math.min(dl.height, at(e)));
    hover.style.top = pct(y);
    hover.firstElementChild!.innerHTML = yearLabel(Math.round(yToYear(dl, y)));
    hover.classList.add('on');
    // The marks it would touch step aside.
    const px = track.getBoundingClientRect().height / dl.height;
    marks.forEach((m, i) => (years.children[i] as HTMLElement).classList.toggle('near', Math.abs(m - y) * px < 16));
  };
  track.onpointerleave = () => { hover.classList.remove('on'); for (const m of years.children) m.classList.remove('near'); };
  track.onkeydown = e => {
    const {top,bottom} = viewer.bounds;
    const step = (bottom-top)/5;
    const dest: Record<string,number> = { ArrowUp:-step, ArrowDown:step, PageUp:-5*step, PageDown:5*step, Home:-dl.height, End:dl.height };
    if (dest[e.key] === undefined) return;
    e.preventDefault();
    viewer.seek(yearToY(dl,viewer.centerYear) + dest[e.key]!);
  };

  function open() {
    // Keep the portrait, Rome and its neighbours together on the page as the window narrows.
    const canvas = document.getElementById('view')!;
    const rome = folio.lanes.find(l => l.id === 'roman-empire')!;
    const ruler = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--ruler')) || 60;
    const width = canvas.clientWidth - ruler;
    // The frame's region names and lane names take 68 px at the top; the folded year strip the bottom.
    const room = canvas.clientHeight - 68 - document.getElementById('moment')!.offsetHeight;
    // About 1,000 years tall: from the Axial Age's temples to the Migration Period, with most labels large enough to
    // read before the first zoom (at 1,100 years half of them were 5–8 px).
    const scale = Math.max(.052, Math.min(.104, room/10100, width/16700));
    // Leave room west of Rome for the Pax Romana inscription. On a phone frame the coins and portrait.
    const west = Math.min(7750, width/scale * .60);
    viewer.openAt(rome.cx - west + width/(2*scale), yearToY(dl,-43), scale);
  }
  return { open, update };
}
