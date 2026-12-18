// The index: one sheet, hung from the rose, set like an atlas's contents page. Find a name or a year; look through a
// lens; follow a thread; mark an age. Point at a line and its engraving comes out of the
// paper below.
import type { DisplayList } from '../../../packages/render/src/displaylist.ts';
import type { Folio, FolioEntry } from '../../../packages/render/src/folio.ts';
import { formatYear } from '../../../packages/core/src/dates.ts';
import { inked } from './inks.ts';
import { GLASS, RULE, SHUT, TICK, word } from './marks.ts';
import { Search, SHELVES, asked, shelfOf, typedPeriod, typedYear, type Found, type Hit, type Look, type Shelf } from './search.ts';
import { forget, isStrings, load, save } from './store.ts';
import './finding.css';
import { amp, esc, firstSentences, inEras, plainDates, plateUrl } from './words.ts';

export type Tab = 'lenses' | 'threads' | 'time' | 'saved';
/** The reader's own page (saved.ts), drawn into the index like the others. */
export interface OwnPage { render(): string; attach(page: HTMLElement, rerender: () => void): void; readonly say: string }
/** A line in the list of finds: a find, or the rest of a shelf. */
type Item = Hit | { kind: 'more'; shelf: Shelf };
/** How many recent searches are kept. */
const RECENT = 6;
type Lens = NonNullable<DisplayList['lenses']>[number];
const TABS: [Tab, string, string][] = [['lenses', 'Lenses', 'K'], ['threads', 'Threads', 'T'], ['time', 'Ages', 'L'], ['saved', 'Saved', 'S']];

