/**
 * Phase 3G.2 — Full Score tie/slur mutation command handlers.
 *
 * Pure handlers delegating to canonical tieCommands / slurCommands /
 * notationRelationSelectionCommands. No React, Zustand, DOM, or cache access.
 */

import { resolvePartVoiceCatalog } from "@/lib/notation/voices";
import type { NotationVoiceDefinition } from "@/lib/notation/voices/types";
import { emptyVoiceRoutingState } from "@/lib/notation/voices";
import {
  createSlurRelation,
  removeSlurRelationsForNotes,
  setSlurPlacementForNotes,
} from "@/lib/notation/slurCommands";
import {
  createTieRelation,
  removeTieRelationsForNotes,
  setTiePlacementForNotes,
} from "@/lib/notation/tieCommands";
import {
  removeSlurRelationById,
  removeTieRelationById,
  setSlurPlacementById,
  setTiePlacementById,
} from "@/lib/notation/relations/notationRelationSelectionCommands";
import type { RelationPlacement } from "@/types/notationTie";
import { emptySlurRelationState } from "@/types/notationSlur";
import { emptyTieRelationState } from "@/types/notationTie";
import {
  asInstrumentId,
  asNoteId,
  type InstrumentId,
  type NoteId,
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

export const CREATE_TIE_V1 = "CREATE_TIE_V1" as const;
export const REMOVE_TIE_V1 = "REMOVE_TIE_V1" as const;
export const SET_TIE_PLACEMENT_V1 = "SET_TIE_PLACEMENT_V1" as const;
export const CREATE_SLUR_V1 = "CREATE_SLUR_V1" as const;
export const REMOVE_SLUR_V1 = "REMOVE_SLUR_V1" as const;
export const SET_SLUR_PLACEMENT_V1 = "SET_SLUR_PLACEMENT_V1" as const;

export const FULL_SCORE_RELATION_COMMAND_VERSION = 1 as const;

export const FULL_SCORE_RELATION_HANDLER_CAPABILITIES: EditCommandHandlerCapabilities =
  {
    allowedSources: ["fullScore", "currentPart", "system"],
    allowedSurfaces: ["fullScore", "currentPart", "headless"],
    requiresActiveInstrument: false,
    headlessSafe: true,
  };

export type CreateTiePayloadV1 = {
  noteIds: NoteId[];
  instrumentId: InstrumentId;
};

export type RemoveTiePayloadV1 = {
  noteIds?: NoteId[];
  relationId?: string;
  instrumentId?: InstrumentId;
};

export type SetTiePlacementPayloadV1 = {
  placement: RelationPlacement;
  relationId?: string;
  noteIds?: NoteId[];
  instrumentId?: InstrumentId;
};

export type CreateSlurPayloadV1 = {
  noteIds: NoteId[];
  instrumentId: InstrumentId;
};

export type RemoveSlurPayloadV1 = {
  noteIds?: NoteId[];
  relationId?: string;
  instrumentId?: InstrumentId;
};

export type SetSlurPlacementPayloadV1 = {
  placement: RelationPlacement;
  relationId?: string;
  noteIds?: NoteId[];
  instrumentId?: InstrumentId;
};

function diag(
  commandId: string,
  code: string,
  message: string,
  entityIds?: string[]
): EditCommandDiagnostic {
  return {
    code,
    severity: "error",
    commandId: commandId as EditCommandDiagnostic["commandId"],
    message,
    ...(entityIds && entityIds.length > 0 ? { entityIds } : {}),
  };
}

function isValidId(id: unknown): id is string {
  return typeof id === "string" && id.length > 0 && id.trim() === id;
}

function sortedUniqueNoteIds(ids: readonly NoteId[] | undefined): NoteId[] {
  if (!ids) return [];
  const seen = new Set<string>();
  const out: NoteId[] = [];
  for (const id of ids) {
    if (!isValidId(id) || seen.has(id)) continue;
    seen.add(id);
    out.push(asNoteId(id));
  }
  out.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  return out;
}

function voiceDefinitionsForInstrument(
  state: CommandBusHistoryState,
  context: Readonly<EditCommandContext>,
  instrumentId: InstrumentId
): NotationVoiceDefinition[] {
  if (context.scoreDocument) {
    const catalog = resolvePartVoiceCatalog({
      instrumentId: String(instrumentId),
      orchestralDocument: {
        ...context.scoreDocument,
        noteRouting: state.noteRouting,
        voiceRouting: state.voiceRouting ?? emptyVoiceRoutingState(),
      } as never,
    });
    if (catalog) return catalog.voices;
  }
  return [];
}

function documentSlice(context: Readonly<EditCommandContext>) {
  return context.scoreDocument ?? {
    instruments: [],
    staves: [],
    staffTrackMappings: [],
  };
}

function relationChangeSet(input: {
  relationIds: readonly string[];
  instrumentId?: InstrumentId;
}): ReturnType<typeof createEditChangeSet> {
  return createEditChangeSet({
    relationIds: input.relationIds,
    ...(input.instrumentId
      ? { instrumentIds: [input.instrumentId] }
      : {}),
  });
}

function tieDiagnosticsToCommand(
  commandId: string,
  diagnostics: readonly { code: string; message: string; noteId?: string }[]
): EditCommandDiagnostic[] {
  return diagnostics.map((d) =>
    diag(commandId, d.code, d.message, d.noteId ? [d.noteId] : undefined)
  );
}

function slurDiagnosticsToCommand(
  commandId: string,
  diagnostics: readonly { code: string; message: string; noteId?: string }[]
): EditCommandDiagnostic[] {
  return tieDiagnosticsToCommand(commandId, diagnostics);
}

export const createTieV1Handler: EditCommandHandler<
  CommandBusHistoryState,
  EditCommandEnvelope<typeof CREATE_TIE_V1, CreateTiePayloadV1>
> = {
  type: CREATE_TIE_V1,
  version: FULL_SCORE_RELATION_COMMAND_VERSION,
  capabilities: FULL_SCORE_RELATION_HANDLER_CAPABILITIES,

  validate(state, command, context) {
    const noteIds = sortedUniqueNoteIds(command.payload.noteIds);
    if (noteIds.length !== 2) {
      return [
        diag(
          String(command.id),
          "TIE_REQUIRES_TWO_NOTES",
          "Tie requires exactly two notes",
          noteIds.map(String)
        ),
      ];
    }
    const result = createTieRelation({
      noteIds,
      instrumentId: String(command.payload.instrumentId),
      tracks: state.tracks,
      noteRouting: state.noteRouting,
      voiceRouting: state.voiceRouting ?? emptyVoiceRoutingState(),
      voiceDefinitions: voiceDefinitionsForInstrument(
        state,
        context,
        command.payload.instrumentId
      ),
      ties: state.ties ?? emptyTieRelationState(),
      document: documentSlice(context),
    });
    return tieDiagnosticsToCommand(String(command.id), result.diagnostics);
  },

  execute(state, command, context) {
    const noteIds = sortedUniqueNoteIds(command.payload.noteIds);
    const result = createTieRelation({
      noteIds,
      instrumentId: String(command.payload.instrumentId),
      tracks: state.tracks,
      noteRouting: state.noteRouting,
      voiceRouting: state.voiceRouting ?? emptyVoiceRoutingState(),
      voiceDefinitions: voiceDefinitionsForInstrument(
        state,
        context,
        command.payload.instrumentId
      ),
      ties: state.ties ?? emptyTieRelationState(),
      document: documentSlice(context),
    });
    if (!result.changed) {
      return rejectedEditResult(
        state,
        tieDiagnosticsToCommand(String(command.id), result.diagnostics)
      );
    }
    return appliedEditResult(
      { ...state, ties: result.ties },
      relationChangeSet({
        relationIds: result.changedTieIds,
        instrumentId: command.payload.instrumentId,
      }),
      tieDiagnosticsToCommand(String(command.id), result.diagnostics)
    );
  },
};

export const removeTieV1Handler: EditCommandHandler<
  CommandBusHistoryState,
  EditCommandEnvelope<typeof REMOVE_TIE_V1, RemoveTiePayloadV1>
> = {
  type: REMOVE_TIE_V1,
  version: FULL_SCORE_RELATION_COMMAND_VERSION,
  capabilities: FULL_SCORE_RELATION_HANDLER_CAPABILITIES,

  validate(state, command) {
    const payload = command.payload;
    if (payload.relationId) return [];
    const noteIds = sortedUniqueNoteIds(payload.noteIds);
    if (noteIds.length === 0) {
      return [
        diag(
          String(command.id),
          "TIE_REMOVE_TARGET_MISSING",
          "Remove tie requires noteIds or relationId"
        ),
      ];
    }
    const result = removeTieRelationsForNotes({
      noteIds,
      ties: state.ties ?? emptyTieRelationState(),
    });
    return tieDiagnosticsToCommand(String(command.id), result.diagnostics);
  },

  execute(state, command) {
    const payload = command.payload;
    const ties = state.ties ?? emptyTieRelationState();
    if (payload.relationId) {
      const result = removeTieRelationById(ties, payload.relationId);
      if (!result.changed) {
        return rejectedEditResult(state, [
          diag(
            String(command.id),
            "TIE_RELATION_MISSING",
            "Tie relation not found",
            [payload.relationId]
          ),
        ]);
      }
      return appliedEditResult(
        { ...state, ties: result.state },
        relationChangeSet({
          relationIds: [payload.relationId],
          instrumentId: payload.instrumentId,
        }),
        []
      );
    }
    const noteIds = sortedUniqueNoteIds(payload.noteIds);
    const result = removeTieRelationsForNotes({ noteIds, ties });
    if (!result.changed) {
      return rejectedEditResult(
        state,
        tieDiagnosticsToCommand(String(command.id), result.diagnostics)
      );
    }
    return appliedEditResult(
      { ...state, ties: result.ties },
      relationChangeSet({
        relationIds: result.changedTieIds,
        instrumentId: payload.instrumentId,
      }),
      tieDiagnosticsToCommand(String(command.id), result.diagnostics)
    );
  },
};

export const setTiePlacementV1Handler: EditCommandHandler<
  CommandBusHistoryState,
  EditCommandEnvelope<typeof SET_TIE_PLACEMENT_V1, SetTiePlacementPayloadV1>
> = {
  type: SET_TIE_PLACEMENT_V1,
  version: FULL_SCORE_RELATION_COMMAND_VERSION,
  capabilities: FULL_SCORE_RELATION_HANDLER_CAPABILITIES,

  validate(state, command) {
    const payload = command.payload;
    if (payload.relationId) return [];
    const noteIds = sortedUniqueNoteIds(payload.noteIds);
    if (noteIds.length === 0) {
      return [
        diag(
          String(command.id),
          "TIE_PLACEMENT_TARGET_MISSING",
          "Set tie placement requires noteIds or relationId"
        ),
      ];
    }
    const result = setTiePlacementForNotes({
      noteIds,
      ties: state.ties ?? emptyTieRelationState(),
      placement: payload.placement,
    });
    return tieDiagnosticsToCommand(String(command.id), result.diagnostics);
  },

  execute(state, command) {
    const payload = command.payload;
    const ties = state.ties ?? emptyTieRelationState();
    if (payload.relationId) {
      const result = setTiePlacementById(
        ties,
        payload.relationId,
        payload.placement
      );
      if (!result.changed) {
        return rejectedEditResult(state, [
          diag(
            String(command.id),
            "TIE_RELATION_MISSING",
            "Tie relation not found",
            [payload.relationId]
          ),
        ]);
      }
      return appliedEditResult(
        { ...state, ties: result.state },
        relationChangeSet({
          relationIds: [payload.relationId],
          instrumentId: payload.instrumentId,
        }),
        []
      );
    }
    const noteIds = sortedUniqueNoteIds(payload.noteIds);
    const result = setTiePlacementForNotes({
      noteIds,
      ties,
      placement: payload.placement,
    });
    if (!result.changed) {
      return rejectedEditResult(
        state,
        tieDiagnosticsToCommand(String(command.id), result.diagnostics)
      );
    }
    return appliedEditResult(
      { ...state, ties: result.ties },
      relationChangeSet({
        relationIds: result.changedTieIds,
        instrumentId: payload.instrumentId,
      }),
      tieDiagnosticsToCommand(String(command.id), result.diagnostics)
    );
  },
};

export const createSlurV1Handler: EditCommandHandler<
  CommandBusHistoryState,
  EditCommandEnvelope<typeof CREATE_SLUR_V1, CreateSlurPayloadV1>
> = {
  type: CREATE_SLUR_V1,
  version: FULL_SCORE_RELATION_COMMAND_VERSION,
  capabilities: FULL_SCORE_RELATION_HANDLER_CAPABILITIES,

  validate(state, command, context) {
    const noteIds = sortedUniqueNoteIds(command.payload.noteIds);
    if (noteIds.length < 2) {
      return [
        diag(
          String(command.id),
          "SLUR_REQUIRES_NOTE_RANGE",
          "Slur requires at least two notes",
          noteIds.map(String)
        ),
      ];
    }
    const result = createSlurRelation({
      noteIds,
      instrumentId: String(command.payload.instrumentId),
      tracks: state.tracks,
      noteRouting: state.noteRouting,
      voiceRouting: state.voiceRouting ?? emptyVoiceRoutingState(),
      voiceDefinitions: voiceDefinitionsForInstrument(
        state,
        context,
        command.payload.instrumentId
      ),
      slurs: state.slurs ?? emptySlurRelationState(),
      document: documentSlice(context),
    });
    return slurDiagnosticsToCommand(String(command.id), result.diagnostics);
  },

  execute(state, command, context) {
    const noteIds = sortedUniqueNoteIds(command.payload.noteIds);
    const result = createSlurRelation({
      noteIds,
      instrumentId: String(command.payload.instrumentId),
      tracks: state.tracks,
      noteRouting: state.noteRouting,
      voiceRouting: state.voiceRouting ?? emptyVoiceRoutingState(),
      voiceDefinitions: voiceDefinitionsForInstrument(
        state,
        context,
        command.payload.instrumentId
      ),
      slurs: state.slurs ?? emptySlurRelationState(),
      document: documentSlice(context),
    });
    if (!result.changed) {
      return rejectedEditResult(
        state,
        slurDiagnosticsToCommand(String(command.id), result.diagnostics)
      );
    }
    return appliedEditResult(
      { ...state, slurs: result.slurs },
      relationChangeSet({
        relationIds: result.changedSlurIds,
        instrumentId: command.payload.instrumentId,
      }),
      slurDiagnosticsToCommand(String(command.id), result.diagnostics)
    );
  },
};

export const removeSlurV1Handler: EditCommandHandler<
  CommandBusHistoryState,
  EditCommandEnvelope<typeof REMOVE_SLUR_V1, RemoveSlurPayloadV1>
> = {
  type: REMOVE_SLUR_V1,
  version: FULL_SCORE_RELATION_COMMAND_VERSION,
  capabilities: FULL_SCORE_RELATION_HANDLER_CAPABILITIES,

  validate(state, command) {
    const payload = command.payload;
    if (payload.relationId) return [];
    const noteIds = sortedUniqueNoteIds(payload.noteIds);
    if (noteIds.length === 0) {
      return [
        diag(
          String(command.id),
          "SLUR_REMOVE_TARGET_MISSING",
          "Remove slur requires noteIds or relationId"
        ),
      ];
    }
    const result = removeSlurRelationsForNotes({
      noteIds,
      slurs: state.slurs ?? emptySlurRelationState(),
    });
    return slurDiagnosticsToCommand(String(command.id), result.diagnostics);
  },

  execute(state, command) {
    const payload = command.payload;
    const slurs = state.slurs ?? emptySlurRelationState();
    if (payload.relationId) {
      const result = removeSlurRelationById(slurs, payload.relationId);
      if (!result.changed) {
        return rejectedEditResult(state, [
          diag(
            String(command.id),
            "SLUR_RELATION_MISSING",
            "Slur relation not found",
            [payload.relationId]
          ),
        ]);
      }
      return appliedEditResult(
        { ...state, slurs: result.state },
        relationChangeSet({
          relationIds: [payload.relationId],
          instrumentId: payload.instrumentId,
        }),
        []
      );
    }
    const noteIds = sortedUniqueNoteIds(payload.noteIds);
    const result = removeSlurRelationsForNotes({ noteIds, slurs });
    if (!result.changed) {
      return rejectedEditResult(
        state,
        slurDiagnosticsToCommand(String(command.id), result.diagnostics)
      );
    }
    return appliedEditResult(
      { ...state, slurs: result.slurs },
      relationChangeSet({
        relationIds: result.changedSlurIds,
        instrumentId: payload.instrumentId,
      }),
      slurDiagnosticsToCommand(String(command.id), result.diagnostics)
    );
  },
};

export const setSlurPlacementV1Handler: EditCommandHandler<
  CommandBusHistoryState,
  EditCommandEnvelope<typeof SET_SLUR_PLACEMENT_V1, SetSlurPlacementPayloadV1>
> = {
  type: SET_SLUR_PLACEMENT_V1,
  version: FULL_SCORE_RELATION_COMMAND_VERSION,
  capabilities: FULL_SCORE_RELATION_HANDLER_CAPABILITIES,

  validate(state, command) {
    const payload = command.payload;
    if (payload.relationId) return [];
    const noteIds = sortedUniqueNoteIds(payload.noteIds);
    if (noteIds.length === 0) {
      return [
        diag(
          String(command.id),
          "SLUR_PLACEMENT_TARGET_MISSING",
          "Set slur placement requires noteIds or relationId"
        ),
      ];
    }
    const result = setSlurPlacementForNotes({
      noteIds,
      slurs: state.slurs ?? emptySlurRelationState(),
      placement: payload.placement,
    });
    return slurDiagnosticsToCommand(String(command.id), result.diagnostics);
  },

  execute(state, command) {
    const payload = command.payload;
    const slurs = state.slurs ?? emptySlurRelationState();
    if (payload.relationId) {
      const result = setSlurPlacementById(
        slurs,
        payload.relationId,
        payload.placement
      );
      if (!result.changed) {
        return rejectedEditResult(state, [
          diag(
            String(command.id),
            "SLUR_RELATION_MISSING",
            "Slur relation not found",
            [payload.relationId]
          ),
        ]);
      }
      return appliedEditResult(
        { ...state, slurs: result.state },
        relationChangeSet({
          relationIds: [payload.relationId],
          instrumentId: payload.instrumentId,
        }),
        []
      );
    }
    const noteIds = sortedUniqueNoteIds(payload.noteIds);
    const result = setSlurPlacementForNotes({
      noteIds,
      slurs,
      placement: payload.placement,
    });
    if (!result.changed) {
      return rejectedEditResult(
        state,
        slurDiagnosticsToCommand(String(command.id), result.diagnostics)
      );
    }
    return appliedEditResult(
      { ...state, slurs: result.slurs },
      relationChangeSet({
        relationIds: result.changedSlurIds,
        instrumentId: payload.instrumentId,
      }),
      slurDiagnosticsToCommand(String(command.id), result.diagnostics)
    );
  },
};

export function registerFullScoreRelationHandlers(
  registry: EditCommandRegistry<CommandBusHistoryState>
): { ok: true } | { ok: false; diagnostic: EditCommandDiagnostic } {
  const handlers = [
    createTieV1Handler,
    removeTieV1Handler,
    setTiePlacementV1Handler,
    createSlurV1Handler,
    removeSlurV1Handler,
    setSlurPlacementV1Handler,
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

export function createFullScoreRelationRegistry(): EditCommandRegistry<CommandBusHistoryState> {
  const registry = createEditCommandRegistry<CommandBusHistoryState>();
  registerFullScoreRelationHandlers(registry);
  return registry;
}
