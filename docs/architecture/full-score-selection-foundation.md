# Full Score Selection Foundation

**Status:** Phase 3B.7 — semantic command targets under Full Score read-only policy.
**Module:** `src/lib/fullScoreInteraction/`
**Non-goals:** No editing commands, no note input, no Full Score mutation, no Phase 3B.8.

---

## Audit summary

### Stable IDs at render time

| ID | Before VexFlow paint | After paint / on SVG |
|---|---|---|
| `systemId` | `EngravedSystemPlan.systemId` | Slot `data-system-id`, host `dataset.systemId` |
| `measureId` | Plan `measureIds` / indices | Measure range attrs on slots; not per-note |
| `instrumentId` | `SystemStaffLayout` | Optional via hit-layer stamp (`data-instrument-id`) |
| `staffId` | `SystemStaffLayout` | Optional via hit-layer stamp (`data-staff-id`) |
| `noteId` | `notesByStaff` / tickables during engrave | Optional via hit-layer stamp (`data-note-id`) |
| `voiceId` | Content-hash / Part registries | Optional via hit-layer stamp (`data-voice-id`) |

### Geometry

- **Before paint:** system box, staff topology, estimated heights, continuous placements.
- **After paint:** VexFlow SVG paths; Current Part rebuilds hitboxes from `StaveNote` bounds.
- **Full Score hit index (3B.2):** plain `Rect` + semantic IDs collected from renderer-owned paint geometry callbacks. Never stored in engraving cache artifacts.
- **Cached artifact:** `systemId`, `width`, `height`, `svgMarkup`, `noteCount`, diagnostics — unchanged by hit-index generation.

### Stale after zoom / virtualization

- CSS zoom reuses cached SVG; pixel hitboxes go stale without rebuild.
- Layout revision includes `zoom` + `viewMode` (`page` | `continuous`) so zoom and Page/Continuous switches invalidate hit geometry without touching `buildSystemRenderCacheKey`.
- Continuous unmount drops DOM hosts and removes that system's hit index.
- Semantic selection IDs remain valid if notes still exist.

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

## Contracts (Phase 3B.1)

See `FullScoreSelectionState`, `FullScoreCaretState`, `FullScoreEntityRef`, `FullScoreMusicalPosition` in `src/lib/fullScoreInteraction/`.

Pure helpers:

- `createEmptyFullScoreSelection`
- `normalizeFullScoreEntityRef`
- `normalizeFullScoreSelectionRange`
- `pruneMissingFullScoreSelection`
- `compareFullScoreMusicalPositions`

Rules: deterministic ID ordering; distinct anchor/focus; range start ≤ end by musical order; prune missing entities; local `revision` only.

---

## Hit-test index (Phase 3B.2)

### Records

- `FullScoreHitBox` — plain geometry + semantic IDs (no DOM / VexFlow).
- `FullScoreSystemHitIndex` — one index per mounted system (`systemId`, `layoutRevision`, `boxes`).
- `FullScorePaintGeometryRecord` — renderer-owned post-paint callback payload.

### Pure helpers

- `buildFullScoreLayoutRevision` — includes zoom + viewMode
- `buildFullScoreSystemHitIndex`
- `hitTestFullScorePoint` / `hitTestMountedFullScorePoint`
- `mergeMountedSystemHitIndexes` — replace, never append for same system
- `removeUnmountedSystemHitIndex`
- `validateFullScoreHitIndex`
- `fullScoreHitDataAttributes` — stable `data-*` map for optional overlay stamp

### Priority

`note` (100) → `chord` (90) → `staff` (50) → `measure` (20) → `system` (10).
Ties: smaller area, then closer center-Y, then `entityId`.

### DOM boundary

`stampFullScoreHitLayer` / `clearFullScoreHitLayer` stamp a transparent overlay **after** artifact apply (`pointer-events: none`). Cached `svgMarkup` and engraving cache keys are never mutated.

### Diagnostics

`FULL_SCORE_HIT_ENTITY_ID_MISSING`, `FULL_SCORE_HIT_GEOMETRY_INVALID`, `FULL_SCORE_HIT_LAYOUT_STALE`, `FULL_SCORE_HIT_DUPLICATE_ENTITY`, `FULL_SCORE_HIT_SYSTEM_UNMOUNTED`, `FULL_SCORE_HIT_INDEX_EMPTY`.

---

## Note/chord selection (Phase 3B.3)

### Policy

- Single notehead click → one note
- Double-click note or chord hit → whole chord (normalized note IDs)
- Empty / system background → clear
- Ctrl/Cmd → toggle
- Escape → clear; Delete/Backspace swallowed (no mutation)

### State

Ephemeral `fullScoreInteractionStore` — separate from Current Part, not persisted, not in history, no `EditRevision`, no engraving cache invalidation.

Actions: `selectFullScoreEntity`, `toggleFullScoreEntity`, `selectFullScoreChord`, `clearFullScoreSelection`, `reconcileFullScoreSelection`.

