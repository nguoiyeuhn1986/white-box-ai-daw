/**
 * Phase 7.8 — Export validation test harness.
 */

import {
  buildCanonicalExportSnapshot,
  exportCompressedMusicXml,
  exportMusicXmlFromSnapshot,
  exportPdfFromSnapshot,
  exportPublicationPackage,
  exportStandardMidiFromSnapshot,
  normalizeScoreExportRequest,
  projectMusicXmlExport,
  serializeMusicXmlString,
  validateCrossFormatConsistency,
  validateExportArtifact,
  type CanonicalExportSnapshot,
  type ScoreExportRequest,
} from "@/lib/export";
import {
  baseMusicXmlRequest,
  buildExportInput,
  buildSnapshot,
  note,
  tracksWith,
} from "@/lib/export/musicxml/__tests__/fixtures";
import { baseMidiRequest, exportMidi } from "@/lib/export/midi/__tests__/fixtures";
import {
  basePdfRequest,
  exportPdf,
  withPdfLayout,
} from "@/lib/export/pdf/__tests__/fixtures";
import {
  basePackageRequest,
  buildPackageSnapshotFromSource,
  buildPublicationSource,
  exportPackage,
  partIds,
} from "@/lib/export/publicationPackage/__tests__/fixtures";
import { withPublicationOrchestra } from "@/lib/export/partPublication/__tests__/fixtures";
import { asSlurRelationId } from "@/types/notationSlur";
import { asTieRelationId } from "@/types/notationTie";

export const VALIDATION_DOC_ID = "phase78-validation";

export function baseValidationRequest(
  overrides: Partial<ScoreExportRequest> = {}
): ScoreExportRequest {
  return baseMusicXmlRequest({
    documentId: VALIDATION_DOC_ID,
    ...overrides,
  });
}

export async function exportValidationMusicXml(
  options: Parameters<typeof buildExportInput>[0] = {}
) {
  const source = buildExportInput({
    documentId: VALIDATION_DOC_ID,
    ...options,
  });
  const request = baseValidationRequest();
  const built = buildCanonicalExportSnapshot({ source, request });
  const exported = await exportMusicXmlFromSnapshot(built.snapshot!, request);
  return {
    source,
    snapshot: built.snapshot!,
    projection: exported.projection!,
    bytes: exported.artifact!.bytes,
    xml: new TextDecoder().decode(exported.artifact!.bytes),
    request,
  };
}

export async function exportValidationMidi(
  options: Parameters<typeof buildExportInput>[0] = {}
) {
  return exportMidi(
    { documentId: VALIDATION_DOC_ID, ...options },
    baseMidiRequest({ documentId: VALIDATION_DOC_ID })
  );
}

export async function exportValidationPdf(
  options: Parameters<typeof buildExportInput>[0] = {}
) {
  return exportPdf(
    {
      documentId: VALIDATION_DOC_ID,
      ...options,
      mutate: (input) => {
        withPdfLayout()(input as never);
        options.mutate?.(input);
      },
    },
    basePdfRequest({ documentId: VALIDATION_DOC_ID })
  );
}

export async function exportValidationPackage() {
  return exportPackage({
    request: {
      includeFullScorePdf: true,
      includeMusicXml: true,
      includeMidi: true,
      partDefinitionIds: [],
    },
  });
}

export function buildLargeMeasureSnapshot(measureCount = 32): CanonicalExportSnapshot {
  const notes = Array.from({ length: measureCount }, (_, index) =>
    note({
      id: `lm-${index}`,
      pitch: "C4",
      time: index * 4,
      instrument: "violin1",
      track: "strings",
    })
  );
  return buildSnapshot(
    {
      documentId: VALIDATION_DOC_ID,
      tracks: tracksWith(...notes),
      mutate: withPublicationOrchestra(),
    },
    baseValidationRequest()
  );
}

export function buildManyTrackSnapshot(): CanonicalExportSnapshot {
  const notes = [
    note({ id: "mt-v1", pitch: "C4", time: 0, instrument: "violin1", track: "strings" }),
    note({ id: "mt-v2", pitch: "D4", time: 0, instrument: "violin2", track: "strings" }),
    note({ id: "mt-va", pitch: "E4", time: 0, instrument: "viola", track: "strings" }),
    note({ id: "mt-vc", pitch: "F3", time: 0, instrument: "cello", track: "strings" }),
    note({ id: "mt-fl", pitch: "G4", time: 0, instrument: "flute", track: "woodwinds" }),
    note({ id: "mt-ob", pitch: "A4", time: 0, instrument: "oboe", track: "woodwinds" }),
  ];
  return buildSnapshot(
    {
      documentId: VALIDATION_DOC_ID,
      tracks: tracksWith(...notes),
      mutate: withPublicationOrchestra(),
    },
    baseMidiRequest({ documentId: VALIDATION_DOC_ID })
  );
}

export function tieSlurMutate(input: {
  document: import("@/types/orchestralScore").OrchestralScoreDocument;
}) {
  const inst = input.document.instruments.find((i) => i.legacyTrackId === "violin1")!;
  input.document.ties = {
    ties: {
      tie1: {
        relation: "tie",
        id: asTieRelationId("tie1"),
        instrumentId: inst.id,
        voiceId: "voice-1" as never,
        fromNoteId: "rt-n1" as never,
        toNoteId: "rt-n2" as never,
        placement: "auto",
        origin: "explicit",
      },
    },
  } as never;
  input.document.slurs = {
    slurs: {
      slur1: {
        relation: "slur",
        id: asSlurRelationId("slur1"),
        instrumentId: inst.id,
        voiceId: "voice-1" as never,
        fromNoteId: "rt-n1" as never,
        toNoteId: "rt-n2" as never,
        placement: "auto",
        origin: "explicit",
      },
    },
  } as never;
}

export {
  buildCanonicalExportSnapshot,
  exportCompressedMusicXml,
  exportPublicationPackage,
  projectMusicXmlExport,
  serializeMusicXmlString,
  validateCrossFormatConsistency,
  validateExportArtifact,
  basePackageRequest,
  buildPackageSnapshotFromSource,
  buildPublicationSource,
  partIds,
};
