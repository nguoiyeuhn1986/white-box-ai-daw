/**
 * Phase 7.7 — Publication package test harness.
 */

import {
  asExportRequestId,
  asExportSnapshotId,
  asPublicationPackageRequestId,
  buildCanonicalExportSnapshot,
  buildPublicationPackageManifest,
  exportCompressedMusicXml,
  exportPublicationPackage,
  normalizePublicationMetadata,
  normalizeScoreExportRequest,
  projectMusicXmlCredits,
  projectMidiTextMetaEvents,
  projectPdfCredits,
  runPublicationPreflight,
  type CanonicalExportSnapshot,
  type PublicationBundleRequest,
  type PublicationMetadataOverrides,
} from "@/lib/export";
import {
  baseMusicXmlRequest,
  buildExportInput,
  buildSnapshot,
  note,
  tracksWith,
} from "@/lib/export/musicxml/__tests__/fixtures";
import {
  PDF_PROFILE_ID,
  PDF_TEMPLATE_A4,
  withPdfLayout,
} from "@/lib/export/pdf/__tests__/fixtures";
import { parsePdf } from "@/lib/export/pdf";
import { parseStandardMidi } from "@/lib/export/midi";
import {
  buildPublicationSnapshot,
  buildPublicationSnapshotFromSource,
  buildPublicationSource,
  PUB_DOC_ID,
  withPublicationOrchestra,
} from "@/lib/export/partPublication/__tests__/fixtures";
import type { PartDefinitionId } from "@/lib/instrumentTopology/partDefinitionTypes";
import { serializeMusicXmlString } from "@/lib/export/musicxml";
import { applyMusicXmlPublicationCredits } from "@/lib/export/publicationPackage/applyPublicationCredits";

export const PACKAGE_DOC_ID = PUB_DOC_ID;
export const PACKAGE_REQUEST_ID = asPublicationPackageRequestId("pub-pkg-req-77");

export function basePackageRequest(
  overrides: Partial<PublicationBundleRequest> = {}
): PublicationBundleRequest {
  const snapshot = buildPackageSnapshot();
  return Object.freeze({
    id: PACKAGE_REQUEST_ID,
    exportSnapshotId: snapshot.id,
    includeFullScorePdf: true,
    partDefinitionIds: [],
    includeMusicXml: false,
    includeMidi: false,
    includePreflightReport: false,
    ...overrides,
  });
}

export function buildPackageSnapshot(
  options: Parameters<typeof buildExportInput>[0] = {}
): CanonicalExportSnapshot {
  return buildPublicationSnapshot(options);
}

export function buildPackageSnapshotFromSource(
  source: ReturnType<typeof buildPublicationSource>
): CanonicalExportSnapshot {
  const built = buildCanonicalExportSnapshot({
    source,
    request: normalizeScoreExportRequest({
      ...baseMusicXmlRequest({
        documentId: PACKAGE_DOC_ID,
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
      }),
    }),
  });
  if (!built.snapshot) {
    throw new Error(
      built.diagnostics.map((diagnostic) => diagnostic.message).join("; ")
    );
  }
  return built.snapshot;
}

export function metadataOverrides(
  overrides: PublicationMetadataOverrides
): PublicationMetadataOverrides {
  return overrides;
}

export async function exportPackage(
  options: {
    snapshot?: CanonicalExportSnapshot;
    request?: Partial<PublicationBundleRequest>;
    tracks?: ReturnType<typeof tracksWith>;
    mutate?: Parameters<typeof buildExportInput>[0]["mutate"];
  } = {}
) {
  const source = buildPublicationSource({
    documentId: PACKAGE_DOC_ID,
    tracks:
      options.tracks ??
      tracksWith(
        note({
          id: "pkg-n1",
          pitch: "C4",
          time: 0,
          instrument: "violin1",
          track: "strings",
        })
      ),
    mutate: (input) => {
      withPdfLayout()(input as never);
      withPublicationOrchestra()(input);
      options.mutate?.(input);
    },
  });
  const snapshot = options.snapshot ?? buildPackageSnapshotFromSource(source);
  const request = basePackageRequest({
    exportSnapshotId: snapshot.id,
    ...options.request,
  });
  const preflight = options.request?.includePreflightReport
    ? runPublicationPreflight({
        snapshot,
        request: normalizeScoreExportRequest({
          ...baseMusicXmlRequest({
            documentId: PACKAGE_DOC_ID,
            format: "pdf",
            scope: { type: "fullScore" },
          }),
        }),
      })
    : undefined;
  return exportPublicationPackage({
    snapshot,
    request,
    preflightReport: preflight ?? undefined,
  });
}

export function normalizedMetadata(
  overrides?: PublicationMetadataOverrides,
  snapshot?: CanonicalExportSnapshot
) {
  return normalizePublicationMetadata({
    snapshot: snapshot ?? buildPackageSnapshot(),
    overrides,
  });
}

export function musicXmlWithCredits(
  overrides?: PublicationMetadataOverrides,
  snapshot?: CanonicalExportSnapshot
) {
  const metadata = normalizedMetadata(overrides, snapshot).metadata;
  const credits = projectMusicXmlCredits({ metadata });
  const baseSnapshot = snapshot ?? buildPackageSnapshot();
  const projected = buildSnapshot(
    {
      documentId: PACKAGE_DOC_ID,
      mutate: withPublicationOrchestra(),
    },
    baseMusicXmlRequest({ documentId: PACKAGE_DOC_ID })
  );
  const exported = applyMusicXmlPublicationCredits({
    projection: {
      version: "4.0",
      work: { workTitle: baseSnapshot.metadata.title },
      identification: {
        title: baseSnapshot.metadata.title,
        composer: baseSnapshot.metadata.composer,
      },
      partList: [],
      parts: [],
      diagnostics: [],
    },
    metadata,
  });
  return { metadata, credits, xml: serializeMusicXmlString(exported) };
}

export function pdfCredits(overrides?: PublicationMetadataOverrides) {
  const metadata = normalizedMetadata(overrides).metadata;
  return projectPdfCredits({ metadata });
}

export function midiMetaEvents(overrides?: PublicationMetadataOverrides) {
  const metadata = normalizedMetadata(overrides).metadata;
  return projectMidiTextMetaEvents({ metadata });
}

export function partIds(
  snapshot: CanonicalExportSnapshot,
  ...templateKeys: string[]
): PartDefinitionId[] {
  return templateKeys.map((templateKey) => {
    const instrument = snapshot.instruments.find(
      (entry) => entry.templateKey === templateKey
    );
    if (!instrument) {
      throw new Error(`Instrument not found for template: ${templateKey}`);
    }
    const part = snapshot.parts.find((entry) =>
      entry.instrumentIds.some((id) => String(id) === String(instrument.id))
    );
    if (!part) {
      throw new Error(`Part not found for template: ${templateKey}`);
    }
    return part.id;
  });
}

export {
  buildPublicationSource,
  parsePdf,
  parseStandardMidi,
  buildPublicationPackageManifest,
};
