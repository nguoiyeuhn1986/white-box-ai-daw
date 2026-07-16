# Phase 3F Structural Editing Model

**Status:** Phase 3F.8 — history, cache, persistence, and surface synchronization.
**Module:** `src/lib/structuralEditing/`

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

No new structural commands. No relation editing UI. No Full Score allowlist expansion.

---

## Explicit exclusions

- No arbitrary measure reordering
- No measure duplication structural command
- No React / Zustand UI wiring in this module
- No Phase 3F.9
