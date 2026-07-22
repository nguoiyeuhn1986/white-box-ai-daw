# Phase 7.5 — Extracted Part Publication

## Purpose

Phase 7.5 publishes one or more extracted instrumental parts as derived
projections over a shared `CanonicalExportSnapshot`. Each part remains a view
over canonical score content — never a copied part document.

Phase 7.5 deliberately excludes:

- Copying canonical notes, measures, or score events into separate part scores
- Final publication package ZIP assembly (Phase 7.6+)
- Mutating canonical score, layout directives, or edit history

## Data flow

```mermaid
flowchart LR
  SNAP[CanonicalExportSnapshot]
  REQ[PartPublicationRequest]
  PLAN[PartPublicationPlan]
  PROJ[PartPublicationProjection]
  OUT[PDF / MusicXML artifacts]

  SNAP --> PLAN
  REQ --> PLAN
  PLAN --> PROJ
  PROJ --> OUT
```

## Request contract

```typescript
type PartPublicationRequest = {
  id: PartPublicationRequestId;
  exportSnapshotId: ExportSnapshotId;
  partDefinitionIds: PartDefinitionId[];
  format: "pdf" | "musicxml" | "both";
  filenamePolicy: PartFilenamePolicy;
  preflightPolicy: PartPreflightPolicy;
};
```

Default batch policy is **strict**: any blocking preflight error rejects the
entire batch. Set `preflightPolicy.batchFailureMode` to `"partial"` for
explicit partial results.

## Projection guarantees

For each `PartDefinition`, publication resolves:

- included instruments and staves
- player / doubling sequence and instrument-change labels
- written vs concert pitch display
- part layout profile, headers/footers, and page numbering
- Phase 3J multimeasure-rest groups (derived only)
- Phase 4.5 cue projections (source-reference only)
- percussion maps and transposition policies

`derivePartScopedSnapshot()` produces an in-memory scoped view for format
exporters without persisting copied musical content.

## Module layout

| Module | Role |
|--------|------|
| `types.ts` | Request, projection, plan, and batch result contracts |
| `derivePartScopedSnapshot.ts` | Per-part scoped snapshot views |
| `resolvePartPublicationProjection.ts` | Part metadata + cue/MMR resolution |
| `filenamePolicy.ts` | Portable deterministic filenames |
| `preflightPartPublication.ts` | Part-specific preflight diagnostics |
| `buildPartPublicationPlan.ts` | Deterministic ordering and filenames |
| `projectPartPublication.ts` | Per-part `ScoreExportRequest` builders |
| `exportPartPublication.ts` | Bounded-concurrency batch orchestrator |

## Gate tests

`src/lib/export/partPublication/__tests__/phase75PartPublicationGate.test.ts`
