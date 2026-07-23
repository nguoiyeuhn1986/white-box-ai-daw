# Score Export, Interchange, and Publication

**Status:** Phase 7.10 complete — export integration gate.

## Complete Phase 7 data flow

```mermaid
flowchart LR
  doc[Canonical score document]
  snap[Immutable export snapshot]
  proj[Format projection]
  pre[Preflight / validation]
  ser[Serializer / renderer]
  write[File writer]
  art[Publication artifacts]

  doc --> snap
  snap --> proj
  proj --> pre
  pre --> ser
  ser --> write
  write --> art
```

1. **Canonical document** — `ExportDocumentInput` from the score (never live Zustand).
2. **Immutable snapshot** — `buildCanonicalExportSnapshot` freezes semantic content at `expectedRevision`.
3. **Format projection** — MusicXML, MIDI, PDF, or part-publication projections (pure data).
4. **Preflight / validation** — publication layout, fonts, page turns, cross-format checks.
5. **Serializer / renderer** — bytes generation (MusicXML string, SMF, vector PDF, ZIP).
6. **File writer** — `memory` / `browserDownload` destinations; no score mutation.
7. **Jobs (Phase 7.9)** — `ExportJobExecutor` runs the pipeline off the UI thread.

## Immutable snapshot

- Revision-bound via `expectedRevision` and `sourceRevision`.
- Stable `sourceFingerprint` excludes destination and runtime state.
- No transport, plugin handles, DOM/SVG/VexFlow objects, or UI selection in snapshot JSON.

## MusicXML policy

- Score-partwise 3.1 projection with exact Rational divisions.
- Written transposition in XML; derived rests never written back to score.
- Deterministic, well-formed XML output.

## MIDI policy

- Type 1 SMF, deterministic PPQ, concert sounding pitch.
- Written display mode does not transpose MIDI bytes.
- Optional performance interpretation imports playback projection helpers only — not runtime transport state.

## Vector PDF policy

- Pure vector PDF generation (no screenshot primary path).
- Page templates, staff groups, headers/footers, font preflight.
- Projection contains layout data only — no DOM/VexFlow objects.

## Part publication

- `PartDefinition` projections with cues, MMR, instrument changes, written pitch.
- Deterministic batch ordering and filename sanitation.
- No copied notes/measures/events into canonical score.

## Print and preflight

- Ready / warning / blocking states for overflow, collisions, fonts, page turns.
- Export-only repair proposals; original snapshot unchanged.

## Metadata and packaging

- Normalized title/composer/credits with Unicode support.
- Compressed `.mxl`, publication bundles, manifest, checksums.
- Path traversal and duplicate path rejection; no local path leakage.

## Validation and round-trip

- Supported-subset MusicXML and MIDI semantic validation.
- PDF structural validation, package validation, cross-format consistency.
- Capability downgrade diagnostics for unsupported features.

## Job and file-writer boundary

- React / `useMusicStore` build requests only; serializers run in `src/lib/export/`.
- Runtime jobs never persist; cancellation cleans incomplete artifacts.

## Persistence and history isolation

- Export creates no musical history, no `EditRevision` increment, no canonical notation mutation.
- Layout profiles, clipboard, structural editing, marks, generator, playback, mixer, plugins, and collaboration remain unchanged.

## Deferred capabilities

- Native OS save dialogs, cloud publication, printer output, VST3/sample-library rendering in export path.

## Gates

| Gate | Path |
|------|------|
| Phase 7.10 integration | `src/lib/export/__tests__/phase710ExportIntegrationGate.test.ts` |
| Phase 7.11 stress (optional) | `src/lib/export/__tests__/phase711ExportStressGate.test.ts` |

Regression: Phase 7.1–7.9 export segment gates.
