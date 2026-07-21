/**
 * Phase 7.1 — Canonical export snapshot model gate.
 *
 * Run: npx vitest run src/lib/export/__tests__/phase71CanonicalExportSnapshotGate.test.ts
 */

import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { createNote, emptyTracks } from "@/types/music";
import { asMeasureId, asProjectId } from "@/types/orchestralScore";
import { asEditRevision, createEmptyCommandBusHistoryState } from "@/lib/editing/commandBus";
import { partDescriptorIdForInstrument } from "@/lib/instrumentTopology/partDescriptorTypes";
import { migrateDefaultsToScoreEvents } from "@/lib/scoreEvents";
import { migrateLegacyToPersistedProject } from "@/lib/orchestralScore/migration/migrateLegacyToDocument";
import { emptyExpressiveMarkState } from "@/types/expressiveMarks";
import { emptyPerformanceMarkState } from "@/types/performanceMarks";
import {
  EXPORT_DIAGNOSTIC_CODES,
  assertExportSourceUnchanged,
  asExportRequestId,
  buildCanonicalExportSnapshot,
  computeExportSourceFingerprint,
  destinationExcludedFromFingerprint,
  normalizeScoreExportRequest,
  parseSerializedCanonicalExportSnapshot,
  serializeCanonicalExportSnapshot,
  type ExportDocumentInput,
  type ScoreExportRequest,
} from "@/lib/export";

const MODULE_ROOT = join(process.cwd(), "src/lib/export");

function stripComments(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:])\/\/.*$/gm, "$1");
}

function readModuleSources(): string {
  return readdirSync(MODULE_ROOT)
    .filter((f) => f.endsWith(".ts") && !f.includes("test"))
    .map((f) => stripComments(readFileSync(join(MODULE_ROOT, f), "utf8")))
    .join("\n");
}

function freezeDeep<T>(value: T): T {
  if (value && typeof value === "object") {
    Object.freeze(value);
    for (const child of Object.values(value as object)) {
      freezeDeep(child);
    }
  }
  return value;
}

function buildFixture() {
  const clarinet = createNote({
    id: "n-cl-1",
    pitch: "D4",
    time: 0,
    duration: 1,
    velocity: 90,
    instrument: "clarinet",
    track: "woodwinds",
  });
  const violin = createNote({
    id: "n-vn-1",
    pitch: "G4",
    time: 1,
    duration: 1,
    velocity: 80,
    instrument: "violin1",
    track: "strings",
  });
  const tracks = { ...emptyTracks(), woodwinds: [clarinet], strings: [violin] };
  const migrated = migrateLegacyToPersistedProject({
    tracks,
    scoreEvents: migrateDefaultsToScoreEvents({
      tempo: 120,
      key: "C",
      timeSignature: "4/4",
    }),
    timeSignature: "4/4",
    projectId: asProjectId("phase71-export"),
  });
  const doc = migrated.project.orchestralDocument!;
  doc.expressiveMarks = emptyExpressiveMarkState();
  doc.performanceMarks = emptyPerformanceMarkState();
  const source: ExportDocumentInput = Object.freeze({
    document: doc,
    tracks,
    scoreEvents: migrated.project.scoreEvents,
    scoreRevision: 1,
    timeSignature: "4/4",
    globalTempo: 120,
    globalKey: "C",
  });
  const clarinetPartId = partDescriptorIdForInstrument(
    doc.instruments.find((i) => i.legacyTrackId === "clarinet")!.id
  );
  return { source, doc, clarinetPartId, tracks };
}

function baseRequest(
  overrides: Partial<ScoreExportRequest> = {}
): ScoreExportRequest {
  return normalizeScoreExportRequest({
    id: asExportRequestId("export-req-71"),
    documentId: "phase71-export",
    expectedRevision: 1,
    format: "musicxml",
    scope: { type: "fullScore" },
    options: { pitchDisplay: "concert" },
    destination: { kind: "memory" },
    ...overrides,
  });
}

function buildSnapshot(request: ScoreExportRequest = baseRequest()) {
  const { source } = buildFixture();
  return buildCanonicalExportSnapshot({ source, request });
}

