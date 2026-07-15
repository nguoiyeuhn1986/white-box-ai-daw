# Full Score Input Foundation

**Status:** Phase 3C.7 — history / invalidation / Current Part sync for allowlisted inserts.
**Modules:** `src/lib/fullScoreInput/` (`historySync.ts`, `historyBridge.ts`) + command-bus effects
**Non-goals:** No new mutation commands, no Phase 3C.8.

Full Score remains read-only at the command bus (`EDIT_SURFACE_READ_ONLY` when `surface === "fullScore"`). `INSERT_FULL_SCORE_NOTE_V1` is registered and executable under **headless** (and optionally Current Part) only.

---

## Audit summary (Phase 3C.1)

### 1. Reusable pure helpers

| Concern | API | Path |
|---|---|---|
| Staff-aware note create | `createStaffAwarePartNote`, `insertStaffAwareChordNotes` | `src/lib/notation/partStaffAwareInput.ts` |
| Voice-aware note/chord | `createVoiceAwarePartNote`, `insertVoiceAwareChordNotes` | `src/lib/notation/voices/partVoiceAwareInput.ts` |
| Placement / collision | `findSlotForNote`, `canPlaceAtVoice`, `durationToBeats` | `src/lib/notationUtils.ts` |
| Note ID mint | `createNote` (`crypto.randomUUID`) | `src/types/music.ts` |
| Staff routing | `resolveStaffForNote`, `pianoSplitStaffIndex` | `src/lib/orchestralScore/routing/noteStaffRouting.ts` |
| Voice resolve | `resolveNoteVoice`, `assignNotesToVoiceOrdinal` | `src/lib/notation/voices/` |
| Rational positions | `normalizeRational`, `validatePositionWithinMeasure` | `src/lib/orchestralScore/position/` |
| Command target | `deriveFullScoreCommandTarget` | `src/lib/fullScoreInteraction/commandTarget.ts` |
| Invalidation (post-apply) | `deriveEditInvalidationPlan` | `src/lib/editing/commandBus/invalidationPlan.ts` |

### 2. Current Part helpers that depend on React/store

Do **not** lift into Full Score handlers:

- `useMusicStore.addNotationAt` / `insertAtInputCaret` / `insertStaffAwareChord` / `pasteClipboard` / `deleteSelectedMaterial`
- `pushHistory()` + direct `set({ tracks, orchestralDocument })`
- `useScoreEditorKeyboard` → store dispatch
- Current Part `inputCaret` / `scoreEditMode` coupling

### 3. Onset and duration representation

- **Legacy `Note`:** absolute `time` (quarter-note beats) + `duration` beats; optional `writtenDuration` + `dotted`
- **Full Score / canonical:** `ScorePosition = { measureId, offset: Rational }` in whole-note units
- Entry pipeline today: `durationToBeats(notationDuration) * (dotted ? 1.5 : 1)` (+ tuplet factor)

### 4. Note ID generation

- Interactive: `createNote` → `crypto.randomUUID()` unless `id` provided
- Migration: stable hash backfill (`hashIds.ts`)
- Chord members each have their own note ID; no persistent chord document ID

### 5. Chord atomicity

`insertStaffAwareChordNotes` / `insertVoiceAwareChordNotes` apply all members or none (working copy; restore originals on failure).

### 6. Staff and voice assignment creation

- Staff: explicit target → clef/caret → existing routing → pitch split → primary
- Voice: caret ordinal / `targetVoiceId` → `voiceRouting.assignments[noteId]` (independent of pitch)
- Stored in `noteRouting` / `voiceRouting` on `OrchestralScoreDocument`

### 7. Overfull measure rejection

- Primary gate: `findSlotForNote` / `canPlaceAtVoice` return null/false → store no-ops
- Canonical: `validatePositionWithinMeasure`
- Render diagnostics: `validateMeasureVoiceDurations` (not the interactive reject path)

### 8. Caret advancement

- **Current Part:** `advanceCaretAfterEntry` in beat space after successful entry
- **Full Score (3B):** semantic Rational caret via `navigateFullScoreCaret` — no score mutation, no history/revision/cache

### 9. Data required before an input command (later phases)

