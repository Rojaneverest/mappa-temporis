import type { Folio, FolioEntry } from '../../../packages/render/src/folio.ts';
import type { Viewer } from './viewer.ts';
import { formatYear, toAstronomical } from '../../../packages/core/src/dates.ts';
import { interval, type Span } from './interval.ts';
import { esc, plainDates, plateUrl } from './words.ts';
import { SHUT } from './marks.ts';
import './discover.css';

// Stable targets from the original six-ages tour. Each stop uses the current folio for its reading.
const journey = [
  ['era:neolithic','Where did people first begin to farm?'],
  ['gobekli-pillars','Look at the pillars of Göbekli Tepe. What could bring so many people together?'],
  ['era:early-bronze','Follow the first cities along the river valleys.'],
  ['cuneiform-first','How did marks in clay become writing?'],
  ['great-pyramid','What could a kingdom organize on the banks of the Nile?'],
  ['sanxingdui-masks','What did the bronze workers of Sanxingdui make?'],
  ['era:classical','Which civilizations grew at the same time?'],
  ['buddha','Follow the origins of Buddhism in South Asia.'],
  ['augustus','Find the point where the Roman Republic becomes an empire.'],
  ['era:middle-ages','Which parts of the Roman world continued?'],
  ['hijra','Why does a journey mark the start of a calendar?'],
  ['black-death-europe','How did the routes of trade carry disease?'],
  ['era:early-modern','Watch the scale of years widen.'],
  ['gutenberg','What changed when books could be made in large numbers?'],
  ['columbus-lands','Trace the connections across the Atlantic after 1492.'],
  ['era:industrial','Look for the revolutions that changed who held power.'],
  ['watt','How did steam change the places people worked?'],
  ['moon-landing','Look back from the Moon to the earliest marks on the chart.'],
  ['era:contemporary','Which of these changes happened in your lifetime?'],
] as const;

type Actions = {
  open(id:string):void; year(year:number):void; follow(id:string):void;
  overview():void; current():string|null;
};
type Dated = FolioEntry & { years:Span };
type Point = Pick<Dated,'id'|'title'|'dates'|'years'>;
const name = (e:Point | FolioEntry) => esc(e.title);
const date = (e:Point | FolioEntry) => esc(plainDates(e.dates));
const year = (n:number) => formatYear(n,{forceEra:true});
const label = (e:Point | FolioEntry) => `${name(e)} <small>${date(e)}</small>`;

