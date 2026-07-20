# Phase 6.4 — Audio Routing, Mixer, and Instrument Graph

## Purpose

Phase 6.4 adds a **serializable, backend-independent audio routing graph** for
playback configuration. No sample libraries, VST3 plugins, or live audio nodes
are stored in the graph.

Mixer state belongs to **project playback configuration**, not score notation.
Changing mixer gain does not mutate dynamics, hairpins, expression text, or
`EditRevision`.

## Layer model

```text
Phase 6.1 — PlaybackProjection
Phase 6.3 — PlaybackInterpretation (musical expression)
Phase 6.4 — PlaybackRoutingGraph + mixer commands
        ↓
[Future Phase 6.5] — Sample/library mapping
```

## Routing graph

```typescript
PlaybackRoutingGraph {
  id, nodes[], edges[], masterNodeId, revision
}

PlaybackRoutingNode =
  | InstrumentPlaybackNode   // per instrument channel
  | AudioBusNode             // family bus (strings, woodwinds, …)
  | ReturnBusNode            // reverb return (solo-safe)
  | MasterBusNode
```

Each instrument node carries `gainDb`, `pan`, `mute`, `solo`, `outputNodeId`,
and optional `sends[]`. Latency metadata is preserved for future scheduler
compensation but is not applied yet.

## Default orchestral graph

`buildDefaultOrchestralRoutingGraph()` creates a deterministic graph from
canonical `InstrumentFamily` IDs:

| Family | Bus |
| --- | --- |
| strings | Strings (except canonical `harp` id → Harp bus) |
| woodwinds | Woodwinds |
| brass | Brass |
| percussion | Percussion |
| keyboard | Keyboards |
| choir | Choir |

Optional reverb return with instrument sends. Stable node IDs:
`rg-node-inst-{instrumentId}`, `rg-node-bus-{family}`, `rg-node-master`.

## Solo / mute resolution

`resolveEffectiveRoutingState()` computes effective audibility **without
mutating** the graph:

- Master mute silences all channels
- Bus mute silences routed instruments
- Solo on instrument or bus; multiple solos remain audible
- Reverb return is `soloSafe`

## Playback-configuration commands

Separate from canonical edit commands and transport runtime commands:

- `SET_CHANNEL_GAIN`, `SET_CHANNEL_PAN`, `SET_CHANNEL_MUTE`, `SET_CHANNEL_SOLO`
- `SET_CHANNEL_OUTPUT`, `SET_SEND_LEVEL`
- `CREATE_BUS`, `REMOVE_BUS`

These are excluded from the musical edit mutation allowlist.

## Gain staging

Configuration uses decibels. Pure helpers:

- `dbToLinearGain()`
- `linearGainToDb()`

Validation bounds gain/pan/send but does not hard-clip — limiting belongs to
the audio backend.

## Diagnostics

| Code | Meaning |
| --- | --- |
| `PLAYBACK_ROUTING_GRAPH_INVALID` | Graph structurally invalid |
| `PLAYBACK_ROUTING_GRAPH_CYCLE` | Routing cycle detected |
| `PLAYBACK_ROUTING_GRAPH_MASTER_MISSING` | No master bus |
| `PLAYBACK_ROUTING_GRAPH_MASTER_DUPLICATE` | Multiple masters |
| `PLAYBACK_ROUTING_GRAPH_NODE_MISSING` | Dangling node reference |
| `PLAYBACK_ROUTING_GRAPH_NODE_DUPLICATE` | Duplicate node id / instrument |
| `PLAYBACK_ROUTING_GRAPH_GAIN_OUT_OF_RANGE` | gainDb out of bounds |
| `PLAYBACK_ROUTING_GRAPH_PAN_OUT_OF_RANGE` | pan out of bounds |
| `PLAYBACK_ROUTING_GRAPH_SEND_OUT_OF_RANGE` | send level out of bounds |
| `PLAYBACK_ROUTING_GRAPH_OUTPUT_UNREACHABLE` | Node output does not reach master |
| `PLAYBACK_ROUTING_GRAPH_ASSIGNMENT_INVALID` | Missing instrument node |
| `PLAYBACK_ROUTING_CONFIG_COMMAND_INVALID` | Invalid config command |

## Phase 6.4 exclusions

- No sample library or VST3 loading
- No latency compensation scheduling
- No voice scheduling (future segment)
- No score / edit revision mutation from mixer changes

## Verification

Gate tests: `src/lib/playback/__tests__/phase64RoutingMixerGraph.test.ts`

Regression: Phase 6.1 projection + Phase 6.2 transport + Phase 6.3 interpretation gates.
