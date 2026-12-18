// The reader's own page of the index (decision 88): views of the chart saved by name, filed in collections, each
// with a private note; the pages opened lately; and the way back to where the last visit ended. All of it is kept
// in this browser (store.ts): never in a link, never sent anywhere. It can be exported as a file, read back in, or
// forgotten at once.
import type { Folio } from '../../../packages/render/src/folio.ts';
import { RULE, word } from './marks.ts';
import { esc, inEras } from './words.ts';
import { everything, forget, KEYS, lasting, load, save, text, type Key } from './store.ts';
import './saved.css';

export interface View {
  id: string;
  name: string;
  /** The view as the address of the page writes it: v=…&s=…; nothing private is ever part of it. */
  hash: string;
  /** Where in time it looks, to say so in the list. */
  year: number;
  folder?: string;
  note?: string;
  made: number;
}
interface Book { v: 1; views: View[] }
interface Visit { id: string; t: number }

const NAME = 80, NOTE = 2000, VIEWS = 200, VISITS = 10;
/** What the address of the chart may hold: names of its parts and plain values. Nothing else is kept as a view. */
const HASH = /^[a-z]+=[\w.,:%-]*(&[a-z]+=[\w.,:%-]*)*$/i;

export const isView = (v: unknown): v is View => {
  const o = v as Partial<View> | null;
  return !!o && typeof o.id === 'string' && typeof o.name === 'string' && typeof o.hash === 'string' && HASH.test(o.hash)
    && typeof o.year === 'number' && Number.isFinite(o.year) && typeof o.made === 'number'
    && (o.folder === undefined || typeof o.folder === 'string') && (o.note === undefined || typeof o.note === 'string');
};
/** The book as kept, or as an older browser kept it (a bare list); a damaged record is passed over, not fatal. */
export function readBook(v: unknown): Book {
  const views = Array.isArray(v) ? v : v && typeof v === 'object' && Array.isArray((v as Book).views) ? (v as Book).views : [];
  return { v: 1, views: views.filter(isView).map(tidy).slice(0, VIEWS) };
}
const tidy = (v: View): View => {
  const out: View = { id: v.id.slice(0, 40), name: v.name.trim().slice(0, NAME) || 'A view', hash: v.hash, year: Math.round(v.year), made: v.made };
  const folder = v.folder?.trim().slice(0, NAME), note = v.note?.trim().slice(0, NOTE);
  if (folder) out.folder = folder;
  if (note) out.note = note;
  return out;
};
const isVisits = (v: unknown): v is Visit[] => Array.isArray(v) && v.every((p) => p && typeof p.id === 'string' && typeof p.t === 'number');

export interface Now { hash: string; name: string; year: number }

export class Saved {
  private book: Book = readBook(load('mt-views', (v): v is unknown => true, null));
  private visits: Visit[] = load('mt-places', isVisits, []).slice(0, VISITS);
  /** The view the last visit ended on, if this one began elsewhere. */
  private last: string | null;
  private editing: string | null = null;
  private removed: View | null = null;
  private asking = false;
  private told = '';
  private page: HTMLElement | null = null;
  private rerender: () => void = () => {};
  private focusNext: string | null = null;

  /** What a new view would be: the chart as it is now, and a name for it. */
  now: () => Now = () => ({ hash: '', name: '', year: 0 });
  /** Go to a view, as a step the browser's Back can retrace. */
  onGo: (hash: string) => void = () => {};
  onOpen: (id: string) => void = () => {};
  /** Everything kept has been forgotten: what the page holds in memory should go too. */
  onForgotten: () => void = () => {};
  /** The link to the view as it is now; copying it, printing it, keeping a picture of it (print.ts). */
  link: () => string = () => location.href;
  onCopy: (url: string) => Promise<boolean> = async () => false;
  onPrint: () => void = () => {};
  onPicture: () => void = () => {};
  /** A name for the view an address shows. */
  nameOf: (hash: string) => string = () => 'The chart';
  yearOf: (hash: string) => string = () => '';

