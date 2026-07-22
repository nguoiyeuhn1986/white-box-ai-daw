/**
 * Phase 7.7 — Publication metadata and packaging gate.
 *
 * Run: npx vitest run src/lib/export/publicationPackage/__tests__/phase77PublicationPackageGate.test.ts
 */

import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { asEditRevision, createEmptyCommandBusHistoryState } from "@/lib/editing/commandBus";
import {
  EXPORT_DIAGNOSTIC_CODES,
  buildDeterministicZipArchive,
  computeArtifactChecksum,
  exportCompressedMusicXml,
  isValidZipArchive,
  normalizePackageRelativePath,
  readZipEntryNames,
  rejectDuplicatePackagePaths,
  validatePackagePath,
  verifyArtifactChecksum,
} from "@/lib/export";
import {
  basePackageRequest,
  buildPackageSnapshot,
  buildPackageSnapshotFromSource,
  buildPublicationSource,
  exportPackage,
  metadataOverrides,
  midiMetaEvents,
  musicXmlWithCredits,
  normalizedMetadata,
  parsePdf,
  parseStandardMidi,
  partIds,
  pdfCredits,
} from "./fixtures";
import { note, tracksWith } from "@/lib/export/musicxml/__tests__/fixtures";
import { withPdfLayout } from "@/lib/export/pdf/__tests__/fixtures";
import { withPublicationOrchestra } from "@/lib/export/partPublication/__tests__/fixtures";

const MODULE_ROOT = join(process.cwd(), "src/lib/export/publicationPackage");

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

