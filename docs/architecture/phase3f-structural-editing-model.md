# Phase 3F Structural Editing Model

**Status:** Phase 3F.9 — Full Score surface activation (structural commands on allowlist / UI wiring).
**Module:** `src/lib/structuralEditing/` (domain unchanged since 3F.8)

---

## Canonical measure identity

- Opaque branded `MeasureId` is identity.
- `order` is sequence metadata only.

Undo/redo restores exact IDs from history snapshots (no heuristic remint on redo).

---

## History / cache / persistence (Phase 3F.8)

- One history entry, one revision, one structural ChangeSet per command
- Exact snapshot Undo/Redo (measure order, IDs, notes, events, marks, routing)
- Topology invalidation from earliest affected measure forward
- Systems strictly before the boundary may reuse when membership hashes prove safety
- Viewport / caret remaps prefer surviving measure IDs (no spurious jump to measure 1)
- Persistence round-trip preserves topology + events + marks; migration idempotent
- Full Score and Current Part share one timeline; stale clipboard destinations reject

No new structural domain commands in 3F.8.

---

## Surface activation (Phase 3F.9)

- Six structural command types added to `FULL_SCORE_SURFACE_MUTATION_ALLOWLIST` via `FULL_SCORE_STRUCTURAL_SURFACE_ALLOWLIST`
- Full Score UI / keyboard / command-bus policy may dispatch them
- Domain planners and apply paths in `structuralEditing/` are unchanged

Still excluded: relation / expressive editing UI.

---

## Explicit exclusions

- No arbitrary measure reordering
- No measure duplication structural command
- No React / Zustand UI wiring in the `structuralEditing` domain module
