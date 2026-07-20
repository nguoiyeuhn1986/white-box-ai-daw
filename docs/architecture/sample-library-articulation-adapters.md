# Phase 6.5 — Sample Library and Articulation Map Adapters

## Purpose

Phase 6.5 connects **canonical orchestral semantics** and **interpreted performance
states** (Phase 6.3) to **sample-library presets** through a data-driven, backend-neutral
adapter layer.

No VST3 host, network downloads, or live audio objects are involved. Library vendor
names are never hard-coded into playback core resolution logic.

## Layer model

```text
Phase 6.3 — PlaybackInterpretation (musical expression, articulation semantics)
Phase 6.4 — PlaybackRoutingGraph (mixer gain, pan, mute — separate from dynamics)
Phase 6.5 — SampleLibraryRegistry + articulation maps → activation intent
        ↓
[Future Phase 6.6] — Voice scheduling / engine bridge
```

## Semantic interpretation vs library activation

| Layer | Responsibility |
| --- | --- |
| Phase 6.3 | `ArticulationKind`, `gateRatio`, `preferredCapability`, `expression` |
| Phase 6.5 | Map semantic state → `SampleArticulationActivation` (keyswitch, CC, program, plugin param intent) |
| Backend (future) | Resolve intent → concrete MIDI bytes or plugin API calls |

Notation semantics are **never mutated** during sample resolution.

## Library descriptor

```typescript
SampleLibraryDescriptor {
  id, vendor, name, version?,
  engineType: builtinSampler | vst3 | audioUnit | externalMidi,
  instruments: SampleLibraryInstrumentDescriptor[]
}
```

Canonical instrument matching uses `canonicalInstrumentCandidates` (registry /
project instrument IDs) — not display-name string equality.

## Articulation map

```typescript
SampleArticulationMap {
  id, sampleLibraryInstrumentId,
  entries: SampleArticulationMapEntry[],
  fallbackPolicy: reject | nearestSupported | sustainFallback | shortFallback
}
```

Each entry binds a `PlaybackArticulationStateSelector` to backend-neutral
`SampleArticulationActivation`. Priority resolves deterministically (higher
priority first, tie-break by entry id).

## Assignments

`SampleLibraryInstrumentAssignment` links a project `InstrumentId` to:

- `libraryId` + `libraryInstrumentId`
- `articulationMapId`
- `outputRoutingNodeId` (Phase 6.4 graph)
- `enabled`

Distinct from routing-target `PlaybackInstrumentAssignment` in Phase 6.1
(`instrumentId` → `routingTargetId`).

Instrument changes may resolve different assignments over time via
`resolveSampleLibraryAssignment()`.

## Dynamic / expression / mixer separation

| Concern | Source |
| --- | --- |
| Musical dynamic target | `InterpretedNoteParameters.expression` |
| Library dynamic controller | `SampleDynamicControlMapping` on library instrument |
| Library expression controller | `SampleExpressionControlMapping` (optional) |
| Channel / master gain | Phase 6.4 routing graph (`gainDb`) |

`ResolvedSampleDynamicIntent.mixerGainSeparate` is always `true`.

## Fallback policy

When no articulation map entry matches:

| Policy | Behavior |
| --- | --- |
| `reject` | Diagnostic `SAMPLE_ARTICULATION_UNSUPPORTED`, no activation |
| `nearestSupported` | Best-scoring entry by category/capability |
| `sustainFallback` | Sustain / normal entry |
| `shortFallback` | Staccato / detached entry |

Fallback emits `SAMPLE_ARTICULATION_FALLBACK_USED` and sets `exactMatch: false`.

## Built-in mock library

`createBuiltinMockSampleLibraryRegistry()` provides a deterministic test adapter
with violin, trumpet, flute, and timpani presets — no installed content or filesystem
paths.

## Entry point

```typescript
resolveSampleArticulation({
  registry: SampleLibraryRegistry,
  note: InterpretedNoteParameters,
  registryInstrumentId?,
}) → { resolved?, diagnostics }
```

## Diagnostics

| Code | Meaning |
| --- | --- |
| `SAMPLE_LIBRARY_NOT_FOUND` | Library id missing from registry |
| `SAMPLE_INSTRUMENT_NOT_FOUND` | No library instrument for canonical metadata |
| `SAMPLE_INSTRUMENT_INCOMPATIBLE` | Assignment / candidate mismatch |
| `SAMPLE_ARTICULATION_MAP_MISSING` | Map id not in registry |
| `SAMPLE_ARTICULATION_UNSUPPORTED` | No match and reject / empty fallback |
| `SAMPLE_ARTICULATION_FALLBACK_USED` | Fallback policy applied |
| `SAMPLE_DYNAMIC_MAPPING_INVALID` | Controller mapping out of range |
| `SAMPLE_PRESET_REFERENCE_INVALID` | Empty or invalid preset reference |
| `SAMPLE_ASSIGNMENT_DISABLED` | Assignment exists but disabled |

## Phase 6.5 exclusions

- No VST3 / Audio Unit host
- No network or filesystem sample loading
- No voice scheduling (Phase 6.6)
- No notation or edit-revision mutation

## Verification

Gate tests: `src/lib/playback/__tests__/phase65SampleLibraryAdapters.test.ts`

Regression: Phase 6.1–6.4 playback segment gates.
