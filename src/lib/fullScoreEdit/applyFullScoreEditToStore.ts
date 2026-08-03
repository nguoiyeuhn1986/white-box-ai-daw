/**
 * Phase 3D.7 — Apply Full Score multi-scope edits to music store + interaction UI.
 *
 * Mirrors applyFullScoreInputToStore: plan → execute → setScoreState → post-edit.
 * Does not wire React components.
 */

import {
  applyFullScoreInputPostResultAction,
  getFullScoreInteractionSnapshot,
} from "@/lib/fullScoreInteraction/fullScoreInteractionStore";
import { deriveFullScoreCommandTarget } from "@/lib/fullScoreInteraction/commandTarget";
import { resolvePartVoiceCatalog } from "@/lib/notation/voices";
import type { NotationVoiceDefinition } from "@/lib/notation/voices/types";
import { getSharedOrchestralSystemRenderCache } from "@/lib/engraving/sharedSystemRenderCache";
import { getCurrentPartPilotEditRevision } from "@/lib/editing/commandBus/currentPartPilotDiagnostics";
import {
  createStorePushHistoryAdapter,
  runFullScoreMultiScopeEditTransaction,
} from "@/lib/editing/commandBus/fullScoreEditAdapter";
import {
  createSequentialEditingIdFactory,
  asEditRevision,
} from "@/lib/editing/commandBus";
import type { FullScoreRepitchChangeV1 } from "@/lib/editing/commandBus/fullScoreRepitchCommands";
import type {
  FullScoreTimeMoveTargetV1,
  SetFullScoreNoteDurationPayloadV1,
} from "@/lib/editing/commandBus/fullScoreRhythmicCommands";
import type { ExecuteFullScoreMultiScopeEditResult } from "@/lib/fullScoreEditing";
import {
  deriveFullScoreMutationTarget,
  planFullScoreMultiScopeEdit,
  type FullScoreMultiScopeOperation,
} from "@/lib/fullScoreEditing";
import {
  coordinateFullScorePostEdit,
  type FullScoreMultiScopeEditOperationType,
  type FullScorePostEditEntityPatch,
} from "@/lib/fullScoreEditing/postEditCoordination";
import { recordFullScoreInputHistoryApplied } from "@/lib/fullScoreInput/historyBridge";
import {
  buildFullScoreInputSystemMapping,
  createSystemCacheEditSideEffectAdapter,
} from "@/lib/fullScoreInput/historySync";
import { defaultMeasureCatalogFromTimeline } from "@/lib/fullScoreInput/commitFullScoreInput";
import {
  getFullScoreInputUiSnapshot,
  setFullScoreInputDiagnostic,
} from "@/lib/fullScoreInput/inputSessionStore";
import type { FullScoreInputDuration } from "@/lib/fullScoreInput/types";
import { addOffsetToPosition } from "@/lib/orchestralScore/position/normalizeScorePosition";
import { normalizeRational } from "@/lib/orchestralScore/position/rational";
import type { EffectiveMeterMap } from "@/lib/orchestralScore/position/measureDuration";
import { isScoreEndPosition } from "@/types/canonicalPosition";
import type { Tracks } from "@/types/music";
import type { ScoreEventsState } from "@/types/scoreEvents";
import type { Rational } from "@/types/scorePosition";
import {
  asNoteId,
  asInstrumentId,
  type InstrumentId,
  type MeasureId,
  type NoteId,
  type OrchestralScoreDocument,
  type StaffId,
  type VoiceId,
} from "@/types/orchestralScore";
import type { ScoreTimeline } from "@/types/scoreTimeline";
import { getScoreEditorViewSnapshot } from "@/lib/scoreEditorViewStore";
import { resolveInstrumentTransposition } from "@/lib/orchestralScore/transposition/resolveInstrumentTransposition";
import { CONCERT_TRANSPOSITION } from "@/lib/orchestralScore/transposition/presets";
import {
  concertPitchInputFromDisplayInput,
  shouldInverseTransposeForEdit,
} from "@/lib/orchestralScore/transposition/editPitchAdapter";
import {
  buildRepitchChangesFromTransposeInterval,
  type FullScoreSelectionTransposeInterval,
} from "./pitchEdit";

