# Full Score Note Editing Foundation

**Status:** Phase 3D.4 — duration + in-time move commands (headless).
**Modules:** `fullScoreDeleteCommands.ts`, `fullScoreRepitchCommands.ts`, `fullScoreRhythmicCommands.ts` + `src/lib/fullScoreEditing/`
**Non-goals:** No Full Score UI, no allowlist expansion (until 3D.7), no measure insert/delete, no Phase 3D.5.

Full Score surface allowlist remains exactly:

- `INSERT_FULL_SCORE_NOTE_V1`
- `INSERT_FULL_SCORE_CHORD_V1`

Registered but not allowlisted: delete, repitch, `SET_FULL_SCORE_NOTE_DURATION_V1`, `MOVE_FULL_SCORE_NOTES_IN_TIME_V1`.

---

## SET_FULL_SCORE_NOTE_DURATION_V1

Payload: `{ noteIds, duration, chordPolicy }`.

- Explicit written duration; onset/staff/voice unchanged
- `wholeChord` expands to co-onset peers
- Rational capacity check + voice overlap rejection
- Tuplet: all-or-none membership; reject partial
- Tie continuity / beam / between-tremolo revalidated conservatively (reject)

## MOVE_FULL_SCORE_NOTES_IN_TIME_V1

Payload: `{ moves: [{ noteId, measureId, position }], preserveRelativeOffsets }`.

- Explicit Rational destinations; no drag pixels; no auto-create measures
- Cross-measure moves allowed when destination exists in context
- `preserveRelativeOffsets` validates relative absolute-beat deltas
- Revalidates ties, glissando order, arpeggio same-onset, beams, tremolo, slurs
- Staff/time-anchored dynamics/hairpins/pedal/ottava remain fixed; articulations stay on note IDs

Diagnostics include `DURATION_*`, `TIME_MOVE_*`, and `RHYTHMIC_EDIT_PARTIAL_APPLICATION_BLOCKED`.

---

## Prerequisites for Phase 3D.5+

- Choose next class (paste/clipboard or surface enablement in 3D.7)
- Build payloads from mutation targets + grid snap
- Keep non-allowlisted Full Score mutations rejected before handler execution
