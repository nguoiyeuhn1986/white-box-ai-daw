/**
 * Phase 3F.9 — Full Score structural editing surface activation.
 *
 * UI/store adapters only. Domain logic lives in structuralEditing/.
 * Structural mutation is Full Score allowlisted; Current Part navigates
 * updated topology but does not auto-enable structural mutation.
 */

export {
  resolveActiveStructuralMeasureId,
  resolveStructuralMeasureContext,
  resolveStructuralMeasureRangeContext,
  type StructuralMeasureContext,
  type StructuralMeasureRangeContext,
} from "./resolveStructuralMeasureContext";

export {
  resolveFullScoreStructuralCommands,
  type FullScoreStructuralCommandAvailability,
  type FullScoreStructuralCommandState,
} from "./structuralCommandPolicy";

export {
  isFullScoreStructuralAllowedShortcut,
  shouldRouteFullScoreStructuralShortcut,
  shouldHandleFullScoreStructuralShortcut,
  type ShouldRouteFullScoreStructuralShortcutInput,
} from "./structuralKeyboardPolicy";

export {
  listFullScoreStructuralCommands,
  type StructuralUiActionId,
  type StructuralUiCommandDescriptor,
} from "./structuralUiCatalog";

export type { CommitFullScoreStructuralResult } from "./applyFullScoreStructuralToStore";

export {
  measureHasCanonicalContent,
  insertFullScoreMeasureBeforeViaStore,
  insertFullScoreMeasureAfterViaStore,
  duplicateFullScoreMeasureViaStore,
  deleteFullScoreMeasureViaStore,
  splitFullScoreMeasureAtCaretViaStore,
  joinFullScoreMeasureWithNextViaStore,
  insertFullScoreMeasureRangeViaStore,
  deleteFullScoreMeasureRangeViaStore,
} from "./applyFullScoreStructuralToStore";
