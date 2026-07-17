/**
 * Phase 3G.6 — Full Score pedal, ottava, and tremolo mutation command handlers.
 */

import {
  addPedalChange,
  createPedalSpan,
  removePedalChange,
  removePedalSpan,
  resolvePedalAnchor,
  setPedalKind,
  setPedalStyle,
  updatePedalRange,
  type PedalAnchorInput,
} from "@/lib/notation/performance/pedalCommands";
import {
  createOttavaSpan,
  removeOttavaSpan,
  resolveOttavaAnchor,
  setOttavaKind,
  setOttavaPlacement,
  setOttavaText,
  updateOttavaRange,
  type OttavaAnchorInput,
} from "@/lib/notation/performance/ottavaCommands";
import {
  addSingleEventTremolo,
  createBetweenEventTremolo,
  removeBetweenEventTremolo,
  removeSingleEventTremolo,
  setBetweenEventTremoloStrokes,
  setSingleEventTremoloStrokes,
} from "@/lib/notation/performance/tremoloCommands";
import type { NotationVoiceDefinition } from "@/lib/notation/voices/types";
import { emptyVoiceRoutingState } from "@/lib/notation/voices";
import {
  emptyPerformanceMarkState,
  isSupportedOttavaKind,
  isSupportedOttavaPlacement,
  isSupportedPedalKind,
  isSupportedPedalStyle,
  isSupportedTremoloStrokes,
  type OttavaKind,
  type OttavaPlacement,
  type PedalKind,
  type PedalStyle,
  type PerformanceMarkState,
  type TremoloStrokes,
} from "@/types/performanceMarks";
import type { StaffPositionAnchor } from "@/types/expressiveMarks";
import {
  asMeasureId,
  type InstrumentId,
  type MeasureId,
  type OrchestralScoreDocument,
  type StaffId,
} from "@/types/orchestralScore";
import { createEditChangeSet } from "./changeSet";
import type {
  EditCommandHandler,
  EditCommandHandlerCapabilities,
} from "./handler";
import {
  createEditCommandRegistry,
  registerEditCommandHandler,
  type EditCommandRegistry,
} from "./registry";
import { appliedEditResult, rejectedEditResult } from "./result";
import type { CommandBusHistoryState } from "./historyState";
import type {
  EditCommandDiagnostic,
  EditCommandEnvelope,
  EditCommandContext,
} from "./types";

export const CREATE_PEDAL_SPAN_V1 = "CREATE_PEDAL_SPAN_V1" as const;
export const REMOVE_PEDAL_SPAN_V1 = "REMOVE_PEDAL_SPAN_V1" as const;
export const UPDATE_PEDAL_RANGE_V1 = "UPDATE_PEDAL_RANGE_V1" as const;
export const SET_PEDAL_KIND_V1 = "SET_PEDAL_KIND_V1" as const;
export const SET_PEDAL_STYLE_V1 = "SET_PEDAL_STYLE_V1" as const;
export const ADD_PEDAL_CHANGE_V1 = "ADD_PEDAL_CHANGE_V1" as const;
export const REMOVE_PEDAL_CHANGE_V1 = "REMOVE_PEDAL_CHANGE_V1" as const;

export const CREATE_OTTAVA_SPAN_V1 = "CREATE_OTTAVA_SPAN_V1" as const;
export const REMOVE_OTTAVA_SPAN_V1 = "REMOVE_OTTAVA_SPAN_V1" as const;
export const UPDATE_OTTAVA_RANGE_V1 = "UPDATE_OTTAVA_RANGE_V1" as const;
export const SET_OTTAVA_KIND_V1 = "SET_OTTAVA_KIND_V1" as const;
export const SET_OTTAVA_PLACEMENT_V1 = "SET_OTTAVA_PLACEMENT_V1" as const;
export const SET_OTTAVA_TEXT_V1 = "SET_OTTAVA_TEXT_V1" as const;

export const ADD_SINGLE_EVENT_TREMOLO_V1 = "ADD_SINGLE_EVENT_TREMOLO_V1" as const;
export const REMOVE_SINGLE_EVENT_TREMOLO_V1 =
  "REMOVE_SINGLE_EVENT_TREMOLO_V1" as const;
export const SET_TREMOLO_STROKES_V1 = "SET_TREMOLO_STROKES_V1" as const;
export const CREATE_BETWEEN_EVENT_TREMOLO_V1 =
  "CREATE_BETWEEN_EVENT_TREMOLO_V1" as const;
export const REMOVE_BETWEEN_EVENT_TREMOLO_V1 =
  "REMOVE_BETWEEN_EVENT_TREMOLO_V1" as const;

export const FULL_SCORE_PEDAL_OTTAVA_TREMOLO_COMMAND_VERSION = 1 as const;

export const FULL_SCORE_PEDAL_OTTAVA_TREMOLO_HANDLER_CAPABILITIES: EditCommandHandlerCapabilities =
  {
    allowedSources: ["fullScore", "currentPart", "system"],
    allowedSurfaces: ["fullScore", "currentPart", "headless"],
    requiresActiveInstrument: false,
    headlessSafe: true,
  };

type CreatePedalSpanPayloadV1 = {
  kind: PedalKind;
  start: PedalAnchorInput;
  end: PedalAnchorInput;
  style?: PedalStyle;
};

type RemovePedalSpanPayloadV1 = { pedalId: string };

type UpdatePedalRangePayloadV1 = {
  pedalId: string;
  start?: PedalAnchorInput | null;
  end?: PedalAnchorInput | null;
};

type SetPedalKindPayloadV1 = { pedalId: string; kind: PedalKind };

type SetPedalStylePayloadV1 = { pedalId: string; style: PedalStyle };

type AddPedalChangePayloadV1 = {
  pedalId: string;
  change: PedalAnchorInput;
};

type RemovePedalChangePayloadV1 = {
  pedalId: string;
  changeIndex: number;
};

