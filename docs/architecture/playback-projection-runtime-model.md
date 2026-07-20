# Phase 6.1 — Playback Projection and Runtime Model

## Purpose

Phase 6.1 defines the boundary between **canonical notation** and **playback projection**.
The score document remains the single source of musical truth. Playback derives immutable
performance events without mutating notes, marks, routing, or revision history.

This phase deliberately excludes audio devices, realtime scheduling, Web Audio, VST3,
sample libraries, and offline rendering. Phase 6.2 begins engine integration.

## Layer separation

| Layer | Responsibility | Persisted? |
| --- | --- | --- |
| Canonical notation | `OrchestralScoreDocument`, tracks, marks | Yes (project) |
| Playback projection | Derived events, tempo map, routing view | No (rebuilt on demand) |
| Runtime transport | Play/pause/seek/loop, active voices | Session only |
| Audio engine | Device graph, buffers, plugins | Session / device |
| Device / plugin impl | Web Audio, VST3, samples | External |

## Sounding pitch policy

- Stored `Note.pitch` is **concert / sounding** pitch (Phase 4.2 invariant).
- Projection always emits `CanonicalPitch` with `domain: "concert"`.
- **Written pitch display** (`layoutSettings.pitchDisplay: "written"`) affects engraving only.
  It must never change projected sounding pitch or event timing.
- Instrument transposition policies and ottava display spans are not reinterpreted as sounding
  pitch offsets during semantic projection in Phase 6.1.

## Projection pipeline

Pure helpers in `src/lib/playback/`:

1. `buildPlaybackProjection()` — orchestrates the full pipeline
2. `resolvePlaybackRange()` — full score / measure / rational musical span
3. `projectCanonicalNotes()` — note, chord, and percussion performance events
4. `projectPlaybackControlEvents()` — dynamics, hairpins, pedal, techniques, instrument changes
5. `resolveEffectivePlaybackInstrument()` — timed instrument-change resolution
6. `computePlaybackSourceFingerprint()` — deterministic scope identity
7. `normalizePlaybackProjection()` — stable ordering and rational normalization
8. `validatePlaybackProjection()` — integrity checks and duplicate detection

### Request / result contracts

```typescript
PlaybackProjectionRequest {
  documentId, scoreRevision, range, instrumentIds?, playbackConfigurationId
}

PlaybackProjection {
  id, documentId, sourceRevision, sourceFingerprint,
  range, tempoMap, events, controlEvents, routing, diagnostics
}
```

Event IDs are **derived playback IDs** (`pb-evt-{sourceNoteId}`), never canonical `NoteId`s.
`sourceNoteId` remains traceable on every performance event.

Timing stays in **Rational whole-note units** until a future clock-conversion phase.
Tempo map entries carry semantic BPM/text only — no sample-rate or wall-clock assumptions.

## Runtime / session state

`PlaybackTransportState` and `PlaybackRuntimeSnapshot` are runtime-only:

- Not stored on `OrchestralScoreDocument`
- Not included in Undo/Redo or `EditRevision`
- Do not mutate score selection unless an explicit UI-follow mode is added later

Legacy store fields (`isPlaying`, `playbackPosition` in `useMusicStore`) remain separate until
a later migration wires them to this runtime model.

## Project playback configuration

`PlaybackConfiguration` is project-level playback setup:

- Routing graph id
- Master gain preference
- Optional sample-rate / buffer-size **preferences** (not used during semantic projection)
- Per-instrument routing target assignments

Configuration lives outside instrument registry definitions and note payloads.

## Determinism

Given the same:

- document snapshot
- score revision
- playback configuration
- selected range

…the normalized projection, fingerprint, derived event IDs, and diagnostic ordering are stable.

Forbidden during projection: `Date.now()`, `Math.random()`, nondeterministic object iteration,
runtime clocks, and device sample rates.

## Diagnostics

Stable codes include:

- `PLAYBACK_SOURCE_REVISION_STALE`
- `PLAYBACK_SOURCE_RANGE_INVALID`
- `PLAYBACK_NOTE_REFERENCE_MISSING`
- `PLAYBACK_TIMELINE_INVALID`
- `PLAYBACK_SOUNDING_PITCH_INVALID`
- `PLAYBACK_ROUTING_TARGET_MISSING`
- `PLAYBACK_INSTRUMENT_CHANGE_INVALID`
- `PLAYBACK_PROJECTION_EVENT_DUPLICATE`
- `PLAYBACK_CONTROL_EVENT_INVALID`
- `PLAYBACK_CONFIGURATION_INVALID`
- `PLAYBACK_FEATURE_UNSUPPORTED`

Unsupported performance marks (tremolo, arpeggio, glissando, ottava playback semantics) emit
`PLAYBACK_FEATURE_UNSUPPORTED` info diagnostics rather than silently dropping provenance.

## Phase 6.1 exclusions

- No audio device opened
- No Web Audio nodes, oscillators, or `AudioParam` in projection types
- No VST3 or sample library loading
- No realtime event scheduling or transport clock
- No offline render pipeline
- No Phase 6.2 engine bridge

## Verification

Gate tests: `src/lib/playback/__tests__/phase61CanonicalPlaybackProjection.test.ts`

Also run structural timeline and orchestral semantics suites as regression guards during integration.
