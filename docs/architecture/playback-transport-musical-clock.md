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
- `schedulingEpoch` / `loopEpoch` — invalidate scheduled events and loop wraps
- `controlState` — resolved pedal/dynamic/hairpin state at playhead
- `cancelledScheduledEventIds` — seek cancels invalid scheduled events
- `transport.scoreSeconds` — derived playhead time for Page / Continuous views

`resolvePlayheadSnapshot()` exposes playhead position for engraving surfaces.

## Runtime command boundary

Transport commands are **runtime-only** and must not enter the musical mutation
allowlist, score history, `EditRevision`, or canonical `EditTransaction`:

| Command | Action |
| --- | --- |
| `PLAYBACK_PLAY` | Start/resume playback |
| `PLAYBACK_PAUSE` | Pause at current position |
| `PLAYBACK_STOP` | Stop and reset to range start |
| `PLAYBACK_SEEK` | Jump playhead; cancel invalid schedules |
| `PLAYBACK_SET_LOOP` | Enable rational loop range |
| `PLAYBACK_CLEAR_LOOP` | Disable loop |
| `PLAYBACK_SET_RATE` | Set runtime playback rate |

`dispatchPlaybackRuntimeCommand()` is the sole entry point. Results are
session-only (`runtimeCommandResultIsSessionOnly`).

## Seek and loop

**Seek** must:

- Cancel invalid scheduled events (`schedulingEpoch` bump, `cancelledScheduledEventIds`)
- Update playhead immediately
- Preserve score data (no mutation)
- Resolve pedal/control state at destination
- Work while stopped, paused, or playing

**Loop** must:

- Use rational musical boundaries
- Reject reversed or zero-length ranges (`PLAYBACK_LOOP_RANGE_INVALID`)
- Prevent duplicate note attacks at wrap (`loopEpoch` increment)
- Restore control state deterministically
- Support mixed tempo within loop

## Playback rate

- Changes runtime time scaling only (does not mutate score tempo events)
- Does not create notation history
- Validated conservative range: **0.25× – 4×**
- Applies consistently to transport tick and scheduling conversion

## Playhead model

`PlaybackPlayhead` is canonical musical position plus derived `scoreSeconds`:

- Independent from rendered x-coordinate
- Mapped to Page/Continuous geometry only by the view layer
- May follow active measure without mutating selection
- `playheadSemanticIdentity()` — same position across view modes

## Diagnostics

| Code | Meaning |
| --- | --- |
| `PLAYBACK_TEMPO_EVENT_INVALID` | Malformed tempo mark |
| `PLAYBACK_TEMPO_MAP_GAP` | Discontinuity in tempo map |
| `PLAYBACK_TEMPO_MAP_OVERLAP` | Overlapping tempo segments |
| `PLAYBACK_TIME_CONVERSION_FAILED` | Rational ↔ seconds conversion error |
| `PLAYBACK_TRANSPORT_TRANSITION_INVALID` | Illegal transport state change |
| `PLAYBACK_SEEK_POSITION_INVALID` | Seek target out of range |
| `PLAYBACK_LOOP_RANGE_INVALID` | Reversed or zero-length loop |
| `PLAYBACK_RATE_INVALID` | Rate outside validated bounds |
| `PLAYBACK_CLOCK_NON_MONOTONIC` | Clock moved backward |

## Musical clock (guarded)

```typescript
interface MonotonicPlaybackClock {
  nowSeconds(): number;
}
```

- `FakeMonotonicPlaybackClock` — deterministic tests (`advance`, `setSeconds`)
- `createMonotonicPlaybackClock()` — browser adapter via `performance.now()`
- `createGuardedMonotonicClock()` — detects backward clock steps
- No `Date.now()` or wall-clock dependency in core logic

## Phase 6.2 exclusions

- No instrument voice scheduling
- No sample library or VST3 initialization
- No Web Audio graph
- No Phase 6.3 voice engine bridge

## Verification

Gate tests: `src/lib/playback/__tests__/phase62TransportMusicalClock.test.ts`

Regression: Phase 6.1 projection gate + structural timeline suites.