`instrumentId`, `staffId`, `measureId`, onset Rational, pitch/rest, duration+dots, `voiceId`, document routing slices, tracks for collision, command envelope (`source`/`surface`/`revision`/`idFactory`). Target projection: `deriveFullScoreCommandTarget`.

### 10. Direct mutation paths that must not be copied

Store `set`/`pushHistory`, Part-only mode gates, coupling to `selectedNoteIds`/`inputCaret`, skipping ChangeSet+invalidation, treating `fullScoreInteractionStore` as score state, or bypassing `EDIT_SURFACE_READ_ONLY` via Zustand.

---

## Edit session contracts

```ts
FullScoreEditSession {
  active, instrumentId, staffId, measureId, position,
  voiceId, mode, duration, grid, chordAnchorId?, revision
}
```

Helpers: `createFullScoreEditSession`, `updateFullScoreInputTarget`, `normalizeFullScoreInputDuration`, `validateFullScoreEditSession`, `reconcileFullScoreEditSession`, `deriveInsertTargetFromCaret`, `resetFullScoreEditSessionForNewDocument`.

### Rules

- Ephemeral UI only — not in `OrchestralScoreDocument`, history, or `EditRevision`
- Changing duration/voice/mode does not mutate score
- Requires visible Full Score caret when `active`
- Selection and session are related but separate
- Caret move updates insert target; Page/Continuous and virtualization preserve semantic locus
- New document / missing-hidden staff-instrument → deactivate safely
- Contracts import no React, DOM, SVG, or VexFlow

### Diagnostics

`FULL_SCORE_INPUT_CARET_REQUIRED`, `…_SESSION_INVALID`, `…_INSTRUMENT_MISSING`, `…_STAFF_MISSING`, `…_MEASURE_MISSING`, `…_VOICE_INVALID`, `…_DURATION_INVALID`, `…_POSITION_INVALID`.

---

## Prerequisites for Phase 3C.2+

- Pure insert payload builders (reuse staff/voice-aware create helpers)
- Command envelopes mapped from `FullScoreInsertTarget` + session duration/pitch
- Intentional, typed open of Full Score surface policy for those handlers only
- History / `EditRevision` / ChangeSet / invalidation on apply
- Full Score caret advancement after successful apply

Until then: Full Score stays inspect/navigate/session-only at the **surface** — headless insert is available for tests and future adapters only.

---

## Phase 3C.2 — INSERT_FULL_SCORE_NOTE_V1

- Payload: explicit `instrumentId`, `staffId`, `measureId`, Rational `position`, `voiceId`, pitch, duration, **caller-supplied** `noteId`
- Pure handler creates note + explicit staff/voice assignments via existing Phase 2F helpers (`createVoiceAwarePartNote`)
- Explicit `staffId` is authoritative — pitch split must not win
- Diagnostics: `INSERT_NOTE_*` codes (duplicate, missing instrument/measure, invalid staff/voice/position/duration, overfull, overlap, routing failed)
- Applied ChangeSet: note / instrument / staff / measure IDs; `structuralChange: false`
- Capabilities: `headless` + `currentPart` surfaces; sources include `fullScore` for headless tests — **not** Full Score surface execution

---

## Phase 3C.3 — INSERT_FULL_SCORE_CHORD_V1

- Atomic chord at one onset/duration: ≥2 notes, all IDs unique, unique pitch spellings
- Per-note optional `staffId` / `voiceId` overrides; defaults from `defaultStaffId` / `defaultVoiceId`
- Validates all members before apply; partial failures reject with original state (`INSERT_CHORD_PARTIAL_APPLICATION_BLOCKED`)
- Split-staff Piano/Harp allowed; no cross-staff beam or arpeggio metadata
- Reuses `createVoiceAwarePartNote` per member (no multi-command dispatch)

---

## Phase 3C.4 — Staff / voice input routing

`resolveFullScoreInputRouting` builds explicit `staffId` + `voiceId` **before** command envelopes:

| Staff precedence | Voice precedence |
|---|---|
| 1. Explicit pointer/caret staff | 1. Explicit active voice |
| 2. Session staff | 2. Session voice |
| 3. Sticky staff | 3. Sticky voice |
| 4. Pitch split (paired only, no staff context) | 4. Voice 1 on resolved staff |
| 5. Primary staff fallback | |