type CreateOttavaSpanPayloadV1 = {
  kind: OttavaKind;
  start: OttavaAnchorInput;
  end: OttavaAnchorInput;
  placement?: OttavaPlacement;
  text?: string;
};

type RemoveOttavaSpanPayloadV1 = { ottavaId: string };

type UpdateOttavaRangePayloadV1 = {
  ottavaId: string;
  start?: OttavaAnchorInput | null;
  end?: OttavaAnchorInput | null;
};

type SetOttavaKindPayloadV1 = { ottavaId: string; kind: OttavaKind };

type SetOttavaPlacementPayloadV1 = {
  ottavaId: string;
  placement: OttavaPlacement;
};

type SetOttavaTextPayloadV1 = { ottavaId: string; text: string };

type TremoloPayloadBaseV1 = {
  noteIds: readonly string[];
  instrumentId: string;
  voiceDefinitions: readonly NotationVoiceDefinition[];
  measureBeats?: number;
};

type AddSingleEventTremoloPayloadV1 = TremoloPayloadBaseV1 & {
  strokes: TremoloStrokes;
};

type RemoveSingleEventTremoloPayloadV1 = {
  tremoloId?: string | null;
  noteIds?: readonly string[];
};

type SetTremoloStrokesPayloadV1 = {
  tremoloId: string;
  strokes: TremoloStrokes;
  noteIds?: readonly string[];
};

type CreateBetweenEventTremoloPayloadV1 = TremoloPayloadBaseV1 & {
  strokes: TremoloStrokes;
};

type RemoveBetweenEventTremoloPayloadV1 = {
  tremoloId?: string | null;
  noteIds?: readonly string[];
};

function diag(
  commandId: string,
  code: string,
  message: string,
  entityIds?: readonly string[]
): EditCommandDiagnostic {
  return {
    code,
    severity: "error",
    commandId: commandId as EditCommandDiagnostic["commandId"],
    message,
    ...(entityIds && entityIds.length > 0 ? { entityIds: [...entityIds] } : {}),
  };
}

function performanceDocumentSlice(
  context: Readonly<EditCommandContext>
): Pick<
  OrchestralScoreDocument,
  "instruments" | "staves" | "timeline" | "staffTrackMappings"
> {
  const doc = context.scoreDocument as OrchestralScoreDocument | undefined;
  if (doc?.timeline?.measures) {
    return {
      instruments: doc.instruments ?? [],
      staves: doc.staves ?? [],
      timeline: doc.timeline,
      staffTrackMappings: doc.staffTrackMappings ?? [],
    };
  }
  return {
    instruments: [],
    staves: [],
    timeline: { measures: [] },
    staffTrackMappings: [],
  };
}

function markDiagnosticsToCommand(
  commandId: string,
  diagnostics: readonly { code: string; message: string; markId?: string }[]
): EditCommandDiagnostic[] {
  return diagnostics.map((d) =>
    diag(commandId, d.code, d.message, d.markId ? [d.markId] : undefined)
  );
}

function performanceChangeSet(input: {
  engravingMarkIds: readonly string[];
  instrumentIds?: readonly InstrumentId[];
  staffIds?: readonly StaffId[];
  measureIds?: readonly MeasureId[];
}): ReturnType<typeof createEditChangeSet> {
  return createEditChangeSet({
    engravingMarkIds: input.engravingMarkIds,
    instrumentIds: [...(input.instrumentIds ?? [])],
    staffIds: [...(input.staffIds ?? [])],
    measureIds: [...(input.measureIds ?? [])],
  });
}

function spanChangeSetIds(span: {
  start: StaffPositionAnchor;
  end: StaffPositionAnchor;
}) {
  const measureIds = new Set<string>();
  measureIds.add(String(span.start.measureId));
  measureIds.add(String(span.end.measureId));
  return {
    instrumentIds: [span.start.instrumentId],
    staffIds: [span.start.staffId],
    measureIds: [...measureIds].map((id) => asMeasureId(id)),
  };
}

function performanceMarks(state: CommandBusHistoryState): PerformanceMarkState {
  return state.performanceMarks ?? emptyPerformanceMarkState();
}

function pedalSpanFromPayload(
  start: PedalAnchorInput,
  end: PedalAnchorInput,
  context: Readonly<EditCommandContext>
) {
  const doc = performanceDocumentSlice(context);
  const startResolved = resolvePedalAnchor(start, doc);
  const endResolved = resolvePedalAnchor(end, doc);
  if (!startResolved.anchor || !endResolved.anchor) return null;
  return { start: startResolved.anchor, end: endResolved.anchor };
}

function ottavaSpanFromPayload(
  start: OttavaAnchorInput,
  end: OttavaAnchorInput,
  context: Readonly<EditCommandContext>
) {
  const doc = performanceDocumentSlice(context);
  const startResolved = resolveOttavaAnchor(start, doc);
  const endResolved = resolveOttavaAnchor(end, doc);
  if (!startResolved.anchor || !endResolved.anchor) return null;
  return { start: startResolved.anchor, end: endResolved.anchor };
}

export const createPedalSpanV1Handler: EditCommandHandler<
  CommandBusHistoryState,
  EditCommandEnvelope<typeof CREATE_PEDAL_SPAN_V1, CreatePedalSpanPayloadV1>
