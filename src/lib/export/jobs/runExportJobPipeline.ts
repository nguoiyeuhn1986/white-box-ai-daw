/**
 * Phase 7.9 — Export job pipeline (snapshot → preflight → serialize → write).
 */

import { buildCanonicalExportSnapshot } from "@/lib/export/buildCanonicalExportSnapshot";
import {
  EXPORT_DIAGNOSTIC_CODES,
  exportDiagnostic,
  sortExportDiagnostics,
  type ExportDiagnostic,
} from "@/lib/export/diagnostics";
import { exportMusicXmlFromSnapshot } from "@/lib/export/musicxml";
import { exportStandardMidiFromSnapshot } from "@/lib/export/midi";
import { exportPdfFromSnapshot } from "@/lib/export/pdf";
import {
  asPartPublicationRequestId,
  exportPartPublication,
  normalizePartPublicationRequest,
} from "@/lib/export/partPublication";
import {
  exportCompressedMusicXml,
  exportPublicationPackage,
} from "@/lib/export/publicationPackage";
import { createPublicationFileWriter } from "@/lib/export/publicationPackage/publicationFileWriter";
import { runPublicationPreflight } from "@/lib/export/publicationPreflight";
import type {
  ExportArtifactDescriptor,
  ExportJobResult,
  ExportManifest,
  ExportSerializedArtifact,
  ScoreExportRequest,
} from "@/lib/export/types";
import type { ExportJobId } from "./identity";
import {
  ExportJobCancelledError,
  throwIfExportCancelled,
} from "./cancellation";
import { exportJobProgress } from "./progress";
import type {
  ExportJobPipelineHooks,
  ExportJobSubmitInput,
  ExportWarningPolicy,
} from "./types";

function requiresPreflight(request: ScoreExportRequest): boolean {
  return request.format === "pdf" || request.format === "publicationPackage";
}

function preflightBlocked(
  diagnostics: readonly ExportDiagnostic[]
): boolean {
  return diagnostics.some(
    (entry) =>
      entry.severity === "error" &&
      (entry.code.startsWith("PREFLIGHT_") ||
        entry.code === EXPORT_DIAGNOSTIC_CODES.PUBLICATION_BATCH_REJECTED)
  );
}

function warningConfirmationRequired(input: {
  warningPolicy?: ExportWarningPolicy;
  diagnostics: readonly ExportDiagnostic[];
}): boolean {
  if (!input.warningPolicy?.requireConfirmation) return false;
  if (input.warningPolicy.acknowledged) return false;
  return input.diagnostics.some((entry) => entry.severity === "warning");
}

function artifactDescriptor(
  artifact: ExportSerializedArtifact
): ExportArtifactDescriptor {
  return Object.freeze({
    role: "primary",
    format: artifact.format,
    filenameHint: artifact.filenameHint,
    byteLength: artifact.bytes.byteLength,
  });
}

