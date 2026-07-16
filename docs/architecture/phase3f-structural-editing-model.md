# Phase 3F Structural Editing Model

**Status:** Phase 3F.4 — meter-aware rational remapping (no split/join, no UI).
**Module:** `src/lib/structuralEditing/`

---

## Canonical measure identity

- Opaque branded `MeasureId` is identity.
- `order` is sequence metadata only — never treat array index or `order` as identity.
- New measure IDs are minted through `EditingIdFactory` via `createStructuralMeasureIdFactory`.
- Deleted measure IDs are removed from topology; undo restores the exact same ID from history.

Owner of measure order: `OrchestralScoreDocument.timeline` (`ScoreTimeline`).

---

## Canonical time model (Phase 3F.4)

```ts
GlobalRationalPosition = { measureId, position: Rational } // whole-note offset
AbsoluteRational = { absolute: Rational } // derived from score start only
```

- Measure duration is semantic Rational from meter / explicit pickup
- Compound meters stay exact (`6/8` → `3/4`, `12/8` → `3/2`)
- No pixels, no float results, no auto-create-measure
- Overflow policy is explicit: `reject` | `continueAcrossMeasures`

Helpers: `addDurationAcrossMeasures`, `subtractDurationAcrossMeasures`,
`convertGlobalPositionToAbsoluteRational`, `shiftAnchorAcrossTopology`,
`validateEntityFitsMeasure`, …

---

## Structural command boundary

### Phase 3F.2 — `INSERT_MEASURE_V1`
### Phase 3F.3 — `DELETE_MEASURE_V1`

Explicit content/span policies; last-measure protection; event repair.

---

## Explicit exclusions

- No split / join execution (Phase 3F.5+)
- No measure-range commands yet
- No React / Zustand UI wiring
- No Full Score surface allowlist expansion for structural commands
