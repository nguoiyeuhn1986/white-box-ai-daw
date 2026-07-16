# Phase 3F Structural Editing Model

**Status:** Phase 3F.5 — split / join (no multi-measure ranges, no UI).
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

Undo/redo restores exact IDs from history snapshots (no heuristic remint on redo).

---

## Canonical time model (Phase 3F.4)

`GlobalRationalPosition` + derived `AbsoluteRational`. Exact Rational meters; overflow policies `reject` | `continueAcrossMeasures`.

---

## Split / join (Phase 3F.5)

- `SPLIT_MEASURE_V1` — split strictly inside a measure; crossing notes rejected
- `JOIN_MEASURES_V1` — adjacent measures only
- Meter policies: preserve explicit durations / derive representable meters
- Staff anchors and span endpoints remap; note IDs and absolute `Note.time` stay stable
- One history entry, one revision; topology invalidation via `structuralChange`

---

## Explicit exclusions

- No multi-measure range insert/delete (Phase 3F.6+)
- No React / Zustand UI wiring
- No Full Score surface allowlist expansion for structural commands
