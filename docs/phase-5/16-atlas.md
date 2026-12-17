# Phase 5 — an atlas, not an app (2026-12-17, decision 71)

What `15-art-plan.md` proposed, built. **Decision 72 then simplified it** after Rojan used it: the table below is as it stands now. Rojan: "check the actual chart: when you keep zooming in, you find engravings,
you find artistic writings … the other elements should at least feel" like that.

## The interface
| Control | Drawn as | Where |
|---|---|---|
| Rose | A compass rose with split points; its needle takes the lens's colour and lies towards the index while that is open | `marks.ts` |
| Frame | A map's double border, plain strokes for the years, region names in carved capitals | `viewer.ts` (`drawFrame`) |
| Index | A contents page: Lenses, Threads, Ages. A pointed row gets a brush of its colour, and its engraving comes out of the paper below | `contents.ts` |
| Key | Hand-coloured patches in an inked line | `contents.ts` (`keyOf`) |
| Meanwhile | A section towards the end of every page, led to by the printer's pointing hand | `meanwhile.ts` (`digest`), `marks.ts` |
| Close | An inked cross in a ring, the same everywhere | `marks.ts` |
| An age | A wash over its years on the chart; the rest steps back | `viewer.ts` (`drawAge`) |
| World map | Coast lines that follow the shore, dotted borders, colour gathered at the edges | `atlas-worker.ts` |
| Side sheet | A chapter opening: engraving, native name, name in capitals, years, large first letter, one quotation | `panel.ts` |
| First visit | A title page whose border is 120 centuries, inked in as the chart loads; one of five pictures a day, each with a line from a voice on the chart | `index.html` |

Rules: two typefaces, both the chart's own (Cinzel for names, Source Serif for words); ink, with colour only as a wash
and only where it means something; red is "here" and dates; one ornament to a surface; nothing moves unless touched.
Places, sizes and shortcuts are those of decision 70.

## The chart
- The title reads from the wall: 25 pixels high in a 1440 window instead of 5.
- 101 engravings instead of 28, each beside its own state where there is room. They are a shadow in the paper from afar
  and come forward as you zoom in.
- 18 quotations set large on open paper.
- Native names are set whole in one typeface. Ancient Greek names stand in capitals without accents, as they were carved.
- No label breaks inside a word any more (nine did).

Share of 1440 × 900 screens with something to look at, all lenses off:

| Depth | an engraving, before | now | any picture or quotation, before | now |
|---|---|---|---|---|
| An age | 71% | 79% | 96% | 96% |
| A century | 16% | 34% | 62% | 65% |
| A lifetime | 3% | 9% | 17% | 22% |

(The table in `15-art-plan.md` was counted more generously; both columns here use one measure.)
The deepest view is still mostly words and open paper. More engravings alone will not change that: there are 1,870 such screens.

## Put right along the way
- A link opened on a phone showed the wrong centuries above the page: the camera jumped before it knew the page was
  there. A link with a saved view moved for the same reason, on a desktop too near the right edge. Both now land exactly.
- A typeface must never be named after a CSS keyword. The production build drops the quotes, browsers then ignore
  `Serif UI`, and the site falls back to Georgia while the development server looks right. There is a test for it.

## Checked
On the production build, in a headless browser: every control (49 steps), links, keyboard only, calm motion and a phone
(22), nine window sizes, eight saved links, the typefaces, and downloads that fail. 60 frames a second, as before.
Not checked: Safari, Firefox and a real phone.

## Adding to it
- An engraving: one line in `content/atmosphere.yaml` under its era. `lanes:` names the states it belongs to: the layout
  looks beside them first, and the first engraving in the file that names a state opens its page. Check the caption
  against the source's own description; several first guesses were wrong.
- A picture for the interface only: the same line without `region`, `span` and `size`, under `plates:`.
- `plate:` on a lens (`lenses.yaml`), a thread (`threads.yaml`) or an era (`sheets/*.yaml`) is what it brings out of the paper.
- `pages:` is what stands on each page of the index before anything is pointed at; `covers:` are the title page's
  pictures (the words are in `index.html`, and a test holds them to `voices.yaml`).
- `large: true` on a voice sets it large where there is room.
- Then `pnpm images` and `pnpm build:chart`.
