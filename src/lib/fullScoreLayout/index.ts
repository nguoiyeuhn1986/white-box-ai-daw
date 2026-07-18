/**
 * Phase 3J.9–3J.10 — Engraving history, cache, persistence, and surface activation.
 *
 * No new directive families. No PDF export. No Phase 3K.
 */

export {
  resolveFullScoreLayoutCommands,
  type FullScoreLayoutCommandState,
  type FullScoreLayoutCommandAvailability,
} from "./layoutCommandPolicy";

export {
  shouldRouteFullScoreLayoutShortcut,
  shouldHandleFullScoreLayoutShortcut,
  isFullScoreLayoutAllowedShortcut,
  isLayoutTextEntryFocused,
  type FullScoreLayoutShortcutAction,
  type ShouldRouteFullScoreLayoutShortcutInput,
} from "./layoutKeyboardPolicy";

export {
  listFullScoreLayoutCommands,
  type LayoutUiActionId,
  type LayoutUiCommandDescriptor,
} from "./layoutUiCatalog";

export {
  deriveEngravingLayoutInvalidation,
  type EngravingLayoutInvalidationHints,
} from "./layoutInvalidation";

export {
  hashEngravingDirectiveCollection,
  hashPageTemplate,
  hashLayoutProfile,
  buildEngravingLayoutCacheKey,
  familyPolicyHash,
  type EngravingLayoutCacheKeyInput,
} from "./layoutCacheKey";

export {
  normalizeEngravingLayoutPersistence,
  migrateEngravingLayoutFields,
  isEngravingLayoutMigrationIdempotent,
  assertNoForbiddenPersistedLayoutArtifacts,
  type EngravingLayoutPersistenceBundle,
} from "./migrateEngravingLayoutPersistence";

export {
  convertPixelDragDeltaToStaffSpace,
  convertPixelDragDeltaToMillimeters,
  assertNoPixelUnitPersisted,
} from "./layoutDragConversion";

export {
  resolveCurrentPartLayoutView,
  cleanupPartProfilesForRemovedInstrument,
  type CurrentPartLayoutView,
} from "./currentPartLayoutSync";

export {
  commitEngravingLayoutCommandToStore,
  type CommitFullScoreLayoutResult,
  type LayoutStoreHooks,
} from "./applyFullScoreLayoutToStore";

export {
  addFullScoreSystemBreakViaStore,
  addFullScorePageBreakViaStore,
  setFullScoreStaffVisibilityViaStore,
  setFullScoreVerticalSpacingViaStore,
  setFullScoreMeasureWidthViaStore,
  setFullScoreStaffGroupViaStore,
  setFullScoreMultimeasureRestPolicyViaStore,
  setFullScorePageTemplateViaStore,
  assignFullScorePageTemplateViaStore,
  setFullScoreHeaderFooterViaStore,
} from "./layoutViaStore";