export interface ContentsState { lens: string | null; threads: ReadonlySet<string>; engravings: boolean; born: number | null; age: string | null }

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
  private hits: Item[] = [];
  private active = 0;
  private look: Look | null = null;
  /** The years typed: "1492", "the 5th century". */
  private dates: Hit[] = [];
  /** The year a question asked about ("China in 1200"): finds are taken to it. */
  private told: number | null = null;
  /** Shelves opened in full. */
  private opened = new Set<Shelf>();
  private recent: string[] = load('mt-searches', isStrings, []).slice(0, RECENT);
  private recentEl!: HTMLElement;
  private years = { first: 0, last: 0 };
  private marksOf: (e: FolioEntry) => string;
  state: ContentsState = { lens: null, threads: new Set(), engravings: true, born: null, age: null };

  onLens: (id: string | null) => void = () => {};
  onKey: () => void = () => {};
  onThread: (id: string) => void = () => {};
  /** A thing found; with the year a question asked about, if it asked. */
  onPick: (id: string, year?: number) => void = () => {};
  /** A lens or a region found by name. */
  onFoundLens: (id: string) => void = () => {};
  onRegion: (index: number, year?: number) => void = () => {};
  /** The year on screen: where names tie, what existed then is found first. */
  near: () => number | undefined = () => undefined;
  onYear: (year: number, fromSearch: boolean) => void = () => {};
  onExample: (id: string) => void = () => {};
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
    this.search = new Search(folio, dl.lenses ?? [], dl.regions);
    this.marksOf = (e) => mark(e, colorOf(e));
    const silk = folio.entries['thread:silk-road'];
    const exampleYear = typedYear('70 BCE')!;
    el.innerHTML = `
      <form class="find" role="search">${GLASS}
        <input type="text" inputmode="search" enterkeyhint="go" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="Find a name, place or year" aria-label="Find a name, a place or a year" role="combobox" aria-expanded="false" aria-controls="found">
        <button type="button" class="word quiet clear" hidden><span>clear${RULE}</span></button></form>
      <p class="recent" hidden><span class="said">Recently</span> <span class="was"></span> <button type="button" class="word quiet" data-forget title="Forget these searches (they are kept only in this browser)"><span>forget${RULE}</span></button></p>
      <button type="button" class="shut" aria-label="Close the index" title="Close the index (Esc)">${SHUT}</button>
      <div id="found" role="listbox" aria-label="Found"></div>
      <div class="contents">
        <div class="tabs" role="tablist">${TABS.map(([id, name, key]) => `<button type="button" role="tab" id="tab-${id}" data-tab="${id}" title="${name} (${key})">${name}${RULE}</button>`).join('')}</div>
        <div class="page" role="tabpanel"></div>
        <p class="say" aria-live="polite"></p>
        <div class="under"></div>
        <figure class="plate" aria-hidden="true"></figure>
        <footer><button type="button" class="switch" role="switch" data-engravings>Engravings in the paper${TICK}</button><p>Every picture names its source. <button type="button" class="credit-link" data-credits>Credits</button></p></footer>
        <details class="guide">
          <summary>How to read the atlas</summary>
          <div>
            <p>Time runs down the page. Drag left to travel east, or drag right to travel west. Recent centuries have more space per year.</p>
            <p>Pinch, use the wheel or double-click to zoom in. Select a colored line to read its history. Select a year on the ruler to see what happened elsewhere.</p>
            <p>The scale in the right margin is the whole of time. Click it, or drag its red mark, to travel through it.</p>
            <p>Search finds names, places, regions, themes, years and centuries.</p>
            <p>Lenses highlight a theme. Threads follow a story across places. Ages mark a period on the chart. Saved keeps views of the chart and your notes, in this browser only; from there you can copy a link to what you see, print it, or keep it as a picture.</p>
            <p class="keys">Use the arrow keys to move, + and − to zoom, 0 for the whole of time, / to search and S for the views you have saved. The browser's Back returns to where you were.</p>
            ${silk?.events?.length ? word('Follow the Silk Road', 'data-example') : ''}
            ${years.first <= exampleYear && years.last >= exampleYear ? word('Explore 70 BCE', 'data-example-year') : ''}
          </div>
        </details>
      </div>`;
    this.input = el.querySelector('input')!;
    this.recentEl = el.querySelector('.recent')!;
    this.recentEl.addEventListener('click', (e) => {
      const t = e.target as HTMLElement;
      if (t.closest('[data-forget]')) { this.recent = []; forget('mt-searches'); this.renderRecent(); this.input.focus(); return; }
      const again = t.closest<HTMLElement>('[data-again]')?.dataset.again;
      if (again !== undefined) this.retype(again);
    });
    this.found = el.querySelector('#found')!;
    this.pages = el.querySelector('.page')!;
    this.say = el.querySelector('.say')!;
    this.plate = el.querySelector('.plate')!;
    const clear = el.querySelector<HTMLButtonElement>('.clear')!;
    const guide = el.querySelector('details')!;
    guide.addEventListener('toggle', () => this.onPage());
    guide.addEventListener('click', (event) => {
      const target = event.target as HTMLElement;
      if (silk && target.closest('[data-example]')) this.onExample(silk.id.slice('thread:'.length));
      if (target.closest('[data-example-year]')) this.onYear(exampleYear, false);
    });
    this.input.addEventListener('input', () => this.run());
    this.input.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown') { e.preventDefault(); this.move(1); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); this.move(-1); }
    });
    el.querySelector('form')!.addEventListener('submit', (e) => { e.preventDefault(); this.take(this.hits[this.active]); });
    clear.addEventListener('click', () => { this.clear(); this.input.focus(); });
    el.querySelector('.shut')!.addEventListener('click', () => this.toggle(false));
    this.found.addEventListener('click', (e) => {
      const retype = (e.target as HTMLElement).closest<HTMLElement>('[data-retype]')?.dataset.retype;
      if (retype !== undefined) { this.retype(retype); return; }
      const i = (e.target as HTMLElement).closest<HTMLElement>('[data-hit]')?.dataset.hit;
      if (i !== undefined) {
        this.highlight(Number(i));
        this.take(this.hits[this.active]);
      }
    });
    this.found.addEventListener('pointermove', (e) => {
      const i = Number((e.target as HTMLElement).closest<HTMLElement>('[data-hit]')?.dataset.hit ?? NaN);
      if (!Number.isNaN(i)) this.highlight(i);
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
      this.show(all[(all.indexOf(this.tab) + d + all.length) % all.length]!);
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
      const target = e.target as HTMLElement;
      if (target.closest('[data-key]')) this.onKey();
      if (target.closest('[data-clear-lens]')) this.onLens(null);
      const read = (e.target as HTMLElement).closest<HTMLElement>('[data-read]')?.dataset.read;
      if (read) this.onRead(read);
    });
    this.pages.addEventListener('submit', (e) => {
      if (!(e.target as HTMLElement).closest('.life')) return;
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

  private own: OwnPage | null = null;
  /** The reader's own page: saved views, notes and the pages opened lately. */
  setOwn(page: OwnPage) {
    this.own = page;
    page.attach(this.pages, () => { if (this.open && this.tab === 'saved') this.render(); });
  }

  toggle(open = !this.open, tab?: Tab) {
    if (!open || tab) this.el.querySelector('details')!.open = false;
    if (tab) { this.clear(); this.tab = tab; }
    this.el.classList.toggle('open', open);
    this.el.inert = !open;
    if (open) { this.render(); this.renderRecent(); }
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
    if (this.el.querySelector('details')!.open) return of('.find') + of('.recent') + 460;
    // The threads and the ages are long lists: there the world map steps aside for their pictures.
    return of('.find') + of('.recent') + of('.tabs') + this.pages.scrollHeight + of('.say') + 12 + of('.under') + of('footer') + of('.guide') + (this.tab === 'lenses' || this.tab === 'saved' ? 0 : 150);
  }

  set(state: Partial<ContentsState>) {
    Object.assign(this.state, state);
    if (this.open) this.render();
  }

  // ------------------------------------------------------------------ finding
  private run() {
    const q = this.input.value, typing = !!q.trim(), { first, last } = this.years;
    const { subject, year: told } = asked(q), only = typedYear(subject), period = typedPeriod(subject);
    const within = (y: number) => y >= first && y <= last;
    this.dates = [...(only !== null && within(only) ? [{ kind: 'year' as const, year: only }] : []),
      ...(period ? [{ kind: 'year' as const, year: Math.min(last, Math.max(first, period.year)), label: period.label }] : [])];
    this.told = only === null && told !== null && within(told) ? told : null;
    this.look = typing ? this.search.look(q, { near: this.near(), limit: 80 }) : null;
    this.opened.clear();
    this.active = 0;
    this.el.classList.toggle('finding', typing);
    this.input.setAttribute('aria-expanded', String(typing));
    (this.el.querySelector('.clear') as HTMLElement).hidden = !typing;
    this.renderFound();
    this.renderRecent();
    this.found.scrollTop = 0;
  }

  /** Put other words in the field, and look for them. */
  private retype(text: string) {
    this.input.value = text;
    this.run();
    this.input.focus();
  }

  private clear() {
    this.input.value = '';
    this.run();
  }

  /** Escape: first what was typed goes, then the index. */
  back() {
    if (this.input.value) this.clear(); else this.toggle(false);
  }

  private highlight(i: number) {
    if (i === this.active) return;
    this.active = i;
    this.input.setAttribute('aria-activedescendant', 'hit-' + i);
    this.found.querySelectorAll('[data-hit]').forEach((h, k) => h.setAttribute('aria-selected', String(k === i)));
  }

  private move(d: number) {
    if (!this.hits.length) return;
    this.highlight((this.active + d + this.hits.length) % this.hits.length);
    this.found.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
  }

  private take(hit: Item | undefined) {
    if (hit === undefined) return;
    if (hit.kind === 'more') {
      // The rest of a shelf takes the place of its last line, and the choice stays where it was.
      this.opened.add(hit.shelf);
      this.renderFound();
      this.found.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
      return;
    }
    this.keep(this.input.value);
    this.input.blur();
    const year = this.told ?? undefined;
    if (hit.kind === 'year') this.onYear(hit.year, true);
    else if (hit.kind === 'lens') this.onFoundLens(hit.lens.id);
    else if (hit.kind === 'region') this.onRegion(hit.index, year);
    else this.onPick(hit.e.id, year);
  }

  /** Remember what was looked for (in this browser only), most recent first. */
  private keep(text: string) {
    const t = text.trim().slice(0, 80);
    if (!t) return;
    this.recent = [t, ...this.recent.filter((r) => r.toLowerCase() !== t.toLowerCase())].slice(0, RECENT);
    save('mt-searches', this.recent);
  }

  /** Forget the recent searches (when everything kept in this browser is cleared). */
  forgetRecent() {
    this.recent = [];
    this.renderRecent();
  }

  private renderRecent() {
    const show = !this.input.value.trim() && this.recent.length > 0;
    this.recentEl.hidden = !show;
    this.recentEl.querySelector('.was')!.innerHTML = show ? this.recent.map((r) => `<button type="button" data-again="${esc(r)}">${esc(r)}</button>`).join('<i class="dot"> · </i>') : '';
  }

  private renderFound() {
    const typing = !!this.input.value.trim(), look = this.look;
    if (!typing || !look) {
      this.hits = [];
      this.found.innerHTML = '';
      this.input.removeAttribute('aria-activedescendant');
      return;
    }
    const items: Item[] = [...this.dates], row = (h: Item) => this.row(h, items.push(h) - 1);
    let html = this.dates.map((h, i) => this.row(h, i)).join('');
    // When the words were read otherwise, say so, and offer them back.
    if (look.dropped?.length) html = `<p class="told">Nothing for “${esc(look.dropped.join(' '))}”. Showing <i>${esc(look.mended!)}</i>.</p>` + html;
    else if (look.mended) html = `<p class="told">Not found as typed. Showing <i>${esc(look.mended)}</i>.</p>` + html;
    // Finds sorted onto shelves (states, events, lives…), the best shelf first, when there are enough to sort.
    const shelves = new Map<Shelf, Found[]>();
    for (const f of look.found) { const k = shelfOf(f.hit); if (!shelves.has(k)) shelves.set(k, []); shelves.get(k)!.push(f); }
    if (this.told !== null) {
      // A question about a year: that year is offered with the regions.
      const ways = shelves.get('ways') ?? [];
      shelves.set('ways', [{ hit: { kind: 'year', year: this.told }, score: ways[0]?.score ?? 0 }, ...ways]);
    }
    const order = [...shelves].sort((a, b) => b[1][0]!.score - a[1][0]!.score);
    const many = look.found.length > 6 && shelves.size > 1;
    if (!many) html += order.flatMap(([, list]) => list).slice(0, 16).map((f) => row(f.hit)).join('');
    else order.forEach(([shelf, list], n) => {
      const room = this.opened.has(shelf) ? 40 : n === 0 ? 5 : 3;
      const rest = list.length - room;
      html += `<div class="shelf" role="group" aria-label="${SHELVES[shelf]}"><p class="shelf-name" aria-hidden="true">${amp(SHELVES[shelf])}</p>${list.slice(0, room).map((f) => row(f.hit)).join('')}${rest > 0 ? row({ kind: 'more', shelf }).replace('%n', String(rest)) : ''}</div>`;
    });
    if (!items.length) {
      const perhaps = look.perhaps ?? [];
      html += `<p class="none">Of that the chart is silent.${perhaps.length ? ` Perhaps ${perhaps.map((p) => `<button type="button" data-retype="${esc(p)}">${esc(p)}</button>`).join(', ')}?` : ''}</p>
        <p class="tip">Try part of a name, another spelling, a year such as <button type="button" data-retype="1492">1492</button>, or a century such as <button type="button" data-retype="the 5th century BCE">the 5th century <span class="ce">BCE</span></button>.</p>`;
    }
    this.hits = items;
    this.active = Math.min(this.active, Math.max(0, items.length - 1));
    if (items.length) this.input.setAttribute('aria-activedescendant', 'hit-' + this.active);
    else this.input.removeAttribute('aria-activedescendant');
    this.found.innerHTML = html;
    this.found.querySelector(`#hit-${this.active}`)?.setAttribute('aria-selected', 'true');
  }

  /** One line of finds, as an option of the list. */
  private row(h: Item, i: number): string {
    if (h.kind === 'more') return `<button type="button" class="hit more" id="hit-${i}" role="option" data-hit="${i}" aria-selected="false" tabindex="-1"><span>and %n more</span></button>`;
    const [m, title, sub] = h.kind === 'year' ? ['<i class="mark year"></i>', inEras(h.label ?? formatYear(h.year)), h.label ? 'Everything happening then' : 'Everything happening around this year']
      : h.kind === 'lens' ? [`<i class="mark" style="--c:${h.lens.color}"><i class="patch"></i></i>`, amp(h.lens.name), `A lens: ${esc(h.lens.note)}`]
      : h.kind === 'region' ? ['<i class="mark region"></i>', amp(h.name), this.told !== null ? `A region: the chart moves there, to ${inEras(formatYear(this.told))}` : 'A region: the chart moves there, at the same year']
      : [this.marksOf(h.e), esc(h.e.title), inEras(about(h.e))];
    return `<button type="button" class="hit" id="hit-${i}" role="option" data-hit="${i}"${h.kind === 'entry' ? ` data-ref="${esc(h.e.id)}"` : ''} aria-selected="false" tabindex="-1">${m}<span><b>${title}</b>${sub}</span></button>`;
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
    const focused = this.pages.querySelector<HTMLElement>(':focus');
    const focusIndex = focused ? [...this.pages.children].indexOf(focused) : -1;
    this.pages.innerHTML = this.tab === 'lenses' ? this.lenses() : this.tab === 'threads' ? this.threads() : this.tab === 'saved' ? this.own?.render() ?? '' : this.time();
    const lens = this.dl.lenses?.find((l) => l.id === this.state.lens);
    this.el.querySelector('.under')!.innerHTML = this.tab === 'lenses' && lens ? `<div class="lens-actions">${lens.forms?.length ? word('View key', 'data-key') : ''}${word('Clear lens', 'data-clear-lens')}</div>` : this.tab === 'time' && age ? `<p class="read">${word(`Read about ${amp(/^(The|Classical|Contemporary|Early Modern|Revolutions|World)/.test(age.title) ? age.title : `the ${age.title}`)}`, `data-read="${age.id}"`)}</p>` : '';
    if (focusIndex >= 0) (this.pages.children[focusIndex] as HTMLElement | undefined)?.focus({ preventScroll: true });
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
    this.say.textContent = text ?? (this.tab === 'lenses' ? lens?.note ?? 'Choose a theme to highlight it across the chart.'
      : this.tab === 'threads' ? 'A thread follows one story from place to place.' : this.tab === 'saved' ? this.own?.say ?? '' : age ? firstSentences(age.note ?? '', 124) : 'Mark an age on the chart, or your own years.');
  }

  /** Let an engraving come out of the paper: the one asked for, the chosen lens's, or the page's own. */
  private picture(id?: string) {
    id ??= (this.tab === 'lenses' ? this.dl.lenses?.find((l) => l.id === this.state.lens)?.plate : this.tab === 'time' && this.state.age ? this.folio.entries[this.state.age]?.plate : undefined) ?? (this.tab === 'saved' ? undefined : this.folio.pages[this.tab]);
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
    return (this.dl.lenses ?? []).map((l) => `<button type="button" class="row" data-lens="${l.id}" aria-pressed="${l.id === on}" data-say="${esc(l.note)}" data-plate="${l.plate ?? ''}" style="${inked(l.color)}"><i class="patch"></i><span>${amp(l.name)}</span>${l.id === on ? '<em class="off">On</em>' : ''}</button>`).join('');
  }

  private threads(): string {
    return this.folio.threads.map((t) => {
      const on = this.state.threads.has(t.id);
      return `<button type="button" class="row" data-thread="${t.id}" aria-pressed="${on}" data-say="${esc(t.note ?? '')}" data-plate="${t.plate ?? ''}" style="${inked(t.color)}"><i class="dots"></i><span>${amp(t.name)}</span>${on ? '<em class="off">On</em>' : ''}</button>`;
    }).join('');
  }

  private time(): string {
    const ages = Object.values(this.folio.entries).filter((e) => e.kind === 'era').sort((a, b) => a.box[1] - b.box[1]);
    const born = this.state.born;
    return ages.map((e) => `<button type="button" class="row age" data-age="${e.id}" aria-pressed="${e.id === this.state.age}" data-say="${esc(firstSentences(e.note ?? '', 124))}" data-plate="${e.plate ?? ''}" style="${inked(e.color ?? '#6B5F55')}"><i class="patch"></i><span>${amp(e.title)}</span>${e.id === this.state.age ? '<em class="off">On</em>' : `<small>${inEras(plainDates(e.dates))}</small>`}</button>`).join('')
      + `<form class="row life${born ? ' on' : ''}" style="${inked('#B8392D')}" data-say="Your years, marked across the whole chart. They stay in this browser."><i class="patch"></i><label for="born">Your lifetime</label>${born
        ? `<small>${born} – today</small>${word('Clear', 'data-unborn')}<input id="born" type="hidden" value="${born}">`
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