Rules: physical staff beats pitch; pitch never selects voice; clef never identifies staff; staff change preserves matching voice ordinal when valid; `scoreFamily` drives semantics (`storageFamily` compatibility-only). Construction helpers (`buildInsertFullScoreNotePayload` / chord) embed resolved IDs only — no session objects in payloads. Handlers validate payload IDs and do not re-run UI heuristics (deterministic redo).

---

## Phase 3C.5 — Input grid snap and caret advancement

Pure helpers in `inputGrid.ts` and `postInputCoordination.ts`. No React, store, history, or cache coupling.

| API | Role |
|---|---|
| `normalizeFullScoreInputPosition` | Validate measure-local Rational onset against meter capacity |
| `snapFullScoreInputPosition` | Strict reject or nearest snap to configured subdivision |
| `resolveNextInputMeasurePosition` | Advance one written duration; may cross measure boundary |
| `advanceFullScoreCaretAfterInput` | Post-insert caret move (once per chord) |
| `coordinateFullScorePostInput` | Select inserted entity + advance caret |
| `deriveFullScoreInputGridFromDuration` | Initial grid from active duration base |

### Grid rules

- Subdivisions: whole through thirty-second, including dotted duration offsets for advancement
- Rational arithmetic only — no floating-point beat positions
- **Strict:** reject off-grid positions (`INPUT_GRID_POSITION_OFF_GRID`)
- **Nearest:** snap to closest slot; ties break toward measure start; never outside measure
- Meter-aware: 2/4, 3/4, 4/4, 6/8, 2/2; pickup measures use canonical capacity
- Existing tuplets do not corrupt normal-grid resolution (tuplet input deferred)

### Caret advancement

- Advance by inserted duration; retain staff + voice
- Exact measure-end onset → next measure at offset 0
- Rejected insert → unchanged caret/session
- Score end → clamp to last valid grid slot + `INPUT_CARET_SCORE_END_REACHED`
- Selection update selects new note/chord; caret remains authoritative next input location; no `EditRevision` / cache invalidation

### Diagnostics

`INPUT_GRID_POSITION_OFF_GRID`, `INPUT_GRID_SNAP_FAILED`, `INPUT_GRID_MEASURE_CAPACITY_INVALID`, `INPUT_CARET_ADVANCE_OUT_OF_RANGE`, `INPUT_CARET_NEXT_MEASURE_MISSING`, `INPUT_CARET_SCORE_END_REACHED`.

---

## Phase 3C.6 — Note / chord input UI wiring

Exact Full Score surface allowlist (general read-only guard retained):

- `INSERT_FULL_SCORE_NOTE_V1`
- `INSERT_FULL_SCORE_CHORD_V1`

All other mutations (delete, repitch, paste, staff/voice moves, relations, marks, Inspector) still reject with `EDIT_SURFACE_READ_ONLY`.

### UX

- Navigation remains default; user explicitly enters limited input mode
- Status: **Full Score input mode — note/chord insertion only**
- Escape exits input mode before clearing selection/caret
- Chord: accumulate pitch preview → one `INSERT_FULL_SCORE_CHORD_V1` on commit; cancel leaves score unchanged
- Applied insert → select entity + advance caret once through pure post-input helpers
- Rejected insert → caret preserved + restrained diagnostic

---

## Phase 3C.7 — History, invalidation, Current Part sync

Allowlisted inserts continue through `executeEditTransactionWithHistory`:

- one command → one transaction → one history entry → one `EditRevision` bump
- Undo/Redo restore exact note IDs + `noteRouting` / `voiceRouting` (no pitch-split re-run)
- ChangeSet drives system invalidation; note/chord never invalidate topology
- Input-mode / duration / rejected insert → no invalidation
- Current Part open → empty invalidation (`publishCurrentPartOpenEffects`); shared cache retained
- Canonical source remains `tracks` + document routing — no Full Score-only note store

### Diagnostics

`FULL_SCORE_INPUT_HISTORY_MISMATCH`, `FULL_SCORE_INPUT_ROUTING_NOT_RESTORED`, `FULL_SCORE_INPUT_CURRENT_PART_DESYNC`, `FULL_SCORE_INPUT_DERIVED_SYNC_FAILED`, `FULL_SCORE_INPUT_CACHE_NOT_INVALIDATED`, `FULL_SCORE_INPUT_DUPLICATE_AFTER_SYNC`.
