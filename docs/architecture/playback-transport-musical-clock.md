# Phase 6.2 — Transport, Musical Clock, and Tempo Map

## Purpose

Phase 6.2 converts rational score time into runtime seconds and drives a pure
transport state machine. It builds on Phase 6.1 projections without scheduling
instrument voices, loading samples, or opening audio devices.

## Tempo map

```typescript
PlaybackTempoMap {
  segments: PlaybackTempoSegment[];
  sourceEventIds: ScoreEventId[];
}
```

Each segment anchors:

- `start` / optional `end` global rational positions
- `startScoreOffset` / optional `endScoreOffset` (whole-note absolutes)
- `startSeconds` (cumulative runtime seconds at segment start)
- `beatsPerMinute`, `beatUnit` (whole-note duration of one beat)
- `curve`: `"step"` | `"linear"`

**Rules**

- Numeric BPM tempo marks produce **step** segments.
- **Linear** ramps only when canonical `tempoTransitionEvents` include explicit
  `startBpm` and `endBpm` (`targetBpm` kind).
- Text-only tempo marks never invent BPM (`PLAYBACK_TEMPO_TEXT_ONLY_UNSUPPORTED`).
- Phase 6.1 projection retains a separate semantic `tempoIndex` without clock conversion.

## Time conversion

Pure helpers in `timeConversion.ts`:

| Helper | Role |
| --- | --- |
| `buildPlaybackTempoMap()` | Score events + topology → segment map |
| `validateTempoMap()` | Segment continuity / linear segment integrity |
| `scorePositionToSeconds()` | Absolute whole-note offset → seconds |
| `secondsToScorePosition()` | Seconds → global rational position |
| `scoreDurationToSeconds()` | Rational duration → seconds |
| `resolveTempoAtPosition()` | Effective BPM at offset |
| `resolveMeasureStartOffset()` | Measure downbeat absolute offset |
| `clampPositionToPlaybackRange()` | Clamp seek/playhead to resolved range |

Rational arithmetic is used until the final seconds boundary.

## Musical clock

```typescript
interface MonotonicPlaybackClock {
  nowSeconds(): number;
}
```

- `FakeMonotonicPlaybackClock` — deterministic tests (`advance`, `setSeconds`)
- `createMonotonicPlaybackClock()` — browser adapter via `performance.now()`
- No `Date.now()` or wall-clock dependency in core logic

## Transport state machine

Explicit transitions:

```text
stopped → starting → playing
playing → paused
paused → playing
playing/paused/stopped → seeking → previous stable state
playing/paused → stopping → stopped
any active state → error
error → stopped (RESET_ERROR)
```

Session fields (`TransportSession`):

- `anchorClockSeconds` / `anchorScoreSeconds` — monotonic ↔ musical anchor pair
- `resumeStatus` — stable status restored after seek
- `transport.scoreSeconds` — derived playhead time for Page / Continuous views

`resolvePlayheadSnapshot()` exposes playhead position for engraving surfaces.

## Phase 6.2 exclusions

- No instrument voice scheduling
- No sample library or VST3 initialization
- No Web Audio graph
- No Phase 6.3 voice engine bridge

## Verification

Gate tests: `src/lib/playback/__tests__/phase62TransportMusicalClock.test.ts`

Regression: Phase 6.1 projection gate + structural timeline suites.
