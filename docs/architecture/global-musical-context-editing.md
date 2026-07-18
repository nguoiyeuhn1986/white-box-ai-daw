# Global Musical Context Editing

**Status:** Phase 3I complete (integration gate 3I.10).
**Canonical modules:** `src/lib/scoreEventEditing/` · `src/lib/fullScoreScoreEvent/`
**Integration gate:** `phase3i10GlobalMusicalContextIntegrationGate.test.ts`
**Companion:** [global-score-event-editing.md](./global-score-event-editing.md)

---

## Canonical event ownership

- Sole global context source: `OrchestralScoreDocument.scoreEvents` (history mirror: `ScoreEventsState` arrays).
- Stable opaque `ScoreEventId`; creates use `EditingIdFactory`; updates preserve IDs.
- Anchors are always `MeasureId` + Rational — never array index or pixel position.
- Global scope: meter, key/tonality, tempo, rehearsal, navigation, system annotations, bar-number policy.
- Staff-local scope: clef changes, staff annotations, constrained staff meter contexts — one shared staff timeline, no per-part event copy.
- Effective context is deterministic (`resolveEffectiveMeterAt` / `Key` / `Tempo` / `Clef` / `Tonality`).
- No parallel collections: no `fullScoreTempoEvents`, no `partKeySignatures`, no per-part meter/tempo timelines.

---

## Meter edit policies

Commands: `SET_TIME_SIGNATURE_V1` / `REMOVE_TIME_SIGNATURE_V1`

- Supported meters: simple, compound, additive (e.g. 7/8 with grouping).
- `contentPolicy`:
  - `requireFit` — reject overflowing notes/marks; no auto-create measures.
  - `reflowWithinExistingMeasures` — remap content inside existing measures; preserve Rationals and pickup duration; never invent measures.
- Courtesy meters are **derived only** (never persisted).
- Measure topology remains the shared `MeasureId` grid.

---

## Key and written-key derivation

Commands: `SET_KEY_SIGNATURE_V1` / `SET_TONALITY_CONTEXT_V1` (+ removes)

- Concert key is canonical; modes include major, minor, modal, keyless/atonal.
- Enharmonic spelling is a policy on the event — not note repitch.
- Written keys for transposing instruments (`resolveWrittenKeyForTemplate`) are **derived** (Bb clarinet, Horn in F, instrument-change windows).
- No per-part key event store; courtesy keys are derived only.

---

## Tempo metadata boundaries

Commands: `SET_TEMPO_MARK_V1` / `CREATE_TEMPO_TRANSITION_V1` (+ update/remove)

- Text and/or BPM; dotted beat units; mid-measure anchors allowed.
- Accelerando/ritardando are span metadata (`TempoTransitionEvent`); overlapping transitions reject.
- No generated intermediate tempo events; no playback scheduling artifacts.

---

## Clef-event rules

Commands: `ADD_CLEF_CHANGE_V1` / `UPDATE_CLEF_CHANGE_V1` / `REMOVE_CLEF_CHANGE_V1`

- Staff-local on the shared clef timeline (piano staves independent; viola alto; cello tenor; percussion validated).
- Mid-measure clefs allowed; stored pitch / staff / voice identity unchanged.
- Courtesy clefs derived only.

---

## Rehearsal, bar numbers, navigation

- Rehearsal: explicit or automatic alphabetic/numeric labels (`deriveRehearsalDisplayLabels`); IDs stable when labels re-derive.
- Bar numbers: document `barNumberPolicy` + `deriveBarNumbers` from measure order (pickup policy; structural insert/delete renumbers via derivation).
- Navigation: segno/coda/fine/D.C./D.S. semantics as metadata; target validation; **no** playback jump graph.

---

## Score annotations

Commands: `ADD_SCORE_ANNOTATION_V1` (+ update/remove)

- Global system text, instrument instruction, staff instruction, editorial categories.
- Plain Unicode text; scope validation; Current Part visibility policy.
- Distinct from Phase 3G `expressiveMarks.expressionTexts`.

---

## Constrained polymeter boundary

- Sequential mixed meter and compound/additive meters on the shared measure grid.
- Staff meter contexts may overlay displayed grouping when duration-compatible.
- Rejected: independent staff measure grids, asynchronous polymeter, LCM measure invention.
- Explicit beam precedence and role-ranked coincident event precedence.
- Batch staff-meter commands are atomic (one invalid scope rolls back all).

---

## History, cache, persistence

- One `EditTransaction` → one history entry → one `EditRevision` per applied mutation.
- Undo/Redo restores exact event IDs, anchors, scopes, and values; Redo does not remint or replan.
- Invalidation from earliest context-affecting measure to optional reset boundary; unrelated systems reusable when context hashes match; Page/Continuous consistent.
- Persist canonical events + policy; never courtesy, derived written keys, bar-number labels, system fragment IDs, SVG/DOM/pixels, or playback artifacts.
- Migration is idempotent and deduplicates without inventing events.

---

## Full Score and Current Part synchronization

- Full Score allowlist: exact `SCORE_EVENT_COMMAND_TYPES` via `FULL_SCORE_SCORE_EVENT_SURFACE_ALLOWLIST`.
- Path: UI → surface policy → canonical command → EditTransaction → history → ChangeSet → invalidation.
- Current Part shares the same global meter/tempo/key timeline, derives written key, shows permitted annotations — **no** copied score-event timeline.
- Current Part score-event mutation remains disabled unless policy explicitly allows a safe subset.
- Input/focus guards block shortcuts in text fields and command-palette input.

---

## Deferred features

- Automatic note respelling / harmonic analysis engines
- True asynchronous polymeter and independent staff measure topologies
- Playback jump graphs, MIDI scheduling, repeat expansion
- Collaboration / export / AI coupling to score events
- Further React surface polish beyond 3I.9 activation
