# Living Atlas release handback

## Integrated scope

The main checkout carries the existing Living Atlas design, Discover, journeys, comparisons, mobile reading refinements and the removal of the second title on the world sheet. The five workstreams from phase-5/atlas-features include the final responsive map and playback fixes through 352ab04. Claude’s local launch settings stayed in its worktree. The Grand Atlas design study is excluded.

| Area | Where to check | Implementation |
| --- | --- | --- |
| Search | Press / and try Julius Ceasar, WWII or Han China. Review grouped results and recent searches. | search.ts, contents.ts, finding.css |
| Saved places | Press S. Save a view, edit its name, collection and local note, then reload. Export before clearing local data. | saved.ts, store.ts, saved.css |
| Sharing and print | Use Copy a link, Print or Save a picture on the saved page. Open a copy in another profile. | share.ts, print.ts, print.css, main.ts |
| Geography | Open World map with A. Drag, scroll, fit with 0 while the map has focus, select a region or compare dates. | moment.ts, atlas-worker.ts, geography.css |
| Time | Use the scale beneath the map. Step, play, pause and adjust speed. | watch.ts, watch.css |

## Integration fixes

A fresh-browser check showed that a second border year was absent from shared links. Open maps now serialize the optional borders parameter, including astronomical year 0 for 1 BCE. Old URLs remain valid. Local notes and saved names stay out of this parameter.

The newest border year previously depended on which historical chunks happened to be in memory. The atlas build and checked-in manifests now supply a stable coverage cutoff. The latest world data covers 2024. The map labels it explicitly and uses the last available borders for later dates. Verify this metadata when replacing the geography dataset.

## Verification before publication

- Rebuilt all chart sheets with pnpm build:chart. Ran pnpm typecheck, pnpm test (133 passing across 23 files) and BASE_PATH=/mappa-temporis/ pnpm --filter explorer build.
- Exercised the built app in Chromium at 1440 × 900 and 390 × 844. Checked discovery, typo and alias search, grouped results, map zoom, stepping across the BCE/CE transition, play and pause.
- Desktop checks included saving and editing a collection and note, reloading a saved view, copying a link without personal text, downloading a PNG and generating print output. Scrubbed, panned and zoomed a large map with 2024 borders, then opened its URL in a clean context and checked the restored comparison.
- The share tests include invalid inputs, legacy links, comparison, theme and journey state. Production delivery runs through .github/workflows/pages.yml on main.

## Limits

Saved data is local to the browser. Ancient borders are approximate. Coverage ends before the end of the timeline. Browser checks used Chromium and simulated phone sizing. Native Safari pinch, assistive technology, physical printing and every possible combination of map and reading tools have not been verified manually.
