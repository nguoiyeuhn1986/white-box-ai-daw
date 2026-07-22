/**
 * Phase 7.8 — Export validation and round-trip contracts.
 */

import type { ExportDiagnostic } from "@/lib/export/diagnostics";
import type { ScoreExportFormat } from "@/lib/export/types";
import type { ExportArtifactId } from "./identity";

export type ExportValidationStatus = "valid" | "warnings" | "invalid";

export type ExportValidationCheck = {
  readonly id: string;
  readonly name: string;
  readonly passed: boolean;
  readonly severity: "error" | "warning" | "info";
  readonly message: string;
  readonly entityIds: readonly string[];
};

export type ExportRoundTripStatus = "matched" | "warnings" | "mismatch";

export type ExportRoundTripReport = {
  readonly status: ExportRoundTripStatus;
  readonly checks: readonly ExportValidationCheck[];
  readonly capabilityDowngrades: readonly ExportCapabilityDowngrade[];
};

export type ExportCapabilityDowngrade = {
  readonly format: ScoreExportFormat;
  readonly feature: string;
  readonly reason: string;
  readonly diagnosticCode: string;
};

export type ExportValidationReport = {
  readonly artifactId: ExportArtifactId;
  readonly format: ScoreExportFormat;
  readonly status: ExportValidationStatus;
  readonly structuralChecks: readonly ExportValidationCheck[];
  readonly semanticChecks: readonly ExportValidationCheck[];
  readonly roundTrip?: ExportRoundTripReport;
  readonly diagnostics: readonly ExportDiagnostic[];
};

export type ExportValidationInput = {
  readonly artifactId?: ExportArtifactId;
  readonly format: ScoreExportFormat;
  readonly bytes: Uint8Array;
  readonly projection?: unknown;
  readonly filenameHint?: string;
};

export type CrossFormatValidationInput = {
  readonly snapshotId: string;
  readonly artifacts: readonly {
    readonly format: ScoreExportFormat;
    readonly bytes: Uint8Array;
    readonly projection?: unknown;
  }[];
  readonly metadata?: {
    readonly title?: string;
    readonly composer?: string;
  };
};

export type CrossFormatValidationReport = {
  readonly status: ExportValidationStatus;
  readonly checks: readonly ExportValidationCheck[];
  readonly capabilityDowngrades: readonly ExportCapabilityDowngrade[];
  readonly diagnostics: readonly ExportDiagnostic[];
};
