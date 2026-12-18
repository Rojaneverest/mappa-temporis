// The index: one sheet, hung from the rose, set like an atlas's contents page. Find a name or a year; look through a
// lens; follow a thread; mark an age. Point at a line and the brush passes over it, and its engraving comes out of the
// paper below.
import type { DisplayList } from '../../../packages/render/src/displaylist.ts';
import type { Folio, FolioEntry } from '../../../packages/render/src/folio.ts';
import { formatYear } from '../../../packages/core/src/dates.ts';
import { inked } from './inks.ts';
import { GLASS, RULE, SHUT, TICK, word } from './marks.ts';
import { Search, typedYear } from './search.ts';
import { amp, esc, firstSentences, inEras, plainDates, plateUrl } from './words.ts';

export type Tab = 'lenses' | 'threads' | 'time';
type Lens = NonNullable<DisplayList['lenses']>[number];
const TABS: [Tab, string, string][] = [['lenses', 'Lenses', 'K'], ['threads', 'Threads', 'T'], ['time', 'Ages', 'L']];

export interface ContentsState { lens: string | null; threads: ReadonlySet<string>; engravings: boolean; born: number | null; only: string | null; age: string | null }

export class Contents {
  private el: HTMLElement;
  private input: HTMLInputElement;
  private found: HTMLElement;
  private pages: HTMLElement;
  private say: HTMLElement;
  private plate: HTMLElement;
  private dl: DisplayList;
  private folio: Folio;
  private search: Search;
  private tab: Tab = 'lenses';
  private hits: (FolioEntry | number)[] = [];
  private active = 0;
  private years = { first: 0, last: 0 };
  private marksOf: (e: FolioEntry) => string;
  state: ContentsState = { lens: null, threads: new Set(), engravings: true, born: null, only: null, age: null };

  onLens: (id: string | null) => void = () => {};
  onOnly: (color: string | null) => void = () => {};
  onThread: (id: string) => void = () => {};
  onPick: (id: string) => void = () => {};
  onYear: (year: number) => void = () => {};
  /** An age is marked on the chart, or taken off; its page is asked for separately. */
  onAge: (id: string) => void = () => {};
  onRead: (id: string) => void = () => {};
  onCredits: () => void = () => {};
  onEngravings: (on: boolean) => void = () => {};
  /** A typed year of birth; returns false if it can't be one. */
  onBorn: (text: string) => boolean = () => false;
  onToggle: (open: boolean) => void = () => {};
  /** Called when the page shown may need another height. */
  onPage: () => void = () => {};

