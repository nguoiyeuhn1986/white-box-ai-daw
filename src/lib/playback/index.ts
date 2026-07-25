/**
 * Phase 6.1–6.9 — Canonical playback projection, transport, interpretation, routing, samples, scheduler, offline render, surface.
 *
 * Pure layers and backend-neutral scheduling — no VST hosting or score mutation.
 */

export {
  PLAYBACK_DIAGNOSTIC_CODES,
  playbackDiagnostic,
  sortPlaybackDiagnostics,
  type PlaybackDiagnostic,
  type PlaybackDiagnosticCode,
  type PlaybackDiagnosticSeverity,
} from "./diagnostics";

export {
  asPlaybackConfigurationId,
  asPlaybackControlEventId,
  asPlaybackEventId,
  asPlaybackProjectionId,
  asPlaybackRoutingGraphId,
  asPlaybackRoutingNodeId,
  asPlaybackInstrumentAssignmentId,
  asPlaybackRoutingTargetId,
  DEFAULT_MASTER_NODE_ID,
  DEFAULT_REVERB_RETURN_NODE_ID,
  defaultFamilyBusNodeId,
  defaultInstrumentNodeId,
  derivedPlaybackEventId,
  derivedPlaybackProjectionId,
  type PlaybackConfigurationId,
  type PlaybackControlEventId,
  type PlaybackEventId,
  type PlaybackInstrumentAssignmentId,
  type PlaybackProjectionId,
  type PlaybackRoutingGraphId,
  type PlaybackRoutingNodeId,
  type PlaybackRoutingTargetId,
} from "./identity";

export type {
  CanonicalPitch,
  PlaybackActiveVoiceSnapshot,
  PlaybackArticulationState,
  PlaybackChordEvent,
  PlaybackConfiguration,
  PlaybackControlEvent,
  PlaybackDocumentSnapshot,
  PlaybackDynamicEvent,
  PlaybackEngineStatus,
  PlaybackExpressionState,
  PlaybackHairpinEvent,
  PlaybackInstrumentAssignment,
  PlaybackInstrumentChangeEvent,
  PlaybackLoopRange,
  PlaybackNoteEvent,
  PlaybackPedalEvent,
  PlaybackPerformanceEvent,
  PlaybackPercussionEvent,
  PlaybackProjection,
  PlaybackProjectionInput,
  PlaybackProjectionRequest,
  PlaybackProjectionTempoIndex,
  PlaybackProjectionTempoIndexEntry,
  PlaybackRange,
  PlaybackRoutingProjection,
  PlaybackRuntimeSnapshot,
  PlaybackSectionStateEvent,
  PlaybackTechniqueEvent,
  PlaybackTransportState,
  RationalScoreOffset,
  ResolvedPlaybackRange,
} from "./types";

export {
  createDefaultPlaybackRuntimeSnapshot,
  createDefaultPlaybackTransportState,
  DEFAULT_PLAYBACK_VOICE_ID,
} from "./types";

export type {
  PlaybackTempoCurve,
  PlaybackTempoMap,
  PlaybackTempoSegment,
} from "./tempoMapTypes";

export { emptyPlaybackTempoMap } from "./tempoMapTypes";

export {
  parseSerializedPlaybackProjection,
  serializeCanonical,
  serializeGlobalPosition,
  serializePlaybackProjection,
  serializeRational,
  sortKeysDeep,
  stableFingerprint,
} from "./serialize";

export {
  computePlaybackSourceFingerprint,
  fingerprintMatchesRequest,
} from "./fingerprint";

export {
  resolvePlaybackRange,
  positionWithinResolvedRange,
  eventEndOffset,
} from "./resolvePlaybackRange";

export { projectPlaybackTempoMap } from "./tempoProjection";

export {
  buildPlaybackRoutingProjection,
  createDefaultPlaybackConfiguration,
  defaultRoutingTargetForInstrument,
  resolveNoteRoutingTarget,
  validatePlaybackConfiguration,
} from "./routingProjection";

