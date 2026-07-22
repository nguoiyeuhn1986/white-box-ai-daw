/**
 * Phase 7.8 — Export artifact validation orchestrator.
 */

import {
  exportDiagnostic,
  sortExportDiagnostics,
  type ExportDiagnostic,
} from "@/lib/export/diagnostics";
import type { MusicXmlExportProjection } from "@/lib/export/musicxml/types";
import type { StandardMidiExportProjection } from "@/lib/export/midi/types";
import type { PdfEngravingProjection } from "@/lib/export/pdf/types";
import type { PublicationPackage } from "@/lib/export/publicationPackage";
import type { ExportSerializedArtifact, ScoreExportFormat } from "@/lib/export/types";
import { stableExportFingerprint } from "@/lib/export/serialize";
import { deriveValidationStatus, validationCheck } from "./checks";
import { derivedExportArtifactId } from "./identity";
import { validateMusicXmlArtifact } from "./validateMusicXmlArtifact";
import { validateMidiArtifact } from "./validateMidiArtifact";
import { validatePdfArtifact } from "./validatePdfArtifact";
import {
  validateMxlContainer,
  validatePublicationPackageArtifact,
} from "./validatePackageArtifact";
import type {
  ExportRoundTripReport,
  ExportValidationCheck,
  ExportValidationInput,
  ExportValidationReport,
} from "./types";
import { EXPORT_DIAGNOSTIC_CODES } from "@/lib/export/diagnostics";

function artifactFingerprint(bytes: Uint8Array): string {
  return stableExportFingerprint([
    String(bytes.byteLength),
    ...Array.from(bytes.slice(0, 64), (byte) => String(byte)),
  ]);
}

export function validateExportArtifact(
  input: ExportValidationInput
): ExportValidationReport {
  const fingerprint = artifactFingerprint(input.bytes);
  const artifactId =
    input.artifactId ??
    derivedExportArtifactId({
      format: input.format,
      snapshotId: input.filenameHint ?? "unknown",
      fingerprint,
    });

  let structuralChecks: ExportValidationCheck[] = [];
  let semanticChecks: ExportValidationCheck[] = [];
  let roundTrip: ExportRoundTripReport | undefined;
  let diagnostics: ExportDiagnostic[] = [];

  switch (input.format) {
    case "musicxml": {
      const result = validateMusicXmlArtifact({
        bytes: input.bytes,
        projection: input.projection as MusicXmlExportProjection | undefined,
      });
      structuralChecks = [...result.structuralChecks];
      semanticChecks = [...result.semanticChecks];
      roundTrip = result.roundTrip;
      diagnostics = [...result.diagnostics];
      break;
    }
    case "compressedMusicxml": {
      const mxl = validateMxlContainer(input.bytes);
      structuralChecks = [...mxl.checks];
      diagnostics = [...mxl.diagnostics];
      break;
    }
    case "midi": {
      const result = validateMidiArtifact({
        bytes: input.bytes,
        projection: input.projection as StandardMidiExportProjection | undefined,
      });
      structuralChecks = [...result.structuralChecks];
      semanticChecks = [...result.semanticChecks];
      roundTrip = result.roundTrip;
      diagnostics = [...result.diagnostics];
      break;
    }
    case "pdf": {
      const result = validatePdfArtifact({
        bytes: input.bytes,
        projection: input.projection as PdfEngravingProjection | undefined,
      });
      structuralChecks = [...result.structuralChecks];
      semanticChecks = [...result.semanticChecks];
      diagnostics = [...result.diagnostics];
      break;
    }
    case "publicationPackage": {
      const result = validatePublicationPackageArtifact({
        bytes: input.bytes,
        package: input.projection as PublicationPackage | undefined,
      });
      structuralChecks = [...result.structuralChecks];
      semanticChecks = [...result.semanticChecks];
      diagnostics = [...result.diagnostics];
      break;
    }
    default: {
      structuralChecks = [
        validationCheck({
          id: "export.format",
          name: "Supported format",
          passed: false,
          message: `Unsupported export format ${input.format}`,
        }),
      ];
      diagnostics.push(
        exportDiagnostic(
          EXPORT_DIAGNOSTIC_CODES.EXPORT_VALIDATION_FORMAT_INVALID,
          "error",
          `Unsupported export validation format: ${input.format}`,
          [input.format]
        )
      );
    }
  }

  const allChecks = [...structuralChecks, ...semanticChecks, ...(roundTrip?.checks ?? [])];
  const status = deriveValidationStatus(allChecks);

  return Object.freeze({
    artifactId,
    format: input.format,
    status,
    structuralChecks: Object.freeze(structuralChecks),
    semanticChecks: Object.freeze(semanticChecks),
    roundTrip,
    diagnostics: sortExportDiagnostics(diagnostics),
  });
}

export function validateSerializedExportArtifact(input: {
  artifact: ExportSerializedArtifact;
  projection?: unknown;
  artifactId?: ExportValidationReport["artifactId"];
}): ExportValidationReport {
  return validateExportArtifact({
    artifactId: input.artifactId,
    format: input.artifact.format,
    bytes: input.artifact.bytes,
    projection: input.projection,
    filenameHint: input.artifact.filenameHint,
  });
}

export function validateExportArtifacts(
  artifacts: readonly {
    artifact: ExportSerializedArtifact;
    projection?: unknown;
  }[]
): readonly ExportValidationReport[] {
  return Object.freeze(
    artifacts.map((entry) =>
      validateSerializedExportArtifact({
        artifact: entry.artifact,
        projection: entry.projection,
      })
    )
  );
}
