# Phase 7.4 — PDF Score Engraving Export

## Purpose

Phase 7.4 projects immutable `CanonicalExportSnapshot` values into renderer-neutral
`PdfEngravingProjection` objects and serializes deterministic vector PDF output.

The pipeline is:

`CanonicalExportSnapshot` → resolved layout profile → export engraving plan →
vector drawing commands → PDF backend.

Phase 7.4 deliberately excludes:

- Screenshot-based score publication
- Extracted-part batch publication (Phase 7.5+)
- DOM, SVG, VexFlow, or React objects in projections
- Mutating canonical score or layout directives

## Data flow

```mermaid
flowchart LR
  SNAP[CanonicalExportSnapshot]
  REQ[ScoreExportRequest]
  PROJ[PdfEngravingProjection]
  PDF[Vector PDF bytes]

  SNAP --> projectPdfEngravingExport
  REQ --> projectPdfEngravingExport
  projectPdfEngravingExport --> PROJ
  PROJ --> serializePdf
  serializePdf --> PDF
```

## Module layout

| Path | Role |
|------|------|
| `src/lib/export/pdf/types.ts` | Projection + vector command contracts |
| `src/lib/export/pdf/resolveExportLayout.ts` | Phase 3J layout/page template resolution |
| `src/lib/export/pdf/buildEngravingCommands.ts` | Staff lines, glyphs, marks → vector commands |
| `src/lib/export/pdf/fontResolver.ts` | Approved-font preflight boundary |
| `src/lib/export/pdf/projectPdfEngraving.ts` | Snapshot → projection |
| `src/lib/export/pdf/serializePdf.ts` | Vector PDF backend (`PdfVectorBackend`) |
| `src/lib/export/pdf/validatePdfProjection.ts` | Pre-serialize validation |
| `src/lib/export/pdf/parsePdf.ts` | Test parser for gate validation |

## Policy highlights

- **Layout:** Reuses Phase 3J page templates (A4/Letter/custom), margins, mirroring, binding, breaks, headers/footers
- **Pitch:** `written` or `concert` via `ScoreExportOptions.pitchDisplay` (derived engraving only)
- **Vector policy:** Staff lines, glyphs, text, curves remain vector; no full-page rasterization
- **Fonts:** Approved notation/text fonts with preflight; missing notation font emits `PDF_FONT_MISSING` warning with safe fallback
- **Publication:** Independent from interactive Page/Continuous viewport modes

## Diagnostics

`PDF_*` codes extend the Phase 7.1 export diagnostic set (see `src/lib/export/diagnostics.ts`).

## Gate

`src/lib/export/pdf/__tests__/phase74PdfExportGate.test.ts`
