import { formatYear } from '../../../packages/core/src/dates.ts';
import { yearToY, type DisplayList } from '../../../packages/render/src/displaylist.ts';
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

  // A compressed print of every lane in the same vertical projection as the chart.
  track.querySelector('svg')!.innerHTML = folio.lanes.map(l =>
    `<path d="M${100*l.cx/dl.width} ${1000*l.top/dl.height}V${1000*l.bottom/dl.height}" stroke="${ink(l.id)}" stroke-width="${l.prominence === 1 ? 2.4 : 1.1}"/>`
  ).join('') + ages.map(a => `<path d="M0 ${1000*a.top/dl.height}h100" stroke="#463321" stroke-width=".8"/>`).join('');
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
    period.innerHTML = `${esc(age.name)}<small>${esc(plainDates(folio.entries[age.id]!.dates))}</small>`;
    earlier.disabled = current === 0;
    later.disabled = current === ages.length-1;
  }
  function go(by: number) {
    const age = ages[current + by];
    if (!age) return;
    const b = viewer.bounds;
    viewer.slideTo((b.left+b.right)/2, (age.top+age.bottom)/2);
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
  track.onpointermove = e => { if (track.hasPointerCapture(e.pointerId)) viewer.seek(at(e)-offset); };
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
    const width = canvas.clientWidth - (canvas.clientWidth < 720 ? 56 : 78);
    const room = canvas.clientHeight - 80 - document.getElementById('moment')!.offsetHeight;
    const scale = Math.max(.052, Math.min(.104, room/11200, width/16700));
    // Leave room west of Rome for the Pax Romana inscription. On a phone frame the coins and portrait.
    const west = Math.min(7750, width/scale * .60);
    viewer.openAt(rome.cx - west + width/(2*scale), yearToY(dl,-43), scale);
  }
  return { open, update };
}
