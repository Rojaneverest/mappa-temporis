# Phase 5 — the art of the interface: a review and a plan (2026-12-17)

Rojan, after decision 70: the navigation works, but "the buttons, the texts used, the icons … feel like it's for some
different commercial website", while the chart, zoomed in, gives engravings and artistic writing. Samples of the
direction, next to today's version: `art/1-parts.webp`, `2-screen.webp`, `3-sheet.webp`, `4-title.webp`.
**Waiting for Rojan's go.**

## What I see
Decision 70 took the chart's geometry (bars, dots, rings) and left its hand behind.

**The controls**
1. *One voice.* The chart writes in three: inscription capitals (title, regions, ages), serif italic (captions, quotes)
   and the plain label face. The controls use almost only the last. Decision 70 even took the capitals off the region
   names on the frame. Priestley's chart of 1769 has five kinds of lettering or more, each meaning something.
2. *App icons.* Magnifier, cross, chevron, arrow, switch, slider. The compass became an asterisk.
3. *Office graphics.* Bar charts in the lens list, metro stops in the side sheet, black pill buttons.
4. *Flat colour.* Solid blocks and pills, where the chart has inked grain and old maps have a wash.
5. *A flat world map*, beside nine beautiful old maps in the chart's own margin.
6. *No pictures.* 31 engravings, 9 old maps and some 330 pictures, and none reaches the controls until the sheet is
   scrolled. Every one of the 46 landmark lanes has a picture of its own; the sheet opens on a block of colour.
7. *No voice.* 91 quotes, all kept at the bottom of sheets.
8. *Nothing to discover.* The chart rewards looking closer; the controls show all they have at once.
9. *The opening* looks like a brand animation, and it is the first thing anyone sees.

**The chart**
10. It thins out exactly where the curious arrive. Share of screens with something to look at, 1440 × 900, all lenses off:

    | Depth | an engraving | any picture or quote |
    |---|---|---|
    | Era | 79% | 95% |
    | Century | 28% | 71% |
    | Detail | 8% | 32% |

11. Its inscription capitals stand only along the top and left edges, so they vanish as soon as you zoom in.
12. Its own title is 5 pixels tall at the wall view.
13. Engravings: Europe 7, Near East 5, Africa 4, every other region 2.

## The idea
**An atlas, not an app.** Every control already has an ancestor in a printed atlas; draw that instead.

| Control | Ancestor |
|---|---|
| Rose | The compass rose of a sea chart |
| Frame and ruler | A map's double border with its black-and-white scale |
| Index | The contents page: a list, then a picture in the empty half |
| Key | Hand-coloured swatches in an inked line |
| Depth | The scale bar |
| Meanwhile | The printer's pointing hand |
| Pointed-at label | A paper slip, like the mounts of the chart's pictures |
| World map | Coast lines, dotted borders, colour gathered at the edges |
| Side sheet | A chapter opening: plate, own-script name, large first letter, dates in red, one quote |
| Opening | The title page |

Rules: one ornament to a surface; ink only, with colour as a wash and only where it means something; nothing moves on
its own; places, sizes and shortcuts stay as they are.

## The plan
1. **Lettering and frame.** Cinzel for names, Source Serif for words, old-style figures and small capitals (both fonts
   have them already), red dates, the double border and scale. The label face stays for the chart's own labels.
2. **The marks.** About a dozen, drawn as one set: rose, reading glass, hand, scale, swatch, swelled rule, slip, star,
   arrows, "close" as a word. The hand is traced from an old type specimen (the sample borrows a Mac font).
3. **The map**, drawn as an engraving in the same worker.
4. **Pictures in the controls.** A lens brings its engraving out of the paper: 8 of 10 are in the chart now; climate and
   disease, and women in history, need one. Ages: the 9 old maps and the Tassili elephant. Threads: about 12 to find.
   The side sheet becomes a chapter opening.
5. **The title page.** Its border is 120 centuries, inked in as the chart loads; a line from Herodotus; the names in
   their own scripts.
6. **The chart.** A title that reads from the wall; about 60 more engravings, the thin regions first; a few great
   quotes set large on open paper.

Steps 1 to 3 are on screen all the time, so they come first. Each step can be published on its own.

## Later, if wanted
- The year in the calendar of the state under the pointer (1093 AH, Kangxi 21).
- Modern colour photographs printed in the chart's ink, with paintings and objects left in colour: to be tried, not assumed.

`art/*.mjs` are the drawings behind the samples: `kit.mjs` (the marks) and `map.mjs` (the engraved map) are meant to be reused.
