# Phase 6.10 — Playback, Audio Engine, and Sample Library Integration

## Purpose

Phase 6.10 is an **integration gate**, not a feature phase. It validates that the
complete Phase 6 playback stack composes correctly end-to-end:

```
canonical notation
  → playback projection
  → interpretation
  → tempo map / transport
  → routing & mixer
  → sample-library resolution
  → realtime scheduler
  → native VST3 host boundary
  → offline renderer
  → playback surface & persistence
```

No new product features are introduced. Prior phases (layout, clipboard, structural
editing, notation marks, orchestral semantics, generator, MIDI/score export, collaboration)
remain unchanged.

## End-to-end data flow

```mermaid
flowchart LR
  subgraph persisted [Persisted project]
    DOC[OrchestralScoreDocument]
    CFG[PlaybackConfiguration]
    MIX[Mixer routing graph]
    SAM[Sample assignments]
  end

  subgraph derived [Derived — rebuilt on demand]
    PROJ[PlaybackProjection]
    INTERP[PlaybackInterpretation]
    TEMPO[PlaybackTempoMap]
  end

  subgraph runtime [Runtime only]
    TRANS[TransportSession]
    SCHED[RealtimeScheduler]
    VOICES[Active voices]
  end

  subgraph boundaries [External boundaries]
    MOCK[Mock / native audio backend]
    VST3[VST3 host process]
    OFFLINE[Offline render pipeline]
  end

  DOC --> PROJ
  CFG --> PROJ
  PROJ --> INTERP
  DOC --> TEMPO
  INTERP --> SCHED
  TEMPO --> TRANS
  MIX --> SCHED
  SAM --> SCHED
  TRANS --> SCHED
  SCHED --> MOCK
  SCHED --> VST3
  INTERP --> OFFLINE
  TEMPO --> OFFLINE
```

### Layer responsibilities

| Layer | Module roots | Persisted? | Mutates score? |
| --- | --- | --- | --- |
| Canonical notation | `orchestralScore`, `scoreEvents` | Yes | Via edit bus only |
| Playback projection | `buildPlaybackProjection`, `projectCanonicalNotes` | No | Never |
| Interpretation | `buildPlaybackInterpretation`, `interpretPerformanceMarks` | No | Never |
| Tempo / transport | `buildPlaybackTempoMap`, `transportStateMachine` | No | Never |
| Routing / mixer | `buildDefaultOrchestralRoutingGraph`, `dispatchPlaybackConfigCommand` | Config only | Never |
| Sample libraries | `resolveSampleArticulation`, `builtinMockSampleLibrary` | Assignments only | Never |
| Realtime scheduler | `tickRealtimeScheduler`, `schedulerReconciliation` | No | Never |
| VST3 host | `pluginHost/*`, `vst3PlaybackBackendBridge` | No | Never |
| Offline render | `offlineRenderPipeline`, `mockOfflineRenderBackend` | Manifest files | Never |
| Playback surface | `playbackSurfaceStore`, `components/playback/*` | Mixer/sample prefs | Never |

## Playback projection (Phase 6.1)

- Canonical notes are **never duplicated** into playback state.
- `buildPlaybackProjection()` produces immutable, revision-bound projections.
- `sourceFingerprint` and `sourceRevision` detect stale rebuilds.
- Sounding pitch always uses **concert pitch**; written display mode does not alter playback.
- Instrument changes resolve through `resolveEffectivePlaybackInstrument()`.
- Projection events carry `sourceNoteId` provenance; no `AudioBuffer`, `AudioContext`, or
  plugin handles appear in projection output.

See [playback-projection-runtime-model.md](./playback-projection-runtime-model.md).

## Tempo map and musical clock (Phase 6.2)

- Musical time derives from **Rational score offsets** and tempo-map segments.
- `scorePositionToSeconds()` / `secondsToScorePosition()` round-trip score positions.
- Transport state (`TransportSession`) is runtime-only and never persisted on the score.
- Play, pause, resume, stop, seek, loop, and playback-rate scaling use a **monotonic
  virtual clock** in tests (no wall-clock CI dependency).
- Invalid transport transitions emit diagnostics without mutating notation.

See [playback-transport-musical-clock.md](./playback-transport-musical-clock.md).

## Notation-to-performance interpretation (Phase 6.3)

- `buildPlaybackInterpretation()` maps projection events to `InterpretedNoteParameters`.
- Dynamics, hairpins, articulations, ties, slurs, pedal, ottava, tremolo, arpeggio, and
  glissando/portamento intent are applied as performance modifiers.
- Unknown technique text is ignored safely.
- Interpretation never mutates canonical notation or increments `EditRevision`.

See [playback-notation-interpretation.md](./playback-notation-interpretation.md).

## Routing and mixer graph (Phase 6.4)

- Default orchestral graph: instrument → family bus → master, with optional reverb send/return.
- Cycle detection, master validation, mute/solo, and gain/pan bounds are enforced.
- Mixer gain (`mixerGainSeparate`) is independent of notated dynamics.
- Removed instruments are cleaned up through graph validation.

See [playback-routing-mixer-graph.md](./playback-routing-mixer-graph.md).

## Sample-library adapter boundary (Phase 6.5)

- Assignments and articulation maps are **data-driven** (`SampleLibraryRegistry`).
- `resolveSampleArticulation()` maps interpreted state to keyswitch/CC/plugin-parameter
  activation intents.
