# Phase 3F Structural Editing Model

**Status:** Phase 3F.7 — relation / span / structural-event metadata remapping.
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

## Metadata remapping (Phase 3F.7)

Classifies dependencies:

| Class | Examples |
|-------|----------|
| **A** Note-ID | articulations, ties, slurs, tuplets, beams, tremolos, arpeggios, glissando |
| **B** Point anchors | dynamics, expression/technique text |
| **C** Spans | hairpins, pedal (+ changeAnchors), ottava |
| **D** Structural events | meter, key, tempo |

Policies:

- **Insert:** note-ID relations and measure-ID anchors stay attached; no metadata duplication
- **Delete:** `requireEmpty` / `deleteContents` + `rejectCrossing` / `remapSafely`; never silent clamp
- **Split/Join:** remaps point/span anchors (including pedal changes); relation IDs stable; join rejects duplicate point marks
- **Structural events:** preserve effective state; mint IDs only for genuine restores

No relation editing UI. No Full Score allowlist expansion.

---

## Explicit exclusions

- No arbitrary measure reordering
- No measure duplication structural command
- No React / Zustand UI wiring
- No Full Score surface allowlist expansion for structural commands
- No Phase 3F.8