> = {
  type: CREATE_PEDAL_SPAN_V1,
  version: FULL_SCORE_PEDAL_OTTAVA_TREMOLO_COMMAND_VERSION,
  capabilities: FULL_SCORE_PEDAL_OTTAVA_TREMOLO_HANDLER_CAPABILITIES,

  validate(state, command, context) {
    if (!isSupportedPedalKind(command.payload.kind)) {
      return [
        diag(
          String(command.id),
          "PEDAL_KIND_UNSUPPORTED",
          `Unsupported pedal kind: ${String(command.payload.kind)}`
        ),
      ];
    }
    const result = createPedalSpan({
      kind: command.payload.kind,
      start: command.payload.start,
      end: command.payload.end,
      performanceMarks: performanceMarks(state),
      document: performanceDocumentSlice(context),
      style: command.payload.style,
    });
    return markDiagnosticsToCommand(String(command.id), result.diagnostics);
  },

  execute(state, command, context) {
    const result = createPedalSpan({
      kind: command.payload.kind,
      start: command.payload.start,
      end: command.payload.end,
      performanceMarks: performanceMarks(state),
      document: performanceDocumentSlice(context),
      style: command.payload.style,
    });
    if (!result.changed) {
      return rejectedEditResult(
        state,
        markDiagnosticsToCommand(String(command.id), result.diagnostics)
      );
    }
    const span = pedalSpanFromPayload(
      command.payload.start,
      command.payload.end,
      context
    );
    return appliedEditResult(
      { ...state, performanceMarks: result.performanceMarks },
      performanceChangeSet({
        engravingMarkIds: result.changedPedalIds,
        ...(span ? spanChangeSetIds(span) : {}),
      }),
      markDiagnosticsToCommand(String(command.id), result.diagnostics)
    );
  },
};

export const removePedalSpanV1Handler: EditCommandHandler<
  CommandBusHistoryState,
  EditCommandEnvelope<typeof REMOVE_PEDAL_SPAN_V1, RemovePedalSpanPayloadV1>
> = {
  type: REMOVE_PEDAL_SPAN_V1,
  version: FULL_SCORE_PEDAL_OTTAVA_TREMOLO_COMMAND_VERSION,
  capabilities: FULL_SCORE_PEDAL_OTTAVA_TREMOLO_HANDLER_CAPABILITIES,

  validate(state, command) {
    const result = removePedalSpan({
      pedalId: command.payload.pedalId,
      performanceMarks: performanceMarks(state),
    });
    return markDiagnosticsToCommand(String(command.id), result.diagnostics);
  },

  execute(state, command) {
    const before = performanceMarks(state);
    const existing = before.pedals[String(command.payload.pedalId)];
    const result = removePedalSpan({
      pedalId: command.payload.pedalId,
      performanceMarks: before,
    });
    if (!result.changed) {
      return rejectedEditResult(
        state,
        markDiagnosticsToCommand(String(command.id), result.diagnostics)
      );
    }
    return appliedEditResult(
      { ...state, performanceMarks: result.performanceMarks },
      performanceChangeSet({
        engravingMarkIds: result.changedPedalIds,
        ...(existing
          ? spanChangeSetIds({ start: existing.start, end: existing.end })
          : {}),
      }),
      markDiagnosticsToCommand(String(command.id), result.diagnostics)
    );
  },
};

export const updatePedalRangeV1Handler: EditCommandHandler<
  CommandBusHistoryState,
  EditCommandEnvelope<typeof UPDATE_PEDAL_RANGE_V1, UpdatePedalRangePayloadV1>
> = {
  type: UPDATE_PEDAL_RANGE_V1,
  version: FULL_SCORE_PEDAL_OTTAVA_TREMOLO_COMMAND_VERSION,
  capabilities: FULL_SCORE_PEDAL_OTTAVA_TREMOLO_HANDLER_CAPABILITIES,

  validate(state, command, context) {
    const result = updatePedalRange({
      pedalId: command.payload.pedalId,
      start: command.payload.start,
      end: command.payload.end,
      performanceMarks: performanceMarks(state),
      document: performanceDocumentSlice(context),
    });
    return markDiagnosticsToCommand(String(command.id), result.diagnostics);
  },

  execute(state, command, context) {
    const before = performanceMarks(state);
    const existing = before.pedals[String(command.payload.pedalId)];
    const result = updatePedalRange({
      pedalId: command.payload.pedalId,
      start: command.payload.start,
      end: command.payload.end,
      performanceMarks: before,
      document: performanceDocumentSlice(context),
    });
    if (!result.changed) {
      return rejectedEditResult(
        state,
        markDiagnosticsToCommand(String(command.id), result.diagnostics)
      );
    }
    const updated = result.performanceMarks.pedals[String(result.selectedPedalId ?? command.payload.pedalId)] ?? existing;
    return appliedEditResult(
      { ...state, performanceMarks: result.performanceMarks },
      performanceChangeSet({
        engravingMarkIds: result.changedPedalIds,
        ...(updated
          ? spanChangeSetIds({ start: updated.start, end: updated.end })
          : existing
            ? spanChangeSetIds({ start: existing.start, end: existing.end })
            : {}),
      }),
      markDiagnosticsToCommand(String(command.id), result.diagnostics)
    );
  },
};

export const setPedalKindV1Handler: EditCommandHandler<
  CommandBusHistoryState,
  EditCommandEnvelope<typeof SET_PEDAL_KIND_V1, SetPedalKindPayloadV1>
> = {
  type: SET_PEDAL_KIND_V1,
  version: FULL_SCORE_PEDAL_OTTAVA_TREMOLO_COMMAND_VERSION,
  capabilities: FULL_SCORE_PEDAL_OTTAVA_TREMOLO_HANDLER_CAPABILITIES,

  validate(state, command, context) {
    if (!isSupportedPedalKind(command.payload.kind)) {
      return [
        diag(
          String(command.id),
          "PEDAL_KIND_UNSUPPORTED",
          `Unsupported pedal kind: ${String(command.payload.kind)}`
        ),
      ];
    }
    const result = setPedalKind({
      pedalId: command.payload.pedalId,
      kind: command.payload.kind,
      performanceMarks: performanceMarks(state),
      document: performanceDocumentSlice(context),
    });
    return markDiagnosticsToCommand(String(command.id), result.diagnostics);
  },

  execute(state, command, context) {
    const before = performanceMarks(state);
    const existing = before.pedals[String(command.payload.pedalId)];
    const result = setPedalKind({
      pedalId: command.payload.pedalId,
      kind: command.payload.kind,
      performanceMarks: before,
      document: performanceDocumentSlice(context),
    });
    if (!result.changed) {
      return rejectedEditResult(
        state,
        markDiagnosticsToCommand(String(command.id), result.diagnostics)
      );
    }
    const updated =
      result.performanceMarks.pedals[String(result.selectedPedalId ?? command.payload.pedalId)] ??
      existing;
    return appliedEditResult(
      { ...state, performanceMarks: result.performanceMarks },
      performanceChangeSet({
        engravingMarkIds: result.changedPedalIds,
        ...(updated
          ? spanChangeSetIds({ start: updated.start, end: updated.end })
          : {}),
      }),
      markDiagnosticsToCommand(String(command.id), result.diagnostics)
    );
  },
};

