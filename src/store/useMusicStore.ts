import { create } from "zustand";
import { analyzeTheme } from "@/lib/analyzeTheme";
import { generateHarmonization } from "@/lib/generateHarmonization";
import { validateOrchestration } from "@/lib/instrumentConstraints";
import { mockCallAndResponse } from "@/lib/mockAI";
import { modulateToMinor } from "@/lib/pitchUtils";
import {
  applyAccidental,
  durationToBeats,
  findSlotForNote,
  notesEqualForNotation,
  repairSequentialGrandStaff,
  repairSequentialSingleStaff,
  repairTracksNotation,
  trackNeedsNotationRepair,
  noteStaffClef,
  notesInMeasure,
  parseTimeSignature,
  pitchFromStaffLine,
  quantizeBeat,
} from "@/lib/notationUtils";
import { resolveLegacyPartStaffLayout } from "@/lib/notation/legacyPartStaffLayout";
import {
  resolvePartInputStaff,
} from "@/lib/notation/partStaffAwareInput";
import {
  resolvePartStaffMoveCommands,
  type PartStaffMoveTarget,
} from "@/lib/notation/partStaffMoveCommandPolicy";
import {
  createVoiceAwarePartNote,
  emptyVoiceRoutingState,
  insertVoiceAwareChordNotes,
  notesCollidingInActiveVoice,
  pruneVoiceRoutingAssignments,
  reconcileVoiceOrdinalForStaff,
  resolvePartVoiceCatalog,
  resolvePartVoiceInputContext,
  resolveVoiceAssignmentCommands,
  type VoiceAwareChordNoteInput,
  type VoiceOrdinal,
  type VoiceRoutingState,
} from "@/lib/notation/voices";
import {
  createAssignNotesToVoiceTransaction,
  createMoveNotesToStaffTransaction,
  createStorePushHistoryAdapter,
  groupNotesByVoiceOrdinal,
  runCurrentPartPilotTransaction,
} from "@/lib/editing/commandBus/currentPartPilotAdapter";
import { asEditCommandId, asEditTransactionId } from "@/lib/editing/commandBus/ids";
import {
  commitFullScoreChordViaStore,
  insertFullScoreNoteViaStore,
  insertFullScoreRestViaStore,
  type FullScorePitchInput,
} from "@/lib/fullScoreInput";
import {
  copyFullScoreSelectionViaStore,
  cutFullScoreSelectionViaStore,
  deleteFullScoreRangeViaStore,
  deleteFullScoreSelectionViaStore,
  duplicateFullScoreRangeViaStore,
  moveFullScoreSelectionInTimeViaStore,
  pasteFullScoreClipboardViaStore,
  reassignFullScoreSelectionStaffViaStore,
  reassignFullScoreSelectionVoiceViaStore,
  repitchFullScoreSelectionViaStore,
  transposeFullScoreSelectionViaStore,
  setFullScoreSelectionDurationViaStore,
  transposeFullScoreRangeViaStore,
  type FullScoreEditStoreHooks,
  type FullScoreSelectionTransposeInterval,
  type MoveFullScoreSelectionInTimeInput,
} from "@/lib/fullScoreEdit";
import {
  deleteFullScoreMeasureRangeViaStore,
  deleteFullScoreMeasureViaStore,
  duplicateFullScoreMeasureViaStore,
  insertFullScoreMeasureAfterViaStore,
  insertFullScoreMeasureBeforeViaStore,
  insertFullScoreMeasureRangeViaStore,
  joinFullScoreMeasureWithNextViaStore,
  splitFullScoreMeasureAtCaretViaStore,
} from "@/lib/fullScoreStructural";
import {
  addFullScoreAuxiliaryStaffViaStore,
  addFullScoreInstrumentChangeViaStore,
  addFullScoreInstrumentViaStore,
  createFullScoreDivisiViaStore,
  removeFullScoreAuxiliaryStaffViaStore,
  removeFullScoreDivisiViaStore,
  removeFullScoreInstrumentChangeViaStore,
  removeFullScoreInstrumentViaStore,
  reorderFullScoreFamilyViaStore,
  reorderFullScoreInstrumentViaStore,
  returnFullScoreToUnisonViaStore,
  setFullScoreInstrumentDoublingViaStore,
  setFullScoreInstrumentTranspositionPolicyViaStore,
  setFullScoreInstrumentVisibilityViaStore,
  setFullScoreStaffClefPolicyViaStore,
  setFullScoreStaffTypeViaStore,
  updateFullScoreDivisiViaStore,
  updateFullScoreInstrumentChangeViaStore,
  type TopologyStoreHooks,
} from "@/lib/fullScoreTopology";
import {
  addFullScoreClefChangeViaStore,
  addFullScoreNavigationMarkViaStore,
  addFullScoreRehearsalMarkViaStore,
  addFullScoreScoreAnnotationViaStore,
  setFullScoreBarNumberPolicyViaStore,
  setFullScoreKeySignatureViaStore,
  setFullScoreStaffMeterContextsViaStore,
  setFullScoreTempoMarkViaStore,
  setFullScoreTimeSignatureViaStore,
} from "@/lib/fullScoreScoreEvent";
import {
  addFullScorePageBreakViaStore,
  addFullScoreSystemBreakViaStore,
  setFullScoreHeaderFooterViaStore,
  setFullScorePageTemplateViaStore,
} from "@/lib/fullScoreLayout";
import type {
  AddPageBreakPayloadV1,
  AddSystemBreakPayloadV1,
  SetHeaderFooterTemplatePayloadV1,
  SetPageTemplatePayloadV1,
} from "@/lib/engravingLayoutEditing";
import type {
  AddClefChangePayloadV1,
  AddNavigationMarkPayloadV1,
  AddRehearsalMarkPayloadV1,
  AddScoreAnnotationPayloadV1,
  SetBarNumberPolicyPayloadV1,
  SetKeySignaturePayloadV1,
  SetStaffMeterContextsPayloadV1,
  SetTempoMarkPayloadV1,
  SetTimeSignaturePayloadV1,
} from "@/lib/scoreEventEditing";
import type {
  AddAuxiliaryStaffPayloadV1,
  AddInstrumentChangePayloadV1,
  AddInstrumentPayloadV1,
  CreateDivisiStructurePayloadV1,
  RemoveAuxiliaryStaffPayloadV1,
  RemoveDivisiStructurePayloadV1,
  RemoveInstrumentChangePayloadV1,
  RemoveInstrumentPayloadV1,
  ReorderFamilyPayloadV1,
  ReorderInstrumentPayloadV1,
  ReturnToUnisonPayloadV1,
  SetInstrumentDoublingPayloadV1,
  SetInstrumentTranspositionPolicyPayloadV1,
  SetInstrumentVisibilityPayloadV1,
  SetStaffClefPolicyPayloadV1,
  SetStaffTypePayloadV1,
  UpdateDivisiStructurePayloadV1,
  UpdateInstrumentChangePayloadV1,
} from "@/lib/instrumentTopology";
import {
  applyFullScoreSlurCommandViaStore,
  applyFullScoreTieCommandViaStore,
  deleteFullScoreSelectedRelationViaStore,
  setFullScoreSlurPlacementViaStore,
  setFullScoreTiePlacementViaStore,
} from "@/lib/fullScoreRelation";
import {
  applyFullScoreBeamOverrideCommandViaStore,
  applyFullScoreCrossStaffBeamCommandViaStore,
  applyFullScoreTupletCommandViaStore,
  deleteFullScoreSelectedTupletBeamViaStore,
  setFullScoreTupletBracketViaStore,
  setFullScoreTupletNumberDisplayViaStore,
} from "@/lib/fullScoreTupletBeam";
import {
  applyFullScoreAddArticulationViaStore,
  applyFullScoreAddDynamicViaStore,
  applyFullScoreRemoveArticulationViaStore,
  applyFullScoreRemoveDynamicViaStore,
  applyFullScoreReplaceDynamicViaStore,
  deleteFullScoreSelectedExpressiveMarkViaStore,
  setFullScoreArticulationKindViaStore,
  setFullScoreArticulationPlacementViaStore,
  setFullScoreDynamicPlacementViaStore,
} from "@/lib/fullScoreArticulationDynamic";
import {
  applyFullScoreAddExpressionTextViaStore,
  applyFullScoreCreateHairpinViaStore,
  applyFullScoreRemoveExpressionTextViaStore,
  deleteFullScoreSelectedHairpinExpressionViaStore,
  setFullScoreExpressionTextCategoryViaStore,
  setFullScoreExpressionTextPlacementViaStore,
  setFullScoreExpressionTextStyleViaStore,
  setFullScoreHairpinKindViaStore,
  setFullScoreHairpinPlacementViaStore,
  applyFullScoreUpdateExpressionTextViaStore,
} from "@/lib/fullScoreHairpinExpressionText";
import {
  applyFullScoreAddPedalChangeViaStore,
  applyFullScoreAddSingleTremoloViaStore,
  applyFullScoreCreateBetweenTremoloViaStore,
  applyFullScoreCreateOttavaViaStore,
  applyFullScoreCreatePedalViaStore,
  applyFullScoreRemoveTremoloViaStore,
  deleteFullScoreSelectedPerformanceMarkViaStore,
  setFullScoreOttavaKindViaStore,
  setFullScoreOttavaPlacementViaStore,
  setFullScoreOttavaTextViaStore,
  setFullScorePedalKindViaStore,
  setFullScorePedalStyleViaStore,
  setFullScoreTremoloStrokesViaStore,
} from "@/lib/fullScorePedalOttavaTremolo";
import {
  applyFullScoreAddArpeggioViaStore,
  applyFullScoreCreateGlissandoViaStore,
  applyFullScoreRemoveArpeggioViaStore,
  applyFullScoreRemoveGlissandoViaStore,
  deleteFullScoreSelectedArpeggioGlissandoViaStore,
  setFullScoreArpeggioDirectionViaStore,
  setFullScoreArpeggioSpansStavesViaStore,
  setFullScoreArpeggioStyleViaStore,
  setFullScoreGlissandoKindViaStore,
  setFullScoreGlissandoLineStyleViaStore,
  setFullScoreGlissandoTextViaStore,
} from "@/lib/fullScoreArpeggioGlissando";
import { getFullScoreInteractionSnapshot } from "@/lib/fullScoreInteraction";
import type { TransposeRangeInterval } from "@/lib/clipboard";
import type { FullScoreRepitchChangeV1 } from "@/lib/editing/commandBus/fullScoreRepitchCommands";
import type { FullScoreInputDuration } from "@/lib/fullScoreInput/types";
import {
  notifyFullScoreInputHistoryRedo,
  notifyFullScoreInputHistoryUndo,
} from "@/lib/fullScoreInput/historyBridge";
import {
  placeNotesOnDisplayStaff,
  returnNotesToHomeStaff,
} from "@/lib/notation/crossStaffPlacementCommands";
import {
  resolveCrossStaffPlacementCommands,
  type CrossStaffPlacementTarget,
} from "@/lib/notation/crossStaffPlacementCommandPolicy";
import {
  cloneCrossStaffPlacementState,
  emptyCrossStaffPlacementState,
  pruneCrossStaffPlacements,
  type CrossStaffPlacementState,
} from "@/types/crossStaffPlacement";
import {
  cloneCrossStaffBeamState,
  emptyCrossStaffBeamState,
  pruneCrossStaffBeams,
  type CrossStaffBeamState,
} from "@/types/crossStaffBeam";
import {
  cloneTieRelationState,
  emptyTieRelationState,
  pruneTieRelations,
  type RelationPlacement,
  type TieRelationState,
} from "@/types/notationTie";
import {
  cloneSlurRelationState,
  emptySlurRelationState,
  pruneSlurRelations,
  type SlurRelationState,
} from "@/types/notationSlur";
import {
  cloneTupletGroupState,
  emptyTupletGroupState,
  pruneTupletGroups,
  type TupletBracketDisplay,
  type TupletGroupState,
  type TupletNumberDisplay,
} from "@/types/notationTuplet";
import {
  cloneBeamOverrideState,
  emptyBeamOverrideState,
  pruneBeamOverrides,
  type BeamOverrideState,
} from "@/types/beamOverride";
import {
  cloneExpressiveMarkState,
  emptyExpressiveMarkState,
  pruneExpressiveMarksForNotes,
  type ArticulationKind,
  type DynamicKind,
  type ExpressiveMarkState,
  type ExpressionTextCategory,
  type ExpressionTextStyle,
  type HairpinKind,
  type MarkPlacement,
} from "@/types/expressiveMarks";
import {
  clonePerformanceMarkState,
  emptyPerformanceMarkState,
  type OttavaKind,
  type OttavaPlacement,
  type PedalKind,
  type PedalStyle,
  type PerformanceMarkState,
  type TremoloStrokes,
  type ArpeggioDirection,
  type ArpeggioStyle,
  type GlissandoKind,
  type GlissandoLineStyle,
  type GlissandoText,
} from "@/types/performanceMarks";
import {
  addArticulation,
  removeArticulation,
  setArticulationPlacement,
} from "@/lib/notation/expressive/articulationCommands";
import {
  resolveArticulationCommands,
} from "@/lib/notation/expressive/articulationCommandPolicy";
import {
  addDynamicMark,
  replaceDynamicMark,
  removeDynamicMark,
  setDynamicPlacement,
} from "@/lib/notation/expressive/dynamicCommands";
import {
  resolveDynamicCommands,
} from "@/lib/notation/expressive/dynamicCommandPolicy";
import {
  createHairpin as createHairpinCommand,
  removeHairpin as removeHairpinCommand,
  setHairpinPlacement as setHairpinPlacementCommand,
  setHairpinKind as setHairpinKindCommand,
  resolveHairpinRangeFromNotes,
  type HairpinAnchorInput,
} from "@/lib/notation/expressive/hairpinCommands";
import {
  resolveHairpinCommands,
} from "@/lib/notation/expressive/hairpinCommandPolicy";
import {
  addExpressionText as addExpressionTextCommand,
  updateExpressionText as updateExpressionTextCommand,
  removeExpressionText as removeExpressionTextCommand,
  setExpressionTextPlacement as setExpressionTextPlacementCommand,
  setExpressionTextStyle as setExpressionTextStyleCommand,
} from "@/lib/notation/expressive/expressionTextCommands";
import {
  resolveExpressionTextCommands,
} from "@/lib/notation/expressive/expressionTextCommandPolicy";
import {
  createPedalSpan as createPedalSpanCommand,
  removePedalSpan as removePedalSpanCommand,
  setPedalKind as setPedalKindCommand,
  setPedalStyle as setPedalStyleCommand,
  addPedalChange as addPedalChangeCommand,
  removePedalChange as removePedalChangeCommand,
  type PedalAnchorInput,
} from "@/lib/notation/performance/pedalCommands";
import {
  resolvePedalCommands,
} from "@/lib/notation/performance/pedalCommandPolicy";
import {
  createOttavaSpan as createOttavaSpanCommand,
  removeOttavaSpan as removeOttavaSpanCommand,
  setOttavaKind as setOttavaKindCommand,
  setOttavaPlacement as setOttavaPlacementCommand,
  setOttavaText as setOttavaTextCommand,
  type OttavaAnchorInput,
} from "@/lib/notation/performance/ottavaCommands";
import {
  resolveOttavaCommands,
} from "@/lib/notation/performance/ottavaCommandPolicy";
import {
  addSingleEventTremolo as addSingleEventTremoloCommand,
  createBetweenEventTremolo as createBetweenEventTremoloCommand,
  removeBetweenEventTremolo as removeBetweenEventTremoloCommand,
  removeSingleEventTremolo as removeSingleEventTremoloCommand,
  normalizeTremolosAfterNoteDeletion,
  setBetweenEventTremoloStrokes as setBetweenEventTremoloStrokesCommand,
  setSingleEventTremoloStrokes as setSingleEventTremoloStrokesCommand,
} from "@/lib/notation/performance/tremoloCommands";
import {
  resolveTremoloCommands,
} from "@/lib/notation/performance/tremoloCommandPolicy";
import {
  addArpeggioMark as addArpeggioMarkCommand,
  removeArpeggioMark as removeArpeggioMarkCommand,
  normalizeArpeggioMarksAfterNoteDeletion,
  setArpeggioDirection as setArpeggioDirectionCommand,
  setArpeggioSpansStaves as setArpeggioSpansStavesCommand,
  setArpeggioStyle as setArpeggioStyleCommand,
} from "@/lib/notation/performance/arpeggioCommands";
import {
  resolveArpeggioCommands,
} from "@/lib/notation/performance/arpeggioCommandPolicy";
import {
  createGlissandoRelation as createGlissandoRelationCommand,
  removeGlissandoRelation as removeGlissandoRelationCommand,
  normalizeGlissandosAfterNoteDeletion,
  setGlissandoKind as setGlissandoKindCommand,
  setGlissandoLineStyle as setGlissandoLineStyleCommand,
  setGlissandoText as setGlissandoTextCommand,
} from "@/lib/notation/performance/glissandoCommands";
import {
  resolveGlissandoCommands,
} from "@/lib/notation/performance/glissandoCommandPolicy";
import {
  createCrossStaffBeam,
  removeCrossStaffBeamsForNotes,
} from "@/lib/notation/crossStaffBeamCommands";
import {
  resolveCrossStaffBeamCommands,
  type CrossStaffBeamCommandKind,
} from "@/lib/notation/crossStaffBeamCommandPolicy";
import {
  createBeamBreak,
  createBeamJoin,
  removeBeamOverridesForNotes,
  restoreAutomaticBeaming,
} from "@/lib/notation/beamOverrideCommands";
import {
  resolveBeamOverrideCommands,
  type BeamOverrideCommandKind,
} from "@/lib/notation/beamOverrideCommandPolicy";
import {
  createTieRelation,
  removeTieRelationsForNotes,
  setTiePlacementForNotes,
} from "@/lib/notation/tieCommands";
import {
  resolveTieCommands,
  type TieCommandKind,
} from "@/lib/notation/tieCommandPolicy";
import {
  createSlurRelation,
  removeSlurRelationsForNotes,
  setSlurPlacementForNotes,
} from "@/lib/notation/slurCommands";
import {
  resolveSlurCommands,
  type SlurCommandKind,
} from "@/lib/notation/slurCommandPolicy";
import {
  createTripletGroup,
  createTupletGroup,
  removeTupletGroupsForNotes,
  setTupletBracketForNotes,
  setTupletNumberDisplayForNotes,
} from "@/lib/notation/tupletCommands";
import {
  resolveTupletCommands,
  type TupletCommandKind,
} from "@/lib/notation/tupletCommandPolicy";
import type { TupletRatio } from "@/lib/notation/tupletRatios";
import type { SelectedNotationRelation } from "@/types/notationRelationHit";
import type { SelectedExpressiveMark } from "@/types/expressiveMarkHit";
import type { SelectedPerformanceMark } from "@/types/performanceMarkHit";
import {
  removeBeamOverrideById,
  removeSlurRelationById,
  removeTieRelationById,
  removeTupletGroupById,
  setSlurPlacementById,
  setTiePlacementById,
  setTupletBracketById,
  setTupletNumberDisplayById,
} from "@/lib/notation/relations/notationRelationSelectionCommands";
import { noteUpdatesForPartRepitch } from "@/lib/notation/partStaffAwareRepitch";
import { getScoreEditorViewSnapshot } from "@/lib/scoreEditorViewStore";
import { findStaffForLegacyInstrument } from "@/lib/orchestralScore/routing/noteStaffRouting";
import { resolveCanonicalInstrumentId } from "@/lib/instrumentRegistry/canonicalInstruments";
import {
  applyAddScoreEventCommand,
  applyDeleteScoreEventCommand,
  applyUpdateScoreEventCommand,
  type AddScoreEventPayload,
  type NotationHistorySnapshot,
} from "@/lib/scoreEventCommands";
import {
  emptyNoteRoutingState,
  type NoteRoutingState,
} from "@/types/noteRouting";
import {
  cloneScoreEvents,
  legacyGlobalsFromScoreEvents,
  migrateDefaultsToScoreEvents,
} from "@/lib/scoreEvents";
import {
  advanceCaretAfterEntry,
  moveCaretHorizontally,
  stepCaretPitch,
} from "@/lib/scoreInputCaret";
import {
  allowsNoteEntry,
  allowsRestEntry,
  syncNotationToolForMode,
} from "@/lib/scoreEditMode";
import {
  dynamicToVelocity,
  tempoWordFromBpm,
  TEMPO_WORD_BPM,
  type TempoWord,
  tupletDurationFactor,
} from "@/lib/tempoOptions";
import {
  advanceWorkflowStep,
  canNavigateToStep,
  evaluateWorkflow,
} from "@/lib/workflowProgress";
import {
  createNote,
  emptyTracks,
  type GlobalSettings,
  type MixerLevels,
  type Note,
  type NotationAccidental,
  type NotationDuration,
  type NotationStaffClef,
  type NotationTool,
  type TrackFamily,
  type Tracks,
  type TupletMode,
  type ValidationIssue,
  type WorkflowStep,
} from "@/types/music";
import {
  DEFAULT_INPUT_CARET,
  type ScoreEditMode,
  type ScoreInputCaret,
} from "@/types/scoreEditMode";
import type { ScoreEventKind, ScoreEventsState } from "@/types/scoreEvents";
import {
  getDefaultInstrumentForFamily,
  getOrchestraInstrument,
} from "@/lib/orchestraInstruments";
import {
  createDefaultProjectTree,
  getSymphonyRoot,
  type ProjectNode,
} from "@/types/projectExplorer";
import {
  deleteProjectNode as deleteNodeFromTree,
  duplicateProjectNodeInTree,
  findProjectNode,
  insertProjectNode,
  patchProjectNodeMeta as patchNodeMeta,
  patchProjectNodeTiming as patchNodeTiming,
  renameProjectNode as renameNodeInTree,
  saveProjectNodeVersion as saveNodeVersion,
  type DropPosition,
} from "@/lib/projectExplorerTree";
import { collectExpandedForSearch } from "@/lib/projectExplorerFilterSearch";
import { computeExplorerExpandedIds } from "@/lib/projectExplorerMeasure";
import {
  DEFAULT_AI_COMPOSER_SETTINGS,
  type AiComposerGoal,
  type AiComposerSettings,
} from "@/types/aiComposer";
import {
  executeAiComposer,
  effectiveDensity,
  explainCurrentScore,
} from "@/lib/aiComposerEngine";
import {
  captureThemeEntry,
  cloneTracks,
  deleteThemeEntry,
  duplicateThemeEntry,
  loadThemeLibraryFromStorage,
  persistThemeLibrary,
  renameThemeEntry,
  toggleThemeFavorite,
} from "@/lib/themeLibrary";
import type { ThemeLibraryEntry, ThemeVersionKind } from "@/types/themeLibrary";
import {
  approveThemeEntry,
  captureVersionFromTracks,
  mergeVersionTracks,
} from "@/lib/versionManager";
import { applyAiSuggestion as applySuggestionPatch } from "@/lib/aiSuggestions";
import { applyConductorFix as applyConductorPatch } from "@/lib/aiConductor";
import type { AiSuggestionKind } from "@/types/aiSuggestions";
import type { ConductorFixKind } from "@/types/aiConductor";
import {
  ModulationEngine,
  UniversalTranspositionEngine,
  VoiceLeadingAfterTranspositionEngine,
} from "@/harmony";
import type { HarmonySystemId } from "@/harmony/types";
import {
  createDefaultTrackChannels,
  resolveTrackChannel,
} from "@/lib/trackMixerDefaults";
import type { TrackChannelState, TrackChannels } from "@/types/trackChannel";
import { buildMusicalModelFromStore } from "@/lib/buildMusicalModel";
import { applyHarmonicRecommendation as applyHarmonicRecPatch } from "@/lib/applyHarmonicRecommendation";
import {
  buildTensionCurve,
  regenerateWeakTensionChords,
} from "@/lib/tensionCurve";
import type { HarmonicRecommendation } from "@/harmony/harmonicRecommendation/types";
import {
  buildCompositionTimeline,
  getCompositionLevelNavigation,
} from "@/lib/compositionTimeline";
import {
  buildCompositionMap,
  getCompositionMapNavigation,
} from "@/lib/compositionMap";
import { setWorkspaceView } from "@/lib/workspaceViewStore";
import type { CompositionTimelineLevelId } from "@/types/compositionTimeline";
import {
  AI_PIPELINE_STAGES,
  executePipelineStage,
  type AiPipelineInput,
} from "@/lib/aiPipeline";
import type { AiPipelineStage } from "@/types/aiPipeline";
import { notifyGenerateComplete } from "@/lib/notifyGenerateComplete";
import { asInstrumentId, type OrchestralScoreDocument, type StaffId, type VoiceId } from "@/types/orchestralScore";
import type {
  DerivedScorePosition,
  IntegrityFlags,
  TimelineMigrationAudit,
} from "@/types/legacyTimelineMigration";
import {
  loadPersistedProject,
  safeQuickSavePayload,
} from "@/lib/orchestralScore/persistence/loadSave";
import { migrateLegacyToPersistedProject } from "@/lib/orchestralScore/migration/migrateLegacyToDocument";
import { refreshDerivedOrchestralScoreEvents } from "@/lib/orchestralScore/sync/refreshDerivedOrchestralScoreEvents";
import { applyCanonicalGlobalsPatch } from "@/lib/orchestralScore/sync/canonicalGlobalSettings";
import {
  cloneTracksForHistory,
  verifyExplicitRoutingPreserved,
  verifyStaffRoutingHistoryRestore,
} from "@/lib/engraving/partStaffHistoryDiagnostics";

export const DEFAULT_VISIBLE_INSTRUMENTS = [
  "Violin",
  "Viola",
  "Cello",
  "Flute",
  "Oboe",
  "Trumpet",
  "Timpani",
] as const;

export interface MusicStore {
  tracks: Tracks;
  globalSettings: GlobalSettings;
  step: WorkflowStep;
  setTracks: (tracks: Tracks) => void;
  addNote: (track: TrackFamily, note: Omit<Note, "id">) => void;
  updateDensity: (density: number) => void;
  nextWorkflowStep: () => void;
  setGlobalSettings: (settings: Partial<GlobalSettings>) => void;
  setStep: (step: WorkflowStep) => void;
  updateNote: (track: TrackFamily, noteId: string, updates: Partial<Note>) => void;
  /** Pitch-only edit that never rewrites staff routing / staffClef. */
  repitchNote: (track: TrackFamily, noteId: string, nextPitch: string) => void;
  removeNote: (track: TrackFamily, noteId: string) => void;
  deleteNote: (track: TrackFamily, noteId: string) => void;
  getAllNotes: () => Note[];

  activeTrack: TrackFamily;
  activeInstrument: string;
  activeInstrumentsByFamily: Record<TrackFamily, string>;
  aiConductor: boolean;
  isPlaying: boolean;
  playbackPosition: number;
  mixerLevels: MixerLevels;
  trackChannels: TrackChannels;
  mixerModeOpen: boolean;
  formTimelineOpen: boolean;
  explorerRailOpen: boolean;
  selectedNoteIds: string[];
  /** Current Part relation selection — mutually exclusive with note selection. */
  selectedNotationRelation: SelectedNotationRelation | null;
  /** Phase 2F.5F — selected expressive mark (canonical ID). */
  selectedExpressiveMark: SelectedExpressiveMark | null;
  /** Phase 2F.6G — selected performance mark (canonical ID). */
  selectedPerformanceMark: SelectedPerformanceMark | null;
  /** Phase 2F.5C — selected staff-positioned dynamic mark. */
  selectedDynamicMarkId: string | null;
  /** Phase 2F.5D — selected explicit hairpin. */
  selectedHairpinId: string | null;
  /**
   * Phase 2F.5D — optional hairpin range start caret anchor.
   * Combined with the current caret as end when creating without a note range.
   */
  hairpinRangeStart: HairpinAnchorInput | null;
  /** Phase 2F.5E — selected expression / technique text mark. */
  selectedExpressionTextId: string | null;
  /** Phase 2F.6B — selected explicit pedal span. */
  selectedPedalId: string | null;
  /**
   * Phase 2F.6B — optional pedal range start caret anchor.
   * Combined with the current caret as end when creating without a note range.
   */
  pedalRangeStart: PedalAnchorInput | null;
  /** Phase 2F.6C — selected explicit ottava span. */
  selectedOttavaId: string | null;
  /**
   * Phase 2F.6C — optional ottava range start caret anchor.
   * Combined with the current caret as end when creating without a note range.
   */
  ottavaRangeStart: OttavaAnchorInput | null;
  /** Phase 2F.6D — selected explicit tremolo mark. */
  selectedTremoloId: string | null;
  /** Phase 2F.6E — selected explicit arpeggio mark. */
  selectedArpeggioId: string | null;
  /** Phase 2F.6F — selected explicit glissando mark. */
  selectedGlissandoId: string | null;
  pianoRollZoom: number;
  notationZoom: number;
  notationSnapGrid: number;
  aiPrompt: string;
  leitmotif: string | null;
  isGenerating: boolean;
  aiGoal: AiComposerGoal;
  aiComposerSettings: AiComposerSettings;
  aiLastExplanation: string | null;
  aiLastSummary: string | null;
  validationIssues: ValidationIssue[];
  visibleInstruments: string[];
  instrumentInspectorOpen: boolean;

  setActiveTrack: (track: TrackFamily) => void;
  setActiveInstrument: (instrumentId: string) => void;
  /** Enable/disable a project instrument for Full Score + Current Part together. */
  setProjectInstrumentVisible: (legacyOrTemplateId: string, visible: boolean) => void;
  setInstrumentInspectorOpen: (open: boolean) => void;
  setAiConductor: (on: boolean) => void;
  setPlaying: (playing: boolean) => void;
  setPlaybackPosition: (pos: number) => void;
  setMixerLevel: (family: TrackFamily, level: number) => void;
  patchTrackChannel: (instrumentId: string, patch: Partial<TrackChannelState>) => void;
  getTrackChannel: (instrumentId: string) => TrackChannelState;
  setMixerModeOpen: (open: boolean) => void;
  toggleMixerMode: () => void;
  setFormTimelineOpen: (open: boolean) => void;
  toggleFormTimeline: () => void;
  setExplorerRailOpen: (open: boolean) => void;
  toggleExplorerRail: () => void;
  setSelectedNoteIds: (ids: string[]) => void;
  setSelectedNotationRelation: (
    relation: SelectedNotationRelation | null
  ) => void;
  clearSelectedNotationRelation: () => void;
  /** Remove the selected relation only (notes untouched). Current Part only. */
  deleteSelectedNotationRelation: () => void;
  setSelectedExpressiveMark: (mark: SelectedExpressiveMark | null) => void;
  clearSelectedExpressiveMark: () => void;
  /** Remove the selected expressive mark only (notes untouched). Current Part only. */
  deleteSelectedExpressiveMark: () => void;
  setSelectedPerformanceMark: (mark: SelectedPerformanceMark | null) => void;
  clearSelectedPerformanceMark: () => void;
  /** Remove the selected performance mark only (notes untouched). Current Part only. */
  deleteSelectedPerformanceMark: () => void;
  setSelectedHairpinKind: (kind: HairpinKind) => void;
  setSelectedArticulationKind: (kind: ArticulationKind) => void;
  setSelectedArticulationPlacement: (placement: MarkPlacement) => void;
  setPianoRollZoom: (zoom: number) => void;
  setNotationZoom: (zoom: number) => void;
  setNotationSnapGrid: (grid: number) => void;
  setAiPrompt: (prompt: string) => void;
  setLeitmotif: (tag: string | null) => void;
  setAiGoal: (goal: AiComposerGoal) => void;
  setAiComposerSettings: (settings: Partial<AiComposerSettings>) => void;
  toggleInstrumentVisibility: (instrumentName: string) => void;
  selectOnlyInstruments: (instrumentNames: string[]) => void;

