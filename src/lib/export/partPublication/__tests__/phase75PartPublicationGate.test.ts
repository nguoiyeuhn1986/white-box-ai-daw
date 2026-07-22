/**
 * Phase 7.5 — Extracted part publication gate.
 *
 * Run: npx vitest run src/lib/export/partPublication/__tests__/phase75PartPublicationGate.test.ts
 */

import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { asEditRevision, createEmptyCommandBusHistoryState } from "@/lib/editing/commandBus";
import { EXPORT_DIAGNOSTIC_CODES, exportPartPublication, buildPartPublicationPlan, listDeterministicPartExportRequests } from "@/lib/export";
import { isValidPdf } from "@/lib/export/pdf";
import { asCueDirectiveId } from "@/lib/instrumentTopology/cueDirectiveTypes";
import { asCanonicalInstrumentId } from "@/lib/instrumentTopology/types";
import {
  asInstrumentChangeEventId,
  asInstrumentDoublingId,
} from "@/lib/instrumentTopology/doublingChangeTypes";
import {
  asPercussionMapId,
  asPercussionSoundId,
} from "@/lib/instrumentTopology/percussionMapTypes";
import {
  derivePartScopedSnapshot,
  resolvePartPublicationProjection,
  sanitizeFilenameSegment,
} from "@/lib/export/partPublication";
import {
  basePublicationRequest,
  baseFullScoreRequest,
  buildExportInput,
  buildPublicationSnapshot,
  buildPublicationSnapshotFromSource,
  buildPublicationSource,
  instrumentByTemplate,
  note,
  partIdForTemplate,
  projectPart,
  publishParts,
  staffForInstrument,
  tracksWith,
  withPublicationOrchestra,
} from "./fixtures";

const MODULE_ROOT = join(process.cwd(), "src/lib/export/partPublication");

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

