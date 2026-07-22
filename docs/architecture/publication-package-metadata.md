# Publication Metadata and Export Packaging (Phase 7.7)

Deterministic metadata projection and portable packaging for MusicXML,
compressed MusicXML (`.mxl`), MIDI, full-score PDF, extracted-part PDFs,
publication bundles, and export manifests.

## Module

`src/lib/export/publicationPackage/`

| Area | Responsibility |
| --- | --- |
| `normalizePublicationMetadata.ts` | Snapshot + override normalization (no canonical mutation) |
| `projectCredits.ts` | MusicXML, PDF, and MIDI credit projection |
| `applyPublicationCredits.ts` | Immutable projection credit application |
| `pathSafety.ts` | Relative path validation and duplicate rejection |
| `checksum.ts` | SHA-256 checksum adapter |
| `deterministicArchive.ts` | Reproducible ZIP writer (store method, fixed timestamps) |
| `buildMxlContainer.ts` | Compressed MusicXML container |
| `buildManifest.ts` | Package manifest and checksum index |
| `assemblePublicationBundle.ts` | Bundle validation and archive assembly |
| `exportCompressedMusicXml.ts` | `.mxl` export orchestrator |
| `exportPublicationPackage.ts` | Publication `.zip` bundle orchestrator |
| `publicationFileWriter.ts` | Memory / browser / test write boundary |

## Metadata model

`PublicationMetadata` is sourced from canonical score metadata with optional
export-only overrides. Overrides never mutate the canonical score document.

## Supported packages

1. **Compressed MusicXML (`.mxl`)** — `score.xml` + `META-INF/container.xml`
2. **Publication bundle (`.zip`)** — full score PDF, selected part PDFs,
   optional MusicXML/MIDI, `manifest.json`, optional preflight report

Plugins, sample libraries, and fonts are not packaged unless an explicit
licensing-approved asset policy exists.

## Deterministic archive policy

- Stable file and manifest ordering
- Normalized relative paths (NFC, forward slashes)
- Fixed ZIP timestamps (1980-01-01) for reproducibility
- SHA-256 checksums over final artifact bytes
- Optional `reproducibleTimestamp` in manifest (not wall-clock by default)

## Diagnostics

`PUBLICATION_METADATA_INVALID`, `PUBLICATION_REQUIRED_CREDIT_MISSING`,
`PUBLICATION_FILENAME_INVALID`, `PUBLICATION_PATH_TRAVERSAL_BLOCKED`,
`PUBLICATION_DUPLICATE_PATH`, `PUBLICATION_EXTENSION_MISMATCH`,
`PUBLICATION_ARCHIVE_FAILED`, `PUBLICATION_CHECKSUM_FAILED`,
`PUBLICATION_ASSET_LICENSE_UNRESOLVED`, `PUBLICATION_MANIFEST_INVALID`

## Gate

`src/lib/export/publicationPackage/__tests__/phase77PublicationPackageGate.test.ts`

Regression: Phase 7.1–7.7 export segment gates.
