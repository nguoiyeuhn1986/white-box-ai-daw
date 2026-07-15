# Full Score Note Editing Foundation

**Status:** Phase 3D.3 — `REPITCH_FULL_SCORE_NOTES_V1` pure handler (headless).
**Modules:** `src/lib/fullScoreEditing/` + `fullScoreDeleteCommands.ts` + `fullScoreRepitchCommands.ts`
**Non-goals:** No Full Score UI wiring, no allowlist expansion (blocked until 3D.7), no duration/onset editing, no Phase 3D.4.

Full Score surface allowlist remains exactly:

- `INSERT_FULL_SCORE_NOTE_V1`
- `INSERT_FULL_SCORE_CHORD_V1`

Registered but not allowlisted: `DELETE_FULL_SCORE_NOTES_V1`, `REPITCH_FULL_SCORE_NOTES_V1` (headless-safe; Full Score → `EDIT_SURFACE_READ_ONLY`).

---

## Mutation target contracts (3D.1)

Helpers in `src/lib/fullScoreEditing/`: derive / normalize / analyze / reconcile / validate selection revision.

---

## DELETE_FULL_SCORE_NOTES_V1 (3D.2)

Atomic note deletion with dependency cleanup. Payload: `{ noteIds, expectedInstrumentIds?, deletionMode }`.

---

## REPITCH_FULL_SCORE_NOTES_V1 (3D.3)

Payload: `{ changes: [{ noteId, pitch }] }` — explicit pitches only (no pixel deltas).

- Preserves onset, duration, instrument, physical staff, voice, routing, clef
- Uses `noteUpdatesForPartRepitch` — never reruns pitch-split / voice heuristics
- No-op when all requested pitches already match
- Conservative relations: **reject** when a tie would become pitch-incompatible; **allow** glissando endpoint updates when pitches still differ; **reject** same-pitch glissando
- Never silently deletes relations
- Arpeggio / chord articulations remain attached by note ID

Diagnostics: `REPITCH_TARGET_EMPTY`, `REPITCH_NOTE_NOT_FOUND`, `REPITCH_PITCH_INVALID`, `REPITCH_DUPLICATE_NOTE`, `REPITCH_TIE_CONFLICT`, `REPITCH_GLISSANDO_CONFLICT`, `REPITCH_RELATION_REVALIDATION_FAILED`, `REPITCH_PARTIAL_APPLICATION_BLOCKED`.

---

## Prerequisites for Phase 3D.4+

- Choose next mutation class (duration/onset) or enable surface allowlist in 3D.7
- Build payloads from reconciled mutation targets
- Keep non-allowlisted Full Score mutations rejected before handler execution
