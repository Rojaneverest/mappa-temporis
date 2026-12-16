# Phase 5d — the poster look (2026-12-16)

Branch `phase-5/poster-look`. Decision 60. Continues `00-richness-plan.md` §5d.

## What changed
- **Movements** (`content/field.yaml`, 56): currents that cross many lanes, in spaced capitals in the open paper, from "Farming spreads" to "The digital age". Each sits beside one of the lanes it names, and opens in the Folio with a short note, its lanes and its source. Their themes light them up under the lenses.
- **Zones** (15): region-periods as a pale box behind their lanes, named inside ("Greek Dark Ages", "Warring States", "Three Kingdoms"). A zone whose name finds no room is not drawn (only the warlord era, on the world sheet); it stays in the Folio and search.
- **Turning points** are named in their band across the chart, about once a screen at the era view (new short `title` on an era's `turningPoint`). The left margin keeps era names and maps; the force chips live in the era's Folio card.
- **Peoples** (`basis: people`): a line of round dots with the name set into the line, for peoples and language families rather than states: Germanic, Slavic and Bantu-speaking peoples, Austronesians, Yamnaya herders, early Vedic India. Branches out of them are dotted too.
- **The Slavs** were missing altogether; they now lead to Rus and Poland.
- **Palette**: the pigments are brighter and flat, and P1–P3 lanes are equally strong, so width carries importance. Lane names are white, or ink on the yellows, the orange and the pale archaeology tints. The Atlas was rebuilt in the same colours.

## How the titles are placed
After the landmark (P1–P2) labels and pictures, before everything quieter. The layout tries each size from large to small and every even way of breaking the title, and takes the free spot nearest one of the movement's own lanes and the middle of its time. Titles keep 500 units from each other and never cross a zone's edge.

## Also fixed
- Escape closes an open menu (Layers, Lenses, Threads) before it clears the selection.
- Pictures beside crowded lanes may stand further out: 94 of 95 are placed (it was 90). Earthrise, the Statue of Liberty and two coins are back.
- Long phase names shrink to fit instead of wrapping out of the lane; very short phases stay in the Folio.
- Date dots now count as ink, so nothing is set on top of them.
- `scripts/render-png.ts` loads only the pictures a view needs; it ran out of memory on the world sheet.

## Numbers (world sheet, era views at s = 0.1)
| | Before | After | Target |
|---|---|---|---|
| Readable labels | 41 | 44 | 150–250 |
| Pictures | 4.0 | 4.2 | 15–25 |
| Open paper | 69% | 66% | at most 20% |
| Labels without room (P1–P4) | 0 / 17 / 153 / 127 | 0 / 18 / 158 / 138 | — |

(Movement, zone and turning-point titles count as labels; the "before" chart had none.)

**The look changed a lot; the density hardly did.** Titles fill the field with something to read, but there are only ~70 of them plus the repeated turning points. What is left is pictures (5e: 100 of the 160 P1–P2 lanes have none) and the sheet's width. The targets came from a hand-set poster and should be looked at again after 5e.

## Not done from §5d
- One antique world map printed behind the whole sheet. The era tints, engravings, zones and bands already share that ground, so it needs a trial of its own.
- Frozen headers naming the group of each track ("Egyptians", "Indo-Europeans"). The pinned lane names already do most of this.
- On the classical-world sheet the Greek Dark Ages and Classical Greece zones find no room for their names.
