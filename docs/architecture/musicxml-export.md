# Phase 7.2 — MusicXML Export

## Purpose

Phase 7.2 projects immutable `CanonicalExportSnapshot` values into semantic
`MusicXmlExportProjection` objects and serializes deterministic MusicXML **3.1**
`score-partwise` documents (uncompressed `.musicxml`).

Phase 7.2 deliberately excludes:

- MIDI / PDF export (Phase 7.3+)
- Compressed `.mxl` packaging (Phase 7.7)
- Network schema downloads during export or tests

## Data flow

```mermaid
flowchart LR
  SNAP[CanonicalExportSnapshot]
  REQ[ScoreExportRequest]
  PROJ[MusicXmlExportProjection]
  XML[UTF-8 MusicXML bytes]

  SNAP --> projectMusicXmlExport
  REQ --> projectMusicXmlExport
  projectMusicXmlExport --> PROJ
  PROJ --> serializeMusicXml
  serializeMusicXml --> XML
```

## Module layout

| Path | Role |
|------|------|
| `src/lib/export/musicxml/types.ts` | Semantic projection contracts |
| `src/lib/export/musicxml/projectMusicXmlExport.ts` | Snapshot → projection |
| `src/lib/export/musicxml/serializeMusicXml.ts` | Projection → XML |
| `src/lib/export/musicxml/duration.ts` | Rational divisions (LCM policy) |
| `src/lib/export/musicxml/pitch.ts` | Spelling + transposition |
| `src/lib/export/musicxml/percussion.ts` | Pitched / unpitched display |
| `src/lib/export/musicxml/xml/writer.ts` | Safe deterministic XML writer |
| `src/lib/export/musicxml/validateMusicXml*.ts` | Semantic + well-formed checks |

## Policy highlights

- **Part mapping:** one `score-part` per exported `PartDefinition`, stable `P1…Pn` IDs
- **Piano / harp:** multiple staves remain one part (`<staves>`)
- **Durations:** LCM divisions with `MAX_MUSICXML_DIVISIONS` guard; overflow diagnostics, no silent rounding
- **Pitch:** explicit spelling; written/concert via `ScoreExportOptions.pitchDisplay`
- **Derived rests:** emitted in projection/XML only; canonical tracks are never mutated
- **Validation:** well-formed XML check; schema validation emits deterministic info diagnostic when no local XSD is present

## Diagnostics

`MUSICXML_*` codes extend the Phase 7.1 export diagnostic set (see `src/lib/export/diagnostics.ts`).