function resolveInstrumentIdForNote(
  document: OrchestralScoreDocument,
  noteId: string
): string | null {
  const assignment = document.noteRouting?.assignments?.[noteId];
  if (assignment?.staffId) {
    const staff = document.staves.find(
      (s) => String(s.id) === String(assignment.staffId)
    );
    if (staff) return String(staff.instrumentId);
  }
  return null;
}

export type FullScoreEditStoreHooks = {
  getTracks: () => Tracks;
  getScoreEvents: () => ScoreEventsState;
  getDocument: () => OrchestralScoreDocument | null;
  pushHistory: () => void;
  setScoreState: (patch: {
    tracks: Tracks;
    orchestralDocument: OrchestralScoreDocument;
    /** Structural edits may rewrite meter/key/tempo events. */
    scoreEvents?: ScoreEventsState;
  }) => void;
  runValidation: () => void;
};

export type CommitFullScoreEditResult = {
  status: "applied" | "rejected";
  execution: ExecuteFullScoreMultiScopeEditResult | null;
  diagnostics: ExecuteFullScoreMultiScopeEditResult["diagnostics"];
};

const DEFAULT_SUBDIVISION: Rational = Object.freeze({
  numerator: 1,
  denominator: 16,
});

function meterMapFromDocument(
  document: OrchestralScoreDocument
): EffectiveMeterMap {
  const map: EffectiveMeterMap = new Map();
  for (const measure of document.timeline.measures) {
    map.set(
      measure.id,
      measure.timeSignature ?? { numerator: 4, denominator: 4 }
    );
  }
  return map;
}

function snapshotFrom(
  hooks: FullScoreEditStoreHooks,
  document: OrchestralScoreDocument
) {
  const tracks = hooks.getTracks();
  const voiceRouting = {
    assignments: { ...(document.voiceRouting?.assignments ?? {}) },
  };
  for (const noteId of collectLiveNoteIds(tracks)) {
    if (voiceRouting.assignments[noteId]) continue;
    const staffId = document.noteRouting?.assignments?.[noteId]?.staffId;
    const staff = staffId
      ? document.staves.find((candidate) => String(candidate.id) === String(staffId))
      : undefined;
    if (!staff) continue;
    const voiceId = resolvePartVoiceCatalog({
      instrumentId: String(staff.instrumentId),
      orchestralDocument: document,
    })?.voices.find(
      (voice) =>
        voice.enabled &&
        voice.ordinal === 1 &&
        String(voice.homeStaffId) === String(staff.id)
    )?.id;
    if (!voiceId) continue;
    voiceRouting.assignments[noteId] = {
      noteId: asNoteId(noteId),
      voiceId,
      origin: "migration",
    };
  }
  return {
    tracks,
    scoreEvents: hooks.getScoreEvents(),
    noteRouting: document.noteRouting,
    voiceRouting,
    crossStaffPlacements: document.crossStaffPlacements,
    crossStaffBeams: document.crossStaffBeams,
    ties: document.ties,
    slurs: document.slurs,
    tuplets: document.tuplets,
    beamOverrides: document.beamOverrides,
    expressiveMarks: document.expressiveMarks,
    performanceMarks: document.performanceMarks,
  };
}

function collectLiveNoteIds(tracks: Tracks): string[] {
  return [
    ...tracks.strings,
    ...tracks.woodwinds,
    ...tracks.brass,
    ...tracks.percussion,
  ].map((n) => n.id);
}

function findNoteInTracks(tracks: Tracks, noteId: string) {
  for (const family of [
    tracks.strings,
    tracks.woodwinds,
    tracks.brass,
    tracks.percussion,
  ] as const) {
    const found = family.find((n) => n.id === noteId);
    if (found) return found;
  }
  return null;
}