### UX

`FullScoreSelectionStatus` — e.g. “1 note selected — Full Score read-only”.

---

## Range / multi-instrument selection (Phase 3B.4)

### Semantic range

`FullScoreSelectionRange`: start/end Rational positions, measure locus, instrument IDs, staff IDs. Drag rectangles are temporary only.

### Modes

- Shift-click extends from anchor (no anchor → normal select creates anchor)
- Drag-select after movement threshold (`FULL_SCORE_DRAG_SELECT_THRESHOLD_PX`)
- Whole measure / staff×measure from measure/staff hits
- Vertical multi-instrument via canonical `scoreOrder`

### Helpers

`resolveNotesInFullScoreRange`, `resolveStaffsInVerticalRange`, `normalizeFullScoreRangeSelection`, `extendFullScoreSelectionFromAnchor`, `reconcileRangeAfterScoreChange`, plus derived `deriveFullScoreRangeSelection`.

Hidden instruments excluded. Ranges survive virtualization and Page/Continuous switches (hit geometry rebuilds separately).

---

## Caret / keyboard navigation (Phase 3B.5)

Read-only musical caret. Prepares Phase 3C input; does **not** edit score data.

### Creation

- Empty staff click (clears selection; caret at staff×measure)
- Note click (selection + caret at note musical position)
- Keyboard navigation from a selected entity
- Survives Page↔Continuous (viewport geometry rebuilds; caret locus unchanged)

### Commands (UI-local — not command-bus mutations)

| Key | Command |
|---|---|
| ← / → | Previous / next event or rational grid |
| ↑ / ↓ | Adjacent visible staff (canonical orchestral order; piano upper/lower distinct) |
| Ctrl/Cmd + ← / → | Previous / next measure |
| Home / End | Measure start / end |
| Ctrl/Cmd + Home / End | Score start / end |
| Page Up / Page Down | Previous / next page or viewport system |

### Rules

- No note mutation, history, `EditRevision`, or engraving-cache invalidation
- Hidden staffs skipped; clef does not change staff identity
- System/page boundaries keep musical position stable when possible
- Cross-system moves emit `scrollRequest` so virtualized targets scroll into view
- Score changes reconcile to nearest valid staff/measure; new document clears caret

### Selection coordination

- Note click may set both selection and caret
- Caret move without Shift clears range extension focus
- Shift + navigation extends range selection
- Escape clears selection first, then hides caret
- Not coupled to Inspector edit focus

### Accessibility

`formatFullScoreCaretStatus` — e.g. “Piano, lower staff, measure 12, beat 3” (no internal IDs).

---

## Selection overlay (Phase 3B.6)

Cache-independent visual layer for selected notes/chords/ranges and the caret.

### Architecture

- `resolveFullScoreSelectionOverlay` — pure geometry from semantic selection + `mountedHits`
- `FullScoreSelectionOverlay` — SVG sibling under the CSS `scale(zoom)` wrapper in `OrchestralScoreRenderer`
- Never clones or mutates VexFlow SVG nodes
- Never embedded in cached engraving `svgMarkup`
- Does not change system content hash or invalidate system render cache

### Stale / zoom / Fit Width

- Layout-stamped: `expectedZoom` / `expectedViewMode` vs `mountedHits` (no setState-in-effect clears)
- Unmounted systems keep semantic selection; overlay emits no geometry until remount
- `layoutRevision` (includes zoom + viewMode) keys validity of marks

### Visuals

Muted note/chord/range fills, caret line; `pointer-events: none` so note hit testing is not blocked. No editing handles.

### Metrics (dev)

`visibleOverlayItemCount`, `lastResolveDurationMs`, `staleGeometryDiscardCount`.

---

## Read-only policy + command targets (Phase 3B.7)

### Semantic command target

`deriveFullScoreCommandTarget(selection, caret)` projects:

- `instrumentIds` / `staffIds` / `measureIds` / `noteIds` (sorted, unique)
- optional `range` and `caret` musical positions

Pure semantic payload for Phase 3C — no SVG geometry, viewport coords, React events, or store references. Does **not** dispatch.

### Mutation rejection

Every Full Score mutation attempt rejects with `EDIT_SURFACE_READ_ONLY`:

- Delete / Backspace / cut / paste
- Note input / pitch edit / staff / voice / relation shortcuts
- Expressive / performance / inspector edit / drag mutation

Rejected attempts create no history, no `EditRevision` bump, no ChangeSet, no engraving invalidation. Selection and caret are preserved.

### UI

- Selection / caret remain enabled; mutation toolbar stays disabled
- Inspector fields are non-editable when `layoutMode === "full"`; commits are blocked
- Restrained status feedback via `signalFullScoreReadOnlyMutation` (cooldown avoids held-key spam)
- Current Part command-bus paths remain unchanged when `surface === "currentPart"`
