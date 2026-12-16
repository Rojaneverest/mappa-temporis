# Phase 5 — the missing history (2026-12-16)

Decision 63. The audit named about ten countries and ten turning points that the chart skipped. Filling only those would have left the thin areas thin, so this pass also adds older peoples in the Americas, Africa, Oceania, Europe and the Near East.

## What was added
- **79 lanes** (387 → 466), in `content/lanes/<region>/wider.yaml`. Named in the audit: Kenya, DR Congo, Malaysia, Singapore, Ukraine, Colombia, Venezuela, Central America, Jamaica and the Gulf states. Also, among others: Prussia, Bohemia, Switzerland, Flanders & Belgium, Sicily & Naples, Georgia, Yemen, the Inuit, the Plains peoples, the Mixtecs, the Muisca, Chile, Troy, Ebla & Mari, Dilmun, Tartessos & Hispania, Roman Britain, Siberia, the Tarim oases, Ryūkyū, the Ainu, Samoa, Tahiti and Micronesia.
- **About 690 events.** 568 in the new lanes and 121 in existing ones: Zoroaster, Nicaea, the Talmud, Pasteur, Maxwell, the League of Nations, the Universal Declaration of Human Rights, the Panama Canal, jazz, Hindi film and more.
- **69 people**, **51 pictures**, and texts of our own for the four new landmark events and four new major lanes.
- Algeria now starts with the corsairs (1516) and Cuba with the Spanish conquest (1511).

## Making room
The first build lost twice as many labels as before, some of them landmarks. Two causes, two fixes in `scripts/build-chart.ts`:
- A lane's label room was averaged over its whole life, so a people with one event a millennium and ten in the 20th century got almost none. It is now worked out stretch by stretch (`DEMAND_CUTS`).
- A stretch with a major event now always keeps room for the narrowest label that still reads (`MAJOR_LABEL_ROOM`).

| World sheet | Before | After |
|---|---|---|
| Lanes | 387 | 466 |
| Size (units) | 88,094 × 52,730 | 135,403 × 52,730 |
| Events drawn | 1,584 | 2,200 of 2,526 |
| Labels without room (P1–P4) | 0 / 22 / 166 / 163 | 0 / 15 / 231 / 181 |
| Pictures | 114 of 114 | 164 of 165 |
| Era view: readable labels | 61 | 63 |
| Era view: pictures | 6.7 | 6.7 |
| Era view: open paper | 56% | 56% |

The sheet is half as wide again, and each view is about as full as before. Stretching the recent centuries was tried instead; it gained nothing.

## Checks
- `pnpm dates` is new: it asks whether the year of each event appears in the article it cites. `--since main` checks only what changed. A match is weak evidence (the year may be there for another reason), but a miss is worth a look. Of 689 new events, 21 have no match: each was read against its article and kept, because the article gives the date another way (a range, "1,800 years ago") or gives none.
- The figures in the new labels were compared with the same articles.

## Still open
- The sheet got wider faster than antiquity filled up: Kush in 300 BCE and the Maurya still look out on 71–81% open paper.
- Existing events from earlier phases have not been through `pnpm dates`: at Wikipedia's pace that takes over an hour.
- `red-cloud-photo` has no room on the world sheet; the Stalingrad and drill pictures have none under the war lens.
- The new wars have no bands or cause-and-effect notes in the war lens yet.
