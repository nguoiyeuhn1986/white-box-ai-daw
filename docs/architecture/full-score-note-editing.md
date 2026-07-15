# Full Score Note Editing Foundation

**Status:** Phase 3D.2 — `DELETE_FULL_SCORE_NOTES_V1` pure handler (headless).
**Modules:** `src/lib/fullScoreEditing/` (selection targets) + `src/lib/editing/commandBus/fullScoreDeleteCommands.ts`
**Non-goals:** No Full Score UI wiring, no allowlist expansion (blocked until 3D.7), no repitch/duration, no Phase 3D.3.

Full Score surface allowlist remains exactly:

- `INSERT_FULL_SCORE_NOTE_V1`
- `INSERT_FULL_SCORE_CHORD_V1`

`DELETE_FULL_SCORE_NOTES_V1` is registered and headless-safe; Full Score surface still returns `EDIT_SURFACE_READ_ONLY`.

---

## Audit summary (Phase 3D.1)

### 1. Pure mutation helpers (already reusable)

Staff/voice-aware create and move (`partStaffAwareInput`, `partVoiceAwareInput`, `partStaffMoveCommands`, `partVoiceAssignmentCommands`), repitch patches (`partStaffAwareRepitch`), relation/mark command modules under `src/lib/notation/**`, and bus invalidation (`deriveEditInvalidationPlan`). Full Score insert handlers already pure.

### 2. Direct store mutation paths

`useMusicStore` still owns delete (`deleteSelectedMaterial`), `updateNote` / `repitchNote`, Part insert, clipboard, and most mark CRUD via `pushHistory` + `set`. These must not be called from the Full Score surface.

### 3. Chord selection normalization

Full Score: chord entity with sorted unique `noteIds`. Current Part: flat `selectedNoteIds`; chord semantics emerge later at mark/grouping time.

### 4–10. (See Phase 3D.1 commit)

Note-ID metadata, pitch/onset/duration-dependent metadata, multi-system/instrument effects, reusable pure helpers vs active-instrument assumptions, and out-of-scope mutation classes are unchanged from the 3D.1 audit.

---

## Mutation target contracts (3D.1)

Helpers in `src/lib/fullScoreEditing/`: `deriveFullScoreMutationTarget`, `normalizeFullScoreMutationTarget`, `analyzeFullScoreMutationScope`, `reconcileMutationTargetWithDocument`, `validateMutationSelectionRevision`.

---

## DELETE_FULL_SCORE_NOTES_V1 (3D.2)

Payload: `{ noteIds, expectedInstrumentIds?, deletionMode: "selectedNotes" | "wholeChord" }`.

- Exact note IDs only — no selection/geometry
- `wholeChord`: rejects if co-onset peers are omitted (`DELETE_CHORD_MEMBERSHIP_STALE`)
- Atomic: any missing note / validation error → no mutation
- Removes notes + `noteRouting` / `voiceRouting`
- Cleanup: ties, slurs, articulations, tremolo, glissando, arpeggio (≥2 same-onset survivors), beams, cross-staff beams/placements; tuplets reject partial leave-≥2 (`DELETE_TUPLET_WOULD_CORRUPT_MEASURE`)
- Preserves: dynamics, hairpins, expression text, pedal, ottava
- ChangeSet: note / instrument / staff / measure IDs + removed relation / engraving mark IDs; `structuralChange: false`

Diagnostics: `DELETE_NOTES_TARGET_EMPTY`, `DELETE_NOTE_NOT_FOUND`, `DELETE_NOTE_INSTRUMENT_MISMATCH`, `DELETE_CHORD_MEMBERSHIP_STALE`, `DELETE_DEPENDENCY_CLEANUP_FAILED`, `DELETE_TUPLET_WOULD_CORRUPT_MEASURE`, `DELETE_BEAM_GROUP_INVALID`, `DELETE_NOTES_PARTIAL_APPLICATION_BLOCKED`.

---

## Prerequisites for Phase 3D.3+

- Choose next mutation class (e.g. repitch) or enable delete on Full Score surface in 3D.7
- Build payloads from reconciled mutation targets
- Keep non-allowlisted Full Score mutations rejected before handler execution
