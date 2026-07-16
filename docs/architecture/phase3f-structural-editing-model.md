# Phase 3F Structural Editing Model

**Status:** Phase 3F.1 — contracts only (no execution, no UI).
**Module:** `src/lib/structuralEditing/`

---

## Canonical measure identity

- Opaque branded `MeasureId` is identity.
- `order` is sequence metadata only — never treat array index or `order` as identity.
- New measure IDs are minted through `EditingIdFactory` via `createStructuralMeasureIdFactory`.
- Live and retired IDs must not overlap (`retiredMeasureIds` vs topology).

Owner of measure order: `OrchestralScoreDocument.timeline` (`ScoreTimeline`).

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

## Structural command boundary (3F.1)

Kinds (planned, not executed yet):

`insertMeasure` · `deleteMeasure` · `splitMeasure` · `joinMeasures` · `insertMeasureRange` · `deleteMeasureRange`

Phase 3F.1 provides:

- types + diagnostics
- topology / insertion-point / target validation
- duration resolution
- empty/normalized `StructuralEditPlan`
- `StructuralEditChangeSet` composing `EditChangeSet` with `structuralChange: true`

Planners are pure. Rejected plans do not mutate state.

---

## Timeline remapping responsibility

`StructuralTimelineRemapEntry` records per-entity actions:

`preserve` · `move` · `remove` · `split` · `truncate` · `reject`

Execution layers (later) must keep synchronized:

1. `timeline.measures` ↔ effective meters / scoreEvents meters
2. note `derivedScorePositions` ↔ legacy `Note.time`
3. staff/time spans (pedal, ottava, hairpin) and note-anchored relations

Do not encode page/system geometry in structural commands.

---

## Explicit exclusions (Phase 3F.1)

- No insert / delete / split / join execution
- No React / Zustand UI wiring
- No Full Score allowlist expansion for structural commands
- No OS clipboard, MIDI, AI, playback, export, or collaboration side effects
- No Phase 3F.2 planners or command handlers yet
