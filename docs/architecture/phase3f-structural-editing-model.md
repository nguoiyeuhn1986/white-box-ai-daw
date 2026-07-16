# Phase 3F Structural Editing Model

**Status:** Phase 3F.3 — atomic measure insertion + deletion (no ranges, no UI).
**Module:** `src/lib/structuralEditing/`

---

## Canonical measure identity

- Opaque branded `MeasureId` is identity.
- `order` is sequence metadata only — never treat array index or `order` as identity.
- New measure IDs are minted through `EditingIdFactory` via `createStructuralMeasureIdFactory`.
- Deleted measure IDs are removed from topology; undo restores the exact same ID from history.

Owner of measure order: `OrchestralScoreDocument.timeline` (`ScoreTimeline`).
Command-bus history may carry optional `timeline` so undo/redo restores opaque IDs.

---

## Measure duration policy

`MeasureDurationSpec`:

| Spec | Meaning |
|------|---------|
| `inherit` | Effective meter of a reference neighbor (default 4/4) |
| `meter` | Explicit `{ numerator, denominator }` → whole-note Rational |
| `explicit` | Rational duration; `pickup: true` marks anacrusis-style bars |

All instruments share one global measure topology.

---

## Structural command boundary

### Phase 3F.2 — `INSERT_MEASURE_V1`

- Pure planner / apply / history transaction
- Empty new measure; no synthesized rests
- Meter events created only when needed; restore following meters when required

### Phase 3F.3 — `DELETE_MEASURE_V1`

- Pre-flight: `analyzeMeasureDeletion`
- Explicit `contentPolicy`: `requireEmpty` | `deleteContents`
- Explicit `spanPolicy`: `rejectCrossing` | `remapSafely`
- Last remaining measure is rejected (`DELETE_MEASURE_LAST_MEASURE`)
- Visual rendering rests are not canonical content
- Tempo / key / meter events use pure repair planning so following measures keep effective state
- One history entry, one revision; redo deletes the same MeasureId (no heuristic remint)

---

## Timeline remapping responsibility

`StructuralTimelineRemapEntry` actions:

`preserve` · `move` · `remove` · `split` · `truncate` · `reject`

---

## Explicit exclusions

- No measure range insert/delete (Phase 3F.4+)
- No split / join execution yet
- No React / Zustand UI wiring
- No Full Score surface allowlist expansion for structural commands
