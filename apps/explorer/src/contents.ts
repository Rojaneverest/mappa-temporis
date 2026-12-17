// The index: one sheet, hung from the corner of the frame, that holds every way into the chart. Find a name or a
// year; look through a lens; follow a thread; jump to an age. Its rows are slices of a lane: they swell when
// pointed at, as lanes on the chart do, and each shows when in time its story happens.
import { yearToY, type DisplayList } from '../../../packages/render/src/displaylist.ts';
import type { Folio, FolioEntry } from '../../../packages/render/src/folio.ts';
import { formatYear } from '../../../packages/core/src/dates.ts';
import { letteringOn } from './inks.ts';
import { plainDates } from './panel.ts';
import { Search, typedYear } from './search.ts';

export type Tab = 'lenses' | 'threads' | 'time';
type Lens = NonNullable<DisplayList['lenses']>[number];
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const ink = (c: string) => `--c:${c};--on:${letteringOn(c)}`;
/** Width and height of the little pictures of time at the end of a row. */
const TW = 92, TH = 16;

export interface ContentsState { lens: string | null; threads: ReadonlySet<string>; engravings: boolean; born: number | null; only: string | null }

export class Contents {
  private el: HTMLElement;
  private input: HTMLInputElement;
  private found: HTMLElement;
  private pages: HTMLElement;
  private say: HTMLElement;
  private dl: DisplayList;
  private folio: Folio;
  private search: Search;
  private tab: Tab = 'lenses';
  private hits: (FolioEntry | number)[] = [];
  private active = 0;
  private years = { first: 0, last: 0 };
  private marksOf: (e: FolioEntry) => string;
  /** When each lens's marks fall: a row of strokes, one per stretch of the chart. */
  private whenLens = new Map<string, string>();
  state: ContentsState = { lens: null, threads: new Set(), engravings: true, born: null, only: null };

