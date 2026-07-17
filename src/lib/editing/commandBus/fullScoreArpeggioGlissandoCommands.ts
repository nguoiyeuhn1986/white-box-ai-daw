/**
 * Phase 3G.7 — Full Score arpeggio and glissando/portamento mutation command handlers.
 */

import {
  addArpeggioMark,
  removeArpeggioMark,
  setArpeggioDirection,
  setArpeggioSpansStaves,
  setArpeggioStyle,
} from "@/lib/notation/performance/arpeggioCommands";
import {
  createGlissandoRelation,
  removeGlissandoRelation,
  setGlissandoKind,
  setGlissandoLineStyle,
  setGlissandoText,
} from "@/lib/notation/performance/glissandoCommands";
import type { NotationVoiceDefinition } from "@/lib/notation/voices/types";
import { emptyVoiceRoutingState } from "@/lib/notation/voices";
import {
  emptyPerformanceMarkState,
  isSupportedArpeggioDirection,
  isSupportedArpeggioStyle,
  isSupportedGlissandoKind,
  isSupportedGlissandoLineStyle,
  isSupportedGlissandoText,
  type ArpeggioDirection,
  type ArpeggioStyle,
  type GlissandoKind,
  type GlissandoLineStyle,
  type GlissandoText,
  type PerformanceMarkState,
} from "@/types/performanceMarks";
import type {
  InstrumentId,
  MeasureId,
  OrchestralScoreDocument,
  StaffId,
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

export const ADD_ARPEGGIO_V1 = "ADD_ARPEGGIO_V1" as const;
export const REMOVE_ARPEGGIO_V1 = "REMOVE_ARPEGGIO_V1" as const;
export const SET_ARPEGGIO_DIRECTION_V1 = "SET_ARPEGGIO_DIRECTION_V1" as const;
export const SET_ARPEGGIO_STYLE_V1 = "SET_ARPEGGIO_STYLE_V1" as const;
export const SET_ARPEGGIO_SPANS_STAVES_V1 =
  "SET_ARPEGGIO_SPANS_STAVES_V1" as const;

export const CREATE_GLISSANDO_V1 = "CREATE_GLISSANDO_V1" as const;
export const REMOVE_GLISSANDO_V1 = "REMOVE_GLISSANDO_V1" as const;
export const SET_GLISSANDO_KIND_V1 = "SET_GLISSANDO_KIND_V1" as const;
export const SET_GLISSANDO_LINE_STYLE_V1 =
  "SET_GLISSANDO_LINE_STYLE_V1" as const;
export const SET_GLISSANDO_TEXT_V1 = "SET_GLISSANDO_TEXT_V1" as const;

export const FULL_SCORE_ARPEGGIO_GLISSANDO_COMMAND_VERSION = 1 as const;

export const FULL_SCORE_ARPEGGIO_GLISSANDO_HANDLER_CAPABILITIES: EditCommandHandlerCapabilities =
  {
    allowedSources: ["fullScore", "currentPart", "system"],
    allowedSurfaces: ["fullScore", "currentPart", "headless"],
    requiresActiveInstrument: false,
    headlessSafe: true,
  };

type NoteCommandPayloadBaseV1 = {
  noteIds: readonly string[];
  instrumentId: string;
  voiceDefinitions: readonly NotationVoiceDefinition[];
  measureBeats?: number;
};

type AddArpeggioPayloadV1 = NoteCommandPayloadBaseV1 & {
  style: ArpeggioStyle;
  direction?: ArpeggioDirection;
  spansStaves?: boolean;
};

type RemoveArpeggioPayloadV1 = {
  arpeggioId?: string | null;
  noteIds?: readonly string[];
};

type SetArpeggioDirectionPayloadV1 = {
  direction: ArpeggioDirection;
  arpeggioId?: string | null;
  noteIds?: readonly string[];
};

type SetArpeggioStylePayloadV1 = {
  style: ArpeggioStyle;
  arpeggioId?: string | null;
  noteIds?: readonly string[];
};

type SetArpeggioSpansStavesPayloadV1 = {
  spansStaves: boolean;
  arpeggioId?: string | null;
  noteIds?: readonly string[];
  instrumentId?: string;
};

type CreateGlissandoPayloadV1 = NoteCommandPayloadBaseV1 & {
  kind: GlissandoKind;
  lineStyle?: GlissandoLineStyle;
  text?: GlissandoText;
};

type RemoveGlissandoPayloadV1 = {
  glissandoId?: string | null;
  noteIds?: readonly string[];
};

type SetGlissandoKindPayloadV1 = {
  kind: GlissandoKind;
  glissandoId?: string | null;
  noteIds?: readonly string[];
};

type SetGlissandoLineStylePayloadV1 = {
  lineStyle: GlissandoLineStyle;
  glissandoId?: string | null;
  noteIds?: readonly string[];
};

type SetGlissandoTextPayloadV1 = {
  text: GlissandoText;
  glissandoId?: string | null;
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

function performanceMarks(state: CommandBusHistoryState): PerformanceMarkState {
  return state.performanceMarks ?? emptyPerformanceMarkState();
}

export const addArpeggioV1Handler: EditCommandHandler<
  CommandBusHistoryState,
  EditCommandEnvelope<typeof ADD_ARPEGGIO_V1, AddArpeggioPayloadV1>
> = {
  type: ADD_ARPEGGIO_V1,
  version: FULL_SCORE_ARPEGGIO_GLISSANDO_COMMAND_VERSION,
  capabilities: FULL_SCORE_ARPEGGIO_GLISSANDO_HANDLER_CAPABILITIES,

  validate(state, command, context) {
    if (!isSupportedArpeggioStyle(command.payload.style)) {
      return [
        diag(
          String(command.id),
          "ARPEGGIO_STYLE_UNSUPPORTED",
          `Unsupported arpeggio style: ${String(command.payload.style)}`
        ),
      ];
    }
    const result = addArpeggioMark({
      noteIds: command.payload.noteIds,
      style: command.payload.style,
      direction: command.payload.direction,
      spansStaves: command.payload.spansStaves,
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
    const result = addArpeggioMark({
      noteIds: command.payload.noteIds,
      style: command.payload.style,
      direction: command.payload.direction,
      spansStaves: command.payload.spansStaves,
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
      performanceChangeSet({ engravingMarkIds: result.changedArpeggioIds }),
      markDiagnosticsToCommand(String(command.id), result.diagnostics)
    );
  },
};

export const removeArpeggioV1Handler: EditCommandHandler<
  CommandBusHistoryState,
  EditCommandEnvelope<typeof REMOVE_ARPEGGIO_V1, RemoveArpeggioPayloadV1>
> = {
  type: REMOVE_ARPEGGIO_V1,
  version: FULL_SCORE_ARPEGGIO_GLISSANDO_COMMAND_VERSION,
  capabilities: FULL_SCORE_ARPEGGIO_GLISSANDO_HANDLER_CAPABILITIES,

  validate(state, command) {
    const result = removeArpeggioMark({
      arpeggioId: command.payload.arpeggioId,
      noteIds: command.payload.noteIds,
      performanceMarks: performanceMarks(state),
    });
    return markDiagnosticsToCommand(String(command.id), result.diagnostics);
  },

  execute(state, command) {
    const result = removeArpeggioMark({
      arpeggioId: command.payload.arpeggioId,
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
      performanceChangeSet({ engravingMarkIds: result.changedArpeggioIds }),
      markDiagnosticsToCommand(String(command.id), result.diagnostics)
    );
  },
};

export const setArpeggioDirectionV1Handler: EditCommandHandler<
  CommandBusHistoryState,
  EditCommandEnvelope<
    typeof SET_ARPEGGIO_DIRECTION_V1,
    SetArpeggioDirectionPayloadV1
  >
> = {
  type: SET_ARPEGGIO_DIRECTION_V1,
  version: FULL_SCORE_ARPEGGIO_GLISSANDO_COMMAND_VERSION,
  capabilities: FULL_SCORE_ARPEGGIO_GLISSANDO_HANDLER_CAPABILITIES,

  validate(state, command) {
    if (!isSupportedArpeggioDirection(command.payload.direction)) {
      return [
        diag(
          String(command.id),
          "ARPEGGIO_DIRECTION_UNSUPPORTED",
          `Unsupported arpeggio direction: ${String(command.payload.direction)}`
        ),
      ];
    }
    const result = setArpeggioDirection({
      direction: command.payload.direction,
      arpeggioId: command.payload.arpeggioId,
      noteIds: command.payload.noteIds,
      performanceMarks: performanceMarks(state),
    });
    return markDiagnosticsToCommand(String(command.id), result.diagnostics);
  },

  execute(state, command) {
    const result = setArpeggioDirection({
      direction: command.payload.direction,
      arpeggioId: command.payload.arpeggioId,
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
      performanceChangeSet({ engravingMarkIds: result.changedArpeggioIds }),
      markDiagnosticsToCommand(String(command.id), result.diagnostics)
    );
  },
};

export const setArpeggioStyleV1Handler: EditCommandHandler<
  CommandBusHistoryState,
  EditCommandEnvelope<typeof SET_ARPEGGIO_STYLE_V1, SetArpeggioStylePayloadV1>
> = {
  type: SET_ARPEGGIO_STYLE_V1,
  version: FULL_SCORE_ARPEGGIO_GLISSANDO_COMMAND_VERSION,
  capabilities: FULL_SCORE_ARPEGGIO_GLISSANDO_HANDLER_CAPABILITIES,

  validate(state, command) {
    if (!isSupportedArpeggioStyle(command.payload.style)) {
      return [
        diag(
          String(command.id),
          "ARPEGGIO_STYLE_UNSUPPORTED",
          `Unsupported arpeggio style: ${String(command.payload.style)}`
        ),
      ];
    }
    const result = setArpeggioStyle({
      style: command.payload.style,
      arpeggioId: command.payload.arpeggioId,
      noteIds: command.payload.noteIds,
      performanceMarks: performanceMarks(state),
    });
    return markDiagnosticsToCommand(String(command.id), result.diagnostics);
  },

  execute(state, command) {
    const result = setArpeggioStyle({
      style: command.payload.style,
      arpeggioId: command.payload.arpeggioId,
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
      performanceChangeSet({ engravingMarkIds: result.changedArpeggioIds }),
      markDiagnosticsToCommand(String(command.id), result.diagnostics)
    );
  },
};

export const setArpeggioSpansStavesV1Handler: EditCommandHandler<
  CommandBusHistoryState,
  EditCommandEnvelope<
    typeof SET_ARPEGGIO_SPANS_STAVES_V1,
    SetArpeggioSpansStavesPayloadV1
  >
> = {
  type: SET_ARPEGGIO_SPANS_STAVES_V1,
  version: FULL_SCORE_ARPEGGIO_GLISSANDO_COMMAND_VERSION,
  capabilities: FULL_SCORE_ARPEGGIO_GLISSANDO_HANDLER_CAPABILITIES,

  validate(state, command, context) {
    const result = setArpeggioSpansStaves({
      spansStaves: command.payload.spansStaves,
      arpeggioId: command.payload.arpeggioId,
      noteIds: command.payload.noteIds,
      performanceMarks: performanceMarks(state),
      document: performanceDocumentSlice(context),
      tracks: state.tracks,
      noteRouting: state.noteRouting,
      instrumentId: command.payload.instrumentId,
    });
    return markDiagnosticsToCommand(String(command.id), result.diagnostics);
  },

  execute(state, command, context) {
    const result = setArpeggioSpansStaves({
      spansStaves: command.payload.spansStaves,
      arpeggioId: command.payload.arpeggioId,
      noteIds: command.payload.noteIds,
      performanceMarks: performanceMarks(state),
      document: performanceDocumentSlice(context),
      tracks: state.tracks,
      noteRouting: state.noteRouting,
      instrumentId: command.payload.instrumentId,
    });
    if (!result.changed) {
      return rejectedEditResult(
        state,
        markDiagnosticsToCommand(String(command.id), result.diagnostics)
      );
    }
    return appliedEditResult(
      { ...state, performanceMarks: result.performanceMarks },
      performanceChangeSet({ engravingMarkIds: result.changedArpeggioIds }),
      markDiagnosticsToCommand(String(command.id), result.diagnostics)
    );
  },
};

export const createGlissandoV1Handler: EditCommandHandler<
  CommandBusHistoryState,
  EditCommandEnvelope<typeof CREATE_GLISSANDO_V1, CreateGlissandoPayloadV1>
> = {
  type: CREATE_GLISSANDO_V1,
  version: FULL_SCORE_ARPEGGIO_GLISSANDO_COMMAND_VERSION,
  capabilities: FULL_SCORE_ARPEGGIO_GLISSANDO_HANDLER_CAPABILITIES,

  validate(state, command, context) {
    if (!isSupportedGlissandoKind(command.payload.kind)) {
      return [
        diag(
          String(command.id),
          "GLISSANDO_KIND_UNSUPPORTED",
          `Unsupported glissando kind: ${String(command.payload.kind)}`
        ),
      ];
    }
    const result = createGlissandoRelation({
      noteIds: command.payload.noteIds,
      kind: command.payload.kind,
      lineStyle: command.payload.lineStyle,
      text: command.payload.text,
      instrumentId: command.payload.instrumentId,
      tracks: state.tracks,
      noteRouting: state.noteRouting,
      voiceRouting: state.voiceRouting ?? emptyVoiceRoutingState(),
      voiceDefinitions: command.payload.voiceDefinitions,
      performanceMarks: performanceMarks(state),
      document: performanceDocumentSlice(context),
    });
    return markDiagnosticsToCommand(String(command.id), result.diagnostics);
  },

  execute(state, command, context) {
    const result = createGlissandoRelation({
      noteIds: command.payload.noteIds,
      kind: command.payload.kind,
      lineStyle: command.payload.lineStyle,
      text: command.payload.text,
      instrumentId: command.payload.instrumentId,
      tracks: state.tracks,
      noteRouting: state.noteRouting,
      voiceRouting: state.voiceRouting ?? emptyVoiceRoutingState(),
      voiceDefinitions: command.payload.voiceDefinitions,
      performanceMarks: performanceMarks(state),
      document: performanceDocumentSlice(context),
    });
    if (!result.changed) {
      return rejectedEditResult(
        state,
        markDiagnosticsToCommand(String(command.id), result.diagnostics)
      );
    }
    return appliedEditResult(
      { ...state, performanceMarks: result.performanceMarks },
      performanceChangeSet({ engravingMarkIds: result.changedGlissandoIds }),
      markDiagnosticsToCommand(String(command.id), result.diagnostics)
    );
  },
};

export const removeGlissandoV1Handler: EditCommandHandler<
  CommandBusHistoryState,
  EditCommandEnvelope<typeof REMOVE_GLISSANDO_V1, RemoveGlissandoPayloadV1>
> = {
  type: REMOVE_GLISSANDO_V1,
  version: FULL_SCORE_ARPEGGIO_GLISSANDO_COMMAND_VERSION,
  capabilities: FULL_SCORE_ARPEGGIO_GLISSANDO_HANDLER_CAPABILITIES,

  validate(state, command) {
    const result = removeGlissandoRelation({
      glissandoId: command.payload.glissandoId,
      noteIds: command.payload.noteIds,
      performanceMarks: performanceMarks(state),
    });
    return markDiagnosticsToCommand(String(command.id), result.diagnostics);
  },

  execute(state, command) {
    const result = removeGlissandoRelation({
      glissandoId: command.payload.glissandoId,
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
      performanceChangeSet({ engravingMarkIds: result.changedGlissandoIds }),
      markDiagnosticsToCommand(String(command.id), result.diagnostics)
    );
  },
};

export const setGlissandoKindV1Handler: EditCommandHandler<
  CommandBusHistoryState,
  EditCommandEnvelope<typeof SET_GLISSANDO_KIND_V1, SetGlissandoKindPayloadV1>
> = {
  type: SET_GLISSANDO_KIND_V1,
  version: FULL_SCORE_ARPEGGIO_GLISSANDO_COMMAND_VERSION,
  capabilities: FULL_SCORE_ARPEGGIO_GLISSANDO_HANDLER_CAPABILITIES,

  validate(state, command) {
    if (!isSupportedGlissandoKind(command.payload.kind)) {
      return [
        diag(
          String(command.id),
          "GLISSANDO_KIND_UNSUPPORTED",
          `Unsupported glissando kind: ${String(command.payload.kind)}`
        ),
      ];
    }
    const result = setGlissandoKind({
      kind: command.payload.kind,
      glissandoId: command.payload.glissandoId,
      noteIds: command.payload.noteIds,
      performanceMarks: performanceMarks(state),
    });
    return markDiagnosticsToCommand(String(command.id), result.diagnostics);
  },

  execute(state, command) {
    const result = setGlissandoKind({
      kind: command.payload.kind,
      glissandoId: command.payload.glissandoId,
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
      performanceChangeSet({ engravingMarkIds: result.changedGlissandoIds }),
      markDiagnosticsToCommand(String(command.id), result.diagnostics)
    );
  },
};

export const setGlissandoLineStyleV1Handler: EditCommandHandler<
  CommandBusHistoryState,
  EditCommandEnvelope<
    typeof SET_GLISSANDO_LINE_STYLE_V1,
    SetGlissandoLineStylePayloadV1
  >
> = {
  type: SET_GLISSANDO_LINE_STYLE_V1,
  version: FULL_SCORE_ARPEGGIO_GLISSANDO_COMMAND_VERSION,
  capabilities: FULL_SCORE_ARPEGGIO_GLISSANDO_HANDLER_CAPABILITIES,

  validate(state, command) {
    if (!isSupportedGlissandoLineStyle(command.payload.lineStyle)) {
      return [
        diag(
          String(command.id),
          "GLISSANDO_LINE_STYLE_UNSUPPORTED",
          `Unsupported glissando line style: ${String(command.payload.lineStyle)}`
        ),
      ];
    }
    const result = setGlissandoLineStyle({
      lineStyle: command.payload.lineStyle,
      glissandoId: command.payload.glissandoId,
      noteIds: command.payload.noteIds,
      performanceMarks: performanceMarks(state),
    });
    return markDiagnosticsToCommand(String(command.id), result.diagnostics);
  },

  execute(state, command) {
    const result = setGlissandoLineStyle({
      lineStyle: command.payload.lineStyle,
      glissandoId: command.payload.glissandoId,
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
      performanceChangeSet({ engravingMarkIds: result.changedGlissandoIds }),
      markDiagnosticsToCommand(String(command.id), result.diagnostics)
    );
  },
};

export const setGlissandoTextV1Handler: EditCommandHandler<
  CommandBusHistoryState,
  EditCommandEnvelope<typeof SET_GLISSANDO_TEXT_V1, SetGlissandoTextPayloadV1>
> = {
  type: SET_GLISSANDO_TEXT_V1,
  version: FULL_SCORE_ARPEGGIO_GLISSANDO_COMMAND_VERSION,
  capabilities: FULL_SCORE_ARPEGGIO_GLISSANDO_HANDLER_CAPABILITIES,

  validate(state, command) {
    if (!isSupportedGlissandoText(command.payload.text)) {
      return [
        diag(
          String(command.id),
          "GLISSANDO_TEXT_UNSUPPORTED",
          `Unsupported glissando text: ${String(command.payload.text)}`
        ),
      ];
    }
    const result = setGlissandoText({
      text: command.payload.text,
      glissandoId: command.payload.glissandoId,
      noteIds: command.payload.noteIds,
      performanceMarks: performanceMarks(state),
    });
    return markDiagnosticsToCommand(String(command.id), result.diagnostics);
  },

  execute(state, command) {
    const result = setGlissandoText({
      text: command.payload.text,
      glissandoId: command.payload.glissandoId,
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
      performanceChangeSet({ engravingMarkIds: result.changedGlissandoIds }),
      markDiagnosticsToCommand(String(command.id), result.diagnostics)
    );
  },
};

export function registerFullScoreArpeggioGlissandoHandlers(
  registry: EditCommandRegistry<CommandBusHistoryState>
): { ok: true } | { ok: false; diagnostic: EditCommandDiagnostic } {
  const handlers = [
    addArpeggioV1Handler,
    removeArpeggioV1Handler,
    setArpeggioDirectionV1Handler,
    setArpeggioStyleV1Handler,
    setArpeggioSpansStavesV1Handler,
    createGlissandoV1Handler,
    removeGlissandoV1Handler,
    setGlissandoKindV1Handler,
    setGlissandoLineStyleV1Handler,
    setGlissandoTextV1Handler,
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

export function createFullScoreArpeggioGlissandoRegistry(): EditCommandRegistry<CommandBusHistoryState> {
  const registry = createEditCommandRegistry<CommandBusHistoryState>();
  registerFullScoreArpeggioGlissandoHandlers(registry);
  return registry;
}