  constructor(el: HTMLElement, dl: DisplayList, folio: Folio, colorOf: (e: FolioEntry) => string, years: { first: number; last: number }) {
    this.el = el;
    this.dl = dl;
    this.folio = folio;
    this.years = years;
    this.search = new Search(folio);
    this.marksOf = (e) => mark(e, colorOf(e));
    el.innerHTML = `
      <form class="find" role="search">${GLASS}
        <input type="text" inputmode="search" enterkeyhint="go" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="Find a name, place or year" aria-label="Find a name, a place or a year" role="combobox" aria-expanded="false" aria-controls="found">
        <button type="button" class="word quiet clear" hidden><span>clear${RULE}</span></button></form>
      <button type="button" class="shut" aria-label="Close the index" title="Close the index (Esc)">${SHUT}</button>
      <div id="found" role="listbox" aria-label="Found"></div>
      <div class="contents">
        <div class="tabs" role="tablist">${TABS.map(([id, name, key]) => `<button type="button" role="tab" id="tab-${id}" data-tab="${id}" title="${name} (${key})">${name}${RULE}</button>`).join('')}</div>
        <div class="page" role="tabpanel"></div>
        <p class="say" aria-live="polite"></p>
        <div class="under"></div>
        <figure class="plate" aria-hidden="true"></figure>
        <footer><button type="button" class="switch" role="switch" data-engravings>Engravings in the paper${TICK}</button><p>Every picture names its source. <button type="button" class="credit-link" data-credits>Credits</button></p></footer>
      </div>`;
    this.input = el.querySelector('input')!;
    this.found = el.querySelector('#found')!;
    this.pages = el.querySelector('.page')!;
    this.say = el.querySelector('.say')!;
    this.plate = el.querySelector('.plate')!;
    const clear = el.querySelector<HTMLButtonElement>('.clear')!;
    this.input.addEventListener('input', () => this.run());
    this.input.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown') { e.preventDefault(); this.move(1); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); this.move(-1); }
    });
    el.querySelector('form')!.addEventListener('submit', (e) => { e.preventDefault(); this.take(this.hits[this.active]); });
    clear.addEventListener('click', () => { this.clear(); this.input.focus(); });
    el.querySelector('.shut')!.addEventListener('click', () => this.toggle(false));
    this.found.addEventListener('click', (e) => {
      const i = (e.target as HTMLElement).closest<HTMLElement>('[data-hit]')?.dataset.hit;
      if (i !== undefined) this.take(this.hits[Number(i)]);
    });
    this.found.addEventListener('pointermove', (e) => {
      const i = Number((e.target as HTMLElement).closest<HTMLElement>('[data-hit]')?.dataset.hit ?? NaN);
      if (Number.isNaN(i) || i === this.active) return;
      this.active = i;
      this.found.querySelectorAll('[data-hit]').forEach((h, k) => h.setAttribute('aria-selected', String(k === i)));
    });
    const tabs = el.querySelector<HTMLElement>('.tabs')!;
    tabs.addEventListener('click', (e) => {
      const t = (e.target as HTMLElement).closest<HTMLElement>('[data-tab]')?.dataset.tab as Tab | undefined;
      if (t) this.show(t);
    });
    tabs.addEventListener('keydown', (e) => {
      const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0, all = TABS.map(([id]) => id);
      if (!d) return;
      e.stopPropagation();
      this.show(all[(all.indexOf(this.tab) + d + 3) % 3]!);
      el.querySelector<HTMLElement>(`#tab-${this.tab}`)!.focus();
    });
    this.pages.addEventListener('click', (e) => {
      const t = (e.target as HTMLElement).closest<HTMLElement>('[data-lens], [data-thread], [data-age], [data-unborn]');
      if (!t) return;
      if (t.dataset.lens) this.onLens(this.state.lens === t.dataset.lens ? null : t.dataset.lens);
      else if (t.dataset.thread) this.onThread(t.dataset.thread);
      else if (t.dataset.age) this.onAge(t.dataset.age);
      else this.onBorn('');
    });
    el.querySelector('.under')!.addEventListener('click', (e) => {
      const c = (e.target as HTMLElement).closest<HTMLElement>('[data-only]')?.dataset.only;
      if (c) this.onOnly(this.state.only === c ? null : c);
      const read = (e.target as HTMLElement).closest<HTMLElement>('[data-read]')?.dataset.read;
      if (read) this.onRead(read);
    });
    this.pages.addEventListener('submit', (e) => {
      e.preventDefault();
      const field = this.pages.querySelector<HTMLInputElement>('#born')!;
      const ok = this.onBorn(field.value);
      field.setAttribute('aria-invalid', String(!ok));
      if (!ok) this.tell(`Type a year between ${years.last - 120} and ${years.last - 1}.`);
    });
    // What a line is about is said once, under the list, for the line pointed at; its engraving follows a moment later.
    let wait = 0;
    const point = (e: Event) => {
      const row = (e.target as HTMLElement).closest<HTMLElement>('[data-say]');
      this.tell(row?.dataset.say);
      clearTimeout(wait);
      wait = window.setTimeout(() => this.picture(row?.dataset.plate), 70);
    };
    this.pages.addEventListener('pointerover', point);
    this.pages.addEventListener('focusin', point);
    this.pages.addEventListener('pointerleave', () => { clearTimeout(wait); this.tell(); this.picture(); });
    this.pages.addEventListener('scroll', () => this.edge());
    el.querySelector('[data-credits]')!.addEventListener('click', () => this.onCredits());
    el.querySelector('[data-engravings]')!.addEventListener('click', () => this.onEngravings(!this.state.engravings));
    this.toggle(false);
  }

  get open(): boolean { return this.el.classList.contains('open'); }

  toggle(open = !this.open, tab?: Tab) {
    if (tab) this.tab = tab;
    this.el.classList.toggle('open', open);
    this.el.inert = !open;
    if (open) this.render();
    this.onToggle(open);
  }

  /** Open on the field, ready to type. */
  focus() {
    this.toggle(true);
    this.input.focus();
    this.input.select();
  }

  show(tab: Tab) {
    this.tab = tab;
    this.render();
    this.pages.scrollTop = 0;
  }
  get page(): Tab { return this.tab; }
  /** The height the open page cannot do without (an engraving takes only what is left). */
  get height(): number {
    const of = (s: string) => this.el.querySelector<HTMLElement>(s)!.offsetHeight;
    if (this.el.classList.contains('finding')) return of('.find') + 350; // seven finds
    // The threads and the ages are long lists: there the world map steps aside for their pictures.
    return of('.find') + of('.tabs') + this.pages.scrollHeight + of('.say') + 12 + of('.under') + of('footer') + (this.tab === 'lenses' ? 0 : 150);
  }

  set(state: Partial<ContentsState>) {
    Object.assign(this.state, state);
    if (this.open) this.render();
  }

  // ------------------------------------------------------------------ finding
  private run() {
    const q = this.input.value, year = typedYear(q);
    this.hits = [...(year !== null && year >= this.years.first && year <= this.years.last ? [year] : []), ...this.search.find(q)];
    this.active = 0;
    const typing = !!q.trim();
    this.el.classList.toggle('finding', typing);
    this.input.setAttribute('aria-expanded', String(typing));
    (this.el.querySelector('.clear') as HTMLElement).hidden = !typing;
    this.renderFound();
    this.found.scrollTop = 0;
  }

  private clear() {
    this.input.value = '';
    this.run();
  }

  /** Escape: first what was typed goes, then the index. */
  back() {
    if (this.input.value) this.clear(); else this.toggle(false);
  }

  private move(d: number) {
    if (!this.hits.length) return;
    this.active = (this.active + d + this.hits.length) % this.hits.length;
    this.renderFound();
    this.found.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
  }

  private take(hit: FolioEntry | number | undefined) {
    if (hit === undefined) return;
    this.input.blur();
    if (typeof hit === 'number') this.onYear(hit); else this.onPick(hit.id);
  }

  private renderFound() {
    const typing = !!this.input.value.trim();
    this.found.innerHTML = !typing ? '' : this.hits.map((h, i) => {
      const [m, title, sub] = typeof h === 'number'
        ? ['<i class="mark year"></i>', inEras(formatYear(h)), 'Everything happening around this year']
        : [this.marksOf(h), esc(h.title), inEras(about(h))];
      return `<button type="button" class="hit" role="option" data-hit="${i}" aria-selected="${i === this.active}" tabindex="-1">${m}<span><b>${title}</b>${sub}</span></button>`;
    }).join('') || '<p class="none">Of that the chart is silent. Try part of the name, or a year.</p>';
  }

  // ------------------------------------------------------------------ the three pages
  private render() {
    for (const t of this.el.querySelectorAll<HTMLElement>('[data-tab]')) {
      const on = t.dataset.tab === this.tab;
      t.setAttribute('aria-selected', String(on));
      t.tabIndex = on ? 0 : -1;
      if (on) this.pages.setAttribute('aria-labelledby', t.id);
    }
    const age = this.state.age ? this.folio.entries[this.state.age] : undefined;
    this.el.dataset.page = this.tab;
    this.pages.innerHTML = this.tab === 'lenses' ? this.lenses() : this.tab === 'threads' ? this.threads() : this.time();
    const lens = this.dl.lenses?.find((l) => l.id === this.state.lens);
    this.el.querySelector('.under')!.innerHTML = this.tab === 'lenses' && lens ? keyOf(lens, this.state.only) : this.tab === 'time' && age ? `<p class="read">${word(`Read about ${amp(/^(The|Classical|Contemporary|Early Modern|Revolutions|World)/.test(age.title) ? age.title : `the ${age.title}`)}`, `data-read="${age.id}"`)}</p>` : '';
    this.el.querySelector('[data-engravings]')!.setAttribute('aria-checked', String(this.state.engravings));
    this.tell();
    this.picture();
    this.onPage();
    this.edge();
  }

  /** A hairline under the list while there is more of it below. */
  private edge() {
    this.pages.classList.toggle('more', this.pages.scrollTop + this.pages.clientHeight < this.pages.scrollHeight - 3);
  }

  private tell(text?: string) {
    const lens = this.dl.lenses?.find((l) => l.id === this.state.lens), age = this.state.age ? this.folio.entries[this.state.age] : undefined;
    this.say.textContent = text ?? (this.tab === 'lenses' ? lens?.note ?? 'A lens lights up one theme and lets the rest of the chart step back.'
      : this.tab === 'threads' ? 'A thread follows one story from place to place.' : age ? firstSentences(age.note ?? '', 124) : 'Mark an age on the chart, or your own years.');
  }

  /** Let an engraving come out of the paper: the one asked for, the chosen lens's, or the page's own. */
  private picture(id?: string) {
    id ??= (this.tab === 'lenses' ? this.dl.lenses?.find((l) => l.id === this.state.lens)?.plate : this.tab === 'time' && this.state.age ? this.folio.entries[this.state.age]?.plate : undefined) ?? this.folio.pages[this.tab];
    if (this.plate.dataset.id === (id ?? '')) return;
    this.plate.dataset.id = id ?? '';
    for (const old of [...this.plate.children]) { old.classList.remove('here'); setTimeout(() => old.remove(), 600); }
    const p = id ? this.folio.plates[id] : undefined;
    if (!p) return;
    const leaf = document.createElement('div'), img = new Image();
    img.className = 'print';
    img.alt = '';
    img.onload = () => leaf.classList.add('here');
    img.src = plateUrl(id!, 640);
    leaf.append(img, Object.assign(document.createElement('p'), { innerHTML: inEras(p.caption) }));
    this.plate.append(leaf);
  }

  private lenses(): string {
    const on = this.state.lens;
    return (this.dl.lenses ?? []).map((l) => `<button type="button" class="row" data-lens="${l.id}" aria-pressed="${l.id === on}" data-say="${esc(l.note)}" data-plate="${l.plate ?? ''}" style="${inked(l.color)}"><i class="patch"></i><span>${amp(l.name)}</span>${l.id === on ? '<em class="off">take off</em>' : ''}</button>`).join('');
  }

  private threads(): string {
    return this.folio.threads.map((t) => {
      const on = this.state.threads.has(t.id);
      return `<button type="button" class="row" data-thread="${t.id}" aria-pressed="${on}" data-say="${esc(t.note ?? '')}" data-plate="${t.plate ?? ''}" style="${inked(t.color)}"><i class="dots"></i><span>${amp(t.name)}</span>${on ? '<em class="off">take off</em>' : ''}</button>`;
    }).join('');
  }

  private time(): string {
    const ages = Object.values(this.folio.entries).filter((e) => e.kind === 'era').sort((a, b) => a.box[1] - b.box[1]);
    const born = this.state.born;
    return ages.map((e) => `<button type="button" class="row age" data-age="${e.id}" aria-pressed="${e.id === this.state.age}" data-say="${esc(firstSentences(e.note ?? '', 124))}" data-plate="${e.plate ?? ''}" style="${inked(e.color ?? '#6B5F55')}"><i class="patch"></i><span>${amp(e.title)}</span>${e.id === this.state.age ? '<em class="off">take off</em>' : `<small>${inEras(plainDates(e.dates))}</small>`}</button>`).join('')
      + `<form class="row life${born ? ' on' : ''}" style="${inked('#B8392D')}" data-say="Your years, marked across the whole chart. They stay in this browser."><i class="patch"></i><label for="born">Your lifetime</label>${born
        ? `<small>${born} – today</small>${word('take off', 'data-unborn')}<input id="born" type="hidden" value="${born}">`
        : `<input id="born" inputmode="numeric" maxlength="4" autocomplete="off" placeholder="year of birth" aria-label="Year of birth"><button type="submit" class="word"><span>mark it${RULE}</span></button>`}</form>`;
  }
}

