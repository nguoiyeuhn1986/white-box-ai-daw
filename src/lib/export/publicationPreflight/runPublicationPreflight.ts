/**
 * Phase 7.6 — Run publication preflight for score and part export.
 */

import { sortExportDiagnostics } from "@/lib/export/diagnostics";
import { buildPreflightLayoutContext } from "./preflightContext";
import {
  derivePreflightStatus,
  issuesToDiagnostics,
  runPreflightChecks,
} from "./checks";
import { buildPrintSpecification } from "./printSpecification";
import { sortPublicationPreflightIssues } from "./sortIssues";
import type {
  PublicationPreflightInput,
  PublicationPreflightPolicy,
  PublicationPreflightReport,
} from "./types";

const DEFAULT_POLICY: PublicationPreflightPolicy = Object.freeze({
  requireComposer: false,
  requirePartLabel: false,
  requireMovementLabel: false,
  minSilenceBeforePageTurnBeats: 2,
  minSilenceAfterPageTurnBeats: 2,
  minStaffHeightMm: 18,
});

export function normalizePublicationPreflightPolicy(
  policy?: PublicationPreflightPolicy
): PublicationPreflightPolicy {
  return Object.freeze({
    requireComposer: policy?.requireComposer ?? DEFAULT_POLICY.requireComposer,
    requirePartLabel: policy?.requirePartLabel ?? DEFAULT_POLICY.requirePartLabel,
    requireMovementLabel:
      policy?.requireMovementLabel ?? DEFAULT_POLICY.requireMovementLabel,
    minSilenceBeforePageTurnBeats:
      policy?.minSilenceBeforePageTurnBeats ??
      DEFAULT_POLICY.minSilenceBeforePageTurnBeats,
    minSilenceAfterPageTurnBeats:
      policy?.minSilenceAfterPageTurnBeats ??
      DEFAULT_POLICY.minSilenceAfterPageTurnBeats,
    minStaffHeightMm: policy?.minStaffHeightMm ?? DEFAULT_POLICY.minStaffHeightMm,
  });
}

export function runPublicationPreflight(
  input: PublicationPreflightInput
): PublicationPreflightReport {
  const policy = normalizePublicationPreflightPolicy(input.policy);
  const ctx = buildPreflightLayoutContext({
    snapshot: input.snapshot,
    request: input.request,
  });
  const checked = runPreflightChecks({ ctx, policy });
  const issues = sortPublicationPreflightIssues(checked.issues);
  const status = derivePreflightStatus(issues);
  const diagnostics = sortExportDiagnostics([
    ...checked.diagnostics,
    ...issuesToDiagnostics(issues),
  ]);

  return Object.freeze({
    snapshotId: input.snapshot.id,
    scope: input.request.scope,
    status,
    surface: ctx.surface,
    pageReports: Object.freeze(checked.pageReports),
    issues,
    suggestions: Object.freeze(
      [...checked.suggestions].sort((a, b) => a.id.localeCompare(b.id))
    ),
    printSpecification: buildPrintSpecification(input.request),
    diagnostics,
  });
}
