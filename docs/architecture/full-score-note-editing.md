# Full Score Note Editing Foundation

**Status:** Phase 3D.7 complete — note editing UI wired (keyboard, Inspector, staff/voice controls).
**Modules:**
- `src/lib/editing/commandBus/policy.ts` (8-command allowlist)
- `src/lib/editing/commandBus/fullScoreEditAdapter.ts`
- `src/lib/fullScoreEditing/` (planner + `postEditCoordination`)
- `src/lib/fullScoreEdit/` (store apply, keyboard policy, pitch/staff/voice resolve)
- `src/hooks/useScoreEditorKeyboard.ts` (Full Score edit routing)
- `src/components/CompositionInspector.tsx` + `useCompositionInspectorSnapshot.ts`
- `src/components/notation/ScoreEditorHeader.tsx` (compact Voice + View staff/voice)

**Non-goals (Phase 3D.8+):** cut/copy/paste, relation/expressive/performance editing, measure insert/delete, free drag-to-pitch, arbitrary Inspector property mutation.

Full Score surface allowlist (exact):

- `INSERT_FULL_SCORE_NOTE_V1`
- `INSERT_FULL_SCORE_CHORD_V1`
- `DELETE_FULL_SCORE_NOTES_V1`
- `REPITCH_FULL_SCORE_NOTES_V1`
- `SET_FULL_SCORE_NOTE_DURATION_V1`
- `MOVE_FULL_SCORE_NOTES_IN_TIME_V1`
- `REASSIGN_FULL_SCORE_NOTES_TO_STAFF_V1`
- `REASSIGN_FULL_SCORE_NOTES_TO_VOICE_V1`

---

## Multi-instrument transactions (3D.6)

One user action → one `EditTransaction` of existing versioned commands.

Supported operations:

- delete / repitch / duration / time-move (one command per instrument group)
- staff / voice reassignment (grouped by instrument; instrument-specific targets)

Planner rules:

- Deterministic instrument grouping (`mutationTarget.instrumentIds` order)
- Duplicate note IDs / stale selection / ambiguous staff|voice mapping reject before dispatch
- `expectedRevision` stamped once on the transaction
- Atomic apply-or-rollback via Phase 3A; one history entry; one revision increment
- Merged ChangeSet + precise invalidation when mapping is reliable; otherwise conservative fallback (`MULTI_EDIT_INVALIDATION_FALLBACK`)

Diagnostics: `MULTI_EDIT_*`.

---

## Phase 3D.7 UI path

```
FS selection + focus
  → shouldRouteFullScoreEditShortcut / Inspector field gate
  → deriveFullScoreMutationTarget
  → planFullScoreMultiScopeEdit
  → runFullScoreMultiScopeEditTransaction (surface: fullScore)
  → setScoreState + history bridge
  → coordinateFullScorePostEdit → interaction selection/caret
```

### Keyboard (score-editor focus only; not global)

| Intention | Routing |
|---|---|
| Delete/Backspace | `DELETE_FULL_SCORE_NOTES_V1` |
| Duration digits (outside input mode) | `SET_FULL_SCORE_NOTE_DURATION_V1` |
| Arrow Left/Right with note selection | `MOVE_FULL_SCORE_NOTES_IN_TIME_V1` (grid subdivision) |
| Alt+Up/Down | staff reassign (paired instruments only) |
| Ctrl+Alt+1–4 | voice reassign |
| Letter pitch / Ctrl+UpDown | explicit target pitches → `REPITCH_FULL_SCORE_NOTES_V1` |
| Typing targets / Escape / input mode | unchanged; text fields keep Delete |

### Inspector

Editable on Full Score: pitch, duration, voice (allowlisted fields only).

Read-only: relations, expressive marks, performance marks, unsupported mixed fields.

Rules: mixed values show `Mixed`; Cancel/Escape/identical draft = no command; one commit = one transaction; selection change cancels stale field edit.
