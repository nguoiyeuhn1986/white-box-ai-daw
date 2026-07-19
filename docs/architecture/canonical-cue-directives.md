# Canonical Cue Directives

**Status:** Phase 4.5 complete  
**Module:** `src/lib/instrumentTopology/` (`cueDirectiveTypes`, `resolveCueProjection`, commands)  
**Gate:** `src/lib/instrumentTopology/__tests__/phase45CanonicalCueDirectives.test.ts`

---

## Model

`CueDirective` stores **source/destination references and display policy only**.
It never persists copied cue notes into tracks.

| Field | Role |
|-------|------|
| `destinationInstrumentId` / `destinationStaffId` | Where the cue is shown |
| `destinationRange` | Destination time window |
| `source.instrumentId` (+ optional staff/voice) | Musical source |
| `source.sourceRange` | Source time window |
| `display` | Label / stem / written-pitch policy (`size: "cue"`) |

`CueDirectiveId` remains the Phase 4.1 branded identity.

---

## Derived projection

`resolveCueProjection({ tracks, noteRouting, cueDirective, destinationContext })`

- Preserves **source note IDs** (`sourceNoteId`)
- Preserves source rhythm
- May transform written pitch when `transposeToDestinationWrittenPitch`
- Marks projected notes `playback: false`, `editable: false`
- Never writes into canonical tracks

Source edits refresh the projection without a history entry for the refresh itself.

---

## Commands

- `CREATE_CUE_DIRECTIVE_V1`
- `UPDATE_CUE_DIRECTIVE_V1`
- `REMOVE_CUE_DIRECTIVE_V1`

Validation rejects invalid ranges, same-loop / recursive cues, missing source/destination, and custom labels without text.

Source deletion policy: `invalidate` | `remove` (`cleanupCueDirectivesForMissingSource`).

---

## Structural remaps

Cue range anchors remap through measure split / join / delete (Phase 3F policies).

---

## Explicit exclusions (not Phase 4.5)

- Copying source notes into destination tracks
- PDF / export
- Canonical part definitions → **Phase 4.6** (complete)
- Phase 4.7+
- MIDI / playback from cue projections