export const setPedalStyleV1Handler: EditCommandHandler<
  CommandBusHistoryState,
  EditCommandEnvelope<typeof SET_PEDAL_STYLE_V1, SetPedalStylePayloadV1>
> = {
  type: SET_PEDAL_STYLE_V1,
  version: FULL_SCORE_PEDAL_OTTAVA_TREMOLO_COMMAND_VERSION,
  capabilities: FULL_SCORE_PEDAL_OTTAVA_TREMOLO_HANDLER_CAPABILITIES,

  validate(state, command) {
    if (!isSupportedPedalStyle(command.payload.style)) {
      return [
        diag(
          String(command.id),
          "PEDAL_STYLE_UNSUPPORTED",
          `Unsupported pedal style: ${String(command.payload.style)}`
        ),
      ];
    }
    const result = setPedalStyle({
      pedalId: command.payload.pedalId,
      style: command.payload.style,
      performanceMarks: performanceMarks(state),
    });
    return markDiagnosticsToCommand(String(command.id), result.diagnostics);
  },

  execute(state, command) {
    const before = performanceMarks(state);
    const existing = before.pedals[String(command.payload.pedalId)];
    const result = setPedalStyle({
      pedalId: command.payload.pedalId,
      style: command.payload.style,
      performanceMarks: before,
    });
    if (!result.changed) {
      return rejectedEditResult(
        state,
        markDiagnosticsToCommand(String(command.id), result.diagnostics)
      );
    }
    return appliedEditResult(
      { ...state, performanceMarks: result.performanceMarks },
      performanceChangeSet({
        engravingMarkIds: result.changedPedalIds,
        ...(existing
          ? spanChangeSetIds({ start: existing.start, end: existing.end })
          : {}),
      }),
      markDiagnosticsToCommand(String(command.id), result.diagnostics)
    );
  },
};

export const addPedalChangeV1Handler: EditCommandHandler<
  CommandBusHistoryState,
  EditCommandEnvelope<typeof ADD_PEDAL_CHANGE_V1, AddPedalChangePayloadV1>
> = {
  type: ADD_PEDAL_CHANGE_V1,
  version: FULL_SCORE_PEDAL_OTTAVA_TREMOLO_COMMAND_VERSION,
  capabilities: FULL_SCORE_PEDAL_OTTAVA_TREMOLO_HANDLER_CAPABILITIES,

  validate(state, command, context) {
    const result = addPedalChange({
      pedalId: command.payload.pedalId,
      change: command.payload.change,
      performanceMarks: performanceMarks(state),
      document: performanceDocumentSlice(context),
    });
    return markDiagnosticsToCommand(String(command.id), result.diagnostics);
  },

  execute(state, command, context) {
    const before = performanceMarks(state);
    const existing = before.pedals[String(command.payload.pedalId)];
    const result = addPedalChange({
      pedalId: command.payload.pedalId,
      change: command.payload.change,
      performanceMarks: before,
      document: performanceDocumentSlice(context),
    });
    if (!result.changed) {
      return rejectedEditResult(
        state,
        markDiagnosticsToCommand(String(command.id), result.diagnostics)
      );
    }
    const updated =
      result.performanceMarks.pedals[String(result.selectedPedalId ?? command.payload.pedalId)] ??
      existing;
    return appliedEditResult(
      { ...state, performanceMarks: result.performanceMarks },
      performanceChangeSet({
        engravingMarkIds: result.changedPedalIds,
        ...(updated
          ? spanChangeSetIds({ start: updated.start, end: updated.end })
          : {}),
      }),
      markDiagnosticsToCommand(String(command.id), result.diagnostics)
    );
  },
};

export const removePedalChangeV1Handler: EditCommandHandler<
  CommandBusHistoryState,
  EditCommandEnvelope<
    typeof REMOVE_PEDAL_CHANGE_V1,
    RemovePedalChangePayloadV1
  >
> = {
  type: REMOVE_PEDAL_CHANGE_V1,
  version: FULL_SCORE_PEDAL_OTTAVA_TREMOLO_COMMAND_VERSION,
  capabilities: FULL_SCORE_PEDAL_OTTAVA_TREMOLO_HANDLER_CAPABILITIES,

  validate(state, command) {
    const result = removePedalChange({
      pedalId: command.payload.pedalId,
      changeIndex: command.payload.changeIndex,
      performanceMarks: performanceMarks(state),
    });
    return markDiagnosticsToCommand(String(command.id), result.diagnostics);
  },

  execute(state, command) {
    const before = performanceMarks(state);
    const existing = before.pedals[String(command.payload.pedalId)];
    const result = removePedalChange({
      pedalId: command.payload.pedalId,
      changeIndex: command.payload.changeIndex,
      performanceMarks: before,
    });
    if (!result.changed) {
      return rejectedEditResult(
        state,
        markDiagnosticsToCommand(String(command.id), result.diagnostics)
      );
    }
    const updated =
      result.performanceMarks.pedals[String(result.selectedPedalId ?? command.payload.pedalId)] ??
      existing;
    return appliedEditResult(
      { ...state, performanceMarks: result.performanceMarks },
      performanceChangeSet({
        engravingMarkIds: result.changedPedalIds,
        ...(updated
          ? spanChangeSetIds({ start: updated.start, end: updated.end })
          : {}),
      }),
      markDiagnosticsToCommand(String(command.id), result.diagnostics)
    );
  },
};

