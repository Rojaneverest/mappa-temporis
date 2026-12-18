// The credits: where every picture, map, figure, word and letter on the chart comes from, under what licence. Kept out
// of the way (a word in the index's small print), and read from the pictures' own list only when it is opened.
import { LEAF } from './marks.ts';
import { esc } from './words.ts';

interface Picture { id: string; title: string; url: string; credit: string; license: string }

/** A licence's own page, where it has one. */
function licenceUrl(name: string): string | null {
  if (/^CC0/.test(name)) return 'https://creativecommons.org/publicdomain/zero/1.0/';
  const cc = name.match(/^CC (BY(?:-SA)?) (\d\.\d)(?: (\w\w))?/);
  if (cc) return `https://creativecommons.org/licenses/${cc[1]!.toLowerCase()}/${cc[2]}/${cc[3] ? `${cc[3]}/` : ''}`;
  if (/^OGL/.test(name)) return 'https://www.nationalarchives.gov.uk/doc/open-government-licence/version/1/';
  return null;
}
const licence = (name: string) => { const u = licenceUrl(name); return u ? `<a href="${u}" target="_blank" rel="noopener">${esc(name)}</a>` : esc(name); };
const link = (url: string, text: string) => `<a href="${esc(url)}" target="_blank" rel="noopener">${esc(text)}</a>`;
const source = (label: string, url: string, terms: string, termsUrl?: string) => `<li><span>${link(url, label)}</span><small>${termsUrl ? link(termsUrl, terms) : esc(terms)}</small></li>`;

/** `captions`: what the chart itself calls a picture, which reads better than an archive's file name. */
export async function renderCredits(manifestUrl: string, captions: Map<string, string>): Promise<string> {
  const pictures = Object.values(await fetch(manifestUrl).then((r) => r.json()) as Record<string, Picture>)
    .map((p) => ({ ...p, title: captions.get(p.id) ?? p.title })).sort((a, b) => a.title.localeCompare(b.title));
  const group = (name: string, list: Picture[]) => list.length ? `<section class="credits"><h3>${name} <small>${list.length}</small></h3><ul>${list.map((p) =>
    `<li><span>${link(p.url, p.title)}</span><small>${esc(p.credit)} · ${licence(p.license)}</small></li>`).join('')}</ul></section>` : '';
  const engravings = pictures.filter((p) => /^(atm|pl)-/.test(p.id)), maps = pictures.filter((p) => p.id.startsWith('map-'));
  const rest = pictures.filter((p) => !engravings.includes(p) && !maps.includes(p));
  return `<header class="head plain"><p class="over">Mappa Temporis</p><h2 class="xl">Credits</h2><p class="dates">Where the pictures, maps, figures and letters come from</p></header>
    <section><p class="lead">A personal project, made to be looked at. Every picture is in the public domain or under the licence named beside it. Those marked CC BY-SA appear here altered, printed in ink or cropped, and these versions are shared under the same licence. The words on the chart are our own unless they are quoted.</p></section>
    <section class="credits"><h3>Maps and figures</h3><ul>
      ${source('Borders of the world map: Cliopatria, Seshat Global History Databank', 'https://github.com/Seshat-Global-History-Databank/cliopatria', 'CC BY 4.0', 'https://creativecommons.org/licenses/by/4.0/')}
      ${source('Coastlines: Natural Earth', 'https://www.naturalearthdata.com/', 'Public domain')}
      ${source('Forms of government since 1789: V-Dem, via Our World in Data', 'https://ourworldindata.org/grapher/political-regime', 'CC BY 4.0', 'https://creativecommons.org/licenses/by/4.0/')}
      ${source('Largest religion today: Pew Research Center, via Our World in Data', 'https://ourworldindata.org/grapher/most-common-religion', 'CC BY 4.0', 'https://creativecommons.org/licenses/by/4.0/')}
      ${source('World population: estimates gathered by Our World in Data', 'https://ourworldindata.org/population-sources', 'CC BY 4.0', 'https://creativecommons.org/licenses/by/4.0/')}
      ${source('Summaries on the pages: Wikipedia, fetched as you read', 'https://en.wikipedia.org/', 'CC BY-SA 4.0', 'https://creativecommons.org/licenses/by-sa/4.0/')}
    </ul></section>
    <section class="credits"><h3>Letters</h3><ul>
      ${source('Cinzel, by Natanael Gama', 'https://github.com/NDISCOVER/Cinzel', 'SIL Open Font License 1.1', 'https://openfontlicense.org/')}
      ${source('Source Serif 4, by Frank Grießhammer for Adobe', 'https://github.com/adobe-fonts/source-serif', 'SIL Open Font License 1.1', 'https://openfontlicense.org/')}
      ${source('IBM Plex Sans Condensed', 'https://github.com/IBM/plex', 'SIL Open Font License 1.1', 'https://openfontlicense.org/')}
      ${source('Noto, for the names in their own scripts', 'https://notofonts.github.io/', 'SIL Open Font License 1.1', 'https://openfontlicense.org/')}
    </ul></section>
    ${group('Engravings', engravings)}${group('Old maps', maps)}${group('Pictures', rest)}<div class="rest bare">${LEAF}</div>`;
}
