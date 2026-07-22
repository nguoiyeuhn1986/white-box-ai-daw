/**
 * Phase 7.6 — Publication preflight module surface.
 */

export type {
  ExportLayoutVariant,
  PageTurnQuality,
  PrintSpecification,
  PublicationPagePreflight,
  PublicationPreflightInput,
  PublicationPreflightIssue,
  PublicationPreflightPolicy,
  PublicationPreflightReport,
  PublicationPreflightSeverity,
  PublicationPreflightStatus,
  PublicationRepairKind,
  PublicationRepairSuggestion,
} from "./types";

export { createExportLayoutVariant } from "./exportLayoutVariant";
export { buildPrintSpecification } from "./printSpecification";
export { analyzePageTurns } from "./analyzePageTurns";
export type { PageTurnAnalysis } from "./analyzePageTurns";
export {
  buildPreflightLayoutContext,
  measureBeatBounds,
  pageMeasureBeatRanges,
  resolveLayoutForPreflight,
} from "./preflightContext";
export type { PreflightLayoutContext } from "./preflightContext";
export {
  derivePreflightStatus,
  issuesToDiagnostics,
  runPreflightChecks,
} from "./checks";
export { sortPublicationPreflightIssues } from "./sortIssues";
export {
  normalizePublicationPreflightPolicy,
  runPublicationPreflight,
} from "./runPublicationPreflight";
