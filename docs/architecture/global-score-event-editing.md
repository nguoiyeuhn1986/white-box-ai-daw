# Global Score Event Editing

**Status:** Phase 3I complete (integration gate 3I.10).
**Module:** `src/lib/scoreEventEditing/` + `src/lib/fullScoreScoreEvent/`
**Overview:** [global-musical-context-editing.md](./global-musical-context-editing.md)
**Gates:**
- `phase3i1CanonicalScoreEventCommandModel.test.ts`
- `phase3i2CanonicalTimeSignatureEditing.test.ts`
- `phase3i3CanonicalKeySignatureTonalityEditing.test.ts`
- `phase3i4CanonicalTempoMarkEditing.test.ts`
- `phase3i5CanonicalClefChangeEditing.test.ts`
- `phase3i6RehearsalBarNumberNavigationEditing.test.ts`
- `phase3i7ScoreAnnotationEditing.test.ts`
- `phase3i8MixedMeterConflictValidation.test.ts`
- `phase3i9ScoreEventSurfaceActivation.test.ts`
- `phase3i10GlobalMusicalContextIntegrationGate.test.ts`

---

## Canonical event ownership

- **Owner:** `OrchestralScoreDocument.scoreEvents` (scoped `ScoreEvent[]`).
- Legacy `ScoreEventsState` arrays remain the **history write-path** mirror.
- Tonality is represented on **key-signature** events — no `TonalityContextEvent`.
- Gradual tempo spans use `TempoTransitionEvent` / `tempoTransition`.
- Clef changes are **staff-local** on the shared clef timeline.
- Bar-number display is a **document-level policy** (`barNumberPolicy`) — never one canonical event per displayed number.

---

## Time-signature / key / tempo / clef (3I.2–3I.5)

See prior segment notes.

---

## Rehearsal marks, bar numbers, and navigation (3I.6)

### Rehearsal marks

Commands: `ADD_REHEARSAL_MARK_V1` / `UPDATE_REHEARSAL_MARK_V1` / `REMOVE_REHEARSAL_MARK_V1`

- `labelPolicy`: `explicit` | `alphabetic` | `numeric`
- Automatic labels are derived from canonical sequence order; explicit text stays stable
- Removing an earlier automatic mark re-derives displayed labels without changing remaining event IDs
- `enclosure`: `none` | `box` | `circle`
- `placement`: `above` | `system`
- Same-anchor duplicates follow `duplicateAnchorPolicy` (`update` default / `reject`)
- No DOM text bounds persisted

### Bar-number policy

Command: `SET_BAR_NUMBER_POLICY_V1`

```ts
type BarNumberPolicy = {
  mode: "none" | "everySystem" | "everyNMeasures" | "selectedMeasures";
  interval?: number;
  selectedMeasureIds?: string[];
  startNumber: number;
  pickupNumbering: "zero" | "one" | "exclude";
  enclosure: "none" | "box" | "circle";
};
```

- Numbers are derived from measure order + policy
- Structural insert/delete renumbers automatically via derivation
- `selectedMeasureIds` use stable `MeasureId`s (not numeric indices)

### Navigation marks

Commands: `ADD_NAVIGATION_MARK_V1` / `UPDATE_NAVIGATION_MARK_V1` / `REMOVE_NAVIGATION_MARK_V1`

Kinds: `segno` | `coda` | `toCoda` | `fine` | `daCapo` | `dalSegno` | `daCapoAlFine` | `dalSegnoAlFine` | `daCapoAlCoda` | `dalSegnoAlCoda` | `repeatText` | `customNavigationText`

- Metadata only — no playback jump graph, no repeat expansion
- Destination references use stable navigation event IDs
- `targetResolutionPolicy`: `requireResolved` (default) | `allowUnresolved`
- Unique symbols (`segno`, `coda`) reject duplicates

---

## Score / staff annotations (3I.7)

