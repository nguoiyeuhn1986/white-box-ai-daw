# Phase 3F Structural Editing Model

**Status:** Phase 3F.2 — atomic measure insertion (no deletion, no UI).
**Module:** `src/lib/structuralEditing/`

---

## Canonical measure identity

- Opaque branded `MeasureId` is identity.
- `order` is sequence metadata only — never treat array index or `order` as identity.
- New measure IDs are minted through `EditingIdFactory` via `createStructuralMeasureIdFactory`.
- Live and retired IDs must not overlap (`retiredMeasureIds` vs topology).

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

Kinds:

`insertMeasure` · `deleteMeasure` · `splitMeasure` · `joinMeasures` · `insertMeasureRange` · `deleteMeasureRange`

### Phase 3F.2 — `INSERT_MEASURE_V1`

- Pure planner: `planInsertMeasure` / `validateInsertMeasurePlan`
- Pure apply: `applyInsertMeasurePlan`
- Handler executes via EditTransaction + history (one entry, one revision)
- New measure is empty (no synthesized rests)
- Existing opaque measure IDs and Rational anchors are preserved
- Legacy absolute `Note.time` / score-event `mN` indices rebase when order shifts
- Meter: create an event only when the inserted meter differs from the active predecessor; restore following measures when required

---

## Timeline remapping responsibility

`StructuralTimelineRemapEntry` records per-entity actions:

`preserve` · `move` · `remove` · `split` · `truncate` · `reject`

Execution keeps synchronized:

1. `timeline.measures` ↔ effective meters / scoreEvents meters
2. note `derivedScorePositions` ↔ legacy `Note.time` (absolute rebase only)
3. staff/time spans (pedal, ottava, hairpin) and note-anchored relations

Do not encode page/system geometry in structural commands.

---

## Explicit exclusions

- No measure delete / split / join execution (Phase 3F.3+)
- No React / Zustand UI wiring
- No Full Score surface allowlist expansion for structural commands
- No OS clipboard, MIDI, AI, playback, export, or collaboration side effects