export {
  resolveEffectivePlaybackInstrument,
  type EffectivePlaybackInstrument,
} from "./resolveEffectivePlaybackInstrument";

export {
  projectCanonicalNotes,
  concertSpellingUnaffectedByWrittenDisplay,
} from "./projectCanonicalNotes";

export { projectPlaybackControlEvents } from "./projectPlaybackControlEvents";

export { normalizePlaybackProjection } from "./normalizePlaybackProjection";

export {
  validatePlaybackProjection,
  projectionHasBlockingErrors,
} from "./validatePlaybackProjection";

export { buildPlaybackProjection } from "./buildPlaybackProjection";

export {
  defaultTempoBeatUnitRational,
  tempoBeatUnitToRational,
} from "./tempoBeatUnit";

export { buildPlaybackTempoMap } from "./buildPlaybackTempoMap";

export { validateTempoMap } from "./validateTempoMap";

export {
  globalPositionFromOffset,
  offsetFromGlobalPosition,
  resolveMeasureStartOffset,
  resolveTempoAtPosition,
  scoreDurationToSeconds,
  scorePositionToSeconds,
  secondsToScorePosition,
  secondsPerWholeAtTempo,
  clampPositionToPlaybackRange,
} from "./timeConversion";

export {
  createFakeMonotonicClock,
  createMonotonicPlaybackClock,
  FakeMonotonicPlaybackClock,
  type MonotonicPlaybackClock,
} from "./clock";

export { createGuardedMonotonicClock } from "./monotonicClockGuard";

export {
  PLAYBACK_RATE_MIN,
  PLAYBACK_RATE_MAX,
  validatePlaybackRate,
} from "./playbackRatePolicy";

export {
  validatePlaybackLoopRange,
  nextLoopEpoch,
} from "./loopPolicy";

export {
  resolveControlStateAtOffset,
  resolveControlStateAtPosition,
  type PlaybackControlStateSnapshot,
} from "./controlStateAtPosition";

export {
  resolvePlaybackPlayhead,
  playheadSemanticIdentity,
  type PlaybackPlayhead,
} from "./playheadModel";

export {
  PLAYBACK_RUNTIME_COMMAND_TYPES,
  dispatchPlaybackRuntimeCommand,
  createPlaybackRuntimeSession,
  isPlaybackRuntimeCommandType,
  playbackRuntimeCommandExcludedFromEditAllowlist,
  runtimeCommandResultIsSessionOnly,
  type PlaybackRuntimeCommand,
  type PlaybackRuntimeCommandType,
  type PlaybackRuntimeCommandContext,
  type PlaybackRuntimeCommandResult,
} from "./runtimeCommands";

export {
  applyTransportAction,
  createTransportSession,
  resolvePlayheadSnapshot,
  tickTransportPosition,
  type PlaybackPlayheadSnapshot,
  type TransportAction,
  type TransportSession,
  type TransportStableStatus,
} from "./transportStateMachine";

export {
  asPlaybackInterpretationProfileId,
  asPlaybackInterpretationId,
  derivedPlaybackInterpretationId,
  type PlaybackInterpretationProfileId,
  type PlaybackInterpretationId,
} from "./interpretationIdentity";

export type {
  ArticulationCategory,
  ArticulationInterpretationMap,
  ArticulationPerformanceParams,
  ArticulationReleaseBehavior,
  DynamicResponseCurve,
  DynamicResponseCurveKind,
  HairpinEndpointPolicy,
  InterpretedArpeggioParams,
  InterpretedGlissandoParams,
  InterpretedNoteParameters,
  InterpretedOttavaParams,
  InterpretedPedalParams,
  InterpretedTremoloParams,
  InterpretedTupletParams,
  NormalizedExpression,
  PlaybackInterpretation,
  PlaybackInterpretationInput,
  PlaybackInterpretationProfile,
  PlaybackLegatoPolicy,
  PlaybackOrnamentPolicy,
  PlaybackTimingPolicy,
} from "./interpretationTypes";