export function discoveries(folio:Folio, viewer:Viewer, actions:Actions) {
  const dialog = document.querySelector<HTMLDialogElement>('#discoveries')!;
  const trigger = document.getElementById('discover')!;
  trigger.hidden = false;
  const entries = Object.values(folio.entries);
  const dated = entries.filter((e): e is Dated => !!e.years && e.drawn);
  const features = dated.filter(e => e.kind === 'lane' && e.plate && e.note);
  const picks = dated.filter(e => e.kind === 'event' && e.note);
  const stops = journey.filter(([id])=>folio.entries[id]);
  const body = document.querySelector<HTMLElement>('#folio .body')!;
  let stop = -1;
  const close = () => { if (dialog.open) dialog.close(); };
  function visit(index:number) {
    const item = stops[index];
    if (!item) return;
    stop = index;
    close();
    actions.open(item[0]);
    const banner = document.createElement('div');
    banner.className = 'journey-stop';
    banner.innerHTML = `<nav><button data-prev ${index ? '' : 'disabled'}>← Previous</button>
      <button data-list>${index+1} of ${stops.length}</button><button data-next>${index+1 === stops.length ? 'Finish' : 'Next →'}</button></nav>
      <p>${esc(item[1])}</p>`;
    banner.querySelector('[data-prev]')!.addEventListener('click',()=>visit(index-1));
    banner.querySelector('[data-list]')!.addEventListener('click',()=>{ tour(); dialog.showModal(); });
    banner.querySelector('[data-next]')!.addEventListener('click',()=>{
      if (index+1 < stops.length) visit(index+1);
      else { banner.remove(); stop = -1; }
    });
    body.prepend(banner);
    body.scrollTop = 0;
    banner.querySelector<HTMLButtonElement>('[data-next]')!.focus({preventScroll:true});
  }
  function render(title:string, html:string, back=true) {
    dialog.innerHTML = `<header><button data-back ${back?'':'disabled'}>${back?'← Discover':'Mappa Temporis'}</button>
      <button aria-label="Close discoveries" data-close>${SHUT}</button></header><h2>${title}</h2>${html}`;
    dialog.scrollTop = 0;
    dialog.querySelector('[data-back]')!.addEventListener('click',home);
    dialog.querySelector('[data-close]')!.addEventListener('click',close);
    dialog.querySelectorAll<HTMLButtonElement>('[data-open]').forEach(b=>b.onclick=()=>{close();actions.open(b.dataset.open!);});
    dialog.querySelectorAll<HTMLButtonElement>('[data-stop]').forEach(b=>b.onclick=()=>visit(Number(b.dataset.stop)));
    dialog.querySelector<HTMLButtonElement>('[data-close]')!.focus({preventScroll:true});
  }
  function tour() {
    render('Twelve thousand years',`<p>From the first farmers to the present, in ${stops.length} stops.</p>
      ${stops.map(([id],i)=>`<button class="dis-row" data-stop="${i}"><i>${String(i+1).padStart(2,'0')}</i><span>${label(folio.entries[id]!)}</span></button>`).join('')}`);
  }
  function home() {
    const now = new Date();
    const day = Math.floor(Date.UTC(now.getFullYear(),now.getMonth(),now.getDate())/86400000);
    const feature = features[day%features.length]!;
    const center = viewer.centerYear;
    render('Discover',`<button class="dis-print" data-open="${feature.id}">
      <img src="${plateUrl(feature.plate!,640)}" alt="${esc(folio.plates[feature.plate!]!.caption)}">
      <small>Today’s selection · ${date(feature)}</small><strong>${name(feature)} ↗</strong></button>
      <button class="dis-row" id="surprise">Surprise me <i>↗</i></button>
      <button class="dis-row" id="near">Elsewhere around ${year(center)} <i>↗</i></button>
      <button class="dis-row" id="connections">In the same year <i>→</i></button>
      <button class="dis-row" id="measure">Measure time &amp; overlap <i>→</i></button>
      <button class="dis-row" id="tour">Twelve thousand years <small>${stops.length} stops →</small></button>
      ${stop >= 0 ? `<button class="dis-row" data-stop="${stop}">Resume at stop ${stop+1} ↗</button>` : ''}
      <button class="dis-row" id="paper-journey">How paper travelled <small>Follow the thread ↗</small></button>
      <button class="dis-row" id="whole">See all of time <i>↗</i></button>
      <button class="dis-row" id="full">${document.fullscreenElement?'Exit fullscreen':'Fullscreen'} <i>⤢</i></button>`,false);
    const bind = (id:string,fn:()=>void) => dialog.querySelector('#'+id)!.addEventListener('click',fn);
    bind('tour',tour);
    bind('surprise',()=>{close();actions.open(picks[Math.floor(Math.random()*picks.length)]!.id);});
    bind('near',()=>{close();actions.year(center);});
    bind('measure',measure);
    bind('connections',connections);
    bind('whole',()=>{close();actions.overview();});
    bind('paper-journey',()=>{close();actions.follow('paper');});
    const full = dialog.querySelector<HTMLButtonElement>('#full')!;
    full.hidden = !document.fullscreenEnabled;
    bind('full',async()=>{
      try {
        if (document.fullscreenElement) await document.exitFullscreen();
        else await document.documentElement.requestFullscreen();
        close();
      } catch { full.textContent = 'Fullscreen unavailable'; }
    });
  }
  trigger.onclick = ()=>{home();dialog.showModal();};
  dialog.addEventListener('click', e=>{
    const r = dialog.getBoundingClientRect();
    if (e.target===dialog && (e.clientX<r.left || e.clientY<r.top || e.clientX>r.right || e.clientY>r.bottom)) close();
  });
  window.addEventListener('hashchange',close);


  function connections() {
    const pairs = [
      ['declaration','futa-toro'], ['panama-canal','sarajevo'], ['moon-landing','may-13'],
    ];
    render('In the same year',`<p>Two places on the same line of the atlas. Choose an event to visit it or a year to see the wider world.</p>
      ${pairs.map(ids=>{
        const at = folio.entries[ids[0]!]!.years![0];
        return `<button class="shared-date" data-year="${at}">${year(at)} ↗</button>${ids.map(id=>{
          const e=folio.entries[id]!;
          return `<button class="dis-row" data-open="${id}"><span><small>${esc(e.region)}</small>${name(e)}</span><i>↗</i></button>`;
        }).join('')}`;
      }).join('')}`);
    dialog.querySelectorAll<HTMLButtonElement>('[data-year]').forEach(b=>b.onclick=()=>{close();actions.year(Number(b.dataset.year));});
  }

  const points = new Map<string,Point>(dated.map(e=>[e.id,e]));
  let pair = ['roman-empire','han'];
  function measure() {
    const current = actions.current();
    if (current && dated.some(e=>e.id===current) && !pair.includes(current)) pair[0] = current;
    render('Measure time',`<p>Choose two years, people, civilizations or events. Compare their dates on a shared scale.</p>
      <div id="interval"></div><div class="examples"><small>Try a pairing</small>
      <button>Rome and Han China</button><button>Cleopatra’s death and the Moon landing</button>
      <button>Cleopatra’s death and the Great Pyramid</button></div>`);
    const area = dialog.querySelector<HTMLElement>('#interval')!;
    const examples = [['roman-empire','han'],['cleopatra-dies','moon-landing'],['cleopatra-dies','great-pyramid']];
    dialog.querySelectorAll<HTMLButtonElement>('.examples button').forEach((b,i)=>b.onclick=()=>{pair=[...examples[i]!];draw();});
    function choose(i:number) {
      area.innerHTML = `<input type="search" placeholder="Name, event or year" aria-label="Name, event or year">
        <button id="cancel-pick">Cancel</button><div id="matches"></div>`;
      const input = area.querySelector('input')!;
      const matches = area.querySelector<HTMLElement>('#matches')!;
      area.querySelector('#cancel-pick')!.addEventListener('click',draw);
      const list = ()=>{
        const q = input.value.trim().toLowerCase().replace(/^rome$/, 'roman');
        const hits = dated.filter(e=>e.id!==pair[1-i] && e.title.toLowerCase().includes(q))
          .sort((a,b)=>a.title.toLowerCase().indexOf(q)-b.title.toLowerCase().indexOf(q) || a.title.length-b.title.length).slice(0,18);
        const options: Point[] = hits;
        const typed = q.replaceAll(',','').match(/^([1-9]\d{0,4})\s*(bce?|ce|ad)?$/);
        if (typed) {
          const n = toAstronomical(Number(typed[1]),typed[2]?.startsWith('b')?'BCE':'CE');
          if (n >= -9999 && n <= new Date().getFullYear()) {
            options.unshift({id:`year:${n}`,title:year(n),dates:'Calendar year',years:[n,n]});
          }
        }
        matches.innerHTML = options.map(e=>`<button class="dis-row">${label(e)}</button>`).join('') || 'No match. Try a shorter name.';
        matches.querySelectorAll('button').forEach((b,j)=>b.onclick=()=>{const choice=options[j]!; points.set(choice.id,choice); pair[i]=choice.id; draw();});
      };
      input.oninput = list;
      input.onkeydown = e=>{if(e.key==='Enter')matches.querySelector('button')?.click();};
      input.focus();
      list();
    }
    function draw() {
      const a = points.get(pair[0]!)!, b = points.get(pair[1]!)!;
      const {start,end,years,overlaps} = interval(a.years,b.years);
      const first = Math.min(...a.years,...b.years), span = Math.max(1,Math.max(...a.years,...b.years)-first);
      const amount = `${years.toLocaleString('en-US')} ${years===1?'year':'years'}`;
      const verdict = overlaps ? years ? `${amount} of overlap` : `Together in ${year(start)}` : `${amount} apart`;
      const estimate = [a,b].some(e=>/c\.|century|ca\./i.test(e.dates));
      area.innerHTML = `${[a,b].map(e=>`<button class="dis-row" data-edit><span>${label(e)}</span><i>Change</i></button>`).join('')}
        <figure>${[a,b].map(e=>`<div><b style="left:${100*(e.years[0]-first)/span}%;width:${100*(e.years[1]-e.years[0])/span}%"></b></div>`).join('')}
        <figcaption>${estimate?'About ':''}${verdict}</figcaption>
        ${years?`<small>${year(Math.min(start,end))} – ${year(Math.max(start,end))}</small>`:''}</figure>
        ${[a,b].map(e=>`<button class="dis-row" data-see>${name(e)} <i>↗</i></button>`).join('')}`;
      area.querySelectorAll<HTMLButtonElement>('[data-edit]').forEach((button,i)=>button.onclick=()=>choose(i));
      area.querySelectorAll<HTMLButtonElement>('[data-see]').forEach((button,i)=>button.onclick=()=>{
        const item = i ? b : a;
        close();
        if (item.id.startsWith('year:')) actions.year(item.years[0]);
        else actions.open(item.id);
      });
    }
    draw();
  }
}
