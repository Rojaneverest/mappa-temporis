# Phase 5e, part one — the landmarks (2026-12-16)

Decision 61. An audit found that the chart was wide but thin: 19 of the 46 landmark (P1) lanes had no picture, no lane had a text of ours, and only 37 events said why they mattered.

## What changed
- **Our own words.** `content/notes.yaml` holds a short text for each of the 46 landmark lanes and for 82 landmark events. It is the first thing the side panel says, above the Wikipedia summary. The other landmark events already have a cause and a consequence from the war lens. The build fails if a landmark has neither.
- **Pictures.** Nineteen new ones, so every landmark lane has at least one. Each Commons description was read where the object could be in doubt: a "photograph" of the Meiji Emperor was a 1914 painting, and an Akkadian head was a modern replica. Both were swapped for the real thing.
- **Pictures stay beside their own lane.** A picture with another lane in between seemed to belong to the neighbour (Genghis Khan stood beside the Delhi Sultanate). A smaller picture on the right side now beats a larger one across a lane, and a picture may slide as far as its own height allows. On the world sheet 114 of 114 pictures are placed, 95 with no other lane in between.

## Repairs
- 43 wrong Wikipedia links. Ten came from titles with a comma, which YAML splits in two unless they are quoted. The schema now refuses a source without a prefix, and `pnpm links` checks that every cited page exists.
- Events entered twice: removed, or rewritten to tell something new. The duplicate check in `pnpm coverage` now also compares events in one lane that cite the same article.
- The closed side panel no longer shows as a strip on the right edge.

## Still true
- Density has not improved: 42 readable labels in an average era view (44 before), 4.5 pictures (4.2), 66% open paper. New pictures take room from minor labels.
- The figures in the notes were spot-checked against Wikipedia, not each one verified. Rojan has not reviewed the texts yet.
- `stonehenge-view` and `lamassu` have no room on the classical-world sheet, `xiongnu-buckle` none on the East Asia proof sheet.