export const createOttavaSpanV1Handler: EditCommandHandler<
  CommandBusHistoryState,
  EditCommandEnvelope<typeof CREATE_OTTAVA_SPAN_V1, CreateOttavaSpanPayloadV1>
> = {
  type: CREATE_OTTAVA_SPAN_V1,
  version: FULL_SCORE_PEDAL_OTTAVA_TREMOLO_COMMAND_VERSION,
  capabilities: FULL_SCORE_PEDAL_OTTAVA_TREMOLO_HANDLER_CAPABILITIES,

  validate(state, command, context) {
    if (!isSupportedOttavaKind(command.payload.kind)) {
      return [
        diag(
          String(command.id),
          "OTTAVA_KIND_UNSUPPORTED",
          `Unsupported ottava kind: ${String(command.payload.kind)}`
        ),
      ];
    }
    const result = createOttavaSpan({
      kind: command.payload.kind,
      start: command.payload.start,
      end: command.payload.end,
      performanceMarks: performanceMarks(state),
      document: performanceDocumentSlice(context),
      placement: command.payload.placement,
      text: command.payload.text,
    });
    return markDiagnosticsToCommand(String(command.id), result.diagnostics);
  },

  execute(state, command, context) {
    const result = createOttavaSpan({
      kind: command.payload.kind,
      start: command.payload.start,
      end: command.payload.end,
      performanceMarks: performanceMarks(state),
      document: performanceDocumentSlice(context),
      placement: command.payload.placement,
      text: command.payload.text,
    });
    if (!result.changed) {
      return rejectedEditResult(
        state,
        markDiagnosticsToCommand(String(command.id), result.diagnostics)
      );
    }
    const span = ottavaSpanFromPayload(
      command.payload.start,
      command.payload.end,
      context
    );
    return appliedEditResult(
      { ...state, performanceMarks: result.performanceMarks },
      performanceChangeSet({
        engravingMarkIds: result.changedOttavaIds,
        ...(span ? spanChangeSetIds(span) : {}),
      }),
      markDiagnosticsToCommand(String(command.id), result.diagnostics)
    );
  },
};

export const removeOttavaSpanV1Handler: EditCommandHandler<
  CommandBusHistoryState,
  EditCommandEnvelope<typeof REMOVE_OTTAVA_SPAN_V1, RemoveOttavaSpanPayloadV1>
> = {
  type: REMOVE_OTTAVA_SPAN_V1,
  version: FULL_SCORE_PEDAL_OTTAVA_TREMOLO_COMMAND_VERSION,
  capabilities: FULL_SCORE_PEDAL_OTTAVA_TREMOLO_HANDLER_CAPABILITIES,

  validate(state, command) {
    const result = removeOttavaSpan({
      ottavaId: command.payload.ottavaId,
      performanceMarks: performanceMarks(state),
    });
    return markDiagnosticsToCommand(String(command.id), result.diagnostics);
  },

  execute(state, command) {
    const before = performanceMarks(state);
    const existing = before.ottavas[String(command.payload.ottavaId)];
    const result = removeOttavaSpan({
      ottavaId: command.payload.ottavaId,
      performanceMarks: before,
    });
    if (!result.changed) {
      return rejectedEditResult(
        state,
        markDiagnosticsToCommand(String(command.id), result.diagnostics)
      );
    }
    return appliedEditResult(
      { ...state, performanceMarks: result.performanceMarks },
      performanceChangeSet({
        engravingMarkIds: result.changedOttavaIds,
        ...(existing
          ? spanChangeSetIds({ start: existing.start, end: existing.end })
          : {}),
      }),
      markDiagnosticsToCommand(String(command.id), result.diagnostics)
    );
  },
};

export const updateOttavaRangeV1Handler: EditCommandHandler<
  CommandBusHistoryState,
  EditCommandEnvelope<
    typeof UPDATE_OTTAVA_RANGE_V1,
    UpdateOttavaRangePayloadV1
  >
> = {
  type: UPDATE_OTTAVA_RANGE_V1,
  version: FULL_SCORE_PEDAL_OTTAVA_TREMOLO_COMMAND_VERSION,
  capabilities: FULL_SCORE_PEDAL_OTTAVA_TREMOLO_HANDLER_CAPABILITIES,

  validate(state, command, context) {
    const result = updateOttavaRange({
      ottavaId: command.payload.ottavaId,
      start: command.payload.start,
      end: command.payload.end,
      performanceMarks: performanceMarks(state),
      document: performanceDocumentSlice(context),
    });
    return markDiagnosticsToCommand(String(command.id), result.diagnostics);
  },

  execute(state, command, context) {
    const before = performanceMarks(state);
    const existing = before.ottavas[String(command.payload.ottavaId)];
    const result = updateOttavaRange({
      ottavaId: command.payload.ottavaId,
      start: command.payload.start,
      end: command.payload.end,
      performanceMarks: before,
      document: performanceDocumentSlice(context),
    });
    if (!result.changed) {
      return rejectedEditResult(
        state,
        markDiagnosticsToCommand(String(command.id), result.diagnostics)
      );
    }
    const updated =
      result.performanceMarks.ottavas[String(result.selectedOttavaId ?? command.payload.ottavaId)] ??
      existing;
    return appliedEditResult(
      { ...state, performanceMarks: result.performanceMarks },
      performanceChangeSet({
        engravingMarkIds: result.changedOttavaIds,
        ...(updated
          ? spanChangeSetIds({ start: updated.start, end: updated.end })
          : existing
            ? spanChangeSetIds({ start: existing.start, end: existing.end })
            : {}),
      }),
      markDiagnosticsToCommand(String(command.id), result.diagnostics)
    );
  },
};

export const setOttavaKindV1Handler: EditCommandHandler<
  CommandBusHistoryState,
  EditCommandEnvelope<typeof SET_OTTAVA_KIND_V1, SetOttavaKindPayloadV1>
