# Mappa Temporis — handover for Claude Code

## Start here

Rojan likes **Direction III, the Living Atlas**, and the first working slice of it. Open [the live explorer](http://localhost:5317/) at the root URL, with no hash. That is the design baseline. Continue in the real explorer, in small, reviewable passes. The immediate scope is the first viewport.

**The chart is the hero.** Visitors should be able to see civilizations coexisting, follow time down the page, move across regions and zoom into individual stories from the moment the chart loads. Preserve the historical content, lane design, layer behavior and continuous deep zoom. The work is in how people enter, orient themselves and explore.

The current work is local and uncommitted. Run `git status --short` and inspect untracked files as well as the diff. In particular, `frame.ts` and `frame.css` are new. A checkout of the last commit alone will miss the work Rojan reviewed. Read `CLAUDE.md`, `docs/PLAN.md` and `docs/DECISIONS.md` for project conventions.

## Why the direction changed

The earlier hybrid combined a museum homepage, cream-and-green book spreads, a dark object gallery and a separate comparison page. Each had its own visual identity. Rojan found the result fragmented and the entry page generic. It obscured what was special about Mappa Temporis. Decision 76 records that experiment. The Living Atlas supersedes it as the design direction.

Use the experience of navigating a single illustrated historical document as the organizing idea. A first-time visitor should quickly progress from “How much history is here?” to “How do I read this?” to “I didn't realize those things happened at the same time.”

Keep the paper warm, the text in charcoal, secondary information in graphite and the current position in vermilion. Leave the rich colors to the civilizations. Use expressive serif typography for history and identity, quiet functional lettering for controls, and carefully aligned numerals. Preserve the chart's native lettering. Let rules, scales, inscriptions and marks earn their place by helping the reader navigate. Avoid a hero banner, feature cards, promotional copy, automatic tours, simulated bindings and abrupt changes of theme.

## The small slice already implemented

| Area | Current behavior |
| --- | --- |
| Entry | The world sheet at `/` and `#home` opens directly on the live canvas. The compass and wordmark return to this composition. The index starts closed and the map folded. Existing chart deep links still open their saved views. |
| Composition | The camera uses the real Roman Empire lane as a horizontal anchor and **44 BCE** as the center year. The initial 117 CE crop clipped inscriptions. The revised view gives Rome, Greece, neighboring regions, portraits and engravings room together. Phones use a tighter crop around Rome and the coins. |
| Top margin | A compass rose and wordmark, current historical age and dates, earlier/later age controls, search and zoom. The age name opens its existing reading panel. The age controls are hidden at widths of 900 px or less. |
| Right margin | A first working chronology navigator compresses the actual civilization lanes into a vertical strip from 10,000 BCE to today. A red outline marks the visible years, with a horizontal position indicator inside. Drag or click to move through time at the current zoom. Keyboard navigation is supported. It appears from 1024 px wide and 550 px high. |
| Bottom margin | The folded map gives the center year, Explore year and World map. Desktop has a first-use gesture hint. The year ruler and pointer line still belong to the canvas. |

This is a working design study inside the app. The older experimental routes and components still exist, including `#gallery`, `#collection`, `#chapters`, `#object=…` and `#compare=117`. Some panel links still reach them. They were left in place to keep this pass small. Their presence does not imply approval of those designs. The illustration, object and comparison capabilities may be useful later within the atlas.

## Recommended next pass — first viewport only

1. **Inspect the real opening before editing.** Capture it at a wide desktop size, a short laptop size, a tablet and a narrow phone. Look for clipped inscriptions, awkward edges, dead space and tiny labels. Judge whether the direction of time and the relationship between regions are clear without explanation.
2. **Refine the composition.** Keep 44 BCE as the reference. Tune the responsive framing against meaningful landmarks on the chart. Check whether a single zoom step reveals useful new detail. Avoid changing historical data or hand-positioning lanes to fix a crop.
3. **Unify the margins.** Check the alignment of the masthead, region headings, index, ruler, navigator and bottom strip. Reduce competition between labels. Make the active year and current period easy to distinguish. Check how much vertical space the headers consume on phones and short screens.
4. **Make the navigator legible.** Check whether a first-time reader can recognize the visible window and discover that it drags. Inspect the density of the miniature lanes, contrast, focus state, and alignment at both ends of time. Check what age switching does at minimum zoom. Consider a compact orientation cue on phones only if the chart retains enough room.
5. **Review the result in the app.** Share the localhost root link, a short explanation of the changes and anything still unresolved. Keep this review focused on the opening. Defer the broader redesign until the opening feels convincing.

## Opening pass, 18 December (decision 77)

Done: lane-name row only when a name is set; the age at every width and on phones beside the year; graphite age dates; age arrows that work at full zoom-out; a lower masthead on short screens; a calmer navigator with year marks, an age wash and a hover year. Checked at 1440×900, 1280×640, 1024×768, 768×1024 and 375×812 in Chromium, plus pasted links, reload, wheel zoom, the world map, the 1 BCE / 1 CE crossing and the return home.

Second pass (decision 78, desktop only): the opening is slightly closer so its labels read; the rose, the index and the year's red mark share the ruler's axis; the zoom tools sit over the navigator; region names keep clear of the right edge.

Third pass (decisions 79–81, desktop): thinner margins; then one printed sheet: every margin on the chart's paper and grain, the only lines a closed double neatline round the chart, the right margin a plain engraved scale of years (no coloured strands), no zoom tools, every frame word in the book face on a shared grid of axes and edges.

Still open: the phone crop clips "Christianity spreads" at the left edge; Safari and physical touch devices remain unverified.

## Permanent frame pass, 18 December (decision 82)

Done: the sheet no longer links to the old museum pages (routes kept, unlinked); search finds periods, lenses and regions as well as every entry and year, and ranks states named by the query first; the year strip stays put when a page opens; the index's guide names the scale and what search finds. Next in the sequence: navigation through time, starting with how the world map relates to the year strip (opening the map still replaces the strip).

## Moving through time, 18 December (decision 83)

Done: the world map opens above the year strip instead of replacing it; a "meanwhile" page holds its year as a red line across the chart (with its year on the ruler), and while it is held the strip and the map show that year; the ruler marks the middle of the chart with the strip's red diamond. Still to explore: dragging the held line itself up and down, and whether the age should follow the held year.

## Interaction, 18 December (decision 84)

Done: Back and Forward retrace steps (pages, flights, jumps) while panning and zooming stay out of history; 0 flies out to the whole of time from where you are; home travels; a picked thing stays in sight beside its page; reduced motion makes every change immediate. Unverified: Safari's swipe-back and real trackpad gestures.

## Reading, 18 December (decision 85)

Done: names in pages and in the found list mark their item on the chart (or point to it with an arrowhead on the frame); pictures open larger over the chart beside their page with their credits; a state can be kept beside the chart as a strip held at the same years; following a thread is the guided journey, retraced by Back. The old #compare, #object and #chapter routes are now superseded in the chart; they remain in the code, unlinked. Not yet: engravings (plates) do not enlarge; the strip shows only the atmosphere layer, not lenses or threads.

## Finishing, 18 December (decision 86)

Done: Safari trackpad pinch on the chart and pictures (gesture events) without page zoom; arrow keys stay with the focused page; focus returns from an enlarged picture; the lane-name row eases in and out; the last interface shadow removed. Measured and left: data requests start at 27 ms, the chart is ready in about 1.7 s locally, a frame costs about 0.45 ms. Unverified on real hardware: Safari's gestures (simulated here in Chromium) and swipe-back.

## Longer-term sequence

1. **Permanent frame.** Settle the minimum always-visible instruments, universal search and reference index.
2. **Navigation through time.** Refine the overview and the relationship among ruler, year, age and historical world map. Explore a pinned shared-year line so readers can travel across regions at one moment.
3. **Interaction.** Make zoom, camera travel, selection, return to overview and retracing a previous view predictable. Respect reduced motion.
4. **Reading and inspection.** Keep the selected lane and surrounding history in view while reading. Enlarge objects in context with original credits. Bring comparisons and guided journeys into the continuous chart.
5. **Finishing.** Review typography, scale transitions, keyboard and touch behavior, loading, responsive layouts and performance together.

## Code map

All explorer paths below are relative to `apps/explorer/`. This is a TypeScript/Vite app using CanvasKit and workers.

| File | Responsibility |
| --- | --- |
| `index.html` | Masthead, period controls, overview, chart canvas and sheets |
| `src/frame.ts` | `bindFrame()`, opening camera, live period, miniature lanes and scrubbing |
| `src/frame.css` | New frame styling and responsive rules. Loaded after `style.css` and `museum.css`, so check the cascade. |
| `src/main.ts` | `freshOpening`, `navigate()`, hash restoration, layout insets and focus updates |
| `src/viewer.ts` | Camera, input, zoom, tile rendering, ruler and pinned headings. The frame uses `bounds`, `openAt()` and `seek()`. |
| `src/moment.ts`, `src/contents.ts`, `src/panel.ts` | Year and world map, index and search, reading panel |
| `src/museum.ts`, `src/museum.css` | Earlier experiment plus shared header and routing. Inspect dependencies before removing anything. |

Use `packages/core/src/dates.ts` for historical dates. Astronomical year 0 is 1 BCE and −43 is 44 BCE. The time scale varies along the sheet. Use `yearToY` and `yToYear` from `packages/render/src/displaylist.ts` for chart coordinates.

## Run and verify

Reuse the running server if available. With generated chart files present, this command starts the explorer from the repository root.

```sh
pnpm --filter explorer dev --host 127.0.0.1 --port 5317 --strictPort
```

If the chart data is missing, run `pnpm build:chart` first. Use these checks after editing.

```sh
pnpm typecheck
pnpm test
BASE_PATH=/mappa-temporis/ pnpm --filter explorer build
git diff --check
```

The last viewport pass passed type checking, all 37 unit tests and the production build. Chromium checks covered 1440×900, 1024×768 and 390×844, including the opening year, zoom, search, index and year panel. Desktop checks also exercised age changes, the overview and return home. These were browser checks at simulated sizes. Physical touch devices and Safari remain unverified.

After changes, also test a pasted chart URL, reload after panning, wheel and pinch zoom, the world map, and transitions across 1 BCE and 1 CE. Check that switching between the opening and a saved view preserves the intended camera. The root URL is the review entry point. An existing tab with a `#v=…` hash will intentionally restore a different view.
