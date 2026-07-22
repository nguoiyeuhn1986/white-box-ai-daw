/**
 * Phase 7.5 — Extracted part publication contracts.
 */

import type { DerivedMultimeasureRestGroup } from "@/lib/engravingLayoutEditing/resolveMultimeasureRests";
import type { HeaderFooterSlot } from "@/lib/engravingLayoutEditing/types";
import type { CueProjectedNote } from "@/lib/instrumentTopology/resolveCueProjection";
import type { PartDefinitionId } from "@/lib/instrumentTopology/partDefinitionTypes";
import type { InstrumentChangeEvent } from "@/lib/instrumentTopology/doublingChangeTypes";
import type { PercussionMap } from "@/lib/instrumentTopology/percussionMapTypes";
import type {
  InstrumentId,
  StaffId,
} from "@/types/orchestralScore";
import type { ExportDiagnostic } from "@/lib/export/diagnostics";
import type { ExportSnapshotId } from "@/lib/export/identity";
import type {
  CanonicalExportSnapshot,
  ExportArtifactDescriptor,
  ExportSerializedArtifact,
} from "@/lib/export/types";
import type { PartPublicationRequestId } from "./identity";

export type PartPublicationFormat = "pdf" | "musicxml" | "both";

export type PartFilenamePolicy = {
  readonly movementLabel?: string;
  readonly includeMovement?: boolean;
  readonly includeWorkTitle?: boolean;
  readonly maxFilenameLength?: number;
  readonly unicodeNormalization?: "NFC" | "NFD";
  readonly duplicateResolution?: "suffix" | "error";
};

export type PartPreflightPolicy = {
  readonly batchFailureMode?: "strict" | "partial";
  readonly maxConcurrency?: number;
};

export type PartPublicationRequest = {
  readonly id: PartPublicationRequestId;
  readonly exportSnapshotId: ExportSnapshotId;
  readonly partDefinitionIds: readonly PartDefinitionId[];
  readonly format: PartPublicationFormat;
  readonly filenamePolicy: PartFilenamePolicy;
  readonly preflightPolicy: PartPreflightPolicy;
};

export type PartPublicationCueProjection = {
  readonly cueDirectiveId: string;
  readonly label: string;
  readonly notes: readonly CueProjectedNote[];
  readonly valid: boolean;
  readonly sourceNoteIds: readonly string[];
  readonly diagnostics: readonly string[];
};

export type PartPublicationInstrumentChangeLabel = {
  readonly eventId: string;
  readonly label: string;
  readonly measureId: string;
};

export type PartPublicationProjection = {
  readonly partDefinitionId: PartDefinitionId;
  readonly exportSnapshotId: ExportSnapshotId;
  readonly name: string;
  readonly shortName: string;
  readonly instrumentIds: readonly InstrumentId[];
  readonly staffIds: readonly StaffId[];
  readonly playerDoublingSequence: readonly string[];
  readonly instrumentChanges: readonly InstrumentChangeEvent[];
  readonly pitchMode: "written" | "concert";
  readonly pitchDisplay: "written" | "concert";
  readonly layoutProfileId: string;
  readonly multimeasureRestPolicyEnabled: boolean;
  readonly multimeasureRestGroups: readonly DerivedMultimeasureRestGroup[];
  readonly cueProjections: readonly PartPublicationCueProjection[];
  readonly headersFooters: readonly HeaderFooterSlot[];
  readonly pageNumberingStart?: number;
  readonly percussionMaps: readonly PercussionMap[];
  readonly instrumentChangeLabels: readonly PartPublicationInstrumentChangeLabel[];
  readonly canonicalNoteReferences: readonly string[];
  readonly canonicalOnly: true;
};

export type PartPublicationPlannedItem = {
  readonly partDefinitionId: PartDefinitionId;
  readonly ordering: number;
  readonly partName: string;
  readonly shortName: string;
  readonly filenames: Readonly<{
    pdf?: string;
    musicxml?: string;
  }>;
};

export type PartPublicationPlan = {
  readonly requestId: PartPublicationRequestId;
  readonly exportSnapshotId: ExportSnapshotId;
  readonly items: readonly PartPublicationPlannedItem[];
  readonly diagnostics: readonly ExportDiagnostic[];
};

export type PartPublicationFormatArtifact = {
  readonly format: "pdf" | "musicxml";
  readonly artifact: ExportSerializedArtifact;
  readonly descriptor: ExportArtifactDescriptor;
};

export type PartPublicationItemResult =
  | {
      readonly partDefinitionId: PartDefinitionId;
      readonly status: "completed";
      readonly projection: PartPublicationProjection;
      readonly artifacts: readonly PartPublicationFormatArtifact[];
      readonly diagnostics: readonly ExportDiagnostic[];
    }
  | {
      readonly partDefinitionId: PartDefinitionId;
      readonly status: "failed" | "cancelled";
      readonly projection: PartPublicationProjection | null;
      readonly diagnostics: readonly ExportDiagnostic[];
    };

export type PartPublicationBatchResult =
  | {
      readonly status: "completed";
      readonly requestId: PartPublicationRequestId;
      readonly exportSnapshotId: ExportSnapshotId;
      readonly parts: readonly PartPublicationItemResult[];
      readonly diagnostics: readonly ExportDiagnostic[];
    }
  | {
      readonly status: "partial";
      readonly requestId: PartPublicationRequestId;
      readonly exportSnapshotId: ExportSnapshotId;
      readonly parts: readonly PartPublicationItemResult[];
      readonly diagnostics: readonly ExportDiagnostic[];
    }
  | {
      readonly status: "failed" | "cancelled";
      readonly requestId: PartPublicationRequestId;
      readonly exportSnapshotId: ExportSnapshotId;
      readonly parts: readonly PartPublicationItemResult[];
      readonly diagnostics: readonly ExportDiagnostic[];
    };

export type PartPublicationInput = {
  readonly snapshot: CanonicalExportSnapshot;
  readonly request: PartPublicationRequest;
  readonly tracks?: import("@/types/music").Tracks;
  readonly cancelled?: () => boolean;
  readonly onPartProgress?: (completed: number, total: number) => void;
};
