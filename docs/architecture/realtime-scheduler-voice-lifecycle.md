# Phase 6.6 — Realtime Scheduler and Voice Lifecycle

## Purpose

Phase 6.6 translates interpreted performance events into **timestamped,
backend-neutral scheduled commands** with safe lookahead scheduling and derived
voice lifecycle tracking.

No VST3 plugins are loaded. No canonical score state is mutated.

## Layer model

```text
Phase 6.3 — PlaybackInterpretation
Phase 6.5 — ResolvedSampleArticulation
Phase 6.6 — RealtimeScheduler → ScheduledPlaybackCommand[]
        ↓
PlaybackAudioBackend (mock or future engine adapter)
```

## Ties and legato

**Tie chains**

- One attack on the chain head (`tiedFromPrevious` notes are skipped)
- Release extended through `tiedToNext` to full performed duration
- No retrigger at tied boundaries

**Legato / slur**

- `pitchTransition` scheduled before destination attack
- Unsupported backends may fall back (`PLAYBACK_LEGATO_MAPPING_UNSUPPORTED`)

## Tremolo and arpeggio expansion

Derived at schedule time only — no canonical note creation.

| Ornament | Behavior |
| --- | --- |
| Tremolo | Bounded pulse count (`MAX_TREMOLO_PULSES`), exact range within gate |
| Arpeggio | Playback-only attack offsets, stable ordering, final release preserved |

## Seek

Seek while playing:

1. `cancelAfter` on backend
2. End non-sustaining active voices
3. Reconstruct control state at destination
4. Conservative retrigger: suppress note-on for voices already sounding

## Loop

On loop wrap (`loopEpoch` change):

- Prevent duplicate note-on at boundary (sustaining set at loop start)
- Close voices crossing loop end
- Reset scheduling cursor to loop start (no accumulated drift)

## Realtime safety

Scheduler core avoids:

- One timer per note
- Synchronous filesystem / network access
- React rendering dependency
- Unbounded allocations in timing callbacks
- Blocking plugin calls on UI thread

## Diagnostics

| Code | Meaning |
| --- | --- |
| `PLAYBACK_SCHEDULER_LATE_EVENT` | Event past tolerance — skipped |
| `PLAYBACK_SCHEDULER_DUPLICATE_EVENT` | Duplicate command key blocked |
| `PLAYBACK_SCHEDULER_QUEUE_OVERFLOW` | Batch limit reached |
| `PLAYBACK_VOICE_STATE_INVALID` | Invalid lifecycle transition |
| `PLAYBACK_NOTE_OFF_MISSING` | Note-on without cleanup note-off |
| `PLAYBACK_BACKEND_NOT_READY` | Backend not prepared |
| `PLAYBACK_SEEK_RECONCILIATION_FAILED` | Control state reconstruction failed |
| `PLAYBACK_LOOP_RECONCILIATION_FAILED` | Loop wrap reconciliation failed |
| `PLAYBACK_LATENCY_INVALID` | Invalid latency inputs |
| `PLAYBACK_PANIC_REQUIRED` | All-notes-off issued |

## Entry points

```typescript
buildPlaybackScheduleItems(...)       // pure plan for a time window
tickRealtimeScheduler(...)            // advance cursor, emit batch
reconcileSchedulerOnSeek(...)         // cancel + sustain + retrigger policy
reconcileSchedulerOnLoopWrap(...)     // loop boundary reconciliation
panicRealtimeScheduler(...)           // all-notes-off
resolvePlaybackRuntimeSnapshot(...)   // active voices for UI/runtime
```

## Verification

Gate tests: `src/lib/playback/__tests__/phase66RealtimeScheduler.test.ts`

Regression: Phase 6.1–6.5 playback segment gates.