async function serializeRequest(input: {
  snapshot: NonNullable<
    Awaited<ReturnType<typeof buildCanonicalExportSnapshot>>["snapshot"]
  >;
  submit: ExportJobSubmitInput;
  hooks: ExportJobPipelineHooks;
}): Promise<{
  artifacts: ExportSerializedArtifact[];
  diagnostics: ExportDiagnostic[];
  manifest?: ExportManifest;
}> {
  const { request } = input.submit;
  const diagnostics: ExportDiagnostic[] = [];
  const artifacts: ExportSerializedArtifact[] = [];

  throwIfExportCancelled(input.hooks.cancellation);
  input.hooks.onProgress(
    exportJobProgress({
      stage: "serializing",
      message: `Serializing ${request.format}`,
    })
  );

  if (request.format === "musicxml") {
    const exported = await exportMusicXmlFromSnapshot(input.snapshot, request);
    diagnostics.push(...exported.diagnostics);
    if (exported.artifact) artifacts.push(exported.artifact);
    return { artifacts, diagnostics };
  }

  if (request.format === "compressedMusicxml") {
    const exported = await exportCompressedMusicXml({
      snapshot: input.snapshot,
      request,
      metadataOverrides: input.submit.publicationBundle?.metadataOverrides,
      metadataPolicy: input.submit.publicationBundle?.metadataPolicy,
      encodingDate: input.submit.publicationBundle?.packageOptions
        ?.reproducibleTimestamp,
    });
    diagnostics.push(...exported.diagnostics);
    if (exported.artifact) artifacts.push(exported.artifact);
    return { artifacts, diagnostics };
  }

  if (request.format === "midi") {
    const exported = await exportStandardMidiFromSnapshot(input.snapshot, request);
    diagnostics.push(...exported.diagnostics);
    if (exported.artifact) artifacts.push(exported.artifact);
    return { artifacts, diagnostics };
  }

  if (request.format === "pdf" && request.scope.type === "partSet" && request.scope.partDefinitionIds.length > 1) {
    const partIds = request.scope.partDefinitionIds;
    const publicationRequest = normalizePartPublicationRequest({
      id: asPartPublicationRequestId(`export-job:${String(request.id)}`),
      exportSnapshotId: input.snapshot.id,
      partDefinitionIds: partIds,
      format: "pdf",
      filenamePolicy: {},
      preflightPolicy: { batchFailureMode: "partial", maxConcurrency: 1 },
    });
    const batch = await exportPartPublication({
      snapshot: input.snapshot,
      request: publicationRequest,
      tracks: input.submit.tracks,
      cancelled: () => input.hooks.cancellation.cancelled,
      onPartProgress: (completed, total) => {
        input.hooks.onProgress(
          exportJobProgress({
            stage: "serializing",
            message: `${completed}/${total} PDFs serialized`,
            completedUnits: completed,
            totalUnits: total,
            unitLabel: "pdfs",
          })
        );
      },
    });
    diagnostics.push(...batch.diagnostics);
    for (const part of batch.parts) {
      if (part.status !== "completed") continue;
      for (const entry of part.artifacts) {
        artifacts.push(entry.artifact);
      }
    }
    return { artifacts, diagnostics };
  }

  if (request.format === "pdf") {
    const exported = await exportPdfFromSnapshot(input.snapshot, request);
    diagnostics.push(...exported.diagnostics);
    if (exported.artifact) artifacts.push(exported.artifact);
    return { artifacts, diagnostics };
  }

  if (request.format === "publicationPackage") {
    if (!input.submit.publicationBundle) {
      diagnostics.push(
        exportDiagnostic(
          EXPORT_DIAGNOSTIC_CODES.EXPORT_REQUEST_INVALID,
          "error",
          "Publication package export requires publicationBundle input",
          []
        )
      );
      return { artifacts, diagnostics };
    }
    const exported = await exportPublicationPackage({
      snapshot: input.snapshot,
      request: input.submit.publicationBundle,
    });
    diagnostics.push(...exported.diagnostics);
    if (exported.package) {
      for (const file of exported.package.files) {
        artifacts.push(
          Object.freeze({
            format:
              file.format === "manifest" || file.format === "preflightReport"
                ? "publicationPackage"
                : file.format,
            mimeType: "application/octet-stream",
            bytes: file.bytes,
            filenameHint: file.relativePath,
          })
        );
      }
    }
    return { artifacts, diagnostics };
  }

  diagnostics.push(
    exportDiagnostic(
      EXPORT_DIAGNOSTIC_CODES.EXPORT_FORMAT_UNSUPPORTED,
      "error",
      `Unsupported export format ${request.format}`,
      [request.format]
    )
  );
  return { artifacts, diagnostics };
}