/** The colour key of a lens that recolours the states: press a colour to see it alone. */
export function keyOf(l: Lens, only: string | null): string {
  if (!l.forms?.length) return '';
  const mid = Math.ceil(l.forms.length / 2);
  return `<div class="key" role="group" aria-label="What the colours mean">${[l.forms.slice(0, mid), l.forms.slice(mid)].map((half) => `<div>${half.map((f) => `<button type="button" data-only="${f.color}" aria-pressed="${only === f.color}" ${only && only !== f.color ? 'class="out"' : ''} title="${esc(f.note)}" style="--c:${f.color}"><i class="patch"></i>${esc(f.name)}</button>`).join('')}</div>`).join('')}</div>`;
}

/** For lists: what kind of thing this is, in its own ink, with the signs the chart uses. */
export function mark(e: FolioEntry, color: string): string {
  if (e.image) return `<img class="mark" src="${import.meta.env.BASE_URL}img/${esc(e.picture ?? e.id)}/128.webp" alt="" loading="lazy">`;
  const sign = { person: '<i class="life"></i>', voice: '<i class="voice">“</i>', thread: '<i class="dots"></i>', event: '<i class="patch s"></i>', daily: '<i class="patch s"></i>' }[e.kind as string] ?? '<i class="patch"></i>';
  return `<i class="mark" style="--c:${color}">${sign}</i>`;
}
/** A line saying when and where, in words rather than categories. */
export function about(e: FolioEntry): string {
  const dates = plainDates(e.dates);
  if (e.kind === 'lane') return `${e.region}, ${dates}`;
  if (e.kind === 'person') return `${e.role ? e.role[0]!.toUpperCase() + e.role.slice(1) : 'A life'}, ${dates}`;
  if (e.kind === 'thread') return `A thread, ${dates}`;
  if (e.kind === 'conflict') return `A war, ${dates}`;
  if (e.kind === 'movement' || e.kind === 'zone' || e.kind === 'era') return dates;
  return e.laneName ? `${dates}, ${e.laneName}` : dates;
}
