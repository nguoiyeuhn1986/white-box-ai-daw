# Full Score Note Editing Foundation

**Status:** Phase 3D.1 — audit + mutation selection contracts only.
**Module:** `src/lib/fullScoreEditing/`
**Non-goals:** No mutation commands, no allowlist expansion, no React wiring, no Phase 3D.2.

Full Score surface allowlist remains exactly:

- `INSERT_FULL_SCORE_NOTE_V1`
- `INSERT_FULL_SCORE_CHORD_V1`

---

## Audit summary (Phase 3D.1)

### 1. Pure mutation helpers (already reusable)

Staff/voice-aware create and move (`partStaffAwareInput`, `partVoiceAwareInput`, `partStaffMoveCommands`, `partVoiceAssignmentCommands`), repitch patches (`partStaffAwareRepitch`), relation/mark command modules under `src/lib/notation/**`, and bus invalidation (`deriveEditInvalidationPlan`). Full Score insert handlers already pure.

### 2. Direct store mutation paths

`useMusicStore` still owns delete (`deleteSelectedMaterial`), `updateNote` / `repitchNote`, Part insert, clipboard, and most mark CRUD via `pushHistory` + `set`. These must not be called from the Full Score surface.

### 3. Chord selection normalization

Full Score: chord entity with sorted unique `noteIds` (`normalizeFullScoreEntityRef` / `groupNotesIntoFullScoreChords`). Current Part: flat `selectedNoteIds`; chord semantics emerge later at mark/grouping time.

### 4. Metadata keyed by note IDs

`noteRouting`, `voiceRouting`, cross-staff placements/beams, ties/slurs/tuplets/beam overrides, articulations, tremolo/arpeggio/glissando targets — prune or normalize on delete.

### 5. Metadata keyed by pitch / onset / duration

Ties (pitch + onset contiguity), beams/tuplets (duration + onset ordering), chord identity (onset + voice), hairpin/pedal/ottava musical anchors (staff + measure + Rational). Explicit staff routing must not re-run pitch-split on redo.

### 6. Edits that may affect multiple systems

Any ChangeSet spanning measures maps to multiple system IDs via invalidation plan. Range selection already can cross systems.

### 7. Edits that may affect multiple instruments

Full Score selection/range/command targets can. Current Part store paths and most Part helpers are single-instrument.

### 8. Current Part helpers safe to reuse

Pure helpers that accept explicit `instrumentId` + note IDs (staff/voice move, repitch patches, relation/mark creators). Wrap per-instrument batches from a Full Score mutation target — do not call store `*Selected*` methods.

### 9. Helpers that assume one active instrument

Almost all store Part mutations; `moveNotesToPartStaff` / `assignNotesToVoice*`; bus `requiresActiveInstrument` + scope mismatch policy; Full Score input session (single instrument).

### 10. Outside Phase 3D (until explicitly scoped)

Relations, expressive/performance marks, MIDI/AI sources, playback/export/collaboration, Inspector Full Score mutation, paste/cut, tuplet input. Allowlist stays insert-only in 3D.1.

---

## Mutation target contracts

```ts
FullScoreMutationEntity =
  | { type: "note"; noteId; instrumentId; staffId; voiceId; measureId }
  | { type: "chord"; noteIds; instrumentId; measureId }

FullScoreMutationTarget = {
  entities, noteIds, instrumentIds, staffIds, measureIds,
  sourceSelectionRevision
}

FullScoreMutationScope = {
  singleInstrument, singleStaff, singleVoice, singleMeasure, crossesSystems
}

FullScoreMutationPlan = { target, scope, diagnostics }
```

Helpers: `deriveFullScoreMutationTarget`, `normalizeFullScoreMutationTarget`, `analyzeFullScoreMutationScope`, `reconcileMutationTargetWithDocument`, `validateMutationSelectionRevision`.

### Rules

- Stable semantic IDs only — no SVG, pointer, or React events
- Deterministic sorted unique note IDs
- Chord members normalized; note+chord overlap deduped (standalone note dropped when covered by chord)
- Missing notes pruned on reconcile; never silently remapped
- Selection revision detects stale UI targeting
- Multi-instrument targets require explicit command policy support
- Separate from Current Part selection; not persisted in score document or command payloads beyond IDs
- Projection never mutates selection and never touches history / EditRevision / cache

### Diagnostics

`FULL_SCORE_MUTATION_SELECTION_STALE`, `…_TARGET_EMPTY`, `…_NOTE_MISSING`, `…_SCOPE_UNSUPPORTED`, `…_DUPLICATE_NOTE`, `…_INSTRUMENT_MISMATCH`.

---

## Prerequisites for Phase 3D.2+

- Choose the first Full Score mutation class (e.g. delete or repitch) product-side
- Add exact allowlisted command type(s) only for that class
- Build payloads from reconciled `FullScoreMutationTarget` (per-instrument pure helpers)
- One transaction → history + revision + ChangeSet invalidation
- Keep non-allowlisted mutations rejected before handler execution