export async function runExportJobPipeline(input: {
  jobId: ExportJobId;
  submit: ExportJobSubmitInput;
  hooks: ExportJobPipelineHooks;
}): Promise<ExportJobResult> {
  const diagnostics: ExportDiagnostic[] = [];
  const { request } = input.submit;

  try {
    throwIfExportCancelled(input.hooks.cancellation);
    input.hooks.onProgress(
      exportJobProgress({
        stage: "snapshotting",
        message: "Building immutable export snapshot",
      })
    );

    const built = buildCanonicalExportSnapshot({
      source: input.submit.source,
      request,
    });
    diagnostics.push(...built.diagnostics);
    if (!built.snapshot) {
      return Object.freeze({
        status: "failed",
        requestId: request.id,
        diagnostics: sortExportDiagnostics(diagnostics),
      });
    }

    const publicationBundle =
      input.submit.publicationBundle &&
      input.submit.publicationBundle.exportSnapshotId !== built.snapshot.id
        ? Object.freeze({
            ...input.submit.publicationBundle,
            exportSnapshotId: built.snapshot.id,
          })
        : input.submit.publicationBundle;

    throwIfExportCancelled(input.hooks.cancellation);
    input.hooks.onProgress(
      exportJobProgress({
        stage: "projecting",
        message: "Projection ready",
      })
    );

    if (requiresPreflight(request)) {
      input.hooks.onProgress(
        exportJobProgress({
          stage: "validating",
          message: "Running publication preflight",
        })
      );
      const preflight = runPublicationPreflight({
        snapshot: built.snapshot,
        request,
        policy: input.submit.preflightPolicy,
      });
      diagnostics.push(...preflight.diagnostics);
      if (preflight.status === "blocked" || preflightBlocked(preflight.diagnostics)) {
        return Object.freeze({
          status: "rejected",
          requestId: request.id,
          diagnostics: sortExportDiagnostics(diagnostics),
        });
      }
      if (
        warningConfirmationRequired({
          warningPolicy: input.submit.warningPolicy,
          diagnostics: preflight.diagnostics,
        })
      ) {
        return Object.freeze({
          status: "rejected",
          requestId: request.id,
          diagnostics: sortExportDiagnostics([
            ...diagnostics,
            exportDiagnostic(
              EXPORT_DIAGNOSTIC_CODES.PREFLIGHT_REPAIR_UNSAFE,
              "warning",
              "Preflight warnings require explicit confirmation before export",
              []
            ),
          ]),
        });
      }
    }

    const serialized = await serializeRequest({
      snapshot: built.snapshot,
      submit: {
        ...input.submit,
        publicationBundle,
      },
      hooks: input.hooks,
    });
    diagnostics.push(...serialized.diagnostics);

    if (input.hooks.cancellation.cancelled) {
      throw new ExportJobCancelledError();
    }

    if (diagnostics.some((entry) => entry.severity === "error")) {
      return Object.freeze({
        status: "failed",
        requestId: request.id,
        diagnostics: sortExportDiagnostics(diagnostics),
      });
    }

    if (serialized.artifacts.length === 0) {
      return Object.freeze({
        status: "failed",
        requestId: request.id,
        diagnostics: sortExportDiagnostics([
          ...diagnostics,
          exportDiagnostic(
            EXPORT_DIAGNOSTIC_CODES.EXPORT_SERIALIZER_UNAVAILABLE,
            "error",
            "Export produced no artifacts",
            []
          ),
        ]),
      });
    }

    input.hooks.onProgress(
      exportJobProgress({
        stage: "writing",
        message: "Writing export artifacts",
      })
    );

    const writer = createPublicationFileWriter();
    const descriptors: ExportArtifactDescriptor[] = [];
    let bytesWritten = 0;

    for (const artifact of serialized.artifacts) {
      throwIfExportCancelled(input.hooks.cancellation);
      input.hooks.registerIncompleteArtifact(artifact.filenameHint);
      const writeResult = await writer.writeArtifact(artifact, request.destination);
      diagnostics.push(...writeResult.diagnostics);
      if (!writeResult.ok) {
        return Object.freeze({
          status: "failed",
          requestId: request.id,
          diagnostics: sortExportDiagnostics(diagnostics),
        });
      }
      bytesWritten += artifact.bytes.byteLength;
      input.hooks.onBytesWritten(bytesWritten);
      input.hooks.unregisterArtifact(artifact.filenameHint);
      descriptors.push(artifactDescriptor(artifact));
    }

    input.hooks.onProgress(
      exportJobProgress({
        stage: "completed",
        message: "Export completed",
        bytesWritten,
      })
    );

    return Object.freeze({
      status: "completed",
      requestId: request.id,
      snapshotId: built.snapshot.id,
      artifacts: Object.freeze(descriptors),
      manifest: serialized.manifest,
      diagnostics: sortExportDiagnostics(diagnostics),
    });
  } catch (error) {
    if (error instanceof ExportJobCancelledError) {
      diagnostics.push(
        exportDiagnostic(
          EXPORT_DIAGNOSTIC_CODES.EXPORT_JOB_CANCELLED,
          "warning",
          "Export cancelled",
          [String(input.jobId)]
        )
      );
      return Object.freeze({
        status: "cancelled",
        requestId: request.id,
        diagnostics: sortExportDiagnostics(diagnostics),
      });
    }
    diagnostics.push(
      exportDiagnostic(
        EXPORT_DIAGNOSTIC_CODES.EXPORT_SERIALIZER_UNAVAILABLE,
        "error",
        error instanceof Error ? error.message : "Export failed",
        [String(input.jobId)]
      )
    );
    return Object.freeze({
      status: "failed",
      requestId: request.id,
      diagnostics: sortExportDiagnostics(diagnostics),
    });
  }
}
