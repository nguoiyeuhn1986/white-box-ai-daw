# Global Score Event Editing

**Status:** Phase 3I.1 complete (command model only).
**Module:** `src/lib/scoreEventEditing/`
**Gate:** `src/lib/scoreEventEditing/__tests__/phase3i1CanonicalScoreEventCommandModel.test.ts`

---

## Canonical event ownership

- **Owner:** `OrchestralScoreDocument.scoreEvents` (scoped `ScoreEvent[]`).
- Legacy `ScoreEventsState` arrays remain a **compatibility / write-path** mirror until later consolidation — not a second timeline.
- Instrument-change events remain topology-owned (`instrumentChanges`), resolved via `resolveActiveInstrumentAt`.
- Tonality is represented by **key-signature** events (`key` + `mode`) — no `TonalityContextEvent`.
- Tempo transitions are **deferred** (command contracts reserved; no `TempoTransitionEvent` yet).

---

## Event scope

Explicit `ScoreEventScope` only — never inferred from display text:

| Family | Default scope |
|--------|---------------|
| Meter / key / tempo | global |
| Rehearsal / navigation | global |
| Clef / staff-meter context | staff (`instrumentId` + `staffId`) |
| Instrument instructions | instrument |
| Staff text | staff |
| System annotations | global |

---

## Stable event identity

- `ScoreEventId` is opaque and stable; array index is never identity.
- New IDs mint from `EditingIdFactory` via `createScoreEventIdFactory`.
- Deterministic sort: measure order → Rational position → family precedence → event id.

---

## Effective-context resolution

Pure helpers:

- `resolveEffectiveMeterAt` / `Key` / `Tonality` / `Tempo` / `Clef`
- `resolveActiveInstrumentAt` (topology instrument changes)
- `normalizeRedundantContextEvents` drops consecutive no-op context repeats

Resolution uses MeasureId order + Rational position; event id is the final tie-breaker only.

---

## ChangeSet responsibility

`ScoreEventChangeSet` describes created/updated/removed event IDs, affected measures/instruments/staves, families touched, and boolean flags for effective-context, measure-duration, system-start signature, spacing/layout, and navigation metadata.

No page numbers, SVG bounds, or VexFlow objects.

---

## Forbidden parallel timelines

- Do not invent a Full Score–only or Current Part–only event collection.
- Do not fork meter/key/tempo into parallel arrays under new names.
- Staff-local meter context never replaces the global measure-duration timeline.

---

## Phase 3I exclusions (not in 3I.1)

- Mutation handlers / command-bus registration
- React / toolbar / inspector UI
- Tempo-transition event persistence
- Bar-number engraving rendering
- Playback / MIDI / export mutation
- Note mutation
- Phase 3I.2+