Commands: `ADD_SCORE_ANNOTATION_V1` / `UPDATE_SCORE_ANNOTATION_V1` / `REMOVE_SCORE_ANNOTATION_V1`

**Distinct from Phase 3G** expression/technique text (`expressiveMarks.expressionTexts`). Score annotations are score-context / editorial / system instructions — never merged into note-attached expression marks, and never interpreted as playback.

Categories: `systemText` | `conductorInstruction` | `sectionHeading` | `instrumentInstruction` | `staffInstruction` | `boxedText` | `editorialText` | `footnoteReference` | `customScoreText`

- Stable `ScoreEventId`; update preserves ID
- Explicit scope: global / instrument / staff (instrument + staff ownership validated)
- Anchor: `measureId` + Rational position (no pixel coordinates)
- Plain Unicode text only (normalize line endings; reject empty / over-length / HTML-like markup)
- Placement, style token, optional enclosure, optional visibility policy
- ChangeSet invalidates spacing / system-start layout context — final layout coordinates are not stored
- Current Part visibility: global per policy; own instrument/staff; unrelated instrument-only annotations hidden
- Instrument instructions stay attached to project instrument identity across instrument changes

---

## Mixed meter, constrained polymeter, and conflicts (3I.8)

Helpers: `validateMixedMeterSequence` · `validateStaffMeterCompatibility` · `analyzeScoreEventConflicts` · `resolveCoincidentEventPrecedence` · `validateEventDependencyGraph` · `normalizeScoreEventConflicts`

Commands: `SET_STAFF_METER_CONTEXTS_V1` (all-or-nothing batch) / `REMOVE_STAFF_METER_CONTEXT_V1`

**Constrained polymeter only** — staff-local displayed meter / beat grouping overlays that share the global `MeasureId` topology and absolute Rational timeline. Independent staff-local measure grids, LCM generation, and divergent playback timelines are rejected (`STAFF_METER_TOPOLOGY_DIVERGENCE_UNSUPPORTED`).

Staff meter context:

- `displayedMeter` duration must equal global measure duration (e.g. 3/4 over 6/8 OK; 2/4 over 3/4 rejected)
- `durationCompatibility`: `mustEqualGlobalMeasure` | `displayGroupingOnly`
- No note remapping from display-only context
- One invalid staff in a batch rejects the whole command (no partial insertion)

Coincident precedence is role-ranked (not array insertion order): explicit staff clef over instrument-change default; concert key over derived written key; numeric BPM over text-only tempo; global meter over compatible staff overlay; etc.

---

## Full Score surface activation (3I.9)

Allowlist: `FULL_SCORE_SCORE_EVENT_SURFACE_ALLOWLIST` — derived from `SCORE_EVENT_COMMAND_TYPES` (exact names; no prefix matching; count from repository slices via `countFullScoreSurfaceAllowlistFromSlices`).

Activation path:

`UI → surface policy → canonical command → EditTransaction → history → ChangeSet → invalidation`

- Handlers allow surfaces: `headless` | `fullScore` (Current Part score-event mutation remains disabled)
- Undo/Redo restores exact event IDs / anchors / scopes; Redo does not remint IDs or replan
- Invalidation from earliest context-affecting measure until optional reset boundary
- Persistence preserves optional families (annotations, navigation, staff meter, tempo transitions, bar-number policy); never persists courtesy/derived/pixel/playback artifacts
- Current Part resolves shared global meter/tempo, derives written key, shows permitted annotations — no copied event timeline

---

## Stable event identity

Opaque `ScoreEventId`; in-place update keeps the same ID; `EditingIdFactory` for creates.

---

## Phase 3I exclusions (closed)

- Automatic note respelling
- Playback / MIDI / jump-graph / repeat expansion / true asynchronous polymeter
- Harmonic analysis engine changes
- Collaboration / export / AI coupling to score events
- Further React surface polish beyond 3I.9 activation

Phase 3I is closed at 3I.10. Do not begin Phase 3J from this document.