export {
  DEFAULT_DYNAMIC_LEVELS,
  clampBoundedExpression,
  createDefaultDynamicResponseCurve,
  expressionToVelocity,
  resolveDynamicLevel,
  resolveExpressionAtOffset,
} from "./dynamicInterpretation";

export {
  DEFAULT_HAIRPIN_ENDPOINT_POLICY,
  DEFAULT_LEGATO_POLICY,
  DEFAULT_ORNAMENT_POLICY,
  DEFAULT_TIMING_POLICY,
  applyArticulationMappings,
  createDefaultInterpretationProfile,
} from "./defaultInterpretationProfile";

export {
  resolveHairpinEndpointExpressions,
  resolveHairpinExpressionAtOffset,
  resolveStaffDynamicAtOffset,
} from "./hairpinInterpretation";

export {
  buildNoteRelationIndex,
  addDuration,
  scaleDurationByArticulation,
  type NoteRelationState,
} from "./interpretRelations";

export {
  resolveArpeggioForNote,
  resolveGlissandoForNote,
  resolveOttavaAtGlobalPosition,
  resolveOttavaAtOffset,
  resolvePedalFromControlEvents,
  resolvePedalAtOffset,
  resolveTremoloForNote,
} from "./interpretPerformanceMarks";

export {
  assertOttavaNoDoubleTranspose,
  createOttavaSemanticMarker,
} from "./ottavaInterpretation";

export {
  filterApprovedTechniqueTags,
  interpretApprovedTechniqueText,
  isApprovedExpressionText,
  APPROVED_EXPRESSION_TEXTS,
} from "./techniqueInterpretation";

export {
  resolveExpressionTextTags,
  resolveSectionModeAtPosition,
} from "./interpretSectionState";

export {
  interpretationProfileIsProviderNeutral,
  validateInterpretationProfile,
} from "./validateInterpretationProfile";

export {
  buildPlaybackInterpretation,
  interpretationIsDeterministic,
} from "./buildPlaybackInterpretation";

export type {
  AudioBusNode,
  EffectiveRoutingGraphState,
  EffectiveRoutingNodeState,
  InstrumentPlaybackNode,
  MasterBusNode,
  OrchestralBusKind,
  PlaybackLatencyDescriptor,
  PlaybackRoutingEdge,
  PlaybackRoutingGraph,
  PlaybackRoutingNode,
  PlaybackSend,
  ReturnBusNode,
} from "./routingGraphTypes";

export type { OrchestralFamilyBusKind } from "./buildDefaultOrchestralGraph";

export {
  ROUTING_GAIN_DB_MAX,
  ROUTING_GAIN_DB_MIN,
  ROUTING_PAN_MAX,
  ROUTING_PAN_MIN,
  ROUTING_SEND_LEVEL_DB_MAX,
  ROUTING_SEND_LEVEL_DB_MIN,
  isGainDbInRange,
  isPanInRange,
  isSendLevelDbInRange,
} from "./routingGraphBounds";

export {
  dbToLinearGain,
  linearGainToDb,
  roundTripDb,
} from "./gainStaging";

export {
  buildDefaultOrchestralRoutingGraph,
  createDefaultOrchestralGraphId,
  HARP_INSTRUMENT_ID,
  resolveOrchestralBusKindForInstrument,
  routingTargetForInstrumentNode,
  type BuildDefaultOrchestralGraphOptions,
} from "./buildDefaultOrchestralGraph";

export {
  normalizeRoutingGraph,
  routingGraphsAreDeterministicallyEqual,
} from "./normalizeRoutingGraph";

export {
  validateRoutingGraph,
  routingGraphIsValid,
} from "./validateRoutingGraph";

export {
  resolveEffectiveRoutingState,
  isNodeAudible,
} from "./resolveEffectiveMuteState";

export {
  cleanupRoutingGraphForRemovedInstruments,
} from "./cleanupRoutingGraph";