function voiceByNoteIdFromDocument(
  document: OrchestralScoreDocument
): Record<string, VoiceId> {
  const out: Record<string, VoiceId> = {};
  for (const [noteId, assignment] of Object.entries(
    document.voiceRouting?.assignments ?? {}
  )) {
    out[noteId] = assignment.voiceId;
  }
  return out;
}

function collectVoiceDefinitions(
  document: OrchestralScoreDocument,
  instrumentIds: readonly InstrumentId[]
): NotationVoiceDefinition[] {
  const seen = new Set<string>();
  const voices: NotationVoiceDefinition[] = [];
  for (const instrumentId of instrumentIds) {
    const catalog = resolvePartVoiceCatalog({
      instrumentId: String(instrumentId),
      orchestralDocument: document,
    });
    if (!catalog) continue;
    for (const voice of catalog.voices) {
      if (seen.has(String(voice.id))) continue;
      seen.add(String(voice.id));
      voices.push(voice);
    }
  }
  return voices;
}

function commandInstrumentId(
  document: OrchestralScoreDocument,
  instrumentId: InstrumentId
): InstrumentId {
  const instrument = document.instruments.find(
    (candidate) => String(candidate.id) === String(instrumentId)
  );
  return asInstrumentId(
    instrument?.legacyTrackId ?? instrument?.templateKey ?? String(instrumentId)
  );
}

function documentFromExecutionState(
  document: OrchestralScoreDocument,
  state: ExecuteFullScoreMultiScopeEditResult["state"]
): OrchestralScoreDocument {
  return {
    ...document,
    noteRouting: state.noteRouting,
    voiceRouting: state.voiceRouting ?? document.voiceRouting,
    crossStaffPlacements:
      state.crossStaffPlacements ?? document.crossStaffPlacements,
    crossStaffBeams: state.crossStaffBeams ?? document.crossStaffBeams,
    ties: state.ties ?? document.ties,
    slurs: state.slurs ?? document.slurs,
    tuplets: state.tuplets ?? document.tuplets,
    beamOverrides: state.beamOverrides ?? document.beamOverrides,
    expressiveMarks: state.expressiveMarks ?? document.expressiveMarks,
    performanceMarks: state.performanceMarks ?? document.performanceMarks,
  };
}

function recordAppliedBridge(
  result: ExecuteFullScoreMultiScopeEditResult
): void {
  if (result.status !== "applied") return;
  const changeSet = result.transactionResult.changeSet;
  const mapping = buildFullScoreInputSystemMapping({
    measureCatalog: [],
    noteMeasurePairs: changeSet.measureIds.flatMap((measureId) =>
      changeSet.noteIds.map((noteId) => ({ noteId, measureId }))
    ),
    staffIds: changeSet.staffIds,
    instrumentIds: changeSet.instrumentIds,
  });
  const afterRevision = getCurrentPartPilotEditRevision();
  const beforeRevision = Math.max(0, afterRevision - 1);
  recordFullScoreInputHistoryApplied({
    changeSet,
    systemMapping: {
      ...mapping,
      reliable: true,
      allSystemIds:
        result.invalidationPlan.affectedSystemIds.length > 0
          ? result.invalidationPlan.affectedSystemIds
          : mapping.allSystemIds,
      systemsByMeasureId: Object.fromEntries(
        changeSet.measureIds.map((mid) => [
          String(mid),
          result.invalidationPlan.affectedSystemIds,
        ])
      ),
      measureByNoteId: Object.fromEntries(
        changeSet.noteIds.map((nid, i) => [
          String(nid),
          changeSet.measureIds[Math.min(i, changeSet.measureIds.length - 1)]!,
        ])
      ),
    },
    beforeRevision,
    afterRevision,
    noteIds: changeSet.noteIds.map(String),
  });
}

function beatInMeasureToPosition(beatInMeasure: number): Rational {
  // Whole-note offset: beats / 4
  return normalizeRational({
    numerator: Math.round(beatInMeasure * 1000),
    denominator: 4000,
  });
}

