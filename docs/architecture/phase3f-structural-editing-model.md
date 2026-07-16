# Phase 3F Structural Editing Model

**Status:** Phase 3F.6 — multi-measure range insert/delete (no reordering UI).
**Module:** `src/lib/structuralEditing/`

---

## Canonical measure identity

- Opaque branded `MeasureId` is identity.
- `order` is sequence metadata only.

### Split / join ID policy

| Operation | Policy |
|-----------|--------|
| **Split** | Preserve original `MeasureId` for the **left** fragment; mint a new ID for the **right** fragment via `EditingIdFactory`. |
| **Join** | Preserve `firstMeasureId` for the combined measure; remove `secondMeasureId`. |

### Range ID policy

| Operation | Policy |
|-----------|--------|
| **Insert range** | Mint a stable new `MeasureId` for every inserted measure in declared order. |
| **Delete range** | Remove every measure ID in the contiguous range; surviving IDs unchanged. |

Undo/redo restores exact IDs from history snapshots (no heuristic remint on redo).

---

## Canonical time model (Phase 3F.4)

`GlobalRationalPosition` + derived `AbsoluteRational`. Exact Rational meters; overflow policies `reject` | `continueAcrossMeasures`.

---

## Split / join (Phase 3F.5)

- `SPLIT_MEASURE_V1` / `JOIN_MEASURES_V1`
- Crossing notes on split rejected; adjacent join only
- One history entry, one revision; topology invalidation via `structuralChange`

---

## Multi-measure ranges (Phase 3F.6)

- `StructuralMeasureRange = { startMeasureId, endMeasureId }` — ordered, contiguous, resolved before mutation
- `INSERT_MEASURE_RANGE_V1` — insert `count` empty measures (max 64); meter template `inherit` or explicit list; no canonical rests; one transaction
- `DELETE_MEASURE_RANGE_V1` — preflight entire range; one unsafe dependency rejects all; minimum one surviving measure
- Ephemeral caret/selection resolved via pure helpers in the same logical mutation (no second history entry)
- Not clipboard duplication; not Full Score surface-allowlisted

---

## Explicit exclusions

- No arbitrary measure reordering
- No measure duplication structural command
- No React / Zustand UI wiring
- No Full Score surface allowlist expansion for structural commands
- No Phase 3F.7
