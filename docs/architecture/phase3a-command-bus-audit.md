# Phase 3A.1 — Canonical Editing Command Bus Audit

**Status:** Audit + type contracts only. No React wiring. No behavior change.
**Baseline:** Phase 2 closed (`c12820f` and later clean HEAD).
**Contracts:** `src/lib/editing/commandBus/`

---

## 1. Current editing entry points

### 1.1 Primary store (`src/store/useMusicStore.ts`)

The store is the de-facto command bus today. Musical mutations land as action methods:

| Category | Actions |
|---|---|
| Note / rest input | `insertAtInputCaret`, `insertRestAtInputCaret`, `addNotationAt`, `addPianoInputNote`, `insertStaffAwareChord`, `addNote` |
| Pitch | `repitchNote`, `updateNote` |
| Delete | `deleteSelectedMaterial`, `removeNote`, `deleteNote` |
| Staff / voice routing | `moveSelectedNotesToPartStaff`, `assignSelectedNotesToVoice`, `setInputVoice` |
| Cross-staff display / beams | `placeSelectedNotesOnDisplayStaff`, `applyCrossStaffBeamCommand` |
| Beam / tie / slur / tuplet | `applyBeamOverrideCommand`, `applyTieCommand`, `applySlurCommand`, `applyTupletCommand`, placement setters |
| Expressive marks | `addArticulation`, `removeArticulation`, `addDynamicMark`, `replaceDynamicMark`, `removeDynamicMark`, `createHairpin`, `removeHairpin`, expression-text CRUD/placement |
| Performance marks | pedal / ottava / tremolo / arpeggio / glissando create/remove/setters |
| Selection deletes | `deleteSelectedNotationRelation`, `deleteSelectedExpressiveMark`, `deleteSelectedPerformanceMark` |
| Score events / globals | `setTimeSignature`, `addScoreEventAtMeasure`, `updateScoreEvent`, `deleteScoreEvent`, `setTempoWord`, `setGlobalSettings`, `changeScoreKey`, `modulateScoreTo` |
| Clipboard / bulk | `copySelection`, `pasteClipboard`, `duplicateMeasure`, `clearActiveTrack` |
| History | `pushHistory`, `undoNotation`, `redoNotation` |
| Persistence | `quickSaveScore`, `quickLoadScore` |
| Repair / legacy | `repairActiveTrackNotation`, `setTracks` |
| Harmony / AI | `setMeasureChord`, `applyHarmonicRecommendation`, `applyAiSuggestion`, `applyConductorFix`, regenerate helpers, `runAiComposer`, pipeline stages, `modulateSelection`, `transformNote`, `callAndResponse` |

### 1.2 UI / keyboard wrappers

| Entry | Location | Delegates to |
|---|---|---|
| `executeScoreShortcut` | `src/hooks/useScoreEditorKeyboard.ts` | Part commands, undo/redo, caret, relation shortcuts |
| Staff pointer (input / repitch / eraser) | `src/components/notation/NotationScore.tsx` | `addNotationAt`, `repitchNote`, `pushHistory` + `deleteNote` |
| Context menu palette | `src/components/notation/ScoreVoiceContextMenuHost.tsx` | `apply*` / mark commands |
| Staff move controls | `src/components/notation/ScoreEditorHeader.tsx` | `moveSelectedNotesToPartStaff` |
| Score-event toolbar | `src/components/notation/ScoreEventActions.tsx` | score-event store actions |
| Harmony / AI panels | Compose / AI panels | `applyHarmonicRecommendation`, `applyCommandVariation`, some direct `setState` |

### 1.3 Pure helpers (not store actions)

Under `src/lib/notation/**` and related modules:

- Staff-aware input / repitch: `partStaffAwareInput`, `partStaffAwareRepitch`, `partVoiceAwareInput`
- Staff / voice / cross-staff: `partStaffMoveCommands`, `partVoiceAssignmentCommands`, `crossStaffPlacementCommands`, `crossStaffBeamCommands`
- Relations: `beamOverrideCommands`, `tieCommands`, `slurCommands`, `tupletCommands`, `notationRelationSelectionCommands`
- Expressive / performance: `src/lib/notation/expressive/*Commands.ts`, `src/lib/notation/performance/*Commands.ts`
- Score events: `apply*ScoreEventCommand` in `src/lib/scoreEventCommands.ts`
- Policies only (no mutation): `*CommandPolicy.ts`, `orchestralToolbarCommandPolicy.ts`

Viewport stores (`compositionTimelineStore`, `scoreEditorViewStore`) are **not** musical edit entry points.

---

## 2. Direct mutation vs pure-helper delegation

| Pattern | Entry points |
|---|---|
| **Delegate to pure helper, then `set`** | Phase 2F Part commands (staff/voice/placement/beam/tie/slur/tuplet/marks), score-event CRUD, `repitchNote`, staff/voice-aware insert paths, relation deletes-by-id |
| **Direct `set` on tracks / document** | `deleteSelectedMaterial`, `removeNote`, `updateNote`, `addNote`, clipboard bulk paths, AI/harmony bulk writers, `modulateSelection`, `transformNote`, `callAndResponse` |
| **Hybrid (helper + store-local prune)** | Deletes that prune routing/relations inline in the store rather than shared pure modules |
| **No musical mutation** | Selection, caret, zoom, inspector UI, input preference setters |

---

## 3. History snapshots

History = `pushHistory()` -> `NotationHistorySnapshot` (`src/lib/scoreEventCommands.ts`).

**Creates snapshots:** explicit Part commands, most mark/relation mutations, `deleteSelectedMaterial`, selection deletes, score-event edits, key/meter modulation helpers that call `pushHistory`, clipboard ops that call it, normal insert/`repitchNote`, `quickLoadScore`, several harmonic/AI apply paths.

**Mutates without snapshot:** `removeNote` / `deleteNote` (unless caller pushes), `updateNote` (except via `repitchNote`), `addNote`, `repairActiveTrackNotation`, `setTracks`, `modulateSelection`, `transformNote`, `callAndResponse`, AI pipeline bulk writers, `setGlobalSettings` / `setTempoWord` / `setMeasureChord` in several paths.

**Manual external `pushHistory`:** legacy eraser in `NotationScore.tsx`, some AI/harmony panel paths.

Undo/redo restores the full snapshot field set (tracks, scoreEvents, routing, voices, placements, beams, relations, expressive/performance marks).

---

## 4. Render revision

There is **no store-incremented revision counter**.

- Derived fingerprint: `buildOrchestralRenderRevision` (`src/lib/engraving/renderRevision.ts`)
- Exposed on `OrchestralRenderModel.revision`

Any edit that changes tracks, note/voice routing, placements, beams, relations, marks, score events, key/meter/tempo, or visible staff topology yields a new revision string. Zoom/CSS-only and inspector UI do not.

**Phase 3A.1 contract:** `EditRevision` is a separate opaque command-bus revision for optimistic concurrency (`expectedRevision`). It must not be confused with the derived render fingerprint.

---

## 5. Full Score system invalidation

Invalidation lives in the render layer, not the store:

- `buildScoreRenderEpoch`, `planSystemCacheInvalidation`, `applySystemCacheInvalidationPlan`
- `SystemRenderCache.invalidateSystemIds` / `.clear`
- Wired by incremental page / virtualized continuous surfaces

Triggers after model rebuild:

- Per-system invalidation when note/content or layout hashes change
- Full clear on width / pitch-mode change
- Zoom-only plans skip content invalidation

Virtually all musical mutations in section 1 eventually invalidate affected Full Score systems once the orchestral renderer re-resolves notes and `systemEngravingMeta`.

---

## 6. Atomic edit field bundles

Fields that must move together for a correct atomic edit (aligned with `NotationHistorySnapshot` + pure helper contracts):