  runAiComposer: (options?: { regenerate?: boolean }) => Promise<void>;
  continueAiComposer: () => Promise<void>;
  explainAiResult: () => void;
  generateFromPrompt: () => Promise<void>;
  aiPipelineCompletedStages: AiPipelineStage[];
  aiPipelineRunningStage: AiPipelineStage | null;
  runAiPipelineStage: (stage: AiPipelineStage) => Promise<void>;
  runFullAiPipeline: () => Promise<void>;
  callAndResponse: () => Promise<void>;
  modulateSelection: () => void;
  fixNote: (issue: ValidationIssue) => void;
  runValidation: () => void;

  notationTool: NotationTool;
  scoreEditMode: ScoreEditMode;
  inputCaret: ScoreInputCaret;
  notationDuration: NotationDuration;
  notationAccidental: NotationAccidental;
  tupletMode: TupletMode;
  dynamicMarking: string | null;
  notationDotted: boolean;
  tieEnabled: boolean;
  articulationAccent: boolean;
  articulationStaccato: boolean;
  tempoWord: TempoWord;
  showMeasureNumbers: boolean;
  timeSignature: string;
  measureChords: Record<number, string>;
  activeMeasure: number | null;
  projectTree: ProjectNode;
  expandedProjectIds: string[];
  selectedProjectNodeId: string | null;
  explorerSearch: string;
  explorerFilter: import("@/types/projectExplorer").ExplorerFilter;
  editorFocusNonce: number;
  themeLibrary: ThemeLibraryEntry[];
  themeLibraryHydrated: boolean;
  selectedThemeLibraryId: string | null;
  harmonySystemId: HarmonySystemId;
  clipboard: Note[];
  scoreEvents: ScoreEventsState;
  historyPast: NotationHistorySnapshot[];
  historyFuture: NotationHistorySnapshot[];
  orchestralDocument: OrchestralScoreDocument | null;
  derivedScorePositions: Record<string, DerivedScorePosition>;
  integrityFlags: IntegrityFlags;
  timelineMigrationAudit: TimelineMigrationAudit | null;

  setNotationTool: (tool: NotationTool) => void;
  setScoreEditMode: (mode: ScoreEditMode) => void;
  setInputCaret: (caret: ScoreInputCaret) => void;
  moveInputCaret: (direction: "left" | "right" | "up" | "down") => void;
  insertAtInputCaret: () => void;
  insertRestAtInputCaret: () => void;
  deleteSelectedMaterial: () => void;
  navigateScoreSelection: (delta: number, extend: boolean) => void;
  setNotationDuration: (duration: NotationDuration) => void;
  setNotationAccidental: (acc: NotationAccidental) => void;
  setTupletMode: (mode: TupletMode) => void;
  setDynamicMarking: (mark: string | null) => void;
  setNotationDotted: (dotted: boolean) => void;
  setTieEnabled: (enabled: boolean) => void;
  setArticulationAccent: (enabled: boolean) => void;
  setArticulationStaccato: (enabled: boolean) => void;
  setTempoWord: (word: TempoWord) => void;
  setShowMeasureNumbers: (show: boolean) => void;
  setTimeSignature: (sig: string) => void;
  addScoreEventAtMeasure: (
    measure: number,
    payload: AddScoreEventPayload,
    beat?: number
  ) => void;
  updateScoreEvent: (
    kind: ScoreEventKind,
    id: string,
    patch: Record<string, unknown>
  ) => void;
  deleteScoreEvent: (kind: ScoreEventKind, id: string) => void;
  setMeasureChord: (measure: number, chord: string) => void;
  setActiveMeasure: (measure: number | null) => void;
  jumpToMeasure: (measure: number) => void;
  navigateCompositionLevel: (levelId: CompositionTimelineLevelId) => void;
  navigateCompositionMapNode: (nodeId: string) => void;
  toggleProjectExpand: (id: string) => void;
  selectProjectNode: (id: string) => void;
  renameProjectNode: (id: string, name: string) => void;
  duplicateProjectNode: (id: string) => void;
  deleteProjectNode: (id: string) => void;
  moveProjectNode: (
    dragId: string,
    targetId: string,
    position: DropPosition
  ) => void;
  setExplorerSearch: (query: string) => void;
  setExplorerFilter: (filter: import("@/types/projectExplorer").ExplorerFilter) => void;
  patchProjectNodeMeta: (
    id: string,
    patch: import("@/types/projectExplorer").ProjectNodeMeta
  ) => void;
  setProjectNodeTiming: (
    id: string,
    patch: { measureStart?: number; measureEnd?: number }
  ) => void;
  toggleProjectNodeBookmark: (id: string) => void;
  toggleProjectNodeFavorite: (id: string) => void;
  toggleProjectNodePin: (id: string) => void;
  setProjectNodeColorTag: (id: string, color: string | null) => void;
  saveProjectNodeVersion: (id: string) => void;
  renameThemeLibraryEntry: (id: string, name: string) => void;
  duplicateThemeLibraryEntry: (id: string) => void;
  deleteThemeLibraryEntry: (id: string) => void;
  toggleThemeLibraryFavorite: (id: string) => void;
  reuseThemeLibraryEntry: (id: string) => void;
  restoreThemeVersion: (id: string) => void;
  approveThemeVersion: (id: string) => void;
  mergeThemeVersions: (baseId: string, sourceId: string, saveAsNew?: boolean) => void;
  saveCurrentAsThemeVersion: (input: {
    themeLineName: string;
    versionKind: ThemeVersionKind;
    projectNodeId?: string;
  }) => void;
  selectThemeLibraryEntry: (id: string | null) => void;
  hydrateThemeLibrary: () => void;
  setHarmonySystemId: (id: HarmonySystemId) => void;
  /** H7 — transpose toàn score sang key mới. */
  /** Score-wide transposition: updates written content and measure-0 key signature event. */
  changeScoreKey: (newKey: string) => void;
  /** Score-wide modulation: transposes written content and records measure-0 key signature event. */
  modulateScoreTo: (newKey: string) => void;
  applyHarmonicRecommendation: (rec: HarmonicRecommendation) => void;
  regenerateWeakTensionSections: () => void;
  regenerateTensionMeasure: (measure: number) => void;
  applyAiSuggestion: (kind: AiSuggestionKind) => void;
  applyConductorFix: (kind: ConductorFixKind) => void;
  pushHistory: () => void;
  undoNotation: () => void;
  redoNotation: () => void;
  copySelection: () => void;
  pasteClipboard: (measure?: number) => void;
  duplicateMeasure: (measure: number) => void;
  clearActiveTrack: () => void;
  quickSaveScore: () => void;
  quickLoadScore: () => void;
  addNotationAt: (
    measure: number,
    pitch: string,
    isRest?: boolean,
    staffClef?: NotationStaffClef,
    preferredBeatInMeasure?: number,
    targetStaffId?: StaffId
  ) => void;
  addPianoInputNote: (pitch: string, staffClef: NotationStaffClef) => void;
  /** One-transaction Piano/Harp chord insert with per-note staff + voice routing. */
  insertStaffAwareChord: (
    notes: readonly VoiceAwareChordNoteInput[],
    options?: {
      onsetTime?: number;
      chordDefaultStaffId?: StaffId;
    }
  ) => void;
  /** Move selected Current Part notes to upper/lower paired staff (one transaction). */
  moveSelectedNotesToPartStaff: (target: PartStaffMoveTarget) => void;
  /** Assign selected Current Part notes to Voice 1–4 (one transaction; staff unchanged). */
  assignSelectedNotesToVoice: (ordinal: VoiceOrdinal) => void;
  /** Phase 3C.6 — Full Score allowlisted note insert via command bus. */
  insertFullScoreNoteFromInput: (pitch: FullScorePitchInput) => void;
  /** Phase 17.2A — Full Score rest insert through the same transaction boundary. */
  insertFullScoreRestFromInput: () => void;
  /** Phase 3C.6 — Full Score allowlisted chord commit via command bus. */
  commitFullScoreChordFromInput: () => void;
  /** Phase 3D.7 — Full Score note edit via command bus. */
  deleteFullScoreSelection: () => void;
  repitchFullScoreSelection: (changes: FullScoreRepitchChangeV1[]) => void;
  transposeFullScoreSelection: (
    interval: FullScoreSelectionTransposeInterval
  ) => void;
  setFullScoreSelectionDuration: (
    duration: FullScoreInputDuration,
    chordPolicy?: "selectedNotes" | "wholeChord"
  ) => void;
  moveFullScoreSelectionInTime: (input: MoveFullScoreSelectionInTimeInput) => void;
  reassignFullScoreSelectionStaff: (
    targetStaffByInstrumentId: Readonly<Record<string, StaffId>>
  ) => void;
  reassignFullScoreSelectionVoice: (
    targetVoiceByInstrumentId: Readonly<Record<string, VoiceId>>
  ) => void;
  /** Phase 3E.9 — Full Score clipboard / range orchestration. */
  copyFullScoreSelection: () => void;
  cutFullScoreSelection: () => void;
  pasteFullScoreClipboard: () => void;
  deleteFullScoreRange: () => void;
  duplicateFullScoreRange: () => void;
  transposeFullScoreRange: (interval: TransposeRangeInterval) => void;
  /** Phase 3F.9 — Full Score structural measure edits via command bus. */
  insertFullScoreMeasureBefore: () => void;
  duplicateFullScoreMeasure: () => void;
  insertFullScoreMeasureAfter: () => void;
  deleteFullScoreMeasure: (options?: {
    confirmDestructive?: boolean;
    contentPolicy?: "requireEmpty" | "deleteContents";
  }) => void;
  splitFullScoreMeasureAtCaret: () => void;
  joinFullScoreMeasureWithNext: () => void;
  insertFullScoreMeasureRange: (options?: { count?: number }) => void;
  deleteFullScoreMeasureRange: (options?: {
    confirmDestructive?: boolean;
    contentPolicy?: "requireEmpty" | "deleteContents";
  }) => void;
  /** Phase 3H.9 — Full Score instrument/staff topology via command bus. */
  addFullScoreInstrument: (payload: AddInstrumentPayloadV1) => void;
  removeFullScoreInstrument: (
    payload: RemoveInstrumentPayloadV1 & { confirmDestructive?: boolean }
  ) => void;
  reorderFullScoreInstrument: (payload: ReorderInstrumentPayloadV1) => void;
  reorderFullScoreFamily: (payload: ReorderFamilyPayloadV1) => void;
  addFullScoreAuxiliaryStaff: (payload: AddAuxiliaryStaffPayloadV1) => void;
  removeFullScoreAuxiliaryStaff: (
    payload: RemoveAuxiliaryStaffPayloadV1 & { confirmDestructive?: boolean }
  ) => void;
  createFullScoreDivisi: (payload: CreateDivisiStructurePayloadV1) => void;
  updateFullScoreDivisi: (payload: UpdateDivisiStructurePayloadV1) => void;
  returnFullScoreToUnison: (payload: ReturnToUnisonPayloadV1) => void;
  removeFullScoreDivisi: (
    payload: RemoveDivisiStructurePayloadV1 & { confirmDestructive?: boolean }
  ) => void;
  setFullScoreInstrumentDoubling: (
    payload: SetInstrumentDoublingPayloadV1
  ) => void;
  addFullScoreInstrumentChange: (payload: AddInstrumentChangePayloadV1) => void;
  updateFullScoreInstrumentChange: (
    payload: UpdateInstrumentChangePayloadV1
  ) => void;
  removeFullScoreInstrumentChange: (
    payload: RemoveInstrumentChangePayloadV1
  ) => void;
  setFullScoreStaffClefPolicy: (payload: SetStaffClefPolicyPayloadV1) => void;
  setFullScoreStaffType: (payload: SetStaffTypePayloadV1) => void;
  setFullScoreInstrumentTranspositionPolicy: (
    payload: SetInstrumentTranspositionPolicyPayloadV1
  ) => void;
  setFullScoreInstrumentVisibility: (
    payload: SetInstrumentVisibilityPayloadV1
  ) => void;
  /** Phase 3I.9 — Full Score canonical score-event edits via command bus. */
  setFullScoreTimeSignature: (payload: SetTimeSignaturePayloadV1) => void;
  setFullScoreKeySignature: (payload: SetKeySignaturePayloadV1) => void;
  setFullScoreTempoMark: (payload: SetTempoMarkPayloadV1) => void;
  addFullScoreClefChange: (payload: AddClefChangePayloadV1) => void;
  addFullScoreRehearsalMark: (payload: AddRehearsalMarkPayloadV1) => void;
  setFullScoreBarNumberPolicy: (payload: SetBarNumberPolicyPayloadV1) => void;
  addFullScoreNavigationMark: (payload: AddNavigationMarkPayloadV1) => void;
  addFullScoreScoreAnnotation: (payload: AddScoreAnnotationPayloadV1) => void;
  setFullScoreStaffMeterContexts: (
    payload: SetStaffMeterContextsPayloadV1
  ) => void;
  /** Phase 3J.9 — Full Score / Current Part engraving-layout edits via command bus. */
  addFullScoreSystemBreak: (
    payload: AddSystemBreakPayloadV1,
    surface?: "fullScore" | "currentPart"
  ) => void;
  addFullScorePageBreak: (
    payload: AddPageBreakPayloadV1,
    surface?: "fullScore" | "currentPart"
  ) => void;
  setFullScorePageTemplate: (
    payload: SetPageTemplatePayloadV1,
    surface?: "fullScore" | "currentPart"
  ) => void;
  setFullScoreHeaderFooter: (
    payload: SetHeaderFooterTemplatePayloadV1,
    surface?: "fullScore" | "currentPart"
  ) => void;
  /** Set active input voice without changing staff (Current Part). */
  setInputVoice: (ordinal: VoiceOrdinal) => void;
  /** Explicit cross-staff display placement (Piano/Harp; voice ownership unchanged). */
  placeSelectedNotesOnDisplayStaff: (target: CrossStaffPlacementTarget) => void;
  /** Explicit cross-staff beam create/remove (Piano/Harp Current Part). */
  applyCrossStaffBeamCommand: (kind: CrossStaffBeamCommandKind) => void;
  applyBeamOverrideCommand: (kind: BeamOverrideCommandKind) => void;
  applyTieCommand: (kind: TieCommandKind) => void;
  setSelectedTiePlacement: (placement: RelationPlacement) => void;
  applySlurCommand: (kind: SlurCommandKind) => void;
  setSelectedSlurPlacement: (placement: RelationPlacement) => void;
  addArticulation: (kind: ArticulationKind) => void;
  removeArticulation: (kind?: ArticulationKind) => void;
  setArticulationPlacement: (placement: MarkPlacement) => void;
  addDynamicMark: (kind: DynamicKind) => void;
  replaceDynamicMark: (kind: DynamicKind) => void;
  removeDynamicMark: () => void;
  setDynamicPlacement: (placement: MarkPlacement) => void;
  setSelectedDynamicMarkId: (id: string | null) => void;
  createHairpin: (kind: HairpinKind) => void;
  removeHairpin: () => void;
  setHairpinPlacement: (placement: MarkPlacement) => void;
  setSelectedHairpinId: (id: string | null) => void;
  setHairpinRangeStartFromCaret: () => void;
  clearHairpinRangeStart: () => void;
  createPedal: (kind: PedalKind) => void;
  removePedal: () => void;
  setPedalKind: (kind: PedalKind) => void;
  setPedalStyle: (style: PedalStyle) => void;
  addPedalChange: () => void;
  removePedalChange: (changeIndex: number) => void;
  setSelectedPedalId: (id: string | null) => void;
  setPedalRangeStartFromCaret: () => void;
  clearPedalRangeStart: () => void;
  createOttava: (kind: OttavaKind) => void;
  removeOttava: () => void;
  setOttavaKind: (kind: OttavaKind) => void;
  setOttavaPlacement: (placement: OttavaPlacement) => void;
  setOttavaText: (text: string) => void;
  setSelectedOttavaId: (id: string | null) => void;
  setOttavaRangeStartFromCaret: () => void;
  clearOttavaRangeStart: () => void;
  addSingleTremolo: (strokes: TremoloStrokes) => void;
  createBetweenTremolo: (strokes: TremoloStrokes) => void;
  removeTremolo: () => void;
  setTremoloStrokes: (strokes: TremoloStrokes) => void;
  setSelectedTremoloId: (id: string | null) => void;
  addArpeggio: (style: ArpeggioStyle) => void;
  removeArpeggio: () => void;
  setArpeggioDirection: (direction: ArpeggioDirection) => void;
  setArpeggioStyle: (style: ArpeggioStyle) => void;
  setArpeggioSpansStaves: (spansStaves: boolean) => void;
  setSelectedArpeggioId: (id: string | null) => void;
  createGlissando: (kind: GlissandoKind) => void;
  removeGlissando: () => void;
  setGlissandoKind: (kind: GlissandoKind) => void;
  setGlissandoLineStyle: (lineStyle: GlissandoLineStyle) => void;
  setGlissandoText: (text: GlissandoText) => void;
  setSelectedGlissandoId: (id: string | null) => void;
  addExpressionText: (
    category: ExpressionTextCategory,
    text: string
  ) => void;
  updateExpressionText: (text: string) => void;
  removeExpressionText: () => void;
  setExpressionTextCategory: (category: ExpressionTextCategory) => void;
  setExpressionTextPlacement: (placement: MarkPlacement) => void;
  setExpressionTextStyle: (style: ExpressionTextStyle) => void;
  setSelectedExpressionTextId: (id: string | null) => void;
  applyTupletCommand: (
    kind: TupletCommandKind,
    ratio?: TupletRatio
  ) => void;
  setSelectedTupletBracket: (bracket: TupletBracketDisplay) => void;
  setSelectedTupletNumberDisplay: (numberDisplay: TupletNumberDisplay) => void;
  repairActiveTrackNotation: () => void;
}

const DEFAULT_SETTINGS: GlobalSettings = {
  tempo: 120,
  key: "C",
  density: 80,
  year: 2024,
  style: "symphonic",
};

const DEFAULT_MIXER: MixerLevels = {
  strings: 80,
  woodwinds: 70,
  brass: 65,
  percussion: 60,
};

function buildInitialOrchestralMetadata() {
  const tracks = emptyTracks();
  const scoreEvents = migrateDefaultsToScoreEvents({
    tempo: DEFAULT_SETTINGS.tempo,
    key: DEFAULT_SETTINGS.key,
    timeSignature: "4/4",
    tempoText: "Allegro",
  });
  const migrated = migrateLegacyToPersistedProject({
    tracks,
    scoreEvents,
    timeSignature: "4/4",
    title: "Untitled Score",
  });
  return {
    orchestralDocument: migrated.project.orchestralDocument ?? null,
    derivedScorePositions: migrated.derivedScorePositions,
    integrityFlags: migrated.integrityFlags,
    timelineMigrationAudit: migrated.project.timelineMigrationAudit ?? null,
  };
}

const INITIAL_ORCHESTRAL = buildInitialOrchestralMetadata();

function syncOrchestralDerivedScoreEvents(
  orchestralDocument: OrchestralScoreDocument | null,
  scoreEvents: ScoreEventsState
): OrchestralScoreDocument | null {
  return refreshDerivedOrchestralScoreEvents({
    orchestralDocument,
    scoreEvents,
  }).orchestralDocument;
}

function cloneNoteRouting(routing: NoteRoutingState): NoteRoutingState {
  const assignments: NoteRoutingState["assignments"] = {};
  for (const [noteId, assignment] of Object.entries(routing.assignments)) {
    assignments[noteId] = { ...assignment };
  }
  return {
    assignments,
    contentFingerprint: routing.contentFingerprint,
    staleHeuristicNoteIds: [...routing.staleHeuristicNoteIds],
  };
}

function pruneNoteRoutingAssignments(
  routing: NoteRoutingState,
  noteIds: readonly string[]
): NoteRoutingState {
  if (noteIds.length === 0) return routing;
  const remove = new Set(noteIds);
  let changed = false;
  const assignments: NoteRoutingState["assignments"] = {};
  for (const [noteId, assignment] of Object.entries(routing.assignments)) {
    if (remove.has(noteId)) {
      changed = true;
      continue;
    }
    assignments[noteId] = { ...assignment };
  }
  if (!changed) return routing;
  return {
    assignments,
    contentFingerprint: routing.contentFingerprint,
    staleHeuristicNoteIds: routing.staleHeuristicNoteIds.filter(
      (id) => !remove.has(id)
    ),
  };
}

function cloneVoiceRouting(routing: VoiceRoutingState): VoiceRoutingState {
  const assignments: VoiceRoutingState["assignments"] = {};
  for (const [noteId, assignment] of Object.entries(routing.assignments)) {
    assignments[noteId] = { ...assignment };
  }
  return { assignments };
}

function snapshotNotationHistory(state: {
  tracks: Tracks;
  scoreEvents: ScoreEventsState;
  orchestralDocument: OrchestralScoreDocument | null;
  /** Phase 5.10 — narrow applied-generation provenance when present on callers. */
  appliedGenerationProvenance?: NotationHistorySnapshot["appliedGenerationProvenance"];
}): NotationHistorySnapshot {
  const provenance =
    state.appliedGenerationProvenance ??
    (
      state as {
        appliedGenerationProvenance?: NotationHistorySnapshot["appliedGenerationProvenance"];
      }
    ).appliedGenerationProvenance;
  return {
    tracks: cloneTracksForHistory(state.tracks),
    scoreEvents: cloneScoreEvents(state.scoreEvents),
    noteRouting: cloneNoteRouting(
      state.orchestralDocument?.noteRouting ?? emptyNoteRoutingState()
    ),
    voiceRouting: cloneVoiceRouting(
      state.orchestralDocument?.voiceRouting ?? emptyVoiceRoutingState()
    ),
    crossStaffPlacements: cloneCrossStaffPlacementState(
      state.orchestralDocument?.crossStaffPlacements ??
        emptyCrossStaffPlacementState()
    ),
    crossStaffBeams: cloneCrossStaffBeamState(
      state.orchestralDocument?.crossStaffBeams ?? emptyCrossStaffBeamState()
    ),
    ties: cloneTieRelationState(
      state.orchestralDocument?.ties ?? emptyTieRelationState()
    ),
    slurs: cloneSlurRelationState(
      state.orchestralDocument?.slurs ?? emptySlurRelationState()
    ),
    tuplets: cloneTupletGroupState(
      state.orchestralDocument?.tuplets ?? emptyTupletGroupState()
    ),
    beamOverrides: cloneBeamOverrideState(
      state.orchestralDocument?.beamOverrides ?? emptyBeamOverrideState()
    ),
    expressiveMarks: cloneExpressiveMarkState(
      state.orchestralDocument?.expressiveMarks ?? emptyExpressiveMarkState()
    ),
    performanceMarks: clonePerformanceMarkState(
      state.orchestralDocument?.performanceMarks ?? emptyPerformanceMarkState()
    ),
    ...(state.orchestralDocument?.layoutProfiles
      ? { layoutProfiles: state.orchestralDocument.layoutProfiles }
      : {}),
    ...(state.orchestralDocument?.engravingDirectives
      ? { engravingDirectives: state.orchestralDocument.engravingDirectives }
      : {}),
    ...(state.orchestralDocument?.pageTemplates
      ? { pageTemplates: state.orchestralDocument.pageTemplates }
      : {}),
    ...(provenance
      ? {
          appliedGenerationProvenance: JSON.parse(
            JSON.stringify(provenance)
          ) as NotationHistorySnapshot["appliedGenerationProvenance"],
        }
      : {}),
  };
}

function collectTrackNoteIds(tracks: Tracks): string[] {
  return [
    ...tracks.strings,
    ...tracks.woodwinds,
    ...tracks.brass,
    ...tracks.percussion,
  ].map((note) => note.id);
}

function fullScoreEditHooks(
  get: () => MusicStore,
  set: (
    partial:
      | Partial<MusicStore>
      | ((state: MusicStore) => Partial<MusicStore>)
  ) => void
): FullScoreEditStoreHooks {
  return {
    getTracks: () => get().tracks,
    getScoreEvents: () => get().scoreEvents,
    getDocument: () => get().orchestralDocument,
    pushHistory: () => get().pushHistory(),
    setScoreState: (patch) => set(patch),
    runValidation: () => get().runValidation(),
  };
}

function topologyStoreHooks(
  get: () => MusicStore,
  set: (
    partial:
      | Partial<MusicStore>
      | ((state: MusicStore) => Partial<MusicStore>)
  ) => void
): TopologyStoreHooks {
  return {
    ...fullScoreEditHooks(get, set),
    getActiveInstrument: () => get().activeInstrument,
    getActiveTrack: () => get().activeTrack,
    setActivePart: ({ activeInstrument, activeTrack }) => {
      set((state) => ({
        activeInstrument,
        activeTrack,
        activeInstrumentsByFamily: {
          ...state.activeInstrumentsByFamily,
          [activeTrack]: activeInstrument,
        },
      }));
    },
    clearPartScopedUiState: () => {
      set({
        selectedNoteIds: [],
        selectedNotationRelation: null,
        selectedExpressiveMark: null,
        selectedPerformanceMark: null,
      });
    },
  };
}

function restoreOrchestralAfterHistory(
  orchestralDocument: OrchestralScoreDocument | null,
  scoreEvents: ScoreEventsState,
  noteRouting: NoteRoutingState,
  voiceRouting: VoiceRoutingState = emptyVoiceRoutingState(),
  crossStaffPlacements: CrossStaffPlacementState = emptyCrossStaffPlacementState(),
  crossStaffBeams: CrossStaffBeamState = emptyCrossStaffBeamState(),
  ties: TieRelationState = emptyTieRelationState(),
  slurs: SlurRelationState = emptySlurRelationState(),
  tuplets: TupletGroupState = emptyTupletGroupState(),
  beamOverrides: BeamOverrideState = emptyBeamOverrideState(),
  expressiveMarks: ExpressiveMarkState = emptyExpressiveMarkState(),
  performanceMarks: PerformanceMarkState = emptyPerformanceMarkState()
): OrchestralScoreDocument | null {
  const synced = syncOrchestralDerivedScoreEvents(orchestralDocument, scoreEvents);
  if (!synced) return null;
  return {
    ...synced,
    noteRouting: cloneNoteRouting(noteRouting),
    voiceRouting: cloneVoiceRouting(voiceRouting),
    crossStaffPlacements: cloneCrossStaffPlacementState(crossStaffPlacements),
    crossStaffBeams: cloneCrossStaffBeamState(crossStaffBeams),
    ties: cloneTieRelationState(ties),
    slurs: cloneSlurRelationState(slurs),
    tuplets: cloneTupletGroupState(tuplets),
    beamOverrides: cloneBeamOverrideState(beamOverrides),
    expressiveMarks: cloneExpressiveMarkState(expressiveMarks),
    performanceMarks: clonePerformanceMarkState(performanceMarks),
  };
}

