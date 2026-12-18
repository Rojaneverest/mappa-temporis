// "Meanwhile…": everything happening at one moment, region by region: the states that existed,
// what happened around then (including items too minor to be drawn), who was alive, and what
// people said. Built from the Folio in the browser, so it costs nothing until it is opened. A short version stands towards the end of every page.
import type { Folio, FolioEntry } from '../../../packages/render/src/folio.ts';
import { formatYear } from '../../../packages/core/src/dates.ts';
import { LEAF, RULE, word } from './marks.ts';
import { esc, inEras, plainDates } from './words.ts';


/** How far around the year to look: wide in deep time, narrow in the crowded recent centuries. */
export function windowFor(year: number): number {
  if (year < -3300) return 250;
  if (year < -1000) return 50;
  if (year < 500) return 25;
  if (year < 1500) return 15;
  if (year < 1800) return 10;
  return 5;
}

/** A clicked year rounded the way it is read: 150 BCE rather than 151 BCE (1 BCE is year 0). */
export function roundYear(year: number): number {
  const w = windowFor(year);
  const step = w >= 50 ? 10 : w >= 15 ? 5 : 1;
  if (year > 0) return Math.max(1, Math.round(year / step) * step);
  return 1 - Math.round((1 - year) / step) * step;
}

export class Meanwhile {
  private folio: Folio;
  private regions: string[];
  private inkOf: (laneId: string, year?: number) => string;
  private byKind: Record<string, FolioEntry[]> = {};

  constructor(folio: Folio, regionNames: string[], inkOf: (laneId: string, year?: number) => string) {
    this.folio = folio;
    this.regions = regionNames;
    this.inkOf = inkOf;
    for (const e of Object.values(folio.entries)) if (e.years) (this.byKind[e.kind] ??= []).push(e);
  }

  /**
   * The short version, towards the end of a page: what was going on elsewhere, one thing from each other region. What
   * lasted for long can be looked at from its beginning, its middle and its end.
   */
  digest(e: FolioEntry, at?: number): string {
    if (!e.years) return '';
    const [a, b] = e.years, mid = roundYear(Math.round((a + b) / 2));
    const stops = b - a > 3 * windowFor(mid) && e.kind !== 'person' ? [a, mid, b] : [e.kind === 'person' ? mid : a];
    const year = at ?? stops[0]!, w = windowFor(year);
    const found = this.regions.filter((r) => r !== e.region).flatMap((region) => {
      const best = (this.byKind.event ?? []).filter((x) => x.region === region && x.id !== e.id && Math.abs(x.years![0] - year) <= w)
        .sort((x, y) => x.prominence - y.prominence || Math.abs(x.years![0] - year) - Math.abs(y.years![0] - year))[0];
      return best ? [best] : [];
    });
    if (!found.length && stops.length < 2) return '';
    const name = (y: number) => (y >= new Date().getFullYear() ? 'today' : inEras(formatYear(y).replace(/ CE$/, '')));
    const pick = stops.length > 1 ? `<p class="when-pick" role="group" aria-label="Around which year">${stops.map((y) => `<button type="button" class="word${y === year ? '' : ' quiet'}" data-digest="${y}" aria-pressed="${y === year}"><span>${name(y)}${RULE}</span></button>`).join('')}</p>` : '';
    const list = found.length ? `<ul class="list">${found.map((x) => `<li><a href="#" data-go="${esc(x.id)}"><time>${inEras(plainDates(x.dates))}</time><span>${esc(x.title)}<small>${esc(x.region)}</small></span></a></li>`).join('')}</ul>` : '<p class="remark">The chart has nothing from elsewhere so near that year.</p>';
    return `<h3>Meanwhile, elsewhere</h3>${pick}${list}<p class="all">${word(`Everything around ${name(year)}`, `data-mw="${year}"`)}</p>`;
  }