describe("Phase 7.7 — Publication metadata and packaging gate", () => {
  const PACKAGE_SOURCES = readModuleSources();

  it("1. Metadata normalization", () => {
    const result = normalizedMetadata(
      metadataOverrides({
        title: "  Gate Symphony  ",
        subtitle: "First Movement",
        movementTitle: "Allegro",
        movementNumber: "I",
      })
    );
    expect(result.metadata.title).toBe("Gate Symphony");
    expect(result.metadata.subtitle).toBe("First Movement");
    expect(result.metadata.movementTitle).toBe("Allegro");
    expect(result.metadata.movementNumber).toBe("I");
  });

  it("2. Composer credit", () => {
    const result = normalizedMetadata(
      metadataOverrides({ composer: "Ada Composer" })
    );
    expect(result.metadata.composer).toBe("Ada Composer");
    const credits = musicXmlWithCredits(metadataOverrides({ composer: "Ada Composer" }));
    expect(credits.xml).toContain('type="composer"');
    expect(credits.xml).toContain("Ada Composer");
  });

  it("3. Arranger/orchestrator credits", () => {
    const credits = musicXmlWithCredits(
      metadataOverrides({
        arranger: "Ben Arranger",
        orchestrator: "Carl Orchestrator",
      })
    );
    expect(credits.xml).toContain('type="arranger"');
    expect(credits.xml).toContain("Ben Arranger");
    const orchestrated = musicXmlWithCredits(
      metadataOverrides({ orchestrator: "Carl Orchestrator" })
    );
    expect(orchestrated.xml).toContain("Carl Orchestrator");
  });

  it("4. Copyright", () => {
    const credits = musicXmlWithCredits(
      metadataOverrides({ copyright: "© 2026 Test Publisher" })
    );
    expect(credits.xml).toContain("<rights>");
    expect(credits.xml).toContain("© 2026 Test Publisher");
    expect(pdfCredits(metadataOverrides({ copyright: "© 2026 Test Publisher" })).copyright).toBe(
      "© 2026 Test Publisher"
    );
  });

  it("5. Unicode title", () => {
    const title = "Symphonie française";
    const result = normalizedMetadata(metadataOverrides({ title }));
    expect(result.metadata.title).toBe(title);
    const credits = musicXmlWithCredits(metadataOverrides({ title }));
    expect(credits.xml).toContain(title);
  });

  it("6. MusicXML identification", () => {
    const credits = musicXmlWithCredits(
      metadataOverrides({
        title: "Gate Suite",
        composer: "Dana Composer",
        lyricist: "Eve Lyricist",
      })
    );
    expect(credits.xml).toContain("<identification>");
    expect(credits.xml).toContain("Gate Suite");
    expect(credits.xml).toContain('type="lyricist"');
    expect(credits.xml).toContain("<encoding>");
    expect(credits.xml).toContain("white-box-ai-daw");
  });

  it("7. PDF metadata", async () => {
    const exported = await exportPackage({
      request: {
        includeFullScorePdf: true,
        partDefinitionIds: [],
        metadataOverrides: metadataOverrides({
          title: "PDF Gate Score",
          composer: "Finn Composer",
          copyright: "All rights reserved",
          subtitle: "Movement I",
        }),
      },
    });
    const pdf = exported.package?.files.find((file) => file.format === "pdf");
    expect(pdf).toBeDefined();
    const parsed = parsePdf(pdf!.bytes);
    expect(parsed.title).toContain("PDF Gate Score");
    expect(parsed.title ?? parsed.raw).toMatch(/Finn Composer|PDF Gate Score/);
  });

  it("8. MIDI text metadata", () => {
    const events = midiMetaEvents(
      metadataOverrides({
        title: "MIDI Gate Score",
        copyright: "MIDI Copyright",
      })
    );
    expect(events.some((event) => event.kind === "trackName")).toBe(true);
    expect(events.some((event) => event.kind === "copyright")).toBe(true);
  });

  it("9. Valid .mxl container", async () => {
    const snapshot = buildPackageSnapshot({
      tracks: tracksWith(
        note({ id: "mxl-n1", pitch: "C4", time: 0, instrument: "violin1", track: "strings" })
      ),
      mutate: withPdfLayout(),
    });
    const result = await exportCompressedMusicXml({
      snapshot,
      metadataOverrides: metadataOverrides({
        title: "MXL Gate Score",
        composer: "Gina Composer",
      }),
    });
    expect(result.artifact).toBeDefined();
    expect(isValidZipArchive(result.artifact!.bytes)).toBe(true);
    const names = readZipEntryNames(result.artifact!.bytes);
    expect(names).toContain("META-INF/container.xml");
    expect(names).toContain("score.xml");
  });

  it("10. Full publication bundle", async () => {
    const exported = await exportPackage({
      request: {
        includeFullScorePdf: true,
        includeMusicXml: true,
        includeMidi: true,
        partDefinitionIds: [],
      },
    });
    expect(exported.package).toBeDefined();
    expect(exported.archive).toBeDefined();
    expect(isValidZipArchive(exported.archive!.bytes)).toBe(true);
    expect(exported.package!.manifest.generatedArtifacts.length).toBeGreaterThan(0);
    expect(
      exported.package!.files.some((file) => file.relativePath === "manifest.json")
    ).toBe(true);
  });

  it("11. Full Score plus parts", async () => {
    const tracks = tracksWith(
      note({ id: "p11-v1", pitch: "C4", time: 0, instrument: "violin1", track: "strings" }),
      note({ id: "p11-f1", pitch: "D5", time: 0, instrument: "flute", track: "woodwinds" })
    );
    const source = buildPublicationSource({
      tracks,
      mutate: (input) => {
        withPdfLayout()(input as never);
        withPublicationOrchestra()(input);
      },
    });
    const snapshot = buildPackageSnapshotFromSource(source);
    const ids = partIds(snapshot, "violin1", "flute");
    const exported = await exportPackage({
      snapshot,
      tracks,
      request: {
        exportSnapshotId: snapshot.id,
        includeFullScorePdf: true,
        partDefinitionIds: ids,
      },
    });
    const pdfPaths = exported.package!.files
      .filter((file) => file.format === "pdf")
      .map((file) => file.relativePath);
    expect(pdfPaths.some((path) => path.startsWith("scores/"))).toBe(true);
    expect(pdfPaths.filter((path) => path.startsWith("parts/")).length).toBe(2);
  });

  it("12. Optional MIDI inclusion", async () => {
    const withMidi = await exportPackage({
      request: { includeMidi: true, includeFullScorePdf: false, partDefinitionIds: [] },
    });
    const withoutMidi = await exportPackage({
      request: { includeMidi: false, includeFullScorePdf: false, partDefinitionIds: [] },
    });
    expect(withMidi.package!.files.some((file) => file.format === "midi")).toBe(true);
    expect(withoutMidi.package!.files.some((file) => file.format === "midi")).toBe(false);
  });

  it("13. Optional MusicXML inclusion", async () => {
    const withXml = await exportPackage({
      request: { includeMusicXml: true, includeFullScorePdf: false, partDefinitionIds: [] },
    });
    const withoutXml = await exportPackage({
      request: { includeMusicXml: false, includeFullScorePdf: false, partDefinitionIds: [] },
    });
    expect(withXml.package!.files.some((file) => file.format === "musicxml")).toBe(true);
    expect(withoutXml.package!.files.some((file) => file.format === "musicxml")).toBe(false);
  });

  it("14. Stable file ordering", async () => {
    const tracks = tracksWith(
      note({ id: "ord-n1", pitch: "C4", time: 0, instrument: "violin1", track: "strings" })
    );
    const source = buildPublicationSource({
      tracks,
      mutate: (input) => {
        withPdfLayout()(input as never);
        withPublicationOrchestra()(input);
      },
    });
    const snapshot = buildPackageSnapshotFromSource(source);
    const request = {
      exportSnapshotId: snapshot.id,
      includeFullScorePdf: true,
      includeMusicXml: true,
      includeMidi: true,
      partDefinitionIds: partIds(snapshot, "violin1"),
    };
    const first = await exportPackage({ snapshot, tracks, request });
    const second = await exportPackage({ snapshot, tracks, request });
    const firstPaths = first.package!.files.map((file) => file.relativePath);
    const secondPaths = second.package!.files.map((file) => file.relativePath);
    expect(firstPaths).toEqual(secondPaths);
    expect(firstPaths).toEqual([...firstPaths].sort());
  });

  it("15. Stable manifest ordering", async () => {
    const tracks = tracksWith(
      note({ id: "man-n1", pitch: "C4", time: 0, instrument: "violin1", track: "strings" })
    );
    const source = buildPublicationSource({
      tracks,
      mutate: (input) => {
        withPdfLayout()(input as never);
        withPublicationOrchestra()(input);
      },
    });
    const snapshot = buildPackageSnapshotFromSource(source);
    const exported = await exportPackage({
      snapshot,
      tracks,
      request: {
        exportSnapshotId: snapshot.id,
        includeFullScorePdf: true,
        includeMusicXml: true,
        partDefinitionIds: partIds(snapshot, "violin1"),
      },
    });
    const artifactPaths = exported.package!.manifest.generatedArtifacts.map(
      (artifact) => artifact.relativePath
    );
    const checksumPaths = exported.package!.manifest.checksums.map(
      (entry) => entry.path
    );
    expect(artifactPaths).toEqual([...artifactPaths].sort());
    expect(checksumPaths).toEqual([...checksumPaths].sort());
  });

  it("16. Deterministic package bytes where backend permits", async () => {
    const request = {
      includeFullScorePdf: true,
      includeMusicXml: true,
      partDefinitionIds: [],
      packageOptions: { reproducibleTimestamp: "2026-01-01T00:00:00.000Z" },
    };
    const first = await exportPackage({ request });
    const second = await exportPackage({ request });
    expect(first.archive!.bytes).toEqual(second.archive!.bytes);
  });

  it("17. Checksums", async () => {
    const exported = await exportPackage({
      request: { includeFullScorePdf: true, partDefinitionIds: [] },
    });
    for (const file of exported.package!.files) {
      expect(verifyArtifactChecksum({ entry: file.checksum, bytes: file.bytes })).toEqual([]);
      expect(file.checksum.digest).toBe(
        computeArtifactChecksum({
          relativePath: file.relativePath,
          bytes: file.bytes,
        }).digest
      );
    }
  });

  it("18. Relative paths", () => {
    const validated = validatePackagePath({
      relativePath: "scores/full-score.pdf",
      format: "pdf",
    });
    expect(validated.path?.relativePath).toBe("scores/full-score.pdf");
    expect(validated.diagnostics).toEqual([]);
  });

  it("19. Path traversal rejection", () => {
    const validated = validatePackagePath({
      relativePath: "../escape.pdf",
      format: "pdf",
    });
    expect(validated.path).toBeNull();
    expect(
      validated.diagnostics.some(
        (entry) => entry.code === EXPORT_DIAGNOSTIC_CODES.PUBLICATION_PATH_TRAVERSAL_BLOCKED
      )
    ).toBe(true);
  });

  it("20. Absolute path rejection", () => {
    const validated = validatePackagePath({
      relativePath: "C:/secrets/score.pdf",
      format: "pdf",
    });
    expect(validated.path).toBeNull();
    expect(
      validated.diagnostics.some(
        (entry) => entry.code === EXPORT_DIAGNOSTIC_CODES.PUBLICATION_PATH_TRAVERSAL_BLOCKED
      )
    ).toBe(true);
  });

  it("21. Reserved-name rejection", () => {
    const validated = validatePackagePath({
      relativePath: "parts/con.pdf",
      format: "pdf",
    });
    expect(validated.path).toBeNull();
    expect(
      validated.diagnostics.some(
        (entry) => entry.code === EXPORT_DIAGNOSTIC_CODES.PUBLICATION_FILENAME_INVALID
      )
    ).toBe(true);
  });

  it("22. Duplicate path rejection", () => {
    const diagnostics = rejectDuplicatePackagePaths({
      paths: ["scores/a.pdf", "scores/a.pdf"],
    });
    expect(
      diagnostics.some(
        (entry) => entry.code === EXPORT_DIAGNOSTIC_CODES.PUBLICATION_DUPLICATE_PATH
      )
    ).toBe(true);
  });

  it("23. Extension mismatch", () => {
    const validated = validatePackagePath({
      relativePath: "scores/score.txt",
      format: "pdf",
    });
    expect(validated.path).toBeNull();
    expect(
      validated.diagnostics.some(
        (entry) => entry.code === EXPORT_DIAGNOSTIC_CODES.PUBLICATION_EXTENSION_MISMATCH
      )
    ).toBe(true);
  });

  it("24. No plugin/sample content packaging", () => {
    expect(PACKAGE_SOURCES).not.toMatch(/pluginHost|sampleLibrary|vst3|\.sfz|\.nki/);
    expect(PACKAGE_SOURCES).not.toMatch(/sampleData|soundfont|\.wav|\.aiff/);
  });

  it("25. No local machine path leakage", async () => {
    const exported = await exportPackage({
      request: {
        includeFullScorePdf: true,
        includeMusicXml: true,
        metadataOverrides: metadataOverrides({
          title: "C:\\Users\\Secret\\score",
          composer: "/home/tester",
        }),
      },
    });
    const manifestText = new TextDecoder().decode(
      exported.package!.files.find((file) => file.relativePath === "manifest.json")!.bytes
    );
    expect(manifestText).not.toContain("C:\\Users");
    expect(manifestText).not.toContain("/home/tester");
    expect(exported.package!.manifest.workMetadata.title).not.toContain("C:\\Users");
  });

  it("26. No score mutation", async () => {
    const source = buildPublicationSource({
      tracks: tracksWith(
        note({ id: "mut-n1", pitch: "D4", time: 0, instrument: "flute", track: "woodwinds" })
      ),
      mutate: (input) => {
        withPdfLayout()(input as never);
        input.document.title = "Before Export";
      },
    });
    const before = JSON.stringify(source.document);
    const snapshot = buildPackageSnapshotFromSource(source);
    await exportPackage({
      snapshot,
      request: basePackageRequest({
        exportSnapshotId: snapshot.id,
        metadataOverrides: metadataOverrides({ title: "Override Only" }),
      }),
    });
    expect(JSON.stringify(source.document)).toBe(before);
    expect(source.document.title).toBe("Before Export");
  });

  it("27. No history/EditRevision", () => {
    const history = createEmptyCommandBusHistoryState(asEditRevision(15));
    expect(history.editRevision).toBe(asEditRevision(15));
    expect(PACKAGE_SOURCES).not.toMatch(/pushHistory|undoStack|EditRevision/);
  });
});
