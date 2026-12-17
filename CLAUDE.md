# Mappa Temporis

A deep-zoom atlas of world history (UsefulCharts-style, much larger, calm by default).

- The master plan is `docs/PLAN.md`; locked decisions are in `docs/DECISIONS.md`. Read both before changing direction, and log new decisions there.
- Personal, non-commercial project: any openly viewable image source is allowed, but every image keeps a credit and a `rights` field.
- "Calm by default": every item has a prominence P1–P5; P4 is drawn faint, P5 is not drawn. Never add canvas content without a prominence.
- Dates are written human-style in YAML ("c. 138 BCE", "202 BCE – 220 CE") and stored as astronomical years (1 BCE = 0). Use `packages/core/src/dates.ts`; never do BCE arithmetic by hand.
- Images are declared on lanes in YAML (`source: met:<id>` or `commons:File:<name>`); `pnpm images` fetches and processes them and regenerates `docs/CREDITS.md`.
- Our own short texts on landmark lanes and events live in `content/notes.yaml`; the build requires one for every P1 item (events explained by a lens are exempt).
- Every P1–P2 event needs a cause and a consequence (in a lens's `notes:`, or `content/why.yaml`); the build requires it. Say why it happened and what it changed, never just what it was.
- Quote a source whose title has a comma: `["wikipedia:Batavia,_Dutch_East_Indies"]`. `pnpm links` checks that every cited Wikipedia page exists; `pnpm dates --since main` checks that each new event's year appears in its article.
- Lens content lives in `content/lenses/<id>.yaml`. `power.yaml` gives every state lane a form of government and `religion.yaml` a faith (`states:`); a new state lane needs an entry in both, or it recedes under those lenses.
- Movements, zones (region-period boxes) live in `content/field.yaml`; `basis: people` on a lane draws a people or language family as dots. The layout finds their place.
- Layout lives in `packages/layout` (tracks, collision grid, density budgets); never hand-place lanes — use the optional `column:` pin only as a last resort.
- The interface is drawn in the chart's own ink (decision 70, `apps/explorer/src/style.css`): a surface is a square sheet on the frame or a round lane, the type is the chart's, and colour must mean something. No floating cards, shadows or second typeface. New lenses, threads and ages appear in the index by themselves.
- Run `pnpm build:chart` to compile `content/` into the display list, `pnpm dev` to open the explorer, `pnpm test` for unit tests.

## Working agreement
- Rojan wants Claude to keep going phase by phase without asking for approval: commit as work lands, use a branch per phase and merge it into `main` when the phase is verified. Don't stop to ask about git.
