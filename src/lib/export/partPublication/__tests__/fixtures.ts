/**
 * Phase 7.5 — Part publication test harness.
 */

import {
  asExportRequestId,
  asExportSnapshotId,
  asPartPublicationRequestId,
  buildCanonicalExportSnapshot,
  buildPartPublicationPlan,
  exportPartPublication,
  listDeterministicPartExportRequests,
  normalizePartPublicationRequest,
  resolvePartPublicationProjection,
  type CanonicalExportSnapshot,
  type PartPublicationRequest,
  type ScoreExportRequest,
} from "@/lib/export";
import {
  baseMusicXmlRequest,
  buildExportInput,
  buildSnapshot,
  note,
  tracksWith,
} from "@/lib/export/musicxml/__tests__/fixtures";
import {
  pageTemplateA4,
  PDF_PROFILE_ID,
  PDF_TEMPLATE_A4,
} from "@/lib/export/pdf/__tests__/fixtures";
import { asCueDirectiveId } from "@/lib/instrumentTopology/cueDirectiveTypes";
import { asCanonicalInstrumentId } from "@/lib/instrumentTopology/types";
import {
  buildDefaultPartDefinitions,
} from "@/lib/instrumentTopology/resolvePartDefinition";
import { partDescriptorIdForInstrument } from "@/lib/instrumentTopology/partDefinitionTypes";
import type { PartDefinitionId } from "@/lib/instrumentTopology/partDefinitionTypes";
import {
  asInstrumentChangeEventId,
  asInstrumentDoublingId,
} from "@/lib/instrumentTopology/doublingChangeTypes";
import {
  asPercussionMapId,
  asPercussionSoundId,
} from "@/lib/instrumentTopology/percussionMapTypes";
import {
  asLayoutProfileId,
  asMeasureId,
  asStaffId,
  type InstrumentDefinition,
  type OrchestralScoreDocument,
} from "@/types/orchestralScore";
import type { LayoutProfile } from "@/lib/engravingLayoutEditing/types";

export const PUB_DOC_ID = "phase75-export";
export const PUB_SNAPSHOT_REQUEST = asExportRequestId("export-req-75-full");

export function instrumentByTemplate(
  document: OrchestralScoreDocument,
  templateKey: string
): InstrumentDefinition {
  const found = document.instruments.find((inst) => inst.templateKey === templateKey);
  if (!found) {
    throw new Error(`Instrument not found: ${templateKey}`);
  }
  return found;
}

export function partIdForTemplate(
  document: OrchestralScoreDocument,
  templateKey: string
): PartDefinitionId {
  const instrument = instrumentByTemplate(document, templateKey);
  return partDescriptorIdForInstrument(instrument.id) as PartDefinitionId;
}

export function staffForInstrument(
  document: OrchestralScoreDocument,
  templateKey: string,
  staffIndex = 0
) {
  const instrument = instrumentByTemplate(document, templateKey);
  const staff = document.staves.find(
    (entry) =>
      String(entry.instrumentId) === String(instrument.id) &&
      entry.staffIndex === staffIndex
  );
  if (!staff) throw new Error(`Staff not found for ${templateKey}`);
  return staff;
}

function partLayoutProfile(
  instrument: InstrumentDefinition,
  pageTemplateId = PDF_TEMPLATE_A4
): LayoutProfile {
  return Object.freeze({
    id: asLayoutProfileId(`part-layout:${String(instrument.id)}`),
    kind: "part" as const,
    name: `${instrument.displayName} Part`,
    target: { type: "part" as const, projectInstrumentId: instrument.id },
    pageTemplateId,
    enabled: true,
  });
}

function fullScoreProfile(): LayoutProfile {
  return Object.freeze({
    id: PDF_PROFILE_ID,
    kind: "fullScore" as const,
    name: "Full Score",
    target: { type: "fullScore" as const },
    pageTemplateId: PDF_TEMPLATE_A4,
    enabled: true,
  });
}

