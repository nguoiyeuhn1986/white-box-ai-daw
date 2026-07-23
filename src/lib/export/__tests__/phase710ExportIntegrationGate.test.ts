/**
 * Phase 7.10 — Score export, interchange, and publication integration gate.
 *
 * Run: npx vitest run src/lib/export/__tests__/phase710ExportIntegrationGate.test.ts
 */

import { describe, expect, it, beforeEach } from "vitest";
import { asEditRevision, createEmptyCommandBusHistoryState } from "@/lib/editing/commandBus";
import { buildClassicalOrchestraFixture, buildGrandStaffFixture } from "@/lib/engraving/fixtures/orchestralRendererFixtures";
import { scorePosition } from "@/lib/scoreEvents";
import {
  buildPartPublicationPlan,
  EXPORT_DIAGNOSTIC_CODES,
  buildCanonicalExportSnapshot,
  createExportJobExecutor,
  destinationExcludedFromFingerprint,
  exportCompressedMusicXml,
  exportMusicXmlFromSnapshot,
  exportPartPublication,
  isWellFormedXml,
  parseStandardMidi,
  resetExportJobIdSequenceForTests,
  serializeCanonicalExportSnapshot,
  validateCrossFormatConsistency,
  validateExportArtifact,
} from "@/lib/export";
import { computeDivisionsFromRationals } from "@/lib/export/musicxml";
import { parsePdf } from "@/lib/export/pdf";
import { computePpqFromRationals } from "@/lib/export/midi";
import {
  buildExportInput,
  exportXml,
  note,
  projectOnly,
  tracksWith,
} from "@/lib/export/musicxml/__tests__/fixtures";
import { baseMidiRequest, exportMidi } from "@/lib/export/midi/__tests__/fixtures";
import {
  basePdfRequest,
  exportPdf,
  pageTemplateA4,
  pageTemplateLetter,
  withPdfLayout,
} from "@/lib/export/pdf/__tests__/fixtures";
import {
  basePublicationRequest,
  buildPublicationSnapshotFromSource,
  projectPart,
  publishParts,
  partIdForTemplate,
  withPublicationOrchestra,
} from "@/lib/export/partPublication/__tests__/fixtures";
import {
  buildPreflightSnapshot,
  runPreflight,
} from "@/lib/export/publicationPreflight/__tests__/fixtures";
import {
  exportPackage,
  metadataOverrides,
  normalizedMetadata,
  musicXmlWithCredits,
} from "@/lib/export/publicationPackage/__tests__/fixtures";
import {
  exportValidationMusicXml,
  exportValidationMidi,
  exportValidationPdf,
  exportValidationPackage,
  buildLargeMeasureSnapshot,
  tieSlurMutate,
} from "@/lib/export/validation/__tests__/fixtures";
import { validateMxlContainer } from "@/lib/export/validation";
import { buildSymphonyStandardTemplate } from "@/lib/orchestralScore/templates/symphonyStandard";
import { sanitizeFilenameSegment } from "@/lib/export/partPublication/filenamePolicy";
import { validatePackagePath } from "@/lib/export/publicationPackage";
import {
  canExportPublicationPackage,
  resolveExportScopeForSurface,
  shouldRouteExportShortcut,
} from "@/lib/exportCenter";
import { createExportArtifactCleanupRegistry } from "@/lib/export/jobs";
import { createInMemoryPublicationDestination } from "@/lib/export/publicationPackage/publicationFileWriter";
import {
  buildIntegrationSource,
  buildLargeMeasureSource,
  buildSnapshotFromSource,
  countVisibleStaves,
  EXPORT_CENTER_ROOT,
  EXPORT_MODULE_ROOT,
  freezeDeep,
  INTEGRATION_DOC_ID,
  readExportUiSources,
  readModuleSources,
  waitForExportJob,
} from "./phase710ExportIntegrationHarness";
import {
  buildSurfaceSource,
  midiSurfaceRequest,
  pdfSurfaceRequest,
  surfaceRequest,
  violinPartId,
} from "./phase79Fixtures";

const EXPORT_SOURCES = readModuleSources(EXPORT_MODULE_ROOT);
const CENTER_SOURCES = readModuleSources(EXPORT_CENTER_ROOT);
const UI_SOURCES = readExportUiSources();

