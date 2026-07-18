/**
 * Phase 3I.9 — Full Score score-event surface activation.
 *
 * History, allowlist, ViaStore dispatch, shortcut guards, persistence,
 * invalidation, Current Part sync. No new score-event families.
 */

export {
  resolveFullScoreScoreEventCommands,
  type FullScoreScoreEventCommandState,
  type FullScoreScoreEventCommandAvailability,
} from "./scoreEventCommandPolicy";

export {
  shouldRouteFullScoreScoreEventShortcut,
  shouldHandleFullScoreScoreEventShortcut,
  isFullScoreScoreEventAllowedShortcut,
  isScoreEventTextEntryFocused,
  type FullScoreScoreEventShortcutAction,
  type ShouldRouteFullScoreScoreEventShortcutInput,
} from "./scoreEventKeyboardPolicy";

export {
  listFullScoreScoreEventCommands,
  type ScoreEventUiActionId,
  type ScoreEventUiCommandDescriptor,
} from "./scoreEventUiCatalog";

export {
  deriveScoreEventInvalidation,
  systemsReusableWhenContextHashesMatch,
  type ScoreEventInvalidationHints,
} from "./scoreEventInvalidation";

export {
  normalizeScoreEventPersistence,
  isScoreEventMigrationIdempotent,
  assertNoForbiddenPersistedScoreEventArtifacts,
  type ScoreEventPersistenceBundle,
} from "./migrateScoreEventPersistence";

export {
  resolveCurrentPartScoreEventView,
  type CurrentPartScoreEventView,
} from "./currentPartScoreEventSync";

export {
  commitSetTimeSignatureToStore,
  commitSetKeySignatureToStore,
  commitSetTempoMarkToStore,
  commitAddClefChangeToStore,
  commitAddRehearsalMarkToStore,
  commitSetBarNumberPolicyToStore,
  commitAddNavigationMarkToStore,
  commitAddScoreAnnotationToStore,
  commitSetStaffMeterContextsToStore,
  type CommitFullScoreScoreEventResult,
  type ScoreEventStoreHooks,
} from "./applyFullScoreScoreEventToStore";

export {
  setFullScoreTimeSignatureViaStore,
  setFullScoreKeySignatureViaStore,
  setFullScoreTempoMarkViaStore,
  addFullScoreClefChangeViaStore,
  addFullScoreRehearsalMarkViaStore,
  setFullScoreBarNumberPolicyViaStore,
  addFullScoreNavigationMarkViaStore,
  addFullScoreScoreAnnotationViaStore,
  setFullScoreStaffMeterContextsViaStore,
} from "./scoreEventViaStore";