  private folio: Folio;

  constructor(folio: Folio) {
    this.folio = folio;
    this.last = text('mt-view');
  }

  /** The words under the list. */
  get say(): string {
    return lasting() ? 'Views you save stay in this browser, with your notes. They are never put in a link.'
      : 'This browser is keeping nothing, so what you save here lasts only for this visit.';
  }

  /** A page of the index was opened: remember it, most recent first. */
  visited(id: string | null) {
    if (!id || !this.folio.entries[id] || this.visits[0]?.id === id) return;
    this.visits = [{ id, t: Date.now() }, ...this.visits.filter((p) => p.id !== id)].slice(0, VISITS);
    save('mt-places', this.visits);
  }

  /** Hand the page this list is drawn on, and the way to draw it again. */
  attach(page: HTMLElement, rerender: () => void) {
    this.page = page;
    this.rerender = () => {
      rerender();
      if (this.focusNext) page.querySelector<HTMLElement>(this.focusNext)?.focus();
      this.focusNext = null;
    };
    page.addEventListener('submit', (e) => {
      const form = (e.target as HTMLElement).closest<HTMLFormElement>('[data-keep], [data-edit-form]');
      if (!form) return;
      e.preventDefault();
      if (form.dataset.keep !== undefined) this.keep(form);
      else this.change(form.dataset.editForm!, form);
    });
    page.addEventListener('click', (e) => {
      const t = e.target as HTMLElement, at = (a: string) => t.closest<HTMLElement>(`[${a}]`)?.getAttribute(a);
      let v: string | null | undefined;
      if ((v = at('data-view'))) { const view = this.book.views.find((w) => w.id === v); if (view) this.onGo(view.hash); }
      else if ((v = at('data-last'))) this.onGo(v);
      else if ((v = at('data-visit'))) this.onOpen(v);
      else if ((v = at('data-edit'))) { this.editing = v; this.focusNext = '[data-edit-form] input'; this.rerender(); }
      else if ((v = at('data-remove'))) this.remove(v);
      else if (t.closest('[data-undo]')) this.undo();
      else if (t.closest('[data-copy]')) void this.copy();
      else if (t.closest('[data-print]')) this.onPrint();
      else if (t.closest('[data-picture]')) this.onPicture();
      else if (t.closest('[data-export]')) this.export();
      else if (t.closest('[data-forget-all]')) { this.asking = true; this.focusNext = '[data-forget-no]'; this.rerender(); }
      else if (t.closest('[data-forget-no]')) { this.asking = false; this.focusNext = '[data-forget-all]'; this.rerender(); }
      else if (t.closest('[data-forget-yes]')) this.forgetAll();
      else if (t.closest('[data-cancel]')) { this.editing = null; this.rerender(); }
    });
    page.addEventListener('change', (e) => {
      const input = e.target as HTMLInputElement;
      if (input.matches('[data-import]') && input.files?.[0]) void this.import(input.files[0]);
    });
    page.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && this.editing && (e.target as HTMLElement).closest('[data-edit-form]')) {
        e.stopPropagation();
        this.editing = null;
        this.rerender();
      }
    });
  }

  render(): string {
    const now = this.now(), views = [...this.book.views].sort((a, b) => b.made - a.made);
    const folders = [...new Set(views.map((v) => v.folder).filter((f): f is string => !!f))].sort((a, b) => a.localeCompare(b));
    const loose = views.filter((v) => !v.folder);
    let html = `<form class="keep-view" data-keep>
        <label for="view-name">Save this view</label>
        <span class="as"><input id="view-name" name="name" maxlength="${NAME}" autocomplete="off" placeholder="${esc(now.name)}" aria-label="A name for this view (${esc(now.name)} if left empty)"><button type="submit" class="word"><span>save${RULE}</span></button></span>
      </form>`;
    html += `<p class="share">${word('Copy a link', 'data-copy title="A link to this view, with its page, lens, threads and comparison; nothing of yours"')}${word('Print', 'data-print title="Print the chart as it is now, with its sources"')}${word('Save a picture', 'data-picture title="The chart as it is now as a picture, with its sources"')}</p>`;
    if (this.told) html += `<p class="kept-told" role="status">${this.told}</p>`;
    if (this.removed) html += `<p class="kept-told" role="status">“${esc(this.removed.name)}” is removed. ${word('Put it back', 'data-undo')}</p>`;
    // Where the last visit ended, unless that is where the reader is now.
    if (this.last && HASH.test(this.last) && this.nameOf(this.last) !== now.name) {
      html += `<p class="last">Last time you were at ${word(esc(this.nameOf(this.last)), `data-last="${esc(this.last)}"`)}</p>`;
    }
    const list = (vs: View[]) => vs.map((v) => this.row(v, folders)).join('');
    if (views.length) html += `<section class="kept" aria-label="Saved views"><h3>Saved views</h3>${list(loose)}${folders.map((f) => `<h4>${esc(f)}</h4>${list(views.filter((v) => v.folder === f))}`).join('')}</section>`;
    const visits = this.visits.filter((p) => this.folio.entries[p.id]);
    if (visits.length) {
      html += `<section class="kept" aria-label="Opened lately"><h3>Opened lately</h3>${visits.map((p) => {
        const e = this.folio.entries[p.id]!;
        return `<button type="button" class="row visit" data-visit="${esc(e.id)}" data-ref="${esc(e.id)}"><span>${esc(e.title)}</span><small>${inEras(e.dates.replace(/ – 2026( CE)?$/, ' – today'))}</small></button>`;
      }).join('')}</section>`;
    }
    html += `<div class="kept-foot">${this.asking
      ? `<p>Forget the saved views and notes, the recent searches and pages, where you were last, and your year of birth? ${word('Forget all of it', 'data-forget-yes')} ${word('Keep them', 'data-forget-no')}</p>`
      : `<p>${word('Export', 'data-export title="Save everything this browser keeps for the atlas as a file"')} <label class="word"><span>Import${RULE}</span><input type="file" accept="application/json,.json" data-import></label> ${word('Forget all', 'data-forget-all')}</p>`}</div>`;
    return html;
  }

  private row(v: View, folders: string[]): string {
    if (this.editing === v.id) {
      return `<form class="row editing" data-edit-form="${esc(v.id)}">
        <label>Name <input name="name" maxlength="${NAME}" value="${esc(v.name)}" required></label>
        <label>Collection <input name="folder" maxlength="${NAME}" value="${esc(v.folder ?? '')}" list="view-folders" placeholder="none"></label>
        <datalist id="view-folders">${folders.map((f) => `<option value="${esc(f)}">`).join('')}</datalist>
        <label>Your note <textarea name="note" maxlength="${NOTE}" rows="3" placeholder="Kept in this browser only">${esc(v.note ?? '')}</textarea></label>
        <span class="acts"><button type="submit" class="word"><span>done${RULE}</span></button>${word('cancel', 'data-cancel')}${word('remove', `data-remove="${esc(v.id)}"`)}</span>
      </form>`;
    }
    return `<div class="row view"${v.note ? ` data-say="${esc(v.note)}"` : ''}><button type="button" class="go" data-view="${esc(v.id)}"><span>${esc(v.name)}</span>${v.note ? '<i class="noted" aria-label="with a note">¶</i>' : ''}</button><small>${esc(this.yearOf(v.hash))}</small><button type="button" class="edit" data-edit="${esc(v.id)}" aria-label="Edit ${esc(v.name)}">edit</button></div>`;
  }

  private keep(form: HTMLFormElement) {
    const now = this.now();
    if (!now.hash) return;
    const name = (new FormData(form).get('name') as string | null)?.trim() || now.name;
    const view = tidy({ id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), name, hash: now.hash, year: now.year, made: Date.now() });
    this.book.views = [view, ...this.book.views].slice(0, VIEWS);
    this.removed = null;
    this.told = this.write() ? `Saved as “${esc(view.name)}”.` : `Saved for this visit only: this browser is not keeping anything.`;
    this.focusNext = '#view-name';
    this.rerender();
  }

  /** Copy the link; where the browser will not, show it, chosen, to copy by hand. */
  private async copy() {
    const url = this.link();
    const ok = await this.onCopy(url);
    this.removed = null;
    this.told = ok ? 'A link to this view is copied. It holds what is on the chart, nothing of yours.'
      : `<input class="link" readonly value="${esc(url)}" aria-label="The link to this view"> Copy it with ${/Mac|iPhone|iPad/.test(navigator.platform) ? '⌘C' : 'Ctrl+C'}.`;
    this.focusNext = ok ? '[data-copy]' : '.link';
    this.rerender();
    if (!ok) this.page?.querySelector<HTMLInputElement>('.link')?.select();
  }

  private change(id: string, form: HTMLFormElement) {
    const data = new FormData(form), v = this.book.views.find((w) => w.id === id);
    if (!v) return;
    const next = tidy({ ...v, name: String(data.get('name') ?? v.name), folder: String(data.get('folder') ?? ''), note: String(data.get('note') ?? '') });
    this.book.views = this.book.views.map((w) => (w.id === id ? next : w));
    this.editing = null;
    this.told = this.write() ? '' : 'Changed for this visit only: this browser is not keeping anything.';
    this.focusNext = `[data-edit="${CSS.escape(id)}"]`;
    this.rerender();
  }

  private remove(id: string) {
    this.removed = this.book.views.find((v) => v.id === id) ?? null;
    this.book.views = this.book.views.filter((v) => v.id !== id);
    this.editing = null;
    this.told = '';
    this.write();
    this.focusNext = '[data-undo]';
    this.rerender();
  }

  private undo() {
    if (this.removed) this.book.views = [this.removed, ...this.book.views];
    this.removed = null;
    this.write();
    this.focusNext = '#view-name';
    this.rerender();
  }

  private write(): boolean {
    return save('mt-views', this.book);
  }

  /** Everything this browser keeps for the atlas, as a file the reader can keep elsewhere. */
  private export() {
    const blob = new Blob([JSON.stringify({ atlas: 'Mappa Temporis', kept: new Date().toISOString(), ...everything() }, null, 2)], { type: 'application/json' });
    const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: 'mappa-temporis-kept.json' });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  /** Read a file made by Export back in: its views join these (a view already here is not doubled). */
  private async import(file: File) {
    let added = 0;
    try {
      const data = JSON.parse(await file.text()) as Record<string, unknown>;
      const theirs = readBook(data['mt-views']);
      const have = new Set(this.book.views.map((v) => v.id));
      const fresh = theirs.views.filter((v) => !have.has(v.id));
      added = fresh.length;
      this.book.views = [...fresh, ...this.book.views].slice(0, VIEWS);
      this.write();
      this.told = added ? `${added} ${added === 1 ? 'view' : 'views'} read in.` : 'That file holds no views that are not here already.';
    } catch {
      this.told = 'That file could not be read: it is not one this atlas exported.';
    }
    this.rerender();
  }

  private forgetAll() {
    // The page lets go of what it holds first (it may write it once more), then the browser forgets.
    this.onForgotten();
    for (const k of KEYS) forget(k as Key);
    this.book = { v: 1, views: [] };
    this.visits = [];
    this.last = null;
    this.removed = null;
    this.asking = false;
    this.told = 'Everything this browser kept for the atlas is forgotten.';
    this.focusNext = '#view-name';
    this.rerender();
  }
}