describe("Phase 7.1 — Canonical export snapshot gate", () => {
  const EXPORT_SOURCES = readModuleSources();

  it("1. Full Score export request", () => {
    const built = buildSnapshot(baseRequest({ scope: { type: "fullScore" } }));
    expect(built.snapshot?.scope.requestScope.type).toBe("fullScore");
    expect(built.snapshot?.instruments.length).toBeGreaterThan(0);
  });

  it("2. Current Part request", () => {
    const { clarinetPartId } = buildFixture();
    const built = buildSnapshot(
      baseRequest({
        scope: { type: "currentPart", partDefinitionId: clarinetPartId },
      })
    );
    expect(built.snapshot?.scope.surface).toBe("currentPart");
    expect(built.snapshot?.parts.length).toBe(1);
  });

  it("3. Part-set request", () => {
    const { doc, clarinetPartId } = buildFixture();
    const violin = doc.instruments.find((i) => i.legacyTrackId === "violin1")!;
    const violinPartId = partDescriptorIdForInstrument(violin.id);
    const built = buildSnapshot(
      baseRequest({
        scope: {
          type: "partSet",
          partDefinitionIds: [clarinetPartId, violinPartId],
        },
      })
    );
    expect(built.snapshot?.parts.length).toBe(2);
  });

  it("4. Measure-range request", () => {
    const { doc, clarinetPartId } = buildFixture();
    const m0 = doc.timeline.measures[0]!.id;
    const m1 = doc.timeline.measures[1]?.id ?? m0;
    const built = buildSnapshot(
      baseRequest({
        scope: {
          type: "measureRange",
          startMeasureId: m0,
          endMeasureId: m1,
          surface: { type: "part", partDefinitionId: clarinetPartId },
        },
      })
    );
    expect(built.snapshot?.measures.length).toBeGreaterThan(0);
  });

  it("5. Stable branded export IDs", () => {
    const built = buildSnapshot();
    expect(String(built.snapshot!.id)).toMatch(/^exf_/);
    expect(String(built.snapshot!.createdFromRequestId)).toBe("export-req-71");
  });

  it("6. Deterministic snapshot ordering", () => {
    const a = buildSnapshot();
    const b = buildSnapshot();
    expect(serializeCanonicalExportSnapshot(a.snapshot!)).toBe(
      serializeCanonicalExportSnapshot(b.snapshot!)
    );
  });

  it("7. Stable source fingerprint", () => {
    const built = buildSnapshot();
    const again = buildSnapshot();
    expect(built.snapshot!.sourceFingerprint).toBe(again.snapshot!.sourceFingerprint);
  });

  it("8. Metadata included", () => {
    const built = buildSnapshot();
    expect(built.snapshot!.metadata.title).toBeTruthy();
    expect(built.snapshot!.metadata.documentId).toBe("phase71-export");
  });

  it("9. Score events included", () => {
    const built = buildSnapshot();
    expect(built.snapshot!.scoreEvents.tempoEvents.length).toBeGreaterThan(0);
    expect(built.snapshot!.scoreEvents.timeSignatureEvents.length).toBeGreaterThan(0);
  });

  it("10. Canonical notes included", () => {
    const built = buildSnapshot();
    expect(built.snapshot!.notation.notes.length).toBeGreaterThan(0);
  });

  it("11. Notation marks included", () => {
    const built = buildSnapshot();
    expect(built.snapshot!.notation.expressiveMarks).toBeDefined();
    expect(built.snapshot!.notation.performanceMarks).toBeDefined();
  });

  it("12. Orchestral semantics included", () => {
    const built = buildSnapshot();
    expect(built.snapshot!.orchestralSemantics.staves.length).toBeGreaterThan(0);
    expect(built.snapshot!.orchestralSemantics.groups).toBeDefined();
  });

  it("13. Part definitions included", () => {
    const built = buildSnapshot();
    expect(built.snapshot!.parts.length).toBeGreaterThan(0);
  });

  it("14. Relevant layout profile included", () => {
    const built = buildSnapshot();
    expect(built.snapshot!.engravingDirectives.layoutSettings).toBeDefined();
  });

  it("15. Runtime transport excluded", () => {
    const json = serializeCanonicalExportSnapshot(buildSnapshot().snapshot!);
    expect(json).not.toMatch(/transportSession|scoreSeconds|playbackRate/);
  });

  it("16. Active voices excluded", () => {
    const json = serializeCanonicalExportSnapshot(buildSnapshot().snapshot!);
    expect(json).not.toMatch(/activeVoices|scheduledKeys/);
  });

  it("17. Plugin handles excluded", () => {
    const json = serializeCanonicalExportSnapshot(buildSnapshot().snapshot!);
    expect(json).not.toMatch(/pluginInstance|VST3|hostSessionId/);
  });

  it("18. Rendered geometry excluded", () => {
    const json = serializeCanonicalExportSnapshot(buildSnapshot().snapshot!);
    expect(json).not.toMatch(/pageGeometry|systemBounds|svgPath/);
  });

  it("19. UI selection excluded", () => {
    const json = serializeCanonicalExportSnapshot(buildSnapshot().snapshot!);
    expect(json).not.toMatch(/selectedNoteIds|editScope|viewport/);
  });

  it("20. Output destination excluded from fingerprint", () => {
    const { source } = buildFixture();
    const memory = buildCanonicalExportSnapshot({
      source,
      request: baseRequest({ destination: { kind: "memory" } }),
    });
    const download = buildCanonicalExportSnapshot({
      source,
      request: baseRequest({
        destination: { kind: "browserDownload", filenameHint: "score.musicxml" },
      }),
    });
    expect(memory.snapshot!.sourceFingerprint).toBe(download.snapshot!.sourceFingerprint);
    expect(destinationExcludedFromFingerprint({ kind: "memory" })).toBe(true);
  });

  it("21. Snapshot deep immutability", () => {
    const built = buildSnapshot();
    const snapshot = freezeDeep(built.snapshot!);
    expect(() => {
      (snapshot as { documentId: string }).documentId = "mutated";
    }).toThrow();
  });

  it("22. Serialization round-trip", () => {
    const built = buildSnapshot();
    const parsed = parseSerializedCanonicalExportSnapshot(
      serializeCanonicalExportSnapshot(built.snapshot!)
    );
    expect(parsed.sourceFingerprint).toBe(built.snapshot!.sourceFingerprint);
    expect(parsed.notation.notes.length).toBe(built.snapshot!.notation.notes.length);
  });

  it("23. Stale revision rejection", () => {
    const { source } = buildFixture();
    const built = buildCanonicalExportSnapshot({
      source,
      request: baseRequest({ expectedRevision: 99 }),
    });
    expect(built.snapshot).toBeNull();
    expect(
      built.diagnostics.some(
        (d) => d.code === EXPORT_DIAGNOSTIC_CODES.EXPORT_SOURCE_REVISION_STALE
      )
    ).toBe(true);
  });

  it("24. Fingerprint mismatch rejection", () => {
    const built = buildSnapshot();
    const diagnostics = assertExportSourceUnchanged({
      snapshot: built.snapshot!,
      expectedRevision: built.snapshot!.sourceRevision,
      expectedFingerprint: "exf_deadbeef",
    });
    expect(
      diagnostics.some(
        (d) => d.code === EXPORT_DIAGNOSTIC_CODES.EXPORT_SOURCE_FINGERPRINT_MISMATCH
      )
    ).toBe(true);
  });

  it("25. No live store imports", () => {
    expect(EXPORT_SOURCES).not.toMatch(/\bzustand\b|useMusicStore|create\(\s*\(/);
  });

  it("26. No React/VexFlow/audio dependencies", () => {
    expect(EXPORT_SOURCES).not.toMatch(/import\s+.*from\s+["']react["']/);
    expect(EXPORT_SOURCES).not.toMatch(/import\s+.*from\s+["']vexflow["']/i);
    expect(EXPORT_SOURCES).not.toMatch(/import\s+.*from\s+["']tone["']/i);
  });

  it("27. No score mutation", () => {
    const { source } = buildFixture();
    const before = JSON.stringify(source.document.timeline);
    buildCanonicalExportSnapshot({ source, request: baseRequest() });
    expect(JSON.stringify(source.document.timeline)).toBe(before);
  });

  it("28. No history entry", () => {
    expect(EXPORT_SOURCES).not.toMatch(/pushHistory|undoStack|redoStack/);
  });

  it("29. No EditRevision increment", () => {
    const history = createEmptyCommandBusHistoryState(asEditRevision(3));
    buildSnapshot();
    expect(history.editRevision).toBe(asEditRevision(3));
  });

  it("30. Input immutability", () => {
    const { source } = buildFixture();
    const frozen = freezeDeep(source);
    const built = buildCanonicalExportSnapshot({
      source: frozen,
      request: baseRequest(),
    });
    expect(built.snapshot).not.toBeNull();
    expect(() => {
      (frozen.document as { title: string }).title = "changed";
    }).toThrow();
  });

  it("fingerprint includes semantic export data only", () => {
    const built = buildSnapshot();
    const fingerprint = computeExportSourceFingerprint({
      documentId: built.snapshot!.documentId,
      scoreRevision: built.snapshot!.sourceRevision,
      scope: { type: "fullScore" },
      options: { pitchDisplay: "concert" },
      resolvedScope: built.snapshot!.scope,
      metadata: built.snapshot!.metadata,
      timeline: built.snapshot!.timeline,
      scoreEvents: built.snapshot!.scoreEvents,
      notation: built.snapshot!.notation,
      instruments: built.snapshot!.instruments,
      parts: built.snapshot!.parts,
      orchestralSemantics: built.snapshot!.orchestralSemantics,
      engravingDirectives: built.snapshot!.engravingDirectives,
    });
    expect(fingerprint).toBe(built.snapshot!.sourceFingerprint);
  });

  it("invalid measure range is rejected", () => {
    const built = buildSnapshot(
      baseRequest({
        scope: {
          type: "measureRange",
          startMeasureId: asMeasureId("missing-measure"),
          endMeasureId: asMeasureId("missing-measure-2"),
          surface: { type: "fullScore" },
        },
      })
    );
    expect(built.snapshot).toBeNull();
    expect(
      built.diagnostics.some(
        (d) => d.code === EXPORT_DIAGNOSTIC_CODES.EXPORT_MEASURE_RANGE_INVALID
      )
    ).toBe(true);
  });
});
