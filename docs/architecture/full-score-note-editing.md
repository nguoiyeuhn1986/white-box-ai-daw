# Full Score Note Editing Foundation

**Status:** Phase 3D.5 — staff + voice reassignment commands (headless).
**Modules:** `fullScoreDeleteCommands.ts`, `fullScoreRepitchCommands.ts`, `fullScoreRhythmicCommands.ts`, `fullScoreReassignCommands.ts` + `src/lib/fullScoreEditing/`
**Non-goals:** No Full Score UI, no allowlist expansion (until 3D.7), no measure insert/delete, no Phase 3D.6.

Full Score surface allowlist remains exactly:

- `INSERT_FULL_SCORE_NOTE_V1`
- `INSERT_FULL_SCORE_CHORD_V1`

Registered but not allowlisted: delete, repitch, rhythmic duration/move, `REASSIGN_FULL_SCORE_NOTES_TO_STAFF_V1`, `REASSIGN_FULL_SCORE_NOTES_TO_VOICE_V1`.

---

## REASSIGN_FULL_SCORE_NOTES_TO_STAFF_V1

Payload: `{ instrumentId, noteIds, targetStaffId }`.

- Physical staff only; voice / pitch / onset / duration unchanged
- Same-instrument staves only; paired instruments may move between valid staves
- Single-staff instruments: current staff → no-op; other staff → reject
- Reuses `moveNotesToPartStaff` (explicit `NoteStaffAssignment`; no pitch-split; no inferred cross-staff beams)
- Arpeggio `spansStaves` + existing cross-staff beam metadata revalidated conservatively

## REASSIGN_FULL_SCORE_NOTES_TO_VOICE_V1

Payload: `{ instrumentId, noteIds, targetVoiceId }`.

- Semantic voice only; physical staff / pitch / onset / duration unchanged
- Reuses `assignNotesToVoice` (exact VoiceId — never infers staff from home staff)
- Rejects when ties, beams, between-tremolo, slurs, or cross-staff beams would lose same-voice identity

Diagnostics include `REASSIGN_STAFF_*`, `REASSIGN_VOICE_*`, and `REASSIGN_PARTIAL_APPLICATION_BLOCKED`.

---

## Prerequisites for Phase 3D.6+

- Clipboard / paste or further structural edits
- Keep non-allowlisted Full Score mutations rejected before handler execution (until 3D.7)