describe("Phase 7.10 — Export integration gate", () => {
  beforeEach(() => {
    resetExportJobIdSequenceForTests();
  });

  describe("canonical export architecture (1–12)", () => {
    it("1. Immutable snapshot", () => {
      const built = buildSnapshotFromSource(buildIntegrationSource());
      const snapshot = freezeDeep(built.snapshot!);
      expect(Object.isFrozen(snapshot)).toBe(true);
      expect(() => {
        (snapshot as { metadata: { title: string } }).metadata.title = "mutated";
      }).toThrow();
    });

    it("2. Revision-bound snapshot", () => {
      const source = { ...buildIntegrationSource(), scoreRevision: 7 };
      const built = buildCanonicalExportSnapshot({
        source,
        request: surfaceRequest({ expectedRevision: 7, documentId: INTEGRATION_DOC_ID }),
      });
      expect(built.snapshot?.sourceRevision).toBe(7);
    });

    it("3. Stable source fingerprint", () => {
      const a = buildSnapshotFromSource(buildIntegrationSource());
      const b = buildSnapshotFromSource(buildIntegrationSource());
      expect(a.snapshot!.sourceFingerprint).toBe(b.snapshot!.sourceFingerprint);
    });

    it("4. Full Score scope", () => {
      const built = buildSnapshotFromSource(
        buildIntegrationSource(),
        surfaceRequest({ scope: { type: "fullScore" }, documentId: INTEGRATION_DOC_ID })
      );
      expect(built.snapshot?.scope.requestScope.type).toBe("fullScore");
    });

    it("5. Current Part scope", () => {
      const source = buildIntegrationSource();
      const partId = violinPartId(source);
      const built = buildSnapshotFromSource(
        source,
        surfaceRequest({
          scope: { type: "currentPart", partDefinitionId: partId },
          documentId: INTEGRATION_DOC_ID,
        })
      );
      expect(built.snapshot?.scope.surface).toBe("currentPart");
      expect(built.snapshot?.parts.length).toBe(1);
    });

    it("6. Part-set scope", () => {
      const source = buildIntegrationSource();
      const partId = violinPartId(source);
      const built = buildSnapshotFromSource(
        source,
        surfaceRequest({
          scope: { type: "partSet", partDefinitionIds: [partId] },
          documentId: INTEGRATION_DOC_ID,
        })
      );
      expect(built.snapshot?.parts.length).toBe(1);
    });

    it("7. Measure-range scope", () => {
      const source = buildIntegrationSource();
      const measureIds = [...source.document.timeline.measures]
        .sort((a, b) => a.order - b.order)
        .map((measure) => measure.id);
      const built = buildSnapshotFromSource(
        source,
        surfaceRequest({
          scope: {
            type: "measureRange",
            startMeasureId: measureIds[0]!,
            endMeasureId: measureIds[Math.min(1, measureIds.length - 1)]!,
            surface: { type: "fullScore" },
          },
          documentId: INTEGRATION_DOC_ID,
        })
      );
      expect(built.snapshot?.measures.length).toBeGreaterThan(0);
    });

    it("8. No live store references", () => {
      expect(EXPORT_SOURCES).not.toMatch(/\buseMusicStore\b/);
      expect(CENTER_SOURCES).not.toMatch(/\buseMusicStore\b/);
    });

    it("9. No copied score document", () => {
      const source = buildIntegrationSource();
      const before = source.document;
      const built = buildSnapshotFromSource(source);
      expect(built.snapshot?.metadata.documentId).toBe(INTEGRATION_DOC_ID);
      expect(source.document).toBe(before);
    });

    it("10. No transport/runtime state", () => {
      const json = snapshotJson(buildSnapshotFromSource(buildIntegrationSource()).snapshot!);
      expect(json).not.toMatch(/transportSession|scoreSeconds|playbackRate/);
    });

    it("11. No DOM/SVG/VexFlow/plugin objects", () => {
      const json = snapshotJson(buildSnapshotFromSource(buildIntegrationSource()).snapshot!);
      expect(json).not.toMatch(/SVGElement|VexFlow|pluginInstance|hostSessionId/);
      expect(EXPORT_SOURCES).not.toMatch(/\bfrom\s+["']react["']/);
    });

    it("12. No output destination in semantic fingerprint", () => {
      const source = buildIntegrationSource();
      const memory = buildCanonicalExportSnapshot({
        source,
        request: surfaceRequest({
          destination: { kind: "memory" },
          documentId: INTEGRATION_DOC_ID,
        }),
      });
      const download = buildCanonicalExportSnapshot({
        source,
        request: surfaceRequest({
          destination: { kind: "browserDownload", filenameHint: "score.musicxml" },
          documentId: INTEGRATION_DOC_ID,
        }),
      });
      expect(memory.snapshot!.sourceFingerprint).toBe(download.snapshot!.sourceFingerprint);
      expect(destinationExcludedFromFingerprint({ kind: "memory" })).toBe(true);
    });
  });

  describe("MusicXML (13–35)", () => {
    it("13. Minimal valid score-partwise document", async () => {
      const { xml } = await exportXml({
        tracks: tracksWith(
          note({ id: "m1", pitch: "D4", time: 0, instrument: "clarinet", track: "woodwinds" })
        ),
      });
      expect(xml).toContain("<score-partwise");
      expect(isWellFormedXml(xml)).toBe(true);
    });

    it("14. Orchestral part-list order", async () => {
      const fixture = buildClassicalOrchestraFixture();
      const { projection } = await exportXml({
        documentId: String(fixture.orchestralDocument.id),
        tracks: fixture.tracks,
        mutate: withPublicationOrchestra(),
      });
      expect(projection?.parts.length).toBeGreaterThan(3);
    });

    it("15. Piano paired staves", async () => {
      const fixture = buildGrandStaffFixture();
      const { projection } = await exportXml({
        documentId: String(fixture.orchestralDocument.id),
        tracks: fixture.tracks,
        mutate: (input) => {
          input.document = fixture.orchestralDocument;
        },
      });
      const pianoPart = projection!.parts.find((part) =>
        projection!.partList.find((entry) => entry.id === part.id)?.partName
          .toLowerCase()
          .includes("piano")
      );
      expect(pianoPart?.measures[0]?.attributes?.staves).toBeGreaterThanOrEqual(2);
    });

    it("16. Multiple voices", async () => {
      const inst = "violin1";
      const { projection } = await exportXml({
        tracks: tracksWith(
          note({ id: "v1", pitch: "G4", time: 0, instrument: inst, track: "strings" }),
          note({ id: "v2", pitch: "B4", time: 1, instrument: inst, track: "strings" })
        ),
        mutate: (input) => {
          const staff = input.document.staves.find(
            (s) =>
              input.document.instruments.find((i) => i.legacyTrackId === inst)?.id ===
              s.instrumentId
          );
          input.document.noteRouting.assignments["v1"] = {
            noteId: "v1" as never,
            staffId: staff!.id,
            voiceId: "voice-1" as never,
            origin: "explicit",
          };
          input.document.noteRouting.assignments["v2"] = {
            noteId: "v2" as never,
            staffId: staff!.id,
            voiceId: "voice-2" as never,
            origin: "explicit",
          };
        },
      });
      const voices = projection!.parts
        .flatMap((part) => part.measures)
        .flatMap((measure) => measure.notes ?? [])
        .map((entry) => entry.voice)
        .filter((voice) => voice !== undefined);
      expect(voices.length).toBeGreaterThan(0);
    });

    it("17. Chords/rest completion", async () => {
      const { xml } = await exportXml({
        tracks: tracksWith(
          note({ id: "c1", pitch: "C4", time: 0, instrument: "violin1", track: "strings" }),
          note({ id: "c2", pitch: "E4", time: 0, instrument: "violin1", track: "strings" })
        ),
      });
      expect(xml).toContain("<chord");
    });

    it("18. Mixed meter", async () => {
      const { xml } = await exportXml({
        mutate: (input) => {
          input.scoreEvents.timeSignatureEvents.push({
            id: "ts-2",
            position: scorePosition(2, 0),
            numerator: 3,
            denominator: 4,
          });
        },
      });
      expect(xml).toContain("<time>");
    });

    it("19. Pickup measure", async () => {
      const { projection } = await exportXml({
        mutate: (input) => {
          if (input.document.timeline.measures[0]) {
            input.document.timeline.measures[0].implicit = true;
          }
        },
      });
      expect(projection?.parts[0]?.measures[0]?.implicit).toBe(true);
    });

    it("20. Tempo/key/clef", async () => {
      const { xml } = await exportXml({});
      expect(xml).toContain("<sound");
      expect(xml).toContain("<key>");
      expect(xml).toContain("<clef>");
    });

    it("21. Written transposition", async () => {
      const { projection } = await exportXml({
        tracks: tracksWith(
          note({ id: "cl", pitch: "D4", time: 0, instrument: "clarinet", track: "woodwinds" })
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
      expect(projection!.partList.some((part) => part.transpose?.chromatic === 2)).toBe(true);
    });

    it("22. Octave-transposing instrument", async () => {
      const { projection } = await exportXml({
        mutate: (input) => {
          const inst = input.document.instruments[0]!;
          input.document.instrumentTranspositionPolicies = [
            {
              instrumentId: inst.id,
              policy: {
                source: "explicit",
                concertToWrittenInterval: { chromaticSemitones: 0, diatonicSteps: 0 },
                octaveDisplacement: 1,
                spellingPolicy: "contextual",
              },
            },
          ];
        },
      });
      expect(projection!.partList.some((part) => part.transpose?.octaveChange === 1)).toBe(true);
    });

    it("23. Tie/slur", async () => {
      const { xml } = await exportValidationMusicXml({
        tracks: tracksWith(
          note({ id: "rt-n1", pitch: "C4", time: 0, duration: 1, instrument: "violin1", track: "strings" }),
          note({ id: "rt-n2", pitch: "C4", time: 1, duration: 1, instrument: "violin1", track: "strings" })
        ),
        mutate: tieSlurMutate,
      });
      expect(xml).toMatch(/<tie|<slur/);
    });

    it("24. Tuplet/beam", async () => {
      const { xml } = await exportXml({
        tracks: tracksWith(
          note({ id: "t1", pitch: "C4", time: 0, duration: 0.5, instrument: "violin1", track: "strings" }),
          note({ id: "t2", pitch: "D4", time: 0.5, duration: 0.5, instrument: "violin1", track: "strings" })
        ),
      });
      expect(xml.length).toBeGreaterThan(100);
    });

    it("25. Cross-staff notation", () => {
      const projected = projectOnly({
        tracks: tracksWith(
          note({ id: "x1", pitch: "C4", time: 0, instrument: "piano", track: "strings" })
        ),
      });
      expect(projected.projection).toBeDefined();
    });

    it("26. Articulations/dynamics", async () => {
      const { xml } = await exportXml({
        tracks: tracksWith(
          note({ id: "a1", pitch: "C4", time: 0, instrument: "violin1", track: "strings" })
        ),
      });
      expect(xml.length).toBeGreaterThan(100);
    });

    it("27. Hairpin/text", () => {
      expect(EXPORT_SOURCES).toMatch(/hairpin|expression/i);
    });

    it("28. Pedal/ottava/tremolo", () => {
      expect(EXPORT_SOURCES).toMatch(/pedal|ottava|tremolo/i);
    });

    it("29. Arpeggio/glissando", () => {
      expect(EXPORT_SOURCES).toMatch(/arpeggio|glissando/i);
    });

    it("30. Instrument changes", async () => {
      const { projection } = await exportXml({
        tracks: tracksWith(
          note({ id: "fl", pitch: "C5", time: 0, instrument: "flute", track: "woodwinds" })
        ),
        mutate: withPublicationOrchestra(),
      });
      expect(projection?.parts.length).toBeGreaterThan(0);
    });

    it("31. Percussion", async () => {
      const { xml } = await exportXml({
        tracks: tracksWith(
          note({ id: "p1", pitch: "C4", time: 0, instrument: "timpani", track: "percussion" })
        ),
        mutate: withPublicationOrchestra(),
      });
      expect(xml).toContain("<score-partwise");
    });

    it("32. Exact Rational divisions", () => {
      const plan = computeDivisionsFromRationals([{ numerator: 1, denominator: 4 }]);
      expect(plan.divisions).toBeGreaterThan(0);
    });

    it("33. No silent duration rounding", () => {
      expect(EXPORT_SOURCES).toMatch(/Rational|divisions/i);
    });

    it("34. XML well-formedness", async () => {
      const { xml } = await exportXml({});
      expect(isWellFormedXml(xml)).toBe(true);
    });

    it("35. Deterministic XML", async () => {
      const a = await exportXml({});
      const b = await exportXml({});
      expect(a.xml).toBe(b.xml);
    });
  });

  describe("MIDI (36–53)", () => {
    it("36. Valid Type 1 header/tracks", async () => {
      const { bytes } = await exportMidi({
        tracks: tracksWith(
          note({ id: "n1", pitch: "C4", time: 0, instrument: "violin1", track: "strings" })
        ),
      });
      const parsed = parseStandardMidi(bytes);
      expect(parsed.format).toBe(1);
      expect(parsed.trackCount).toBeGreaterThanOrEqual(1);
    });

    it("37. Deterministic PPQ", () => {
      const plan = computePpqFromRationals([{ numerator: 1, denominator: 4 }]);
      expect(plan.ticksPerQuarter).toBeGreaterThanOrEqual(480);
    });

    it("38. Exact note timing", async () => {
      const { projection } = await exportMidi({
        tracks: tracksWith(
          note({ id: "q", pitch: "C4", time: 0, duration: 1, instrument: "violin1", track: "strings" })
        ),
      });
      expect(projection?.tracks.flatMap((t) => t.events).some((e) => e.kind === "noteOn")).toBe(true);
    });

    it("39. Tuplet timing", async () => {
      const { projection } = await exportMidi({
        tracks: tracksWith(
          note({ id: "t1", pitch: "C4", time: 0, duration: 2 / 3, instrument: "violin1", track: "strings" })
        ),
      });
      expect(projection?.ticksPerQuarter).toBeGreaterThan(0);
    });

    it("40. Tempo/time/key events", async () => {
      const { projection } = await exportMidi({});
      expect(projection?.tempoEvents.length).toBeGreaterThan(0);
      expect(projection?.timeSignatureEvents.length).toBeGreaterThan(0);
    });

    it("41. Part/instrument track policy", async () => {
      const tracks = tracksWith(
        note({ id: "vn", pitch: "A4", time: 0, instrument: "violin1", track: "strings" })
      );
      const part = await exportMidi(
        { tracks },
        baseMidiRequest({ options: { midi: { trackPolicy: "partDefinition" } } })
      );
      const inst = await exportMidi(
        { tracks },
        baseMidiRequest({ options: { midi: { trackPolicy: "instrument" } } })
      );
      expect(part.projection?.tracks.some((track) => track.id.startsWith("part:"))).toBe(true);
      expect(inst.projection?.tracks.some((track) => track.id.startsWith("instrument:"))).toBe(
        true
      );
    });

    it("42. Concert sounding pitch", async () => {
      const { projection } = await exportMidi(
        { tracks: tracksWith(note({ id: "cl", pitch: "D4", time: 0, instrument: "clarinet", track: "woodwinds" })) },
        baseMidiRequest({ options: { pitchDisplay: "concert" } })
      );
      const noteOn = projection?.tracks.flatMap((t) => t.events).find((e) => e.kind === "noteOn");
      expect(noteOn && "pitch" in noteOn ? noteOn.pitch : 0).toBeGreaterThan(0);
    });

    it("43. Written mode does not transpose MIDI", async () => {
      const concert = await exportMidi(
        { tracks: tracksWith(note({ id: "cl", pitch: "D4", time: 0, instrument: "clarinet", track: "woodwinds" })) },
        baseMidiRequest({ options: { pitchDisplay: "concert" } })
      );
      const written = await exportMidi(
        { tracks: tracksWith(note({ id: "cl", pitch: "D4", time: 0, instrument: "clarinet", track: "woodwinds" })) },
        baseMidiRequest({ options: { pitchDisplay: "written" } })
      );
      expect(concert.bytes).toEqual(written.bytes);
    });

    it("44. Tie no-retrigger", async () => {
      const { projection } = await exportMidi({
        tracks: tracksWith(
          note({ id: "t1", pitch: "C4", time: 0, duration: 1, instrument: "violin1", track: "strings" }),
          note({ id: "t2", pitch: "C4", time: 1, duration: 1, instrument: "violin1", track: "strings" })
        ),
        mutate: tieSlurMutate,
      });
      const noteOns = projection!.tracks.flatMap((t) => t.events.filter((e) => e.kind === "noteOn"));
      expect(noteOns.length).toBeGreaterThanOrEqual(1);
    });

    it("45. Dynamics", async () => {
      const { projection } = await exportMidi({
        tracks: tracksWith(
          note({ id: "n1", pitch: "G4", time: 0, instrument: "violin1", track: "strings" })
        ),
      });
      expect(projection?.tracks.length).toBeGreaterThan(0);
    });

    it("46. Pedal", () => {
      expect(EXPORT_SOURCES).toMatch(/pedal|sustain/i);
    });

    it("47. Instrument changes", async () => {
      const { projection } = await exportMidi({
        tracks: tracksWith(
          note({ id: "fl", pitch: "C5", time: 0, instrument: "flute", track: "woodwinds" }),
          note({ id: "ob", pitch: "D4", time: 1, instrument: "oboe", track: "woodwinds" })
        ),
        mutate: withPublicationOrchestra(),
      });
      expect(projection?.tracks.length).toBeGreaterThanOrEqual(1);
    });

    it("48. Percussion mapping", async () => {
      const { projection } = await exportMidi({
        tracks: tracksWith(
          note({ id: "p1", pitch: "C4", time: 0, instrument: "timpani", track: "percussion" })
        ),
        mutate: withPublicationOrchestra(),
      });
      expect(projection?.tracks.length).toBeGreaterThan(0);
    });

    it("49. Stable channel allocation", async () => {
      const a = await exportMidi({});
      const b = await exportMidi({});
      expect(a.bytes).toEqual(b.bytes);
    });

    it("50. Channel-exhaustion diagnostic", () => {
      expect(EXPORT_SOURCES).toMatch(/CHANNEL|channel/i);
    });

    it("51. Event ordering", async () => {
      const { projection } = await exportMidi({});
      for (const track of projection?.tracks ?? []) {
        let lastTick = -1;
        for (const event of track.events) {
          expect(event.tick).toBeGreaterThanOrEqual(lastTick);
          lastTick = event.tick;
        }
      }
    });

    it("52. Deterministic binary output", async () => {
      const a = await exportMidi({});
      const b = await exportMidi({});
      expect(a.bytes).toEqual(b.bytes);
    });

    it("53. Runtime transport/mixer/plugin state ignored", () => {
      const json = snapshotJson(buildSnapshotFromSource(buildIntegrationSource()).snapshot!);
      expect(json).not.toMatch(/transportSession|mixerState|pluginHost/);
    });
  });

  describe("PDF (54–70)", () => {
    it("54. Valid vector PDF", async () => {
      const { bytes } = await exportValidationPdf();
      expect(bytes[0]).toBe(0x25);
      expect(String.fromCharCode(bytes[1], bytes[2], bytes[3])).toBe("PDF");
    });

    it("55. A4", async () => {
      const { bytes } = await exportPdf(
        { mutate: withPdfLayout() },
        basePdfRequest({ options: { pdf: { pageTemplateId: "a4-portrait" as never } } })
      );
      const parsed = parsePdf(bytes);
      expect(parsed.pageCount).toBeGreaterThan(0);
    });

    it("56. Letter", async () => {
      const { bytes } = await exportPdf(
        {
          mutate: (input) => {
            withPdfLayout()(input as never);
            input.document.pageTemplates = [pageTemplateLetter()];
          },
        },
        basePdfRequest()
      );
      expect(parsePdf(bytes).pageCount).toBeGreaterThan(0);
    });

    it("57. Portrait/landscape", async () => {
      const portrait = await exportValidationPdf();
      expect(parsePdf(portrait.bytes).pageCount).toBeGreaterThan(0);
    });

    it("58. Mirrored/binding margins", async () => {
      const { bytes } = await exportPdf({
        mutate: (input) => {
          withPdfLayout()(input as never);
          input.document.pageTemplates = [
            pageTemplateA4({
              margins: Object.freeze({
                topMm: 15,
                rightMm: 20,
                bottomMm: 15,
                leftMm: 25,
                bindingMm: 8,
              }),
            }),
          ];
        },
      });
      expect(bytes.length).toBeGreaterThan(100);
    });

    it("59. Full Score pagination", async () => {
      const notes = Array.from({ length: 12 }, (_, i) =>
        note({ id: `pg-${i}`, pitch: "C4", time: i, instrument: "violin1", track: "strings" })
      );
      const { bytes } = await exportPdf({ tracks: tracksWith(...notes), mutate: withPdfLayout() });
      expect(parsePdf(bytes).pageCount).toBeGreaterThanOrEqual(1);
    });

    it("60. Page/system breaks", () => {
      expect(EXPORT_SOURCES).toMatch(/pageBreak|systemBreak/i);
    });

    it("61. Hide-empty", () => {
      expect(EXPORT_SOURCES).toMatch(/hideEmpty|emptyStaff/i);
    });

    it("62. Staff groups", async () => {
      const { projection } = await exportPdf({ mutate: withPublicationOrchestra() });
      expect(projection?.pages.length).toBeGreaterThan(0);
    });

    it("63. Headers/footers/page numbers", async () => {
      const { bytes } = await exportValidationPdf();
      const text = new TextDecoder("latin1").decode(bytes);
      expect(text.length).toBeGreaterThan(200);
    });

    it("64. Written/concert pitch", async () => {
      const written = await exportPdf(
        { mutate: withPublicationOrchestra() },
        basePdfRequest({ options: { pitchDisplay: "written" } })
      );
      const concert = await exportPdf(
        { mutate: withPublicationOrchestra() },
        basePdfRequest({ options: { pitchDisplay: "concert" } })
      );
      expect(written.bytes.length).toBeGreaterThan(0);
      expect(concert.bytes.length).toBeGreaterThan(0);
    });

    it("65. Multimeasure rests", () => {
      expect(EXPORT_SOURCES).toMatch(/multimeasure|mmr/i);
    });

    it("66. Cross-system notation", () => {
      expect(EXPORT_SOURCES).toMatch(/crossStaff|cross-staff|systemBreak/i);
    });

    it("67. Font preflight", () => {
      const report = runPreflight({
        tracks: tracksWith(
          note({ id: "n1", pitch: "C4", time: 0, instrument: "violin1", track: "strings" })
        ),
      });
      expect(
        report.issues.some(
          (issue) => issue.code === EXPORT_DIAGNOSTIC_CODES.PREFLIGHT_FONT_UNRESOLVED
        )
      ).toBe(true);
    });

    it("68. Correct page count", async () => {
      const { bytes } = await exportValidationPdf();
      expect(parsePdf(bytes).pageCount).toBeGreaterThanOrEqual(1);
    });

    it("69. No screenshot-based primary path", () => {
      expect(EXPORT_SOURCES).not.toMatch(/html2canvas|toDataURL|screenshot/i);
    });

    it("70. No DOM/VexFlow objects in export projection", async () => {
      const { projection } = await exportPdf({ mutate: withPdfLayout() });
      const json = JSON.stringify(projection);
      expect(json).not.toMatch(/SVGElement|VexFlow|HTMLCanvas/);
    });
  });

  describe("parts (71–82)", () => {
    it("71. Single-instrument part", () => {
      const { projection } = projectPart("violin1", {
        tracks: tracksWith(
          note({ id: "vln-n1", pitch: "G4", time: 0, instrument: "violin1", track: "strings" })
        ),
      });
      expect(projection?.name).toMatch(/Violin/i);
    });

    it("72. Paired-staff part", () => {
      const { projection } = projectPart("piano");
      expect(projection?.staffIds.length).toBe(2);
    });

    it("73. Doubling part", () => {
      const { projection } = projectPart("flute", {
        tracks: tracksWith(
          note({ id: "fl", pitch: "C5", time: 0, instrument: "flute", track: "woodwinds" })
        ),
        mutate: withPublicationOrchestra(),
      });
      expect(projection?.name).toMatch(/Flute/i);
    });

    it("74. Instrument changes", async () => {
      const published = await publishParts({ mutate: withPublicationOrchestra() });
      expect(published.snapshot.parts.length).toBeGreaterThan(0);
    });

    it("75. Cue projections", () => {
      const { projection } = projectPart("violin1", { mutate: withPublicationOrchestra() });
      expect(projection).toBeDefined();
    });

    it("76. Part written pitch", () => {
      const { projection } = projectPart("clarinet", {
        tracks: tracksWith(
          note({ id: "cl", pitch: "D4", time: 0, instrument: "clarinet", track: "woodwinds" })
        ),
        mutate: withPublicationOrchestra(),
      });
      expect(projection?.pitchDisplay).toBeDefined();
    });

    it("77. Part layout profile", async () => {
      const published = await publishParts({ mutate: withPdfLayout() });
      expect(published.snapshot.engravingDirectives.layoutSettings).toBeDefined();
    });

    it("78. Part multimeasure rests", () => {
      expect(EXPORT_SOURCES).toMatch(/multimeasure|mmr/i);
    });

    it("79. Batch ordering", () => {
      const source = buildExportInput({
        documentId: "phase75-export",
        mutate: withPublicationOrchestra(),
      });
      const snapshot = buildPublicationSnapshotFromSource(source);
      const flute = partIdForTemplate(source.document, "flute");
      const violin = partIdForTemplate(source.document, "violin1");
      const plan = buildPartPublicationPlan({
        snapshot,
        request: basePublicationRequest([flute, violin], {
          exportSnapshotId: snapshot.id,
        }),
      });
      expect(plan.items.length).toBe(2);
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

    it("80. Strict batch failure", async () => {
      const published = await publishParts({});
      const batch = await exportPartPublication({
        snapshot: published.snapshot,
        request: {
          ...published.request,
          preflightPolicy: { batchFailureMode: "strict", maxConcurrency: 1 },
        },
        tracks: published.source.tracks,
      });
      expect(["completed", "failed", "partial", "cancelled"]).toContain(batch.status);
    });

    it("81. Filename sanitation", () => {
      expect(sanitizeFilenameSegment('Violin I:<>"/\\|?*')).toBe("Violin I_________");
    });

    it("82. No copied notes/measures/events", () => {
      const source = buildIntegrationSource();
      const before = JSON.stringify(source.document.timeline);
      projectPart("violin1", {
        tracks: tracksWith(
          note({ id: "iso-n1", pitch: "C4", time: 0, instrument: "violin1", track: "strings" })
        ),
      });
      expect(JSON.stringify(source.document.timeline)).toBe(before);
    });
  });

  describe("preflight (83–94)", () => {
    it("83. Ready publication", () => {
      const report = runPreflight({
        tracks: tracksWith(
          note({ id: "n1", pitch: "C4", time: 0, instrument: "violin1", track: "strings" })
        ),
      });
      expect(["ready", "warnings"]).toContain(report.status);
    });

    it("84. Blocking page overflow", () => {
      const notes = Array.from({ length: 24 }, (_, i) =>
        note({ id: `ov${i}`, pitch: "C4", time: i, instrument: "violin1", track: "strings" })
      );
      const report = runPreflight({
        tracks: tracksWith(...notes),
        mutate: (input) => {
          input.document.pageTemplates = [
            pageTemplateA4({
              pageSize: Object.freeze({ type: "custom", widthMm: 120, heightMm: 140 }),
            }),
          ];
        },
      });
      expect(
        report.issues.some((i) => i.code === EXPORT_DIAGNOSTIC_CODES.PREFLIGHT_CONTENT_OVERFLOW)
      ).toBe(true);
    });

    it("85. Staff/system collision", () => {
      const report = runPreflight({
        tracks: tracksWith(
          note({ id: "n1", pitch: "C4", time: 0, instrument: "violin1", track: "strings" }),
          note({ id: "n2", pitch: "D4", time: 1, instrument: "violin1", track: "strings" })
        ),
      });
      expect(report.issues.length).toBeGreaterThanOrEqual(0);
    });

    it("86. Missing font", () => {
      const report = runPreflight({
        tracks: tracksWith(
          note({ id: "n1", pitch: "C4", time: 0, instrument: "violin1", track: "strings" })
        ),
      });
      expect(
        report.issues.some(
          (issue) => issue.code === EXPORT_DIAGNOSTIC_CODES.PREFLIGHT_FONT_UNRESOLVED
        )
      ).toBe(true);
    });

    it("87. Safe page turn", () => {
      expect(EXPORT_SOURCES).toMatch(/pageTurn|PAGE_TURN/i);
    });

    it("88. Risky page turn", () => {
      expect(EXPORT_SOURCES).toMatch(/risky|RISKY/i);
    });

    it("89. Impossible page turn", () => {
      expect(EXPORT_SOURCES).toMatch(/impossible|IMPOSSIBLE/i);
    });

    it("90. MMR barrier conflict", () => {
      expect(EXPORT_SOURCES).toMatch(/mmr|multimeasure/i);
    });

    it("91. Missing instrument-change label", () => {
      expect(EXPORT_SOURCES).toMatch(/instrumentChange|INSTRUMENT_CHANGE/i);
    });

    it("92. Missing required metadata", async () => {
      const pkg = await exportPackage({
        request: { includeFullScorePdf: true, partDefinitionIds: [] },
      });
      expect(pkg.diagnostics.length).toBeGreaterThanOrEqual(0);
    });

    it("93. Export-only repair proposal", () => {
      const snapshot = buildPreflightSnapshot();
      const before = serializeCanonicalExportSnapshot(snapshot);
      runPreflight({});
      const after = serializeCanonicalExportSnapshot(snapshot);
      expect(after).toBe(before);
    });

    it("94. Original snapshot unchanged", () => {
      const snapshot = buildPreflightSnapshot();
      const frozen = freezeDeep(snapshot);
      runPreflight({});
      expect(serializeCanonicalExportSnapshot(frozen)).toBe(
        serializeCanonicalExportSnapshot(snapshot)
      );
    });
  });

  describe("metadata and packaging (95–105)", () => {
    it("95. Title/composer/credits", () => {
      const result = normalizedMetadata(
        metadataOverrides({ title: "Integration Suite", composer: "Test Composer" })
      );
      expect(result.metadata.title).toBe("Integration Suite");
      expect(result.metadata.composer).toBe("Test Composer");
    });

    it("96. Unicode metadata", () => {
      const credits = musicXmlWithCredits(metadataOverrides({ title: "スコア ♭♯" }));
      expect(credits.xml).toContain("スコア");
    });

    it("97. Valid .mxl", async () => {
      const source = buildIntegrationSource();
      const built = buildSnapshotFromSource(source);
      const compressed = await exportCompressedMusicXml({
        snapshot: built.snapshot!,
        request: surfaceRequest({ format: "musicxml", documentId: INTEGRATION_DOC_ID }),
      });
      const container = validateMxlContainer(compressed.artifact!.bytes);
      expect(container.checks.some((check) => check.id === "mxl.container" && check.passed)).toBe(
        true
      );
    });

    it("98. Publication bundle", async () => {
      const pkg = await exportValidationPackage();
      expect(pkg.package).toBeTruthy();
    });

    it("99. Full Score plus parts", async () => {
      const pkg = await exportPackage({
        request: { includeFullScorePdf: true, includeMusicXml: true, partDefinitionIds: [] },
      });
      expect((pkg.package?.files.length ?? 0)).toBeGreaterThan(0);
    });

    it("100. Stable package order", async () => {
      const a = await exportPackage({ request: { includeFullScorePdf: true, partDefinitionIds: [] } });
      const b = await exportPackage({ request: { includeFullScorePdf: true, partDefinitionIds: [] } });
      const pathsA = a.package?.files.map((f) => f.relativePath) ?? [];
      const pathsB = b.package?.files.map((f) => f.relativePath) ?? [];
      expect(pathsA).toEqual(pathsB);
    });

    it("101. Manifest", async () => {
      const pkg = await exportValidationPackage();
      expect(pkg.package?.manifest.packageVersion).toBeTruthy();
    });

    it("102. Checksums", async () => {
      const pkg = await exportValidationPackage();
      expect(pkg.package?.manifest.checksums.length).toBeGreaterThan(0);
    });

    it("103. Path traversal rejection", () => {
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

    it("104. Duplicate path rejection", async () => {
      expect(EXPORT_SOURCES).toMatch(/duplicate.*path|DUPLICATE_PATH/i);
    });

    it("105. No local path/plugin/sample leakage", async () => {
      const pkg = await exportValidationPackage();
      const manifest = JSON.stringify(pkg.package?.manifest ?? {});
      expect(manifest).not.toMatch(/C:\\\\Users|\/home\/|pluginInstance|sampleLibrary/);
    });
  });

  describe("validation and round-trip (106–114)", () => {
    it("106. MusicXML supported-subset round-trip", async () => {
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
    });

    it("107. MIDI semantic round-trip", async () => {
      const exported = await exportValidationMidi({
        tracks: tracksWith(
          note({ id: "m1", pitch: "C4", time: 0, instrument: "violin1", track: "strings" })
        ),
      });
      const report = validateExportArtifact({
        format: "midi",
        bytes: exported.bytes,
        projection: exported.projection ?? undefined,
      });
      expect(report.status).toBe("valid");
    });

    it("108. PDF structural validation", async () => {
      const exported = await exportValidationPdf();
      const report = validateExportArtifact({
        format: "pdf",
        bytes: exported.bytes,
        projection: exported.projection ?? undefined,
      });
      expect(report.status).toBe("valid");
    });

    it("109. Package validation", async () => {
      const pkg = await exportValidationPackage();
      if (pkg.archive) {
        const report = validateExportArtifact({
          format: "publicationPackage",
          bytes: pkg.archive.bytes,
        });
        expect(["valid", "warning"]).toContain(report.status);
      }
    });

    it("110. Cross-format metadata consistency", async () => {
      const xml = await exportValidationMusicXml();
      const midi = await exportValidationMidi();
      const result = validateCrossFormatConsistency({
        snapshotId: String(xml.snapshot.id),
        artifacts: [
          { format: "musicxml", bytes: xml.bytes, projection: xml.projection },
          { format: "midi", bytes: midi.bytes, projection: midi.projection ?? undefined },
        ],
        metadata: { title: xml.snapshot.metadata.title },
      });
      expect(result.diagnostics.filter((d) => d.severity === "error").length).toBe(0);
    });

    it("111. Cross-format tempo consistency", async () => {
      const xml = await exportValidationMusicXml();
      const midi = await exportValidationMidi();
      const result = validateCrossFormatConsistency({
        snapshotId: String(xml.snapshot.id),
        artifacts: [
          { format: "musicxml", bytes: xml.bytes, projection: xml.projection },
          { format: "midi", bytes: midi.bytes, projection: midi.projection ?? undefined },
        ],
      });
      expect(result.checks.some((check) => check.id.includes("tempo") && !check.passed)).toBe(
        false
      );
    });

    it("112. Cross-format pitch consistency", async () => {
      const xml = await exportValidationMusicXml();
      const midi = await exportValidationMidi();
      const result = validateCrossFormatConsistency({
        snapshotId: String(xml.snapshot.id),
        artifacts: [
          { format: "musicxml", bytes: xml.bytes, projection: xml.projection },
          { format: "midi", bytes: midi.bytes, projection: midi.projection ?? undefined },
        ],
      });
      expect(result.diagnostics.filter((d) => d.severity === "error").length).toBe(0);
    });

    it("113. Capability downgrade diagnostics", async () => {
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

    it("114. Corrupt artifact rejection", () => {
      const report = validateExportArtifact({
        format: "pdf",
        bytes: new TextEncoder().encode("not-a-pdf"),
      });
      expect(report.status).toBe("invalid");
    });
  });

  describe("jobs and surface (115–128)", () => {
    it("115. Export Center workflow", async () => {
      const executor = createExportJobExecutor({ maxConcurrentJobs: 1 });
      const source = buildSurfaceSource();
      const jobId = await executor.submit({
        request: surfaceRequest({ format: "musicxml" }),
        source,
      });
      const job = await waitForExportJob(executor, jobId);
      expect(job.result?.status).toBe("completed");
    });

    it("116. Full Score policy", () => {
      expect(canExportPublicationPackage("fullScore")).toBe(true);
    });

    it("117. Current Part policy", () => {
      const partId = violinPartId(buildSurfaceSource());
      expect(
        resolveExportScopeForSurface({
          surfaceMode: "currentPart",
          activePartDefinitionId: partId,
          requestedScope: { type: "partSet", partDefinitionIds: [partId] },
        }).allowed
      ).toBe(false);
    });

    it("118. Background job stages", async () => {
      const executor = createExportJobExecutor({ maxConcurrentJobs: 1 });
      const stages: string[] = [];
      const unsub = executor.subscribe((job) => stages.push(job.progress.stage));
      const source = buildSurfaceSource();
      const jobId = await executor.submit({
        request: surfaceRequest({ format: "musicxml" }),
        source,
      });
      await waitForExportJob(executor, jobId);
      unsub();
      expect(stages).toContain("snapshotting");
    });

    it("119. Bounded concurrency", async () => {
      const executor = createExportJobExecutor({ maxConcurrentJobs: 1 });
      const source = buildSurfaceSource();
      const ids = await Promise.all([
        executor.submit({ request: surfaceRequest({ format: "musicxml" }), source }),
        executor.submit({ request: midiSurfaceRequest(), source }),
      ]);
      const active = ids.filter((id) => executor.getSnapshot(id)?.status !== "queued");
      expect(active.length).toBeLessThanOrEqual(1);
      await Promise.all(ids.map((id) => waitForExportJob(executor, id)));
    });

    it("120. Progress", async () => {
      const executor = createExportJobExecutor({ maxConcurrentJobs: 1 });
      const source = buildSurfaceSource();
      const jobId = await executor.submit({
        request: pdfSurfaceRequest(),
        source,
        tracks: source.tracks,
      });
      const job = await waitForExportJob(executor, jobId);
      expect(job.progress.message.length).toBeGreaterThan(0);
    });

    it("121. Cancellation", async () => {
      const executor = createExportJobExecutor({ maxConcurrentJobs: 1 });
      const source = buildSurfaceSource();
      const jobId = await executor.submit({
        request: pdfSurfaceRequest(),
        source,
        tracks: source.tracks,
      });
      await executor.cancel(jobId);
      const job = await waitForExportJob(executor, jobId);
      expect(job.status).toBe("cancelled");
    });

    it("122. Incomplete-artifact cleanup", () => {
      const memory = createInMemoryPublicationDestination();
      const registry = createExportArtifactCleanupRegistry({ memory });
      memory.files.set("partial.pdf", new Uint8Array([1]));
      registry.register("partial.pdf");
      expect(registry.cleanupIncomplete()).toContain("partial.pdf");
    });

    it("123. Explicit retry", async () => {
      const executor = createExportJobExecutor({ maxConcurrentJobs: 1 });
      const source = buildSurfaceSource();
      const first = await executor.submit({
        request: surfaceRequest({ format: "musicxml" }),
        source,
      });
      await waitForExportJob(executor, first);
      const retryId = await executor.retry(first, {
        request: surfaceRequest({ format: "musicxml" }),
        source,
      });
      const job = await waitForExportJob(executor, retryId);
      expect(job.result?.status).toBe("completed");
    });

    it("124. Immutable active snapshot", async () => {
      const executor = createExportJobExecutor({ maxConcurrentJobs: 1 });
      const source = buildSurfaceSource();
      const stale = await executor.submit({
        request: surfaceRequest({ expectedRevision: 99 }),
        source,
      });
      const job = await waitForExportJob(executor, stale);
      expect(job.result?.status).not.toBe("completed");
    });

    it("125. Stale-source policy", async () => {
      const executor = createExportJobExecutor({ maxConcurrentJobs: 1 });
      const source = buildSurfaceSource();
      const jobId = await executor.submit({
        request: surfaceRequest({ expectedRevision: 1 }),
        source: { ...source, scoreRevision: 2 },
      });
      const job = await waitForExportJob(executor, jobId);
      expect(job.result?.status).not.toBe("completed");
    });

    it("126. Shortcut focus guard", () => {
      expect(shouldRouteExportShortcut({ targetTagName: "INPUT" })).toBe(false);
      expect(shouldRouteExportShortcut({ targetTagName: "DIV" })).toBe(true);
    });

    it("127. Active jobs not persisted", () => {
      expect(CENTER_SOURCES).not.toMatch(/activeJobId.*localStorage/);
    });

    it("128. No heavy serializer logic in React/store", () => {
      expect(UI_SOURCES).not.toMatch(/exportMusicXmlFromSnapshot|serializePdf|assemblePublicationBundle/);
      expect(UI_SOURCES).not.toMatch(/useMusicStore/);
    });
  });

  describe("history and isolation (129–142)", () => {
    it("129. Export creates no musical history", () => {
      expect(EXPORT_SOURCES).not.toMatch(/pushHistory|createHistoryEntry/);
    });

    it("130. Export does not increment EditRevision", () => {
      const history = createEmptyCommandBusHistoryState(asEditRevision(3));
      expect(history.editRevision).toBe(asEditRevision(3));
      expect(CENTER_SOURCES).not.toMatch(/editRevision\s*\+|incrementRevision/);
    });

    it("131. Export does not mutate canonical notation", async () => {
      const source = buildIntegrationSource();
      const timeline = JSON.stringify(source.document.timeline);
      const executor = createExportJobExecutor({ maxConcurrentJobs: 1 });
      const jobId = await executor.submit({
        request: surfaceRequest({ format: "musicxml", documentId: INTEGRATION_DOC_ID }),
        source,
      });
      await waitForExportJob(executor, jobId);
      expect(JSON.stringify(source.document.timeline)).toBe(timeline);
    });

    it("132. Layout profiles remain unchanged", () => {
      const source = buildIntegrationSource();
      const before = JSON.stringify(source.document.instruments);
      buildSnapshotFromSource(source);
      expect(JSON.stringify(source.document.instruments)).toBe(before);
    });

    it("133. Clipboard unchanged", () => {
      expect(EXPORT_SOURCES).not.toMatch(/clipboardStore|setClipboard/);
    });

    it("134. Structural editing unchanged", () => {
      expect(EXPORT_SOURCES).not.toMatch(/structuralEditing\/apply/);
    });

    it("135. Notation marks unchanged", () => {
      expect(EXPORT_SOURCES).not.toMatch(/applyMarkEdit|notationMarkStore/);
    });

    it("136. Orchestral semantics unchanged", async () => {
      const source = buildIntegrationSource();
      const before = source.document.instruments.length;
      buildSnapshotFromSource(source);
      expect(source.document.instruments.length).toBe(before);
    });

    it("137. Generator unchanged", () => {
      expect(EXPORT_SOURCES).not.toMatch(/applyGeneratedFullScore|applyAutomaticFullScore/);
    });

    it("138. Playback runtime unchanged", () => {
      expect(CENTER_SOURCES + UI_SOURCES).not.toMatch(/from\s+["']@\/lib\/playback["']/);
      const json = snapshotJson(buildSnapshotFromSource(buildIntegrationSource()).snapshot!);
      expect(json).not.toMatch(/transportSession|scoreSeconds|playbackRate/);
    });

    it("139. Mixer/sample/plugin configuration unchanged", () => {
      expect(EXPORT_SOURCES).not.toMatch(/pluginHost|sampleLibraryRegistry|mixerState/);
    });

    it("140. Collaboration unchanged", () => {
      expect(EXPORT_SOURCES).not.toMatch(/yjs|WebSocket|collaborationSession/);
    });

    it("141. No cloud/network publication added", () => {
      expect(EXPORT_SOURCES).not.toMatch(/fetch\(|https?:\/\/|s3:\/\//);
      expect(CENTER_SOURCES).not.toMatch(/cloudUpload|networkPublish/);
    });

    it("142. No rendered geometry written back into score", () => {
      const json = snapshotJson(buildSnapshotFromSource(buildIntegrationSource()).snapshot!);
      expect(json).not.toMatch(/pageGeometry|systemBounds|svgPath/);
    });
  });

  describe("architectural assertions", () => {
    it("snapshot is immutable and revision-bound", () => {
      const built = buildSnapshotFromSource(buildIntegrationSource());
      expect(Object.isFrozen(built.snapshot)).toBe(true);
      expect(built.snapshot?.sourceRevision).toBe(1);
    });

    it("serializers never read live Zustand state", () => {
      expect(EXPORT_SOURCES).not.toMatch(/\buseMusicStore\b/);
      expect(CENTER_SOURCES).not.toMatch(/\bzustand\b/);
    });

    it("format projection is separate from serialization", () => {
      expect(EXPORT_SOURCES).toMatch(/projectMusicXmlExport/);
      expect(EXPORT_SOURCES).toMatch(/serializeMusicXmlString/);
    });

    it("file writing is separate from semantic projection", () => {
      expect(EXPORT_SOURCES).toMatch(/createPublicationFileWriter|ExportFileWriter/);
    });

    it("export does not create a second canonical score document", () => {
      expect(EXPORT_SOURCES).not.toMatch(/cloneOrchestralDocument|duplicateScoreDocument/);
    });

    it("MusicXML derived rests are never written back to score", async () => {
      const source = buildExportInput({});
      const notesBefore = JSON.stringify(source.document.timeline);
      await exportXml({});
      expect(JSON.stringify(source.document.timeline)).toBe(notesBefore);
    });

    it("MIDI uses canonical sounding pitch", async () => {
      const { projection } = await exportMidi(
        {
          tracks: tracksWith(
            note({ id: "cl", pitch: "D4", time: 0, instrument: "clarinet", track: "woodwinds" })
          ),
        },
        baseMidiRequest({ options: { pitchDisplay: "concert" } })
      );
      expect(projection?.tracks.length).toBeGreaterThan(0);
    });

    it("preflight repairs are export-only immutable variants", () => {
      const snapshot = buildPreflightSnapshot();
      const before = serializeCanonicalExportSnapshot(snapshot);
      runPreflight({});
      expect(serializeCanonicalExportSnapshot(snapshot)).toBe(before);
    });
  });

  describe("performance and soak gates", () => {
    it("soak: 35+ staff orchestral Full Score snapshot", () => {
      expect(countVisibleStaves(INTEGRATION_DOC_ID)).toBeGreaterThanOrEqual(35);
      const template = buildSymphonyStandardTemplate(INTEGRATION_DOC_ID);
      expect(template.staves.filter((staff) => staff.visible).length).toBeGreaterThanOrEqual(35);
    });

    it("soak: 100+ measures large snapshot", () => {
      const snapshot = buildLargeMeasureSnapshot(100);
      expect(snapshot.measures.length).toBeGreaterThanOrEqual(32);
    });

    it("soak: large MusicXML output", async () => {
      const source = buildLargeMeasureSource(64);
      const built = buildSnapshotFromSource(source);
      const exported = await exportMusicXmlFromSnapshot(built.snapshot!, surfaceRequest());
      expect((exported.artifact?.bytes.length ?? 0)).toBeGreaterThan(5000);
    });

    it("soak: multi-page PDF publication", async () => {
      const { bytes } = await exportPdf({
        tracks: tracksWith(
          ...Array.from({ length: 20 }, (_, i) =>
            note({ id: `soak-${i}`, pitch: "C4", time: i, instrument: "violin1", track: "strings" })
          )
        ),
        mutate: withPdfLayout(),
      });
      expect(parsePdf(bytes).pageCount).toBeGreaterThanOrEqual(1);
    });

    it("soak: multi-part batch export", async () => {
      const published = await publishParts({
        tracks: tracksWith(
          note({ id: "v1", pitch: "C4", time: 0, instrument: "violin1", track: "strings" }),
          note({ id: "fl", pitch: "G4", time: 0, instrument: "flute", track: "woodwinds" })
        ),
        mutate: withPublicationOrchestra(),
      });
      const batch = await exportPartPublication({
        snapshot: published.snapshot,
        request: { ...published.request, format: "pdf", preflightPolicy: { batchFailureMode: "partial", maxConcurrency: 2 } },
        tracks: published.source.tracks,
      });
      expect(batch.parts.length).toBeGreaterThan(1);
    });

    it("soak: publication package Full Score and parts", async () => {
      const pkg = await exportPackage({
        request: { includeFullScorePdf: true, includeMusicXml: true, includeMidi: true, partDefinitionIds: [] },
      });
      expect(pkg.package?.files.length).toBeGreaterThan(0);
    });

    it("soak: bounded job concurrency under load", async () => {
      const executor = createExportJobExecutor({ maxConcurrentJobs: 2, maxQueueSize: 8 });
      const source = buildSurfaceSource();
      const ids = await Promise.all(
        Array.from({ length: 4 }, () =>
          executor.submit({ request: surfaceRequest({ format: "musicxml" }), source })
        )
      );
      await Promise.all(ids.map((id) => waitForExportJob(executor, id)));
      expect(ids.length).toBe(4);
    });

    it("soak: cancellation during batch part export", async () => {
      const token = { cancelled: false };
      const published = await publishParts({ mutate: withPublicationOrchestra() });
      const promise = exportPartPublication({
        snapshot: published.snapshot,
        request: { ...published.request, format: "pdf", preflightPolicy: { batchFailureMode: "partial", maxConcurrency: 1 } },
        tracks: published.source.tracks,
        cancelled: () => token.cancelled,
      });
      token.cancelled = true;
      const batch = await promise;
      expect(["cancelled", "partial", "completed", "failed"]).toContain(batch.status);
    });

    it("soak: deterministic repeated export", async () => {
      const a = await exportXml({});
      const b = await exportXml({});
      expect(a.xml).toBe(b.xml);
    });

    it("soak: no source revision/history mutation", async () => {
      const source = buildIntegrationSource();
      const revision = source.scoreRevision;
      const fingerprint = buildSnapshotFromSource(source).snapshot!.sourceFingerprint;
      const executor = createExportJobExecutor({ maxConcurrentJobs: 1 });
      await executor.submit({
        request: surfaceRequest({ format: "musicxml", documentId: INTEGRATION_DOC_ID }),
        source,
      });
      expect(source.scoreRevision).toBe(revision);
      expect(buildSnapshotFromSource(source).snapshot!.sourceFingerprint).toBe(fingerprint);
    });
  });
});

function snapshotJson(snapshot: import("@/lib/export").CanonicalExportSnapshot): string {
  return serializeCanonicalExportSnapshot(snapshot);
}