  onLens: (id: string | null) => void = () => {};
  onOnly: (color: string | null) => void = () => {};
  onThread: (id: string) => void = () => {};
  onPick: (id: string) => void = () => {};
  onYear: (year: number) => void = () => {};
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
    this.search = new Search(folio);
    this.marksOf = (e) => mark(e, colorOf(e));
    this.readLensTimes();
    el.innerHTML = `
      <form class="find" role="search"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10" cy="10" r="6.5"/><path d="M15 15l6 6"/></svg>
        <input type="text" inputmode="search" enterkeyhint="go" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="Find a name, a place, a year" aria-label="Find a name, a place or a year" role="combobox" aria-expanded="false" aria-controls="found">
        <button type="button" class="clear" aria-label="Clear" hidden>${CROSS}</button><kbd aria-hidden="true">/</kbd></form>
      <div id="found" role="listbox" aria-label="Found"></div>
      <div class="contents">
        <div class="tabs" role="tablist">${([['lenses', 'Lenses', 'K'], ['threads', 'Threads', 'T'], ['time', 'Time', 'L']] as const).map(([id, name, key]) => `<button type="button" role="tab" id="tab-${id}" data-tab="${id}" title="${name} (${key})">${name}</button>`).join('')}</div>
        <div class="page" role="tabpanel"></div>
        <p class="say" aria-live="polite"></p>
        <div class="under"></div>
        <footer><button type="button" class="switch" role="switch" data-engravings>Engravings of each age<i></i></button><p>Borders on the map by Cliopatria (Seshat), CC BY 4.0. Every picture names its source.</p></footer>
      </div>`;
    this.input = el.querySelector('input')!;
    this.found = el.querySelector('#found')!;
    this.pages = el.querySelector('.page')!;
    this.say = el.querySelector('.say')!;
    const clear = el.querySelector<HTMLButtonElement>('.clear')!;
    this.years = years;
    this.input.addEventListener('input', () => this.run());
    this.input.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown') { e.preventDefault(); this.move(1); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); this.move(-1); }
    });
    el.querySelector('form')!.addEventListener('submit', (e) => { e.preventDefault(); this.take(this.hits[this.active]); });
    clear.addEventListener('click', () => { this.clear(); this.input.focus(); });
    this.found.addEventListener('click', (e) => {
      const i = (e.target as HTMLElement).closest<HTMLElement>('[data-hit]')?.dataset.hit;
      if (i !== undefined) this.take(this.hits[Number(i)]);
    });
    el.querySelector('.tabs')!.addEventListener('click', (e) => {
      const t = (e.target as HTMLElement).closest<HTMLElement>('[data-tab]')?.dataset.tab as Tab | undefined;
      if (t) this.show(t);
    });
    el.querySelector('.tabs')!.addEventListener('keydown', (e) => {
      const d = (e as KeyboardEvent).key === 'ArrowRight' ? 1 : (e as KeyboardEvent).key === 'ArrowLeft' ? -1 : 0, all: Tab[] = ['lenses', 'threads', 'time'];
      if (!d) return;
      e.stopPropagation();
      this.show(all[(all.indexOf(this.tab) + d + 3) % 3]!);
      el.querySelector<HTMLElement>(`#tab-${this.tab}`)!.focus();
    });
    this.pages.addEventListener('click', (e) => {
      const t = (e.target as HTMLElement).closest<HTMLElement>('[data-lens], [data-thread], [data-pick]');
      if (!t) return;
      if (t.dataset.lens) this.onLens(this.state.lens === t.dataset.lens ? null : t.dataset.lens);
      else if (t.dataset.thread) this.onThread(t.dataset.thread);
      else if (t.dataset.pick) this.onPick(t.dataset.pick);
    });
    el.querySelector('.under')!.addEventListener('click', (e) => {
      const c = (e.target as HTMLElement).closest<HTMLElement>('[data-only]')?.dataset.only;
      if (c) this.onOnly(this.state.only === c ? null : c);
    });
    this.pages.addEventListener('submit', (e) => {
      e.preventDefault();
      const field = this.pages.querySelector<HTMLInputElement>('#born')!;
      const ok = this.onBorn(field.value);
      field.setAttribute('aria-invalid', String(!ok));
      if (!ok) this.tell(`Type a year between ${years.last - 120} and ${years.last - 1}.`);
    });
    this.pages.addEventListener('click', (e) => { if ((e.target as HTMLElement).closest('[data-unborn]')) this.onBorn(''); });
    // What a row is about is said once, under the list, for the row pointed at.
    const point = (e: Event) => this.tell((e.target as HTMLElement).closest<HTMLElement>('[data-say]')?.dataset.say);
    this.pages.addEventListener('pointerover', point);
    this.pages.addEventListener('focusin', point);
    this.pages.addEventListener('pointerleave', () => this.tell());
    this.pages.addEventListener('scroll', () => this.edge());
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
  /** The height the open page would like to have. */
  get height(): number {
    const of = (s: string) => this.el.querySelector<HTMLElement>(s)!.offsetHeight;
    if (this.el.classList.contains('finding')) return of('.find') + 350; // seven finds
    return of('.find') + of('.tabs') + this.pages.scrollHeight + of('.say') + 18 + of('.under') + of('footer');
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
        ? [`<i class="mark year"></i>`, formatYear(h), 'Everything happening around this year']
        : [this.marksOf(h), h.title, about(h)];
      return `<button type="button" class="hit" role="option" data-hit="${i}" aria-selected="${i === this.active}" tabindex="-1">${m}<span><b>${esc(title)}</b>${esc(sub)}</span></button>`;
    }).join('') || '<p class="none">Nothing by that name. Try part of it, or a year.</p>';
  }

  // ------------------------------------------------------------------ the three pages
  private render() {
    for (const t of this.el.querySelectorAll<HTMLElement>('[data-tab]')) {
      const on = t.dataset.tab === this.tab;
      t.setAttribute('aria-selected', String(on));
      t.tabIndex = on ? 0 : -1;
      if (on) this.pages.setAttribute('aria-labelledby', t.id);
    }
    this.el.dataset.page = this.tab;
    this.pages.innerHTML = this.tab === 'lenses' ? this.lenses() : this.tab === 'threads' ? this.threads() : this.time();
    const lens = this.dl.lenses?.find((l) => l.id === this.state.lens);
    this.el.querySelector('.under')!.innerHTML = this.tab === 'lenses' && lens ? keyOf(lens, this.state.only) : '';
    this.el.querySelector('[data-engravings]')!.setAttribute('aria-checked', String(this.state.engravings));
    this.tell();
    this.onPage();
    this.edge();
  }

  /** A hairline under the list while there is more of it below. */
  private edge() {
    this.pages.classList.toggle('more', this.pages.scrollTop + this.pages.clientHeight < this.pages.scrollHeight - 3);
  }

  private tell(text?: string) {
    const lens = this.dl.lenses?.find((l) => l.id === this.state.lens);
    this.say.textContent = text ?? (this.tab === 'lenses' ? lens?.note ?? 'A lens lights up one theme and lets the rest of the chart step back.'
      : this.tab === 'threads' ? 'A thread follows one story from place to place.' : 'Go to an age, or mark your own years.');
  }

  private lenses(): string {
    const on = this.state.lens;
    return (this.dl.lenses ?? []).map((l) => `<button type="button" class="row" data-lens="${l.id}" aria-pressed="${l.id === on}" data-say="${esc(l.note)}" style="${ink(l.color)}"><span>${esc(l.name)}</span>${l.id === on ? `<em>${CROSS}</em>` : `<svg viewBox="0 0 ${TW} ${TH}" aria-hidden="true"><path d="${this.whenLens.get(l.id) ?? ''}"/></svg>`}</button>`).join('');
  }

  private threads(): string {
    const h = this.dl.height;
    return this.folio.threads.map((t) => {
      const on = this.state.threads.has(t.id);
      const xs = t.events.map((id) => this.folio.entries[id]?.years?.[0]).filter((y): y is number => y !== undefined).map((y) => 3 + (yearToY(this.dl, y) / h) * (TW - 6));
      const stops = xs.map((x) => `<circle cx="${x.toFixed(1)}" cy="${TH / 2}" r="2.6"/>`).join('');
      return `<button type="button" class="row dotted" data-thread="${t.id}" aria-pressed="${on}" data-say="${esc(t.note ?? '')}" style="${ink(t.color)}"><span>${esc(t.name)}</span><svg viewBox="0 0 ${TW} ${TH}" aria-hidden="true"><path class="way" d="M${Math.min(...xs).toFixed(1)} ${TH / 2}H${Math.max(...xs).toFixed(1)}"/>${stops}</svg></button>`;
    }).join('');
  }

  private time(): string {
    const ages = Object.values(this.folio.entries).filter((e) => e.kind === 'era').sort((a, b) => a.box[1] - b.box[1]);
    const born = this.state.born;
    return ages.map((e) => `<button type="button" class="row age" data-pick="${e.id}" data-say="${esc(e.note ?? '')}" style="${ink(e.color ?? '#6B5F55')}"><span>${esc(e.title)}</span><small>${esc(plainDates(e.dates))}</small></button>`).join('')
      + `<form class="row life${born ? ' on' : ''}" style="${ink('#B8392D')}" data-say="Your years, marked across the whole chart. They stay in this browser."><label for="born">Your lifetime</label>${born
        ? `<button type="button" data-unborn aria-label="Take the mark away">${CROSS}</button><small>${born} – today</small><input id="born" type="hidden" value="${born}">`
        : '<input id="born" inputmode="numeric" maxlength="4" autocomplete="off" placeholder="year of birth" aria-label="Year of birth"><button type="submit" aria-label="Mark my years">Show</button>'}</form>`;
  }

  private readLensTimes() {
    const n = 23, count = new Map<string, number[]>();
    for (const it of this.dl.items) {
      if (it.k !== 'rect' || !it.dot || !it.layer?.startsWith('lens:') || it.ref) continue;
      const id = it.layer.slice(5), bins = count.get(id) ?? count.set(id, Array<number>(n).fill(0)).get(id)!;
      bins[Math.min(n - 1, Math.floor((it.y / this.dl.height) * n))]!++;
    }
    for (const [id, bins] of count) {
      const max = Math.max(...bins);
      this.whenLens.set(id, bins.map((c, i) => (c ? `M${1.5 + i * 4} ${TH}v${-Math.max(1.5, Math.sqrt(c / max) * TH).toFixed(1)}` : '')).join(''));
    }
  }
}