export {
  PLAYBACK_CONFIG_COMMAND_TYPES,
  dispatchPlaybackConfigCommand,
  isPlaybackConfigCommandType,
  playbackConfigCommandExcludedFromEditAllowlist,
  type PlaybackConfigCommand,
  type PlaybackConfigCommandResult,
  type PlaybackConfigCommandType,
} from "./playbackConfigCommands";

export {
  asSampleLibraryId,
  asSampleLibraryInstrumentId,
  asSampleArticulationMapId,
  asSampleArticulationMapEntryId,
  BUILTIN_MOCK_SAMPLE_LIBRARY_ID,
  type SampleLibraryId,
  type SampleLibraryInstrumentId,
  type SampleArticulationMapId,
  type SampleArticulationMapEntryId,
} from "./sampleLibraryIdentity";

export type {
  PlaybackArticulationStateSelector,
  ResolveSampleArticulationResult,
  ResolvedSampleArticulation,
  ResolvedSampleDynamicIntent,
  SampleArticulationActivation,
  SampleArticulationCapability,
  SampleArticulationFallbackPolicy,
  SampleArticulationMap,
  SampleArticulationMapEntry,
  SampleArticulationRelease,
  SampleDynamicControlMapping,
  SampleExpressionControlMapping,
  SampleLegatoCapability,
  SampleLibraryDescriptor,
  SampleLibraryEngineType,
  SampleLibraryInstrumentAssignment,
  SampleLibraryInstrumentDescriptor,
  SampleLibraryRegistry,
  SamplePresetReference,
} from "./sampleLibraryTypes";

export {
  BUILTIN_MOCK_FLUTE_MAP_ID,
  BUILTIN_MOCK_FLUTE_INSTRUMENT_ID,
  BUILTIN_MOCK_TIMPANI_MAP_ID,
  BUILTIN_MOCK_TIMPANI_INSTRUMENT_ID,
  BUILTIN_MOCK_TRUMPET_MAP_ID,
  BUILTIN_MOCK_TRUMPET_INSTRUMENT_ID,
  BUILTIN_MOCK_VIOLIN_MAP_ID,
  BUILTIN_MOCK_VIOLIN_INSTRUMENT_ID,
  createBuiltinMockSampleLibraryDescriptor,
  createBuiltinMockSampleLibraryRegistry,
  findLibraryInstrumentForCanonicalId,
} from "./builtinMockSampleLibrary";

export {
  validateSampleLibraryRegistry,
  sampleLibraryRegistryIsValid,
  resolveSampleLibraryAssignment,
} from "./validateSampleLibrary";

export {
  resolveSampleArticulation,
  sampleResolutionIsDeterministic,
} from "./resolveSampleArticulation";

export type {
  PlaybackAudioBackend,
  PlaybackBackendLatency,
  ResolvedPlaybackBackendConfiguration,
  ScheduledAllNotesOff,
  ScheduledArticulationChange,
  ScheduledCommandReference,
  ScheduledExpressionPoint,
  ScheduledNoteOff,
  ScheduledNoteOn,
  ScheduledPedalChange,
  ScheduledPitchTransition,
  ScheduledPlaybackCommand,
  StopAllPlaybackOptions,
} from "./playbackBackendTypes";

export type {
  DerivedVoiceState,
  PlaybackScheduleItem,
  RealtimeSchedulerConfiguration,
  RealtimeSchedulerState,
  SchedulerTickResult,
  VoiceLifecyclePhase,
} from "./schedulerTypes";

export {
  DEFAULT_REALTIME_SCHEDULER_CONFIGURATION,
} from "./schedulerTypes";

export {
  derivedVoiceId,
  isScheduleCancelled,
  scheduleCommandKey,
} from "./playbackVoiceIdentity";

export {
  buildPlaybackScheduleItems,
  findSustainingSourceNoteIds,
  voiceStateFromScheduleItem,
} from "./buildPlaybackSchedulePlan";

