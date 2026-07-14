# Canonical Editing Command Bus

**Status:** Phase 3A complete (contracts → pilot). Full Score remains read-only.  
**Module:** `src/lib/editing/commandBus/`

---

## Command lifecycle

1. UI / shortcut builds a serializable `EditCommandEnvelope` (IDs from `EditingIdFactory`).
2. Commands are grouped into an `EditTransaction`.
3. `dispatchEditCommand` / `dispatchEditTransaction` resolve the registry handler.
4. Surface/source/scope/revision **policies** run before handler `validate`.
5. Handler `validate` then `execute` (pure). Result is `applied` | `noop` | `rejected`.
6. On applied semantic change, `executeEditTransactionWithHistory` commits one history entry, bumps `EditRevision` once, then the orchestration adapter emits domain events and derives invalidation.

Handlers never emit events, touch cache, React, Zustand, DOM, or VexFlow.

---

## Transaction lifecycle

- Ordered atomic apply: all commands succeed or state rolls back to the input reference.
- Empty transactions, duplicate command IDs, and nested transactions are rejected.
- Merged `EditChangeSet` is normalized (deduped, sorted IDs; `structuralChange` OR’d).

---

## Handler purity rules

- `validate` / `execute` must not mutate inputs.
- No React, Zustand, VexFlow, DOM, network, or history side effects.
- Capabilities are explicit (`allowedSources`, `allowedSurfaces`, `requiresActiveInstrument`, `headlessSafe`).
- Envelopes are JSON-serializable (no functions). ChangeSets carry **semantic IDs only**.

---

## History integration

- One applied transaction → one `NotationHistorySnapshot` before/after pair → one `EditRevision` increment.
- Rejected / noop → no history, no revision bump.
- Undo/Redo restore exact snapshots (stable IDs; no heuristic re-run).
- Store pilot uses a push-history bridge for compatibility with non-migrated edits.

---

## ChangeSet and invalidation flow

```
ChangeSet → deriveEditInvalidationPlan(systemMapping)
         → EditSideEffectAdapter.applyInvalidation / publishEvent
```

- Prefer precise system IDs when mapping is reliable.
- Fall back conservatively when lookups are uncertain.
- Empty / rejected / noop / Current Part open → no invalidation.
- Side effects live in `editEffects` / adapters — never inside handlers.

---

## Migrated Current Part commands (pilot)

| Type | Payload | Helper |
|---|---|---|
| `MOVE_NOTES_TO_STAFF_V1` | `instrumentId`, `noteIds`, `targetStaffId` | `moveNotesToPartStaff` |
| `ASSIGN_NOTES_TO_VOICE_V1` | `instrumentId`, `noteIds`, `targetVoiceId` | `assignNotesToVoiceOrdinal` (via resolved ordinal) |

**Prohibition:** migrated UI paths must not call those pure helpers directly from the store. Route through command construction → transaction → history → invalidation adapters.

---

## Future Phase 3 command families (not started)

Note insert/delete/pitch, relations, expressive/performance marks, measure edits, playback, MIDI, AI, Full Score editing, collaboration.

---

## Explicit non-goals (Phase 3A)

- Full Score editing / Full Score caret or selection
- Collaborative editing / networking
- Schema version changes for save/load
- Changes to playback, MIDI, export, or AI pipelines
