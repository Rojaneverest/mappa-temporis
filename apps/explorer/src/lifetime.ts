// "Your lifetime": one life against 12,000 years (decision 69). Worked out from the Folio in the browser.
// The year of birth is kept in this browser only and never goes into a link.
import type { Folio, FolioEntry } from '../../../packages/render/src/folio.ts';

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const byWeight = (a: FolioEntry, b: FolioEntry) => a.prominence - b.prominence || a.years![0] - b.years![0];
/** Writing is about this old: the start of history in the strict sense. */
const WRITING = -3200;

export interface LifetimeFacts {
  age: number;
  /** Events on the chart from the year of birth on, oldest first. */
  events: FolioEntry[];
  /** As long before the birth as the birth is before today. */
  mirror: FolioEntry | null;
  /** How many lives of this length reach back to the first writing. */
  lives: number;
  /** People on the chart who were still alive, best known first, with the age at which they died. */
  shared: { person: FolioEntry; until: number }[];
}

/** A typed year of birth, if it can be one. */
export function birthYear(text: string, now: number): number | null {
  const y = /^\s*\d{4}\s*$/.test(text) ? Number(text) : NaN;
  return y >= now - 120 && y < now ? y : null;
}

export function lifetimeFacts(folio: Folio, birth: number, now: number): LifetimeFacts {
  const all = Object.values(folio.entries).filter((e) => e.years);
  const age = now - birth;
  const exact = all.filter((e) => e.kind === 'event' && !e.dates.startsWith('c.'));
  const target = birth - age;
  const mirror = exact.filter((e) => e.prominence <= 2 && Math.abs(e.years![0] - target) <= Math.max(1, age * 0.06))
    .sort((a, b) => Math.abs(a.years![0] - target) - Math.abs(b.years![0] - target) || byWeight(a, b))[0] ?? null;
  return {
    age,
    events: exact.filter((e) => e.prominence <= 3 && e.years![0] >= birth && e.years![0] <= now).sort((a, b) => a.years![0] - b.years![0] || a.prominence - b.prominence),
    mirror,
    lives: Math.round((now - WRITING) / Math.max(1, age)),
    shared: all.filter((e) => e.kind === 'person' && e.years![0] < birth && e.years![1] > birth && e.years![1] < now).sort(byWeight).slice(0, 8).map((person) => ({ person, until: person.years![1] - birth })),
  };
}

export function renderLifetime(folio: Folio, birth: number, now: number): string {
  const f = lifetimeFacts(folio, birth, now);
  const item = (e: FolioEntry, lead: string) => `<li><a href="#" data-go="${esc(e.id)}"><time>${lead}</time><span>${esc(e.title)}</span></a></li>`;
  return [
    `<header class="head block"><p class="over">Your lifetime</p><h2 class="xl">${birth} – today</h2><p class="dates">${f.age} year${f.age === 1 ? '' : 's'}, and ${f.events.length} events on this chart</p></header>`,
    '<section>',
    `<p class="lead">People have written things down for about 5,200 years. That is only ${f.lives} lives as long as yours so far, one after another.</p>`,
    f.mirror ? `<p class="lead">When you were born, this was as far in the past as your birth is now: <a href="#" data-go="${esc(f.mirror.id)}">${esc(f.mirror.title)}</a>, ${esc(f.mirror.dates)}.</p>` : '',
    '</section>',
    f.events.length ? `<section class="stops"><h3>While you have been alive</h3><ol>${f.events.map((e) => item(e, e.years![0] === birth ? 'born' : `age ${e.years![0] - birth}`)).join('')}</ol></section>` : '',
    f.shared.length ? `<section><h3>Alive when you were born</h3><ul class="list">${f.shared.map(({ person, until }) => item(person, `until you were ${until}`)).join('')}</ul></section>` : '',
    '<section><p class="remark">Your year of birth stays in this browser. It is not sent anywhere or put in links.</p></section><div class="rest"></div>',
  ].join('');
}
