/**
 * Phase 3G.3 — Full Score tuplet and beam mutation command handlers.
 *
 * Pure handlers delegating to canonical tupletCommands / beamOverrideCommands /
 * crossStaffBeamCommands / notationRelationSelectionCommands.
 */

import { resolvePartVoiceCatalog } from "@/lib/notation/voices";
import type { NotationVoiceDefinition } from "@/lib/notation/voices/types";
import { emptyVoiceRoutingState } from "@/lib/notation/voices";
import {
  createBeamBreak,
  createBeamJoin,
  removeBeamOverridesForNotes,
  restoreAutomaticBeaming,
} from "@/lib/notation/beamOverrideCommands";
import {
  createCrossStaffBeam,
  removeCrossStaffBeamsForNotes,
} from "@/lib/notation/crossStaffBeamCommands";
import {
  removeBeamOverrideById,
  removeTupletGroupById,
  setTupletBracketById,
  setTupletNumberDisplayById,
} from "@/lib/notation/relations/notationRelationSelectionCommands";
import {
  createTupletGroup,
  removeTupletGroupsForNotes,
  setTupletBracketForNotes,
  setTupletNumberDisplayForNotes,
} from "@/lib/notation/tupletCommands";
import {
  isValidTupletRatio,
  TRIPLET_RATIO,
  type TupletRatio,
} from "@/lib/notation/tupletRatios";
import type { Note, Tracks, TrackFamily } from "@/types/music";
import { emptyBeamOverrideState } from "@/types/beamOverride";
import { emptyCrossStaffBeamState } from "@/types/crossStaffBeam";
import { emptyCrossStaffPlacementState } from "@/types/crossStaffPlacement";
import type {
  TupletBracketDisplay,
  TupletNumberDisplay,
} from "@/types/notationTuplet";
import { emptyTupletGroupState } from "@/types/notationTuplet";
import {
  asInstrumentId,
  asMeasureId,
  asNoteId,
  asStaffId,
  type InstrumentId,
  type MeasureId,
  type NoteId,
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

export const CREATE_TUPLET_V1 = "CREATE_TUPLET_V1" as const;
export const UPDATE_TUPLET_V1 = "UPDATE_TUPLET_V1" as const;
export const REMOVE_TUPLET_V1 = "REMOVE_TUPLET_V1" as const;
export const CREATE_BEAM_GROUP_V1 = "CREATE_BEAM_GROUP_V1" as const;
export const BREAK_BEAM_V1 = "BREAK_BEAM_V1" as const;
export const REMOVE_BEAM_OVERRIDE_V1 = "REMOVE_BEAM_OVERRIDE_V1" as const;
export const RESTORE_AUTOMATIC_BEAMING_V1 =
  "RESTORE_AUTOMATIC_BEAMING_V1" as const;
export const CREATE_CROSS_STAFF_BEAM_V1 = "CREATE_CROSS_STAFF_BEAM_V1" as const;
export const REMOVE_CROSS_STAFF_BEAM_V1 = "REMOVE_CROSS_STAFF_BEAM_V1" as const;

export const FULL_SCORE_TUPLET_BEAM_COMMAND_VERSION = 1 as const;

export const FULL_SCORE_TUPLET_BEAM_HANDLER_CAPABILITIES: EditCommandHandlerCapabilities =
  {
    allowedSources: ["fullScore", "currentPart", "system"],
    allowedSurfaces: ["fullScore", "currentPart", "headless"],
    requiresActiveInstrument: false,
    headlessSafe: true,
  };

export type CreateTupletPayloadV1 = {
  noteIds: NoteId[];
  instrumentId: InstrumentId;
  ratio?: TupletRatio;
  bracket?: TupletBracketDisplay;
  numberDisplay?: TupletNumberDisplay;
};

export type UpdateTupletPayloadV1 = {
  relationId?: string;
  noteIds?: NoteId[];
  instrumentId?: InstrumentId;
  bracket?: TupletBracketDisplay;
  numberDisplay?: TupletNumberDisplay;
};

export type RemoveTupletPayloadV1 = {
  relationId?: string;
  noteIds?: NoteId[];
  instrumentId?: InstrumentId;
};

export type CreateBeamGroupPayloadV1 = {
  noteIds: NoteId[];
  instrumentId: InstrumentId;
};

export type BreakBeamPayloadV1 = {
  noteIds: NoteId[];
  instrumentId: InstrumentId;
};

export type RemoveBeamOverridePayloadV1 = {
  relationId?: string;
  noteIds?: NoteId[];
  instrumentId?: InstrumentId;
};

export type RestoreAutomaticBeamingPayloadV1 = {
  noteIds: NoteId[];
  instrumentId?: InstrumentId;
};

export type CreateCrossStaffBeamPayloadV1 = {
  noteIds: NoteId[];
  instrumentId: InstrumentId;
};

export type RemoveCrossStaffBeamPayloadV1 = {
  relationId?: string;
  noteIds?: NoteId[];
  instrumentId?: InstrumentId;
};

const TRACK_FAMILIES: TrackFamily[] = [
  "strings",
  "woodwinds",
  "brass",
  "percussion",
];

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

function findNote(tracks: Tracks, noteId: string): Note | undefined {
  for (const family of TRACK_FAMILIES) {
    const hit = tracks[family].find((note) => note.id === noteId);
    if (hit) return hit;
  }
  return undefined;
}

function measureOrderOf(note: Note, measureBeats: number): number {
  return Math.max(0, Math.floor(note.time / measureBeats + 1e-9));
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
  return (
    context.scoreDocument ?? {
      instruments: [],
      staves: [],
      staffTrackMappings: [],
    }
  );
}

function diagnosticsToCommand(
  commandId: string,
  diagnostics: readonly { code: string; message: string; noteId?: string }[]
): EditCommandDiagnostic[] {
  return diagnostics.map((d) =>
    diag(commandId, d.code, d.message, d.noteId ? [d.noteId] : undefined)
  );
}

function collectRhythmicChangeSetIds(
  state: CommandBusHistoryState,
  noteIds: readonly NoteId[],
  context: Readonly<EditCommandContext>
): {
  noteIds: NoteId[];
  instrumentIds: InstrumentId[];
  staffIds: StaffId[];
  measureIds: MeasureId[];
} {
  const measureBeats = context.measureBeats ?? 4;
  const outNoteIds: NoteId[] = [];
  const instrumentIds: InstrumentId[] = [];
  const staffIds: StaffId[] = [];
  const measureIds: MeasureId[] = [];
  for (const id of noteIds) {
    const note = findNote(state.tracks, String(id));
    if (!note) continue;
    outNoteIds.push(asNoteId(String(id)));
    instrumentIds.push(asInstrumentId(String(note.instrument)));
    const staff = state.noteRouting?.assignments?.[note.id]?.staffId;
    if (staff) staffIds.push(asStaffId(String(staff)));
    const order = measureOrderOf(note, measureBeats);
    const measure = context.measures?.find((m) => m.order === order);
    if (measure) measureIds.push(asMeasureId(String(measure.id)));
  }
  return { noteIds: outNoteIds, instrumentIds, staffIds, measureIds };
}

function rhythmicChangeSet(input: {
  state: CommandBusHistoryState;
  context: Readonly<EditCommandContext>;
  relationIds: readonly string[];
  noteIds: readonly NoteId[];
  instrumentId?: InstrumentId;
}): ReturnType<typeof createEditChangeSet> {
  const ids = collectRhythmicChangeSetIds(
    input.state,
    input.noteIds,
    input.context
  );
  const instrumentIds =
    input.instrumentId != null
      ? [input.instrumentId, ...ids.instrumentIds]
      : ids.instrumentIds;
  return createEditChangeSet({
    relationIds: input.relationIds,
    noteIds: ids.noteIds.length > 0 ? ids.noteIds : input.noteIds,
    instrumentIds,
    staffIds: ids.staffIds,
    measureIds: ids.measureIds,
  });
}

function tupletBaseInput(
  state: CommandBusHistoryState,
  context: Readonly<EditCommandContext>,
  instrumentId: InstrumentId,
  noteIds: readonly NoteId[]
) {
  return {
    noteIds: noteIds.map(String),
    instrumentId: String(instrumentId),
    tracks: state.tracks,
    noteRouting: state.noteRouting,
    voiceRouting: state.voiceRouting ?? emptyVoiceRoutingState(),
    voiceDefinitions: voiceDefinitionsForInstrument(state, context, instrumentId),
    tuplets: state.tuplets ?? emptyTupletGroupState(),
    document: documentSlice(context),
    measureBeats: context.measureBeats ?? 4,
  };
}

function beamBaseInput(
  state: CommandBusHistoryState,
  context: Readonly<EditCommandContext>,
  instrumentId: InstrumentId,
  noteIds: readonly NoteId[]
) {
  return {
    noteIds: noteIds.map(String),
    instrumentId: String(instrumentId),
    tracks: state.tracks,
    noteRouting: state.noteRouting,
    voiceRouting: state.voiceRouting ?? emptyVoiceRoutingState(),
    voiceDefinitions: voiceDefinitionsForInstrument(state, context, instrumentId),
    beamOverrides: state.beamOverrides ?? emptyBeamOverrideState(),
    crossStaffBeams: state.crossStaffBeams ?? emptyCrossStaffBeamState(),
    document: documentSlice(context),
    measureBeats: context.measureBeats ?? 4,
  };
}

function crossStaffBaseInput(
  state: CommandBusHistoryState,
  context: Readonly<EditCommandContext>,
  instrumentId: InstrumentId,
  noteIds: readonly NoteId[]
) {
  return {
    noteIds: noteIds.map(String),
    instrumentId: String(instrumentId),
    tracks: state.tracks,
    noteRouting: state.noteRouting,
    voiceRouting: state.voiceRouting ?? emptyVoiceRoutingState(),
    voiceDefinitions: voiceDefinitionsForInstrument(state, context, instrumentId),
    crossStaffPlacements:
      state.crossStaffPlacements ?? emptyCrossStaffPlacementState(),
    crossStaffBeams: state.crossStaffBeams ?? emptyCrossStaffBeamState(),
    document: documentSlice(context),
    measureBeats: context.measureBeats ?? 4,
  };
}

function resolveTupletRatio(ratio: TupletRatio | undefined): TupletRatio {
  const candidate = ratio ?? TRIPLET_RATIO;
  return isValidTupletRatio(candidate) ? candidate : TRIPLET_RATIO;
}

export const createTupletV1Handler: EditCommandHandler<
  CommandBusHistoryState,
  EditCommandEnvelope<typeof CREATE_TUPLET_V1, CreateTupletPayloadV1>
> = {
  type: CREATE_TUPLET_V1,
  version: FULL_SCORE_TUPLET_BEAM_COMMAND_VERSION,
  capabilities: FULL_SCORE_TUPLET_BEAM_HANDLER_CAPABILITIES,

  validate(state, command, context) {
    const noteIds = sortedUniqueNoteIds(command.payload.noteIds);
    if (noteIds.length < 2) {
      return [
        diag(
          String(command.id),
          "TUPLET_TOO_FEW_NOTES",
          "Tuplet requires at least two notes",
          noteIds.map(String)
        ),
      ];
    }
    const result = createTupletGroup({
      ...tupletBaseInput(
        state,
        context,
        command.payload.instrumentId,
        noteIds
      ),
      ratio: resolveTupletRatio(command.payload.ratio),
      bracket: command.payload.bracket,
      numberDisplay: command.payload.numberDisplay,
    });
    return diagnosticsToCommand(String(command.id), result.diagnostics);
  },

  execute(state, command, context) {
    const noteIds = sortedUniqueNoteIds(command.payload.noteIds);
    const result = createTupletGroup({
      ...tupletBaseInput(
        state,
        context,
        command.payload.instrumentId,
        noteIds
      ),
      ratio: resolveTupletRatio(command.payload.ratio),
      bracket: command.payload.bracket,
      numberDisplay: command.payload.numberDisplay,
    });
    if (!result.changed) {
      return rejectedEditResult(
        state,
        diagnosticsToCommand(String(command.id), result.diagnostics)
      );
    }
    return appliedEditResult(
      { ...state, tuplets: result.tuplets },
      rhythmicChangeSet({
        state,
        context,
        relationIds: result.changedTupletIds,
        noteIds,
        instrumentId: command.payload.instrumentId,
      }),
      diagnosticsToCommand(String(command.id), result.diagnostics)
    );
  },
};

export const updateTupletV1Handler: EditCommandHandler<
  CommandBusHistoryState,
  EditCommandEnvelope<typeof UPDATE_TUPLET_V1, UpdateTupletPayloadV1>
> = {
  type: UPDATE_TUPLET_V1,
  version: FULL_SCORE_TUPLET_BEAM_COMMAND_VERSION,
  capabilities: FULL_SCORE_TUPLET_BEAM_HANDLER_CAPABILITIES,

  validate(state, command) {
    const payload = command.payload;
    if (!payload.bracket && !payload.numberDisplay) {
      return [
        diag(
          String(command.id),
          "TUPLET_UPDATE_EMPTY",
          "Update tuplet requires bracket or numberDisplay"
        ),
      ];
    }
    if (payload.relationId) return [];
    const noteIds = sortedUniqueNoteIds(payload.noteIds);
    if (noteIds.length === 0) {
      return [
        diag(
          String(command.id),
          "TUPLET_UPDATE_TARGET_MISSING",
          "Update tuplet requires relationId or noteIds"
        ),
      ];
    }
    return [];
  },

  execute(state, command, context) {
    const payload = command.payload;
    const tuplets = state.tuplets ?? emptyTupletGroupState();
    let next = tuplets;
    const changedIds: string[] = [];
    const noteIds = sortedUniqueNoteIds(payload.noteIds);

    if (payload.relationId) {
      if (payload.bracket) {
        const result = setTupletBracketById(
          next,
          payload.relationId,
          payload.bracket
        );
        if (!result.changed) {
          return rejectedEditResult(state, [
            diag(
              String(command.id),
              "TUPLET_RELATION_MISSING",
              "Tuplet group not found",
              [payload.relationId]
            ),
          ]);
        }
        next = result.state;
        changedIds.push(payload.relationId);
      }
      if (payload.numberDisplay) {
        const result = setTupletNumberDisplayById(
          next,
          payload.relationId,
          payload.numberDisplay
        );
        if (!result.changed) {
          return rejectedEditResult(state, [
            diag(
              String(command.id),
              "TUPLET_RELATION_MISSING",
              "Tuplet group not found",
              [payload.relationId]
            ),
          ]);
        }
        next = result.state;
        if (!changedIds.includes(payload.relationId)) {
          changedIds.push(payload.relationId);
        }
      }
    } else {
      if (payload.bracket) {
        const result = setTupletBracketForNotes({
          noteIds: noteIds.map(String),
          tuplets: next,
          bracket: payload.bracket,
        });
        if (!result.changed) {
          return rejectedEditResult(state, [
            diag(
              String(command.id),
              "TUPLET_NOT_FOUND",
              "Selection is not part of an explicit tuplet"
            ),
          ]);
        }
        next = result.tuplets;
        changedIds.push(...result.changedTupletIds);
      }
      if (payload.numberDisplay) {
        const result = setTupletNumberDisplayForNotes({
          noteIds: noteIds.map(String),
          tuplets: next,
          numberDisplay: payload.numberDisplay,
        });
        if (!result.changed) {
          return rejectedEditResult(state, [
            diag(
              String(command.id),
              "TUPLET_NOT_FOUND",
              "Selection is not part of an explicit tuplet"
            ),
          ]);
        }
        next = result.tuplets;
        for (const id of result.changedTupletIds) {
          if (!changedIds.includes(id)) changedIds.push(id);
        }
      }
    }

    return appliedEditResult(
      { ...state, tuplets: next },
      rhythmicChangeSet({
        state,
        context,
        relationIds: changedIds,
        noteIds,
        instrumentId: payload.instrumentId,
      })
    );
  },
};

export const removeTupletV1Handler: EditCommandHandler<
  CommandBusHistoryState,
  EditCommandEnvelope<typeof REMOVE_TUPLET_V1, RemoveTupletPayloadV1>
> = {
  type: REMOVE_TUPLET_V1,
  version: FULL_SCORE_TUPLET_BEAM_COMMAND_VERSION,
  capabilities: FULL_SCORE_TUPLET_BEAM_HANDLER_CAPABILITIES,

  validate(state, command) {
    const payload = command.payload;
    if (payload.relationId) return [];
    const noteIds = sortedUniqueNoteIds(payload.noteIds);
    if (noteIds.length === 0) {
      return [
        diag(
          String(command.id),
          "TUPLET_REMOVE_TARGET_MISSING",
          "Remove tuplet requires noteIds or relationId"
        ),
      ];
    }
    const result = removeTupletGroupsForNotes({
      noteIds: noteIds.map(String),
      tuplets: state.tuplets ?? emptyTupletGroupState(),
    });
    return diagnosticsToCommand(String(command.id), result.diagnostics);
  },

  execute(state, command, context) {
    const payload = command.payload;
    const tuplets = state.tuplets ?? emptyTupletGroupState();
    if (payload.relationId) {
      const result = removeTupletGroupById(tuplets, payload.relationId);
      if (!result.changed) {
        return rejectedEditResult(state, [
          diag(
            String(command.id),
            "TUPLET_RELATION_MISSING",
            "Tuplet group not found",
            [payload.relationId]
          ),
        ]);
      }
      const noteIds = sortedUniqueNoteIds(payload.noteIds);
      return appliedEditResult(
        { ...state, tuplets: result.state },
        rhythmicChangeSet({
          state,
          context,
          relationIds: [payload.relationId],
          noteIds,
          instrumentId: payload.instrumentId,
        })
      );
    }

    const noteIds = sortedUniqueNoteIds(payload.noteIds);
    const result = removeTupletGroupsForNotes({
      noteIds: noteIds.map(String),
      tuplets,
    });
    if (!result.changed) {
      return rejectedEditResult(
        state,
        diagnosticsToCommand(String(command.id), result.diagnostics)
      );
    }
    return appliedEditResult(
      { ...state, tuplets: result.tuplets },
      rhythmicChangeSet({
        state,
        context,
        relationIds: result.changedTupletIds,
        noteIds,
        instrumentId: payload.instrumentId,
      }),
      diagnosticsToCommand(String(command.id), result.diagnostics)
    );
  },
};

export const createBeamGroupV1Handler: EditCommandHandler<
  CommandBusHistoryState,
  EditCommandEnvelope<typeof CREATE_BEAM_GROUP_V1, CreateBeamGroupPayloadV1>
> = {
  type: CREATE_BEAM_GROUP_V1,
  version: FULL_SCORE_TUPLET_BEAM_COMMAND_VERSION,
  capabilities: FULL_SCORE_TUPLET_BEAM_HANDLER_CAPABILITIES,

  validate(state, command, context) {
    const noteIds = sortedUniqueNoteIds(command.payload.noteIds);
    if (noteIds.length < 2) {
      return [
        diag(
          String(command.id),
          "BEAM_OVERRIDE_TOO_FEW_NOTES",
          "Beam join requires at least two notes",
          noteIds.map(String)
        ),
      ];
    }
    const result = createBeamJoin(
      beamBaseInput(state, context, command.payload.instrumentId, noteIds)
    );
    return diagnosticsToCommand(String(command.id), result.diagnostics);
  },

  execute(state, command, context) {
    const noteIds = sortedUniqueNoteIds(command.payload.noteIds);
    const result = createBeamJoin(
      beamBaseInput(state, context, command.payload.instrumentId, noteIds)
    );
    if (!result.changed) {
      return rejectedEditResult(
        state,
        diagnosticsToCommand(String(command.id), result.diagnostics)
      );
    }
    return appliedEditResult(
      { ...state, beamOverrides: result.beamOverrides },
      rhythmicChangeSet({
        state,
        context,
        relationIds: result.changedOverrideIds,
        noteIds,
        instrumentId: command.payload.instrumentId,
      }),
      diagnosticsToCommand(String(command.id), result.diagnostics)
    );
  },
};

export const breakBeamV1Handler: EditCommandHandler<
  CommandBusHistoryState,
  EditCommandEnvelope<typeof BREAK_BEAM_V1, BreakBeamPayloadV1>
> = {
  type: BREAK_BEAM_V1,
  version: FULL_SCORE_TUPLET_BEAM_COMMAND_VERSION,
  capabilities: FULL_SCORE_TUPLET_BEAM_HANDLER_CAPABILITIES,

  validate(state, command, context) {
    const noteIds = sortedUniqueNoteIds(command.payload.noteIds);
    if (noteIds.length < 1) {
      return [
        diag(
          String(command.id),
          "BEAM_OVERRIDE_TOO_FEW_NOTES",
          "Beam break requires a selected note"
        ),
      ];
    }
    const result = createBeamBreak(
      beamBaseInput(state, context, command.payload.instrumentId, noteIds)
    );
    return diagnosticsToCommand(String(command.id), result.diagnostics);
  },

  execute(state, command, context) {
    const noteIds = sortedUniqueNoteIds(command.payload.noteIds);
    const result = createBeamBreak(
      beamBaseInput(state, context, command.payload.instrumentId, noteIds)
    );
    if (!result.changed) {
      return rejectedEditResult(
        state,
        diagnosticsToCommand(String(command.id), result.diagnostics)
      );
    }
    return appliedEditResult(
      { ...state, beamOverrides: result.beamOverrides },
      rhythmicChangeSet({
        state,
        context,
        relationIds: result.changedOverrideIds,
        noteIds,
        instrumentId: command.payload.instrumentId,
      }),
      diagnosticsToCommand(String(command.id), result.diagnostics)
    );
  },
};

export const removeBeamOverrideV1Handler: EditCommandHandler<
  CommandBusHistoryState,
  EditCommandEnvelope<
    typeof REMOVE_BEAM_OVERRIDE_V1,
    RemoveBeamOverridePayloadV1
  >
> = {
  type: REMOVE_BEAM_OVERRIDE_V1,
  version: FULL_SCORE_TUPLET_BEAM_COMMAND_VERSION,
  capabilities: FULL_SCORE_TUPLET_BEAM_HANDLER_CAPABILITIES,

  validate(state, command) {
    const payload = command.payload;
    if (payload.relationId) return [];
    const noteIds = sortedUniqueNoteIds(payload.noteIds);
    if (noteIds.length === 0) {
      return [
        diag(
          String(command.id),
          "BEAM_REMOVE_TARGET_MISSING",
          "Remove beam override requires noteIds or relationId"
        ),
      ];
    }
    return [];
  },

  execute(state, command, context) {
    const payload = command.payload;
    const beamOverrides = state.beamOverrides ?? emptyBeamOverrideState();
    if (payload.relationId) {
      const result = removeBeamOverrideById(beamOverrides, payload.relationId);
      if (!result.changed) {
        return rejectedEditResult(state, [
          diag(
            String(command.id),
            "BEAM_OVERRIDE_MISSING",
            "Beam override not found",
            [payload.relationId]
          ),
        ]);
      }
      const noteIds = sortedUniqueNoteIds(payload.noteIds);
      return appliedEditResult(
        { ...state, beamOverrides: result.state },
        rhythmicChangeSet({
          state,
          context,
          relationIds: [payload.relationId],
          noteIds,
          instrumentId: payload.instrumentId,
        })
      );
    }

    const noteIds = sortedUniqueNoteIds(payload.noteIds);
    const result = removeBeamOverridesForNotes({
      noteIds: noteIds.map(String),
      beamOverrides,
    });
    if (!result.changed) {
      return rejectedEditResult(
        state,
        diagnosticsToCommand(String(command.id), result.diagnostics)
      );
    }
    return appliedEditResult(
      { ...state, beamOverrides: result.beamOverrides },
      rhythmicChangeSet({
        state,
        context,
        relationIds: result.changedOverrideIds,
        noteIds,
        instrumentId: payload.instrumentId,
      }),
      diagnosticsToCommand(String(command.id), result.diagnostics)
    );
  },
};

export const restoreAutomaticBeamingV1Handler: EditCommandHandler<
  CommandBusHistoryState,
  EditCommandEnvelope<
    typeof RESTORE_AUTOMATIC_BEAMING_V1,
    RestoreAutomaticBeamingPayloadV1
  >
> = {
  type: RESTORE_AUTOMATIC_BEAMING_V1,
  version: FULL_SCORE_TUPLET_BEAM_COMMAND_VERSION,
  capabilities: FULL_SCORE_TUPLET_BEAM_HANDLER_CAPABILITIES,

  validate(state, command) {
    const noteIds = sortedUniqueNoteIds(command.payload.noteIds);
    if (noteIds.length === 0) {
      return [
        diag(
          String(command.id),
          "BEAM_RESTORE_TARGET_EMPTY",
          "Restore automatic beaming requires selected notes"
        ),
      ];
    }
    const result = restoreAutomaticBeaming({
      noteIds: noteIds.map(String),
      beamOverrides: state.beamOverrides ?? emptyBeamOverrideState(),
    });
    return diagnosticsToCommand(String(command.id), result.diagnostics);
  },

  execute(state, command, context) {
    const noteIds = sortedUniqueNoteIds(command.payload.noteIds);
    const result = restoreAutomaticBeaming({
      noteIds: noteIds.map(String),
      beamOverrides: state.beamOverrides ?? emptyBeamOverrideState(),
    });
    if (!result.changed) {
      return rejectedEditResult(
        state,
        diagnosticsToCommand(String(command.id), result.diagnostics)
      );
    }
    return appliedEditResult(
      { ...state, beamOverrides: result.beamOverrides },
      rhythmicChangeSet({
        state,
        context,
        relationIds: result.changedOverrideIds,
        noteIds,
        instrumentId: command.payload.instrumentId,
      }),
      diagnosticsToCommand(String(command.id), result.diagnostics)
    );
  },
};

export const createCrossStaffBeamV1Handler: EditCommandHandler<
  CommandBusHistoryState,
  EditCommandEnvelope<
    typeof CREATE_CROSS_STAFF_BEAM_V1,
    CreateCrossStaffBeamPayloadV1
  >
> = {
  type: CREATE_CROSS_STAFF_BEAM_V1,
  version: FULL_SCORE_TUPLET_BEAM_COMMAND_VERSION,
  capabilities: FULL_SCORE_TUPLET_BEAM_HANDLER_CAPABILITIES,

  validate(state, command, context) {
    const noteIds = sortedUniqueNoteIds(command.payload.noteIds);
    if (noteIds.length < 2) {
      return [
        diag(
          String(command.id),
          "CROSS_STAFF_BEAM_TOO_FEW_NOTES",
          "Cross-staff beam requires at least two notes",
          noteIds.map(String)
        ),
      ];
    }
    const result = createCrossStaffBeam(
      crossStaffBaseInput(
        state,
        context,
        command.payload.instrumentId,
        noteIds
      )
    );
    return diagnosticsToCommand(String(command.id), result.diagnostics);
  },

  execute(state, command, context) {
    const noteIds = sortedUniqueNoteIds(command.payload.noteIds);
    const result = createCrossStaffBeam(
      crossStaffBaseInput(
        state,
        context,
        command.payload.instrumentId,
        noteIds
      )
    );
    if (!result.changed) {
      return rejectedEditResult(
        state,
        diagnosticsToCommand(String(command.id), result.diagnostics)
      );
    }
    return appliedEditResult(
      { ...state, crossStaffBeams: result.crossStaffBeams },
      rhythmicChangeSet({
        state,
        context,
        relationIds: result.changedGroupIds,
        noteIds,
        instrumentId: command.payload.instrumentId,
      }),
      diagnosticsToCommand(String(command.id), result.diagnostics)
    );
  },
};

export const removeCrossStaffBeamV1Handler: EditCommandHandler<
  CommandBusHistoryState,
  EditCommandEnvelope<
    typeof REMOVE_CROSS_STAFF_BEAM_V1,
    RemoveCrossStaffBeamPayloadV1
  >
> = {
  type: REMOVE_CROSS_STAFF_BEAM_V1,
  version: FULL_SCORE_TUPLET_BEAM_COMMAND_VERSION,
  capabilities: FULL_SCORE_TUPLET_BEAM_HANDLER_CAPABILITIES,

  validate(state, command) {
    const payload = command.payload;
    if (payload.relationId) return [];
    const noteIds = sortedUniqueNoteIds(payload.noteIds);
    if (noteIds.length === 0) {
      return [
        diag(
          String(command.id),
          "CROSS_STAFF_BEAM_REMOVE_TARGET_MISSING",
          "Remove cross-staff beam requires noteIds or relationId"
        ),
      ];
    }
    const result = removeCrossStaffBeamsForNotes({
      noteIds: noteIds.map(String),
      crossStaffBeams: state.crossStaffBeams ?? emptyCrossStaffBeamState(),
    });
    return diagnosticsToCommand(String(command.id), result.diagnostics);
  },

  execute(state, command, context) {
    const payload = command.payload;
    const crossStaffBeams =
      state.crossStaffBeams ?? emptyCrossStaffBeamState();
    const noteIds = sortedUniqueNoteIds(payload.noteIds);

    if (payload.relationId) {
      const groups = { ...crossStaffBeams.groups };
      const id = payload.relationId;
      if (!groups[id]) {
        return rejectedEditResult(state, [
          diag(
            String(command.id),
            "CROSS_STAFF_BEAM_MISSING",
            "Cross-staff beam group not found",
            [id]
          ),
        ]);
      }
      delete groups[id];
      return appliedEditResult(
        { ...state, crossStaffBeams: { ...crossStaffBeams, groups } },
        rhythmicChangeSet({
          state,
          context,
          relationIds: [id],
          noteIds,
          instrumentId: payload.instrumentId,
        })
      );
    }

    const result = removeCrossStaffBeamsForNotes({
      noteIds: noteIds.map(String),
      crossStaffBeams,
    });
    if (!result.changed) {
      return rejectedEditResult(
        state,
        diagnosticsToCommand(String(command.id), result.diagnostics)
      );
    }
    return appliedEditResult(
      { ...state, crossStaffBeams: result.crossStaffBeams },
      rhythmicChangeSet({
        state,
        context,
        relationIds: result.changedGroupIds,
        noteIds,
        instrumentId: payload.instrumentId,
      }),
      diagnosticsToCommand(String(command.id), result.diagnostics)
    );
  },
};

export function registerFullScoreTupletBeamHandlers(
  registry: EditCommandRegistry<CommandBusHistoryState>
): { ok: true } | { ok: false; diagnostic: EditCommandDiagnostic } {
  const handlers = [
    createTupletV1Handler,
    updateTupletV1Handler,
    removeTupletV1Handler,
    createBeamGroupV1Handler,
    breakBeamV1Handler,
    removeBeamOverrideV1Handler,
    restoreAutomaticBeamingV1Handler,
    createCrossStaffBeamV1Handler,
    removeCrossStaffBeamV1Handler,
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

export function createFullScoreTupletBeamRegistry(): EditCommandRegistry<CommandBusHistoryState> {
  const registry = createEditCommandRegistry<CommandBusHistoryState>();
  registerFullScoreTupletBeamHandlers(registry);
  return registry;
}
