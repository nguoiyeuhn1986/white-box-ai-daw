/**
 * Phase 7.9 — Export Center contracts.
 */

import type { ScoreExportFormat, ScoreExportScope } from "@/lib/export/types";
import type { PublicationMetadataOverrides } from "@/lib/export/publicationPackage";
import type { ExportDiagnostic } from "@/lib/export/diagnostics";
import type { ExportJobId } from "@/lib/export/jobs";
import type { PartDefinitionId } from "@/lib/instrumentTopology/partDefinitionTypes";

export type ExportSurfaceMode = "fullScore" | "currentPart";

export type ExportCenterStep =
  | "format"
  | "scope"
  | "options"
  | "metadata"
  | "preflight"
  | "destination"
  | "progress"
  | "result";

export type ExportCenterSnapshot = {
  readonly open: boolean;
  readonly step: ExportCenterStep;
  readonly surfaceMode: ExportSurfaceMode;
  readonly format: ScoreExportFormat;
  readonly scope: ScoreExportScope;
  readonly metadataOverrides: PublicationMetadataOverrides;
  readonly warningsAcknowledged: boolean;
  readonly activeJobId: ExportJobId | null;
  readonly sourceRevision: number | null;
  readonly activePartDefinitionId: PartDefinitionId | null;
  readonly diagnostics: readonly ExportDiagnostic[];
  readonly destinationFilenameHint: string;
};

export type PersistedExportPreferences = {
  readonly lastFormat?: ScoreExportFormat;
  readonly lastSurfaceMode?: ExportSurfaceMode;
  readonly pitchDisplay?: "concert" | "written";
  readonly warningsRequireConfirmation?: boolean;
  readonly lastSafeDirectoryRef?: string;
};
