/**
 * Phase 7.6 — Publication preflight contracts.
 */

import type { ExportDiagnostic } from "@/lib/export/diagnostics";
import type { ExportSnapshotId } from "@/lib/export/identity";
import type { ScoreExportScope } from "@/lib/export/types";

export type PublicationPreflightSeverity = "info" | "warning" | "blocking";

export type PublicationPreflightStatus = "ready" | "warnings" | "blocked";

export type PageTurnQuality = "safe" | "acceptable" | "risky" | "impossible";

export type PublicationPreflightPolicy = {
  readonly requireComposer?: boolean;
  readonly requirePartLabel?: boolean;
  readonly requireMovementLabel?: boolean;
  readonly minSilenceBeforePageTurnBeats?: number;
  readonly minSilenceAfterPageTurnBeats?: number;
  readonly minStaffHeightMm?: number;
};

export type PublicationPreflightIssue = {
  readonly id: string;
  readonly code: string;
  readonly severity: PublicationPreflightSeverity;
  readonly category:
    | "pageGeometry"
    | "systemLayout"
    | "staffLayout"
    | "notation"
    | "partPreparation"
    | "metadata";
  readonly message: string;
  readonly entityIds: readonly string[];
  readonly pageNumber?: number;
};

export type PublicationPagePreflight = {
  readonly pageNumber: number;
  readonly systemCount: number;
  readonly measureIds: readonly string[];
  readonly pageTurnAfter?: PageTurnQuality;
  readonly contentOverflow: boolean;
  readonly emptyPage: boolean;
};

export type PublicationRepairKind =
  | "insertExportPageBreak"
  | "moveSoftPageBreak"
  | "adjustExportSystemSpacing"
  | "selectAlternateLayoutProfile"
  | "movePageTurnMeasure"
  | "adjustHeaderFooterTokens"
  | "selectLargerPageTemplate";

export type PublicationRepairSuggestion = {
  readonly id: string;
  readonly kind: PublicationRepairKind;
  readonly description: string;
  readonly targetIssueId: string;
  readonly exportLayoutVariantId: string;
  readonly deterministic: true;
  readonly mutatesCanonicalLayout: false;
};

export type ExportLayoutVariant = {
  readonly id: string;
  readonly sourceSnapshotId: ExportSnapshotId;
  readonly derivedFromRequestId: string;
  readonly adjustments: Readonly<{
    readonly pageBreakMeasureIds?: readonly string[];
    readonly systemSpacingScale?: number;
    readonly layoutProfileId?: string;
    readonly pageTemplateId?: string;
    readonly headerFooterTokenOverrides?: Readonly<Record<string, string>>;
    readonly pageTurnTargetMeasureId?: string;
  }>;
};

export type PrintSpecification = {
  readonly pageOrder: "ascending";
  readonly duplex: "simplex" | "duplex";
  readonly bindingSide: "left" | "right" | "top";
  readonly blankPagePolicy: "none" | "beforeFirst" | "padToSignature";
  readonly bookletSignatureMode?: "none" | "signature4" | "signature8";
  readonly cropBleedMm: number;
  readonly scalePolicy: "fitContentArea" | "none";
};

export type PublicationPreflightReport = {
  readonly snapshotId: ExportSnapshotId;
  readonly scope: ScoreExportScope;
  readonly status: PublicationPreflightStatus;
  readonly surface: "fullScore" | "currentPart";
  readonly pageReports: readonly PublicationPagePreflight[];
  readonly issues: readonly PublicationPreflightIssue[];
  readonly suggestions: readonly PublicationRepairSuggestion[];
  readonly printSpecification: PrintSpecification;
  readonly diagnostics: readonly ExportDiagnostic[];
};

export type PublicationPreflightInput = {
  readonly snapshot: import("@/lib/export/types").CanonicalExportSnapshot;
  readonly request: import("@/lib/export/types").ScoreExportRequest;
  readonly policy?: PublicationPreflightPolicy;
  readonly tracks?: import("@/types/music").Tracks;
};
