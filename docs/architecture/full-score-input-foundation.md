# Full Score Input Foundation

**Status:** Phase 3C.8 complete — note/chord input integration gate.
**Modules:** `src/lib/fullScoreInput/` + `src/lib/editing/commandBus/` (`fullScoreInsertCommands.ts`, `fullScoreChordCommands.ts`, `fullScoreInsertAdapter.ts`, exact surface allowlist in `policy.ts`)
**Non-goals:** No delete/repitch/paste, no staff move / voice reassignment commands on Full Score, no relation or expressive/performance mutation, no MIDI/AI sources, no Phase 3D.

Exact Full Score surface allowlist (general `EDIT_SURFACE_READ_ONLY` retained for everything else):

- `INSERT_FULL_SCORE_NOTE_V1`
- `INSERT_FULL_SCORE_CHORD_V1`

---

## Edit-session lifecycle

1. Visible Full Score caret required to activate.
2. `createFullScoreEditSession` / `deriveInsertTargetFromCaret` → ephemeral `FullScoreEditSession` (instrument, staff, measure, Rational position, voice, mode, duration, grid).
3. Duration / mode / grid / octave changes update UI only — no `EditRevision`, no history, no cache invalidation.
4. Session is **not** stored in `OrchestralScoreDocument`. Preview (chord pitch accumulate) is never persisted to tracks.
5. Document change / missing staff → deactivate safely (`resetFullScoreEditSessionForNewDocument`).

---

## Note command lifecycle

1. Resolve staff/voice **before** envelope construction (`resolveFullScoreInputRouting` precedence).
2. Snap / normalize onset on the input grid.
3. Build `INSERT_FULL_SCORE_NOTE_V1` with caller-supplied `noteId` and explicit `staffId` / `voiceId`.
4. Dispatch through command bus → validate → execute (pure handler; no React / Zustand / VexFlow / DOM).
5. One transaction → one history entry → one `EditRevision` bump → ChangeSet-driven system invalidation.
6. Post-input: select inserted note + advance caret once. Rejected insert leaves caret/session unchanged.

---

## Chord command lifecycle

1. Same routing + grid path as note; members may override staff/voice (split-staff Piano/Harp).
2. Ephemeral preview accumulates pitches; commit builds one `INSERT_FULL_SCORE_CHORD_V1`.
3. Atomic apply: all members validated; any failure restores original state (`INSERT_CHORD_PARTIAL_APPLICATION_BLOCKED` / related diagnostics).
4. One chord command → one history entry → caret advances once for the chord.

---

## Staff-routing precedence

1. Explicit pointer/caret staff
2. Session staff
3. Sticky staff
4. Pitch split (paired instruments only, when no staff context)
5. Primary staff fallback

Physical staff beats pitch. Explicit payload `staffId` is authoritative in the handler (no re-split on redo).

## Voice-routing precedence

1. Explicit active voice
2. Session voice
3. Sticky voice
4. Voice 1 on resolved staff

Pitch never selects voice. Clef never identifies staff.

---

## Grid / caret advancement

- Rational subdivision only (whole → 32nd); strict reject or nearest snap.
- Advance by written duration (dotted offsets included); retain staff + voice.
- Exact measure-end → next measure at offset 0; score end clamps + diagnostic.
- Caret movement alone creates **no** history / revision / invalidation.

---

## History / revision / Current Part sync

- Allowlisted inserts use `executeEditTransactionWithHistory`.
- Undo removes note(s) + `noteRouting` / `voiceRouting`; redo restores **exact** IDs (no routing re-heuristic).
- Current Part reads the same canonical `tracks` + routing — no duplicate Full Score-only note store.
- Switching current part does not duplicate notes; open Current Part publishes empty invalidation.
- Input-mode / selection / caret remain cache-independent.

---

## Explicit Phase 3C non-goals

- Delete, repitch, paste, staff move, voice reassignment
- Relation editing; expressive / performance marks
- MIDI / AI command sources; playback / export / collaboration changes
- Tuplet input; Inspector-driven Full Score mutation; Phase 3D scopes

---

## Prerequisites for Phase 3D

- Stable allowlisted insert + history/invalidation/Current Part sync (this gate)
- Explicit Phase 3D product scope for the next mutation class (if any)
- Preserve selection/caret, Page/Continuous, zoom/Fit Width, virtualization, and cache contracts from Phase 3B
- Keep non-allowlisted Full Score mutations rejected **before** handler validate/execute

---

## Audit summary (Phase 3C.1)

Reusable pure helpers (staff/voice-aware create, placement, IDs, Rational positions) live outside React/store. Do not lift store `set` / `pushHistory` or Part-only keyboard coupling into Full Score handlers.

| Concern | Location |
|---|---|
| Note insert handler | `fullScoreInsertCommands.ts` |
| Chord insert handler | `fullScoreChordCommands.ts` |
| Surface allowlist | `policy.ts` → `FULL_SCORE_SURFACE_MUTATION_ALLOWLIST` |
| Session / routing / grid / UI / history sync | `src/lib/fullScoreInput/` |

Integration gate: `src/lib/fullScoreInput/__tests__/phase3c8InputIntegrationGate.test.ts`.