/** The colour key of a lens that recolours the states: press a colour to see it alone. */
export function keyOf(l: Lens, only: string | null): string {
  if (!l.forms?.length) return '';
  return `<div class="key" role="group" aria-label="What the colours mean">${[l.forms.slice(0, Math.ceil(l.forms.length / 2)), l.forms.slice(Math.ceil(l.forms.length / 2))].map((half) => `<div>${half.map((f) => `<button type="button" data-only="${f.color}" aria-pressed="${only === f.color}" ${only && only !== f.color ? 'class="out"' : ''} title="${esc(f.note)}" style="${ink(f.color)}"><i></i>${esc(f.name)}</button>`).join('')}</div>`).join('')}</div>`;
}

export const CROSS = '<svg class="cross" viewBox="0 0 16 16" aria-hidden="true"><path d="M3 3l10 10M13 3L3 13"/></svg>';

/** The chart's own signs, for lists: what kind of thing this is, in its own ink. */
export function mark(e: FolioEntry, color: string): string {
  const kind = { lane: 'lane', event: 'event', person: 'life', thread: 'thread', conflict: 'war', treaty: 'ring', spread: 'arrow', voice: 'voice' }[e.kind as string] ?? (e.image ? 'picture' : 'field');
  return kind === 'picture' ? `<img class="mark" src="${import.meta.env.BASE_URL}img/${esc(e.picture ?? e.id)}/128.webp" alt="" loading="lazy">` : `<i class="mark ${kind}" style="--c:${color}"></i>`;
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
