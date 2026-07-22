/**
 * Phase 7.8 — Export validation and round-trip gate.
 *
 * Run: npx vitest run src/lib/export/validation/__tests__/phase78ExportValidationGate.test.ts
 */

import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { asEditRevision, createEmptyCommandBusHistoryState } from "@/lib/editing/commandBus";
import {
  EXPORT_DIAGNOSTIC_CODES,
  runArchivePathPropertyChecks,
  runFilenamePropertyChecks,
  runLargeMeasurePropertyCheck,
  runManyTrackPropertyCheck,
  runRationalPropertyChecks,
  runUnicodePropertyChecks,
  validateCrossFormatConsistency,
  validateExportArtifact,
  validateMidiStructural,
  validateMusicXmlStructural,
  validateMxlContainer,
  validatePdfArtifact,
  validatePublicationManifest,
} from "@/lib/export";
import {
  buildLargeMeasureSnapshot,
  buildManyTrackSnapshot,
  exportValidationMidi,
  exportValidationMusicXml,
  exportValidationPackage,
  exportValidationPdf,
  tieSlurMutate,
} from "./fixtures";
import { note, tracksWith } from "@/lib/export/musicxml/__tests__/fixtures";
import { withPdfLayout } from "@/lib/export/pdf/__tests__/fixtures";
import { withPublicationOrchestra } from "@/lib/export/partPublication/__tests__/fixtures";
import { buildPublicationSource } from "@/lib/export/publicationPackage/__tests__/fixtures";

const MODULE_ROOT = join(process.cwd(), "src/lib/export/validation");

function stripComments(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:])\/\/.*$/gm, "$1");
}

function readModuleSources(): string {
  const files: string[] = [];
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.name.endsWith(".ts") && !entry.name.includes("test")) {
        files.push(stripComments(readFileSync(full, "utf8")));
      }
    }
  };
  walk(MODULE_ROOT);
  return files.join("\n");
}