| Operation | Atomic bundle |
|---|---|
| Staff-aware note insert | `tracks` + `noteRouting` (+ `voiceRouting` for pitched notes) |
| Chord insert | active-track notes + `noteRouting` + `voiceRouting` |
| Physical staff move | `tracks` + `noteRouting` (voice unchanged) |
| Voice assign | `voiceRouting` only |
| Cross-staff display | `crossStaffPlacements` only |
| Cross-staff beam | `crossStaffBeams` only |
| Beam override | `beamOverrides` only |
| Tie / slur / tuplet | relation state only |
| Expressive marks | `expressiveMarks` |
| Performance marks | `performanceMarks` |
| Note delete | `tracks` + prune routing, placements, beams, relations, marks |
| Score-wide key/meter/tempo | `scoreEvents` + synced orchestral derived events + legacy globals where still mirrored |
| Transposition | `tracks` (+ related chord/clipboard state) + canonical score events |

`noteRouting.contentFingerprint` must stay consistent with assignments on every routing-affecting edit.

---

## 7. Duplicate mutation paths to retire (later phases)

| Duplication | Why it must go |
|---|---|
| `addNotationAt` / `addPianoInputNote` / `insertStaffAwareChord` vs `addNote` | `addNote` skips routing, voice, history, orchestral sync |
| `deleteSelectedMaterial` vs `removeNote`/`deleteNote` vs eraser | Inconsistent history and prune behavior |
| `updateNote` vs `repitchNote` vs tie-extend in insert | History / relation gaps |
| `modulateScoreTo` vs `modulateSelection` | Selection path skips history and score-event sync |
| `setTracks` / `repairActiveTrackNotation` | Silent repair without history or document sync |
| Clipboard bulk (`paste` / `duplicateMeasure` / `clearActiveTrack`) | Tracks-only; incomplete routing/mark cleanup |
| AI bulk writers | Often replace tracks without `pushHistory` or routing reconciliation |
| Store-local prune vs shared routing fingerprint helpers | Deletes may leave stale fingerprints |
| Legacy `NotationScore` pointer path vs Current Part orchestral surface | Parallel editing surfaces |

These stay live in Phase 3A.1. Contracts exist so later phases can route them through one bus.

---

## 8. Existing abstractions (not a unified bus)

| Abstraction | Role |
|---|---|
| `NotationHistorySnapshot` + undo/redo | Ad-hoc transaction log |
| Pure `*Commands.ts` | `{ changed, state }` transforms |
| `*CommandPolicy.ts` | Availability gating |
| `scoreEditorShortcuts` + keyboard hook | Keyboard -> store dispatch |
| AI Command Center | Separate catalog; bypasses notation command modules |
| **No `executeCommand` / CommandBus** | Store methods are the bus |

---

## 9. Persistence

- Store: `quickSaveScore` / `quickLoadScore`
- Module: `src/lib/orchestralScore/persistence/loadSave.ts`
- Payload includes tracks, scoreEvents, orchestralDocument (routing/marks/relations), derived positions, integrity/migration metadata

Command envelopes must remain serializable independently of persistence format. Persistence migration is out of scope for 3A.1.

---

## 10. Contract implications for the future bus

1. Every musical mutation should become an `EditCommandEnvelope` with explicit `type` + `version`.
2. Execution context (`EditCommandContext`) stays out of the envelope (no DOM, store, or callbacks).
3. ID minting belongs to `EditingIdFactory` on the context - never wall-clock or random IDs inside pure handlers.
4. Results are `applied` | `noop` | `rejected` with structured diagnostics and a semantic `EditChangeSet`.
5. `noop` / `rejected` must return the same state reference (no mutation).
6. History, render revision, and Full Score invalidation remain downstream of applied change sets - not embedded in the envelope.
7. Duplicate legacy mutators (section 7) are retirement targets once the bus executes the pure helpers.

Phase 3A.1 stops at audit + contracts + focused tests. Phase 3A.2 must not be started from this segment.