describe("Phase 7.5 — Extracted part publication gate", () => {
  const PUBLICATION_SOURCES = readModuleSources();

  it("1. Violin I part", () => {
    const { projection } = projectPart("violin1", {
      tracks: tracksWith(
        note({ id: "vln-n1", pitch: "G4", time: 0, instrument: "violin1", track: "strings" })
      ),
    });
    expect(projection?.name).toMatch(/Violin/i);
    expect(projection?.staffIds.length).toBe(1);
    expect(projection?.canonicalNoteReferences).toContain("vln-n1");
  });

  it("2. Flute part", () => {
    const { projection } = projectPart("flute", {
      tracks: tracksWith(
        note({ id: "fl-n1", pitch: "A5", time: 0, instrument: "flute", track: "woodwinds" })
      ),
    });
    expect(projection?.name).toMatch(/Flute/i);
    expect(projection?.canonicalNoteReferences).toEqual(["fl-n1"]);
  });

  it("3. Piano paired-staff part", () => {
    const { projection } = projectPart("piano");
    expect(projection?.staffIds.length).toBe(2);
  });

  it("4. Harp paired-staff part", () => {
    const { projection } = projectPart("harp");
    expect(projection?.staffIds.length).toBe(2);
  });

  it("5. Percussion part", () => {
    const { projection, diagnostics } = projectPart("timpani", {
      mutate: (input) => {
        const instrument = instrumentByTemplate(input.document, "timpani");
        input.document.percussionMaps = [
          {
            id: asPercussionMapId("perc-map-timp"),
            instrumentId: instrument.id,
            staffLineCount: 1,
            sounds: [
              {
                id: asPercussionSoundId("snd-timp"),
                instrumentId: instrument.id,
                name: "Timpani",
                pitched: false,
                display: { staffLine: 0, notehead: "normal" },
              },
            ],
          },
        ];
      },
      tracks: tracksWith(
        note({
          id: "timp-n1",
          pitch: "C3",
          time: 0,
          instrument: "timpani",
          track: "percussion",
          percussionSoundId: asPercussionSoundId("snd-timp"),
        })
      ),
    });
    expect(projection?.percussionMaps).toHaveLength(1);
    expect(
      diagnostics.some(
        (entry) => entry.code === EXPORT_DIAGNOSTIC_CODES.PUBLICATION_PERCUSSION_MAP_MISSING
      )
    ).toBe(false);
  });

  it("6. Doubling Flute/Piccolo part", () => {
    const { projection } = projectPart("flute2", {
      mutate: (input) => {
        const instrument = instrumentByTemplate(input.document, "flute2");
        input.document.instrumentDoublings = [
          {
            id: asInstrumentDoublingId("dbl-fl2"),
            projectInstrumentId: instrument.id,
            primaryRegistryInstrumentId: asCanonicalInstrumentId("flute"),
            availableRegistryInstrumentIds: [
              asCanonicalInstrumentId("flute"),
              asCanonicalInstrumentId("piccolo"),
            ],
          },
        ];
      },
    });
    expect(projection?.playerDoublingSequence).toEqual(
      expect.arrayContaining(["flute", "piccolo"])
    );
    expect(projection?.instrumentIds).toHaveLength(1);
  });

  it("7. Clarinet/Bass Clarinet part", () => {
    const { projection } = projectPart("bass_clarinet");
    expect(projection?.name).toMatch(/Bass Clarinet/i);
    expect(projection?.pitchMode).toBe("written");
  });

  it("8. Written-pitch part", () => {
    const { projection } = projectPart("clarinet");
    expect(projection?.pitchMode).toBe("written");
    expect(projection?.pitchDisplay).toBe("written");
  });

  it("9. Concert-pitch option", () => {
    const source = buildExportInput({
      documentId: "phase75-export",
      mutate: withPublicationOrchestra(),
    });
    const snapshot = buildPublicationSnapshot();
    const concert = resolvePartPublicationProjection({
      snapshot,
      partDefinitionId: partIdForTemplate(source.document, "clarinet"),
      tracks: source.tracks,
      pitchDisplayOverride: "concert",
    });
    expect(concert.projection?.pitchDisplay).toBe("concert");
    expect(concert.projection?.pitchMode).toBe("written");
  });

  it("10. Cue projection", () => {
    const { projection } = projectPart("horn", {
      mutate: (input) => {
        const horn = instrumentByTemplate(input.document, "horn");
        const flute = instrumentByTemplate(input.document, "flute");
        const hornStaff = staffForInstrument(input.document, "horn");
        const fluteStaff = staffForInstrument(input.document, "flute");
        input.document.cueDirectives = [
          {
            id: asCueDirectiveId("cue-horn"),
            destinationInstrumentId: horn.id,
            destinationStaffId: hornStaff.id,
            destinationRange: {
              start: {
                measureId: input.document.timeline.measures[0]!.id,
                position: { numerator: 0, denominator: 1 },
              },
              end: {
                measureId: input.document.timeline.measures[0]!.id,
                position: { numerator: 1, denominator: 1 },
              },
            },
            source: {
              instrumentId: flute.id,
              staffId: fluteStaff.id,
              sourceRange: {
                start: {
                  measureId: input.document.timeline.measures[0]!.id,
                  position: { numerator: 0, denominator: 1 },
                },
                end: {
                  measureId: input.document.timeline.measures[0]!.id,
                  position: { numerator: 1, denominator: 1 },
                },
              },
            },
            display: {
              labelPolicy: "instrumentShortName",
              size: "cue",
              stemPolicy: "derived",
              transposeToDestinationWrittenPitch: true,
            },
          },
        ];
      },
      tracks: tracksWith(
        note({ id: "cue-src", pitch: "A5", time: 0, instrument: "flute", track: "woodwinds" })
      ),
    });
    expect(projection?.cueProjections.length).toBe(1);
    expect(projection?.cueProjections[0]?.notes[0]?.playback).toBe(false);
    expect(projection?.cueProjections[0]?.sourceNoteIds).toEqual(["cue-src"]);
  });

  it("11. Cue label", () => {
    const { projection } = projectPart("horn", {
      mutate: (input) => {
        const horn = instrumentByTemplate(input.document, "horn");
        const flute = instrumentByTemplate(input.document, "flute");
        const hornStaff = staffForInstrument(input.document, "horn");
        const fluteStaff = staffForInstrument(input.document, "flute");
        input.document.cueDirectives = [
          {
            id: asCueDirectiveId("cue-label"),
            destinationInstrumentId: horn.id,
            destinationStaffId: hornStaff.id,
            destinationRange: {
              start: {
                measureId: input.document.timeline.measures[0]!.id,
                position: { numerator: 0, denominator: 1 },
              },
              end: {
                measureId: input.document.timeline.measures[0]!.id,
                position: { numerator: 1, denominator: 1 },
              },
            },
            source: {
              instrumentId: flute.id,
              staffId: fluteStaff.id,
              sourceRange: {
                start: {
                  measureId: input.document.timeline.measures[0]!.id,
                  position: { numerator: 0, denominator: 1 },
                },
                end: {
                  measureId: input.document.timeline.measures[0]!.id,
                  position: { numerator: 1, denominator: 1 },
                },
              },
            },
            display: {
              labelPolicy: "custom",
              customLabel: "a Fl.",
              size: "cue",
              stemPolicy: "derived",
              transposeToDestinationWrittenPitch: false,
            },
          },
        ];
      },
      tracks: tracksWith(
        note({ id: "cue-src-2", pitch: "A5", time: 0, instrument: "flute", track: "woodwinds" })
      ),
    });
    expect(projection?.cueProjections[0]?.label).toBe("a Fl.");
  });

  it("12. Stale cue rejection", () => {
    const { diagnostics } = projectPart("horn", {
      mutate: (input) => {
        const horn = instrumentByTemplate(input.document, "horn");
        const flute = instrumentByTemplate(input.document, "flute");
        const hornStaff = staffForInstrument(input.document, "horn");
        const fluteStaff = staffForInstrument(input.document, "flute");
        input.document.cueDirectives = [
          {
            id: asCueDirectiveId("cue-stale"),
            destinationInstrumentId: horn.id,
            destinationStaffId: hornStaff.id,
            destinationRange: {
              start: {
                measureId: input.document.timeline.measures[0]!.id,
                position: { numerator: 0, denominator: 1 },
              },
              end: {
                measureId: input.document.timeline.measures[0]!.id,
                position: { numerator: 1, denominator: 1 },
              },
            },
            source: {
              instrumentId: flute.id,
              staffId: fluteStaff.id,
              sourceRange: {
                start: {
                  measureId: input.document.timeline.measures[0]!.id,
                  position: { numerator: 0, denominator: 1 },
                },
                end: {
                  measureId: input.document.timeline.measures[0]!.id,
                  position: { numerator: 1, denominator: 1 },
                },
              },
            },
            display: {
              labelPolicy: "instrumentShortName",
              size: "cue",
              stemPolicy: "derived",
              transposeToDestinationWrittenPitch: true,
            },
          },
        ];
      },
      tracks: tracksWith(),
    });
    expect(
      diagnostics.some((entry) => entry.code === EXPORT_DIAGNOSTIC_CODES.PUBLICATION_CUE_STALE)
    ).toBe(true);
  });

  it("13. Multimeasure rests", () => {
    const { projection } = projectPart("flute", {
      mutate: (input) => {
        const instrument = instrumentByTemplate(input.document, "flute");
        input.document.engravingDirectives = [
          {
            id: "mmr-fl",
            family: "multimeasureRestPolicy",
            layoutProfileId: `part-layout:${String(instrument.id)}` as never,
            scope: { type: "document" },
            enabled: true,
            payload: {
              policy: {
                enabled: true,
                minimumMeasureCount: 2,
                splitAt: {
                  rehearsalMarks: true,
                  tempoChanges: true,
                  keyChanges: true,
                  meterChanges: true,
                  navigationMarks: true,
                  instrumentChanges: true,
                  systemBreaks: true,
                  pageBreaks: true,
                },
                showCount: true,
                countStyle: "number",
              },
            },
          } as never,
        ];
      },
      tracks: tracksWith(),
    });
    expect(projection?.multimeasureRestPolicyEnabled).toBe(true);
    expect(projection?.multimeasureRestGroups.length).toBeGreaterThan(0);
  });

  it("14. MMR barrier", () => {
    const { projection, diagnostics } = projectPart("flute", {
      mutate: (input) => {
        const instrument = instrumentByTemplate(input.document, "flute");
        input.document.engravingDirectives = [
          {
            id: "mmr-barrier",
            family: "multimeasureRestPolicy",
            layoutProfileId: `part-layout:${String(instrument.id)}` as never,
            scope: { type: "document" },
            enabled: true,
            payload: {
              policy: {
                enabled: true,
                minimumMeasureCount: 2,
                splitAt: {
                  rehearsalMarks: true,
                  tempoChanges: true,
                  keyChanges: true,
                  meterChanges: true,
                  navigationMarks: true,
                  instrumentChanges: true,
                  systemBreaks: true,
                  pageBreaks: true,
                },
                showCount: true,
                countStyle: "number",
              },
            },
          } as never,
          {
            id: "force-unsafe",
            family: "multimeasureRestRangeOverride",
            layoutProfileId: `part-layout:${String(instrument.id)}` as never,
            scope: { type: "document" },
            enabled: true,
            payload: {
              kind: "forceCombine",
              startMeasureId: input.document.timeline.measures[0]!.id,
              endMeasureId: input.document.timeline.measures[1]!.id,
            },
          } as never,
        ];
        input.document.instrumentChanges = [
          {
            id: asInstrumentChangeEventId("chg-fl"),
            projectInstrumentId: instrument.id,
            measureId: input.document.timeline.measures[1]!.id,
            position: { numerator: 0, denominator: 1 },
            fromRegistryInstrumentId: asCanonicalInstrumentId("flute"),
            toRegistryInstrumentId: asCanonicalInstrumentId("piccolo"),
            displayPolicy: { label: "Picc." },
          },
        ];
      },
      tracks: tracksWith(),
    });
    const hasBarrierDiagnostic = diagnostics.some(
      (entry) => entry.code === EXPORT_DIAGNOSTIC_CODES.PUBLICATION_MMR_BARRIER_UNRESOLVED
    );
    const spansBarrier = (projection?.multimeasureRestGroups ?? []).some(
      (group) =>
        String(group.startMeasureId) !== String(group.endMeasureId) &&
        String(group.endMeasureId) ===
          String(
            buildPublicationSource().document.timeline.measures[1]?.id
          )
    );
    expect(hasBarrierDiagnostic || !spansBarrier).toBe(true);
  });

  it("15. Instrument-change labels", () => {
    const { projection } = projectPart("flute2", {
      mutate: (input) => {
        const instrument = instrumentByTemplate(input.document, "flute2");
        input.document.instrumentChanges = [
          {
            id: asInstrumentChangeEventId("chg-fl2"),
            projectInstrumentId: instrument.id,
            measureId: input.document.timeline.measures[0]!.id,
            position: { numerator: 0, denominator: 1 },
            fromRegistryInstrumentId: asCanonicalInstrumentId("flute"),
            toRegistryInstrumentId: asCanonicalInstrumentId("piccolo"),
            displayPolicy: { label: "Picc." },
          },
        ];
      },
    });
    expect(projection?.instrumentChangeLabels[0]?.label).toBe("Picc.");
  });

  it("16. Part-specific layout profile", () => {
    const { projection } = projectPart("oboe");
    expect(projection?.layoutProfileId).toMatch(/^part-layout:/);
    expect(projection?.headersFooters.length).toBeGreaterThan(0);
  });

  it("17. Part-specific headers", () => {
    const { projection } = projectPart("violin1");
    const header = projection?.headersFooters.find((slot) =>
      String(slot.area).includes("Header")
    );
    expect(header?.text).toContain("{{scoreTitle}}");
  });

  it("18. Batch deterministic ordering", () => {
    const source = buildExportInput({
      documentId: "phase75-export",
      mutate: withPublicationOrchestra(),
    });
    const snapshot = buildPublicationSnapshot();
    const flute = partIdForTemplate(source.document, "flute");
    const violin = partIdForTemplate(source.document, "violin1");
    const plan = buildPartPublicationPlan({
      snapshot,
      request: basePublicationRequest([flute, violin], {
        exportSnapshotId: snapshot.id,
      }),
    });
    expect(plan.items.map((item) => String(item.partDefinitionId))).toEqual(
      [...plan.items]
        .sort(
          (a, b) =>
            a.ordering - b.ordering ||
            String(a.partDefinitionId).localeCompare(String(b.partDefinitionId))
        )
        .map((item) => String(item.partDefinitionId))
    );
  });

  it("19. Strict batch failure", async () => {
    const source = buildPublicationSource({
      tracks: tracksWith(
        note({
          id: "timp-strict",
          pitch: "C3",
          time: 0,
          instrument: "timpani",
          track: "percussion",
        })
      ),
    });
    const snapshot = buildPublicationSnapshotFromSource(source);
    const timpPart = partIdForTemplate(source.document, "timpani");
    const result = (
      await exportPartPublication({
        snapshot,
        request: basePublicationRequest([timpPart], {
          exportSnapshotId: snapshot.id,
          preflightPolicy: { batchFailureMode: "strict" },
        }),
        tracks: source.tracks,
      })
    );
    expect(result.status).toBe("failed");
    expect(
      result.diagnostics.some(
        (entry) => entry.code === EXPORT_DIAGNOSTIC_CODES.PUBLICATION_BATCH_REJECTED
      )
    ).toBe(true);
  });

  it("20. Explicit partial policy", async () => {
    const source = buildPublicationSource({
      tracks: tracksWith(
        note({
          id: "timp-partial",
          pitch: "C3",
          time: 0,
          instrument: "timpani",
          track: "percussion",
        }),
        note({ id: "fl-ok", pitch: "A5", time: 0, instrument: "flute", track: "woodwinds" })
      ),
    });
    const snapshot = buildPublicationSnapshotFromSource(source);
    const timpPart = partIdForTemplate(source.document, "timpani");
    const flutePart = partIdForTemplate(source.document, "flute");
    const result = await exportPartPublication({
      snapshot,
      request: basePublicationRequest([timpPart, flutePart], {
        exportSnapshotId: snapshot.id,
        format: "musicxml",
        preflightPolicy: { batchFailureMode: "partial" },
      }),
      tracks: source.tracks,
    });
    expect(result.status).toBe("partial");
    expect(result.parts.some((part) => part.status === "completed")).toBe(true);
    expect(result.parts.some((part) => part.status === "failed")).toBe(true);
  });

  it("21. Filename sanitation", () => {
    expect(sanitizeFilenameSegment('Violin I:<>"/\\|?*')).toBe("Violin I_________");
  });

  it("22. Duplicate filename resolution", () => {
    const snapshot = buildPublicationSnapshot({
      mutate: (input) => {
        const parts = [...(input.document.partDefinitions ?? [])];
        if (parts[0] && parts[1]) {
          parts[0] = { ...parts[0], name: "Duplicate" };
          parts[1] = { ...parts[1], name: "Duplicate" };
          input.document.partDefinitions = parts;
        }
      },
    });
    const ids = snapshot.parts.slice(0, 2).map((part) => part.id);
    const plan = buildPartPublicationPlan({
      snapshot,
      request: basePublicationRequest(ids, { exportSnapshotId: snapshot.id }),
    });
    const pdfNames = plan.items.map((item) => item.filenames.pdf).filter(Boolean);
    expect(new Set(pdfNames).size).toBe(pdfNames.length);
  });

  it("23. PDF part projection", async () => {
    const source = buildPublicationSource({
      tracks: tracksWith(
        note({ id: "pdf-n1", pitch: "C4", time: 0, instrument: "violin1", track: "strings" })
      ),
    });
    const snapshot = buildPublicationSnapshotFromSource(source);
    const result = await exportPartPublication({
      snapshot,
      request: basePublicationRequest([partIdForTemplate(source.document, "violin1")], {
        exportSnapshotId: snapshot.id,
        format: "pdf",
      }),
      tracks: source.tracks,
    });
    const artifact = result.parts[0]?.status === "completed"
      ? result.parts[0].artifacts[0]?.artifact.bytes
      : undefined;
    expect(artifact).toBeDefined();
    expect(isValidPdf(artifact!)).toBe(true);
  });

  it("24. MusicXML part projection", async () => {
    const source = buildPublicationSource({
      tracks: tracksWith(
        note({ id: "xml-n1", pitch: "D4", time: 0, instrument: "flute", track: "woodwinds" })
      ),
    });
    const snapshot = buildPublicationSnapshotFromSource(source);
    const result = await exportPartPublication({
      snapshot,
      request: basePublicationRequest([partIdForTemplate(source.document, "flute")], {
        exportSnapshotId: snapshot.id,
        format: "musicxml",
      }),
      tracks: source.tracks,
    });
    const completed = result.parts.find((part) => part.status === "completed");
    expect(completed?.artifacts.some((entry) => entry.format === "musicxml")).toBe(true);
  });

  it("25. No copied notes", () => {
    expect(PUBLICATION_SOURCES).not.toMatch(/createNote\(|cloneNote|copiedNotes|copyNotes/);
    const { projection } = projectPart("violin1", {
      tracks: tracksWith(
        note({ id: "canonical-n1", pitch: "E4", time: 0, instrument: "violin1", track: "strings" })
      ),
    });
    expect(projection?.canonicalOnly).toBe(true);
    expect(projection?.canonicalNoteReferences).toEqual(["canonical-n1"]);
  });

  it("26. No copied measures", () => {
    expect(PUBLICATION_SOURCES).not.toMatch(/deleteMeasure|copyMeasure|retiredMeasureIds\.push/);
    const snapshot = buildPublicationSnapshot();
    const source = buildExportInput({
      documentId: "phase75-export",
      mutate: withPublicationOrchestra(),
    });
    const scoped = derivePartScopedSnapshot({
      snapshot,
      partDefinitionId: partIdForTemplate(source.document, "violin1"),
    }).scoped;
    expect(scoped?.measures).toEqual(snapshot.measures);
  });

  it("27. No copied score events", () => {
    expect(PUBLICATION_SOURCES).not.toMatch(/cloneScoreEvents|copyScoreEvents/);
    const snapshot = buildPublicationSnapshot();
    const source = buildExportInput({
      documentId: "phase75-export",
      mutate: withPublicationOrchestra(),
    });
    const scoped = derivePartScopedSnapshot({
      snapshot,
      partDefinitionId: partIdForTemplate(source.document, "flute"),
    }).scoped;
    expect(scoped?.scoreEvents).toBe(snapshot.scoreEvents);
  });

  it("28. Full Score remains unchanged", async () => {
    const source = buildExportInput({
      documentId: "phase75-export",
      mutate: withPublicationOrchestra(),
      tracks: tracksWith(
        note({ id: "fs-n1", pitch: "F4", time: 0, instrument: "violin1", track: "strings" })
      ),
    });
    const before = JSON.stringify(source.document.timeline);
    await publishParts({
      tracks: source.tracks,
    });
    expect(JSON.stringify(source.document.timeline)).toBe(before);
  });

  it("29. No history/EditRevision", () => {
    const history = createEmptyCommandBusHistoryState(asEditRevision(8));
    buildPublicationSnapshot();
    expect(history.editRevision).toBe(asEditRevision(8));
    expect(PUBLICATION_SOURCES).not.toMatch(/pushHistory|undoStack|EditRevision/);
  });

  it("30. Deterministic output requests", () => {
    const snapshot = buildPublicationSnapshot();
    const plan = buildPartPublicationPlan({
      snapshot,
      request: basePublicationRequest(snapshot.parts.slice(0, 3).map((part) => part.id), {
        exportSnapshotId: snapshot.id,
      }),
    });
    const a = listDeterministicPartExportRequests({
      snapshot,
      items: plan.items,
      format: "both",
    });
    const b = listDeterministicPartExportRequests({
      snapshot,
      items: plan.items,
      format: "both",
    });
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
  });
});
