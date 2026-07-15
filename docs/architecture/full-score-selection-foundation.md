# Full Score Selection Foundation

**Status:** Phase 3B.1 — contracts and pure helpers only.  
**Module:** `src/lib/fullScoreInteraction/`  
**Non-goals:** No VexFlow changes, no Full Score pointer handlers, no Full Score editing, no Phase 3B.2.

---

## Audit summary

### Stable IDs at render time

| ID | Before VexFlow paint | After paint / on SVG |
|---|---|---|
| `systemId` | `EngravedSystemPlan.systemId` | Slot `data-system-id`, host `dataset.systemId` |
| `measureId` | Plan `measureIds` / indices | Measure range attrs on slots; not per-note |
| `instrumentId` | `SystemStaffLayout` | Not on SVG nodes |
| `staffId` | `SystemStaffLayout` | Not on SVG nodes |
| `noteId` | `notesByStaff` / tickables during engrave | **Not** exposed as `data-note-id` |
| `voiceId` | Content-hash / Part registries | Not on Full Score SVG |

### Geometry

- **Before paint:** system box, staff topology, estimated heights, continuous placements.
- **After paint:** VexFlow SVG paths; Current Part rebuilds hitboxes from `StaveNote` bounds. Full Score keeps **no** post-paint note hit map today.
- **Cached artifact:** `systemId`, `width`, `height`, `svgMarkup`, `noteCount`, diagnostics — not queryable note/staff hit geometry.

### Stale after zoom / virtualization

- CSS zoom reuses cached SVG; pixel hitboxes go stale without rebuild.
- Continuous unmount drops DOM hosts; semantic selection IDs remain valid if notes still exist.
- Viewport anchors use `measureId` / `systemId` / relative Y — not note pixels.

### Current Part reuse

- **Safe to reuse as identity:** note / mark / relation **IDs**.
- **Not safe as Full Score interaction model:** Part `StaffHit`, Part hitbox registries, `inputCaret`, single-part selection UX without `systemId`.

### Full Score-specific state

- Selection/caret must carry `systemId` + multi-staff context.
- Must stay separate from Current Part store selection; part switching must not copy Part selection into Full Score.
- Ephemeral only: no score-document persistence, no history, no `EditRevision`, no engraving cache invalidation.

### Read-only policy

- Product UI: Full Score is read-only.
- Phase 3A command bus: `surface === "fullScore"` / `readOnly` → `EDIT_SURFACE_READ_ONLY`.
- Phase 3B.1 selection contracts are inspect-ready identity only; mutation remains rejected.

---

## Contracts

See `FullScoreSelectionState`, `FullScoreCaretState`, `FullScoreEntityRef`, `FullScoreMusicalPosition` in `src/lib/fullScoreInteraction/`.

Pure helpers:

- `createEmptyFullScoreSelection`
- `normalizeFullScoreEntityRef`
- `normalizeFullScoreSelectionRange`
- `pruneMissingFullScoreSelection`
- `compareFullScoreMusicalPositions`

Rules: deterministic ID ordering; distinct anchor/focus; range start ≤ end by musical order; prune missing entities; local `revision` only.