function buildsMovesFromDelta(input: {
  noteIds: readonly NoteId[];
  tracks: Tracks;
  measures: readonly { id: MeasureId; order: number }[];
  measureBeats: number;
  timeline: ScoreTimeline;
  meterMap: EffectiveMeterMap;
  deltaSubdivisions: number;
  subdivision: Rational;
}): FullScoreTimeMoveTargetV1[] | null {
  const moves: FullScoreTimeMoveTargetV1[] = [];
  const delta = normalizeRational({
    numerator: input.subdivision.numerator * input.deltaSubdivisions,
    denominator: input.subdivision.denominator,
  });

  for (const noteId of input.noteIds) {
    const note = findNoteInTracks(input.tracks, String(noteId));
    if (!note) return null;
    const measureOrder = Math.max(
      0,
      Math.floor(note.time / input.measureBeats)
    );
    const measure = input.measures.find((m) => m.order === measureOrder);
    if (!measure) return null;
    const beatInMeasure = note.time - measureOrder * input.measureBeats;
    const position = beatInMeasureToPosition(beatInMeasure);
    const next = addOffsetToPosition(
      { measureId: measure.id, offset: position },
      delta,
      input.timeline,
      input.meterMap
    );
    if (isScoreEndPosition(next)) return null;
    moves.push({
      noteId: asNoteId(String(noteId)),
      measureId: next.measureId,
      position: next.offset,
    });
  }
  return moves;
}

function buildEntityPatchesForReassign(input: {
  operationType: "reassignStaff" | "reassignVoice";
  selectionEntities: ReturnType<
    typeof getFullScoreInteractionSnapshot
  >["selection"]["selectedEntities"];
  targetStaffByInstrumentId?: Readonly<Record<string, StaffId>>;
  targetVoiceByInstrumentId?: Readonly<Record<string, VoiceId>>;
}): FullScorePostEditEntityPatch[] {
  const patches: FullScorePostEditEntityPatch[] = [];
  for (const entity of input.selectionEntities) {
    if (entity.type === "note" || entity.type === "rest") {
      if (entity.noteId === undefined) continue;
      const instrumentKey = String(entity.instrumentId);
      if (input.operationType === "reassignStaff") {
        const staffId = input.targetStaffByInstrumentId?.[instrumentKey];
        if (staffId) patches.push({ noteId: entity.noteId, staffId });
      } else {
        const voiceId = input.targetVoiceByInstrumentId?.[instrumentKey];
        if (voiceId) patches.push({ noteId: entity.noteId, voiceId });
      }
      continue;
    }
    const instrumentKey = String(entity.instrumentId);
    if (input.operationType === "reassignStaff") {
      const staffId = input.targetStaffByInstrumentId?.[instrumentKey];
      if (staffId) {
        for (const noteId of entity.noteIds) {
          patches.push({ noteId, staffId });
        }
      }
    } else {
      const voiceId = input.targetVoiceByInstrumentId?.[instrumentKey];
      if (voiceId) {
        for (const noteId of entity.noteIds) {
          patches.push({ noteId, voiceId });
        }
      }
    }
  }
  return patches;
}

