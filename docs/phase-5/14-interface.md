# Phase 5 — the interface in the chart's own ink (2026-12-17, decision 70)

## What was wrong
The chart had its own hand: Plex Condensed on paper, lanes with round ends, stops, 45-degree bends. The interface on
top of it was made of ordinary web parts: system-font buttons, rounded cards with shadows, a blue-grey map with its own
sea, menus that all looked alike. Nothing connected the two, and seven controls did seven jobs in seven places.

## The idea
One object. The interface uses the chart's typefaces, its paper and its three signs, and it hangs on the frame.
- **A row is a slice of a lane.** Pointed at, it swells, as the great states do on the chart; chosen, it stays full.
- **A surface** is a square sheet attached to the frame, or a round lane. Nothing floats, nothing casts a shadow.
- **Colour means something**: a lens, a thread, a state, or (red) where you are. The rose's needle takes the lens's colour.

## The four corners
| Corner | Job | Holds |
|---|---|---|
| Top left | What you look through | The rose opens the index: find, lenses, threads, time. Shut, it leaves the name and key of the lens that is on |
| Bottom left | When | The year under the pointer, its age, the world map, Meanwhile |
| Bottom right | Where, and how deep | The overview (drag in it) and four depths: Wall, Era, Century, Detail |
| Right | What you picked | The side sheet: the lane's colour runs down its edge and changes where the chart changes; events are stops on it |

- Every lens and thread shows *when* its story happens, as a small picture of time at the end of its row.
- The map and the overview wear the colours of the lens. Pressing a colour in a key shows it alone.
- Following a thread keeps the whole way in a bar at the top of the sheet.
- The chart draws itself while it loads, and says so when it cannot.

## Keys
`.` index · `/` or Cmd-K find · `K` lenses · `T` threads · `L` time · `A` map · `Y` Meanwhile · `0` whole wall · `+` `-` zoom ·
arrows move · `Esc` empties the find field, shuts the index, then the sheet · `D` drawing times

## Where it lives
`style.css` (all of the look), `contents.ts` (index, keys, signs), `moment.ts` and `atlas-worker.ts`, `locator.ts`,
`panel.ts`, `inks.ts` (what a lane wears under a lens), `ask.ts` (downloads that try again), and the frame itself in
`viewer.ts` (`drawFrame`, `drawPointed`). The build subsets the same fonts for the interface into `public/fonts/ui`
(under 300 KB). A new lens, thread or age in `content/` appears in the index by itself.

## Put right along the way
- The picture on a turning point's sheet was missing on all 37 cards since the war lens (2026-12-17); the folio now names it.
- A missed download no longer leaves the map empty or the page blank: it is asked for again, three times.
- A typed year is meant exactly (1066 used to open as 1065). Going to an age fills the screen with it.
- The chart can be pulled out from under the corners, so nothing stays hidden behind the map.

## Checked
Every control, in a headless browser on the production build: 49 steps on a desktop window, and 22 more for links, keyboard only, calm
motion and a phone; nine window sizes from 1920 × 1080 to 844 × 390 with nothing covering anything else; simulated failed
downloads; 60 frames a second, as before. Not checked: Safari, Firefox and a real phone.
