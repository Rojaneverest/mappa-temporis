import type { Folio, FolioEntry } from '../../../packages/render/src/folio.ts';
import { amp, esc, inEras, plainDates, plateUrl } from './words.ts';
import { illustrated, portraits } from './collection.ts';
import { inspect } from './inspect.ts';
import { compare, type Excerpt } from './compare.ts';

const page = document.getElementById('museum')!;
const atlas = document.getElementById('atlas')!;
const mast = document.getElementById('mast')!;
const menu = document.getElementById('menu')!;
const arrow = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.4" aria-hidden="true"><path d="M1 12h21M15 5l7 7-7 7"/></svg>';
const diagonal = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="M5 19L19 5M5 5h14v14"/></svg>';
const tag = (text: string) => `<div class="rubric">${text}</div>`;
const number = (n: number) => String(n).padStart(2, '0');
const dates = (e: FolioEntry) => inEras(plainDates(e.dates));
const objUrl = (e: FolioEntry, target = Infinity) => {
  const sizes = e.image!.sizes;
  return `${import.meta.env.BASE_URL}img/${e.picture ?? e.id}/${sizes.find(s => s >= target) ?? sizes.at(-1)}.webp`;
};

let featured = 0;

function portrait() {
  const [id, title, date, ink] = portraits[featured]!;
  return `<a href="#object=${id}" aria-label="Inspect ${title}" style="--disk:${ink}">
    <div class="medallion">
      <svg viewBox="-106 -106 212 212" aria-hidden="true">
        <circle r="101" fill="none" stroke="currentColor" stroke-width=".18"/>
        ${Array.from({length:120}, (_, i) => `<path transform="rotate(${i*3})" d="M0 -101v-${i%10 ? 1.5 : 4}" stroke="currentColor" stroke-width=".3"/>`).join('')}
      </svg>
    </div>
    <img fetchpriority="high" src="${import.meta.env.BASE_URL}img/${id}/1024.webp" alt="${title}">
    <span class="portrait-label"><i>${number(featured + 1)} &nbsp; / &nbsp; ${title} &nbsp; · &nbsp; ${inEras(date)}</i> ${diagonal}</span>
  </a>`;
}

function home(last: string | null) {
  page.innerHTML = `<div class="frontispiece">
    <div class="introduction">
      <div class="title-leaf">
        ${tag('An atlas of world history')}
        <h1>Mappa<br><i>Temporis</i></h1>
        <p>Explore twelve thousand years of human history on one continuous timeline.</p>
        <div class="actions"><a class="primary" href="${last ? '#resume' : '#timeline'}">${last ? 'Resume timeline' : 'Open the timeline'} ${arrow}</a>
        <a class="text-link" href="#collection">Browse the collection</a></div>
      </div>
      <div class="showpiece">
        <div aria-live="polite">${portrait()}</div>
        <div class="turn"><button aria-label="Previous featured object">${arrow}</button><button aria-label="Next featured object">${arrow}</button></div>
      </div>
    </div>
    <nav class="portals" aria-label="Ways into the atlas">
      ${[['Compare empires','Rome and Han China','compare=117'],['Explore an object','A king from Nineveh','object=akkadian-head'],['Follow an idea','The journey of paper','follow=paper']].map(([t,n,a],i) =>
        `<a href="#${a}">${tag(`0${i+1} &nbsp; / &nbsp; ${t}`)}<span>${n}${diagonal}</span></a>`).join('')}
    </nav>
  </div>
  <a class="panorama" href="#chapter=ottoman">
    <img loading="lazy" src="${plateUrl('atm-constantinople',900)}" alt="Constantinople in Melchior Lorck’s Prospect, 1559">
    <div>${tag('Illustrated chapters &nbsp; / &nbsp; 1559')}<h2>Constantinople<br><i>on the Bosporus</i></h2><span class="text-link">Open the Ottoman chapter ${arrow}</span></div>
  </a>`;
  page.querySelectorAll('.turn button').forEach((button,i) => button.addEventListener('click', () => {
    featured = (featured + (i ? 1 : -1) + portraits.length) % portraits.length;
    page.querySelector('.showpiece > div')!.innerHTML = portrait();
  }));
}

