// How the interface sets its words: dates as they are read, eras in small capitals, an ampersand worth looking at.
export const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** "843 – 2026" reads as "843 – today"; a range keeps one era when both ends share it. */
export const plainDates = (s: string) => s.replace(/ – 2026( CE)?$/, ' – today').replace(/^(.*?) CE – /, '$1 – ').replace(/^(.*?) BCE – (.* BCE)$/, '$1 – $2').replace(/\b(\d\d)(\d{3})\b/g, '$1,$2');

/** BCE and CE in small capitals (takes plain text, gives HTML). */
export const inEras = (s: string) => esc(s).replace(/\b(BCE|CE)\b/g, '<span class="ce">$1</span>');

/** "Faith & belief": the ampersand is the one letter a compositor was allowed to enjoy (plain text to HTML). */
export const amp = (s: string) => esc(s).replace(/ &amp; /g, ' <i class="amp">&amp;</i> ');

/** The flat version of an engraving, to be multiplied onto the paper. */
export const plateUrl = (id: string, w: 640 | 900) => `${import.meta.env.BASE_URL}img/${id}/plate-${w}.webp`;

/** As many whole sentences as fit in about that many letters (always at least one). */
export function firstSentences(text: string, letters: number): string {
  if (text.length <= letters) return text;
  let end = 0;
  for (const m of text.matchAll(/(?<![A-Z]|\b(?:c|ca|St|Dr|Mr|r|b|d|fl|lit|AD|BC))[.!?]["”’)]*\s+(?=[A-Z0-9“"])/g)) {
    const at = m.index + m[0].trimEnd().length;
    if (end && at > letters) break;
    end = at;
  }
  return end && text.length - end > 60 ? text.slice(0, end) : text;
}