> = {
  type: SET_OTTAVA_KIND_V1,
  version: FULL_SCORE_PEDAL_OTTAVA_TREMOLO_COMMAND_VERSION,
  capabilities: FULL_SCORE_PEDAL_OTTAVA_TREMOLO_HANDLER_CAPABILITIES,

  validate(state, command, context) {
    if (!isSupportedOttavaKind(command.payload.kind)) {
      return [
        diag(
          String(command.id),
          "OTTAVA_KIND_UNSUPPORTED",
          `Unsupported ottava kind: ${String(command.payload.kind)}`
        ),
      ];
    }
    const result = setOttavaKind({
      ottavaId: command.payload.ottavaId,
      kind: command.payload.kind,
      performanceMarks: performanceMarks(state),
      document: performanceDocumentSlice(context),
    });
    return markDiagnosticsToCommand(String(command.id), result.diagnostics);
  },

  execute(state, command, context) {
    const before = performanceMarks(state);
    const existing = before.ottavas[String(command.payload.ottavaId)];
    const result = setOttavaKind({
      ottavaId: command.payload.ottavaId,
      kind: command.payload.kind,
      performanceMarks: before,
      document: performanceDocumentSlice(context),
    });
    if (!result.changed) {
      return rejectedEditResult(
        state,
        markDiagnosticsToCommand(String(command.id), result.diagnostics)
      );
    }
    const updated =
      result.performanceMarks.ottavas[String(result.selectedOttavaId ?? command.payload.ottavaId)] ??
      existing;
    return appliedEditResult(
      { ...state, performanceMarks: result.performanceMarks },
      performanceChangeSet({
        engravingMarkIds: result.changedOttavaIds,
        ...(updated
          ? spanChangeSetIds({ start: updated.start, end: updated.end })
          : {}),
      }),
      markDiagnosticsToCommand(String(command.id), result.diagnostics)
    );
  },
};

export const setOttavaPlacementV1Handler: EditCommandHandler<
  CommandBusHistoryState,
  EditCommandEnvelope<
    typeof SET_OTTAVA_PLACEMENT_V1,
    SetOttavaPlacementPayloadV1
  >
> = {
  type: SET_OTTAVA_PLACEMENT_V1,
  version: FULL_SCORE_PEDAL_OTTAVA_TREMOLO_COMMAND_VERSION,
  capabilities: FULL_SCORE_PEDAL_OTTAVA_TREMOLO_HANDLER_CAPABILITIES,

  validate(state, command) {
    if (!isSupportedOttavaPlacement(command.payload.placement)) {
      return [
        diag(
          String(command.id),
          "OTTAVA_PLACEMENT_UNSUPPORTED",
          `Unsupported ottava placement: ${String(command.payload.placement)}`
        ),
      ];
    }
    const result = setOttavaPlacement({
      ottavaId: command.payload.ottavaId,
      placement: command.payload.placement,
      performanceMarks: performanceMarks(state),
    });
    return markDiagnosticsToCommand(String(command.id), result.diagnostics);
  },

  execute(state, command) {
    const before = performanceMarks(state);
    const existing = before.ottavas[String(command.payload.ottavaId)];
    const result = setOttavaPlacement({
      ottavaId: command.payload.ottavaId,
      placement: command.payload.placement,
      performanceMarks: before,
    });
    if (!result.changed) {
      return rejectedEditResult(
        state,
        markDiagnosticsToCommand(String(command.id), result.diagnostics)
      );
    }
    return appliedEditResult(
      { ...state, performanceMarks: result.performanceMarks },
      performanceChangeSet({
        engravingMarkIds: result.changedOttavaIds,
        ...(existing
          ? spanChangeSetIds({ start: existing.start, end: existing.end })
          : {}),
      }),
      markDiagnosticsToCommand(String(command.id), result.diagnostics)
    );
  },
};

export const setOttavaTextV1Handler: EditCommandHandler<
  CommandBusHistoryState,
  EditCommandEnvelope<typeof SET_OTTAVA_TEXT_V1, SetOttavaTextPayloadV1>
> = {
  type: SET_OTTAVA_TEXT_V1,
  version: FULL_SCORE_PEDAL_OTTAVA_TREMOLO_COMMAND_VERSION,
  capabilities: FULL_SCORE_PEDAL_OTTAVA_TREMOLO_HANDLER_CAPABILITIES,

  validate(state, command) {
    const result = setOttavaText({
      ottavaId: command.payload.ottavaId,
      text: command.payload.text,
      performanceMarks: performanceMarks(state),
    });
    return markDiagnosticsToCommand(String(command.id), result.diagnostics);
  },

  execute(state, command) {
    const before = performanceMarks(state);
    const existing = before.ottavas[String(command.payload.ottavaId)];
    const result = setOttavaText({
      ottavaId: command.payload.ottavaId,
      text: command.payload.text,
      performanceMarks: before,
    });
    if (!result.changed) {
      return rejectedEditResult(
        state,
        markDiagnosticsToCommand(String(command.id), result.diagnostics)
      );
    }
    return appliedEditResult(
      { ...state, performanceMarks: result.performanceMarks },
      performanceChangeSet({
        engravingMarkIds: result.changedOttavaIds,
        ...(existing
          ? spanChangeSetIds({ start: existing.start, end: existing.end })
          : {}),
      }),
      markDiagnosticsToCommand(String(command.id), result.diagnostics)
    );
  },
};

export const addSingleEventTremoloV1Handler: EditCommandHandler<
  CommandBusHistoryState,
  EditCommandEnvelope<
    typeof ADD_SINGLE_EVENT_TREMOLO_V1,
    AddSingleEventTremoloPayloadV1
  >