function applyMultiScopeEditViaStore(
  hooks: FullScoreEditStoreHooks,
  operation: FullScoreMultiScopeOperation,
  options?: {
    entityPatches?: FullScorePostEditEntityPatch[];
  }
): CommitFullScoreEditResult | null {
  const document = hooks.getDocument();
  const interaction = getFullScoreInteractionSnapshot();
  if (!document) {
    setFullScoreInputDiagnostic("Full Score edit requires an open score");
    return null;
  }
  if (interaction.selection.selectedEntities.length === 0) {
    setFullScoreInputDiagnostic("Full Score edit requires a note selection");
    return null;
  }

  const mutationPlan = deriveFullScoreMutationTarget(interaction.selection, {
    voiceByNoteId: voiceByNoteIdFromDocument(document),
  });
  if (
    mutationPlan.target.noteIds.length === 0 ||
    mutationPlan.diagnostics.some((d) => d.severity === "error")
  ) {
    setFullScoreInputDiagnostic(
      mutationPlan.diagnostics[0]?.message ?? "Invalid Full Score selection"
    );
    return {
      status: "rejected",
      execution: null,
      diagnostics: mutationPlan.diagnostics,
    };
  }

  const revision = asEditRevision(getCurrentPartPilotEditRevision());
  const idFactory = createSequentialEditingIdFactory({
    prefix: "fs-edit-plan",
    start: Number(revision) * 1000 + 1,
  });
  const commandTarget = {
    ...mutationPlan.target,
    entities: mutationPlan.target.entities.map((entity) => ({
      ...entity,
      instrumentId: commandInstrumentId(document, entity.instrumentId),
    })),
    instrumentIds: mutationPlan.target.instrumentIds.map((instrumentId) =>
      commandInstrumentId(document, instrumentId)
    ),
  };
  const plan = planFullScoreMultiScopeEdit({
    mutationTarget: commandTarget,
    operation,
    currentRevision: revision,
    idFactory,
    currentSelectionRevision: interaction.selection.revision,
  });

  if (!plan.transaction || plan.diagnostics.some((d) => d.severity === "error")) {
    setFullScoreInputDiagnostic(
      plan.diagnostics[0]?.message ?? "Full Score edit plan rejected"
    );
    return {
      status: "rejected",
      execution: null,
      diagnostics: plan.diagnostics,
    };
  }

  const timeline = document.timeline;
  const measures = timeline.measures.map((m) => ({ id: m.id, order: m.order }));
  const fallbackSystemId =
    interaction.caret?.systemId ??
    interaction.selection.selectedEntities[0]?.systemId ??
    "sys-a";
  const measureCatalog = defaultMeasureCatalogFromTimeline(
    timeline,
    fallbackSystemId
  );
  const systemMapping = buildFullScoreInputSystemMapping({
    measureCatalog,
    noteMeasurePairs: mutationPlan.target.noteIds.map((noteId, i) => ({
      noteId,
      measureId:
        mutationPlan.target.measureIds[
          Math.min(i, mutationPlan.target.measureIds.length - 1)
        ]!,
    })),
    staffIds: mutationPlan.target.staffIds,
    instrumentIds: mutationPlan.target.instrumentIds,
  });
  const sideEffects = createSystemCacheEditSideEffectAdapter(
    getSharedOrchestralSystemRenderCache()
  );
  const voiceDefinitions = collectVoiceDefinitions(
    document,
    mutationPlan.target.instrumentIds
  );

  const execution = runFullScoreMultiScopeEditTransaction({
    snapshot: snapshotFrom(hooks, document),
    scoreDocument: document,
    voiceDefinitions,
    measures,
    measureBeats: 4,
    plan,
    historyAdapter: createStorePushHistoryAdapter({
      captureBeforeMutation: () => hooks.pushHistory(),
    }),
    sideEffects,
    systemMapping,
  });

  if (execution.status !== "applied") {
    setFullScoreInputDiagnostic(
      execution.diagnostics.map((diagnostic) => diagnostic.message).join("; ") ||
        "Full Score edit rejected"
    );
    return {
      status: "rejected",
      execution,
      diagnostics: execution.diagnostics,
    };
  }

  hooks.setScoreState({
    tracks: execution.state.tracks,
    orchestralDocument: documentFromExecutionState(document, execution.state),
  });
  recordAppliedBridge(execution);

  const liveNoteIds = collectLiveNoteIds(execution.state.tracks);
  const liveSet = new Set(liveNoteIds);
  const operationType = operation.type as FullScoreMultiScopeEditOperationType;
  const deletedNoteIds =
    operationType === "delete"
      ? mutationPlan.target.noteIds
          .map(String)
          .filter((id) => !liveSet.has(id))
      : [];
  const survivingNoteIds =
    operationType === "delete"
      ? liveNoteIds
      : mutationPlan.target.noteIds
          .map(String)
          .filter((id) => liveSet.has(id));

  const post = coordinateFullScorePostEdit({
    editApplied: true,
    operationType,
    selection: interaction.selection,
    caret: interaction.caret,
    survivingNoteIds,
    deletedNoteIds,
    entityPatches: options?.entityPatches,
  });
  applyFullScoreInputPostResultAction({
    selection: post.selection,
    caret: post.caret,
  });
  setFullScoreInputDiagnostic(null);
  hooks.runValidation();
  return {
    status: "applied",
    execution,
    diagnostics: execution.diagnostics,
  };
}