export const useMusicStore = create<MusicStore>((set, get) => ({
  tracks: emptyTracks(),
  globalSettings: DEFAULT_SETTINGS,
  step: "INSPIRATION",

  activeTrack: "strings",
  activeInstrument: "violin1",
  activeInstrumentsByFamily: {
    strings: "violin1",
    woodwinds: "flute",
    brass: "trumpet",
    percussion: "timpani",
  },
  aiConductor: true,
  isPlaying: false,
  playbackPosition: 0,
  mixerLevels: DEFAULT_MIXER,
  trackChannels: createDefaultTrackChannels(),
  mixerModeOpen: false,
  formTimelineOpen: false,
  explorerRailOpen: true,
  selectedNoteIds: [],
  selectedNotationRelation: null,
  selectedExpressiveMark: null,
  selectedPerformanceMark: null,
  selectedDynamicMarkId: null,
  selectedHairpinId: null,
  hairpinRangeStart: null,
  selectedExpressionTextId: null,
  selectedPedalId: null,
  pedalRangeStart: null,
  selectedOttavaId: null,
  ottavaRangeStart: null,
  selectedTremoloId: null,
  selectedArpeggioId: null,
  selectedGlissandoId: null,
  pianoRollZoom: 1,
  notationZoom: 1,
  notationSnapGrid: 0.125,
  aiPrompt: "",
  leitmotif: null,
  isGenerating: false,
  aiPipelineCompletedStages: [],
  aiPipelineRunningStage: null,
  aiGoal: "COMPOSE",
  aiComposerSettings: { ...DEFAULT_AI_COMPOSER_SETTINGS },
  aiLastExplanation: null,
  aiLastSummary: null,
  validationIssues: [],
  visibleInstruments: [...DEFAULT_VISIBLE_INSTRUMENTS],
  instrumentInspectorOpen: false,

  notationTool: "select",
  scoreEditMode: "select",
  inputCaret: { ...DEFAULT_INPUT_CARET },
  notationDuration: "q",
  notationAccidental: null,
  tupletMode: "normal",
  dynamicMarking: null,
  notationDotted: false,
  tieEnabled: false,
  articulationAccent: false,
  articulationStaccato: false,
  tempoWord: "Allegro",
  showMeasureNumbers: true,
  timeSignature: "4/4",
  measureChords: { 0: "C", 1: "F", 2: "G", 3: "C" },
  activeMeasure: null,
  projectTree: createDefaultProjectTree(),
  expandedProjectIds: computeExplorerExpandedIds(
    createDefaultProjectTree(),
    "symphony-1"
  ),
  selectedProjectNodeId: "symphony-1",
  explorerSearch: "",
  explorerFilter: "structure",
  editorFocusNonce: 0,
  themeLibrary: [],
  themeLibraryHydrated: false,
  selectedThemeLibraryId: null,
  harmonySystemId: "classical_common_practice",
  clipboard: [],
  scoreEvents: migrateDefaultsToScoreEvents({
    tempo: 120,
    key: "C",
    timeSignature: "4/4",
    tempoText: "Allegro",
  }),
  historyPast: [],
  historyFuture: [],
  orchestralDocument: INITIAL_ORCHESTRAL.orchestralDocument,
  derivedScorePositions: INITIAL_ORCHESTRAL.derivedScorePositions,
  integrityFlags: INITIAL_ORCHESTRAL.integrityFlags,
  timelineMigrationAudit: INITIAL_ORCHESTRAL.timelineMigrationAudit,

  setNotationTool: (tool) => {
    if (tool === "eraser") {
      set({ notationTool: tool, scoreEditMode: "select" });
      return;
    }
    if (tool === "pen") {
      get().setScoreEditMode("noteInput");
      return;
    }
    if (tool === "select") {
      get().setScoreEditMode("select");
      return;
    }
    if (tool === "rest") {
      set({ scoreEditMode: "noteInput", notationTool: "rest" });
      return;
    }
    set({ notationTool: tool });
  },

  setScoreEditMode: (mode) => {
    const state = get();
    const notationTool = syncNotationToolForMode(mode);
    const measure = state.activeMeasure ?? state.inputCaret.measure;
    const inputCaret = { ...state.inputCaret, measure };
    set({
      scoreEditMode: mode,
      notationTool: state.notationTool === "eraser" && mode === "select" ? "eraser" : notationTool,
      inputCaret,
      activeMeasure: measure,
    });
  },

  setInputCaret: (caret) => set({ inputCaret: caret, activeMeasure: caret.measure }),

  moveInputCaret: (direction) => {
    const state = get();
    const { measureBeats } = parseTimeSignature(state.timeSignature);
    let next = state.inputCaret;
    if (direction === "left" || direction === "right") {
      next = moveCaretHorizontally(
        next,
        direction,
        measureBeats,
        state.notationSnapGrid,
        state.notationDuration,
        state.notationDotted
      );
    } else {
      next = stepCaretPitch(next, direction);
    }
    set({ inputCaret: next, activeMeasure: next.measure });
  },

  insertAtInputCaret: () => {
    const state = get();
    if (!allowsNoteEntry(state.scoreEditMode)) return;
    const beforeCount = state.tracks[state.activeTrack].length;
    get().addNotationAt(
      state.inputCaret.measure,
      state.inputCaret.pitch,
      false,
      state.inputCaret.clef,
      state.inputCaret.beatInMeasure,
      state.inputCaret.staffId
    );
    const after = get();
    if (after.tracks[after.activeTrack].length > beforeCount) {
      const { measureBeats } = parseTimeSignature(after.timeSignature);
      set({
        inputCaret: advanceCaretAfterEntry(
          after.inputCaret,
          after.notationDuration,
          measureBeats,
          after.notationDotted,
          after.notationSnapGrid
        ),
      });
    }
  },

  insertRestAtInputCaret: () => {
    const state = get();
    if (!allowsRestEntry(state.scoreEditMode)) return;
    get().addNotationAt(
      state.inputCaret.measure,
      state.inputCaret.pitch,
      true,
      state.inputCaret.clef,
      state.inputCaret.beatInMeasure,
      state.inputCaret.staffId
    );
    const after = get();
    const { measureBeats } = parseTimeSignature(after.timeSignature);
    set({
      inputCaret: advanceCaretAfterEntry(
        after.inputCaret,
        after.notationDuration,
        measureBeats,
        after.notationDotted,
        after.notationSnapGrid
      ),
    });
  },

  deleteSelectedMaterial: () => {
    const { selectedNoteIds, activeTrack, tracks, orchestralDocument } = get();
    if (selectedNoteIds.length === 0) return;
    get().pushHistory();
    const nextRouting = orchestralDocument
      ? pruneNoteRoutingAssignments(
          orchestralDocument.noteRouting,
          selectedNoteIds
        )
      : null;
    const nextVoiceRouting = orchestralDocument
      ? pruneVoiceRoutingAssignments(
          orchestralDocument.voiceRouting ?? emptyVoiceRoutingState(),
          selectedNoteIds
        )
      : null;
    const nextPlacements = orchestralDocument
      ? pruneCrossStaffPlacements(
          orchestralDocument.crossStaffPlacements ??
            emptyCrossStaffPlacementState(),
          selectedNoteIds
        )
      : null;
    const nextBeams = orchestralDocument
      ? pruneCrossStaffBeams(
          orchestralDocument.crossStaffBeams ?? emptyCrossStaffBeamState(),
          selectedNoteIds
        )
      : null;
    const nextTies = orchestralDocument
      ? pruneTieRelations(
          orchestralDocument.ties ?? emptyTieRelationState(),
          selectedNoteIds
        )
      : null;
    const nextSlurs = orchestralDocument
      ? pruneSlurRelations(
          orchestralDocument.slurs ?? emptySlurRelationState(),
          selectedNoteIds
        )
      : null;
    const nextTuplets = orchestralDocument
      ? pruneTupletGroups(
          orchestralDocument.tuplets ?? emptyTupletGroupState(),
          selectedNoteIds
        )
      : null;
    const nextBeamOverrides = orchestralDocument
      ? pruneBeamOverrides(
          orchestralDocument.beamOverrides ?? emptyBeamOverrideState(),
          selectedNoteIds
        )
      : null;
    const nextExpressiveMarks = orchestralDocument
      ? pruneExpressiveMarksForNotes(
          orchestralDocument.expressiveMarks ?? emptyExpressiveMarkState(),
          selectedNoteIds
        )
      : null;
    const nextPerformanceMarks = orchestralDocument
      ? normalizeGlissandosAfterNoteDeletion(
          normalizeArpeggioMarksAfterNoteDeletion(
            normalizeTremolosAfterNoteDeletion(
              orchestralDocument.performanceMarks ?? emptyPerformanceMarkState(),
              selectedNoteIds
            ),
            selectedNoteIds,
            tracks,
            nextRouting ?? undefined,
            orchestralDocument
          ),
          selectedNoteIds
        )
      : null;
    set({
      tracks: {
        ...tracks,
        [activeTrack]: tracks[activeTrack].filter((n) => !selectedNoteIds.includes(n.id)),
      },
      selectedNoteIds: [],
      orchestralDocument:
        orchestralDocument && nextRouting
          ? {
              ...orchestralDocument,
              noteRouting: nextRouting,
              voiceRouting: nextVoiceRouting ?? emptyVoiceRoutingState(),
              crossStaffPlacements:
                nextPlacements ?? emptyCrossStaffPlacementState(),
              crossStaffBeams: nextBeams ?? emptyCrossStaffBeamState(),
              ties: nextTies ?? emptyTieRelationState(),
              slurs: nextSlurs ?? emptySlurRelationState(),
              tuplets: nextTuplets ?? emptyTupletGroupState(),
              beamOverrides: nextBeamOverrides ?? emptyBeamOverrideState(),
              expressiveMarks:
                nextExpressiveMarks ?? emptyExpressiveMarkState(),
              performanceMarks:
                nextPerformanceMarks ?? emptyPerformanceMarkState(),
            }
          : orchestralDocument,
    });
    get().runValidation();
  },

  navigateScoreSelection: (delta, extend) => {
    const state = get();
    const nextMeasure = Math.max(0, (state.activeMeasure ?? 0) + delta);
    const { measureBeats } = parseTimeSignature(state.timeSignature);
    if (extend) {
      const inMeasure = notesInMeasure(state.tracks[state.activeTrack], nextMeasure, measureBeats);
      const ids = inMeasure.filter((n) => n.velocity > 0).map((n) => n.id);
      set({
        activeMeasure: nextMeasure,
        selectedNoteIds: [...new Set([...state.selectedNoteIds, ...ids])],
      });
      return;
    }
    set({ activeMeasure: nextMeasure, selectedNoteIds: [] });
  },

  setNotationDuration: (duration) => set({ notationDuration: duration }),
  setNotationAccidental: (acc) => set({ notationAccidental: acc }),
  setTupletMode: (mode) => set({ tupletMode: mode }),
  setDynamicMarking: (mark) => set({ dynamicMarking: mark }),
  setNotationDotted: (dotted) => set({ notationDotted: dotted }),
  setTieEnabled: (enabled) => set({ tieEnabled: enabled }),
  setArticulationAccent: (enabled) => set({ articulationAccent: enabled }),
  setArticulationStaccato: (enabled) => set({ articulationStaccato: enabled }),
  setTempoWord: (word) => {
    const bpm = TEMPO_WORD_BPM[word];
    set((state) => {
      const canonical = applyCanonicalGlobalsPatch(
        {
          scoreEvents: state.scoreEvents,
          globalSettings: state.globalSettings,
          orchestralDocument: state.orchestralDocument,
        },
        { tempo: bpm, tempoText: word }
      );
      return {
        tempoWord: word,
        ...canonical,
      };
    });
  },
  setShowMeasureNumbers: (show) => set({ showMeasureNumbers: show }),
  setTimeSignature: (sig) => {
    get().pushHistory();
    set((state) => {
      const canonical = applyCanonicalGlobalsPatch(
        {
          scoreEvents: state.scoreEvents,
          globalSettings: state.globalSettings,
          orchestralDocument: state.orchestralDocument,
        },
        { timeSignature: sig }
      );
      return {
        scoreEvents: canonical.scoreEvents,
        globalSettings: canonical.globalSettings,
        timeSignature: canonical.timeSignature,
        orchestralDocument: canonical.orchestralDocument,
      };
    });
    get().runValidation();
  },

  addScoreEventAtMeasure: (measure, payload, beat = 0) => {
    get().pushHistory();
    set((state) => {
      const scoreEvents = applyAddScoreEventCommand(
        state.scoreEvents,
        measure,
        payload,
        beat
      );
      const legacy = legacyGlobalsFromScoreEvents(scoreEvents);
      return {
        scoreEvents,
        globalSettings: {
          ...state.globalSettings,
          tempo: legacy.tempo,
          key: legacy.key,
        },
        timeSignature: legacy.timeSignature,
        tempoWord: legacy.tempoText
          ? (legacy.tempoText as TempoWord)
          : tempoWordFromBpm(legacy.tempo),
        orchestralDocument: syncOrchestralDerivedScoreEvents(
          state.orchestralDocument,
          scoreEvents
        ),
      };
    });
    get().runValidation();
  },

  updateScoreEvent: (kind, id, patch) => {
    get().pushHistory();
    set((state) => {
      const scoreEvents = applyUpdateScoreEventCommand(state.scoreEvents, kind, id, patch);
      const legacy = legacyGlobalsFromScoreEvents(scoreEvents);
      return {
        scoreEvents,
        globalSettings: {
          ...state.globalSettings,
          tempo: legacy.tempo,
          key: legacy.key,
        },
        timeSignature: legacy.timeSignature,
        tempoWord: legacy.tempoText
          ? (legacy.tempoText as TempoWord)
          : tempoWordFromBpm(legacy.tempo),
        orchestralDocument: syncOrchestralDerivedScoreEvents(
          state.orchestralDocument,
          scoreEvents
        ),
      };
    });
    get().runValidation();
  },

  deleteScoreEvent: (kind, id) => {
    if (kind === "tempo" && id === "tempo-init") return;
    if (kind === "keySignature" && id === "key-init") return;
    if (kind === "timeSignature" && id === "meter-init") return;
    get().pushHistory();
    set((state) => {
      const scoreEvents = applyDeleteScoreEventCommand(state.scoreEvents, kind, id);
      const legacy = legacyGlobalsFromScoreEvents(scoreEvents);
      return {
        scoreEvents,
        globalSettings: {
          ...state.globalSettings,
          tempo: legacy.tempo,
          key: legacy.key,
        },
        timeSignature: legacy.timeSignature,
        tempoWord: legacy.tempoText
          ? (legacy.tempoText as TempoWord)
          : tempoWordFromBpm(legacy.tempo),
        orchestralDocument: syncOrchestralDerivedScoreEvents(
          state.orchestralDocument,
          scoreEvents
        ),
      };
    });
    get().runValidation();
  },

  setMeasureChord: (measure, chord) =>
    set((state) => ({
      measureChords: { ...state.measureChords, [measure]: chord },
    })),
  setActiveMeasure: (measure) => set({ activeMeasure: measure }),

  jumpToMeasure: (measure) => {
    set({
      activeMeasure: measure,
      editorFocusNonce: Date.now(),
    });
    if (typeof document !== "undefined") {
      requestAnimationFrame(() => {
        document
          .getElementById("notation-editor-root")
          ?.scrollIntoView({ behavior: "smooth", block: "nearest" });
      });
    }
  },

  navigateCompositionLevel: (levelId) => {
    const state = get();
    const snapshot = buildCompositionTimeline({
      tracks: state.tracks,
      projectTree: state.projectTree,
      selectedProjectNodeId: state.selectedProjectNodeId,
      activeMeasure: state.activeMeasure,
      step: state.step,
      timeSignature: state.timeSignature,
      aiPrompt: state.aiPrompt,
      leitmotif: state.leitmotif,
      measureChords: state.measureChords,
    });
    const nav = getCompositionLevelNavigation(levelId, snapshot);
    set({
      step: nav.workflowStep,
      ...(nav.projectNodeId
        ? { selectedProjectNodeId: nav.projectNodeId }
        : {}),
    });
    get().jumpToMeasure(nav.startMeasure);
  },

  navigateCompositionMapNode: (nodeId) => {
    const state = get();
    const snapshot = buildCompositionMap({
      projectTree: state.projectTree,
      tracks: state.tracks,
      selectedProjectNodeId: state.selectedProjectNodeId,
      activeMeasure: state.activeMeasure,
      step: state.step,
      timeSignature: state.timeSignature,
      aiPrompt: state.aiPrompt,
      leitmotif: state.leitmotif,
      measureChords: state.measureChords,
    });
    const nav = getCompositionMapNavigation(snapshot, nodeId);
    if (!nav) return;

    setWorkspaceView("compose");

    if (nav.projectNodeId) {
      get().selectProjectNode(nav.projectNodeId);
      return;
    }

    if (nav.workflowStep) {
      set({ step: nav.workflowStep });
    }
    get().jumpToMeasure(nav.measureStart);
  },

  toggleProjectExpand: (id) =>
    set((state) => {
      const open = state.expandedProjectIds.includes(id);
      return {
        expandedProjectIds: open
          ? state.expandedProjectIds.filter((x) => x !== id)
          : [...state.expandedProjectIds, id],
      };
    }),

  selectProjectNode: (id) => {
    const state = get();

    if (id.startsWith("draft-")) {
      const draftId = id.slice("draft-".length);
      const entry = state.themeLibrary.find((e) => e.id === draftId);
      const expanded = computeExplorerExpandedIds(
        state.projectTree,
        id,
        state.explorerSearch
      );
      set({
        selectedProjectNodeId: id,
        selectedThemeLibraryId: draftId,
        activeMeasure: 0,
        editorFocusNonce: Date.now(),
        formTimelineOpen: true,
        expandedProjectIds: expanded,
      });
      get().jumpToMeasure(entry?.measureCount ? 0 : 0);
      return;
    }

    const node = findProjectNode(state.projectTree, id);
    if (!node) return;

    const expanded = computeExplorerExpandedIds(
      state.projectTree,
      id,
      state.explorerSearch
    );

    set({
      selectedProjectNodeId: id,
      formTimelineOpen: true,
      expandedProjectIds: expanded,
    });
    get().jumpToMeasure(node.measureStart);
  },

  renameProjectNode: (id, name) =>
    set((state) => ({
      projectTree: renameNodeInTree(state.projectTree, id, name),
    })),

  duplicateProjectNode: (id) => {
    const state = get();
    const { tree, newId } = duplicateProjectNodeInTree(state.projectTree, id);
    if (!newId) {
      set({ projectTree: tree });
      return;
    }
    const node = findProjectNode(tree, newId);
    set({
      projectTree: tree,
      selectedProjectNodeId: newId,
      activeMeasure: node?.measureStart ?? state.activeMeasure,
      editorFocusNonce: Date.now(),
      expandedProjectIds: state.expandedProjectIds.includes(newId)
        ? state.expandedProjectIds
        : [...state.expandedProjectIds, newId],
    });
    if (typeof document !== "undefined") {
      requestAnimationFrame(() => {
        document
          .getElementById("notation-editor-root")
          ?.scrollIntoView({ behavior: "smooth", block: "nearest" });
      });
    }
  },

  deleteProjectNode: (id) =>
    set((state) => {
      if (id === state.projectTree.id) return state;
      const next = deleteNodeFromTree(state.projectTree, id);
      const selected =
        state.selectedProjectNodeId === id
          ? state.projectTree.id
          : state.selectedProjectNodeId;
      return {
        projectTree: next,
        selectedProjectNodeId: selected,
        expandedProjectIds: state.expandedProjectIds.filter((x) => x !== id),
      };
    }),

  moveProjectNode: (dragId, targetId, position) =>
    set((state) => ({
      projectTree: insertProjectNode(
        state.projectTree,
        dragId,
        targetId,
        position
      ),
    })),

  setExplorerSearch: (query) =>
    set((state) => {
      const selected = state.selectedProjectNodeId ?? getSymphonyRoot(state.projectTree).id;
      const expanded = query.trim()
        ? [
            ...new Set([
              ...computeExplorerExpandedIds(state.projectTree, selected, query),
              ...collectExpandedForSearch(state.projectTree, query),
            ]),
          ]
        : computeExplorerExpandedIds(state.projectTree, selected);
      return { explorerSearch: query, expandedProjectIds: expanded };
    }),

  setExplorerFilter: (filter) => set({ explorerFilter: filter }),

  patchProjectNodeMeta: (id, patch) =>
    set((state) => ({
      projectTree: patchNodeMeta(state.projectTree, id, patch),
    })),

  setProjectNodeTiming: (id, patch) =>
    set((state) => ({
      projectTree: patchNodeTiming(state.projectTree, id, patch),
    })),

  toggleProjectNodeBookmark: (id) => {
    const node = findProjectNode(get().projectTree, id);
    if (!node) return;
    get().patchProjectNodeMeta(id, {
      bookmarked: !node.meta?.bookmarked,
    });
  },

  toggleProjectNodeFavorite: (id) => {
    const node = findProjectNode(get().projectTree, id);
    if (!node) return;
    get().patchProjectNodeMeta(id, {
      favorite: !node.meta?.favorite,
    });
  },

  toggleProjectNodePin: (id) => {
    const node = findProjectNode(get().projectTree, id);
    if (!node) return;
    get().patchProjectNodeMeta(id, {
      pinned: !node.meta?.pinned,
    });
  },

  setProjectNodeColorTag: (id, color) =>
    get().patchProjectNodeMeta(id, { colorTag: color }),

  saveProjectNodeVersion: (id) =>
    set((state) => ({
      projectTree: saveNodeVersion(state.projectTree, id),
    })),

  renameThemeLibraryEntry: (id, name) =>
    set((state) => {
      const themeLibrary = renameThemeEntry(state.themeLibrary, id, name);
      persistThemeLibrary(themeLibrary);
      return { themeLibrary };
    }),

  duplicateThemeLibraryEntry: (id) =>
    set((state) => {
      const { entries, newId } = duplicateThemeEntry(state.themeLibrary, id);
      persistThemeLibrary(entries);
      return {
        themeLibrary: entries,
        selectedThemeLibraryId: newId ?? state.selectedThemeLibraryId,
      };
    }),

  deleteThemeLibraryEntry: (id) =>
    set((state) => {
      const themeLibrary = deleteThemeEntry(state.themeLibrary, id);
      persistThemeLibrary(themeLibrary);
      return {
        themeLibrary,
        selectedThemeLibraryId:
          state.selectedThemeLibraryId === id
            ? null
            : state.selectedThemeLibraryId,
      };
    }),

  toggleThemeLibraryFavorite: (id) =>
    set((state) => {
      const themeLibrary = toggleThemeFavorite(state.themeLibrary, id);
      persistThemeLibrary(themeLibrary);
      return { themeLibrary };
    }),

  reuseThemeLibraryEntry: (id) => {
    const entry = get().themeLibrary.find((e) => e.id === id);
    if (!entry) return;
    get().pushHistory();
    set({
      tracks: cloneTracks(entry.tracks),
      selectedThemeLibraryId: id,
      globalSettings: {
        ...get().globalSettings,
        style: entry.style,
      },
      leitmotif: entry.leitmotif,
      activeMeasure: 0,
      editorFocusNonce: Date.now(),
      selectedNoteIds: [],
    });
    get().runValidation();
    if (typeof document !== "undefined") {
      requestAnimationFrame(() => {
        document
          .getElementById("notation-editor-root")
          ?.scrollIntoView({ behavior: "smooth", block: "nearest" });
      });
    }
  },

  restoreThemeVersion: (id) => {
    get().reuseThemeLibraryEntry(id);
  },

  approveThemeVersion: (id) =>
    set((state) => {
      const themeLibrary = approveThemeEntry(state.themeLibrary, id);
      persistThemeLibrary(themeLibrary);
      return { themeLibrary, selectedThemeLibraryId: id };
    }),

  mergeThemeVersions: (baseId, sourceId, saveAsNew = true) => {
    const state = get();
    const base = state.themeLibrary.find((e) => e.id === baseId);
    const source = state.themeLibrary.find((e) => e.id === sourceId);
    if (!base || !source) return;

    const merged = mergeVersionTracks(base.tracks, source.tracks);
    if (saveAsNew) {
      const { entries, entryId } = captureVersionFromTracks(state.themeLibrary, {
        tracks: merged,
        themeLineName: base.themeLineName ?? base.name,
        versionKind: "edited",
        projectNodeId: base.projectNodeId,
        style: base.style,
        leitmotif: base.leitmotif,
        aiGoal: "COMPOSE",
        timeSignature: state.timeSignature,
      });
      persistThemeLibrary(entries);
      set({ themeLibrary: entries, selectedThemeLibraryId: entryId });
      return;
    }

    get().pushHistory();
    set({
      tracks: merged,
      editorFocusNonce: Date.now(),
    });
    get().runValidation();
  },

  saveCurrentAsThemeVersion: (input) =>
    set((state) => {
      const { entries, entryId } = captureVersionFromTracks(state.themeLibrary, {
        tracks: state.tracks,
        themeLineName: input.themeLineName,
        versionKind: input.versionKind,
        projectNodeId: input.projectNodeId,
        style: state.globalSettings.style,
        leitmotif: state.leitmotif,
        aiGoal: "COMPOSE",
        timeSignature: state.timeSignature,
      });
      persistThemeLibrary(entries);
      return { themeLibrary: entries, selectedThemeLibraryId: entryId };
    }),

  selectThemeLibraryEntry: (id) => set({ selectedThemeLibraryId: id }),

  hydrateThemeLibrary: () => {
    if (get().themeLibraryHydrated) return;
    set({
      themeLibrary: loadThemeLibraryFromStorage(),
      themeLibraryHydrated: true,
    });
  },

  setHarmonySystemId: (id) => set({ harmonySystemId: id }),

  changeScoreKey: (newKey) => {
    const state = get();
    const oldKey = state.globalSettings.key;
    if (oldKey === newKey) return;

    const tx = new UniversalTranspositionEngine();
    const normalizedNew = tx.normalizeKey(newKey);
    const model = buildMusicalModelFromStore({
      key: oldKey,
      tracks: state.tracks,
      measureChords: state.measureChords,
      clipboard: state.clipboard,
    });

    const result = tx.changeKey(oldKey, normalizedNew, model);
    get().pushHistory();
    set((state) => {
      const canonical = applyCanonicalGlobalsPatch(
        {
          scoreEvents: state.scoreEvents,
          globalSettings: state.globalSettings,
          orchestralDocument: state.orchestralDocument,
        },
        { key: normalizedNew }
      );
      return {
        tracks: result.model.tracks,
        measureChords: result.model.measureChords ?? state.measureChords,
        clipboard: result.model.clipboard ?? state.clipboard,
        ...canonical,
      };
    });
    get().runValidation();
  },

  /** Score-wide modulation: transposes written content and records a measure-0 key signature event. */
  modulateScoreTo: (newKey) => {
    const state = get();
    const oldKey = state.globalSettings.key;
    const mod = new ModulationEngine();
    const normalizedNew = mod.normalizeKey(newKey);
    if (mod.normalizeKey(oldKey) === normalizedNew) return;

    const model = buildMusicalModelFromStore({
      key: oldKey,
      tracks: state.tracks,
      measureChords: state.measureChords,
      clipboard: state.clipboard,
    });

    const melody = [...state.tracks.strings]
      .filter((n) => n.velocity > 0)
      .sort((a, b) => a.time - b.time);
    if (melody.length >= 2) {
      model.harmonization = generateHarmonization(melody, oldKey);
    }

    const modResult = mod.modulate(oldKey, normalizedNew, model);
    const vl = new VoiceLeadingAfterTranspositionEngine();
    const withVl = vl.applyToModel(oldKey, normalizedNew, modResult.model);

    get().pushHistory();
    set((state) => {
      const canonical = applyCanonicalGlobalsPatch(
        {
          scoreEvents: state.scoreEvents,
          globalSettings: state.globalSettings,
          orchestralDocument: state.orchestralDocument,
        },
        { key: normalizedNew }
      );
      return {
        tracks: withVl.tracks,
        measureChords: withVl.measureChords ?? state.measureChords,
        clipboard: withVl.clipboard ?? state.clipboard,
        ...canonical,
      };
    });
    get().runValidation();
  },

  applyHarmonicRecommendation: (rec) => {
    const state = get();
    const result = applyHarmonicRecPatch(rec, {
      tracks: state.tracks,
      measureChords: state.measureChords,
      globalSettings: state.globalSettings,
    });

    if (result.modulateToKey) {
      get().modulateScoreTo(result.modulateToKey);
      return;
    }

    if (rec.patch?.action === "info_only") {
      set({
        aiLastExplanation: result.messageEn ?? rec.reasonEn,
        aiLastSummary: result.messageVi ?? rec.reasonVi,
      });
      return;
    }

    get().pushHistory();
    set({
      measureChords: result.measureChords,
    });
    get().runValidation();
  },

  regenerateWeakTensionSections: () => {
    const state = get();
    const curve = buildTensionCurve({
      tracks: state.tracks,
      measureChords: state.measureChords,
      timeSignature: state.timeSignature,
      homeKey: state.globalSettings.key,
    });
    if (curve.weakMeasures.length === 0) return;

    get().pushHistory();
    const measureChords = regenerateWeakTensionChords({
      tracks: state.tracks,
      measureChords: state.measureChords,
      timeSignature: state.timeSignature,
      homeKey: state.globalSettings.key,
    });
    set({ measureChords });
    get().runValidation();
  },

  regenerateTensionMeasure: (measure) => {
    const state = get();
    const curve = buildTensionCurve({
      tracks: state.tracks,
      measureChords: state.measureChords,
      timeSignature: state.timeSignature,
      homeKey: state.globalSettings.key,
    });
    if (!curve.weakMeasures.includes(measure)) return;

    get().pushHistory();
    const measureChords = regenerateWeakTensionChords(
      {
        tracks: state.tracks,
        measureChords: state.measureChords,
        timeSignature: state.timeSignature,
        homeKey: state.globalSettings.key,
      },
      [measure]
    );
    set({ measureChords });
    get().runValidation();
  },

  applyAiSuggestion: (kind) => {
    const state = get();
    get().pushHistory();
    const patched = applySuggestionPatch(kind, {
      tracks: state.tracks,
      measureChords: state.measureChords,
      mixerLevels: state.mixerLevels,
      globalSettings: state.globalSettings,
      timeSignature: state.timeSignature,
    });
    set({
      tracks: patched.tracks,
      measureChords: patched.measureChords,
      mixerLevels: patched.mixerLevels,
      globalSettings: patched.globalSettings,
    });
    get().runValidation();
  },

  applyConductorFix: (kind) => {
    const state = get();
    get().pushHistory();
    const patched = applyConductorPatch(kind, {
      tracks: state.tracks,
      measureChords: state.measureChords,
      mixerLevels: state.mixerLevels,
      globalSettings: state.globalSettings,
      timeSignature: state.timeSignature,
    });
    set({
      tracks: patched.tracks,
      measureChords: patched.measureChords,
      mixerLevels: patched.mixerLevels,
      globalSettings: patched.globalSettings,
    });
    get().runValidation();
  },

  pushHistory: () =>
    set((state) => ({
      historyPast: [
        ...state.historyPast.slice(-30),
        snapshotNotationHistory(state),
      ],
      historyFuture: [],
    })),

  undoNotation: () => {
    set((state) => {
      if (state.historyPast.length === 0) return state;
      const prev = state.historyPast[state.historyPast.length - 1]!;
      const scoreEvents = cloneScoreEvents(prev.scoreEvents);
      const legacy = legacyGlobalsFromScoreEvents(scoreEvents);
      const restoredTracks = cloneTracksForHistory(prev.tracks);
      const restoredRouting = cloneNoteRouting(
        prev.noteRouting ?? emptyNoteRoutingState()
      );
      const restoredVoiceRouting = cloneVoiceRouting(
        prev.voiceRouting ?? emptyVoiceRoutingState()
      );
      const restoredPlacements = cloneCrossStaffPlacementState(
        prev.crossStaffPlacements ?? emptyCrossStaffPlacementState()
      );
      const restoredBeams = cloneCrossStaffBeamState(
        prev.crossStaffBeams ?? emptyCrossStaffBeamState()
      );
      const restoredTies = cloneTieRelationState(
        prev.ties ?? emptyTieRelationState()
      );
      const restoredSlurs = cloneSlurRelationState(
        prev.slurs ?? emptySlurRelationState()
      );
      const restoredTuplets = cloneTupletGroupState(
        prev.tuplets ?? emptyTupletGroupState()
      );
      const restoredBeamOverrides = cloneBeamOverrideState(
        prev.beamOverrides ?? emptyBeamOverrideState()
      );
      const restoredExpressiveMarks = cloneExpressiveMarkState(
        prev.expressiveMarks ?? emptyExpressiveMarkState()
      );
      const restoredPerformanceMarks = clonePerformanceMarkState(
        prev.performanceMarks ?? emptyPerformanceMarkState()
      );
      verifyStaffRoutingHistoryRestore({
        expected: prev.noteRouting ?? emptyNoteRoutingState(),
        actual: restoredRouting,
        noteIds: collectTrackNoteIds(restoredTracks),
      });
      return {
        tracks: restoredTracks,
        scoreEvents,
        historyPast: state.historyPast.slice(0, -1),
        historyFuture: [
          snapshotNotationHistory(state),
          ...state.historyFuture,
        ],
        globalSettings: {
          ...state.globalSettings,
          tempo: legacy.tempo,
          key: legacy.key,
        },
        timeSignature: legacy.timeSignature,
        tempoWord: legacy.tempoText
          ? (legacy.tempoText as TempoWord)
          : tempoWordFromBpm(legacy.tempo),
        orchestralDocument: restoreOrchestralAfterHistory(
          state.orchestralDocument,
          scoreEvents,
          restoredRouting,
          restoredVoiceRouting,
          restoredPlacements,
          restoredBeams,
          restoredTies,
          restoredSlurs,
          restoredTuplets,
          restoredBeamOverrides,
          restoredExpressiveMarks,
          restoredPerformanceMarks
        ),
      };
    });
    get().runValidation();
    notifyFullScoreInputHistoryUndo(get().tracks);
  },

  redoNotation: () => {
    set((state) => {
      if (state.historyFuture.length === 0) return state;
      const next = state.historyFuture[0]!;
      const scoreEvents = cloneScoreEvents(next.scoreEvents);
      const legacy = legacyGlobalsFromScoreEvents(scoreEvents);
      const restoredTracks = cloneTracksForHistory(next.tracks);
      const restoredRouting = cloneNoteRouting(
        next.noteRouting ?? emptyNoteRoutingState()
      );
      const restoredVoiceRouting = cloneVoiceRouting(
        next.voiceRouting ?? emptyVoiceRoutingState()
      );
      const restoredPlacements = cloneCrossStaffPlacementState(
        next.crossStaffPlacements ?? emptyCrossStaffPlacementState()
      );
      const restoredBeams = cloneCrossStaffBeamState(
        next.crossStaffBeams ?? emptyCrossStaffBeamState()
      );
      const restoredTies = cloneTieRelationState(
        next.ties ?? emptyTieRelationState()
      );
      const restoredSlurs = cloneSlurRelationState(
        next.slurs ?? emptySlurRelationState()
      );
      const restoredTuplets = cloneTupletGroupState(
        next.tuplets ?? emptyTupletGroupState()
      );
      const restoredBeamOverrides = cloneBeamOverrideState(
        next.beamOverrides ?? emptyBeamOverrideState()
      );
      const restoredExpressiveMarks = cloneExpressiveMarkState(
        next.expressiveMarks ?? emptyExpressiveMarkState()
      );
      const restoredPerformanceMarks = clonePerformanceMarkState(
        next.performanceMarks ?? emptyPerformanceMarkState()
      );
      verifyStaffRoutingHistoryRestore({
        expected: next.noteRouting ?? emptyNoteRoutingState(),
        actual: restoredRouting,
        noteIds: collectTrackNoteIds(restoredTracks),
      });
      return {
        tracks: restoredTracks,
        scoreEvents,
        historyFuture: state.historyFuture.slice(1),
        historyPast: [
          ...state.historyPast,
          snapshotNotationHistory(state),
        ],
        globalSettings: {
          ...state.globalSettings,
          tempo: legacy.tempo,
          key: legacy.key,
        },
        timeSignature: legacy.timeSignature,
        tempoWord: legacy.tempoText
          ? (legacy.tempoText as TempoWord)
          : tempoWordFromBpm(legacy.tempo),
        orchestralDocument: restoreOrchestralAfterHistory(
          state.orchestralDocument,
          scoreEvents,
          restoredRouting,
          restoredVoiceRouting,
          restoredPlacements,
          restoredBeams,
          restoredTies,
          restoredSlurs,
          restoredTuplets,
          restoredBeamOverrides,
          restoredExpressiveMarks,
          restoredPerformanceMarks
        ),
      };
    });
    get().runValidation();
    notifyFullScoreInputHistoryRedo(get().tracks);
  },

  copySelection: () => {
    const { selectedNoteIds, activeTrack, tracks, activeMeasure, timeSignature } = get();
    let selected = tracks[activeTrack].filter((n) => selectedNoteIds.includes(n.id));
    if (selected.length === 0 && activeMeasure !== null) {
      const { measureBeats } = parseTimeSignature(timeSignature);
      selected = notesInMeasure(tracks[activeTrack], activeMeasure, measureBeats);
    }
    set({ clipboard: selected.map((n) => ({ ...n })) });
  },

  pasteClipboard: (measure) => {
    const { clipboard, activeTrack, tracks, timeSignature } = get();
    if (clipboard.length === 0) return;
    const { measureBeats } = parseTimeSignature(timeSignature);
    get().pushHistory();
    const offset = measure !== undefined ? measure * measureBeats : 0;
    const minTime = Math.min(...clipboard.map((n) => n.time));
    const pasted = clipboard.map((n) =>
      createNote({
        pitch: n.pitch,
        duration: n.duration,
        velocity: n.velocity,
        time: n.time - minTime + offset,
        instrument: n.instrument,
        track: activeTrack,
        staffClef: n.staffClef,
        writtenDuration: n.writtenDuration,
        dotted: n.dotted,
        dynamic: n.dynamic,
      })
    );
    set({
      tracks: {
        ...tracks,
        [activeTrack]: [...tracks[activeTrack], ...pasted],
      },
    });
    get().runValidation();
  },

  duplicateMeasure: (measure) => {
    const { activeTrack, tracks, timeSignature } = get();
    const { measureBeats } = parseTimeSignature(timeSignature);
    const start = measure * measureBeats;
    const slice = tracks[activeTrack].filter(
      (n) => n.time >= start && n.time < start + measureBeats
    );
    if (slice.length === 0) return;
    get().pushHistory();
    const shift = measureBeats;
    const duped = slice.map((n) =>
      createNote({
        ...n,
        time: n.time + shift,
        track: activeTrack,
      })
    );
    const shifted = tracks[activeTrack].map((n) =>
      n.time >= start + measureBeats ? { ...n, time: n.time + shift } : n
    );
    set({
      tracks: {
        ...tracks,
        [activeTrack]: [...shifted, ...duped],
      },
    });
    get().runValidation();
  },

  clearActiveTrack: () => {
    get().pushHistory();
    const { activeTrack, tracks } = get();
    set({
      tracks: { ...tracks, [activeTrack]: [] },
      selectedNoteIds: [],
    });
    get().runValidation();
  },

  quickSaveScore: () => {
    const state = get();
    localStorage.setItem(
      "white-box-score",
      safeQuickSavePayload({
        tracks: state.tracks,
        globalSettings: state.globalSettings,
        measureChords: state.measureChords,
        timeSignature: state.timeSignature,
        tempoWord: state.tempoWord,
        scoreEvents: state.scoreEvents,
        orchestralDocument: state.orchestralDocument,
        derivedScorePositions: state.derivedScorePositions,
        integrityFlags: state.integrityFlags,
        timelineMigrationAudit: state.timelineMigrationAudit ?? undefined,
      })
    );
  },

  quickLoadScore: () => {
    const raw = localStorage.getItem("white-box-score");
    if (!raw) return;
    const loaded = loadPersistedProject(raw, get().globalSettings);
    get().pushHistory();
    set({
      tracks: loaded.tracks,
      globalSettings: loaded.globalSettings,
      measureChords: loaded.measureChords,
      timeSignature: loaded.timeSignature,
      tempoWord: (loaded.tempoWord ?? tempoWordFromBpm(loaded.globalSettings.tempo)) as TempoWord,
      scoreEvents: loaded.scoreEvents,
      orchestralDocument: syncOrchestralDerivedScoreEvents(
        loaded.orchestralDocument,
        loaded.scoreEvents
      ),
      derivedScorePositions: loaded.derivedScorePositions,
      integrityFlags: loaded.integrityFlags,
      timelineMigrationAudit: loaded.timelineMigrationAudit ?? null,
    });
    get().runValidation();
  },

  addNotationAt: (
    measure,
    pitch,
    isRest = false,
    staffClef,
    preferredBeatInMeasure,
    targetStaffId
  ) => {
    const mode = get().scoreEditMode;
    if (isRest && !allowsRestEntry(mode)) return;
    if (!isRest && !allowsNoteEntry(mode)) return;

    const {
      activeTrack,
      activeInstrument,
      notationDuration,
      notationAccidental,
      notationDotted,
      tieEnabled,
      tupletMode,
      dynamicMarking,
      tracks,
      timeSignature,
      notationSnapGrid,
      orchestralDocument,
      inputCaret,
    } = get();
    const { measureBeats } = parseTimeSignature(timeSignature);

    let duration = durationToBeats(notationDuration, measureBeats);
    duration *= tupletDurationFactor(tupletMode);
    if (notationDotted) duration *= 1.5;

    let snappedBeat = preferredBeatInMeasure;
    if (snappedBeat !== undefined) {
      snappedBeat = quantizeBeat(snappedBeat, notationSnapGrid);
    }

    const partLayout = resolveLegacyPartStaffLayout({
      activeInstrument,
      orchestralDocument,
    });
    const routing = orchestralDocument?.noteRouting ?? emptyNoteRoutingState();
    const voiceRouting =
      orchestralDocument?.voiceRouting ?? emptyVoiceRoutingState();
    const catalog = resolvePartVoiceCatalog({
      instrumentId: activeInstrument,
      orchestralDocument,
    });
    const voiceDefinitions = catalog?.voices ?? [];
    const voiceOrdinal = (inputCaret.voice ?? 1) as VoiceOrdinal;

    const resolved = resolvePartInputStaff({
      instrumentId: activeInstrument,
      layout: partLayout,
      document: orchestralDocument,
      noteRouting: routing,
      pitch,
      velocity: isRest ? 0 : 1,
      targetStaffId,
      inputStaffClef: staffClef,
      // Caret stickiness only when the caller supplies staff context
      // (insertAtInputCaret / score hit). Bare addNotationAt keeps pitch-split.
      caretStaffId:
        targetStaffId || staffClef ? inputCaret.staffId : undefined,
      caretClef: targetStaffId || staffClef ? inputCaret.clef : undefined,
    });

    if (partLayout.isPaired && !isRest && !resolved.staffId) return;

    const finalStaffClef = resolved.staffClef;
    const activeVoiceId =
      !isRest && resolved.staffId && voiceDefinitions.length > 0
        ? resolvePartVoiceInputContext({
            instrumentId: activeInstrument,
            staffId: resolved.staffId,
            voiceOrdinal,
            voiceDefinitions,
          })
        : null;
    if (!isRest && voiceDefinitions.length > 0 && activeVoiceId && !activeVoiceId.ok) {
      return;
    }

    const collisionPool =
      activeVoiceId && activeVoiceId.ok
        ? notesCollidingInActiveVoice({
            notes: tracks[activeTrack],
            instrumentId: activeInstrument,
            voiceId: activeVoiceId.context.voiceId,
            voiceRouting,
            voiceDefinitions,
            preferredHomeStaffId: resolved.staffId ?? undefined,
          })
        : tracks[activeTrack].filter(
            (note) =>
              note.instrument === activeInstrument &&
              note.velocity > 0 &&
              noteStaffClef(note) === finalStaffClef
          );

    const slot = findSlotForNote(
      collisionPool,
      measure,
      duration,
      measureBeats,
      32,
      finalStaffClef,
      snappedBeat,
      false,
      notationDuration,
      notationDotted
    );
    if (!slot) return;

    const time = slot.time;
    let finalPitch = pitch;
    if (!isRest && notationAccidental) {
      finalPitch = applyAccidental(pitch, notationAccidental);
    }

    if (!isRest && tieEnabled) {
      const inMeasure = notesInMeasure(collisionPool, slot.measure, measureBeats);
      const prev = [...inMeasure]
        .filter(
          (n) =>
            n.velocity > 0 &&
            noteStaffClef(n) === finalStaffClef &&
            n.time < time + 0.001
        )
        .sort((a, b) => b.time - a.time)[0];
      if (prev && prev.pitch === finalPitch) {
        get().pushHistory();
        get().updateNote(activeTrack, prev.id, { duration: prev.duration + duration });
        set({ activeMeasure: slot.measure });
        get().runValidation();
        return;
      }
    }

    const velocity = isRest ? 0 : dynamicToVelocity(dynamicMarking);
    const created = createVoiceAwarePartNote({
      pitch: finalPitch,
      duration,
      time,
      instrumentId: activeInstrument,
      track: activeTrack,
      velocity,
      writtenDuration: notationDuration,
      dotted: notationDotted,
      dynamic: dynamicMarking ?? undefined,
      isRest,
      targetStaffId: targetStaffId ?? resolved.staffId ?? undefined,
      inputStaffClef: staffClef,
      caretStaffId:
        targetStaffId || staffClef ? inputCaret.staffId : undefined,
      caretClef: targetStaffId || staffClef ? inputCaret.clef : undefined,
      layout: partLayout,
      document: orchestralDocument,
      noteRouting: routing,
      voiceRouting,
      voiceDefinitions,
      voiceOrdinal,
    });
    if (!created.ok) return;

    get().pushHistory();

    set((state) => {
      const withNewNote = [...state.tracks[activeTrack], created.note];
      // Interactive voice-aware input must not reflow other voices' onsets.
      return {
        tracks: {
          ...state.tracks,
          [activeTrack]: withNewNote,
        },
        activeMeasure: slot.measure,
        orchestralDocument:
          state.orchestralDocument && !isRest
            ? {
                ...state.orchestralDocument,
                noteRouting: created.noteRouting,
                voiceRouting: created.voiceRouting,
              }
            : state.orchestralDocument,
      };
    });
    get().runValidation();

    const after = get();
    if (allowsNoteEntry(after.scoreEditMode) || allowsRestEntry(after.scoreEditMode)) {
      const { measureBeats: beats } = parseTimeSignature(after.timeSignature);
      set({
        inputCaret: advanceCaretAfterEntry(
          {
            ...after.inputCaret,
            measure: slot.measure,
            beatInMeasure: slot.time - slot.measure * beats,
            clef: finalStaffClef,
            pitch: isRest ? after.inputCaret.pitch : finalPitch,
            staffId: resolved.staffId ?? after.inputCaret.staffId,
            staffIndex: resolved.staffIndex,
            instrumentId: activeInstrument,
            voice: voiceOrdinal,
          },
          after.notationDuration,
          beats,
          after.notationDotted,
          after.notationSnapGrid
        ),
      });
    }
  },

  addPianoInputNote: (pitch, staffClef) => {
    if (!allowsNoteEntry(get().scoreEditMode)) return;

    const state = get();
    const {
      activeTrack,
      activeInstrument,
      notationDuration,
      notationDotted,
      tupletMode,
      dynamicMarking,
      timeSignature,
      activeMeasure,
      orchestralDocument,
      tracks,
      inputCaret,
    } = state;
    const { measureBeats } = parseTimeSignature(timeSignature);

    let duration = durationToBeats(notationDuration, measureBeats);
    duration *= tupletDurationFactor(tupletMode);
    if (notationDotted) duration *= 1.5;

    const partLayout = resolveLegacyPartStaffLayout({
      activeInstrument,
      orchestralDocument,
    });
    const routing = orchestralDocument?.noteRouting ?? emptyNoteRoutingState();
    const voiceRouting =
      orchestralDocument?.voiceRouting ?? emptyVoiceRoutingState();
    const catalog = resolvePartVoiceCatalog({
      instrumentId: activeInstrument,
      orchestralDocument,
    });
    const voiceDefinitions = catalog?.voices ?? [];
    const voiceOrdinal = (inputCaret.voice ?? 1) as VoiceOrdinal;

    const resolved = resolvePartInputStaff({
      instrumentId: activeInstrument,
      layout: partLayout,
      document: orchestralDocument,
      noteRouting: routing,
      pitch,
      velocity: 1,
      inputStaffClef: staffClef,
      caretStaffId: inputCaret.staffId,
      caretClef: inputCaret.clef,
    });
    if (partLayout.isPaired && !resolved.staffId) return;

    const finalStaffClef = resolved.staffClef;
    const activeVoice =
      resolved.staffId && voiceDefinitions.length > 0
        ? resolvePartVoiceInputContext({
            instrumentId: activeInstrument,
            staffId: resolved.staffId,
            voiceOrdinal,
            voiceDefinitions,
          })
        : null;
    if (voiceDefinitions.length > 0 && activeVoice && !activeVoice.ok) return;

    const collisionPool =
      activeVoice && activeVoice.ok
        ? notesCollidingInActiveVoice({
            notes: tracks[activeTrack],
            instrumentId: activeInstrument,
            voiceId: activeVoice.context.voiceId,
            voiceRouting,
            voiceDefinitions,
            preferredHomeStaffId: resolved.staffId ?? undefined,
          })
        : tracks[activeTrack].filter(
            (note) =>
              note.instrument === activeInstrument &&
              note.velocity > 0 &&
              noteStaffClef(note) === finalStaffClef
          );

    const slot = findSlotForNote(
      collisionPool,
      activeMeasure ?? 0,
      duration,
      measureBeats,
      32,
      finalStaffClef,
      undefined,
      false,
      notationDuration,
      notationDotted
    );
    if (!slot) return;

    const velocity = dynamicToVelocity(dynamicMarking);
    const created = createVoiceAwarePartNote({
      pitch,
      duration,
      time: slot.time,
      instrumentId: activeInstrument,
      track: activeTrack,
      velocity,
      writtenDuration: notationDuration,
      dotted: notationDotted,
      dynamic: dynamicMarking ?? undefined,
      inputStaffClef: staffClef,
      targetStaffId: resolved.staffId ?? undefined,
      caretStaffId: inputCaret.staffId,
      caretClef: inputCaret.clef,
      layout: partLayout,
      document: orchestralDocument,
      noteRouting: routing,
      voiceRouting,
      voiceDefinitions,
      voiceOrdinal,
    });
    if (!created.ok) return;

    get().pushHistory();

    set((current) => ({
      tracks: {
        ...current.tracks,
        [activeTrack]: [...current.tracks[activeTrack], created.note],
      },
      activeMeasure: slot.measure,
      orchestralDocument: current.orchestralDocument
        ? {
            ...current.orchestralDocument,
            noteRouting: created.noteRouting,
            voiceRouting: created.voiceRouting,
          }
        : current.orchestralDocument,
    }));
    get().runValidation();
  },

  insertStaffAwareChord: (notes, options) => {
    if (!allowsNoteEntry(get().scoreEditMode)) return;
    if (notes.length === 0) return;

    const {
      activeTrack,
      activeInstrument,
      notationDuration,
      notationDotted,
      dynamicMarking,
      timeSignature,
      activeMeasure,
      orchestralDocument,
      inputCaret,
      tracks,
    } = get();
    const { measureBeats } = parseTimeSignature(timeSignature);
    const partLayout = resolveLegacyPartStaffLayout({
      activeInstrument,
      orchestralDocument,
    });
    const routing = orchestralDocument?.noteRouting ?? emptyNoteRoutingState();
    const voiceRouting =
      orchestralDocument?.voiceRouting ?? emptyVoiceRoutingState();
    const catalog = resolvePartVoiceCatalog({
      instrumentId: activeInstrument,
      orchestralDocument,
    });
    const onsetTime =
      options?.onsetTime ?? (activeMeasure ?? 0) * measureBeats;
    const voiceOrdinal = (inputCaret.voice ?? 1) as VoiceOrdinal;

    const inserted = insertVoiceAwareChordNotes({
      notes,
      onsetTime,
      instrumentId: activeInstrument,
      track: activeTrack,
      velocity: dynamicToVelocity(dynamicMarking),
      chordDefaultStaffId:
        options?.chordDefaultStaffId ?? inputCaret.staffId,
      caretStaffId: inputCaret.staffId,
      caretClef: inputCaret.clef,
      writtenDuration: notationDuration,
      dotted: notationDotted,
      dynamic: dynamicMarking ?? undefined,
      tracks,
      noteRouting: routing,
      voiceRouting,
      voiceDefinitions: catalog?.voices ?? [],
      voiceOrdinal,
      layout: partLayout,
      document: orchestralDocument,
    });
    if (!inserted.ok) return;

    get().pushHistory();

    set((state) => ({
      tracks: {
        ...state.tracks,
        [activeTrack]: inserted.tracks[activeTrack],
      },
      activeMeasure: Math.floor(onsetTime / measureBeats),
      orchestralDocument: state.orchestralDocument
        ? {
            ...state.orchestralDocument,
            noteRouting: inserted.noteRouting,
            voiceRouting: inserted.voiceRouting,
          }
        : state.orchestralDocument,
    }));
    get().runValidation();
  },

  moveSelectedNotesToPartStaff: (target) => {
    const state = get();
    const availability = resolvePartStaffMoveCommands({
      layoutMode: getScoreEditorViewSnapshot().layoutMode,
      activeInstrument: state.activeInstrument,
      selectedNoteIds: state.selectedNoteIds,
      scoreEditorFocused: true, // UI path; shortcuts gate focus separately
      orchestralDocument: state.orchestralDocument,
    });
    const command = target === "upper" ? availability.upper : availability.lower;
    if (!command.enabled || !command.targetStaffId) return;

    const document = state.orchestralDocument;
    if (!document) return;

    const txId = asEditTransactionId(
      `tx-move-staff-${state.selectedNoteIds.slice().sort().join(",")}`
    );
    const cmdId = asEditCommandId(`cmd-move-staff-${String(txId)}`);
    const transaction = createMoveNotesToStaffTransaction({
      transactionId: txId,
      commandId: cmdId,
      instrumentId: asInstrumentId(state.activeInstrument),
      noteIds: state.selectedNoteIds,
      targetStaffId: command.targetStaffId,
      source: "currentPart",
    });

    const result = runCurrentPartPilotTransaction({
      snapshot: snapshotNotationHistory(state),
      scoreDocument: document,
      transaction,
      activeInstrumentId: asInstrumentId(state.activeInstrument),
      sourceSurface: "currentPart",
      historyAdapter: createStorePushHistoryAdapter({
        captureBeforeMutation: () => get().pushHistory(),
      }),
    });

    if (result.status !== "applied") return;

    const selection = [...state.selectedNoteIds];
    const catalog = resolvePartVoiceCatalog({
      instrumentId: state.activeInstrument,
      orchestralDocument: document,
    });
    const nextVoice = catalog
      ? reconcileVoiceOrdinalForStaff({
          ordinal: state.inputCaret.voice as VoiceOrdinal,
          staffId: command.targetStaffId,
          voiceDefinitions: catalog.voices,
        })
      : state.inputCaret.voice;
    set({
      tracks: result.state.tracks,
      selectedNoteIds: selection,
      orchestralDocument: {
        ...document,
        noteRouting: result.state.noteRouting,
        voiceRouting: result.state.voiceRouting ?? document.voiceRouting,
      },
      inputCaret: {
        ...state.inputCaret,
        clef: command.targetClef ?? state.inputCaret.clef,
        staffId: command.targetStaffId,
        staffIndex: command.targetStaffIndex,
        instrumentId: state.activeInstrument,
        voice: nextVoice,
      },
    });
    get().runValidation();
  },

  assignSelectedNotesToVoice: (ordinal) => {
    const state = get();
    const availability = resolveVoiceAssignmentCommands({
      layoutMode: getScoreEditorViewSnapshot().layoutMode,
      activeInstrument: state.activeInstrument,
      selectedNoteIds: state.selectedNoteIds,
      scoreEditorFocused: true, // UI path; shortcuts gate focus separately
      orchestralDocument: state.orchestralDocument,
    });
    const command = availability.byOrdinal[ordinal];
    if (!command.enabled) return;

    const document = state.orchestralDocument;
    if (!document) return;

    const catalog = resolvePartVoiceCatalog({
      instrumentId: state.activeInstrument,
      orchestralDocument: document,
    });
    if (!catalog) return;

    const groups = groupNotesByVoiceOrdinal({
      noteIds: state.selectedNoteIds,
      targetOrdinal: ordinal,
      instrumentId: state.activeInstrument,
      tracks: state.tracks,
      noteRouting: document.noteRouting,
      voiceDefinitions: catalog.voices,
      scoreDocument: document,
    });
    if (groups.size === 0) return;

    const txId = asEditTransactionId(
      `tx-assign-voice-${ordinal}-${state.selectedNoteIds.slice().sort().join(",")}`
    );
    let cmdSeq = 0;
    const voiceCommands = [...groups.entries()].map(([voiceId, noteIds]) => {
      cmdSeq += 1;
      return {
        commandId: asEditCommandId(`cmd-assign-voice-${String(txId)}-${cmdSeq}`),
        instrumentId: asInstrumentId(state.activeInstrument),
        noteIds,
        targetVoiceId: voiceId,
      };
    });

    const transaction = createAssignNotesToVoiceTransaction({
      transactionId: txId,
      commands: voiceCommands,
      source: "currentPart",
    });

    const result = runCurrentPartPilotTransaction({
      snapshot: snapshotNotationHistory(state),
      scoreDocument: document,
      voiceDefinitions: catalog.voices,
      transaction,
      activeInstrumentId: asInstrumentId(state.activeInstrument),
      sourceSurface: "currentPart",
      historyAdapter: createStorePushHistoryAdapter({
        captureBeforeMutation: () => get().pushHistory(),
      }),
    });

    if (result.status !== "applied") return;

    const selection = [...state.selectedNoteIds];
    set({
      selectedNoteIds: selection,
      orchestralDocument: {
        ...document,
        // staff routing untouched
        noteRouting: result.state.noteRouting,
        voiceRouting: result.state.voiceRouting,
      },
      inputCaret: {
        ...state.inputCaret,
        voice: ordinal,
      },
    });
    get().runValidation();
  },

  insertFullScoreNoteFromInput: (pitch) => {
    insertFullScoreNoteViaStore(
      {
        getTracks: () => get().tracks,
        getScoreEvents: () => get().scoreEvents,
        getDocument: () => get().orchestralDocument,
        pushHistory: () => get().pushHistory(),
        setScoreState: (patch) => set(patch),
        runValidation: () => get().runValidation(),
      },
      pitch
    );
  },

  insertFullScoreRestFromInput: () => {
    insertFullScoreRestViaStore({
      getTracks: () => get().tracks,
      getScoreEvents: () => get().scoreEvents,
      getDocument: () => get().orchestralDocument,
      pushHistory: () => get().pushHistory(),
      setScoreState: (patch) => set(patch),
      runValidation: () => get().runValidation(),
    });
  },

  commitFullScoreChordFromInput: () => {
    commitFullScoreChordViaStore({
      getTracks: () => get().tracks,
      getScoreEvents: () => get().scoreEvents,
      getDocument: () => get().orchestralDocument,
      pushHistory: () => get().pushHistory(),
      setScoreState: (patch) => set(patch),
      runValidation: () => get().runValidation(),
    });
  },

  deleteFullScoreSelection: () => {
    deleteFullScoreSelectionViaStore(fullScoreEditHooks(get, set));
  },

  repitchFullScoreSelection: (changes) => {
    repitchFullScoreSelectionViaStore(fullScoreEditHooks(get, set), changes);
  },

  transposeFullScoreSelection: (interval) => {
    transposeFullScoreSelectionViaStore(fullScoreEditHooks(get, set), interval);
  },

  setFullScoreSelectionDuration: (duration, chordPolicy = "selectedNotes") => {
    setFullScoreSelectionDurationViaStore(
      fullScoreEditHooks(get, set),
      duration,
      chordPolicy
    );
  },

  moveFullScoreSelectionInTime: (input) => {
    moveFullScoreSelectionInTimeViaStore(fullScoreEditHooks(get, set), input);
  },

  reassignFullScoreSelectionStaff: (targetStaffByInstrumentId) => {
    reassignFullScoreSelectionStaffViaStore(
      fullScoreEditHooks(get, set),
      targetStaffByInstrumentId
    );
  },

  reassignFullScoreSelectionVoice: (targetVoiceByInstrumentId) => {
    reassignFullScoreSelectionVoiceViaStore(
      fullScoreEditHooks(get, set),
      targetVoiceByInstrumentId
    );
  },

  copyFullScoreSelection: () => {
    copyFullScoreSelectionViaStore(fullScoreEditHooks(get, set));
  },

  cutFullScoreSelection: () => {
    cutFullScoreSelectionViaStore(fullScoreEditHooks(get, set));
  },

  pasteFullScoreClipboard: () => {
    pasteFullScoreClipboardViaStore(fullScoreEditHooks(get, set));
  },

  deleteFullScoreRange: () => {
    deleteFullScoreRangeViaStore(fullScoreEditHooks(get, set));
  },

  duplicateFullScoreRange: () => {
    duplicateFullScoreRangeViaStore(fullScoreEditHooks(get, set));
  },

  transposeFullScoreRange: (interval) => {
    transposeFullScoreRangeViaStore(fullScoreEditHooks(get, set), interval);
  },

  insertFullScoreMeasureBefore: () => {
    insertFullScoreMeasureBeforeViaStore(fullScoreEditHooks(get, set));
  },
  duplicateFullScoreMeasure: () => {
    duplicateFullScoreMeasureViaStore(fullScoreEditHooks(get, set));
  },

  insertFullScoreMeasureAfter: () => {
    insertFullScoreMeasureAfterViaStore(fullScoreEditHooks(get, set));
  },

  deleteFullScoreMeasure: (options) => {
    deleteFullScoreMeasureViaStore(fullScoreEditHooks(get, set), options);
  },

  splitFullScoreMeasureAtCaret: () => {
    splitFullScoreMeasureAtCaretViaStore(fullScoreEditHooks(get, set));
  },

  joinFullScoreMeasureWithNext: () => {
    joinFullScoreMeasureWithNextViaStore(fullScoreEditHooks(get, set));
  },

  insertFullScoreMeasureRange: (options) => {
    insertFullScoreMeasureRangeViaStore(fullScoreEditHooks(get, set), options);
  },

  deleteFullScoreMeasureRange: (options) => {
    deleteFullScoreMeasureRangeViaStore(fullScoreEditHooks(get, set), options);
  },

  addFullScoreInstrument: (payload) => {
    addFullScoreInstrumentViaStore(topologyStoreHooks(get, set), payload);
  },

  removeFullScoreInstrument: (payload) => {
    const { confirmDestructive, ...rest } = payload;
    removeFullScoreInstrumentViaStore(topologyStoreHooks(get, set), rest, {
      confirmDestructive,
    });
  },

  reorderFullScoreInstrument: (payload) => {
    reorderFullScoreInstrumentViaStore(topologyStoreHooks(get, set), payload);
  },

  reorderFullScoreFamily: (payload) => {
    reorderFullScoreFamilyViaStore(topologyStoreHooks(get, set), payload);
  },

  addFullScoreAuxiliaryStaff: (payload) => {
    addFullScoreAuxiliaryStaffViaStore(topologyStoreHooks(get, set), payload);
  },

  removeFullScoreAuxiliaryStaff: (payload) => {
    const { confirmDestructive, ...rest } = payload;
    removeFullScoreAuxiliaryStaffViaStore(topologyStoreHooks(get, set), rest, {
      confirmDestructive,
    });
  },

  createFullScoreDivisi: (payload) => {
    createFullScoreDivisiViaStore(topologyStoreHooks(get, set), payload);
  },

  updateFullScoreDivisi: (payload) => {
    updateFullScoreDivisiViaStore(topologyStoreHooks(get, set), payload);
  },

  returnFullScoreToUnison: (payload) => {
    returnFullScoreToUnisonViaStore(topologyStoreHooks(get, set), payload);
  },

  removeFullScoreDivisi: (payload) => {
    const { confirmDestructive, ...rest } = payload;
    removeFullScoreDivisiViaStore(topologyStoreHooks(get, set), rest, {
      confirmDestructive,
    });
  },

  setFullScoreInstrumentDoubling: (payload) => {
    setFullScoreInstrumentDoublingViaStore(topologyStoreHooks(get, set), payload);
  },

  addFullScoreInstrumentChange: (payload) => {
    addFullScoreInstrumentChangeViaStore(topologyStoreHooks(get, set), payload);
  },

  updateFullScoreInstrumentChange: (payload) => {
    updateFullScoreInstrumentChangeViaStore(
      topologyStoreHooks(get, set),
      payload
    );
  },

  removeFullScoreInstrumentChange: (payload) => {
    removeFullScoreInstrumentChangeViaStore(
      topologyStoreHooks(get, set),
      payload
    );
  },

  setFullScoreStaffClefPolicy: (payload) => {
    setFullScoreStaffClefPolicyViaStore(topologyStoreHooks(get, set), payload);
  },

  setFullScoreStaffType: (payload) => {
    setFullScoreStaffTypeViaStore(topologyStoreHooks(get, set), payload);
  },

  setFullScoreInstrumentTranspositionPolicy: (payload) => {
    setFullScoreInstrumentTranspositionPolicyViaStore(
      topologyStoreHooks(get, set),
      payload
    );
  },

  setFullScoreInstrumentVisibility: (payload) => {
    setFullScoreInstrumentVisibilityViaStore(
      topologyStoreHooks(get, set),
      payload
    );
  },

  setFullScoreTimeSignature: (payload) => {
    setFullScoreTimeSignatureViaStore(fullScoreEditHooks(get, set), payload);
  },

  setFullScoreKeySignature: (payload) => {
    setFullScoreKeySignatureViaStore(fullScoreEditHooks(get, set), payload);
  },

  setFullScoreTempoMark: (payload) => {
    setFullScoreTempoMarkViaStore(fullScoreEditHooks(get, set), payload);
  },

  addFullScoreClefChange: (payload) => {
    addFullScoreClefChangeViaStore(fullScoreEditHooks(get, set), payload);
  },

  addFullScoreRehearsalMark: (payload) => {
    addFullScoreRehearsalMarkViaStore(fullScoreEditHooks(get, set), payload);
  },

  setFullScoreBarNumberPolicy: (payload) => {
    setFullScoreBarNumberPolicyViaStore(fullScoreEditHooks(get, set), payload);
  },

  addFullScoreNavigationMark: (payload) => {
    addFullScoreNavigationMarkViaStore(fullScoreEditHooks(get, set), payload);
  },

  addFullScoreScoreAnnotation: (payload) => {
    addFullScoreScoreAnnotationViaStore(fullScoreEditHooks(get, set), payload);
  },

  setFullScoreStaffMeterContexts: (payload) => {
    setFullScoreStaffMeterContextsViaStore(
      fullScoreEditHooks(get, set),
      payload
    );
  },

  addFullScoreSystemBreak: (payload, surface = "fullScore") => {
    addFullScoreSystemBreakViaStore(
      fullScoreEditHooks(get, set),
      payload,
      surface
    );
  },

  addFullScorePageBreak: (payload, surface = "fullScore") => {
    addFullScorePageBreakViaStore(
      fullScoreEditHooks(get, set),
      payload,
      surface
    );
  },

  setFullScorePageTemplate: (payload, surface = "fullScore") => {
    setFullScorePageTemplateViaStore(
      fullScoreEditHooks(get, set),
      payload,
      surface
    );
  },

  setFullScoreHeaderFooter: (payload, surface = "fullScore") => {
    setFullScoreHeaderFooterViaStore(
      fullScoreEditHooks(get, set),
      payload,
      surface
    );
  },

  setInputVoice: (ordinal) => {
    const state = get();
    const catalog = resolvePartVoiceCatalog({
      instrumentId: state.activeInstrument,
      orchestralDocument: state.orchestralDocument,
    });
    if (!catalog) {
      set({
        inputCaret: {
          ...state.inputCaret,
          voice: ordinal,
        },
      });
      return;
    }
    const staffId = state.inputCaret.staffId;
    if (!staffId) {
      set({
        inputCaret: {
          ...state.inputCaret,
          voice: ordinal,
        },
      });
      return;
    }
    const reconciled = reconcileVoiceOrdinalForStaff({
      ordinal,
      staffId,
      voiceDefinitions: catalog.voices,
    });
    // Changing active voice never moves physical staff.
    set({
      inputCaret: {
        ...state.inputCaret,
        voice: reconciled,
        staffId: state.inputCaret.staffId,
        staffIndex: state.inputCaret.staffIndex,
        clef: state.inputCaret.clef,
      },
    });
  },

  placeSelectedNotesOnDisplayStaff: (target) => {
    const state = get();
    const availability = resolveCrossStaffPlacementCommands({
      layoutMode: getScoreEditorViewSnapshot().layoutMode,
      activeInstrument: state.activeInstrument,
      selectedNoteIds: state.selectedNoteIds,
      scoreEditorFocused: true,
      orchestralDocument: state.orchestralDocument,
    });
    const command =
      target === "upper"
        ? availability.upper
        : target === "lower"
          ? availability.lower
          : availability.home;
    if (!command.enabled) return;

    const document = state.orchestralDocument;
    if (!document) return;

    const catalog = resolvePartVoiceCatalog({
      instrumentId: state.activeInstrument,
      orchestralDocument: document,
    });
    if (!catalog) return;

    const placements =
      document.crossStaffPlacements ?? emptyCrossStaffPlacementState();
    const voiceRouting = document.voiceRouting ?? emptyVoiceRoutingState();

    const result =
      target === "home"
        ? returnNotesToHomeStaff({
            noteIds: state.selectedNoteIds,
            instrumentId: state.activeInstrument,
            tracks: state.tracks,
            noteRouting: document.noteRouting,
            voiceRouting,
            voiceDefinitions: catalog.voices,
            crossStaffPlacements: placements,
            document,
          })
        : placeNotesOnDisplayStaff({
            noteIds: state.selectedNoteIds,
            displayStaffId: command.targetStaffId!,
            instrumentId: state.activeInstrument,
            tracks: state.tracks,
            noteRouting: document.noteRouting,
            voiceRouting,
            voiceDefinitions: catalog.voices,
            crossStaffPlacements: placements,
            document,
          });

    if (!result.changed) return;

    get().pushHistory();
    const selection = [...state.selectedNoteIds];
    set({
      selectedNoteIds: selection,
      // tracks / noteRouting / voiceRouting unchanged — display only
      orchestralDocument: {
        ...document,
        noteRouting: document.noteRouting,
        voiceRouting,
        crossStaffPlacements: result.crossStaffPlacements,
      },
    });
    get().runValidation();
  },

  applyCrossStaffBeamCommand: (kind) => {
    const state = get();
    const layoutMode = getScoreEditorViewSnapshot().layoutMode;
    if (layoutMode === "full") {
      applyFullScoreCrossStaffBeamCommandViaStore(
        fullScoreEditHooks(get, set),
        kind
      );
      return;
    }
    const availability = resolveCrossStaffBeamCommands({
      layoutMode,
      activeInstrument: state.activeInstrument,
      selectedNoteIds: state.selectedNoteIds,
      scoreEditorFocused: true,
      orchestralDocument: state.orchestralDocument,
    });
    const command = kind === "create" ? availability.create : availability.remove;
    if (!command.enabled) return;

    const document = state.orchestralDocument;
    if (!document) return;

    const beams = document.crossStaffBeams ?? emptyCrossStaffBeamState();

    if (kind === "remove") {
      const result = removeCrossStaffBeamsForNotes({
        noteIds: state.selectedNoteIds,
        crossStaffBeams: beams,
      });
      if (!result.changed) return;
      get().pushHistory();
      set({
        selectedNoteIds: [...state.selectedNoteIds],
        orchestralDocument: {
          ...document,
          crossStaffBeams: result.crossStaffBeams,
        },
      });
      get().runValidation();
      return;
    }

    const catalog = resolvePartVoiceCatalog({
      instrumentId: state.activeInstrument,
      orchestralDocument: document,
    });
    if (!catalog) return;

    const { measureBeats } = parseTimeSignature(state.timeSignature);
    const result = createCrossStaffBeam({
      noteIds: state.selectedNoteIds,
      instrumentId: state.activeInstrument,
      tracks: state.tracks,
      noteRouting: document.noteRouting,
      voiceRouting: document.voiceRouting ?? emptyVoiceRoutingState(),
      voiceDefinitions: catalog.voices,
      crossStaffPlacements:
        document.crossStaffPlacements ?? emptyCrossStaffPlacementState(),
      crossStaffBeams: beams,
      document,
      measureBeats,
    });
    if (!result.changed) return;

    get().pushHistory();
    set({
      selectedNoteIds: [...state.selectedNoteIds],
      // tracks / noteRouting / voiceRouting / placements unchanged
      orchestralDocument: {
        ...document,
        crossStaffBeams: result.crossStaffBeams,
      },
    });
    get().runValidation();
  },

  applyBeamOverrideCommand: (kind) => {
    const state = get();
    const layoutMode = getScoreEditorViewSnapshot().layoutMode;
    if (layoutMode === "full") {
      applyFullScoreBeamOverrideCommandViaStore(
        fullScoreEditHooks(get, set),
        kind
      );
      return;
    }
    const availability = resolveBeamOverrideCommands({
      layoutMode,
      activeInstrument: state.activeInstrument,
      selectedNoteIds: state.selectedNoteIds,
      scoreEditorFocused: true,
      orchestralDocument: state.orchestralDocument,
    });
    const command = availability[kind];
    if (!command.enabled) return;

    const document = state.orchestralDocument;
    if (!document) return;

    const beamOverrides = document.beamOverrides ?? emptyBeamOverrideState();
    const { measureBeats } = parseTimeSignature(state.timeSignature);

    if (kind === "remove" || kind === "restoreAuto") {
      const result =
        kind === "restoreAuto"
          ? restoreAutomaticBeaming({
              noteIds: state.selectedNoteIds,
              beamOverrides,
            })
          : removeBeamOverridesForNotes({
              noteIds: state.selectedNoteIds,
              beamOverrides,
            });
      if (!result.changed) return;
      get().pushHistory();
      set({
        selectedNoteIds: [...state.selectedNoteIds],
        orchestralDocument: {
          ...document,
          beamOverrides: result.beamOverrides,
        },
      });
      get().runValidation();
      return;
    }

    const catalog = resolvePartVoiceCatalog({
      instrumentId: state.activeInstrument,
      orchestralDocument: document,
    });
    if (!catalog) return;

    const base = {
      noteIds: state.selectedNoteIds,
      instrumentId: state.activeInstrument,
      tracks: state.tracks,
      noteRouting: document.noteRouting,
      voiceRouting: document.voiceRouting ?? emptyVoiceRoutingState(),
      voiceDefinitions: catalog.voices,
      beamOverrides,
      crossStaffBeams: document.crossStaffBeams ?? emptyCrossStaffBeamState(),
      document,
      measureBeats,
    };

    const result =
      kind === "join" ? createBeamJoin(base) : createBeamBreak(base);
    if (!result.changed) return;

    get().pushHistory();
    set({
      selectedNoteIds: [...state.selectedNoteIds],
      orchestralDocument: {
        ...document,
        beamOverrides: result.beamOverrides,
      },
    });
    get().runValidation();
  },

  applyTieCommand: (kind) => {
    const state = get();
    const layoutMode = getScoreEditorViewSnapshot().layoutMode;
    if (layoutMode === "full") {
      applyFullScoreTieCommandViaStore(fullScoreEditHooks(get, set), kind);
      return;
    }
    const availability = resolveTieCommands({
      layoutMode,
      activeInstrument: state.activeInstrument,
      selectedNoteIds: state.selectedNoteIds,
      scoreEditorFocused: true,
      orchestralDocument: state.orchestralDocument,
    });
    const command = kind === "create" ? availability.create : availability.remove;
    if (!command.enabled) return;

    const document = state.orchestralDocument;
    if (!document) return;

    const ties = document.ties ?? emptyTieRelationState();

    if (kind === "remove") {
      const result = removeTieRelationsForNotes({
        noteIds: state.selectedNoteIds,
        ties,
      });
      if (!result.changed) return;
      get().pushHistory();
      set({
        selectedNoteIds: [...state.selectedNoteIds],
        orchestralDocument: {
          ...document,
          ties: result.ties,
        },
      });
      get().runValidation();
      return;
    }

    const catalog = resolvePartVoiceCatalog({
      instrumentId: state.activeInstrument,
      orchestralDocument: document,
    });
    if (!catalog) return;

    const result = createTieRelation({
      noteIds: state.selectedNoteIds,
      instrumentId: state.activeInstrument,
      tracks: state.tracks,
      noteRouting: document.noteRouting,
      voiceRouting: document.voiceRouting ?? emptyVoiceRoutingState(),
      voiceDefinitions: catalog.voices,
      ties,
      document,
    });
    if (!result.changed) return;

    get().pushHistory();
    set({
      selectedNoteIds: [...state.selectedNoteIds],
      // tracks / noteRouting / voiceRouting / duration unchanged
      orchestralDocument: {
        ...document,
        ties: result.ties,
      },
    });
    get().runValidation();
  },

  setSelectedTiePlacement: (placement) => {
    const state = get();
    const document = state.orchestralDocument;
    if (!document) return;
    const layoutMode = getScoreEditorViewSnapshot().layoutMode;
    if (layoutMode === "full") {
      setFullScoreTiePlacementViaStore(fullScoreEditHooks(get, set), placement);
      return;
    }
    if (layoutMode !== "part") return;

    const selectedRelation = state.selectedNotationRelation;
    if (selectedRelation?.relationType === "tie") {
      const result = setTiePlacementById(
        document.ties ?? emptyTieRelationState(),
        selectedRelation.relationId,
        placement
      );
      if (!result.changed) return;
      get().pushHistory();
      set({
        selectedNotationRelation: selectedRelation,
        orchestralDocument: { ...document, ties: result.state },
      });
      get().runValidation();
      return;
    }

    const availability = resolveTieCommands({
      layoutMode: getScoreEditorViewSnapshot().layoutMode,
      activeInstrument: state.activeInstrument,
      selectedNoteIds: state.selectedNoteIds,
      scoreEditorFocused: true,
      orchestralDocument: state.orchestralDocument,
    });
    if (!availability.placement[placement].enabled) return;

    const result = setTiePlacementForNotes({
      noteIds: state.selectedNoteIds,
      ties: document.ties ?? emptyTieRelationState(),
      placement,
    });
    if (!result.changed) return;

    get().pushHistory();
    set({
      selectedNoteIds: [...state.selectedNoteIds],
      orchestralDocument: {
        ...document,
        ties: result.ties,
      },
    });
    get().runValidation();
  },

  applySlurCommand: (kind) => {
    const state = get();
    const layoutMode = getScoreEditorViewSnapshot().layoutMode;
    if (layoutMode === "full") {
      applyFullScoreSlurCommandViaStore(fullScoreEditHooks(get, set), kind);
      return;
    }
    const availability = resolveSlurCommands({
      layoutMode,
      activeInstrument: state.activeInstrument,
      selectedNoteIds: state.selectedNoteIds,
      scoreEditorFocused: true,
      orchestralDocument: state.orchestralDocument,
    });
    const command = kind === "create" ? availability.create : availability.remove;
    if (!command.enabled) return;

    const document = state.orchestralDocument;
    if (!document) return;

    const slurs = document.slurs ?? emptySlurRelationState();

    if (kind === "remove") {
      const result = removeSlurRelationsForNotes({
        noteIds: state.selectedNoteIds,
        slurs,
      });
      if (!result.changed) return;
      get().pushHistory();
      set({
        selectedNoteIds: [...state.selectedNoteIds],
        orchestralDocument: {
          ...document,
          slurs: result.slurs,
        },
      });
      get().runValidation();
      return;
    }

    const catalog = resolvePartVoiceCatalog({
      instrumentId: state.activeInstrument,
      orchestralDocument: document,
    });
    if (!catalog) return;

    const result = createSlurRelation({
      noteIds: state.selectedNoteIds,
      instrumentId: state.activeInstrument,
      tracks: state.tracks,
      noteRouting: document.noteRouting,
      voiceRouting: document.voiceRouting ?? emptyVoiceRoutingState(),
      voiceDefinitions: catalog.voices,
      slurs,
      document,
    });
    if (!result.changed) return;

    get().pushHistory();
    set({
      selectedNoteIds: [...state.selectedNoteIds],
      orchestralDocument: {
        ...document,
        slurs: result.slurs,
      },
    });
    get().runValidation();
  },

  setSelectedSlurPlacement: (placement) => {
    const state = get();
    const document = state.orchestralDocument;
    if (!document) return;
    const layoutMode = getScoreEditorViewSnapshot().layoutMode;
    if (layoutMode === "full") {
      setFullScoreSlurPlacementViaStore(fullScoreEditHooks(get, set), placement);
      return;
    }
    if (layoutMode !== "part") return;

    const selectedRelation = state.selectedNotationRelation;
    if (selectedRelation?.relationType === "slur") {
      const result = setSlurPlacementById(
        document.slurs ?? emptySlurRelationState(),
        selectedRelation.relationId,
        placement
      );
      if (!result.changed) return;
      get().pushHistory();
      set({
        selectedNotationRelation: selectedRelation,
        orchestralDocument: { ...document, slurs: result.state },
      });
      get().runValidation();
      return;
    }

    const availability = resolveSlurCommands({
      layoutMode: getScoreEditorViewSnapshot().layoutMode,
      activeInstrument: state.activeInstrument,
      selectedNoteIds: state.selectedNoteIds,
      scoreEditorFocused: true,
      orchestralDocument: state.orchestralDocument,
    });
    if (!availability.placement[placement].enabled) return;

    const result = setSlurPlacementForNotes({
      noteIds: state.selectedNoteIds,
      slurs: document.slurs ?? emptySlurRelationState(),
      placement,
    });
    if (!result.changed) return;

    get().pushHistory();
    set({
      selectedNoteIds: [...state.selectedNoteIds],
      orchestralDocument: {
        ...document,
        slurs: result.slurs,
      },
    });
    get().runValidation();
  },

  addArticulation: (kind) => {
    const state = get();
    const layoutMode = getScoreEditorViewSnapshot().layoutMode;
    if (layoutMode === "full") {
      applyFullScoreAddArticulationViaStore(fullScoreEditHooks(get, set), kind);
      return;
    }
    const availability = resolveArticulationCommands({
      layoutMode,
      activeInstrument: state.activeInstrument,
      selectedNoteIds: state.selectedNoteIds,
      scoreEditorFocused: true,
      orchestralDocument: state.orchestralDocument,
    });
    if (!availability.add[kind]?.enabled) return;

    const document = state.orchestralDocument;
    if (!document) return;

    const catalog = resolvePartVoiceCatalog({
      instrumentId: state.activeInstrument,
      orchestralDocument: document,
    });
    if (!catalog) return;

    const result = addArticulation({
      noteIds: state.selectedNoteIds,
      kind,
      instrumentId: state.activeInstrument,
      tracks: state.tracks,
      noteRouting: document.noteRouting,
      voiceRouting: document.voiceRouting ?? emptyVoiceRoutingState(),
      voiceDefinitions: catalog.voices,
      expressiveMarks: document.expressiveMarks ?? emptyExpressiveMarkState(),
      document,
    });
    if (!result.changed) return;

    get().pushHistory();
    set({
      selectedNoteIds: [...state.selectedNoteIds],
      orchestralDocument: {
        ...document,
        expressiveMarks: result.expressiveMarks,
      },
    });
    get().runValidation();
  },

  removeArticulation: (kind) => {
    const state = get();
    const layoutMode = getScoreEditorViewSnapshot().layoutMode;
    if (layoutMode === "full") {
      applyFullScoreRemoveArticulationViaStore(
        fullScoreEditHooks(get, set),
        kind
      );
      return;
    }
    const availability = resolveArticulationCommands({
      layoutMode,
      activeInstrument: state.activeInstrument,
      selectedNoteIds: state.selectedNoteIds,
      scoreEditorFocused: true,
      orchestralDocument: state.orchestralDocument,
    });
    if (kind != null) {
      if (!availability.removeKind[kind]?.enabled) return;
    } else if (!availability.remove.enabled) {
      return;
    }

    const document = state.orchestralDocument;
    if (!document) return;

    const result = removeArticulation({
      noteIds: state.selectedNoteIds,
      expressiveMarks: document.expressiveMarks ?? emptyExpressiveMarkState(),
      kind,
    });
    if (!result.changed) return;

    get().pushHistory();
    set({
      selectedNoteIds: [...state.selectedNoteIds],
      orchestralDocument: {
        ...document,
        expressiveMarks: result.expressiveMarks,
      },
    });
    get().runValidation();
  },

  setArticulationPlacement: (placement) => {
    const state = get();
    const document = state.orchestralDocument;
    if (!document) return;
    const layoutMode = getScoreEditorViewSnapshot().layoutMode;
    if (layoutMode === "full") {
      setFullScoreArticulationPlacementViaStore(
        fullScoreEditHooks(get, set),
        placement
      );
      return;
    }
    if (layoutMode !== "part") return;

    const availability = resolveArticulationCommands({
      layoutMode,
      activeInstrument: state.activeInstrument,
      selectedNoteIds: state.selectedNoteIds,
      scoreEditorFocused: true,
      orchestralDocument: state.orchestralDocument,
    });
    if (!availability.placement[placement]?.enabled) return;

    const result = setArticulationPlacement({
      noteIds: state.selectedNoteIds,
      expressiveMarks: document.expressiveMarks ?? emptyExpressiveMarkState(),
      placement,
    });
    if (!result.changed) return;

    get().pushHistory();
    set({
      selectedNoteIds: [...state.selectedNoteIds],
      orchestralDocument: {
        ...document,
        expressiveMarks: result.expressiveMarks,
      },
    });
    get().runValidation();
  },

  addDynamicMark: (kind) => {
    const state = get();
    const document = state.orchestralDocument;
    if (!document) return;
    const layoutMode = getScoreEditorViewSnapshot().layoutMode;
    if (layoutMode === "full") {
      applyFullScoreAddDynamicViaStore(fullScoreEditHooks(get, set), kind);
      return;
    }
    const caret = {
      instrumentId: state.inputCaret.instrumentId ?? state.activeInstrument,
      staffId: state.inputCaret.staffId,
      measureIndex: state.inputCaret.measure,
      beatInMeasure: state.inputCaret.beatInMeasure,
    };
    const availability = resolveDynamicCommands({
      layoutMode: getScoreEditorViewSnapshot().layoutMode,
      caret,
      selectedDynamicMarkId: state.selectedDynamicMarkId,
      scoreEditorFocused: true,
      orchestralDocument: document,
    });
    if (!availability.add[kind]?.enabled) return;

    const result = addDynamicMark({
      kind,
      caret,
      expressiveMarks: document.expressiveMarks ?? emptyExpressiveMarkState(),
      document,
    });
    if (!result.changed) return;

    get().pushHistory();
    set({
      selectedDynamicMarkId: result.selectedDynamicMarkId,
      orchestralDocument: {
        ...document,
        expressiveMarks: result.expressiveMarks,
      },
    });
    get().runValidation();
  },

  replaceDynamicMark: (kind) => {
    const state = get();
    const document = state.orchestralDocument;
    if (!document) return;
    const layoutMode = getScoreEditorViewSnapshot().layoutMode;
    if (layoutMode === "full") {
      applyFullScoreReplaceDynamicViaStore(fullScoreEditHooks(get, set), kind);
      return;
    }
    const caret = {
      instrumentId: state.inputCaret.instrumentId ?? state.activeInstrument,
      staffId: state.inputCaret.staffId,
      measureIndex: state.inputCaret.measure,
      beatInMeasure: state.inputCaret.beatInMeasure,
    };
    const availability = resolveDynamicCommands({
      layoutMode: getScoreEditorViewSnapshot().layoutMode,
      caret,
      selectedDynamicMarkId: state.selectedDynamicMarkId,
      scoreEditorFocused: true,
      orchestralDocument: document,
    });
    if (!availability.replace[kind]?.enabled) return;

    const result = replaceDynamicMark({
      kind,
      dynamicMarkId: state.selectedDynamicMarkId,
      caret,
      expressiveMarks: document.expressiveMarks ?? emptyExpressiveMarkState(),
      document,
    });
    if (!result.changed) return;

    get().pushHistory();
    set({
      selectedDynamicMarkId: result.selectedDynamicMarkId,
      orchestralDocument: {
        ...document,
        expressiveMarks: result.expressiveMarks,
      },
    });
    get().runValidation();
  },

  removeDynamicMark: () => {
    const state = get();
    const document = state.orchestralDocument;
    if (!document) return;
    const layoutMode = getScoreEditorViewSnapshot().layoutMode;
    if (layoutMode === "full") {
      applyFullScoreRemoveDynamicViaStore(fullScoreEditHooks(get, set));
      return;
    }
    const caret = {
      instrumentId: state.inputCaret.instrumentId ?? state.activeInstrument,
      staffId: state.inputCaret.staffId,
      measureIndex: state.inputCaret.measure,
      beatInMeasure: state.inputCaret.beatInMeasure,
    };
    const availability = resolveDynamicCommands({
      layoutMode: getScoreEditorViewSnapshot().layoutMode,
      caret,
      selectedDynamicMarkId: state.selectedDynamicMarkId,
      scoreEditorFocused: true,
      orchestralDocument: document,
    });
    if (!availability.remove.enabled) return;

    const result = removeDynamicMark({
      dynamicMarkId: state.selectedDynamicMarkId,
      caret,
      expressiveMarks: document.expressiveMarks ?? emptyExpressiveMarkState(),
      document,
    });
    if (!result.changed) return;

    get().pushHistory();
    set({
      selectedDynamicMarkId: null,
      orchestralDocument: {
        ...document,
        expressiveMarks: result.expressiveMarks,
      },
    });
    get().runValidation();
  },

  setDynamicPlacement: (placement) => {
    const state = get();
    const document = state.orchestralDocument;
    if (!document) return;
    const layoutMode = getScoreEditorViewSnapshot().layoutMode;
    if (layoutMode === "full") {
      setFullScoreDynamicPlacementViaStore(
        fullScoreEditHooks(get, set),
        placement
      );
      return;
    }
    if (layoutMode !== "part") return;

    const caret = {
      instrumentId: state.inputCaret.instrumentId ?? state.activeInstrument,
      staffId: state.inputCaret.staffId,
      measureIndex: state.inputCaret.measure,
      beatInMeasure: state.inputCaret.beatInMeasure,
    };
    const availability = resolveDynamicCommands({
      layoutMode: getScoreEditorViewSnapshot().layoutMode,
      caret,
      selectedDynamicMarkId: state.selectedDynamicMarkId,
      scoreEditorFocused: true,
      orchestralDocument: document,
    });
    if (!availability.placement[placement]?.enabled) return;

    const result = setDynamicPlacement({
      dynamicMarkId: state.selectedDynamicMarkId,
      caret,
      expressiveMarks: document.expressiveMarks ?? emptyExpressiveMarkState(),
      document,
      placement,
    });
    if (!result.changed) return;

    get().pushHistory();
    set({
      selectedDynamicMarkId: result.selectedDynamicMarkId,
      orchestralDocument: {
        ...document,
        expressiveMarks: result.expressiveMarks,
      },
    });
    get().runValidation();
  },

  setSelectedDynamicMarkId: (id) => set({ selectedDynamicMarkId: id }),

  createHairpin: (kind) => {
    const layoutMode = getScoreEditorViewSnapshot().layoutMode;
    if (layoutMode === "full") {
      const state = get();
      const result = applyFullScoreCreateHairpinViaStore(
        fullScoreEditHooks(get, set),
        kind,
        state.hairpinRangeStart
      );
      if (result.status === "applied") {
        set({ hairpinRangeStart: null });
      }
      return;
    }
    const state = get();
    const document = state.orchestralDocument;
    if (!document) return;
    const caretEnd: HairpinAnchorInput = {
      instrumentId: state.inputCaret.instrumentId ?? state.activeInstrument,
      staffId: state.inputCaret.staffId,
      measureIndex: state.inputCaret.measure,
      beatInMeasure: state.inputCaret.beatInMeasure,
    };
    const availability = resolveHairpinCommands({
      layoutMode: getScoreEditorViewSnapshot().layoutMode,
      start: state.hairpinRangeStart,
      end: caretEnd,
      selectedNoteIds: state.selectedNoteIds,
      tracks: state.tracks,
      selectedHairpinId: state.selectedHairpinId,
      scoreEditorFocused: true,
      orchestralDocument: document,
    });
    if (!availability.add[kind]?.enabled) return;

    let start = state.hairpinRangeStart;
    let end: HairpinAnchorInput | null = caretEnd;
    if (state.selectedNoteIds.length >= 2) {
      const fromNotes = resolveHairpinRangeFromNotes({
        noteIds: state.selectedNoteIds,
        tracks: state.tracks,
        instrumentId: state.activeInstrument,
        document,
        noteRouting: document.noteRouting,
      });
      start = fromNotes.start;
      end = fromNotes.end;
    }
    if (!start || !end) return;

    const result = createHairpinCommand({
      kind,
      start,
      end,
      expressiveMarks: document.expressiveMarks ?? emptyExpressiveMarkState(),
      document,
    });
    if (!result.changed) return;

    get().pushHistory();
    set({
      selectedHairpinId: result.selectedHairpinId,
      hairpinRangeStart: null,
      orchestralDocument: {
        ...document,
        expressiveMarks: result.expressiveMarks,
      },
    });
    get().runValidation();
  },

  removeHairpin: () => {
    const layoutMode = getScoreEditorViewSnapshot().layoutMode;
    if (layoutMode === "full") {
      deleteFullScoreSelectedHairpinExpressionViaStore(
        fullScoreEditHooks(get, set)
      );
      return;
    }
    const state = get();
    const document = state.orchestralDocument;
    if (!document) return;
    const caretEnd: HairpinAnchorInput = {
      instrumentId: state.inputCaret.instrumentId ?? state.activeInstrument,
      staffId: state.inputCaret.staffId,
      measureIndex: state.inputCaret.measure,
      beatInMeasure: state.inputCaret.beatInMeasure,
    };
    const availability = resolveHairpinCommands({
      layoutMode: getScoreEditorViewSnapshot().layoutMode,
      start: state.hairpinRangeStart,
      end: caretEnd,
      selectedNoteIds: state.selectedNoteIds,
      tracks: state.tracks,
      selectedHairpinId: state.selectedHairpinId,
      scoreEditorFocused: true,
      orchestralDocument: document,
    });
    if (!availability.remove.enabled) return;

    const result = removeHairpinCommand({
      hairpinId: state.selectedHairpinId,
      expressiveMarks: document.expressiveMarks ?? emptyExpressiveMarkState(),
    });
    if (!result.changed) return;

    get().pushHistory();
    set({
      selectedHairpinId: null,
      orchestralDocument: {
        ...document,
        expressiveMarks: result.expressiveMarks,
      },
    });
    get().runValidation();
  },

  setHairpinPlacement: (placement) => {
    const layoutMode = getScoreEditorViewSnapshot().layoutMode;
    if (layoutMode === "full") {
      setFullScoreHairpinPlacementViaStore(
        fullScoreEditHooks(get, set),
        placement
      );
      return;
    }
    const state = get();
    const document = state.orchestralDocument;
    if (!document) return;
    if (layoutMode !== "part") return;
    if (!state.selectedHairpinId) return;

    const availability = resolveHairpinCommands({
      layoutMode: "part",
      selectedHairpinId: state.selectedHairpinId,
      scoreEditorFocused: true,
      orchestralDocument: document,
    });
    if (!availability.placement[placement]?.enabled) return;

    const result = setHairpinPlacementCommand({
      hairpinId: state.selectedHairpinId,
      placement,
      expressiveMarks: document.expressiveMarks ?? emptyExpressiveMarkState(),
    });
    if (!result.changed) return;

    get().pushHistory();
    set({
      selectedHairpinId: result.selectedHairpinId,
      orchestralDocument: {
        ...document,
        expressiveMarks: result.expressiveMarks,
      },
    });
    get().runValidation();
  },

  setSelectedHairpinId: (id) => set({ selectedHairpinId: id }),

  setHairpinRangeStartFromCaret: () => {
    const layoutMode = getScoreEditorViewSnapshot().layoutMode;
    if (layoutMode === "full") {
      const caret = getFullScoreInteractionSnapshot().caret;
      if (!caret?.visible) return;
      set({
        hairpinRangeStart: {
          instrumentId: caret.instrumentId,
          staffId: caret.staffId,
          measureId: caret.measureId,
          position: caret.position,
        },
      });
      return;
    }
    const state = get();
    if (layoutMode !== "part") return;
    set({
      hairpinRangeStart: {
        instrumentId: state.inputCaret.instrumentId ?? state.activeInstrument,
        staffId: state.inputCaret.staffId,
        measureIndex: state.inputCaret.measure,
        beatInMeasure: state.inputCaret.beatInMeasure,
      },
    });
  },

  clearHairpinRangeStart: () => set({ hairpinRangeStart: null }),

  createPedal: (kind) => {
    const layoutMode = getScoreEditorViewSnapshot().layoutMode;
    if (layoutMode === "full") {
      const state = get();
      const result = applyFullScoreCreatePedalViaStore(
        fullScoreEditHooks(get, set),
        kind,
        state.pedalRangeStart
      );
      if (result.status === "applied") {
        set({ pedalRangeStart: null });
      }
      return;
    }
    const state = get();
    const document = state.orchestralDocument;
    if (!document) return;
    const caretEnd: PedalAnchorInput = {
      instrumentId: state.inputCaret.instrumentId ?? state.activeInstrument,
      staffId: state.inputCaret.staffId,
      measureIndex: state.inputCaret.measure,
      beatInMeasure: state.inputCaret.beatInMeasure,
    };
    const availability = resolvePedalCommands({
      layoutMode: getScoreEditorViewSnapshot().layoutMode,
      start: state.pedalRangeStart,
      end: caretEnd,
      selectedPedalId: state.selectedPedalId,
      scoreEditorFocused: true,
      orchestralDocument: document,
      activeInstrumentId: state.activeInstrument,
    });
    if (!availability.add[kind]?.enabled) return;

    let start = state.pedalRangeStart;
    let end: PedalAnchorInput | null = caretEnd;
    if (state.selectedNoteIds.length >= 2) {
      const fromNotes = resolveHairpinRangeFromNotes({
        noteIds: state.selectedNoteIds,
        tracks: state.tracks,
        instrumentId: state.activeInstrument,
        document,
        noteRouting: document.noteRouting,
      });
      start = fromNotes.start;
      end = fromNotes.end;
    }
    if (!start || !end) return;

    const result = createPedalSpanCommand({
      kind,
      start,
      end,
      performanceMarks: document.performanceMarks ?? emptyPerformanceMarkState(),
      document,
    });
    if (!result.changed) return;

    get().pushHistory();
    set({
      selectedPedalId: result.selectedPedalId,
      pedalRangeStart: null,
      orchestralDocument: {
        ...document,
        performanceMarks: result.performanceMarks,
      },
    });
    get().runValidation();
  },

  removePedal: () => {
    const layoutMode = getScoreEditorViewSnapshot().layoutMode;
    if (layoutMode === "full") {
      deleteFullScoreSelectedPerformanceMarkViaStore(
        fullScoreEditHooks(get, set)
      );
      return;
    }
    const state = get();
    const document = state.orchestralDocument;
    if (!document) return;
    const caretEnd: PedalAnchorInput = {
      instrumentId: state.inputCaret.instrumentId ?? state.activeInstrument,
      staffId: state.inputCaret.staffId,
      measureIndex: state.inputCaret.measure,
      beatInMeasure: state.inputCaret.beatInMeasure,
    };
    const availability = resolvePedalCommands({
      layoutMode: getScoreEditorViewSnapshot().layoutMode,
      start: state.pedalRangeStart,
      end: caretEnd,
      selectedPedalId: state.selectedPedalId,
      scoreEditorFocused: true,
      orchestralDocument: document,
      activeInstrumentId: state.activeInstrument,
    });
    if (!availability.remove.enabled) return;

    const result = removePedalSpanCommand({
      pedalId: state.selectedPedalId,
      performanceMarks: document.performanceMarks ?? emptyPerformanceMarkState(),
    });
    if (!result.changed) return;

    get().pushHistory();
    set({
      selectedPedalId: null,
      orchestralDocument: {
        ...document,
        performanceMarks: result.performanceMarks,
      },
    });
    get().runValidation();
  },

  setPedalKind: (kind) => {
    const layoutMode = getScoreEditorViewSnapshot().layoutMode;
    if (layoutMode === "full") {
      setFullScorePedalKindViaStore(fullScoreEditHooks(get, set), kind);
      return;
    }
    const state = get();
    const document = state.orchestralDocument;
    if (!document) return;
    if (layoutMode !== "part") return;
    if (!state.selectedPedalId) return;

    const availability = resolvePedalCommands({
      layoutMode: "part",
      selectedPedalId: state.selectedPedalId,
      scoreEditorFocused: true,
      orchestralDocument: document,
      activeInstrumentId: state.activeInstrument,
    });
    if (!availability.hasSelectedPedal) return;

    const result = setPedalKindCommand({
      pedalId: state.selectedPedalId,
      kind,
      performanceMarks: document.performanceMarks ?? emptyPerformanceMarkState(),
      document,
    });
    if (!result.changed) return;

    get().pushHistory();
    set({
      selectedPedalId: result.selectedPedalId,
      orchestralDocument: {
        ...document,
        performanceMarks: result.performanceMarks,
      },
    });
    get().runValidation();
  },

  setPedalStyle: (style) => {
    const layoutMode = getScoreEditorViewSnapshot().layoutMode;
    if (layoutMode === "full") {
      setFullScorePedalStyleViaStore(fullScoreEditHooks(get, set), style);
      return;
    }
    const state = get();
    const document = state.orchestralDocument;
    if (!document) return;
    if (layoutMode !== "part") return;
    if (!state.selectedPedalId) return;

    const availability = resolvePedalCommands({
      layoutMode: "part",
      selectedPedalId: state.selectedPedalId,
      scoreEditorFocused: true,
      orchestralDocument: document,
      activeInstrumentId: state.activeInstrument,
    });
    if (!availability.style[style]?.enabled) return;

    const result = setPedalStyleCommand({
      pedalId: state.selectedPedalId,
      style,
      performanceMarks: document.performanceMarks ?? emptyPerformanceMarkState(),
    });
    if (!result.changed) return;

    get().pushHistory();
    set({
      selectedPedalId: result.selectedPedalId,
      orchestralDocument: {
        ...document,
        performanceMarks: result.performanceMarks,
      },
    });
    get().runValidation();
  },

  addPedalChange: () => {
    const layoutMode = getScoreEditorViewSnapshot().layoutMode;
    if (layoutMode === "full") {
      applyFullScoreAddPedalChangeViaStore(fullScoreEditHooks(get, set));
      return;
    }
    const state = get();
    const document = state.orchestralDocument;
    if (!document) return;
    if (layoutMode !== "part") return;
    if (!state.selectedPedalId) return;

    const change: PedalAnchorInput = {
      instrumentId: state.inputCaret.instrumentId ?? state.activeInstrument,
      staffId: state.inputCaret.staffId,
      measureIndex: state.inputCaret.measure,
      beatInMeasure: state.inputCaret.beatInMeasure,
    };
    const availability = resolvePedalCommands({
      layoutMode: "part",
      selectedPedalId: state.selectedPedalId,
      scoreEditorFocused: true,
      orchestralDocument: document,
      activeInstrumentId: state.activeInstrument,
    });
    if (!availability.addChange.enabled) return;

    const result = addPedalChangeCommand({
      pedalId: state.selectedPedalId,
      change,
      performanceMarks: document.performanceMarks ?? emptyPerformanceMarkState(),
      document,
    });
    if (!result.changed) return;

    get().pushHistory();
    set({
      selectedPedalId: result.selectedPedalId,
      orchestralDocument: {
        ...document,
        performanceMarks: result.performanceMarks,
      },
    });
    get().runValidation();
  },

  removePedalChange: (changeIndex) => {
    const state = get();
    const document = state.orchestralDocument;
    if (!document) return;
    if (getScoreEditorViewSnapshot().layoutMode !== "part") return;
    if (!state.selectedPedalId) return;

    const result = removePedalChangeCommand({
      pedalId: state.selectedPedalId,
      changeIndex,
      performanceMarks: document.performanceMarks ?? emptyPerformanceMarkState(),
    });
    if (!result.changed) return;

    get().pushHistory();
    set({
      selectedPedalId: result.selectedPedalId,
      orchestralDocument: {
        ...document,
        performanceMarks: result.performanceMarks,
      },
    });
    get().runValidation();
  },

  setSelectedPedalId: (id) => set({ selectedPedalId: id }),

  setPedalRangeStartFromCaret: () => {
    const layoutMode = getScoreEditorViewSnapshot().layoutMode;
    if (layoutMode === "full") {
      const caret = getFullScoreInteractionSnapshot().caret;
      if (!caret?.visible) return;
      set({
        pedalRangeStart: {
          instrumentId: caret.instrumentId,
          staffId: caret.staffId,
          measureId: caret.measureId,
          position: caret.position,
        },
      });
      return;
    }
    const state = get();
    if (layoutMode !== "part") return;
    set({
      pedalRangeStart: {
        instrumentId: state.inputCaret.instrumentId ?? state.activeInstrument,
        staffId: state.inputCaret.staffId,
        measureIndex: state.inputCaret.measure,
        beatInMeasure: state.inputCaret.beatInMeasure,
      },
    });
  },

  clearPedalRangeStart: () => set({ pedalRangeStart: null }),

  createOttava: (kind) => {
    const layoutMode = getScoreEditorViewSnapshot().layoutMode;
    if (layoutMode === "full") {
      const state = get();
      const result = applyFullScoreCreateOttavaViaStore(
        fullScoreEditHooks(get, set),
        kind,
        state.ottavaRangeStart
      );
      if (result.status === "applied") {
        set({ ottavaRangeStart: null });
      }
      return;
    }
    const state = get();
    const document = state.orchestralDocument;
    if (!document) return;
    const caretEnd: OttavaAnchorInput = {
      instrumentId: state.inputCaret.instrumentId ?? state.activeInstrument,
      staffId: state.inputCaret.staffId,
      measureIndex: state.inputCaret.measure,
      beatInMeasure: state.inputCaret.beatInMeasure,
    };
    const availability = resolveOttavaCommands({
      layoutMode: getScoreEditorViewSnapshot().layoutMode,
      start: state.ottavaRangeStart,
      end: caretEnd,
      selectedOttavaId: state.selectedOttavaId,
      scoreEditorFocused: true,
      orchestralDocument: document,
      activeInstrumentId: state.activeInstrument,
    });
    if (!availability.add[kind]?.enabled) return;

    let start = state.ottavaRangeStart;
    let end: OttavaAnchorInput | null = caretEnd;
    if (state.selectedNoteIds.length >= 2) {
      const fromNotes = resolveHairpinRangeFromNotes({
        noteIds: state.selectedNoteIds,
        tracks: state.tracks,
        instrumentId: state.activeInstrument,
        document,
        noteRouting: document.noteRouting,
      });
      start = fromNotes.start;
      end = fromNotes.end;
    }
    if (!start || !end) return;

    const result = createOttavaSpanCommand({
      kind,
      start,
      end,
      performanceMarks: document.performanceMarks ?? emptyPerformanceMarkState(),
      document,
    });
    if (!result.changed) return;

    get().pushHistory();
    set({
      selectedOttavaId: result.selectedOttavaId,
      ottavaRangeStart: null,
      orchestralDocument: {
        ...document,
        performanceMarks: result.performanceMarks,
      },
    });
    get().runValidation();
  },

  removeOttava: () => {
    const layoutMode = getScoreEditorViewSnapshot().layoutMode;
    if (layoutMode === "full") {
      deleteFullScoreSelectedPerformanceMarkViaStore(
        fullScoreEditHooks(get, set)
      );
      return;
    }
    const state = get();
    const document = state.orchestralDocument;
    if (!document) return;
    const caretEnd: OttavaAnchorInput = {
      instrumentId: state.inputCaret.instrumentId ?? state.activeInstrument,
      staffId: state.inputCaret.staffId,
      measureIndex: state.inputCaret.measure,
      beatInMeasure: state.inputCaret.beatInMeasure,
    };
    const availability = resolveOttavaCommands({
      layoutMode: getScoreEditorViewSnapshot().layoutMode,
      start: state.ottavaRangeStart,
      end: caretEnd,
      selectedOttavaId: state.selectedOttavaId,
      scoreEditorFocused: true,
      orchestralDocument: document,
      activeInstrumentId: state.activeInstrument,
    });
    if (!availability.remove.enabled) return;

    const result = removeOttavaSpanCommand({
      ottavaId: state.selectedOttavaId,
      performanceMarks: document.performanceMarks ?? emptyPerformanceMarkState(),
    });
    if (!result.changed) return;

    get().pushHistory();
    set({
      selectedOttavaId: null,
      orchestralDocument: {
        ...document,
        performanceMarks: result.performanceMarks,
      },
    });
    get().runValidation();
  },

  setOttavaKind: (kind) => {
    const layoutMode = getScoreEditorViewSnapshot().layoutMode;
    if (layoutMode === "full") {
      setFullScoreOttavaKindViaStore(fullScoreEditHooks(get, set), kind);
      return;
    }
    const state = get();
    const document = state.orchestralDocument;
    if (!document) return;
    if (layoutMode !== "part") return;
    if (!state.selectedOttavaId) return;

    const availability = resolveOttavaCommands({
      layoutMode: "part",
      selectedOttavaId: state.selectedOttavaId,
      scoreEditorFocused: true,
      orchestralDocument: document,
      activeInstrumentId: state.activeInstrument,
    });
    if (!availability.hasSelectedOttava) return;

    const result = setOttavaKindCommand({
      ottavaId: state.selectedOttavaId,
      kind,
      performanceMarks: document.performanceMarks ?? emptyPerformanceMarkState(),
      document,
    });
    if (!result.changed) return;

    get().pushHistory();
    set({
      selectedOttavaId: result.selectedOttavaId,
      orchestralDocument: {
        ...document,
        performanceMarks: result.performanceMarks,
      },
    });
    get().runValidation();
  },

  setOttavaPlacement: (placement) => {
    const layoutMode = getScoreEditorViewSnapshot().layoutMode;
    if (layoutMode === "full") {
      setFullScoreOttavaPlacementViaStore(
        fullScoreEditHooks(get, set),
        placement
      );
      return;
    }
    const state = get();
    const document = state.orchestralDocument;
    if (!document) return;
    if (layoutMode !== "part") return;
    if (!state.selectedOttavaId) return;

    const availability = resolveOttavaCommands({
      layoutMode: "part",
      selectedOttavaId: state.selectedOttavaId,
      scoreEditorFocused: true,
      orchestralDocument: document,
      activeInstrumentId: state.activeInstrument,
    });
    if (!availability.placement[placement]?.enabled) return;

    const result = setOttavaPlacementCommand({
      ottavaId: state.selectedOttavaId,
      placement,
      performanceMarks: document.performanceMarks ?? emptyPerformanceMarkState(),
    });
    if (!result.changed) return;

    get().pushHistory();
    set({
      selectedOttavaId: result.selectedOttavaId,
      orchestralDocument: {
        ...document,
        performanceMarks: result.performanceMarks,
      },
    });
    get().runValidation();
  },

  setOttavaText: (text) => {
    const layoutMode = getScoreEditorViewSnapshot().layoutMode;
    if (layoutMode === "full") {
      setFullScoreOttavaTextViaStore(fullScoreEditHooks(get, set), text);
      return;
    }
    const state = get();
    const document = state.orchestralDocument;
    if (!document) return;
    if (layoutMode !== "part") return;
    if (!state.selectedOttavaId) return;

    const availability = resolveOttavaCommands({
      layoutMode: "part",
      selectedOttavaId: state.selectedOttavaId,
      scoreEditorFocused: true,
      orchestralDocument: document,
      activeInstrumentId: state.activeInstrument,
    });
    if (!availability.hasSelectedOttava) return;

    const result = setOttavaTextCommand({
      ottavaId: state.selectedOttavaId,
      text,
      performanceMarks: document.performanceMarks ?? emptyPerformanceMarkState(),
    });
    if (!result.changed) return;

    get().pushHistory();
    set({
      selectedOttavaId: result.selectedOttavaId,
      orchestralDocument: {
        ...document,
        performanceMarks: result.performanceMarks,
      },
    });
    get().runValidation();
  },

  setSelectedOttavaId: (id) => set({ selectedOttavaId: id }),

  setOttavaRangeStartFromCaret: () => {
    const layoutMode = getScoreEditorViewSnapshot().layoutMode;
    if (layoutMode === "full") {
      const caret = getFullScoreInteractionSnapshot().caret;
      if (!caret?.visible) return;
      set({
        ottavaRangeStart: {
          instrumentId: caret.instrumentId,
          staffId: caret.staffId,
          measureId: caret.measureId,
          position: caret.position,
        },
      });
      return;
    }
    const state = get();
    if (layoutMode !== "part") return;
    set({
      ottavaRangeStart: {
        instrumentId: state.inputCaret.instrumentId ?? state.activeInstrument,
        staffId: state.inputCaret.staffId,
        measureIndex: state.inputCaret.measure,
        beatInMeasure: state.inputCaret.beatInMeasure,
      },
    });
  },

  clearOttavaRangeStart: () => set({ ottavaRangeStart: null }),

  addSingleTremolo: (strokes) => {
    const layoutMode = getScoreEditorViewSnapshot().layoutMode;
    if (layoutMode === "full") {
      applyFullScoreAddSingleTremoloViaStore(
        fullScoreEditHooks(get, set),
        strokes
      );
      return;
    }
    const state = get();
    const document = state.orchestralDocument;
    if (!document) return;
    const availability = resolveTremoloCommands({
      layoutMode: getScoreEditorViewSnapshot().layoutMode,
      selectedNoteIds: state.selectedNoteIds,
      selectedTremoloId: state.selectedTremoloId,
      scoreEditorFocused: true,
      orchestralDocument: document,
      activeInstrument: state.activeInstrument,
    });
    if (!availability.addSingle[strokes]?.enabled) return;
    const catalog = resolvePartVoiceCatalog({
      instrumentId: state.activeInstrument,
      orchestralDocument: document,
    });
    if (!catalog) return;
    const { measureBeats } = parseTimeSignature(state.timeSignature);

    const result = addSingleEventTremoloCommand({
      noteIds: state.selectedNoteIds,
      strokes,
      instrumentId: state.activeInstrument,
      tracks: state.tracks,
      noteRouting: document.noteRouting,
      voiceRouting: document.voiceRouting ?? emptyVoiceRoutingState(),
      voiceDefinitions: catalog.voices,
      performanceMarks:
        document.performanceMarks ?? emptyPerformanceMarkState(),
      document,
      measureBeats,
    });
    if (!result.changed) return;

    get().pushHistory();
    set({
      selectedTremoloId: result.selectedTremoloId,
      selectedNoteIds: [...state.selectedNoteIds],
      orchestralDocument: {
        ...document,
        performanceMarks: result.performanceMarks,
      },
    });
    get().runValidation();
  },

  createBetweenTremolo: (strokes) => {
    const layoutMode = getScoreEditorViewSnapshot().layoutMode;
    if (layoutMode === "full") {
      applyFullScoreCreateBetweenTremoloViaStore(
        fullScoreEditHooks(get, set),
        strokes
      );
      return;
    }
    const state = get();
    const document = state.orchestralDocument;
    if (!document) return;
    const availability = resolveTremoloCommands({
      layoutMode: getScoreEditorViewSnapshot().layoutMode,
      selectedNoteIds: state.selectedNoteIds,
      selectedTremoloId: state.selectedTremoloId,
      scoreEditorFocused: true,
      orchestralDocument: document,
      activeInstrument: state.activeInstrument,
    });
    if (!availability.createBetween[strokes]?.enabled) return;
    const catalog = resolvePartVoiceCatalog({
      instrumentId: state.activeInstrument,
      orchestralDocument: document,
    });
    if (!catalog) return;
    const { measureBeats } = parseTimeSignature(state.timeSignature);

    const result = createBetweenEventTremoloCommand({
      noteIds: state.selectedNoteIds,
      strokes,
      instrumentId: state.activeInstrument,
      tracks: state.tracks,
      noteRouting: document.noteRouting,
      voiceRouting: document.voiceRouting ?? emptyVoiceRoutingState(),
      voiceDefinitions: catalog.voices,
      performanceMarks:
        document.performanceMarks ?? emptyPerformanceMarkState(),
      document,
      measureBeats,
    });
    if (!result.changed) return;

    get().pushHistory();
    set({
      selectedTremoloId: result.selectedTremoloId,
      selectedNoteIds: [...state.selectedNoteIds],
      orchestralDocument: {
        ...document,
        performanceMarks: result.performanceMarks,
      },
    });
    get().runValidation();
  },

  removeTremolo: () => {
    const layoutMode = getScoreEditorViewSnapshot().layoutMode;
    if (layoutMode === "full") {
      applyFullScoreRemoveTremoloViaStore(fullScoreEditHooks(get, set));
      return;
    }
    const state = get();
    const document = state.orchestralDocument;
    if (!document) return;
    if (getScoreEditorViewSnapshot().layoutMode !== "part") return;

    const performanceMarks =
      document.performanceMarks ?? emptyPerformanceMarkState();
    if (state.selectedTremoloId) {
      const mark = performanceMarks.tremolos[String(state.selectedTremoloId)];
      if (!mark) return;
      const result =
        mark.mark === "singleTremolo"
          ? removeSingleEventTremoloCommand({
              tremoloId: state.selectedTremoloId,
              performanceMarks,
            })
          : removeBetweenEventTremoloCommand({
              tremoloId: state.selectedTremoloId,
              performanceMarks,
            });
      if (!result.changed) return;
      get().pushHistory();
      set({
        selectedTremoloId: null,
        orchestralDocument: {
          ...document,
          performanceMarks: result.performanceMarks,
        },
      });
      get().runValidation();
      return;
    }
    if (state.selectedNoteIds.length === 0) return;
    const single = removeSingleEventTremoloCommand({
      noteIds: state.selectedNoteIds,
      performanceMarks,
    });
    const between = removeBetweenEventTremoloCommand({
      noteIds: state.selectedNoteIds,
      performanceMarks: single.changed ? single.performanceMarks : performanceMarks,
    });
    if (!single.changed && !between.changed) return;
    get().pushHistory();
    set({
      selectedTremoloId: null,
      orchestralDocument: {
        ...document,
        performanceMarks: between.changed
          ? between.performanceMarks
          : single.performanceMarks,
      },
    });
    get().runValidation();
  },

  setTremoloStrokes: (strokes) => {
    const layoutMode = getScoreEditorViewSnapshot().layoutMode;
    if (layoutMode === "full") {
      setFullScoreTremoloStrokesViaStore(
        fullScoreEditHooks(get, set),
        strokes
      );
      return;
    }
    const state = get();
    const document = state.orchestralDocument;
    if (!document) return;
    if (layoutMode !== "part") return;
    const performanceMarks =
      document.performanceMarks ?? emptyPerformanceMarkState();
    if (state.selectedTremoloId) {
      const mark = performanceMarks.tremolos[String(state.selectedTremoloId)];
      if (!mark) return;
      const result =
        mark.mark === "singleTremolo"
          ? setSingleEventTremoloStrokesCommand({
              tremoloId: state.selectedTremoloId,
              strokes,
              performanceMarks,
            })
          : setBetweenEventTremoloStrokesCommand({
              tremoloId: state.selectedTremoloId,
              strokes,
              performanceMarks,
            });
      if (!result.changed) return;
      get().pushHistory();
      set({
        selectedTremoloId: result.selectedTremoloId,
        orchestralDocument: {
          ...document,
          performanceMarks: result.performanceMarks,
        },
      });
      get().runValidation();
      return;
    }
    if (state.selectedNoteIds.length === 0) return;
    const single = setSingleEventTremoloStrokesCommand({
      noteIds: state.selectedNoteIds,
      strokes,
      performanceMarks,
    });
    const between = setBetweenEventTremoloStrokesCommand({
      noteIds: state.selectedNoteIds,
      strokes,
      performanceMarks: single.changed
        ? single.performanceMarks
        : performanceMarks,
    });
    if (!single.changed && !between.changed) return;
    get().pushHistory();
    set({
      selectedTremoloId:
        between.selectedTremoloId ?? single.selectedTremoloId ?? null,
      orchestralDocument: {
        ...document,
        performanceMarks: between.changed
          ? between.performanceMarks
          : single.performanceMarks,
      },
    });
    get().runValidation();
  },

  setSelectedTremoloId: (id) => set({ selectedTremoloId: id }),

  addArpeggio: (style) => {
    const layoutMode = getScoreEditorViewSnapshot().layoutMode;
    if (layoutMode === "full") {
      applyFullScoreAddArpeggioViaStore(fullScoreEditHooks(get, set), style);
      return;
    }
    const state = get();
    const document = state.orchestralDocument;
    if (!document) return;
    const availability = resolveArpeggioCommands({
      layoutMode: getScoreEditorViewSnapshot().layoutMode,
      selectedNoteIds: state.selectedNoteIds,
      selectedArpeggioId: state.selectedArpeggioId,
      scoreEditorFocused: true,
      orchestralDocument: document,
      activeInstrument: state.activeInstrument,
    });
    if (
      (style === "normal" && !availability.addNormal.enabled) ||
      (style === "straight" && !availability.addStraight.enabled)
    ) {
      return;
    }
    const catalog = resolvePartVoiceCatalog({
      instrumentId: state.activeInstrument,
      orchestralDocument: document,
    });
    if (!catalog) return;
    const { measureBeats } = parseTimeSignature(state.timeSignature);
    const result = addArpeggioMarkCommand({
      noteIds: state.selectedNoteIds,
      style,
      instrumentId: state.activeInstrument,
      tracks: state.tracks,
      noteRouting: document.noteRouting,
      voiceRouting: document.voiceRouting ?? emptyVoiceRoutingState(),
      voiceDefinitions: catalog.voices,
      performanceMarks:
        document.performanceMarks ?? emptyPerformanceMarkState(),
      document,
      measureBeats,
    });
    if (!result.changed) return;
    get().pushHistory();
    set({
      selectedArpeggioId: result.selectedArpeggioId,
      selectedNoteIds: [...state.selectedNoteIds],
      orchestralDocument: {
        ...document,
        performanceMarks: result.performanceMarks,
      },
    });
    get().runValidation();
  },

  removeArpeggio: () => {
    const layoutMode = getScoreEditorViewSnapshot().layoutMode;
    if (layoutMode === "full") {
      applyFullScoreRemoveArpeggioViaStore(fullScoreEditHooks(get, set));
      return;
    }
    const state = get();
    const document = state.orchestralDocument;
    if (!document) return;
    if (layoutMode !== "part") return;
    const performanceMarks =
      document.performanceMarks ?? emptyPerformanceMarkState();
    if (state.selectedArpeggioId) {
      const result = removeArpeggioMarkCommand({
        arpeggioId: state.selectedArpeggioId,
        performanceMarks,
      });
      if (!result.changed) return;
      get().pushHistory();
      set({
        selectedArpeggioId: null,
        orchestralDocument: {
          ...document,
          performanceMarks: result.performanceMarks,
        },
      });
      get().runValidation();
      return;
    }
    if (state.selectedNoteIds.length === 0) return;
    const result = removeArpeggioMarkCommand({
      noteIds: state.selectedNoteIds,
      performanceMarks,
    });
    if (!result.changed) return;
    get().pushHistory();
    set({
      selectedArpeggioId: null,
      orchestralDocument: {
        ...document,
        performanceMarks: result.performanceMarks,
      },
    });
    get().runValidation();
  },

  setArpeggioDirection: (direction) => {
    const layoutMode = getScoreEditorViewSnapshot().layoutMode;
    if (layoutMode === "full") {
      setFullScoreArpeggioDirectionViaStore(
        fullScoreEditHooks(get, set),
        direction
      );
      return;
    }
    const state = get();
    const document = state.orchestralDocument;
    if (!document) return;
    if (layoutMode !== "part") return;
    const performanceMarks =
      document.performanceMarks ?? emptyPerformanceMarkState();
    const result = setArpeggioDirectionCommand({
      direction,
      performanceMarks,
      arpeggioId: state.selectedArpeggioId,
      noteIds: state.selectedNoteIds,
    });
    if (!result.changed) return;
    get().pushHistory();
    set({
      selectedArpeggioId: result.selectedArpeggioId,
      orchestralDocument: {
        ...document,
        performanceMarks: result.performanceMarks,
      },
    });
    get().runValidation();
  },

  setArpeggioStyle: (style) => {
    const layoutMode = getScoreEditorViewSnapshot().layoutMode;
    if (layoutMode === "full") {
      setFullScoreArpeggioStyleViaStore(fullScoreEditHooks(get, set), style);
      return;
    }
    const state = get();
    const document = state.orchestralDocument;
    if (!document) return;
    if (layoutMode !== "part") return;
    const performanceMarks =
      document.performanceMarks ?? emptyPerformanceMarkState();
    const result = setArpeggioStyleCommand({
      style,
      performanceMarks,
      arpeggioId: state.selectedArpeggioId,
      noteIds: state.selectedNoteIds,
    });
    if (!result.changed) return;
    get().pushHistory();
    set({
      selectedArpeggioId: result.selectedArpeggioId,
      orchestralDocument: {
        ...document,
        performanceMarks: result.performanceMarks,
      },
    });
    get().runValidation();
  },

  setArpeggioSpansStaves: (spansStaves) => {
    const layoutMode = getScoreEditorViewSnapshot().layoutMode;
    if (layoutMode === "full") {
      setFullScoreArpeggioSpansStavesViaStore(
        fullScoreEditHooks(get, set),
        spansStaves
      );
      return;
    }
    const state = get();
    const document = state.orchestralDocument;
    if (!document) return;
    if (layoutMode !== "part") return;
    const performanceMarks =
      document.performanceMarks ?? emptyPerformanceMarkState();
    const result = setArpeggioSpansStavesCommand({
      spansStaves,
      performanceMarks,
      arpeggioId: state.selectedArpeggioId,
      noteIds: state.selectedNoteIds,
      document,
      tracks: state.tracks,
      noteRouting: document.noteRouting,
      instrumentId: state.activeInstrument,
    });
    if (!result.changed) return;
    get().pushHistory();
    set({
      selectedArpeggioId: result.selectedArpeggioId,
      orchestralDocument: {
        ...document,
        performanceMarks: result.performanceMarks,
      },
    });
    get().runValidation();
  },

  setSelectedArpeggioId: (id) => set({ selectedArpeggioId: id }),

  createGlissando: (kind) => {
    const layoutMode = getScoreEditorViewSnapshot().layoutMode;
    if (layoutMode === "full") {
      applyFullScoreCreateGlissandoViaStore(
        fullScoreEditHooks(get, set),
        kind
      );
      return;
    }
    const state = get();
    const document = state.orchestralDocument;
    if (!document) return;
    const availability = resolveGlissandoCommands({
      layoutMode: getScoreEditorViewSnapshot().layoutMode,
      selectedNoteIds: state.selectedNoteIds,
      selectedGlissandoId: state.selectedGlissandoId,
      scoreEditorFocused: true,
      orchestralDocument: document,
      activeInstrument: state.activeInstrument,
    });
    if (
      (kind === "glissando" && !availability.addGlissando.enabled) ||
      (kind === "portamento" && !availability.addPortamento.enabled)
    ) {
      return;
    }
    const catalog = resolvePartVoiceCatalog({
      instrumentId: state.activeInstrument,
      orchestralDocument: document,
    });
    if (!catalog) return;
    const result = createGlissandoRelationCommand({
      noteIds: state.selectedNoteIds,
      kind,
      instrumentId: state.activeInstrument,
      tracks: state.tracks,
      noteRouting: document.noteRouting,
      voiceRouting: document.voiceRouting ?? emptyVoiceRoutingState(),
      voiceDefinitions: catalog.voices,
      performanceMarks:
        document.performanceMarks ?? emptyPerformanceMarkState(),
      document,
    });
    if (!result.changed) return;
    get().pushHistory();
    set({
      selectedGlissandoId: result.selectedGlissandoId,
      selectedNoteIds: [...state.selectedNoteIds],
      orchestralDocument: {
        ...document,
        performanceMarks: result.performanceMarks,
      },
    });
    get().runValidation();
  },

  removeGlissando: () => {
    const layoutMode = getScoreEditorViewSnapshot().layoutMode;
    if (layoutMode === "full") {
      applyFullScoreRemoveGlissandoViaStore(fullScoreEditHooks(get, set));
      return;
    }
    const state = get();
    const document = state.orchestralDocument;
    if (!document) return;
    if (layoutMode !== "part") return;
    const performanceMarks =
      document.performanceMarks ?? emptyPerformanceMarkState();
    if (state.selectedGlissandoId) {
      const result = removeGlissandoRelationCommand({
        glissandoId: state.selectedGlissandoId,
        performanceMarks,
      });
      if (!result.changed) return;
      get().pushHistory();
      set({
        selectedGlissandoId: null,
        orchestralDocument: {
          ...document,
          performanceMarks: result.performanceMarks,
        },
      });
      get().runValidation();
      return;
    }
    if (state.selectedNoteIds.length === 0) return;
    const result = removeGlissandoRelationCommand({
      noteIds: state.selectedNoteIds,
      performanceMarks,
    });
    if (!result.changed) return;
    get().pushHistory();
    set({
      selectedGlissandoId: null,
      orchestralDocument: {
        ...document,
        performanceMarks: result.performanceMarks,
      },
    });
    get().runValidation();
  },

  setGlissandoKind: (kind) => {
    const layoutMode = getScoreEditorViewSnapshot().layoutMode;
    if (layoutMode === "full") {
      setFullScoreGlissandoKindViaStore(fullScoreEditHooks(get, set), kind);
      return;
    }
    const state = get();
    const document = state.orchestralDocument;
    if (!document) return;
    if (layoutMode !== "part") return;
    const performanceMarks =
      document.performanceMarks ?? emptyPerformanceMarkState();
    const result = setGlissandoKindCommand({
      kind,
      performanceMarks,
      glissandoId: state.selectedGlissandoId,
      noteIds: state.selectedNoteIds,
    });
    if (!result.changed) return;
    get().pushHistory();
    set({
      selectedGlissandoId: result.selectedGlissandoId,
      orchestralDocument: {
        ...document,
        performanceMarks: result.performanceMarks,
      },
    });
    get().runValidation();
  },

  setGlissandoLineStyle: (lineStyle) => {
    const layoutMode = getScoreEditorViewSnapshot().layoutMode;
    if (layoutMode === "full") {
      setFullScoreGlissandoLineStyleViaStore(
        fullScoreEditHooks(get, set),
        lineStyle
      );
      return;
    }
    const state = get();
    const document = state.orchestralDocument;
    if (!document) return;
    if (layoutMode !== "part") return;
    const performanceMarks =
      document.performanceMarks ?? emptyPerformanceMarkState();
    const result = setGlissandoLineStyleCommand({
      lineStyle,
      performanceMarks,
      glissandoId: state.selectedGlissandoId,
      noteIds: state.selectedNoteIds,
    });
    if (!result.changed) return;
    get().pushHistory();
    set({
      selectedGlissandoId: result.selectedGlissandoId,
      orchestralDocument: {
        ...document,
        performanceMarks: result.performanceMarks,
      },
    });
    get().runValidation();
  },

  setGlissandoText: (text) => {
    const layoutMode = getScoreEditorViewSnapshot().layoutMode;
    if (layoutMode === "full") {
      setFullScoreGlissandoTextViaStore(fullScoreEditHooks(get, set), text);
      return;
    }
    const state = get();
    const document = state.orchestralDocument;
    if (!document) return;
    if (layoutMode !== "part") return;
    const performanceMarks =
      document.performanceMarks ?? emptyPerformanceMarkState();
    const result = setGlissandoTextCommand({
      text,
      performanceMarks,
      glissandoId: state.selectedGlissandoId,
      noteIds: state.selectedNoteIds,
    });
    if (!result.changed) return;
    get().pushHistory();
    set({
      selectedGlissandoId: result.selectedGlissandoId,
      orchestralDocument: {
        ...document,
        performanceMarks: result.performanceMarks,
      },
    });
    get().runValidation();
  },

  setSelectedGlissandoId: (id) => set({ selectedGlissandoId: id }),

  addExpressionText: (category, text) => {
    const layoutMode = getScoreEditorViewSnapshot().layoutMode;
    if (layoutMode === "full") {
      applyFullScoreAddExpressionTextViaStore(
        fullScoreEditHooks(get, set),
        category,
        text
      );
      return;
    }
    const state = get();
    const document = state.orchestralDocument;
    if (!document) return;
    const caret = {
      instrumentId: state.inputCaret.instrumentId ?? state.activeInstrument,
      staffId: state.inputCaret.staffId,
      measureIndex: state.inputCaret.measure,
      beatInMeasure: state.inputCaret.beatInMeasure,
    };
    const availability = resolveExpressionTextCommands({
      layoutMode: getScoreEditorViewSnapshot().layoutMode,
      caret,
      selectedExpressionTextId: state.selectedExpressionTextId,
      scoreEditorFocused: true,
      orchestralDocument: document,
    });
    if (!availability.add[category]?.enabled) return;

    const result = addExpressionTextCommand({
      category,
      text,
      caret,
      expressiveMarks: document.expressiveMarks ?? emptyExpressiveMarkState(),
      document,
    });
    if (!result.changed) return;

    get().pushHistory();
    set({
      selectedExpressionTextId: result.selectedExpressionTextId,
      orchestralDocument: {
        ...document,
        expressiveMarks: result.expressiveMarks,
      },
    });
    get().runValidation();
  },

  updateExpressionText: (text) => {
    const layoutMode = getScoreEditorViewSnapshot().layoutMode;
    if (layoutMode === "full") {
      applyFullScoreUpdateExpressionTextViaStore(
        fullScoreEditHooks(get, set),
        text
      );
      return;
    }
    const state = get();
    const document = state.orchestralDocument;
    if (!document || !state.selectedExpressionTextId) return;
    if (layoutMode !== "part") return;

    const result = updateExpressionTextCommand({
      expressionTextId: state.selectedExpressionTextId,
      text,
      expressiveMarks: document.expressiveMarks ?? emptyExpressiveMarkState(),
    });
    if (!result.changed) return;

    get().pushHistory();
    set({
      selectedExpressionTextId: result.selectedExpressionTextId,
      orchestralDocument: {
        ...document,
        expressiveMarks: result.expressiveMarks,
      },
    });
    get().runValidation();
  },

  removeExpressionText: () => {
    const layoutMode = getScoreEditorViewSnapshot().layoutMode;
    if (layoutMode === "full") {
      applyFullScoreRemoveExpressionTextViaStore(
        fullScoreEditHooks(get, set)
      );
      return;
    }
    const state = get();
    const document = state.orchestralDocument;
    if (!document) return;
    const caret = {
      instrumentId: state.inputCaret.instrumentId ?? state.activeInstrument,
      staffId: state.inputCaret.staffId,
      measureIndex: state.inputCaret.measure,
      beatInMeasure: state.inputCaret.beatInMeasure,
    };
    const availability = resolveExpressionTextCommands({
      layoutMode: getScoreEditorViewSnapshot().layoutMode,
      caret,
      selectedExpressionTextId: state.selectedExpressionTextId,
      scoreEditorFocused: true,
      orchestralDocument: document,
    });
    if (!availability.remove.enabled) return;

    const result = removeExpressionTextCommand({
      expressionTextId: state.selectedExpressionTextId,
      caret,
      expressiveMarks: document.expressiveMarks ?? emptyExpressiveMarkState(),
      document,
    });
    if (!result.changed) return;

    get().pushHistory();
    set({
      selectedExpressionTextId: null,
      orchestralDocument: {
        ...document,
        expressiveMarks: result.expressiveMarks,
      },
    });
    get().runValidation();
  },

  setExpressionTextPlacement: (placement) => {
    const layoutMode = getScoreEditorViewSnapshot().layoutMode;
    if (layoutMode === "full") {
      setFullScoreExpressionTextPlacementViaStore(
        fullScoreEditHooks(get, set),
        placement
      );
      return;
    }
    const state = get();
    const document = state.orchestralDocument;
    if (!document) return;
    const caret = {
      instrumentId: state.inputCaret.instrumentId ?? state.activeInstrument,
      staffId: state.inputCaret.staffId,
      measureIndex: state.inputCaret.measure,
      beatInMeasure: state.inputCaret.beatInMeasure,
    };
    const availability = resolveExpressionTextCommands({
      layoutMode: getScoreEditorViewSnapshot().layoutMode,
      caret,
      selectedExpressionTextId: state.selectedExpressionTextId,
      scoreEditorFocused: true,
      orchestralDocument: document,
    });
    if (!availability.placement[placement]?.enabled) return;

    const result = setExpressionTextPlacementCommand({
      expressionTextId: state.selectedExpressionTextId,
      caret,
      expressiveMarks: document.expressiveMarks ?? emptyExpressiveMarkState(),
      document,
      placement,
    });
    if (!result.changed) return;

    get().pushHistory();
    set({
      selectedExpressionTextId: result.selectedExpressionTextId,
      orchestralDocument: {
        ...document,
        expressiveMarks: result.expressiveMarks,
      },
    });
    get().runValidation();
  },

  setExpressionTextStyle: (style) => {
    const layoutMode = getScoreEditorViewSnapshot().layoutMode;
    if (layoutMode === "full") {
      setFullScoreExpressionTextStyleViaStore(
        fullScoreEditHooks(get, set),
        style
      );
      return;
    }
    const state = get();
    const document = state.orchestralDocument;
    if (!document) return;
    const caret = {
      instrumentId: state.inputCaret.instrumentId ?? state.activeInstrument,
      staffId: state.inputCaret.staffId,
      measureIndex: state.inputCaret.measure,
      beatInMeasure: state.inputCaret.beatInMeasure,
    };
    const availability = resolveExpressionTextCommands({
      layoutMode: getScoreEditorViewSnapshot().layoutMode,
      caret,
      selectedExpressionTextId: state.selectedExpressionTextId,
      scoreEditorFocused: true,
      orchestralDocument: document,
    });
    if (!availability.style[style]?.enabled) return;

    const result = setExpressionTextStyleCommand({
      expressionTextId: state.selectedExpressionTextId,
      caret,
      expressiveMarks: document.expressiveMarks ?? emptyExpressiveMarkState(),
      document,
      textStyle: style,
    });
    if (!result.changed) return;

    get().pushHistory();
    set({
      selectedExpressionTextId: result.selectedExpressionTextId,
      orchestralDocument: {
        ...document,
        expressiveMarks: result.expressiveMarks,
      },
    });
    get().runValidation();
  },

  setExpressionTextCategory: (category) => {
    const layoutMode = getScoreEditorViewSnapshot().layoutMode;
    if (layoutMode === "full") {
      setFullScoreExpressionTextCategoryViaStore(
        fullScoreEditHooks(get, set),
        category
      );
    }
  },

  setSelectedExpressionTextId: (id) => set({ selectedExpressionTextId: id }),

  applyTupletCommand: (kind, ratio) => {
    const state = get();
    const layoutMode = getScoreEditorViewSnapshot().layoutMode;
    if (layoutMode === "full") {
      applyFullScoreTupletCommandViaStore(
        fullScoreEditHooks(get, set),
        kind,
        ratio
      );
      return;
    }
    const availability = resolveTupletCommands({
      layoutMode,
      activeInstrument: state.activeInstrument,
      selectedNoteIds: state.selectedNoteIds,
      scoreEditorFocused: true,
      orchestralDocument: state.orchestralDocument,
    });
    const command =
      kind === "createTriplet"
        ? availability.createTriplet
        : kind === "createRatio"
          ? availability.createRatio
          : availability.remove;
    if (!command.enabled) return;

    const document = state.orchestralDocument;
    if (!document) return;

    const tuplets = document.tuplets ?? emptyTupletGroupState();
    const { measureBeats } = parseTimeSignature(state.timeSignature);

    if (kind === "remove") {
      const result = removeTupletGroupsForNotes({
        noteIds: state.selectedNoteIds,
        tuplets,
      });
      if (!result.changed) return;
      get().pushHistory();
      set({
        selectedNoteIds: [...state.selectedNoteIds],
        orchestralDocument: {
          ...document,
          tuplets: result.tuplets,
        },
      });
      get().runValidation();
      return;
    }

    const catalog = resolvePartVoiceCatalog({
      instrumentId: state.activeInstrument,
      orchestralDocument: document,
    });
    if (!catalog) return;

    const baseInput = {
      noteIds: state.selectedNoteIds,
      instrumentId: state.activeInstrument,
      tracks: state.tracks,
      noteRouting: document.noteRouting,
      voiceRouting: document.voiceRouting ?? emptyVoiceRoutingState(),
      voiceDefinitions: catalog.voices,
      tuplets,
      document,
      measureBeats,
    };

    const result =
      kind === "createTriplet"
        ? createTripletGroup(baseInput)
        : createTupletGroup({
            ...baseInput,
            ratio: ratio ?? { actualNotes: 3, normalNotes: 2 },
          });
    if (!result.changed) return;

    get().pushHistory();
    set({
      selectedNoteIds: [...state.selectedNoteIds],
      orchestralDocument: {
        ...document,
        tuplets: result.tuplets,
      },
    });
    get().runValidation();
  },

  setSelectedTupletBracket: (bracket) => {
    const state = get();
    const document = state.orchestralDocument;
    if (!document) return;
    const layoutMode = getScoreEditorViewSnapshot().layoutMode;
    if (layoutMode === "full") {
      setFullScoreTupletBracketViaStore(fullScoreEditHooks(get, set), bracket);
      return;
    }
    if (layoutMode !== "part") return;

    const selectedRelation = state.selectedNotationRelation;
    if (selectedRelation?.relationType === "tuplet") {
      const result = setTupletBracketById(
        document.tuplets ?? emptyTupletGroupState(),
        selectedRelation.relationId,
        bracket
      );
      if (!result.changed) return;
      get().pushHistory();
      set({
        selectedNotationRelation: selectedRelation,
        orchestralDocument: { ...document, tuplets: result.state },
      });
      get().runValidation();
      return;
    }

    const availability = resolveTupletCommands({
      layoutMode: getScoreEditorViewSnapshot().layoutMode,
      activeInstrument: state.activeInstrument,
      selectedNoteIds: state.selectedNoteIds,
      scoreEditorFocused: true,
      orchestralDocument: state.orchestralDocument,
    });
    if (!availability.bracket[bracket].enabled) return;

    const result = setTupletBracketForNotes({
      noteIds: state.selectedNoteIds,
      tuplets: document.tuplets ?? emptyTupletGroupState(),
      bracket,
    });
    if (!result.changed) return;

    get().pushHistory();
    set({
      selectedNoteIds: [...state.selectedNoteIds],
      orchestralDocument: {
        ...document,
        tuplets: result.tuplets,
      },
    });
    get().runValidation();
  },

  setSelectedTupletNumberDisplay: (numberDisplay) => {
    const state = get();
    const document = state.orchestralDocument;
    if (!document) return;
    const layoutMode = getScoreEditorViewSnapshot().layoutMode;
    if (layoutMode === "full") {
      setFullScoreTupletNumberDisplayViaStore(
        fullScoreEditHooks(get, set),
        numberDisplay
      );
      return;
    }
    if (layoutMode !== "part") return;

    const selectedRelation = state.selectedNotationRelation;
    if (selectedRelation?.relationType === "tuplet") {
      const result = setTupletNumberDisplayById(
        document.tuplets ?? emptyTupletGroupState(),
        selectedRelation.relationId,
        numberDisplay
      );
      if (!result.changed) return;
      get().pushHistory();
      set({
        selectedNotationRelation: selectedRelation,
        orchestralDocument: { ...document, tuplets: result.state },
      });
      get().runValidation();
      return;
    }

    const availability = resolveTupletCommands({
      layoutMode: getScoreEditorViewSnapshot().layoutMode,
      activeInstrument: state.activeInstrument,
      selectedNoteIds: state.selectedNoteIds,
      scoreEditorFocused: true,
      orchestralDocument: state.orchestralDocument,
    });
    if (!availability.numberDisplay[numberDisplay].enabled) return;

    const result = setTupletNumberDisplayForNotes({
      noteIds: state.selectedNoteIds,
      tuplets: document.tuplets ?? emptyTupletGroupState(),
      numberDisplay,
    });
    if (!result.changed) return;

    get().pushHistory();
    set({
      selectedNoteIds: [...state.selectedNoteIds],
      orchestralDocument: {
        ...document,
        tuplets: result.tuplets,
      },
    });
    get().runValidation();
  },

  repairActiveTrackNotation: () => {
    const { activeTrack, activeInstrument, tracks, timeSignature, orchestralDocument } = get();
    const { measureBeats } = parseTimeSignature(timeSignature);
    const notes = tracks[activeTrack];
    if (notes.filter((n) => n.velocity > 0).length === 0) return;
    if (!trackNeedsNotationRepair(notes, measureBeats)) return;

    const partLayout = resolveLegacyPartStaffLayout({
      activeInstrument,
      orchestralDocument,
    });
    const activePartNotes = notes.filter((note) => note.instrument === activeInstrument);
    const repairedPart = partLayout.isPaired
      ? repairSequentialGrandStaff(activePartNotes, measureBeats)
      : repairSequentialSingleStaff(notes, measureBeats, activeInstrument);
    const repairedById = new Map(repairedPart.map((note) => [note.id, note]));
    const repaired = notes.map((note) => repairedById.get(note.id) ?? note);
    if (notesEqualForNotation(notes, repaired)) return;

    set((state) => ({
      tracks: {
        ...state.tracks,
        [activeTrack]: repaired,
      },
    }));
    get().runValidation();
  },

  setTracks: (tracks) => {
    const { timeSignature } = get();
    const { measureBeats } = parseTimeSignature(timeSignature);
    set({ tracks: repairTracksNotation(tracks, measureBeats) });
    get().runValidation();
  },

  addNote: (track, note) => {
    set((state) => ({
      tracks: {
        ...state.tracks,
        [track]: [...state.tracks[track], createNote({ ...note, track })],
      },
    }));
    get().runValidation();
  },

  updateDensity: (density) =>
    set((state) => ({
      globalSettings: { ...state.globalSettings, density },
    })),

  nextWorkflowStep: () => {
    const next = advanceWorkflowStep(get().step);
    if (next) get().setStep(next);
  },

  setGlobalSettings: (settings) =>
    set((state) => {
      const next = { ...state.globalSettings, ...settings };
      const canonical = applyCanonicalGlobalsPatch(
        {
          scoreEvents: state.scoreEvents,
          globalSettings: next,
          orchestralDocument: state.orchestralDocument,
        },
        {
          tempo: settings.tempo,
          key: settings.key,
        }
      );
      return {
        globalSettings: {
          ...next,
          tempo: canonical.globalSettings.tempo,
          key: canonical.globalSettings.key,
        },
        scoreEvents: canonical.scoreEvents,
        timeSignature: canonical.timeSignature,
        tempoWord:
          settings.tempo !== undefined
            ? tempoWordFromBpm(canonical.globalSettings.tempo)
            : state.tempoWord,
        orchestralDocument: canonical.orchestralDocument,
      };
    }),

  setStep: (step) => {
    const state = get();
    const snapshot = evaluateWorkflow({
      tracks: state.tracks,
      aiPrompt: state.aiPrompt,
      leitmotif: state.leitmotif,
      measureChords: state.measureChords,
      activeStep: state.step,
      timeSignature: state.timeSignature,
    });
    if (canNavigateToStep(snapshot, step)) {
      set({ step });
    }
  },

  updateNote: (track, noteId, updates) => {
    set((state) => ({
      tracks: {
        ...state.tracks,
        [track]: state.tracks[track].map((n) =>
          n.id === noteId ? { ...n, ...updates } : n
        ),
      },
    }));
    get().runValidation();
  },

  repitchNote: (track, noteId, nextPitch) => {
    const state = get();
    const note = state.tracks[track].find((entry) => entry.id === noteId);
    if (!note) return;
    if (note.pitch === nextPitch) return;
    const routing =
      state.orchestralDocument?.noteRouting ?? emptyNoteRoutingState();
    const beforeAssignment = routing.assignments[noteId];
    const { notePatch, noteRouting } = noteUpdatesForPartRepitch({
      note,
      nextPitch,
      noteRouting: routing,
    });
    get().pushHistory();
    // Pitch only — noteRouting and staffClef stay untouched.
    get().updateNote(track, noteId, notePatch);
    verifyExplicitRoutingPreserved({
      before: beforeAssignment,
      after: noteRouting.assignments[noteId] ?? beforeAssignment,
      noteId,
    });
  },

  removeNote: (track, noteId) => {
    set((state) => {
      const nextRouting = state.orchestralDocument
        ? pruneNoteRoutingAssignments(state.orchestralDocument.noteRouting, [
            noteId,
          ])
        : null;
      const nextVoiceRouting = state.orchestralDocument
        ? pruneVoiceRoutingAssignments(
            state.orchestralDocument.voiceRouting ?? emptyVoiceRoutingState(),
            [noteId]
          )
        : null;
      const nextPlacements = state.orchestralDocument
        ? pruneCrossStaffPlacements(
            state.orchestralDocument.crossStaffPlacements ??
              emptyCrossStaffPlacementState(),
            [noteId]
          )
        : null;
      const nextBeams = state.orchestralDocument
        ? pruneCrossStaffBeams(
            state.orchestralDocument.crossStaffBeams ??
              emptyCrossStaffBeamState(),
            [noteId]
          )
        : null;
      const nextTies = state.orchestralDocument
        ? pruneTieRelations(
            state.orchestralDocument.ties ?? emptyTieRelationState(),
            [noteId]
          )
        : null;
      const nextSlurs = state.orchestralDocument
        ? pruneSlurRelations(
            state.orchestralDocument.slurs ?? emptySlurRelationState(),
            [noteId]
          )
        : null;
      const nextTuplets = state.orchestralDocument
        ? pruneTupletGroups(
            state.orchestralDocument.tuplets ?? emptyTupletGroupState(),
            [noteId]
          )
        : null;
      const nextBeamOverrides = state.orchestralDocument
        ? pruneBeamOverrides(
            state.orchestralDocument.beamOverrides ?? emptyBeamOverrideState(),
            [noteId]
          )
        : null;
      const nextExpressiveMarks = state.orchestralDocument
        ? pruneExpressiveMarksForNotes(
            state.orchestralDocument.expressiveMarks ??
              emptyExpressiveMarkState(),
            [noteId]
          )
        : null;
      const nextTracks = {
        ...state.tracks,
        [track]: state.tracks[track].filter((n) => n.id !== noteId),
      };
      const nextPerformanceMarks = state.orchestralDocument
        ? normalizeGlissandosAfterNoteDeletion(
            normalizeArpeggioMarksAfterNoteDeletion(
              normalizeTremolosAfterNoteDeletion(
                state.orchestralDocument.performanceMarks ??
                  emptyPerformanceMarkState(),
                [noteId]
              ),
              [noteId],
              nextTracks,
              nextRouting ?? undefined,
              state.orchestralDocument
            ),
            [noteId]
          )
        : null;
      return {
        tracks: nextTracks,
        selectedNoteIds: state.selectedNoteIds.filter((id) => id !== noteId),
        orchestralDocument:
          state.orchestralDocument && nextRouting
            ? {
                ...state.orchestralDocument,
                noteRouting: nextRouting,
                voiceRouting: nextVoiceRouting ?? emptyVoiceRoutingState(),
                crossStaffPlacements:
                  nextPlacements ?? emptyCrossStaffPlacementState(),
                crossStaffBeams: nextBeams ?? emptyCrossStaffBeamState(),
                ties: nextTies ?? emptyTieRelationState(),
                slurs: nextSlurs ?? emptySlurRelationState(),
                tuplets: nextTuplets ?? emptyTupletGroupState(),
                beamOverrides: nextBeamOverrides ?? emptyBeamOverrideState(),
                expressiveMarks:
                  nextExpressiveMarks ?? emptyExpressiveMarkState(),
                performanceMarks:
                  nextPerformanceMarks ?? emptyPerformanceMarkState(),
              }
            : state.orchestralDocument,
      };
    });
    get().runValidation();
  },

  deleteNote: (track, noteId) => get().removeNote(track, noteId),

  getAllNotes: () => {
    const { tracks } = get();
    return (Object.keys(tracks) as TrackFamily[]).flatMap((family) =>
      tracks[family].map((n) => ({ ...n, track: n.track ?? family }))
    );
  },

  setActiveTrack: (track) => {
    const { activeInstrumentsByFamily } = get();
    const instrument =
      activeInstrumentsByFamily[track] ?? getDefaultInstrumentForFamily(track);
    set({
      activeTrack: track,
      activeInstrument: instrument,
    });
  },

  setActiveInstrument: (instrumentId) =>
    set((state) => {
      const canonicalId = resolveCanonicalInstrumentId(instrumentId);
      const inst = getOrchestraInstrument(canonicalId);
      const family = inst?.storageFamily ?? inst?.family ?? state.activeTrack;
      const layout = resolveLegacyPartStaffLayout({
        activeInstrument: canonicalId,
        orchestralDocument: state.orchestralDocument,
      });
      const primary = layout.staves[0];
      const staffIndex = primary?.staffIndex ?? 0;
      const staffId = state.orchestralDocument
        ? findStaffForLegacyInstrument(
            state.orchestralDocument,
            canonicalId,
            staffIndex
          )
        : undefined;
      return {
        activeInstrument: canonicalId,
        activeTrack: family,
        activeInstrumentsByFamily: {
          ...state.activeInstrumentsByFamily,
          [family]: canonicalId,
        },
        selectedNoteIds: [],
        selectedNotationRelation: null,
        selectedExpressiveMark: null,
        selectedPerformanceMark: null,
        selectedDynamicMarkId: null,
        selectedHairpinId: null,
        hairpinRangeStart: null,
        selectedExpressionTextId: null,
        selectedPedalId: null,
        pedalRangeStart: null,
        selectedOttavaId: null,
        ottavaRangeStart: null,
        selectedTremoloId: null,
        selectedArpeggioId: null,
        selectedGlissandoId: null,
        inputCaret: {
          measure: 0,
          beatInMeasure: 0,
          clef: (primary?.clef ?? "treble") as typeof state.inputCaret.clef,
          pitch: pitchFromStaffLine(
            2,
            (primary?.clef ?? "treble") as typeof state.inputCaret.clef
          ),
          voice: 1,
          staffId,
          staffIndex,
          instrumentId: canonicalId,
        },
      };
    }),

  setProjectInstrumentVisible: (legacyOrTemplateId, visible) => {
    const state = get();
    if (!state.orchestralDocument) return;
    const canonicalId = resolveCanonicalInstrumentId(legacyOrTemplateId);
    const target = state.orchestralDocument.instruments.find(
      (instrument) =>
        instrument.legacyTrackId === canonicalId ||
        instrument.templateKey === canonicalId ||
        resolveCanonicalInstrumentId(instrument.legacyTrackId ?? "") ===
          canonicalId ||
        resolveCanonicalInstrumentId(instrument.templateKey) === canonicalId
    );
    if (!target) return;
    setFullScoreInstrumentVisibilityViaStore(topologyStoreHooks(get, set), {
      instrumentId: target.id,
      visible,
    });
  },

  setInstrumentInspectorOpen: (open) => set({ instrumentInspectorOpen: open }),
  setAiConductor: (on) => set({ aiConductor: on }),
  setPlaying: (playing) => set({ isPlaying: playing }),
  setPlaybackPosition: (pos) => set({ playbackPosition: pos }),
  setMixerLevel: (family, level) =>
    set((state) => ({
      mixerLevels: { ...state.mixerLevels, [family]: level },
    })),
  patchTrackChannel: (instrumentId, patch) =>
    set((state) => ({
      trackChannels: {
        ...state.trackChannels,
        [instrumentId]: {
          ...resolveTrackChannel(state.trackChannels, instrumentId),
          ...patch,
        },
      },
    })),
  getTrackChannel: (instrumentId) => resolveTrackChannel(get().trackChannels, instrumentId),
  setMixerModeOpen: (open) => set({ mixerModeOpen: open }),
  toggleMixerMode: () => set((state) => ({ mixerModeOpen: !state.mixerModeOpen })),
  setFormTimelineOpen: (open) => set({ formTimelineOpen: open }),
  toggleFormTimeline: () =>
    set((state) => ({ formTimelineOpen: !state.formTimelineOpen })),
  setExplorerRailOpen: (open) => set({ explorerRailOpen: open }),
  toggleExplorerRail: () =>
    set((state) => ({ explorerRailOpen: !state.explorerRailOpen })),
  setSelectedNoteIds: (ids) =>
    set({
      selectedNoteIds: ids,
      selectedNotationRelation:
        ids.length > 0 ? null : get().selectedNotationRelation,
      selectedExpressiveMark:
        ids.length > 0 ? null : get().selectedExpressiveMark,
      selectedPerformanceMark:
        ids.length > 0 ? null : get().selectedPerformanceMark,
      selectedDynamicMarkId: ids.length > 0 ? null : get().selectedDynamicMarkId,
      selectedHairpinId: ids.length > 0 ? null : get().selectedHairpinId,
      selectedExpressionTextId:
        ids.length > 0 ? null : get().selectedExpressionTextId,
      selectedPedalId: ids.length > 0 ? null : get().selectedPedalId,
      selectedOttavaId: ids.length > 0 ? null : get().selectedOttavaId,
      selectedTremoloId: ids.length > 0 ? null : get().selectedTremoloId,
      selectedArpeggioId: ids.length > 0 ? null : get().selectedArpeggioId,
      selectedGlissandoId: ids.length > 0 ? null : get().selectedGlissandoId,
    }),
  setSelectedNotationRelation: (relation) =>
    set({
      selectedNotationRelation: relation,
      selectedNoteIds: relation ? [] : get().selectedNoteIds,
      selectedExpressiveMark: relation ? null : get().selectedExpressiveMark,
      selectedPerformanceMark: relation ? null : get().selectedPerformanceMark,
      selectedDynamicMarkId: relation ? null : get().selectedDynamicMarkId,
      selectedHairpinId: relation ? null : get().selectedHairpinId,
      selectedExpressionTextId: relation
        ? null
        : get().selectedExpressionTextId,
      selectedPedalId: relation ? null : get().selectedPedalId,
      selectedOttavaId: relation ? null : get().selectedOttavaId,
      selectedTremoloId: relation ? null : get().selectedTremoloId,
      selectedArpeggioId: relation ? null : get().selectedArpeggioId,
      selectedGlissandoId: relation ? null : get().selectedGlissandoId,
    }),
  clearSelectedNotationRelation: () => set({ selectedNotationRelation: null }),
  setSelectedExpressiveMark: (mark) =>
    set({
      selectedExpressiveMark: mark,
      selectedPerformanceMark: mark ? null : get().selectedPerformanceMark,
      selectedNoteIds: mark ? [] : get().selectedNoteIds,
      selectedNotationRelation: mark ? null : get().selectedNotationRelation,
      selectedDynamicMarkId:
        mark?.markType === "dynamic" ? mark.markId : null,
      selectedHairpinId: mark?.markType === "hairpin" ? mark.markId : null,
      selectedExpressionTextId:
        mark?.markType === "expressionText" ? mark.markId : null,
      selectedPedalId: mark ? null : get().selectedPedalId,
      selectedOttavaId: mark ? null : get().selectedOttavaId,
      selectedTremoloId: mark ? null : get().selectedTremoloId,
      selectedArpeggioId: mark ? null : get().selectedArpeggioId,
      selectedGlissandoId: mark ? null : get().selectedGlissandoId,
    }),
  clearSelectedExpressiveMark: () =>
    set({
      selectedExpressiveMark: null,
      selectedDynamicMarkId: null,
      selectedHairpinId: null,
      selectedExpressionTextId: null,
    }),
  setSelectedPerformanceMark: (mark) =>
    set({
      selectedPerformanceMark: mark,
      selectedExpressiveMark: mark ? null : get().selectedExpressiveMark,
      selectedDynamicMarkId: mark ? null : get().selectedDynamicMarkId,
      selectedHairpinId: mark ? null : get().selectedHairpinId,
      selectedExpressionTextId: mark ? null : get().selectedExpressionTextId,
      selectedNoteIds: mark ? [] : get().selectedNoteIds,
      selectedNotationRelation: mark ? null : get().selectedNotationRelation,
      selectedPedalId: mark?.markType === "pedal" ? mark.markId : null,
      selectedOttavaId: mark?.markType === "ottava" ? mark.markId : null,
      selectedTremoloId: mark?.markType === "tremolo" ? mark.markId : null,
      selectedArpeggioId: mark?.markType === "arpeggio" ? mark.markId : null,
      selectedGlissandoId: mark?.markType === "glissando" ? mark.markId : null,
    }),
  clearSelectedPerformanceMark: () =>
    set({
      selectedPerformanceMark: null,
      selectedPedalId: null,
      selectedOttavaId: null,
      selectedTremoloId: null,
      selectedArpeggioId: null,
      selectedGlissandoId: null,
    }),
  deleteSelectedExpressiveMark: () => {
    const state = get();
    const selected = state.selectedExpressiveMark;
    if (!selected) return;
    const layoutMode = getScoreEditorViewSnapshot().layoutMode;
    if (layoutMode === "full") {
      if (
        selected.markType === "articulation" ||
        selected.markType === "dynamic"
      ) {
        deleteFullScoreSelectedExpressiveMarkViaStore(
          fullScoreEditHooks(get, set)
        );
        set({
          selectedExpressiveMark: null,
          selectedDynamicMarkId: null,
        });
        return;
      }
      if (
        selected.markType === "hairpin" ||
        selected.markType === "expressionText"
      ) {
        deleteFullScoreSelectedHairpinExpressionViaStore(
          fullScoreEditHooks(get, set)
        );
        set({
          selectedExpressiveMark: null,
          selectedHairpinId: null,
          selectedExpressionTextId: null,
        });
      }
      return;
    }
    if (layoutMode !== "part") return;
    const document = state.orchestralDocument;
    if (!document) return;
    const marks =
      document.expressiveMarks ?? emptyExpressiveMarkState();

    if (selected.markType === "articulation") {
      if (!marks.articulations[selected.markId]) return;
      const next = cloneExpressiveMarkState(marks);
      delete next.articulations[selected.markId];
      get().pushHistory();
      set({
        selectedExpressiveMark: null,
        selectedDynamicMarkId: null,
        selectedHairpinId: null,
        selectedExpressionTextId: null,
        orchestralDocument: { ...document, expressiveMarks: next },
      });
      get().runValidation();
      return;
    }
    if (selected.markType === "dynamic") {
      get().setSelectedDynamicMarkId(selected.markId);
      get().removeDynamicMark();
      set({ selectedExpressiveMark: null });
      return;
    }
    if (selected.markType === "hairpin") {
      get().setSelectedHairpinId(selected.markId);
      get().removeHairpin();
      set({ selectedExpressiveMark: null });
      return;
    }
    if (selected.markType === "expressionText") {
      get().setSelectedExpressionTextId(selected.markId);
      get().removeExpressionText();
      set({ selectedExpressiveMark: null });
    }
  },
  deleteSelectedPerformanceMark: () => {
    const state = get();
    const selected = state.selectedPerformanceMark;
    if (!selected) return;
    const layoutMode = getScoreEditorViewSnapshot().layoutMode;
    if (layoutMode === "full") {
      if (
        selected.markType === "pedal" ||
        selected.markType === "ottava" ||
        selected.markType === "tremolo"
      ) {
        deleteFullScoreSelectedPerformanceMarkViaStore(
          fullScoreEditHooks(get, set)
        );
        set({
          selectedPerformanceMark: null,
          selectedPedalId: null,
          selectedOttavaId: null,
          selectedTremoloId: null,
        });
      } else if (
        selected.markType === "arpeggio" ||
        selected.markType === "glissando"
      ) {
        deleteFullScoreSelectedArpeggioGlissandoViaStore(
          fullScoreEditHooks(get, set)
        );
        set({
          selectedPerformanceMark: null,
          selectedArpeggioId: null,
          selectedGlissandoId: null,
        });
      }
      return;
    }
    if (layoutMode !== "part") return;
    const document = state.orchestralDocument;
    if (!document) return;
    const marks =
      document.performanceMarks ?? emptyPerformanceMarkState();

    if (selected.markType === "pedal") {
      if (!marks.pedals[selected.markId]) return;
      const result = removePedalSpanCommand({
        pedalId: selected.markId,
        performanceMarks: marks,
      });
      if (!result.changed) return;
      get().pushHistory();
      set({
        selectedPerformanceMark: null,
        selectedPedalId: null,
        orchestralDocument: { ...document, performanceMarks: result.performanceMarks },
      });
      get().runValidation();
      return;
    }
    if (selected.markType === "ottava") {
      if (!marks.ottavas[selected.markId]) return;
      const result = removeOttavaSpanCommand({
        ottavaId: selected.markId,
        performanceMarks: marks,
      });
      if (!result.changed) return;
      get().pushHistory();
      set({
        selectedPerformanceMark: null,
        selectedOttavaId: null,
        orchestralDocument: { ...document, performanceMarks: result.performanceMarks },
      });
      get().runValidation();
      return;
    }
    if (selected.markType === "tremolo") {
      const mark = marks.tremolos[selected.markId];
      if (!mark) return;
      const result =
        mark.mark === "singleTremolo"
          ? removeSingleEventTremoloCommand({
              tremoloId: selected.markId,
              performanceMarks: marks,
            })
          : removeBetweenEventTremoloCommand({
              tremoloId: selected.markId,
              performanceMarks: marks,
            });
      if (!result.changed) return;
      get().pushHistory();
      set({
        selectedPerformanceMark: null,
        selectedTremoloId: null,
        orchestralDocument: { ...document, performanceMarks: result.performanceMarks },
      });
      get().runValidation();
      return;
    }
    if (selected.markType === "arpeggio") {
      if (!marks.arpeggios[selected.markId]) return;
      const result = removeArpeggioMarkCommand({
        arpeggioId: selected.markId,
        performanceMarks: marks,
      });
      if (!result.changed) return;
      get().pushHistory();
      set({
        selectedPerformanceMark: null,
        selectedArpeggioId: null,
        orchestralDocument: { ...document, performanceMarks: result.performanceMarks },
      });
      get().runValidation();
      return;
    }
    if (selected.markType === "glissando") {
      if (!marks.glissandos[selected.markId]) return;
      const result = removeGlissandoRelationCommand({
        glissandoId: selected.markId,
        performanceMarks: marks,
      });
      if (!result.changed) return;
      get().pushHistory();
      set({
        selectedPerformanceMark: null,
        selectedGlissandoId: null,
        orchestralDocument: { ...document, performanceMarks: result.performanceMarks },
      });
      get().runValidation();
    }
  },
  setSelectedHairpinKind: (kind) => {
    const layoutMode = getScoreEditorViewSnapshot().layoutMode;
    if (layoutMode === "full") {
      setFullScoreHairpinKindViaStore(fullScoreEditHooks(get, set), kind);
      return;
    }
    const state = get();
    const document = state.orchestralDocument;
    if (!document) return;
    if (layoutMode !== "part") return;
    const hairpinId =
      state.selectedExpressiveMark?.markType === "hairpin"
        ? state.selectedExpressiveMark.markId
        : state.selectedHairpinId;
    if (!hairpinId) return;
    const result = setHairpinKindCommand({
      hairpinId,
      kind,
      expressiveMarks: document.expressiveMarks ?? emptyExpressiveMarkState(),
    });
    if (!result.changed) return;
    get().pushHistory();
    set({
      selectedHairpinId: result.selectedHairpinId,
      selectedExpressiveMark:
        result.selectedHairpinId && state.selectedExpressiveMark
          ? {
              ...state.selectedExpressiveMark,
              markId: result.selectedHairpinId,
            }
          : state.selectedExpressiveMark,
      orchestralDocument: {
        ...document,
        expressiveMarks: result.expressiveMarks,
      },
    });
    get().runValidation();
  },
  setSelectedArticulationKind: (kind) => {
    const state = get();
    const document = state.orchestralDocument;
    if (!document) return;
    const layoutMode = getScoreEditorViewSnapshot().layoutMode;
    if (layoutMode === "full") {
      setFullScoreArticulationKindViaStore(fullScoreEditHooks(get, set), kind);
    }
  },
  setSelectedArticulationPlacement: (placement) => {
    const state = get();
    const document = state.orchestralDocument;
    if (!document) return;
    const layoutMode = getScoreEditorViewSnapshot().layoutMode;
    if (layoutMode === "full") {
      setFullScoreArticulationPlacementViaStore(
        fullScoreEditHooks(get, set),
        placement
      );
      return;
    }
    if (layoutMode !== "part") return;
    const selected = state.selectedExpressiveMark;
    if (selected?.markType !== "articulation") return;
    const marks =
      document.expressiveMarks ?? emptyExpressiveMarkState();
    const existing = marks.articulations[selected.markId];
    if (!existing || existing.placement === placement) return;
    const next = cloneExpressiveMarkState(marks);
    next.articulations[selected.markId] = { ...existing, placement };
    get().pushHistory();
    set({
      orchestralDocument: { ...document, expressiveMarks: next },
    });
    get().runValidation();
  },
  deleteSelectedNotationRelation: () => {
    const state = get();
    if (getScoreEditorViewSnapshot().layoutMode === "full") {
      const selected = state.selectedNotationRelation;
      const notationSelection = getFullScoreInteractionSnapshot().notationSelection;
      const rhythmicRelation =
        selected?.relationType === "tuplet" ||
        selected?.relationType === "beam" ||
        (notationSelection?.type === "relation" &&
          (notationSelection.relationType === "tuplet" ||
            notationSelection.relationType === "beam" ||
            notationSelection.relationType === "crossStaffBeam"));
      if (rhythmicRelation) {
        deleteFullScoreSelectedTupletBeamViaStore(fullScoreEditHooks(get, set));
        return;
      }
      deleteFullScoreSelectedRelationViaStore(fullScoreEditHooks(get, set));
      return;
    }
    const selected = state.selectedNotationRelation;
    if (!selected) return;
    if (getScoreEditorViewSnapshot().layoutMode !== "part") return;

    const document = state.orchestralDocument;
    if (!document) return;

    if (selected.relationType === "tie") {
      const result = removeTieRelationById(
        document.ties ?? emptyTieRelationState(),
        selected.relationId
      );
      if (!result.changed) return;
      get().pushHistory();
      set({
        selectedNotationRelation: null,
        orchestralDocument: { ...document, ties: result.state },
      });
      get().runValidation();
      return;
    }
    if (selected.relationType === "slur") {
      const result = removeSlurRelationById(
        document.slurs ?? emptySlurRelationState(),
        selected.relationId
      );
      if (!result.changed) return;
      get().pushHistory();
      set({
        selectedNotationRelation: null,
        orchestralDocument: { ...document, slurs: result.state },
      });
      get().runValidation();
      return;
    }
    if (selected.relationType === "tuplet") {
      const result = removeTupletGroupById(
        document.tuplets ?? emptyTupletGroupState(),
        selected.relationId
      );
      if (!result.changed) return;
      get().pushHistory();
      set({
        selectedNotationRelation: null,
        orchestralDocument: { ...document, tuplets: result.state },
      });
      get().runValidation();
      return;
    }
    if (selected.relationType === "beam") {
      const result = removeBeamOverrideById(
        document.beamOverrides ?? emptyBeamOverrideState(),
        selected.relationId
      );
      if (!result.changed) return;
      get().pushHistory();
      set({
        selectedNotationRelation: null,
        orchestralDocument: {
          ...document,
          beamOverrides: result.state,
        },
      });
      get().runValidation();
    }
  },
  setPianoRollZoom: (zoom) =>
    set({ pianoRollZoom: Math.max(0.5, Math.min(3, zoom)) }),
  setNotationZoom: (zoom) =>
    set({ notationZoom: Math.max(0.5, Math.min(2, zoom)) }),
  setNotationSnapGrid: (grid) => set({ notationSnapGrid: grid }),
  setAiPrompt: (prompt) => set({ aiPrompt: prompt }),
  setLeitmotif: (tag) => set({ leitmotif: tag }),

  setAiGoal: (goal) => set({ aiGoal: goal }),

  setAiComposerSettings: (settings) =>
    set((state) => {
      const next = { ...state.aiComposerSettings, ...settings };
      const updates: Partial<MusicStore> = { aiComposerSettings: next };
      if (settings.instrumentDensity !== undefined) {
        updates.globalSettings = {
          ...state.globalSettings,
          density: settings.instrumentDensity,
        };
      }
      if (settings.style !== undefined) {
        updates.globalSettings = {
          ...(updates.globalSettings ?? state.globalSettings),
          style: settings.style,
        };
      }
      if (settings.complexity !== undefined) {
        updates.globalSettings = {
          ...(updates.globalSettings ?? state.globalSettings),
          density: Math.round(
            next.instrumentDensity * 0.6 + next.complexity * 0.4
          ),
        };
      }
      return updates;
    }),

  runAiComposer: async (options) => {
    const state = get();
    if (!state.aiPrompt.trim() && state.aiGoal === "COMPOSE") return;

    const tracksBefore = cloneTracks(state.tracks);
    set({ isGenerating: true });
    try {
      const result = await executeAiComposer({
        goal: state.aiGoal,
        instruction: state.aiPrompt,
        settings: state.aiComposerSettings,
        tracks: state.tracks,
        globalSettings: state.globalSettings,
        leitmotif: state.leitmotif,
        measureChords: state.measureChords,
        regenerate: options?.regenerate,
      });

      const analysis = analyzeTheme([
        ...result.tracks.strings,
        ...result.tracks.woodwinds,
      ]);

      const pitchedCount = [
        ...result.tracks.strings,
        ...result.tracks.woodwinds,
        ...result.tracks.brass,
        ...result.tracks.percussion,
      ].filter((n) => n.velocity > 0).length;

      let themeLibrary = state.themeLibrary;
      let selectedThemeLibraryId = state.selectedThemeLibraryId;
      if (pitchedCount > 0) {
        const entry = captureThemeEntry({
          tracksAfter: result.tracks,
          tracksBefore,
          style: state.aiComposerSettings.style,
          leitmotif: state.leitmotif,
          aiGoal: state.aiGoal,
          timeSignature: state.timeSignature,
        });
        themeLibrary = [entry, ...themeLibrary];
        selectedThemeLibraryId = entry.id;
        persistThemeLibrary(themeLibrary);
      }

      const { measureBeats } = parseTimeSignature(state.timeSignature);
      set((state) => {
        const canonical = applyCanonicalGlobalsPatch(
          {
            scoreEvents: state.scoreEvents,
            globalSettings: state.globalSettings,
            orchestralDocument: state.orchestralDocument,
          },
          {
            key: analysis.suggestedKey,
            tempo: analysis.suggestedTempo,
          }
        );
        return {
          tracks: repairTracksNotation(result.tracks, measureBeats),
          globalSettings: {
            ...canonical.globalSettings,
            style: state.aiComposerSettings.style,
            density: effectiveDensity(state.aiComposerSettings),
          },
          scoreEvents: canonical.scoreEvents,
          timeSignature: canonical.timeSignature,
          tempoWord: tempoWordFromBpm(canonical.globalSettings.tempo) as TempoWord,
          orchestralDocument: canonical.orchestralDocument,
          ...(result.measureChords ? { measureChords: result.measureChords } : {}),
          aiLastExplanation: result.explanation,
          aiLastSummary: result.summary,
          themeLibrary,
          selectedThemeLibraryId,
          ...(result.suggestedStep ? { step: result.suggestedStep } : {}),
        };
      });
      get().runValidation();
      notifyGenerateComplete();
    } finally {
      set({ isGenerating: false });
    }
  },

  continueAiComposer: async () => {
    const prev = get().aiGoal;
    set({ aiGoal: "CONTINUE" });
    await get().runAiComposer();
    set({ aiGoal: prev });
  },

  explainAiResult: () => {
    const state = get();
    set({
      aiLastExplanation: explainCurrentScore(
        state.tracks,
        state.aiGoal,
        state.aiLastSummary
      ),
    });
  },

  generateFromPrompt: async () => {
    set({ aiGoal: "COMPOSE" });
    await get().runAiComposer();
  },

  toggleInstrumentVisibility: (instrumentName) =>
    set((state) => {
      const visible = state.visibleInstruments;
      const next = visible.includes(instrumentName)
        ? visible.filter((name) => name !== instrumentName)
        : [...visible, instrumentName];
      return { visibleInstruments: next };
    }),

  selectOnlyInstruments: (instrumentNames) =>
    set({ visibleInstruments: [...new Set(instrumentNames)] }),

  runValidation: () => {
    set({ validationIssues: validateOrchestration(get().tracks) });
  },

  runAiPipelineStage: async (stage) => {
    const state = get();
    const tracksBefore = cloneTracks(state.tracks);
    const pipelineInput: AiPipelineInput = {
      instruction: state.aiPrompt,
      settings: state.aiComposerSettings,
      tracks: state.tracks,
      globalSettings: state.globalSettings,
      leitmotif: state.leitmotif,
      measureChords: state.measureChords,
    };

    set({
      isGenerating: true,
      aiPipelineRunningStage: stage,
      step: stage,
    });

    try {
      const result = await executePipelineStage(stage, pipelineInput);
      const completed = [...new Set([...state.aiPipelineCompletedStages, stage])];

      const pitchedCount = [
        ...result.tracks.strings,
        ...result.tracks.woodwinds,
        ...result.tracks.brass,
        ...result.tracks.percussion,
      ].filter((n) => n.velocity > 0).length;

      let themeLibrary = state.themeLibrary;
      let selectedThemeLibraryId = state.selectedThemeLibraryId;
      if (pitchedCount > 0 && stage === "SYMPHONY") {
        const entry = captureThemeEntry({
          tracksAfter: result.tracks,
          tracksBefore,
          style: state.aiComposerSettings.style,
          leitmotif: state.leitmotif,
          aiGoal: "AI_PIPELINE",
          timeSignature: state.timeSignature,
          name: "AI Pipeline theme",
        });
        themeLibrary = [entry, ...themeLibrary];
        selectedThemeLibraryId = entry.id;
        persistThemeLibrary(themeLibrary);
      }

      const { measureBeats } = parseTimeSignature(state.timeSignature);
      set((state) => {
        const canonical = applyCanonicalGlobalsPatch(
          {
            scoreEvents: state.scoreEvents,
            globalSettings: state.globalSettings,
            orchestralDocument: state.orchestralDocument,
          },
          {
            key: result.key ?? undefined,
            tempo: result.tempo ?? undefined,
          }
        );
        return {
          tracks: repairTracksNotation(result.tracks, measureBeats),
          globalSettings: {
            ...canonical.globalSettings,
            density: effectiveDensity(state.aiComposerSettings),
          },
          scoreEvents: canonical.scoreEvents,
          timeSignature: canonical.timeSignature,
          tempoWord: tempoWordFromBpm(canonical.globalSettings.tempo) as TempoWord,
          orchestralDocument: canonical.orchestralDocument,
          ...(result.measureChords ? { measureChords: result.measureChords } : {}),
          aiPipelineCompletedStages: completed,
          aiLastSummary: result.summary,
          themeLibrary,
          selectedThemeLibraryId,
          step: stage,
        };
      });
      get().runValidation();
      notifyGenerateComplete();
    } finally {
      set({ isGenerating: false, aiPipelineRunningStage: null });
    }
  },

  runFullAiPipeline: async () => {
    const state = get();
    const tracksBefore = cloneTracks(state.tracks);
    const pipelineInput: AiPipelineInput = {
      instruction: state.aiPrompt,
      settings: state.aiComposerSettings,
      tracks: state.tracks,
      globalSettings: state.globalSettings,
      leitmotif: state.leitmotif,
      measureChords: state.measureChords,
    };

    set({
      isGenerating: true,
      aiPipelineCompletedStages: [],
      aiPipelineRunningStage: "MOTIF",
      step: "MOTIF",
    });

    try {
      let tracks = state.tracks;
      let measureChords = state.measureChords;
      let key = state.globalSettings.key;
      let tempo = state.globalSettings.tempo;
      const completed: AiPipelineStage[] = [];

      for (const stage of AI_PIPELINE_STAGES) {
        set({ aiPipelineRunningStage: stage, step: stage });
        const result = await executePipelineStage(stage, {
          ...pipelineInput,
          tracks,
          measureChords,
          globalSettings: { ...pipelineInput.globalSettings, key, tempo },
        });
        tracks = result.tracks;
        measureChords = result.measureChords ?? measureChords;
        key = result.key ?? key;
        tempo = result.tempo ?? tempo;
        completed.push(stage);
        set((current) => {
          const canonical = applyCanonicalGlobalsPatch(
            {
              scoreEvents: current.scoreEvents,
              globalSettings: current.globalSettings,
              orchestralDocument: current.orchestralDocument,
            },
            { key, tempo }
          );
          return {
            tracks,
            measureChords,
            globalSettings: {
              ...canonical.globalSettings,
              density: effectiveDensity(state.aiComposerSettings),
            },
            scoreEvents: canonical.scoreEvents,
            timeSignature: canonical.timeSignature,
            tempoWord: tempoWordFromBpm(canonical.globalSettings.tempo) as TempoWord,
            orchestralDocument: canonical.orchestralDocument,
            aiPipelineCompletedStages: [...completed],
          };
        });
      }

      const pitchedCount = [
        ...tracks.strings,
        ...tracks.woodwinds,
        ...tracks.brass,
        ...tracks.percussion,
      ].filter((n) => n.velocity > 0).length;

      let themeLibrary = state.themeLibrary;
      let selectedThemeLibraryId = state.selectedThemeLibraryId;
      if (pitchedCount > 0) {
        const entry = captureThemeEntry({
          tracksAfter: tracks,
          tracksBefore,
          style: state.aiComposerSettings.style,
          leitmotif: state.leitmotif,
          aiGoal: "AI_PIPELINE",
          timeSignature: state.timeSignature,
          name: "AI Pipeline theme",
        });
        themeLibrary = [entry, ...themeLibrary];
        selectedThemeLibraryId = entry.id;
        persistThemeLibrary(themeLibrary);
      }

      set((state) => {
        const canonical = applyCanonicalGlobalsPatch(
          {
            scoreEvents: state.scoreEvents,
            globalSettings: state.globalSettings,
            orchestralDocument: state.orchestralDocument,
          },
          { key, tempo }
        );
        return {
          tracks,
          measureChords,
          globalSettings: {
            ...canonical.globalSettings,
            density: effectiveDensity(state.aiComposerSettings),
          },
          scoreEvents: canonical.scoreEvents,
          timeSignature: canonical.timeSignature,
          tempoWord: tempoWordFromBpm(canonical.globalSettings.tempo) as TempoWord,
          orchestralDocument: canonical.orchestralDocument,
          aiPipelineCompletedStages: completed,
          aiLastSummary: "Full AI Pipeline — Motif through Symphony",
          themeLibrary,
          selectedThemeLibraryId,
          step: "EXPORT",
        };
      });
      get().runValidation();
      notifyGenerateComplete();
    } finally {
      set({ isGenerating: false, aiPipelineRunningStage: null });
    }
  },

  callAndResponse: async () => {
    const { selectedNoteIds } = get();
    const selected = get()
      .getAllNotes()
      .filter((n) => selectedNoteIds.includes(n.id));
    const response = await mockCallAndResponse(selected);

    for (const note of response) {
      const track = (note.track ?? "woodwinds") as TrackFamily;
      get().addNote(track, {
        pitch: note.pitch,
        duration: note.duration,
        velocity: note.velocity,
        time: note.time,
        instrument: note.instrument,
      });
    }
    get().runValidation();
  },

  modulateSelection: () => {
    const { selectedNoteIds, activeTrack, globalSettings, tracks } = get();
    const selected = tracks[activeTrack].filter((n) =>
      selectedNoteIds.includes(n.id)
    );
    if (selected.length === 0) return;

    const modulated = modulateToMinor(selected, globalSettings.key);
    const modulatedIds = new Set(selected.map((n) => n.id));

    set({
      tracks: {
        ...tracks,
        [activeTrack]: [
          ...tracks[activeTrack].filter((n) => !modulatedIds.has(n.id)),
          ...modulated.map((n) => createNote({ ...n, track: activeTrack })),
        ],
      },
      selectedNoteIds: [],
    });
    get().runValidation();
  },

  fixNote: (issue) => {
    if (!issue.suggestion) return;
    const { tracks } = get();
    for (const family of Object.keys(tracks) as TrackFamily[]) {
      if (tracks[family].some((n) => n.id === issue.noteId)) {
        get().updateNote(family, issue.noteId, { pitch: issue.suggestion });
        break;
      }
    }
  },
}));
