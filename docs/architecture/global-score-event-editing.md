# Global Score Event Editing

**Status:** Phase 3I.6 complete (rehearsal marks, bar-number policy, navigation marks).
**Module:** `src/lib/scoreEventEditing/`
**Gates:**
- `phase3i1CanonicalScoreEventCommandModel.test.ts`
- `phase3i2CanonicalTimeSignatureEditing.test.ts`
- `phase3i3CanonicalKeySignatureTonalityEditing.test.ts`
- `phase3i4CanonicalTempoMarkEditing.test.ts`
- `phase3i5CanonicalClefChangeEditing.test.ts`
- `phase3i6RehearsalBarNumberNavigationEditing.test.ts`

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

## Stable event identity

Opaque `ScoreEventId`; in-place update keeps the same ID; `EditingIdFactory` for creates.

---

## Phase 3I exclusions

- React / Full Score allowlist surface activation
- Automatic note respelling
- Playback / MIDI / jump-graph / repeat expansion
- Harmonic analysis engine changes
- Phase 3I.7+
