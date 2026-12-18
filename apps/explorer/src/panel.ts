// The side sheet: the page of what you picked, opened like a chapter. The name in its own script, the name,
// the years, then the engraving and the words. The lane's colour runs down the margin as it runs
// down the chart, changing where the chart changes, and fine lines lead from it to the dates.
import type { Folio, FolioEntry } from '../../../packages/render/src/folio.ts';
import { inked } from './inks.ts';
import { LEAF, RULE, SHUT, word } from './marks.ts';
import { amp, esc, firstSentences, inEras, plainDates, plateUrl } from './words.ts';

const RELATION: Record<string, string> = {
  succeeds: 'After', becomes: 'Becomes', 'splits-into': 'Splits into', 'merges-into': 'Absorbed by', conquers: 'Conquers', influences: 'Influences',
};
const LENS_OF: Partial<Record<FolioEntry['kind'], string>> = { conflict: 'war', treaty: 'power', spread: 'religion' };

const wikiCache = new Map<string, Promise<{ extract: string; url: string } | null>>();
function wikiSummary(title: string) {
  let p = wikiCache.get(title);
  if (!p) {
    p = fetch(`https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => (j?.extract ? { extract: j.extract as string, url: j.content_urls?.desktop?.page as string } : null))
      .catch(() => null);
    wikiCache.set(title, p);
  }
  return p;
}


/** Native names stand as large as they fit: a Chinese sign is as wide as it is high, a letter about half. */
function nativeSize(text: string): number {
  let em = 0;
  for (const ch of text) em += /[ᄀ-ᇿ　-鿿가-힯\u{12000}-\u{1254f}\u{13000}-\u{1342f}]/u.test(ch) ? 1.04 : /\p{M}/u.test(ch) ? 0 : 0.6;
  return Math.round(Math.max(19, Math.min(36, 315 / em)));
}

/** The carved capitals have no Vietnamese letters: those names stand in the small capitals of the book face. */
const bookFace = (name: string) => (/[\u1e00-\u1effơưƠƯ]/u.test(name) ? ' book' : '');

export class Panel {
  private el: HTMLElement;
  private body: HTMLElement;
  private folio: Folio;
  private onSelect: (id: string, fly: boolean) => void;
  private inkOf: (laneId: string, year?: number) => string;
  private lensColor: (id: string) => string | undefined;
  current: string | null = null;
  /** The lens that is on, if any: its section of a state's sheet comes first. */
  lens: string | null = null;
  /** The thread being followed stop by stop, if any. */
  following: string | null = null;
  /** Called with a year when a Meanwhile link is clicked; with a thread id to follow (or null to stop). */
  onMeanwhile: (year: number) => void = () => {};
  onResults: () => void = () => {};
  onFollow: (threadId: string | null) => void = () => {};
  /** A picture to enlarge over the chart; a state to keep beside the chart. */
  onEnlarge: (id: string) => void = () => {};
  onBeside: (laneId: string) => void = () => {};
  /** The state kept beside the chart, if any: its page says so. */
  beside: string | null = null;
  /** What was going on elsewhere, for the end of a page (meanwhile.ts). */
  digest: (e: FolioEntry, year?: number) => string = () => '';
  /** Called when the sheet opens or closes. */
  onToggle: (open: boolean) => void = () => {};

  constructor(el: HTMLElement, folio: Folio, onSelect: (id: string, fly: boolean) => void, inkOf: (laneId: string, year?: number) => string, lensColor: (id: string) => string | undefined) {
    this.el = el;
    this.folio = folio;
    this.onSelect = onSelect;
    this.inkOf = inkOf;
    this.lensColor = lensColor;
    el.innerHTML = `<div class="page-tools"><button type="button" class="results" hidden>Back to results</button><button type="button" class="shut" aria-label="Close this page" title="Close (Esc)">${SHUT}</button></div><div class="body" tabindex="-1"></div>`;
    this.body = el.querySelector('.body')!;
    el.inert = true;
    el.querySelector('.results')!.addEventListener('click', () => this.onResults());
    el.querySelector('.shut')!.addEventListener('click', () => this.onSelect('', false));
    el.addEventListener('click', (e) => {
      const t = e.target as HTMLElement;
      const mw = t.closest<HTMLElement>('[data-mw]');
      if (mw) { e.preventDefault(); this.onMeanwhile(Number(mw.dataset.mw)); return; }
      const dg = t.closest<HTMLElement>('[data-digest]'), here = this.current ? this.folio.entries[this.current] : undefined;
      if (dg && here) { dg.closest('section')!.innerHTML = this.digest(here, Number(dg.dataset.digest)); this.body.querySelector<HTMLElement>(`[data-digest="${dg.dataset.digest}"]`)?.focus({ preventScroll: true }); return; }
      const back = t.closest<HTMLElement>('[data-back]');
      if (back) { this.onSelect(back.dataset.back!, false); return; }
      const fl = t.closest<HTMLElement>('[data-follow]');
      if (fl) { e.preventDefault(); this.onFollow(fl.dataset.follow || null); return; }
      const en = t.closest<HTMLElement>('[data-enlarge]');
      if (en) { e.preventDefault(); this.onEnlarge(en.dataset.enlarge!); return; }
      const bs = t.closest<HTMLElement>('[data-beside]');
      if (bs) { e.preventDefault(); this.onBeside(bs.dataset.beside!); return; }
      const a = t.closest<HTMLElement>('[data-go]');
      if (a) { e.preventDefault(); this.onSelect(a.dataset.go!, true); }
    });
  }

  offerResults() {
    const results = this.el.querySelector<HTMLButtonElement>('.results')!;
    results.hidden = false;
    results.focus({ preventScroll: true });
  }

  private reveal(open: boolean) {
    if (!open) this.el.querySelector<HTMLElement>('.results')!.hidden = true;
    this.el.classList.toggle('open', open);
    this.el.inert = !open;
    this.onToggle(open);
  }

  /** `keep`: the same thing in new colours, so stay where the reader is. */
  show(id: string | null, keep = false) {
    this.current = id;
    const entry = id ? this.folio.entries[id] : undefined;
    if (!entry) { this.reveal(false); return; }
    this.fill(this.render(entry), this.colorOf(entry), keep);
    if (entry.wikipedia) {
      const slot = this.body.querySelector('.wiki');
      void wikiSummary(entry.wikipedia).then((w) => {
        if (this.current !== id || !slot) return;
        if (!w) { slot.closest('section')?.remove(); return; }
        // A first few sentences; the rest for whoever wants it. Where it is all we have, it opens the page.
        const lead = slot.classList.contains('lead'), start = firstSentences(w.extract, lead ? 400 : 240), more = start.length < w.extract.length;
        const set = (text: string) => `<p class="${lead ? 'lead' : ''}">${esc(text)}</p>`, from = `<p class="from">From <a href="${esc(w.url)}" target="_blank" rel="noopener">Wikipedia</a>, CC BY-SA 4.0</p>`;
        slot.innerHTML = set(start) + (more ? word('read on', 'data-more') : from);
        slot.querySelector('[data-more]')?.addEventListener('click', () => { slot.innerHTML = set(w.extract) + from; });
      });
    }
  }

  /** Show a ready-made page (Meanwhile, your lifetime) under an id of its own, so deep links can name it. */
  showHtml(id: string, html: string, color = '#2B2420') {
    this.current = id;
    this.fill(html, color);
  }

  private fill(html: string, color: string, keep = false) {
    const at = this.body.scrollTop;
    // A new page arrives; the same page in new colours just changes.
    if (!keep) this.body.getAnimations().forEach((a) => { a.cancel(); a.play(); });
    this.el.style.cssText = inked(color);
    this.body.innerHTML = html;
    this.body.scrollTop = keep ? at : 0;
    if (!keep) this.reveal(true);
  }

  /** The ink of a thing: its lane's at that date, or its lens's, or its own. */
  private colorOf(e: FolioEntry): string {
    const lens = LENS_OF[e.kind];
    if (lens) return this.lensColor(lens) ?? '#2B2420';
    if (e.kind === 'thread') return this.folio.threads.find((t) => `thread:${t.id}` === e.id)?.color ?? '#2B2420';
    if (e.color) return e.color;
    return e.laneId ? this.inkOf(e.laneId, e.kind === 'lane' ? undefined : e.years?.[0]) : '#2B2420';
  }

  /** While following a thread: the whole way as a dotted road, this stop lit, with the last and the next. */
  private followBar(e: FolioEntry): string {
    const th = this.following ? this.folio.threads.find((t) => t.id === this.following) : undefined;
    const i = th ? th.events.indexOf(e.id) : -1;
    if (!th || i < 0) return '';
    const prev = th.events[i - 1], next = th.events[i + 1];
    return `<div class="follow" style="${inked(th.color)}"><p><a href="#" data-go="thread:${esc(th.id)}">${amp(th.name)}</a><small>${i + 1} of ${th.events.length}</small>${word('Stop following', 'data-follow=""')}</p>
      <nav aria-label="${esc(th.name)}"><button type="button" class="word" ${prev ? `data-go="${esc(prev)}"` : 'disabled'} aria-label="The stop before"><span>Previous${RULE}</span></button>
        <button class="stops-link" type="button" data-go="thread:${esc(th.id)}">All stops</button>
        <button type="button" class="word" ${next ? `data-go="${esc(next)}"` : 'disabled'} aria-label="The next stop"><span>Next${RULE}</span></button></nav></div>`;
  }

  private render(e: FolioEntry): string {
    const at = e.years?.[0];
    const parts: string[] = [this.followBar(e)];
    // Names stand in carved capitals; a whole sentence would be hard to read in them.
    const said = e.kind === 'event' || e.kind === 'image' || e.kind === 'daily' || e.kind === 'climate';
    const size = said ? 'said' : e.title.length <= 19 ? 'xl' : e.title.length <= 34 ? 'l' : 'm';
    const latin = !!e.endonym && /^[\p{Script=Latin}\p{M}\s\p{P}]+$/u.test(e.endonym.text), marked = latin && /[\p{M}\u0250-\u02af\u1e00-\u1eff]/u.test(e.endonym!.text.normalize('NFC'));
    const native = e.endonym && e.endonym.text.toLowerCase() !== e.title.toLowerCase() ? `<p class="native${latin ? ' latin' : ''}${marked ? ' marked' : ''}" style="font-size:${latin ? Math.max(14, Math.min(17, Math.round(430 / e.endonym.text.length))) : nativeSize(e.endonym.text)}px">${esc(e.endonym.text.replace(/Ϸ/g, 'Þ'))}${e.endonym.translit ? `<small>${esc(e.endonym.translit)}</small>` : ''}</p>` : '';
    const chapter = e.kind === 'lane' || e.kind === 'era' || e.kind === 'thread';
    const picture = chapter ? this.opening(e) : e.image ? this.picture(e) : '';
    const place = e.laneId && !chapter ? `<a href="#" data-go="${esc(e.laneId)}"><i class="patch s" style="--c:${this.inkOf(e.laneId, at)}"></i>${esc(e.laneName)}</a>` : esc(e.region);
    const what = { era: 'An age of the world', thread: 'A thread', conflict: 'A war', treaty: 'A treaty', spread: 'How a faith travelled', 'turning-point': `A turning point${e.lensName ? ` in ${esc(e.lensName.toLowerCase())}` : ''}` }[e.kind as string];
    const title = e.kind === 'voice' ? esc(e.quote!.speaker) : amp(e.title);
    parts.push(`<header class="head entry"><p class="over${bookFace(what ?? place)}">${what ?? place}</p>${native}<h2 class="${size}${bookFace(title)}">${title}</h2><p class="dates">${inEras(plainDates(e.dates))}${e.kind === 'turning-point' ? `<span class="of">${place}</span>` : ''}</p></header>`);
    // A state can be kept beside the chart, to read it at the same years as wherever you go next.
    if (e.kind === 'lane') parts.push(`<p class="keep">${this.beside === e.id ? '<span class="kept">Kept beside the chart</span>' : word('Keep beside the chart', `data-beside="${esc(e.id)}"`)}</p>`);
    if (picture) parts.push(picture);

    // First the words that are ours: what it was, why it happened, what it changed.
    const own: string[] = [];
    if (e.role) own.push(`<p class="lead">${esc(e.role[0]!.toUpperCase() + e.role.slice(1))}.</p>`);
    const quote = (text: string, cite: string, id = '') => `<blockquote>${id ? `<a href="#" data-go="${esc(id)}">` : ''}“${esc(text)}”${id ? '</a>' : ''}<cite>${cite}</cite></blockquote>`;
    if (e.quote) own.push(quote(e.quote.text, `${esc(e.quote.speaker)}, <i>${esc(e.quote.work)}</i>${e.quote.translation ? `, translated by ${esc(e.quote.translation)}` : ''}`));
    if (e.sides) own.push(`<p class="sides">${esc(e.sides)}</p>`);
    if (e.note) own.push(...e.note.split(/\n\s*\n/).map((para) => `<p class="lead">${inEras(para)}</p>`));
    const remarks = [
      e.confidence === 'legendary' || e.basis === 'legend' ? 'Known from legend.' : e.confidence === 'disputed' ? 'Historians disagree about this.' : e.confidence === 'probable' ? 'Probable, not certain.' : '',
      e.basis === 'archaeology' ? 'Known from archaeology.' : e.basis === 'people' ? 'A people, not a state.' : '',
      !e.drawn && e.kind !== 'daily' ? 'There was no room for it on the chart.' : '',
    ].filter(Boolean);
    if (remarks.length) own.push(`<p class="remark">${remarks.join(' ')}</p>`);
    if (e.forces?.length) own.push(`<p class="remark">Driven by ${esc(e.forces.length > 1 ? `${e.forces.slice(0, -1).join(', ')} and ${e.forces.at(-1)}` : e.forces[0]!)}.</p>`);
    if (own.length) parts.push(`<section class="intro">${own.join('')}</section>`);
    // One voice early on the page; the others wait further down.
    const [first, ...others] = e.voices ?? [];
    if (first && chapter) parts.push(`<section>${quote(first.text, `${esc(first.speaker)}, ${inEras(plainDates(first.dates))}`, first.id)}</section>`);
    if (e.cause) parts.push(`<section><h3>${e.kind === 'turning-point' ? 'Why it came about' : e.kind === 'treaty' ? 'Why it was made' : e.kind === 'spread' ? 'Why it travelled' : e.ask === 'happened' ? 'Why it happened' : 'Why it was fought'}</h3><p class="lead">${inEras(e.cause)}</p></section>`);
    if (e.consequence) parts.push(`<section><h3>What it changed</h3><p class="lead">${inEras(e.consequence)}</p></section>`);
    const told = !!(e.note || e.cause || e.quote);
    const wiki = e.wikipedia ? `<section>${told ? '<h3>In short</h3>' : ''}<div class="wiki${!told && chapter ? ' lead' : ''}"><p class="wait">Fetching a summary</p></div></section>` : '';
    if (!told) parts.push(wiki);

    if (e.involved?.length) parts.push(`<section><h3>${e.kind === 'conflict' ? 'Who fought' : e.kind === 'treaty' ? 'Who it bound' : e.kind === 'spread' ? 'From where, to where' : 'Where'}</h3><ul class="lanes">${e.involved.map((l) => this.laneLink(l.laneId, l.laneName, at)).join('')}</ul></section>`);
    // What the lenses colour this state by: folded away, unless its lens is on; then it comes first.
    const courses = [...(e.courses ?? [])].sort((a, b) => Number(b.lens === this.lens) - Number(a.lens === this.lens));
    for (const c of courses) {
      parts.push(`<section class="steps"><details ${c.lens === this.lens ? 'open' : ''}><summary><h3>${esc(c.heading)}</h3></summary><ol>${c.steps.map((g, i, all) =>
        `<li style="--c:${g.color}"><b>${esc(g.name)}</b><span class="dates">${inEras(plainDates(g.dates))}</span>${all.findIndex((o) => o.name === g.name) === i ? `<p>${esc(g.note)}</p>` : ''}${g.event ? `<a href="#" data-go="${esc(g.event.id)}">${esc(g.event.label)}</a>` : ''}</li>`).join('')}</ol>${c.remark ? `<p class="remark">${esc(c.remark)}</p>` : ''}</details></section>`);
    }
    if (e.segments && e.segments.length > 1) parts.push(`<section class="steps phases"><h3>Its chapters</h3><ol>${e.segments.map((s) => `<li><b>${esc(s.name)}</b><span class="dates">${inEras(plainDates(s.dates))}</span></li>`).join('')}</ol></section>`);
    if (e.kind === 'thread' && e.events?.length) parts.push(`<section class="way">${word('Follow it, stop by stop', `data-follow="${esc(e.id.slice('thread:'.length))}"`)}</section>`);
    if (e.events?.length) {
      const years = (id: string) => this.folio.entries[id]?.years?.[0];
      parts.push(`<section class="stops"><h3>${e.kind === 'thread' ? 'The stops' : 'What happened'}</h3><ol>${e.events.map((ev) => {
        const lane = e.kind === 'lane' ? e.laneId : this.folio.entries[ev.id]?.laneId;
        return `<li${lane && e.kind !== 'person' ? ` style="--c:${e.kind === 'thread' ? 'inherit' : this.inkOf(lane, years(ev.id))}"` : ''}><a href="#" data-go="${esc(ev.id)}"><time>${inEras(plainDates(ev.dates))}</time><span>${esc(ev.label)}</span></a></li>`;
      }).join('')}</ol></section>`);
    }
    if (e.people?.length) parts.push(`<section><h3>Who lived then</h3><ul class="list">${e.people.map((p) => `<li><a href="#" data-go="${esc(p.id)}"><time>${inEras(plainDates(p.dates))}</time><span><b>${esc(p.name)}</b>, ${esc(p.role)}</span></a></li>`).join('')}</ul></section>`);
    const left = (e.images ?? []).filter((id) => chapter && (e.plate || id !== e.images![0]));
    if (left.length) {
      parts.push(`<section><h3>What they left</h3><div class="things">${left.map((id) => {
        const img = this.folio.entries[id]?.image;
        return img ? `<a href="#" data-go="${esc(id)}" title="${esc(img.caption)}"><img src="${import.meta.env.BASE_URL}img/${esc(id)}/256.webp" alt="${esc(img.caption)}" loading="lazy"></a>` : '';
      }).join('')}</div></section>`);
    }
    const said2 = chapter ? others : e.voices ?? [];
    if (said2.length) parts.push(`<section><h3>In their words</h3><ul class="voices">${said2.map((v) => `<li>${quote(v.text, `${esc(v.speaker)}, ${inEras(plainDates(v.dates))}`, v.id)}</li>`).join('')}</ul></section>`);
    if (e.daily?.length) parts.push(`<section><h3>Daily life</h3><ul class="list">${e.daily.map((d) => `<li><a href="#" data-go="${esc(d.id)}"><time>${inEras(plainDates(d.dates))}</time><span>${esc(d.title)}</span></a></li>`).join('')}</ul></section>`);
    if (e.relations?.length) parts.push(`<section><h3>Before and after</h3><ul class="lanes">${e.relations.map((r) => this.laneLink(r.laneId, r.laneName, undefined, RELATION[r.type] ?? r.type, r.dates)).join('')}</ul></section>`);
    if (told) parts.push(wiki);
    const elsewhere = this.digest(e);
    if (elsewhere) parts.push(`<section class="elsewhere">${elsewhere}</section>`);
    if (e.sources.length) parts.push(`<section class="sources"><h3>Sources</h3><ul>${e.sources.map((s) => `<li><a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.label.replace(/^Wikipedia — /, 'Wikipedia: '))}</a></li>`).join('')}</ul></section>`);
    // The lane runs on to the foot of the sheet if it still runs today.
    parts.push(`<div class="rest${e.kind === 'lane' && !/ – 2026( CE)?$/.test(e.dates) ? ' ends' : ''}">${LEAF}</div>`);
    return parts.join('');
  }

  private laneLink(id: string, name: string, year?: number, before = '', after = ''): string {
    return `<li>${before ? `<small>${esc(before)}</small>` : ''}<a href="#" data-go="${esc(id)}"><i class="patch s" style="--c:${this.inkOf(id, year)}"></i>${esc(name)}</a>${after ? `<small class="after">${inEras(after)}</small>` : ''}</li>`;
  }

  /** What a chapter opens with: its engraving, or the first thing its people left. */
  private opening(e: FolioEntry): string {
    const p = e.plate ? this.folio.plates[e.plate] : undefined;
    if (p) return `<figure class="opening"><img class="print" src="${plateUrl(e.plate!, 900)}" alt="${esc(p.caption)}" width="${p.w}" height="${p.h}"><figcaption>${inEras(p.caption)}</figcaption></figure>`;
    const id = e.images?.[0], img = id ? this.folio.entries[id]?.image : undefined;
    return img ? `<figure class="mount${onPaper(img.treatment) ? ' thing' : ''}"><a href="#" data-go="${esc(id!)}" title="About this picture"><img src="${imageUrl(id!, img.sizes, 512)}" alt="${esc(img.caption)}" width="${img.width}" height="${img.height}"></a><figcaption>${inEras(img.caption)}</figcaption></figure>` : '';
  }

  private picture(e: FolioEntry): string {
    const img = e.image!;
    // Some Commons works are titled only by their file name ("HouMuWuDingFullView"): leave that out.
    const title = /\s/.test(img.title) && img.title !== img.caption ? img.title : '';
    const photo = `<img src="${imageUrl(e.picture ?? e.id, img.sizes, 900)}" alt="${esc(img.caption)}" width="${img.width}" height="${img.height}">`;
    // The picture opens larger over the chart, its page still beside it.
    return `<figure class="mount${onPaper(img.treatment) ? ' thing' : ''}"><button type="button" class="enlarge" data-enlarge="${esc(e.id)}" aria-label="Enlarge the picture" title="Enlarge">${photo}</button><figcaption>${title ? `${esc(title)}. ` : ''}${esc(img.credit)}, ${esc(img.license)}</figcaption></figure>`;
  }
}

/** Cut-outs and coins lie on the paper; photographs and paintings are mounted on it. */
const onPaper = (treatment: string) => treatment === 'cutout' || treatment === 'coin';
const imageUrl = (id: string, sizes: number[], want: number) => `${import.meta.env.BASE_URL}img/${esc(id)}/${sizes.find((z) => z >= want) ?? sizes[sizes.length - 1]}.webp`;