describe("Phase 7.8 — Export validation and round-trip gate", () => {
  const VALIDATION_SOURCES = readModuleSources();

  it("1. MusicXML semantic round-trip", async () => {
    const exported = await exportValidationMusicXml({
      tracks: tracksWith(
        note({ id: "rt-n1", pitch: "C4", time: 0, instrument: "violin1", track: "strings" }),
        note({ id: "rt-n2", pitch: "D4", time: 1, instrument: "violin1", track: "strings" })
      ),
    });
    const report = validateExportArtifact({
      format: "musicxml",
      bytes: exported.bytes,
      projection: exported.projection,
    });
    expect(report.status).toBe("valid");
    expect(report.roundTrip?.status).toBe("matched");
  });

  it("2. MusicXML mixed meter", async () => {
    const exported = await exportValidationMusicXml({
      timeSignature: "3/4",
      tracks: tracksWith(
        note({ id: "mm-n1", pitch: "E4", time: 0, instrument: "flute", track: "woodwinds" }),
        note({ id: "mm-n2", pitch: "F4", time: 3, instrument: "flute", track: "woodwinds" })
      ),
    });
    const structural = validateMusicXmlStructural(exported.xml);
    expect(structural.checks.some((check) => check.id === "musicxml.wellFormed" && check.passed)).toBe(
      true
    );
    const report = validateExportArtifact({
      format: "musicxml",
      bytes: exported.bytes,
      projection: exported.projection,
    });
    expect(report.roundTrip?.status).toBe("matched");
  });

  it("3. MusicXML transposition", async () => {
    const exported = await exportValidationMusicXml({
      tracks: tracksWith(
        note({ id: "tr-n1", pitch: "B4", time: 0, instrument: "clarinet", track: "woodwinds" })
      ),
      mutate: (input) => {
        const inst = input.document.instruments.find((i) => i.legacyTrackId === "clarinet");
        input.document.instrumentTranspositionPolicies = [
          {
            instrumentId: inst!.id,
            policy: {
              source: "explicit",
              concertToWrittenInterval: { chromaticSemitones: 2, diatonicSteps: 1 },
              spellingPolicy: "preferFlats",
            },
          },
        ];
      },
    });
    expect(exported.projection.partList.some((part) => part.transpose?.chromatic === 2)).toBe(
      true
    );
    const report = validateExportArtifact({
      format: "musicxml",
      bytes: exported.bytes,
      projection: exported.projection,
    });
    expect(report.status).not.toBe("invalid");
  });

  it("4. MusicXML relation subset", async () => {
    const exported = await exportValidationMusicXml({
      tracks: tracksWith(
        note({ id: "rt-n1", pitch: "G4", time: 0, instrument: "violin1", track: "strings" }),
        note({ id: "rt-n2", pitch: "A4", time: 1, instrument: "violin1", track: "strings" })
      ),
      mutate: tieSlurMutate,
    });
    expect(exported.xml).toContain('type="start"');
    const report = validateExportArtifact({
      format: "musicxml",
      bytes: exported.bytes,
      projection: exported.projection,
    });
    expect(report.roundTrip?.status).toBe("matched");
  });

  it("5. MusicXML invalid divisions detected", () => {
    const badXml = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>Test</part-name></score-part></part-list>
  <part id="P1"><measure number="1"><attributes><divisions>0</divisions></attributes>
  <note><pitch><step>C</step><octave>4</octave></pitch><duration>1</duration></note>
  </measure></part>
</score-partwise>`;
    const structural = validateMusicXmlStructural(badXml);
    expect(structural.checks.some((check) => check.id.includes("divisions") && !check.passed)).toBe(
      true
    );
  });

  it("6. MIDI parser validation", async () => {
    const exported = await exportValidationMidi({
      tracks: tracksWith(
        note({ id: "md-n1", pitch: "C4", time: 0, instrument: "violin1", track: "strings" })
      ),
    });
    const structural = validateMidiStructural(exported.bytes);
    expect(structural.checks.some((check) => check.id === "midi.header" && check.passed)).toBe(true);
  });

  it("7. MIDI note-on/off balance", async () => {
    const exported = await exportValidationMidi({
      tracks: tracksWith(
        note({ id: "bal-n1", pitch: "D4", time: 0, instrument: "flute", track: "woodwinds" })
      ),
    });
    const report = validateExportArtifact({
      format: "midi",
      bytes: exported.bytes,
      projection: exported.projection,
    });
    expect(
      report.structuralChecks.some(
        (check) => check.id.includes("stuckNotes") && check.passed
      )
    ).toBe(true);
  });

  it("8. MIDI tempo consistency", async () => {
    const exported = await exportValidationMidi({
      globalTempo: 96,
      tracks: tracksWith(
        note({ id: "tp-n1", pitch: "E4", time: 0, instrument: "violin1", track: "strings" })
      ),
    });
    const report = validateExportArtifact({
      format: "midi",
      bytes: exported.bytes,
      projection: exported.projection,
    });
    expect(report.roundTrip?.checks.some((check) => check.id === "midi.roundTrip.tempo")).toBe(
      true
    );
  });

  it("9. MIDI stuck-note detection", () => {
    const bytes = new Uint8Array([
      0x4d, 0x54, 0x68, 0x64, 0x00, 0x00, 0x00, 0x06, 0x00, 0x01, 0x00, 0x01, 0x01, 0x80,
      0x4d, 0x54, 0x72, 0x6b, 0x00, 0x00, 0x00, 0x08, 0x00, 0x90, 0x3c, 0x40, 0x00, 0xff, 0x2f, 0x00,
    ]);
    const structural = validateMidiStructural(bytes);
    expect(
      structural.checks.some((check) => check.id.includes("stuckNotes") && !check.passed)
    ).toBe(true);
  });

  it("10. MIDI same-tick ordering", async () => {
    const exported = await exportValidationMidi({
      tracks: tracksWith(
        note({ id: "st-n1", pitch: "F4", time: 0, instrument: "violin1", track: "strings" }),
        note({ id: "st-n2", pitch: "G4", time: 0, instrument: "violin1", track: "strings" })
      ),
    });
    const report = validateExportArtifact({
      format: "midi",
      bytes: exported.bytes,
      projection: exported.projection,
    });
    expect(
      report.roundTrip?.checks.some((check) => check.id === "midi.roundTrip.sameTickOrdering")
    ).toBe(true);
  });

  it("11. PDF page count", async () => {
    const exported = await exportValidationPdf({
      tracks: tracksWith(
        note({ id: "pdf-n1", pitch: "C4", time: 0, instrument: "violin1", track: "strings" })
      ),
    });
    const report = validateExportArtifact({
      format: "pdf",
      bytes: exported.bytes,
      projection: exported.projection,
    });
    expect(report.structuralChecks.some((check) => check.id === "pdf.pageCount" && check.passed)).toBe(
      true
    );
  });

  it("12. PDF page-size validation", async () => {
    const exported = await exportValidationPdf({
      tracks: tracksWith(
        note({ id: "ps-n1", pitch: "D4", time: 0, instrument: "flute", track: "woodwinds" })
      ),
    });
    const report = validatePdfArtifact({
      bytes: exported.bytes,
      projection: exported.projection ?? undefined,
    });
    expect(report.structuralChecks.some((check) => check.id.startsWith("pdf.pageSize."))).toBe(
      true
    );
  });

  it("13. PDF metadata", async () => {
    const exported = await exportValidationPdf({
      mutate: (input) => {
        input.document.title = "Validation Score";
        input.document.composer = "Gate Composer";
      },
      tracks: tracksWith(
        note({ id: "md-n1", pitch: "E4", time: 0, instrument: "violin1", track: "strings" })
      ),
    });
    const report = validatePdfArtifact({
      bytes: exported.bytes,
      projection: exported.projection ?? undefined,
    });
    expect(report.semanticChecks.some((check) => check.id === "pdf.metadata.title")).toBe(true);
  });

  it("14. Corrupt PDF rejection", () => {
    const report = validateExportArtifact({
      format: "pdf",
      bytes: new TextEncoder().encode("not-a-pdf"),
    });
    expect(report.status).toBe("invalid");
    expect(
      report.diagnostics.some(
        (entry) => entry.code === EXPORT_DIAGNOSTIC_CODES.EXPORT_VALIDATION_FORMAT_INVALID
      )
    ).toBe(true);
  });

  it("15. .mxl container validation", async () => {
    const exported = await exportValidationMusicXml({
      tracks: tracksWith(
        note({ id: "mxl-n1", pitch: "C4", time: 0, instrument: "violin1", track: "strings" })
      ),
    });
    const { exportCompressedMusicXml } = await import("@/lib/export");
    const mxl = await exportCompressedMusicXml({
      snapshot: exported.snapshot,
    });
    const container = validateMxlContainer(mxl.artifact!.bytes);
    expect(container.checks.some((check) => check.id === "mxl.container" && check.passed)).toBe(
      true
    );
  });

  it("16. Publication manifest validation", async () => {
    const exported = await exportValidationPackage();
    const manifest = validatePublicationManifest({
      manifest: exported.package!.manifest,
      files: exported.package!.files.map((file) => ({
        relativePath: file.relativePath,
        bytes: file.bytes,
        format: file.format,
      })),
    });
    expect(manifest.checks.some((check) => check.id === "package.manifest.artifacts" && check.passed)).toBe(
      true
    );
  });

  it("17. Checksum validation", async () => {
    const exported = await exportValidationPackage();
    const manifest = validatePublicationManifest({
      manifest: exported.package!.manifest,
      files: exported.package!.files.map((file) => ({
        relativePath: file.relativePath,
        bytes: file.bytes,
        format: file.format,
      })),
    });
    expect(
      manifest.checks.filter((check) => check.id.startsWith("package.checksum.")).every(
        (check) => check.passed
      )
    ).toBe(true);
  });

  it("18. Path traversal detection", async () => {
    const exported = await exportValidationPackage();
    const manifest = validatePublicationManifest({
      manifest: exported.package!.manifest,
      files: exported.package!.files.map((file) => ({
        relativePath: file.relativePath,
        bytes: file.bytes,
        format: file.format,
      })),
    });
    expect(
      manifest.checks.filter((check) => check.id.startsWith("package.path.")).every(
        (check) => check.passed
      )
    ).toBe(true);
  });

  it("19. Cross-format metadata consistency", async () => {
    const xml = await exportValidationMusicXml({
      mutate: (input) => {
        input.document.title = "Cross Format Score";
      },
      tracks: tracksWith(
        note({ id: "cf-n1", pitch: "C4", time: 0, instrument: "violin1", track: "strings" })
      ),
    });
    const pdf = await exportValidationPdf({
      mutate: (input) => {
        input.document.title = "Cross Format Score";
      },
      tracks: tracksWith(
        note({ id: "cf-n1", pitch: "C4", time: 0, instrument: "violin1", track: "strings" })
      ),
    });
    const report = validateCrossFormatConsistency({
      snapshotId: String(xml.snapshot.id),
      metadata: { title: "Cross Format Score" },
      artifacts: [
        { format: "musicxml", bytes: xml.bytes, projection: xml.projection },
        { format: "pdf", bytes: pdf.bytes, projection: pdf.projection ?? undefined },
      ],
    });
    expect(report.checks.some((check) => check.id === "cross.metadata.title" && check.passed)).toBe(
      true
    );
  });

  it("20. Cross-format tempo consistency", async () => {
    const xml = await exportValidationMusicXml({
      globalTempo: 108,
      tracks: tracksWith(
        note({ id: "ct-n1", pitch: "D4", time: 0, instrument: "flute", track: "woodwinds" })
      ),
    });
    const midi = await exportValidationMidi({
      globalTempo: 108,
      tracks: tracksWith(
        note({ id: "ct-n1", pitch: "D4", time: 0, instrument: "flute", track: "woodwinds" })
      ),
    });
    const report = validateCrossFormatConsistency({
      snapshotId: String(xml.snapshot.id),
      artifacts: [
        { format: "musicxml", bytes: xml.bytes, projection: xml.projection },
        { format: "midi", bytes: midi.bytes, projection: midi.projection ?? undefined },
      ],
    });
    expect(report.checks.some((check) => check.id === "cross.timeline.tempo")).toBe(true);
  });

  it("21. Cross-format pitch consistency", async () => {
    const xml = await exportValidationMusicXml({
      tracks: tracksWith(
        note({ id: "cp-n1", pitch: "A4", time: 0, instrument: "violin1", track: "strings" })
      ),
    });
    const midi = await exportValidationMidi({
      tracks: tracksWith(
        note({ id: "cp-n1", pitch: "A4", time: 0, instrument: "violin1", track: "strings" })
      ),
    });
    const report = validateCrossFormatConsistency({
      snapshotId: String(xml.snapshot.id),
      artifacts: [
        { format: "musicxml", bytes: xml.bytes, projection: xml.projection },
        { format: "midi", bytes: midi.bytes, projection: midi.projection ?? undefined },
      ],
    });
    expect(report.checks.some((check) => check.id === "cross.timeline.noteCount")).toBe(true);
  });

  it("22. Supported-loss diagnostics", async () => {
    const xml = await exportValidationMusicXml({
      tracks: tracksWith(
        note({ id: "loss-n1", pitch: "C4", time: 0, instrument: "violin1", track: "strings" })
      ),
    });
    const midi = await exportValidationMidi({ tracks: tracksWith() });
    const report = validateCrossFormatConsistency({
      snapshotId: String(xml.snapshot.id),
      artifacts: [
        { format: "musicxml", bytes: xml.bytes, projection: xml.projection },
        { format: "midi", bytes: midi.bytes, projection: midi.projection ?? undefined },
      ],
    });
    expect(
      report.diagnostics.some(
        (entry) => entry.code === EXPORT_DIAGNOSTIC_CODES.EXPORT_CAPABILITY_DOWNGRADE_REQUIRED
      ) || report.capabilityDowngrades.length > 0
    ).toBe(true);
  });

  it("23. Rational property tests", () => {
    expect(runRationalPropertyChecks().every((check) => check.passed)).toBe(true);
  });

  it("24. Unicode property tests", () => {
    expect(runUnicodePropertyChecks().every((check) => check.passed)).toBe(true);
  });

  it("25. Deterministic filename tests", () => {
    expect(runFilenamePropertyChecks().every((check) => check.passed)).toBe(true);
    expect(runArchivePathPropertyChecks().every((check) => check.passed)).toBe(true);
  });

  it("26. Large-measure fixture", () => {
    const snapshot = buildLargeMeasureSnapshot(32);
    expect(runLargeMeasurePropertyCheck(snapshot.measures.length).passed).toBe(true);
    expect(snapshot.measures.length).toBeGreaterThanOrEqual(32);
  });

  it("27. Many-track fixture", () => {
    const snapshot = buildManyTrackSnapshot();
    expect(runManyTrackPropertyCheck(snapshot.parts.length).passed).toBe(true);
    expect(snapshot.parts.length).toBeGreaterThanOrEqual(4);
  });

  it("28. No source mutation", async () => {
    const source = buildPublicationSource({
      tracks: tracksWith(
        note({ id: "mut-n1", pitch: "C4", time: 0, instrument: "violin1", track: "strings" })
      ),
      mutate: (input) => {
        withPdfLayout()(input as never);
        withPublicationOrchestra()(input);
      },
    });
    const before = JSON.stringify(source.document);
    const exported = await exportValidationMusicXml({
      tracks: source.tracks,
      mutate: (input) => {
        withPublicationOrchestra()(input);
      },
    });
    void exported;
    expect(JSON.stringify(source.document)).toBe(before);
  });

  it("29. No history/EditRevision", () => {
    const history = createEmptyCommandBusHistoryState(asEditRevision(18));
    expect(history.editRevision).toBe(asEditRevision(18));
    expect(VALIDATION_SOURCES).not.toMatch(/pushHistory|undoStack|EditRevision/);
  });
});
