# Phase 7.1 — Canonical Export Snapshot Model

## Purpose

Phase 7.1 defines the **immutable, revision-bound export snapshot** and
provider-neutral export request/result contracts for Phase 7.

Exporters consume a frozen, serializable `CanonicalExportSnapshot`. They must
never read a live Zustand store, React component, renderer object, playback
runtime, or plugin instance.

Phase 7.1 deliberately excludes:

- MusicXML / MIDI / PDF serialization
- File writing and download UI
- Export job runners and background workers
- Phase 7.2+ provider implementations

## Export data flow

```mermaid
flowchart LR
  subgraph persisted [Persisted project]
    DOC[OrchestralScoreDocument]
    TRACKS[Tracks]
    EVENTS[ScoreEventsState]
  end

  subgraph adapter [Adapter input — not live store]
    INPUT[ExportDocumentInput]
  end

  subgraph phase71 [Phase 7.1 pure export layer]
    REQ[ScoreExportRequest]
    SCOPE[resolveExportScope]
    SNAP[CanonicalExportSnapshot]
    FP[sourceFingerprint]
  end

  subgraph deferred [Phase 7.2+]
    PROJ[ScoreExportProjector]
    SER[ScoreExportSerializer]
    WR[ExportFileWriter]
  end

  DOC --> INPUT
  TRACKS --> INPUT
  EVENTS --> INPUT
  INPUT --> SNAP
  REQ --> SNAP
  SCOPE --> SNAP
  SNAP --> FP
  SNAP --> PROJ
  PROJ --> SER
  SER --> WR
```

### Stage separation

| Stage | Responsibility | Phase |
| --- | --- | --- |
| Snapshot construction | Immutable semantic capture | 7.1 |
| Format projection | MusicXML/MIDI/PDF view models | 7.2+ |
| Serialization | Bytes / text encoding | 7.2+ |
| File writing | Destination I/O | 7.2+ |

## Snapshot ownership

`CanonicalExportSnapshot` is a **derived, immutable artifact**:

- Built on demand from `ExportDocumentInput` + `ScoreExportRequest`
- Bound to `sourceRevision` and `sourceFingerprint`
- Never stored inside `OrchestralScoreDocument`
- Never mutates canonical notation or increments `EditRevision`

The adapter constructs `ExportDocumentInput` from persisted project data.
The export module does **not** import Zustand.

## Request and scope model

`ScoreExportRequest` carries:

- `expectedRevision` — stale guard before projection/serialization
- `format` — target interchange (`musicxml`, `midi`, `pdf`, …)
- `scope` — full score, current part, part set, or measure range
- `options` — semantic export preferences (pitch display, hidden staves, …)
- `destination` — output target descriptor (memory, browser download, file path)

`resolveExportScope()` maps scope to canonical `instrumentIds`, `staffIds`,
`partDefinitionIds`, `measureIds`, and relevant `layoutProfileIds`.

## Fingerprint and revision policy

`computeExportSourceFingerprint()` hashes export-relevant semantic data:

**Included**

- Score revision
- Measure topology in scope
- Score events
- Canonical notes and marks in scope
- Instrument and part definitions in scope
- Orchestral semantics
- Layout profiles / directives relevant to visual export
- Score metadata

**Excluded**

- Transport / scheduler / active voices
- Mixer meter values
- Plugin handles
- Preview overlays / UI selection / viewport
- Cache artifacts
- Output destination

`assertExportSourceUnchanged()` enforces revision + fingerprint before later
stages. Stale snapshots emit typed diagnostics and never silently rebase.

## Snapshot contents

`CanonicalExportSnapshot` includes:

- Metadata (`title`, `composer`, tempo/key context)
- Timeline and measures in scope
- Instruments and part definitions in scope
- Canonical notation (notes, ties, slurs, marks, routing)
- Flat `scoreEvents` for global musical context
- Orchestral semantics (staves, groups, divisi, doublings, percussion maps, …)
- Engraving directives and layout profiles relevant to export
- Optional generation provenance (when requested)

**Excluded by design**

- Rendered page/system geometry
- DOM / SVG / VexFlow objects
- Audio buffers / plugin instances
- Playback runtime state

## Notation vs playback export data

| Data | Score export snapshot | MIDI performance export |
| --- | --- | --- |
| Canonical notes | Yes | Derived later from interpretation |
| Written vs concert display | Metadata / options | Sounding pitch only |
| Dynamics / hairpins | Yes (notation marks) | Interpreted CC/velocity later |
| Tempo map | Score events | Playback tempo map (Phase 6) |
| Mixer / routing | No | No |
| Active voices | No | No |

Phase 7.1 captures **notation and semantic engraving state**. MIDI performance
projection remains a separate Phase 7.2+ adapter over playback/export boundaries.

## Provider-neutral interfaces

```typescript
interface ScoreExportProjector<TProjection> {
  project(snapshot, request): ExportProjectionResult<TProjection>;
}

interface ScoreExportSerializer<TProjection> {
  serialize(projection, context): Promise<ExportSerializedArtifact>;
}

interface ExportFileWriter {
  write(artifact, destination): Promise<ExportWriteResult>;
}
```

Interfaces are defined in Phase 7.1; implementations are deferred.

## Diagnostics

Stable codes include:

- `EXPORT_REQUEST_INVALID`
- `EXPORT_SCOPE_INVALID` / `EXPORT_PART_NOT_FOUND` / `EXPORT_MEASURE_RANGE_INVALID`
- `EXPORT_SOURCE_REVISION_STALE` / `EXPORT_SOURCE_FINGERPRINT_MISMATCH`
- `EXPORT_SNAPSHOT_INVALID` / `EXPORT_SNAPSHOT_NON_SERIALIZABLE`
- `EXPORT_DESTINATION_INVALID`
- `EXPORT_PROJECTOR_UNAVAILABLE` / `EXPORT_SERIALIZER_UNAVAILABLE` / `EXPORT_FILE_WRITE_FAILED`

## Legacy export boundary

`src/services/exportService.ts` remains a legacy track-based exporter wired from
`TopBar.tsx`. Phase 7 replaces this path incrementally starting in Phase 7.2.
New export code must live under `src/lib/export/` and consume snapshots only.

## Tests

Gate file:

`src/lib/export/__tests__/phase71CanonicalExportSnapshotGate.test.ts`

## Deferred (not Phase 7.1)

- MusicXML / compressed MusicXML writers
- Standard MIDI file encoding
- PDF / publication package rendering
- Export UI and job queue
- Background workers and cancellation
- Real filesystem writer implementations