function closeMenu() { menu.setAttribute('aria-expanded','false'); mast.classList.remove('expanded'); }
menu.addEventListener('click', () => menu.setAttribute('aria-expanded', String(mast.classList.toggle('expanded'))));
document.addEventListener('click', e => { if (!menu.contains(e.target as Node)) closeMenu(); });
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && mast.classList.contains('expanded')) {
    e.stopImmediatePropagation();
    closeMenu();
    menu.focus();
  }
}, true);

function show(section: string, title: string) {
  const chart = section === 'timeline';
  atlas.inert = !chart;
  page.hidden = chart;
  document.body.dataset.section = section;
  document.getElementById('scale-tools')!.hidden = !chart;
  for (const link of mast.querySelectorAll('nav a')) {
    const tab = ({object:'collection',chapter:'chapters'} as Record<string,string>)[section] ?? section;
    if (link.getAttribute('href')!.slice(1).split('=')[0] === tab) link.setAttribute('aria-current','page');
    else link.removeAttribute('aria-current');
  }
  document.title = title ? `${title} – Mappa Temporis` : 'Mappa Temporis';
  page.scrollTop = 0;
  closeMenu();
}

export function initialPage(world: boolean) {
  if (!world) document.body.classList.add('sheet-only');
  show('timeline','');
}

