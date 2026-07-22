# Phase 7.3 — Standard MIDI File Export

## Purpose

Phase 7.3 projects immutable `CanonicalExportSnapshot` values into semantic
`StandardMidiExportProjection` objects and serializes deterministic **Type 1**
Standard MIDI Files from canonical notation plus explicit MIDI export policy.

Phase 7.3 deliberately excludes:

- PDF export (Phase 7.4+)
- Live transport, scheduler queues, mixer meters, or plugin state as export input
- VST3 / sample-library keyswitch coupling unless an explicit portable mapping profile is supplied
- Storing assigned MIDI channels back into score data

## Data flow

```mermaid
flowchart LR
  SNAP[CanonicalExportSnapshot]
  REQ[ScoreExportRequest]
  PROJ[StandardMidiExportProjection]
  SMF[Type 1 SMF bytes]

  SNAP --> projectStandardMidiExport
  REQ --> projectStandardMidiExport
  projectStandardMidiExport --> PROJ
  PROJ --> serializeStandardMidi
  serializeStandardMidi --> SMF
```

## Module layout

| Path | Role |
|------|------|
| `src/lib/export/midi/types.ts` | Projection contracts, portable mapping profiles |
| `src/lib/export/midi/ppq.ts` | Rational PPQ selection (bounded, deterministic) |
| `src/lib/export/midi/projectStandardMidiExport.ts` | Snapshot → projection |
| `src/lib/export/midi/buildNoteEvents.ts` | Notation-accurate spans, ties, dynamics → velocity |
| `src/lib/export/midi/buildInterpretedEvents.ts` | Performance-interpreted mode via Phase 6 |
| `src/lib/export/midi/channelAllocation.ts` | Deterministic portable channel allocator |
| `src/lib/export/midi/portableMapping.ts` | Explicit portable percussion/program profiles |
| `src/lib/export/midi/serializeStandardMidi.ts` | Binary `MThd` / `MTrk` writer |
| `src/lib/export/midi/parseStandardMidi.ts` | Test parser for round-trip validation |

## Export modes

- **`notationAccurate` (default):** exact canonical onsets/durations, conservative velocities, merged ties, no keyswitches or mixer automation
- **`performanceInterpreted`:** Phase 6 notation-to-performance interpretation (hairpins, pedal, arpeggio offsets, tremolo expansion) without transport/session/runtime state

## Policy highlights

- **PPQ:** resolved from rational LCM; `DEFAULT_MIDI_PPQ = 480`, `MAX_MIDI_PPQ = 1920`
- **Tracks:** `partDefinition` | `instrument` | `canonicalTrack` with stable ordering
- **Pitch:** always concert/sounding; written display mode must not transpose MIDI
- **Percussion:** requires explicit portable mapping profile; no invented General MIDI mappings
- **Channel 9:** reserved only when `reservePercussionChannel: true` with portable profile
- **Conductor track:** tempo, time signature, and key signature meta events in track 0

## Diagnostics

`MIDI_*` codes extend the Phase 7.1 export diagnostic set (see `src/lib/export/diagnostics.ts`).

## Gate

`src/lib/export/midi/__tests__/phase73StandardMidiExportGate.test.ts`