export {
  MAX_TREMOLO_PULSES,
  SEEK_RETRIGGER_POLICY,
} from "./schedulerPolicy";

export {
  createRealtimeSchedulerState,
  tickRealtimeScheduler,
  panicRealtimeScheduler,
  invalidateSchedulerOnSeek,
  reconcileSchedulerOnSeek,
  reconcileSchedulerOnLoopWrap,
  resolveActiveVoiceSnapshots,
  resolvePlaybackRuntimeSnapshot,
} from "./realtimeScheduler";

export { validateSchedulerLatency } from "./schedulerReconciliation";

export {
  createMockPlaybackAudioBackend,
  type MockPlaybackAudioBackend,
} from "./mockPlaybackAudioBackend";

export {
  asOfflineRenderRequestId,
  derivedOfflineRenderRequestId,
  type OfflineRenderRequestId,
} from "./offlineRenderIdentity";

export type {
  OfflineAudioBitDepth,
  OfflineAudioOutputSpecification,
  OfflineAudioRenderManifest,
  OfflineAudioRenderRequest,
  OfflineAudioSampleRate,
  OfflineRenderCancellationToken,
  OfflineRenderOutputFile,
  OfflineRenderOutputRole,
  OfflineRenderPeakMonitoring,
  OfflineRenderPeakSnapshot,
  OfflineRenderPipelineResult,
  OfflineRenderPipelineStatus,
  OfflineRenderPluginReference,
  OfflineRenderProgress,
  OfflineRenderProgressState,
  OfflineRenderTailPolicy,
} from "./offlineRenderTypes";

export {
  createOfflineRenderCancellationToken,
} from "./offlineRenderTypes";

export type {
  OfflineRenderBackend,
  OfflineRenderBackendCapabilities,
  OfflineRenderBackendConfiguration,
  OfflineRenderBlockRequest,
  OfflineRenderBlockResult,
} from "./offlineRenderBackendTypes";

export type { StereoPcmBuffer } from "./pcmBufferTypes";

export {
  accumulateStereoBuffer,
  analyzeStereoBuffer,
  applyPeakNormalization,
  createSilentStereoBuffer,
  findSilenceTailFrames,
  measureStereoPeaks,
  mergeClippingCounts,
  mergeStereoPeaks,
  validateStereoBuffer,
} from "./pcmBufferTypes";

export {
  buildOfflineSchedulePlan,
  commandsForRoutingTarget,
  instrumentIdsFromCommands,
  resolveOfflineTailSeconds,
  uniqueRoutingTargetsFromCommands,
  type OfflineSchedulePlan,
} from "./offlineScheduler";

export {
  collectStemPeaks,
  mergeCollectedPeaks,
  mixOfflineTargetBuffers,
  routingTargetForInstrument,
  type OfflineMixerStemMap,
} from "./offlineMixerGraph";

export {
  createMockOfflineRenderBackend,
  type MockOfflineRenderBackend,
} from "./mockOfflineRenderBackend";

export {
  DEFAULT_OFFLINE_BLOCK_SIZE,
  runOfflineAudioRenderPipeline,
  type OfflineRenderPipelineInput,
} from "./offlineRenderPipeline";

export {
  DEFAULT_OFFLINE_FLOAT_TOLERANCE,
  offlineRenderIsDeterministic,
  offlineRenderWithinTolerance,
} from "./offlineRenderDeterminism";

export { buildOfflineAudioRenderManifest } from "./offlineRenderManifest";

export {
  createInMemoryOfflineFileWriter,
  normalizeOfflineRenderFilename,
  validateOfflineRenderWriteDestination,
  type OfflineRenderFileWriter,
  type OfflineRenderFileWriteRequest,
  type OfflineRenderOverwritePolicy,
  type OfflineRenderWriteDestination,
  type OfflineRenderWrittenFile,
} from "./offlineFileWriter";

export {
  encodeStereoBufferToWav,
  wavFrameCountFromBytes,
} from "./wavEncoder";

