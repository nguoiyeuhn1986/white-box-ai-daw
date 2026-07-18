# Global Score Event Editing

**Status:** Phase 3I.2 complete (time-signature mutation).
**Module:** `src/lib/scoreEventEditing/`
**Gates:**
- `phase3i1CanonicalScoreEventCommandModel.test.ts`
- `phase3i2CanonicalTimeSignatureEditing.test.ts`

---

## Canonical event ownership

- **Owner:** `OrchestralScoreDocument.scoreEvents` (scoped `ScoreEvent[]`).
- Legacy `ScoreEventsState` arrays remain the **history write-path** mirror; document events refresh via materialize/sync.
- Instrument-change events remain topology-owned (`instrumentChanges`).
- Tonality is represented by **key-signature** events — no `TonalityContextEvent`.
- Tempo transitions remain deferred.

---

## Event scope

Explicit `ScoreEventScope` only — never inferred from display text:

| Family | Default scope |
|--------|---------------|
| Meter / key / tempo | global |
| Rehearsal / navigation | global |
| Clef / staff-meter context | staff |
| Instrument instructions | instrument |
| Staff text | staff |
| System annotations | global |

---

## Time-signature editing (3I.2)

Commands: `SET_TIME_SIGNATURE_V1`, `REMOVE_TIME_SIGNATURE_V1`.

- Meter payload: numerator, denominator, optional `additiveGrouping` / `beatGrouping`.
- `contentPolicy`: `requireFit` | `reflowWithinExistingMeasures`.
- `followingContextPolicy`: `untilNextEvent` | `singleMeasureOverride`.
- Anchors default to measure start; mid-measure meter rejected.
- Pickup duration remains Phase 3F structural ownership (not overwritten by displayed meter).
- Reflow reuses Phase 3F Rational timeline remapping; no measure create/delete; no auto rests.
- Courtesy / system-start repeats are **render-only** — never persisted as events.

---

## Stable event identity

- `ScoreEventId` is opaque and stable; array index is never identity.
- New IDs mint from `EditingIdFactory` via `createScoreEventIdFactory`.
- In-place update keeps the same event ID when `eventId` is supplied or an event already exists at the anchor.

---

## Effective-context resolution

Pure helpers: meter / key / tonality / tempo / clef / active instrument; redundant context normalization.

---

## ChangeSet responsibility

`ScoreEventChangeSet` → `scoreEventChangeSetToEditChangeSet` for history invalidation.
Flags cover effective context, measure-duration, system-start signature, spacing/layout, navigation.

---

## Forbidden parallel timelines

- No Full Score–only or Current Part–only meter collection.
- Staff-local meter context never replaces the global measure-duration timeline.

---

## Phase 3I exclusions

- Key / tempo / rehearsal mutation handlers (later segments)
- React / toolbar / Full Score allowlist surface activation
- Tempo-transition persistence
- Bar-number engraving rendering
- Playback / MIDI / export mutation
- Phase 3I.3+
