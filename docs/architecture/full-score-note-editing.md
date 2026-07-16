# Full Score Note Editing Foundation

**Status:** Phase 3D complete (3D.8 integration gate).
**Modules:**
- `src/lib/editing/commandBus/policy.ts` — exact 8-command Full Score allowlist
- `src/lib/editing/commandBus/fullScore*Commands.ts` — pure handlers
- `src/lib/editing/commandBus/fullScoreEditAdapter.ts` — store/history boundary
- `src/lib/fullScoreEditing/` — mutation targets, multi-scope planner/execute, post-edit
- `src/lib/fullScoreEdit/` — UI store helpers, keyboard/Inspector policy
- UI: `useScoreEditorKeyboard`, `CompositionInspector`, `ScoreEditorHeader`

---

## Mutation target lifecycle

```
Full Score selection
  → deriveFullScoreMutationTarget
  → normalizeFullScoreMutationTarget
  → analyzeFullScoreMutationScope / stale-revision checks
  → planFullScoreMultiScopeEdit (one command per instrument group)
  → executeFullScoreMultiScopeEdit (atomic EditTransaction + history)
  → coordinateFullScorePostEdit (selection/caret only)
```

Selection and caret remain ephemeral UI state (not history, not persisted).

---

## Exact Phase 3D command allowlist

- `INSERT_FULL_SCORE_NOTE_V1`
- `INSERT_FULL_SCORE_CHORD_V1`
- `DELETE_FULL_SCORE_NOTES_V1`
- `REPITCH_FULL_SCORE_NOTES_V1`
- `SET_FULL_SCORE_NOTE_DURATION_V1`
- `MOVE_FULL_SCORE_NOTES_IN_TIME_V1`
- `REASSIGN_FULL_SCORE_NOTES_TO_STAFF_V1`
- `REASSIGN_FULL_SCORE_NOTES_TO_VOICE_V1`

---

## Dependency cleanup (delete)

- Removes noteRouting / voiceRouting for deleted IDs
- Prunes ties, slurs, tuplets, beams that become invalid
- Removes note-attached expressive/performance marks tied to deleted notes
- Preserves staff/time-anchored marks (pedal, ottava spans)
- Rejects tuplet deletions that would corrupt measure membership

## Repitch relation policy

- Pitch/spelling only — staff, voice, onset, duration unchanged
- Tie endpoints must remain pitch-compatible or the command rejects (`REPITCH_TIE_CONFLICT`)
- Glissando endpoints revalidated (`REPITCH_GLISSANDO_CONFLICT` on same-pitch collapse)

## Rhythmic edit conflict policy

- Duration: measure capacity + voice overlap checks; `DURATION_MEASURE_OVERFULL`
- Tuplet / beam / tremolo groups reject unsafe duration changes
- Time-move requires explicit Rational destinations (no pixel deltas)
- Cross-measure moves allowed only into existing measures
- Tie / glissando / arpeggio ordering conflicts reject the move

## Staff / voice independence

- Staff reassignment updates physical staff only
- Voice reassignment updates semantic voice only
- Targets are per-instrument maps; ambiguous multi-staff/voice mappings reject
- Piano and Harp paired-staff moves supported; Current Part shortcuts unchanged

## Multi-instrument transactions

- One user action → one `EditTransaction` of versioned commands
- Invalid group → full rollback; no history entry; no revision bump
- Success → one history entry, one `EditRevision` increment, merged ChangeSet
- Precise system invalidation when mapping is reliable; else conservative fallback

## Inspector supported fields (Full Score)

Editable: pitch, duration, voice (allowlisted).

Read-only: relations, expressive marks, performance marks, structural properties, unsupported mixed values (`Mixed`).

Cancel / identical draft / selection change → no command.

---

## Explicit non-goals (remain disabled)

- Cut / copy / paste
- Measure insert / delete
- Relation create/edit from Full Score
- Expressive / performance editing from Full Score
- Free drag-to-pitch / pixel mutation payloads
- Arbitrary Inspector property mutation
- Playback / MIDI / AI / export / collaboration changes

---

## Prerequisites for Phase 3E

- Stable 3D allowlist + gate green
- Selection/caret + input (3B/3C) + note edits (3D) synchronized with Current Part
- No expansion of Full Score surface beyond the exact allowlist without a new phase charter