export function withPublicationOrchestra(
  mutate?: (input: {
    document: OrchestralScoreDocument;
    tracks: import("@/types/music").Tracks;
  }) => void
) {
  return (input: {
    document: OrchestralScoreDocument;
    tracks: import("@/types/music").Tracks;
  }) => {
    input.document.title = "Symphony No. 1";
    input.document.composer = "Test Composer";
    input.document.partDefinitions = buildDefaultPartDefinitions({
      instruments: input.document.instruments,
      staves: input.document.staves,
      instrumentDoublings: input.document.instrumentDoublings,
      partDefinitions: input.document.partDefinitions,
      layoutProfiles: input.document.layoutProfiles,
    });
    input.document.layoutProfiles = [
      fullScoreProfile(),
      ...input.document.instruments.map((instrument) =>
        partLayoutProfile(instrument)
      ),
    ];
    input.document.pageTemplates = [pageTemplateA4()];
    mutate?.(input);
  };
}

export function baseFullScoreRequest(
  overrides: Partial<ScoreExportRequest> = {}
): ScoreExportRequest {
  return baseMusicXmlRequest({
    id: PUB_SNAPSHOT_REQUEST,
    documentId: PUB_DOC_ID,
    format: "pdf",
    scope: { type: "fullScore" },
    options: {
      pitchDisplay: "concert",
      pdf: {
        layoutProfileId: String(PDF_PROFILE_ID),
        pageTemplateId: String(PDF_TEMPLATE_A4),
        embedFonts: true,
        deterministicDate: "20260101000000",
      },
    },
    ...overrides,
  });
}

export function buildPublicationSource(
  options: Parameters<typeof buildExportInput>[0] = {}
) {
  return buildExportInput({
    documentId: PUB_DOC_ID,
    ...options,
    mutate: withPublicationOrchestra(options.mutate as never),
  });
}

export function buildPublicationSnapshotFromSource(
  source: ReturnType<typeof buildPublicationSource>
): CanonicalExportSnapshot {
  const built = buildCanonicalExportSnapshot({
    source,
    request: baseFullScoreRequest(),
  });
  if (!built.snapshot) {
    throw new Error(
      `Snapshot build failed: ${built.diagnostics.map((d) => d.message).join("; ")}`
    );
  }
  return built.snapshot;
}

export function buildPublicationSnapshot(
  options: Parameters<typeof buildExportInput>[0] = {}
): CanonicalExportSnapshot {
  return buildSnapshot(
    {
      documentId: PUB_DOC_ID,
      ...options,
      mutate: withPublicationOrchestra(options.mutate as never),
    },
    baseFullScoreRequest()
  );
}

export function basePublicationRequest(
  partDefinitionIds: readonly PartDefinitionId[],
  overrides: Partial<PartPublicationRequest> = {}
): PartPublicationRequest {
  const snapshot = buildPublicationSnapshot();
  return normalizePartPublicationRequest({
    id: asPartPublicationRequestId("part-pub-req-75"),
    exportSnapshotId: snapshot.id,
    partDefinitionIds,
    format: "both",
    filenamePolicy: {
      movementLabel: "I",
      includeMovement: true,
      includeWorkTitle: true,
      maxFilenameLength: 120,
      unicodeNormalization: "NFC",
      duplicateResolution: "suffix",
    },
    preflightPolicy: {
      batchFailureMode: "strict",
      maxConcurrency: 4,
    },
    ...overrides,
  });
}

export async function publishParts(
  options: Parameters<typeof buildExportInput>[0] = {},
  request?: PartPublicationRequest
) {
  const source = buildExportInput({
    documentId: PUB_DOC_ID,
    ...options,
    mutate: withPublicationOrchestra(options.mutate as never),
  });
  const snapshot = buildCanonicalExportSnapshot({
    source,
    request: baseFullScoreRequest(),
  }).snapshot!;
  const req =
    request ??
    basePublicationRequest(
      snapshot.parts.map((part) => part.id),
      { exportSnapshotId: snapshot.id }
    );
  const result = await exportPartPublication({
    snapshot,
    request: req,
    tracks: source.tracks,
  });
  return { source, snapshot, request: req, result };
}

export function projectPart(
  templateKey: string,
  options: Parameters<typeof buildExportInput>[0] = {}
) {
  const source = buildExportInput({
    documentId: PUB_DOC_ID,
    ...options,
    mutate: withPublicationOrchestra(options.mutate as never),
  });
  const snapshot = buildCanonicalExportSnapshot({
    source,
    request: baseFullScoreRequest(),
  }).snapshot!;
  const partId = partIdForTemplate(source.document, templateKey);
  return resolvePartPublicationProjection({
    snapshot,
    partDefinitionId: partId,
    tracks: source.tracks,
  });
}

export {
  note,
  tracksWith,
  buildExportInput,
};