> = {
  type: ADD_SINGLE_EVENT_TREMOLO_V1,
  version: FULL_SCORE_PEDAL_OTTAVA_TREMOLO_COMMAND_VERSION,
  capabilities: FULL_SCORE_PEDAL_OTTAVA_TREMOLO_HANDLER_CAPABILITIES,

  validate(state, command, context) {
    if (!isSupportedTremoloStrokes(command.payload.strokes)) {
      return [
        diag(
          String(command.id),
          "TREMOLO_STROKES_UNSUPPORTED",
          `Unsupported tremolo strokes: ${String(command.payload.strokes)}`
        ),
      ];
    }
    const result = addSingleEventTremolo({
      noteIds: command.payload.noteIds,
      strokes: command.payload.strokes,
      instrumentId: command.payload.instrumentId,
      tracks: state.tracks,
      noteRouting: state.noteRouting,
      voiceRouting: state.voiceRouting ?? emptyVoiceRoutingState(),
      voiceDefinitions: command.payload.voiceDefinitions,
      performanceMarks: performanceMarks(state),
      document: performanceDocumentSlice(context),
      measureBeats: command.payload.measureBeats ?? context.measureBeats,
    });
    return markDiagnosticsToCommand(String(command.id), result.diagnostics);
  },

  execute(state, command, context) {
    const result = addSingleEventTremolo({
      noteIds: command.payload.noteIds,
      strokes: command.payload.strokes,
      instrumentId: command.payload.instrumentId,
      tracks: state.tracks,
      noteRouting: state.noteRouting,
      voiceRouting: state.voiceRouting ?? emptyVoiceRoutingState(),
      voiceDefinitions: command.payload.voiceDefinitions,
      performanceMarks: performanceMarks(state),
      document: performanceDocumentSlice(context),
      measureBeats: command.payload.measureBeats ?? context.measureBeats,
    });
    if (!result.changed) {
      return rejectedEditResult(
        state,
        markDiagnosticsToCommand(String(command.id), result.diagnostics)
      );
    }
    return appliedEditResult(
      { ...state, performanceMarks: result.performanceMarks },
      performanceChangeSet({ engravingMarkIds: result.changedTremoloIds }),
      markDiagnosticsToCommand(String(command.id), result.diagnostics)
    );
  },
};

export const removeSingleEventTremoloV1Handler: EditCommandHandler<
  CommandBusHistoryState,
  EditCommandEnvelope<
    typeof REMOVE_SINGLE_EVENT_TREMOLO_V1,
    RemoveSingleEventTremoloPayloadV1
  >
> = {
  type: REMOVE_SINGLE_EVENT_TREMOLO_V1,
  version: FULL_SCORE_PEDAL_OTTAVA_TREMOLO_COMMAND_VERSION,
  capabilities: FULL_SCORE_PEDAL_OTTAVA_TREMOLO_HANDLER_CAPABILITIES,

  validate(state, command) {
    const result = removeSingleEventTremolo({
      tremoloId: command.payload.tremoloId,
      noteIds: command.payload.noteIds,
      performanceMarks: performanceMarks(state),
    });
    return markDiagnosticsToCommand(String(command.id), result.diagnostics);
  },

  execute(state, command) {
    const result = removeSingleEventTremolo({
      tremoloId: command.payload.tremoloId,
      noteIds: command.payload.noteIds,
      performanceMarks: performanceMarks(state),
    });
    if (!result.changed) {
      return rejectedEditResult(
        state,
        markDiagnosticsToCommand(String(command.id), result.diagnostics)
      );
    }
    return appliedEditResult(
      { ...state, performanceMarks: result.performanceMarks },
      performanceChangeSet({ engravingMarkIds: result.changedTremoloIds }),
      markDiagnosticsToCommand(String(command.id), result.diagnostics)
    );
  },
};

export const setTremoloStrokesV1Handler: EditCommandHandler<
  CommandBusHistoryState,
  EditCommandEnvelope<typeof SET_TREMOLO_STROKES_V1, SetTremoloStrokesPayloadV1>
> = {
  type: SET_TREMOLO_STROKES_V1,
  version: FULL_SCORE_PEDAL_OTTAVA_TREMOLO_COMMAND_VERSION,
  capabilities: FULL_SCORE_PEDAL_OTTAVA_TREMOLO_HANDLER_CAPABILITIES,

  validate(state, command) {
    if (!isSupportedTremoloStrokes(command.payload.strokes)) {
      return [
        diag(
          String(command.id),
          "TREMOLO_STROKES_UNSUPPORTED",
          `Unsupported tremolo strokes: ${String(command.payload.strokes)}`
        ),
      ];
    }
    const marks = performanceMarks(state);
    const existing = marks.tremolos[String(command.payload.tremoloId)];
    if (!existing) {
      return [
        diag(
          String(command.id),
          "TREMOLO_TARGET_MISSING",
          "Tremolo mark not found",
          [command.payload.tremoloId]
        ),
      ];
    }
    const result =
      existing.mark === "singleTremolo"
        ? setSingleEventTremoloStrokes({
            tremoloId: command.payload.tremoloId,
            strokes: command.payload.strokes,
            noteIds: command.payload.noteIds,
            performanceMarks: marks,
          })
        : setBetweenEventTremoloStrokes({
            tremoloId: command.payload.tremoloId,
            strokes: command.payload.strokes,
            noteIds: command.payload.noteIds,
            performanceMarks: marks,
          });
    return markDiagnosticsToCommand(String(command.id), result.diagnostics);
  },

  execute(state, command) {
    const marks = performanceMarks(state);
    const existing = marks.tremolos[String(command.payload.tremoloId)];
    if (!existing) {
      return rejectedEditResult(state, [
        diag(
          String(command.id),
          "TREMOLO_TARGET_MISSING",
          "Tremolo mark not found",
          [command.payload.tremoloId]
        ),
      ]);
    }
    const result =
      existing.mark === "singleTremolo"
        ? setSingleEventTremoloStrokes({
            tremoloId: command.payload.tremoloId,
            strokes: command.payload.strokes,
            noteIds: command.payload.noteIds,
            performanceMarks: marks,
          })
        : setBetweenEventTremoloStrokes({
            tremoloId: command.payload.tremoloId,
            strokes: command.payload.strokes,
            noteIds: command.payload.noteIds,
            performanceMarks: marks,
          });
    if (!result.changed) {
      return rejectedEditResult(
        state,
        markDiagnosticsToCommand(String(command.id), result.diagnostics)
      );
    }
    return appliedEditResult(
      { ...state, performanceMarks: result.performanceMarks },
      performanceChangeSet({ engravingMarkIds: result.changedTremoloIds }),
      markDiagnosticsToCommand(String(command.id), result.diagnostics)
    );
  },
};