export function deleteFullScoreSelectionViaStore(
  hooks: FullScoreEditStoreHooks
): CommitFullScoreEditResult | null {
  const interaction = getFullScoreInteractionSnapshot();
  const deletionMode =
    interaction.selection.mode === "chord" ? "wholeChord" : "selectedNotes";
  return applyMultiScopeEditViaStore(hooks, {
    type: "delete",
    deletionMode,
  });
}

export function repitchFullScoreSelectionViaStore(
  hooks: FullScoreEditStoreHooks,
  changes: FullScoreRepitchChangeV1[]
): CommitFullScoreEditResult | null {
  const document = hooks.getDocument();
  const pitchMode = getScoreEditorViewSnapshot().pitchMode;
  let resolvedChanges = changes;
  if (document && shouldInverseTransposeForEdit(pitchMode)) {
    const next: FullScoreRepitchChangeV1[] = [];
    for (const change of changes) {
      const instrumentId = resolveInstrumentIdForNote(
        document,
        String(change.noteId)
      );
      const instrument = instrumentId
        ? document.instruments.find((i) => String(i.id) === instrumentId)
        : undefined;
      const transposition = instrument
        ? resolveInstrumentTransposition(instrument)
        : CONCERT_TRANSPOSITION;
      const concert = concertPitchInputFromDisplayInput(
        change.pitch,
        transposition,
        pitchMode
      );
      if (!concert) {
        setFullScoreInputDiagnostic(
          "Unsupported written repitch spelling for this instrument"
        );
        return null;
      }
      next.push({ ...change, pitch: concert });
    }
    resolvedChanges = next;
  }
  return applyMultiScopeEditViaStore(hooks, {
    type: "repitch",
    changes: resolvedChanges,
  });
}

/**
 * Transpose the semantic Full Score selection in canonical concert pitch.
 * This deliberately bypasses display-pitch inversion: Concert/Written is a
 * projection toggle, while the interval is applied to the stored pitches.
 */
export function transposeFullScoreSelectionViaStore(
  hooks: FullScoreEditStoreHooks,
  interval: FullScoreSelectionTransposeInterval
): CommitFullScoreEditResult | null {
  const interaction = getFullScoreInteractionSnapshot();
  const noteIds = deriveFullScoreCommandTarget(interaction.selection).noteIds.map(String);
  const pitches = new Map<string, string>();
  const tracks = hooks.getTracks();
  for (const family of [
    tracks.strings,
    tracks.woodwinds,
    tracks.brass,
    tracks.percussion,
  ] as const) {
    for (const note of family) pitches.set(note.id, note.pitch);
  }
  const changes = buildRepitchChangesFromTransposeInterval({
    noteIds,
    pitchesByNoteId: pitches,
    interval,
    preserveSpellingPolicy: "bestEffort",
  });
  if (!changes || changes.length !== noteIds.length || changes.length === 0) {
    setFullScoreInputDiagnostic("Full Score transpose requires valid selected notes");
    return null;
  }
  return applyMultiScopeEditViaStore(hooks, { type: "repitch", changes });
}

