# Export Validation and Round-Trip Testing (Phase 7.8)

Semantic and structural validation of exported artifacts with supported-subset
round-trip comparison against immutable export projections.

## Module

`src/lib/export/validation/`

| Area | Responsibility |
| --- | --- |
| `parseMusicXmlSubset.ts` | Minimal parser for exporter-emitted MusicXML subset |
| `normalizeMusicXmlProjection.ts` | Projection normalization for comparison |
| `validateMusicXmlArtifact.ts` | MusicXML structural + round-trip checks |
| `validateMidiArtifact.ts` | SMF structural + round-trip checks |
| `validatePdfArtifact.ts` | PDF structural + metadata checks |
| `validatePackageArtifact.ts` | MXL, manifest, checksum, path validation |
| `crossFormatConsistency.ts` | Shared semantics across formats from one snapshot |
| `validateExportArtifact.ts` | Format-dispatching validation orchestrator |
| `propertyTests.ts` | Bounded deterministic property checks |

## Validation pipeline

`ExportValidationReport` captures structural checks, semantic checks, optional
round-trip results, and diagnostics. Round-trip equivalence applies to the
supported exported subset only.

## Golden test policy

- Prefer semantic normalized fixtures over large binary snapshots
- Fixtures are small, documented, and free of timestamps/random bytes
- Regenerate only through explicit commands; do not mask regressions with broad snapshot updates

## Diagnostics

`EXPORT_VALIDATION_FORMAT_INVALID`, `EXPORT_ROUNDTRIP_PARSE_FAILED`,
`EXPORT_ROUNDTRIP_MEASURE_MISMATCH`, `EXPORT_ROUNDTRIP_NOTE_MISMATCH`,
`EXPORT_ROUNDTRIP_PITCH_MISMATCH`, `EXPORT_ROUNDTRIP_DURATION_MISMATCH`,
`EXPORT_ROUNDTRIP_RELATION_MISMATCH`, `EXPORT_CROSS_FORMAT_METADATA_MISMATCH`,
`EXPORT_CROSS_FORMAT_TIMELINE_MISMATCH`, `EXPORT_CAPABILITY_DOWNGRADE_REQUIRED`

## Gate

`src/lib/export/validation/__tests__/phase78ExportValidationGate.test.ts`

Regression: Phase 7.1–7.8 export segment gates.