export function createMuseum(folio: Folio, excerpt: Excerpt) {
  const entries = Object.values(folio.entries);
  const chronological = (a: FolioEntry, b: FolioEntry) => (a.years?.[0] ?? Infinity) - (b.years?.[0] ?? Infinity);
  const chapters = entries.filter(illustrated).sort(chronological);
  const objects = entries.filter(e => e.kind === 'image' && e.image).sort(chronological);
  const chapter = (id: string) => chapters.find(c => c.id === id);
  const image = (e: FolioEntry) => folio.entries[e.images?.[0] ?? ''];
  function art(e: FolioEntry, lazy = false) {
    const img = image(e);
    const src = e.plate ? plateUrl(e.plate,900) : objUrl(img!,1024);
    const caption = e.plate ? folio.plates[e.plate]!.caption : img!.image!.caption;
    return `<img ${lazy ? 'loading="lazy"' : ''} class="${e.plate ? 'engraving' : 'artifact'}" src="${src}" alt="${esc(caption)}">`;
  }

  function collection(state?: { top: number; name: string; region: string }) {
    show('collection', 'The collection');
    page.innerHTML = `<div class="collection">
      ${tag('The collection &nbsp; / &nbsp; 01')}<h1>Where to begin</h1>
      <div class="paths">
        <a href="#compare=117"><figure>${art(folio.entries['roman-empire']!)}</figure>${tag('01 &nbsp; / &nbsp; A shared year')}<h2><span>Rome <i>&amp;</i> Han China</span> ${arrow}</h2><p>See two empires side by side in 117 CE.</p></a>
        <a href="#object=akkadian-head"><figure>${art(folio.entries.akkad!)}</figure>${tag('02 &nbsp; / &nbsp; An object')}<h2>A king in copper ${arrow}</h2><p>Look closely at a face from ancient Nineveh.</p></a>
        <a href="#chapter=han"><figure>${art(folio.entries.han!)}</figure>${tag('03 &nbsp; / &nbsp; A civilization')}<h2>The Han dynasty ${arrow}</h2><p>Follow four centuries of change in China.</p></a>
      </div>
      <nav class="more-paths">${tag('More ways in')}<a href="#follow=paper">The journey of paper ${diagonal}</a><a href="#chapter=roman-empire">Roman Empire ${diagonal}</a><a href="#chapters">All chapters ${diagonal}</a></nav>
      <section class="catalogue">
        ${tag('The collection &nbsp; / &nbsp; 02')}
        <div class="filters"><h2>Objects in time</h2><input type="search" placeholder="Find an object" aria-label="Find an object"><select aria-label="Region"><option value="">All regions</option>${[...new Set(objects.map(e=>e.region))].sort().map(r=>`<option>${esc(r)}</option>`).join('')}</select></div>
        <p role="status"></p><div class="objects"></div>
      </section>
    </div>`;
    const input = page.querySelector('input')!, region = page.querySelector('select')!;
    const list = () => {
      const matches = objects.filter(e => (!region.value || e.region === region.value) &&
        [e.title,e.laneName,e.dates,e.image!.title,e.region].join(' ').toLowerCase().includes(input.value.trim().toLowerCase()));
      page.querySelector('[role=status]')!.textContent = matches.length ? `${matches.length} ${matches.length === 1 ? 'object' : 'objects'}` : 'No objects found. Try a different name or region.';
      page.querySelector('.objects')!.innerHTML = matches.map(e =>
        `<a href="#object=${e.id}"><figure><img loading="lazy" src="${objUrl(e,512)}" alt=""></figure><i>${dates(e)}</i><h3>${amp(e.title)}</h3></a>`).join('');
    };
    input.oninput = region.onchange = list;
    if (state) { input.value = state.name; region.value = state.region; }
    list();
    if (state) page.scrollTop = state.top;
  }


  function contents() {
    show('chapters','Illustrated chapters');
    page.innerHTML = `<div class="directory">
      <a class="front-plate" href="#chapter=roman-empire"></a>
      <div class="chapter-list">${tag(`${chapters.length} illustrated chapters`)}<h1>Contents</h1>
      ${chapters.map((e,i) => `<a href="#chapter=${e.id}"><small>${number(i+1)}</small><span>${amp(e.title)}</span><i>${dates(e)}</i></a>`).join('')}</div>
    </div>`;
    const plate = page.querySelector<HTMLAnchorElement>('.front-plate')!;
    const preview = (e: FolioEntry) => {
      plate.href = `#chapter=${e.id}`;
      plate.innerHTML = `${tag(`Plate &nbsp; / &nbsp; ${number(chapters.indexOf(e)+1)}`)}${art(e)}<h2>${amp(e.title)} ${arrow}</h2><i>${amp(e.region)}</i>`;
    };
    preview(folio.entries['roman-empire']!);
    page.querySelectorAll('.chapter-list a').forEach((a,i) => {
      for (const event of ['focus','mouseenter']) a.addEventListener(event, () => preview(chapters[i]!));
    });
  }

  function spread(e: FolioEntry) {
    show('chapter', e.title);
    const next = chapters[(chapters.indexOf(e) + 1) % chapters.length]!;
    const img = image(e);
    const caption = e.plate ? folio.plates[e.plate]!.caption : img!.image!.caption;
    page.innerHTML = `<article class="spread">
      <div class="book-leaf left-leaf">
        <p class="inscription" dir="auto">${esc(e.endonym?.text ?? e.region)}</p>
        <h1>${amp(e.title)}</h1><i>${dates(e)}</i>
        <figure>${e.plate ? art(e) : `<a href="#object=${img!.id}">${art(e)}</a>`}<figcaption>${inEras(caption)}</figcaption></figure>
      </div>
      <div class="book-leaf right-leaf">
        <a href="#chapters" class="rubric">Chapters &nbsp; / &nbsp; ${amp(e.region)}</a>
        <p>${inEras(e.note!)}</p>
        <ol>${(e.events ?? []).slice(0,3).map(ev=>`<li><a href="#s=${ev.id}"><b>${inEras(plainDates(ev.dates))}</b><span>${amp(ev.label)}</span></a></li>`).join('')}</ol>
        ${img ? `<a class="specimen" href="#object=${img.id}"><img src="${objUrl(img,128)}" alt="">Inspect ${amp(img.title)} ${diagonal}</a>` : ''}
        <nav><a class="text-link" href="#s=${e.id}">Locate on timeline ${diagonal}</a><a href="#chapter=${next.id}">${amp(next.title)} ${arrow}</a></nav>
      </div>
    </article>`;
  }

  function object(e: FolioEntry) {
    show('object', e.title);
    const index = objects.indexOf(e), img = e.image!, lane = folio.entries[e.laneId];
    const step = (by: number) => `#object=${objects[(index + by + objects.length) % objects.length]!.id}`;
    page.innerHTML = `<article class="exhibition">
      <div class="studio">
        <div class="stage" tabindex="0" aria-label="Object viewer. Zoom with plus and minus, move with arrow keys, reset with zero.">
          <img draggable="false" src="${objUrl(e)}" alt="${esc(img.caption)}">
        </div>
        <div class="inspect-tools"><button aria-label="Zoom out" data-mag="0.67">−</button><button aria-label="Reset zoom" data-mag="0">100%</button><button aria-label="Zoom in" data-mag="1.5">+</button><button aria-label="Expand object" aria-pressed="false" id="expand"><svg width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M2 7V2h5m6 0h5v5m0 6v5h-5m-6 0H2v-5"/></svg></button></div>
      </div>
      <div class="interpretation">
        <nav><a href="#collection" class="rubric">Collection &nbsp; / &nbsp; ${number(index+1)} of ${objects.length}</a>
          <a href="${step(-1)}" aria-label="Previous object">${arrow}</a><a href="${step(1)}" aria-label="Next object">${arrow}</a></nav>
        <div>
          ${tag(`${amp(e.region)} &nbsp; / &nbsp; <span class="object-date">${dates(e)}</span>`)}
          <h1>${amp(e.title)}</h1>
          ${lane ? `<a class="context" href="#${chapter(lane.id) ? 'chapter' : 's'}=${lane.id}">${amp(lane.title)} ${diagonal}</a>` : ''}
          ${e.note || lane?.note ? `<p>${inEras(e.note ?? lane!.note!)}</p>` : ''}
          <a class="text-link" href="#s=${e.id}">Locate on timeline ${arrow}</a>
        </div>
        <footer>${esc(img.credit)}<br>${img.url ? `<a href="${esc(img.url)}" target="_blank" rel="noopener">${esc(img.license)} ${diagonal}</a>` : esc(img.license)}</footer>
      </div>
    </article>`;
    return inspect(page);
  }

  let chapterTop = 0;
  let cleanup: (()=>void) | undefined;
  let catalogueState: { top: number; name: string; region: string } | undefined;
  return (last: string | null, first = false) => {
    cleanup?.();
    cleanup = undefined;
    if (page.querySelector('.directory')) chapterTop = page.scrollTop;
    if (page.querySelector('.catalogue')) {
      catalogueState = { top: page.scrollTop, name: page.querySelector('input')!.value, region: page.querySelector('select')!.value };
    }
    const hash = location.hash.slice(1), params = new URLSearchParams(hash);
    const c = chapter(params.get('chapter') ?? ''), obj = objects.find(e => e.id === params.get('object'));
    if (hash === 'gallery') {
      show('home','');
      if (!first || !page.querySelector('.frontispiece')) home(last);
    } else if (hash === 'collection') {
      collection(catalogueState);
    } else if (hash === 'chapters') { contents(); page.scrollTop = chapterTop; }
    else if (c) spread(c);
    else if (obj) cleanup = object(obj);
    else if (params.has('compare')) {
      show('compare', 'Rome and Han China');
      cleanup = compare(page, folio, excerpt, Number(params.get('compare')));
    } else {
      show('timeline','');
      page.replaceChildren();
      return false;
    }
    if (!first) page.focus({preventScroll:true});
    return true;
  };
}