export function setFullScoreSelectionDurationViaStore(
  hooks: FullScoreEditStoreHooks,
  duration: FullScoreInputDuration,
  chordPolicy: SetFullScoreNoteDurationPayloadV1["chordPolicy"] = "selectedNotes"
): CommitFullScoreEditResult | null {
  return applyMultiScopeEditViaStore(hooks, {
    type: "duration",
    duration,
    chordPolicy,
  });
}

export type MoveFullScoreSelectionInTimeInput =
  | {
      deltaSubdivisions: number;
      subdivision?: Rational;
      preserveRelativeOffsets?: boolean;
      moves?: never;
    }
  | {
      moves: FullScoreTimeMoveTargetV1[];
      preserveRelativeOffsets?: boolean;
      deltaSubdivisions?: never;
      subdivision?: never;
    };

export function moveFullScoreSelectionInTimeViaStore(
  hooks: FullScoreEditStoreHooks,
  input: MoveFullScoreSelectionInTimeInput
): CommitFullScoreEditResult | null {
  const document = hooks.getDocument();
  const interaction = getFullScoreInteractionSnapshot();
  if (!document) {
    setFullScoreInputDiagnostic("Full Score edit requires an open score");
    return null;
  }

  let moves: FullScoreTimeMoveTargetV1[];
  if (input.moves) {
    moves = [...input.moves];
  } else {
    const mutationPlan = deriveFullScoreMutationTarget(interaction.selection, {
      voiceByNoteId: voiceByNoteIdFromDocument(document),
    });
    if (mutationPlan.target.noteIds.length === 0) {
      setFullScoreInputDiagnostic("Full Score edit requires a note selection");
      return null;
    }
    const inputUi = getFullScoreInputUiSnapshot();
    const subdivision =
      input.subdivision ??
      (inputUi.session.active
        ? inputUi.session.grid.subdivision
        : DEFAULT_SUBDIVISION);
    const timeline = document.timeline;
    const measures = timeline.measures.map((m) => ({
      id: m.id,
      order: m.order,
    }));
    const built = buildsMovesFromDelta({
      noteIds: mutationPlan.target.noteIds,
      tracks: hooks.getTracks(),
      measures,
      measureBeats: 4,
      timeline,
      meterMap: meterMapFromDocument(document),
      deltaSubdivisions: input.deltaSubdivisions,
      subdivision,
    });
    if (!built) {
      setFullScoreInputDiagnostic("Could not resolve time-move destinations");
      return {
        status: "rejected",
        execution: null,
        diagnostics: [],
      };
    }
    moves = built;
  }

  return applyMultiScopeEditViaStore(hooks, {
    type: "timeMove",
    moves,
    preserveRelativeOffsets: input.preserveRelativeOffsets ?? true,
  });
}

export function reassignFullScoreSelectionStaffViaStore(
  hooks: FullScoreEditStoreHooks,
  targetStaffByInstrumentId: Readonly<Record<string, StaffId>>
): CommitFullScoreEditResult | null {
  const interaction = getFullScoreInteractionSnapshot();
  const entityPatches = buildEntityPatchesForReassign({
    operationType: "reassignStaff",
    selectionEntities: interaction.selection.selectedEntities,
    targetStaffByInstrumentId,
  });
  return applyMultiScopeEditViaStore(
    hooks,
    {
      type: "reassignStaff",
      targetStaffByInstrumentId,
    },
    { entityPatches }
  );
}

export function reassignFullScoreSelectionVoiceViaStore(
  hooks: FullScoreEditStoreHooks,
  targetVoiceByInstrumentId: Readonly<Record<string, VoiceId>>
): CommitFullScoreEditResult | null {
  const interaction = getFullScoreInteractionSnapshot();
  const entityPatches = buildEntityPatchesForReassign({
    operationType: "reassignVoice",
    selectionEntities: interaction.selection.selectedEntities,
    targetVoiceByInstrumentId,
  });
  return applyMultiScopeEditViaStore(
    hooks,
    {
      type: "reassignVoice",
      targetVoiceByInstrumentId,
    },
    { entityPatches }
  );
}