- Unsupported articulations reject or fall back per map policy.
- Built-in mock registry enables deterministic tests without filesystem or network access.
- Core playback code has **no library-specific hard dependencies**.

See [sample-library-articulation-adapters.md](./sample-library-articulation-adapters.md).

## Realtime scheduler (Phase 6.6)

- `tickRealtimeScheduler()` converts interpreted events to timestamped backend commands.
- Lookahead scheduling; no `setInterval` / `setTimeout` per note.
- Seek, loop, and tempo-change reconciliation cancel stale commands.
- Tied notes do not retrigger; pedal/articulation ordering is preserved.
- Tremolo expansion and arpeggio offsets are applied at schedule time.
- Panic / all-notes-off, bounded queues, and late-event diagnostics protect realtime safety.
- Scheduler state never enters notation history.

See [realtime-scheduler-voice-lifecycle.md](./realtime-scheduler-voice-lifecycle.md).

## Native VST3 host boundary (Phase 6.7)

- Versioned request/response protocol over a process/module boundary.
- Mock host supports scan, instance lifecycle, and latency reporting in tests.
- Protocol mismatch, scan timeout, quarantine, and host crash isolation prevent score
  corruption.
- No VST3 object references enter renderer or persisted score state.
- No shell execution in the host transport layer.

See [native-vst3-host-boundary.md](./native-vst3-host-boundary.md).

## Offline WAV rendering (Phase 6.8)

- Deterministic mock backend renders master, family, and instrument stems.
- WAV output supports sample-rate, bit-depth, tail policy, latency compensation,
  cancellation, peak/clipping diagnostics, and optional normalization.
- Render manifest records provenance without musical history or revision data.
- Offline pipeline does not use UI timers.

See [offline-audio-rendering.md](./offline-audio-rendering.md).

## Playback surface and persistence (Phase 6.9)

- React components in `src/components/playback/` are thin UI over
  `createPlaybackSurfaceAdapter` / `playbackSurfaceStore`.
- Keyboard shortcuts (play/pause) respect input-focus guards.
- Seek, loop, follow-playhead, panic, and offline-render dialogs delegate to the adapter.
- Persisted: mixer configuration, sample assignments, routing preferences.
- **Not** persisted: transport position, active plugin handles, scheduler state.
- Full Score vs Current Part playback policy filters effective instruments at the surface.

See [playback-surface-and-persistence.md](./playback-surface-and-persistence.md).

## Persistence boundaries

| Data | Location | Survives reload? |
| --- | --- | --- |
| Notes, marks, timeline | `OrchestralScoreDocument` | Yes |
| Edit revision / undo | Command bus | Yes |
| Mixer graph, sample prefs | `playbackProjectState` | Yes (portable JSON) |
| Transport, voices, plugin instances | Runtime session | No |
| Offline render artifacts | Filesystem output | External |

Playback operations **never** push notation history or increment `EditRevision`.

## Error and crash isolation

- Plugin host failures are contained behind `createMockPluginHostService` crash isolation;
  score document remains intact.
- Scheduler panic clears active voices without score mutation.
- Offline render cancellation aborts pipeline without altering the score.
- Diagnostics are bounded and retained separately from canonical state.

## Performance and soak gates (Phase 6.10)

Integration tests use deterministic mock backends and virtual time:

- 35+ staff symphony-standard fixture
- 10+ minutes of score-time via tempo-map offset mapping
- 1,000+ projected/interpreted events (practical CI bound; full 50k target deferred)
- Repeated play/pause/seek/stop and loop cycles
- Bounded scheduler keys, voice snapshots, and diagnostic retention
- Stale projection detection after `scoreRevision` change

Gate test file:

`src/lib/playback/__tests__/phase610PlaybackAudioSampleIntegrationGate.test.ts`

### Stress gate (Phase 6.11 — manual / pre-release)

Heavy virtual-time soak (~50,000 schedule-plan items) is **not** part of default CI:

```bash
npm run test:playback-stress
```

File: `src/lib/playback/__tests__/phase611PlaybackStressGate.test.ts`

Validates projection completion, bounded scheduler queue, no duplicate scheduling growth,
voice cleanup after stop/panic, bounded per-tick diagnostics, and zero wall-clock dependency.

## Deferred functionality (not Phase 6)

- Live audio device I/O and low-latency driver integration
- Real installed sample-library scanning
- Production VST3 native binary and sandbox hardening
- Wiring playback surface into main app shell (legacy `audioEngine.ts` still present)
- Collaborative realtime playback sync
- Phase 7+ features

## Architectural invariants confirmed by the gate

1. Canonical notes are never duplicated into playback state.
2. Projections are immutable and revision-bound.
3. Musical time uses Rational offsets and tempo-map segments.
4. Written pitch is not used as sounding pitch.
5. Transport is runtime-only.
6. Mixer gain is separate from notation dynamics.
7. Sample mappings are data-driven.
8. Scheduler does not use one timer per note.
9. VST3 runs behind a native process/module boundary.
10. Plugin failure cannot corrupt score state.
11. Offline rendering does not use UI timers.
12. No audio/plugin objects enter persisted score data.
13. Playback creates no notation history or `EditRevision`.
14. UI components contain no scheduler or DSP algorithms.