export { validateOfflineRenderBuffer } from "./validateOfflineRenderOutput";

// Phase 6.9 — Playback surface, persistence, diagnostics
export type {
  PlaybackSurfaceEngineStatus,
  PlaybackSurfaceScope,
  PlaybackFollowPlayheadMode,
  PlaybackSurfaceViewHint,
  PlaybackSurfaceRuntimeState,
  PlaybackSurfaceConfigurationState,
  PlaybackSurfaceState,
  PlaybackSurfaceSelectionSnapshot,
  PlaybackSurfaceOfflineRenderIntent,
} from "./playbackSurfaceTypes";

export {
  backendPreparedState,
  resolvePlaybackSurfaceEngineStatus,
  type ResolvePlaybackSurfaceEngineStatusInput,
} from "./playbackSurfaceEngineStatus";

export {
  PLAYBACK_SURFACE_ADAPTER_FILES,
  PLAYBACK_SURFACE_FORBIDDEN_UI_IMPORTS,
  PLAYBACK_SURFACE_UI_FILES,
  listPlaybackSurfaceConfigCommands,
  listPlaybackSurfaceRuntimeCommands,
  playbackSurfaceExcludedFromEditAllowlist,
} from "./playbackSurfaceAllowlist";

export {
  followPlayheadPreservesSelection,
  resolveFollowPlayheadViewHint,
} from "./playbackFollowPlayhead";

export {
  isPlaybackShortcutAction,
  playbackShortcutFromKeyboardEvent,
  shouldHandlePlaybackShortcut,
  shouldRoutePlaybackShortcut,
  type PlaybackShortcutAction,
  type ShouldRoutePlaybackShortcutInput,
} from "./playbackKeyboardPolicy";

export {
  aggregatePlaybackSurfaceDiagnostics,
  isSurfacePlaybackDiagnostic,
  playbackSurfaceDiagnosticSummary,
} from "./playbackSurfaceDiagnostics";

export {
  currentPartPlaybackDoesNotMutateMixerConfig,
  resolvePlaybackSurfacePolicy,
  type PlaybackSurfacePolicyInput,
} from "./playbackSurfacePolicy";

export {
  createDefaultPersistedPlaybackProjectState,
  deserializePlaybackProjectConfiguration,
  persistedPlaybackStateIsPortable,
  resolveLocalOutputDevicePreference,
  runtimePlaybackStateMustNotPersist,
  serializePlaybackProjectConfiguration,
  type PersistedPlaybackProjectState,
} from "./playbackSurfacePersistence";

export {
  createPlaybackSurfaceStore,
  type PlaybackSurfaceStore,
  type PlaybackSurfaceStoreContext,
} from "./playbackSurfaceStore";

export {
  buildOfflineRenderRequestFromSurface,
  createPlaybackSurfaceAdapter,
  type PlaybackSurfaceAdapter,
  type PlaybackSurfaceAdapterHooks,
} from "./playbackSurfaceAdapter";

export {
  DEFAULT_REHEARSAL_SCHEDULING_POLICY,
  boundRehearsalCorrectionMultiplier,
  computePlaybackTempoMapFingerprint,
  createRehearsalPlaybackBridge,
  mapServerTargetToLocalAudioSeconds,
  planRehearsalCorrectionCommands,
  planRehearsalTransportCommand,
  rehearsalPlaybackBridgeUsesPhase6SchedulerOnly,
  rehearsalPlaybackPinsMatchStack,
  validateRehearsalSchedulingPolicy,
  type RehearsalClockEstimator,
  type RehearsalPlaybackBridge,
  type RehearsalPlaybackBridgeSnapshot,
  type RehearsalPlaybackBridgeTickResult,
  type RehearsalPlaybackCommand,
  type RehearsalPlaybackCommandKind,
  type RehearsalPlaybackEpochPins,
  type RehearsalPlaybackStack,
  type RehearsalSchedulingPolicy,
  type RehearsalTransportDirectiveKind,
} from "./rehearsal";