  /** The panel's HTML for a year (astronomical). Links use data-go, so the panel can fly to them. `from` is the page it
   *  was opened from. */
  render(year: number, from?: FolioEntry): string {
    const w = windowFor(year);
    const alive = (e: FolioEntry) => e.years![0] <= year && e.years![1] >= year;
    const near = (e: FolioEntry) => Math.abs(e.years![0] - year) <= w;
    const states = (this.byKind.lane ?? []).filter(alive);
    const events = (this.byKind.event ?? []).filter(near);
    const people = (this.byKind.person ?? []).filter(alive);
    const voices = (this.byKind.voice ?? []).filter(near);
    const daily = (this.byKind.daily ?? []).filter(alive);
    const count = (n: number, one: string, many: string) => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;
    const [n, era] = formatYear(year).split(' ');
    const item = (id: string, when: string, what: string) => `<li><a href="#" data-go="${esc(id)}"><time>${inEras(when)}</time><span>${what}</span></a></li>`;
    const parts: string[] = [
      `<header class="head plain year">${from ? `<p class="return"><button type="button" class="word" data-back="${esc(from.id)}"><span>back to ${esc(from.title)}${RULE}</span></button></p>` : ''}<p class="over">Meanwhile, around</p><h2>${Number(n).toLocaleString('en-US', { useGrouping: Number(n) >= 10000 })}${era || year < 1000 ? `<span class="ce">${era ?? 'CE'}</span>` : ''}</h2>
        <p class="dates">${count(states.length, 'state or people', 'states and peoples')}, ${count(people.length, 'person we know', 'people we know')}, and ${count(events.length, 'event', 'events')} within ${w} years</p>
        <p class="turns"><button type="button" class="word" data-mw="${year - w}"><span>${w} years earlier${RULE}</span></button><button type="button" class="word" data-mw="${year + w}"><span>${w} years later${RULE}</span></button></p>
        <p class="remark held">The red line holds this year across the chart. Drag the chart sideways to travel along it.</p></header>`,
    ];
    for (const region of this.regions) {
      const inRegion = (e: FolioEntry) => e.region === region;
      const st = states.filter(inRegion).sort((a, b) => a.prominence - b.prominence || a.title.localeCompare(b.title));
      const ev = events.filter(inRegion).sort((a, b) => a.years![0] - b.years![0] || a.prominence - b.prominence);
      const pp = people.filter(inRegion).sort((a, b) => a.prominence - b.prominence || a.years![0] - b.years![0]);
      const vv = voices.filter(inRegion);
      const dd = daily.filter(inRegion);
      if (!st.length && !ev.length && !pp.length) continue;
      parts.push(`<section class="there"><h3>${esc(region)}</h3>`);
      // Who shared the region, each with a slip of its own ink.
      if (st.length) parts.push(`<p class="states">${st.map((s) => `<a href="#" data-go="${esc(s.id)}"${s.prominence <= 2 ? ' class="great"' : ''}><i class="patch s" style="--c:${this.inkOf(s.id, year)}"></i>${esc(s.title)}</a>`).join(' ')}</p>`);
      if (ev.length) parts.push(`<ul class="list">${ev.map((e) => item(e.id, plainDates(e.dates), esc(e.title))).join('')}</ul>`);
      if (pp.length) parts.push(`<ul class="list">${pp.map((p) => item(p.id, `aged ${Math.max(0, year - p.years![0])}`, `<b>${esc(p.title)}</b>${p.role ? `, ${esc(p.role)}` : ''}`)).join('')}</ul>`);
      for (const v of vv) parts.push(`<blockquote>“${esc(v.quote!.text)}”<cite>${esc(v.quote!.speaker)}, ${inEras(plainDates(v.dates))}</cite></blockquote>`);
      if (dd.length) parts.push(`<ul class="list">${dd.map((d) => item(d.id, 'daily life', esc(d.title))).join('')}</ul>`);
      parts.push('</section>');
    }
    return `${parts.join('')}<div class="rest bare">${LEAF}</div>`;
  }
}