export const createBetweenEventTremoloV1Handler: EditCommandHandler<
  CommandBusHistoryState,
  EditCommandEnvelope<
    typeof CREATE_BETWEEN_EVENT_TREMOLO_V1,
    CreateBetweenEventTremoloPayloadV1
  >
> = {
  type: CREATE_BETWEEN_EVENT_TREMOLO_V1,
  version: FULL_SCORE_PEDAL_OTTAVA_TREMOLO_COMMAND_VERSION,
  capabilities: FULL_SCORE_PEDAL_OTTAVA_TREMOLO_HANDLER_CAPABILITIES,

  validate(state, command, context) {
    if (!isSupportedTremoloStrokes(command.payload.strokes)) {
      return [
        diag(
          String(command.id),
          "TREMOLO_STROKES_UNSUPPORTED",
          `Unsupported tremolo strokes: ${String(command.payload.strokes)}`
        ),
      ];
    }
    const result = createBetweenEventTremolo({
      noteIds: command.payload.noteIds,
      strokes: command.payload.strokes,
      instrumentId: command.payload.instrumentId,
      tracks: state.tracks,
      noteRouting: state.noteRouting,
      voiceRouting: state.voiceRouting ?? emptyVoiceRoutingState(),
      voiceDefinitions: command.payload.voiceDefinitions,
      performanceMarks: performanceMarks(state),
      document: performanceDocumentSlice(context),
      measureBeats: command.payload.measureBeats ?? context.measureBeats,
    });
    return markDiagnosticsToCommand(String(command.id), result.diagnostics);
  },

  execute(state, command, context) {
    const result = createBetweenEventTremolo({
      noteIds: command.payload.noteIds,
      strokes: command.payload.strokes,
      instrumentId: command.payload.instrumentId,
      tracks: state.tracks,
      noteRouting: state.noteRouting,
      voiceRouting: state.voiceRouting ?? emptyVoiceRoutingState(),
      voiceDefinitions: command.payload.voiceDefinitions,
      performanceMarks: performanceMarks(state),
      document: performanceDocumentSlice(context),
      measureBeats: command.payload.measureBeats ?? context.measureBeats,
    });
    if (!result.changed) {
      return rejectedEditResult(
        state,
        markDiagnosticsToCommand(String(command.id), result.diagnostics)
      );
    }
    return appliedEditResult(
      { ...state, performanceMarks: result.performanceMarks },
      performanceChangeSet({ engravingMarkIds: result.changedTremoloIds }),
      markDiagnosticsToCommand(String(command.id), result.diagnostics)
    );
  },
};

export const removeBetweenEventTremoloV1Handler: EditCommandHandler<
  CommandBusHistoryState,
  EditCommandEnvelope<
    typeof REMOVE_BETWEEN_EVENT_TREMOLO_V1,
    RemoveBetweenEventTremoloPayloadV1
  >
> = {
  type: REMOVE_BETWEEN_EVENT_TREMOLO_V1,
  version: FULL_SCORE_PEDAL_OTTAVA_TREMOLO_COMMAND_VERSION,
  capabilities: FULL_SCORE_PEDAL_OTTAVA_TREMOLO_HANDLER_CAPABILITIES,

  validate(state, command) {
    const result = removeBetweenEventTremolo({
      tremoloId: command.payload.tremoloId,
      noteIds: command.payload.noteIds,
      performanceMarks: performanceMarks(state),
    });
    return markDiagnosticsToCommand(String(command.id), result.diagnostics);
  },

  execute(state, command) {
    const result = removeBetweenEventTremolo({
      tremoloId: command.payload.tremoloId,
      noteIds: command.payload.noteIds,
      performanceMarks: performanceMarks(state),
    });
    if (!result.changed) {
      return rejectedEditResult(
        state,
        markDiagnosticsToCommand(String(command.id), result.diagnostics)
      );
    }
    return appliedEditResult(
      { ...state, performanceMarks: result.performanceMarks },
      performanceChangeSet({ engravingMarkIds: result.changedTremoloIds }),
      markDiagnosticsToCommand(String(command.id), result.diagnostics)
    );
  },
};

export function registerFullScorePedalOttavaTremoloHandlers(
  registry: EditCommandRegistry<CommandBusHistoryState>
): { ok: true } | { ok: false; diagnostic: EditCommandDiagnostic } {
  const handlers = [
    createPedalSpanV1Handler,
    removePedalSpanV1Handler,
    updatePedalRangeV1Handler,
    setPedalKindV1Handler,
    setPedalStyleV1Handler,
    addPedalChangeV1Handler,
    removePedalChangeV1Handler,
    createOttavaSpanV1Handler,
    removeOttavaSpanV1Handler,
    updateOttavaRangeV1Handler,
    setOttavaKindV1Handler,
    setOttavaPlacementV1Handler,
    setOttavaTextV1Handler,
    addSingleEventTremoloV1Handler,
    removeSingleEventTremoloV1Handler,
    setTremoloStrokesV1Handler,
    createBetweenEventTremoloV1Handler,
    removeBetweenEventTremoloV1Handler,
  ] as const;
  for (const handler of handlers) {
    const result = registerEditCommandHandler(
      registry,
      handler as EditCommandHandler<
        CommandBusHistoryState,
        EditCommandEnvelope<string, unknown>
      >
    );
    if (!result.ok) return result;
  }
  return { ok: true };
}

export function createFullScorePedalOttavaTremoloRegistry(): EditCommandRegistry<CommandBusHistoryState> {
  const registry = createEditCommandRegistry<CommandBusHistoryState>();
  registerFullScorePedalOttavaTremoloHandlers(registry);
  return registry;
}
