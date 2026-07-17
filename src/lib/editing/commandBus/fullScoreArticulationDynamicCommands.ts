/**
 * Phase 3G.4 — Full Score articulation and dynamic mutation command handlers.
 */

import { resolvePartVoiceCatalog } from "@/lib/notation/voices";
import type { NotationVoiceDefinition } from "@/lib/notation/voices/types";
import { emptyVoiceRoutingState } from "@/lib/notation/voices";
import {
  addArticulation,
  removeArticulation,
  setArticulationPlacement,
} from "@/lib/notation/expressive/articulationCommands";
import { buildStableArticulationId } from "@/lib/notation/expressive/expressiveMarkIds";
import {
  addDynamicMark,
  removeDynamicMark,
  replaceDynamicMark,
  resolveDynamicAnchorFromCaret,
  setDynamicPlacement,
  type DynamicCaretAnchorInput,
} from "@/lib/notation/expressive/dynamicCommands";
import type { Note, Tracks, TrackFamily } from "@/types/music";
import {
  articulationTargetNoteIds,
  cloneExpressiveMarkState,
  emptyExpressiveMarkState,
  isSupportedDynamicKind,
  normalizeArticulationTarget,
  SUPPORTED_ARTICULATION_KINDS,
  type ArticulationKind,
  type DynamicKind,
  type ExpressiveMarkState,
  type MarkPlacement,
} from "@/types/expressiveMarks";
import {
  asInstrumentId,
  asMeasureId,
  asNoteId,
  asStaffId,
  type InstrumentId,
  type MeasureId,
  type NoteId,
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

export const ADD_ARTICULATION_V1 = "ADD_ARTICULATION_V1" as const;
export const REMOVE_ARTICULATION_V1 = "REMOVE_ARTICULATION_V1" as const;
export const SET_ARTICULATION_KIND_V1 = "SET_ARTICULATION_KIND_V1" as const;
export const SET_ARTICULATION_PLACEMENT_V1 =
  "SET_ARTICULATION_PLACEMENT_V1" as const;
export const ADD_DYNAMIC_V1 = "ADD_DYNAMIC_V1" as const;
export const REPLACE_DYNAMIC_V1 = "REPLACE_DYNAMIC_V1" as const;
export const REMOVE_DYNAMIC_V1 = "REMOVE_DYNAMIC_V1" as const;
export const SET_DYNAMIC_KIND_V1 = "SET_DYNAMIC_KIND_V1" as const;
export const SET_DYNAMIC_PLACEMENT_V1 = "SET_DYNAMIC_PLACEMENT_V1" as const;

export const FULL_SCORE_ARTICULATION_DYNAMIC_COMMAND_VERSION = 1 as const;

export const FULL_SCORE_ARTICULATION_DYNAMIC_HANDLER_CAPABILITIES: EditCommandHandlerCapabilities =
  {
    allowedSources: ["fullScore", "currentPart", "system"],
    allowedSurfaces: ["fullScore", "currentPart", "headless"],
    requiresActiveInstrument: false,
    headlessSafe: true,
  };

export type AddArticulationPayloadV1 = {
  noteIds: NoteId[];
  instrumentId: InstrumentId;
  kind: ArticulationKind;
  placement?: MarkPlacement;
};

export type RemoveArticulationPayloadV1 = {
  noteIds?: NoteId[];
  articulationId?: string;
  instrumentId?: InstrumentId;
  kind?: ArticulationKind;
};

export type SetArticulationKindPayloadV1 = {
  kind: ArticulationKind;
  articulationId?: string;
  noteIds?: NoteId[];
  instrumentId?: InstrumentId;
};

export type SetArticulationPlacementPayloadV1 = {
  placement: MarkPlacement;
  articulationId?: string;
  noteIds?: NoteId[];
  instrumentId?: InstrumentId;
};

export type AddDynamicPayloadV1 = {
  kind: DynamicKind;
  caret: DynamicCaretAnchorInput;
  placement?: MarkPlacement;
};

export type ReplaceDynamicPayloadV1 = {
  kind: DynamicKind;
  dynamicMarkId?: string;
  caret?: DynamicCaretAnchorInput;
  placement?: MarkPlacement;
};

export type RemoveDynamicPayloadV1 = {
  dynamicMarkId?: string;
  caret?: DynamicCaretAnchorInput;
};

export type SetDynamicKindPayloadV1 = {
  kind: DynamicKind;
  dynamicMarkId?: string;
  caret?: DynamicCaretAnchorInput;
  placement?: MarkPlacement;
};

export type SetDynamicPlacementPayloadV1 = {
  placement: MarkPlacement;
  dynamicMarkId?: string;
  caret?: DynamicCaretAnchorInput;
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

function articulationDocumentSlice(
  context: Readonly<EditCommandContext>
): Pick<OrchestralScoreDocument, "instruments" | "staves" | "staffTrackMappings"> {
  const doc = context.scoreDocument;
  if (doc) {
    return {
      instruments: doc.instruments ?? [],
      staves: doc.staves ?? [],
      staffTrackMappings: doc.staffTrackMappings ?? [],
    };
  }
  return { instruments: [], staves: [], staffTrackMappings: [] };
}

function dynamicDocumentSlice(
  context: Readonly<EditCommandContext>
): Pick<OrchestralScoreDocument, "instruments" | "staves" | "timeline"> {
  const doc = context.scoreDocument as OrchestralScoreDocument | undefined;
  if (doc?.timeline?.measures) {
    return {
      instruments: doc.instruments ?? [],
      staves: doc.staves ?? [],
      timeline: doc.timeline,
    };
  }
  return {
    instruments: [],
    staves: [],
    timeline: { measures: [] },
  };
}

function articulationDiagnosticsToCommand(
  commandId: string,
  diagnostics: readonly { code: string; message: string; noteId?: string }[]
): EditCommandDiagnostic[] {
  return diagnostics.map((d) =>
    diag(commandId, d.code, d.message, d.noteId ? [d.noteId] : undefined)
  );
}

function dynamicDiagnosticsToCommand(
  commandId: string,
  diagnostics: readonly { code: string; message: string; markId?: string }[]
): EditCommandDiagnostic[] {
  return diagnostics.map((d) =>
    diag(commandId, d.code, d.message, d.markId ? [d.markId] : undefined)
  );
}

function isSupportedArticulationKind(kind: string): kind is ArticulationKind {
  return (SUPPORTED_ARTICULATION_KINDS as readonly string[]).includes(kind);
}

function expressiveChangeSet(input: {
  state: CommandBusHistoryState;
  context: Readonly<EditCommandContext>;
  engravingMarkIds: readonly string[];
  noteIds?: readonly NoteId[];
  instrumentIds?: readonly InstrumentId[];
  staffIds?: readonly StaffId[];
  measureIds?: readonly MeasureId[];
}): ReturnType<typeof createEditChangeSet> {
  const measureBeats = input.context.measureBeats ?? 4;
  const noteIds: NoteId[] = [];
  const instrumentIds: InstrumentId[] = [...(input.instrumentIds ?? [])];
  const staffIds: StaffId[] = [...(input.staffIds ?? [])];
  const measureIds: MeasureId[] = [...(input.measureIds ?? [])];

  for (const id of input.noteIds ?? []) {
    const note = findNote(input.state.tracks, String(id));
    if (!note) continue;
    noteIds.push(asNoteId(String(id)));
    instrumentIds.push(asInstrumentId(String(note.instrument)));
    const staff = input.state.noteRouting?.assignments?.[note.id]?.staffId;
    if (staff) staffIds.push(asStaffId(String(staff)));
    const order = measureOrderOf(note, measureBeats);
    const measure = input.context.measures?.find((m: { order: number }) => m.order === order);
    if (measure) measureIds.push(asMeasureId(String(measure.id)));
  }

  return createEditChangeSet({
    engravingMarkIds: input.engravingMarkIds,
    noteIds,
    instrumentIds,
    staffIds,
    measureIds,
  });
}

function dynamicAnchorChangeSetIds(
  anchor: NonNullable<
    ReturnType<typeof resolveDynamicAnchorFromCaret>["anchor"]
  >
) {
  return {
    instrumentIds: [anchor.instrumentId],
    staffIds: [anchor.staffId],
    measureIds: [anchor.measureId],
  };
}

function setArticulationKindById(
  expressiveMarks: ExpressiveMarkState,
  articulationId: string,
  kind: ArticulationKind
): {
  expressiveMarks: ExpressiveMarkState;
  changedArticulationIds: string[];
  diagnostics: { code: string; message: string }[];
  changed: boolean;
} {
  const existing = expressiveMarks.articulations[articulationId];
  if (!existing) {
    return {
      expressiveMarks,
      changedArticulationIds: [],
      diagnostics: [
        {
          code: "ARTICULATION_TARGET_MISSING",
          message: "Articulation mark not found",
        },
      ],
      changed: false,
    };
  }
  if (existing.kind === kind) {
    return {
      expressiveMarks,
      changedArticulationIds: [],
      diagnostics: [],
      changed: false,
    };
  }

  const next = cloneExpressiveMarkState(expressiveMarks);
  delete next.articulations[articulationId];

  const id = buildStableArticulationId(
    existing.instrumentId,
    existing.voiceId,
    existing.target,
    kind
  );
  if (next.articulations[String(id)]) {
    return {
      expressiveMarks,
      changedArticulationIds: [],
      diagnostics: [
        {
          code: "ARTICULATION_DUPLICATE",
          message: `Articulation ${kind} already exists on this target`,
        },
      ],
      changed: false,
    };
  }

  next.articulations[String(id)] = {
    ...existing,
    id,
    kind,
    target: normalizeArticulationTarget(existing.target),
    origin: "explicit",
  };

  return {
    expressiveMarks: next,
    changedArticulationIds: [String(id)],
    diagnostics: [],
    changed: true,
  };
}

function setArticulationPlacementById(
  expressiveMarks: ExpressiveMarkState,
  articulationId: string,
  placement: MarkPlacement
): {
  expressiveMarks: ExpressiveMarkState;
  changedArticulationIds: string[];
  changed: boolean;
} {
  const existing = expressiveMarks.articulations[articulationId];
  if (!existing || existing.placement === placement) {
    return {
      expressiveMarks,
      changedArticulationIds: [],
      changed: false,
    };
  }
  const next = cloneExpressiveMarkState(expressiveMarks);
  next.articulations[articulationId] = { ...existing, placement };
  return {
    expressiveMarks: next,
    changedArticulationIds: [articulationId],
    changed: true,
  };
}

function removeArticulationById(
  expressiveMarks: ExpressiveMarkState,
  articulationId: string
): {
  expressiveMarks: ExpressiveMarkState;
  changedArticulationIds: string[];
  changed: boolean;
} {
  const existing = expressiveMarks.articulations[articulationId];
  if (!existing) {
    return {
      expressiveMarks,
      changedArticulationIds: [],
      changed: false,
    };
  }
  const next = cloneExpressiveMarkState(expressiveMarks);
  delete next.articulations[articulationId];
  return {
    expressiveMarks: next,
    changedArticulationIds: [articulationId],
    changed: true,
  };
}

function noteIdsForArticulation(
  marks: ExpressiveMarkState,
  articulationId: string
): NoteId[] {
  const mark = marks.articulations[articulationId];
  if (!mark) return [];
  return articulationTargetNoteIds(mark.target).map((id) => asNoteId(String(id)));
}

export const addArticulationV1Handler: EditCommandHandler<
  CommandBusHistoryState,
  EditCommandEnvelope<typeof ADD_ARTICULATION_V1, AddArticulationPayloadV1>
> = {
  type: ADD_ARTICULATION_V1,
  version: FULL_SCORE_ARTICULATION_DYNAMIC_COMMAND_VERSION,
  capabilities: FULL_SCORE_ARTICULATION_DYNAMIC_HANDLER_CAPABILITIES,

  validate(state, command, context) {
    const noteIds = sortedUniqueNoteIds(command.payload.noteIds);
    if (noteIds.length === 0) {
      return [
        diag(
          String(command.id),
          "ARTICULATION_SELECTION_EMPTY",
          "Select notes to add an articulation"
        ),
      ];
    }
    const result = addArticulation({
      noteIds: noteIds.map(String),
      kind: command.payload.kind,
      instrumentId: String(command.payload.instrumentId),
      tracks: state.tracks,
      noteRouting: state.noteRouting,
      voiceRouting: state.voiceRouting ?? emptyVoiceRoutingState(),
      voiceDefinitions: voiceDefinitionsForInstrument(
        state,
        context,
        command.payload.instrumentId
      ),
      expressiveMarks: state.expressiveMarks ?? emptyExpressiveMarkState(),
      document: articulationDocumentSlice(context),
      placement: command.payload.placement,
    });
    return articulationDiagnosticsToCommand(String(command.id), result.diagnostics);
  },

  execute(state, command, context) {
    const noteIds = sortedUniqueNoteIds(command.payload.noteIds);
    const result = addArticulation({
      noteIds: noteIds.map(String),
      kind: command.payload.kind,
      instrumentId: String(command.payload.instrumentId),
      tracks: state.tracks,
      noteRouting: state.noteRouting,
      voiceRouting: state.voiceRouting ?? emptyVoiceRoutingState(),
      voiceDefinitions: voiceDefinitionsForInstrument(
        state,
        context,
        command.payload.instrumentId
      ),
      expressiveMarks: state.expressiveMarks ?? emptyExpressiveMarkState(),
      document: articulationDocumentSlice(context),
      placement: command.payload.placement,
    });
    if (!result.changed) {
      return rejectedEditResult(
        state,
        articulationDiagnosticsToCommand(String(command.id), result.diagnostics)
      );
    }
    return appliedEditResult(
      { ...state, expressiveMarks: result.expressiveMarks },
      expressiveChangeSet({
        state,
        context,
        engravingMarkIds: result.changedArticulationIds,
        noteIds,
        instrumentIds: [command.payload.instrumentId],
      }),
      articulationDiagnosticsToCommand(String(command.id), result.diagnostics)
    );
  },
};

export const removeArticulationV1Handler: EditCommandHandler<
  CommandBusHistoryState,
  EditCommandEnvelope<typeof REMOVE_ARTICULATION_V1, RemoveArticulationPayloadV1>
> = {
  type: REMOVE_ARTICULATION_V1,
  version: FULL_SCORE_ARTICULATION_DYNAMIC_COMMAND_VERSION,
  capabilities: FULL_SCORE_ARTICULATION_DYNAMIC_HANDLER_CAPABILITIES,

  validate(state, command) {
    if (command.payload.articulationId) return [];
    const noteIds = sortedUniqueNoteIds(command.payload.noteIds);
    if (noteIds.length === 0) {
      return [
        diag(
          String(command.id),
          "ARTICULATION_REMOVE_TARGET_MISSING",
          "Remove articulation requires noteIds or articulationId"
        ),
      ];
    }
    return [];
  },

  execute(state, command, context) {
    const marks = state.expressiveMarks ?? emptyExpressiveMarkState();
    if (command.payload.articulationId) {
      const noteIds = noteIdsForArticulation(
        marks,
        command.payload.articulationId
      );
      const result = removeArticulationById(
        marks,
        command.payload.articulationId
      );
      if (!result.changed) {
        return rejectedEditResult(state, [
          diag(
            String(command.id),
            "ARTICULATION_TARGET_MISSING",
            "Articulation mark not found",
            [command.payload.articulationId]
          ),
        ]);
      }
      return appliedEditResult(
        { ...state, expressiveMarks: result.expressiveMarks },
        expressiveChangeSet({
          state,
          context,
          engravingMarkIds: result.changedArticulationIds,
          noteIds,
          instrumentIds: command.payload.instrumentId
            ? [command.payload.instrumentId]
            : [],
        })
      );
    }

    const noteIds = sortedUniqueNoteIds(command.payload.noteIds);
    const result = removeArticulation({
      noteIds: noteIds.map(String),
      expressiveMarks: marks,
      kind: command.payload.kind,
    });
    if (!result.changed) {
      return rejectedEditResult(
        state,
        articulationDiagnosticsToCommand(String(command.id), result.diagnostics)
      );
    }
    return appliedEditResult(
      { ...state, expressiveMarks: result.expressiveMarks },
      expressiveChangeSet({
        state,
        context,
        engravingMarkIds: result.changedArticulationIds,
        noteIds,
        instrumentIds: command.payload.instrumentId
          ? [command.payload.instrumentId]
          : [],
      }),
      articulationDiagnosticsToCommand(String(command.id), result.diagnostics)
    );
  },
};

export const setArticulationKindV1Handler: EditCommandHandler<
  CommandBusHistoryState,
  EditCommandEnvelope<
    typeof SET_ARTICULATION_KIND_V1,
    SetArticulationKindPayloadV1
  >
> = {
  type: SET_ARTICULATION_KIND_V1,
  version: FULL_SCORE_ARTICULATION_DYNAMIC_COMMAND_VERSION,
  capabilities: FULL_SCORE_ARTICULATION_DYNAMIC_HANDLER_CAPABILITIES,

  validate(_state, command) {
    if (!isSupportedArticulationKind(command.payload.kind)) {
      return [
        diag(
          String(command.id),
          "ARTICULATION_UNSUPPORTED_KIND",
          `Unsupported articulation kind: ${String(command.payload.kind)}`
        ),
      ];
    }
    if (!command.payload.articulationId && !command.payload.noteIds?.length) {
      return [
        diag(
          String(command.id),
          "ARTICULATION_KIND_TARGET_MISSING",
          "Set articulation kind requires articulationId or noteIds"
        ),
      ];
    }
    return [];
  },

  execute(state, command, context) {
    const marks = state.expressiveMarks ?? emptyExpressiveMarkState();
    if (command.payload.articulationId) {
      const noteIds = noteIdsForArticulation(
        marks,
        command.payload.articulationId
      );
      const result = setArticulationKindById(
        marks,
        command.payload.articulationId,
        command.payload.kind
      );
      if (!result.changed) {
        return rejectedEditResult(
          state,
          articulationDiagnosticsToCommand(String(command.id), result.diagnostics)
        );
      }
      return appliedEditResult(
        { ...state, expressiveMarks: result.expressiveMarks },
        expressiveChangeSet({
          state,
          context,
          engravingMarkIds: result.changedArticulationIds,
          noteIds,
          instrumentIds: command.payload.instrumentId
            ? [command.payload.instrumentId]
            : [],
        }),
        articulationDiagnosticsToCommand(String(command.id), result.diagnostics)
      );
    }

    const noteIds = sortedUniqueNoteIds(command.payload.noteIds);
    const intersecting = Object.values(marks.articulations).filter((mark) =>
      articulationTargetNoteIds(mark.target).some((id) =>
        noteIds.map(String).includes(String(id))
      )
    );
    if (intersecting.length !== 1) {
      return rejectedEditResult(state, [
        diag(
          String(command.id),
          "ARTICULATION_KIND_AMBIGUOUS",
          "Select a single articulation mark to change kind"
        ),
      ]);
    }
    const result = setArticulationKindById(
      marks,
      String(intersecting[0]!.id),
      command.payload.kind
    );
    if (!result.changed) {
      return rejectedEditResult(
        state,
        articulationDiagnosticsToCommand(String(command.id), result.diagnostics)
      );
    }
    return appliedEditResult(
      { ...state, expressiveMarks: result.expressiveMarks },
      expressiveChangeSet({
        state,
        context,
        engravingMarkIds: result.changedArticulationIds,
        noteIds,
        instrumentIds: command.payload.instrumentId
          ? [command.payload.instrumentId]
          : [],
      }),
      articulationDiagnosticsToCommand(String(command.id), result.diagnostics)
    );
  },
};

export const setArticulationPlacementV1Handler: EditCommandHandler<
  CommandBusHistoryState,
  EditCommandEnvelope<
    typeof SET_ARTICULATION_PLACEMENT_V1,
    SetArticulationPlacementPayloadV1
  >
> = {
  type: SET_ARTICULATION_PLACEMENT_V1,
  version: FULL_SCORE_ARTICULATION_DYNAMIC_COMMAND_VERSION,
  capabilities: FULL_SCORE_ARTICULATION_DYNAMIC_HANDLER_CAPABILITIES,

  validate(_state, command) {
    if (!command.payload.articulationId && !command.payload.noteIds?.length) {
      return [
        diag(
          String(command.id),
          "ARTICULATION_PLACEMENT_TARGET_MISSING",
          "Set articulation placement requires articulationId or noteIds"
        ),
      ];
    }
    return [];
  },

  execute(state, command, context) {
    const marks = state.expressiveMarks ?? emptyExpressiveMarkState();
    if (command.payload.articulationId) {
      const noteIds = noteIdsForArticulation(
        marks,
        command.payload.articulationId
      );
      const result = setArticulationPlacementById(
        marks,
        command.payload.articulationId,
        command.payload.placement
      );
      if (!result.changed) {
        return rejectedEditResult(state, [
          diag(
            String(command.id),
            "ARTICULATION_TARGET_MISSING",
            "Articulation mark not found or placement unchanged",
            [command.payload.articulationId]
          ),
        ]);
      }
      return appliedEditResult(
        { ...state, expressiveMarks: result.expressiveMarks },
        expressiveChangeSet({
          state,
          context,
          engravingMarkIds: result.changedArticulationIds,
          noteIds,
          instrumentIds: command.payload.instrumentId
            ? [command.payload.instrumentId]
            : [],
        })
      );
    }

    const noteIds = sortedUniqueNoteIds(command.payload.noteIds);
    const result = setArticulationPlacement({
      noteIds: noteIds.map(String),
      expressiveMarks: marks,
      placement: command.payload.placement,
    });
    if (!result.changed) {
      return rejectedEditResult(
        state,
        articulationDiagnosticsToCommand(String(command.id), result.diagnostics)
      );
    }
    return appliedEditResult(
      { ...state, expressiveMarks: result.expressiveMarks },
      expressiveChangeSet({
        state,
        context,
        engravingMarkIds: result.changedArticulationIds,
        noteIds,
        instrumentIds: command.payload.instrumentId
          ? [command.payload.instrumentId]
          : [],
      }),
      articulationDiagnosticsToCommand(String(command.id), result.diagnostics)
    );
  },
};

export const addDynamicV1Handler: EditCommandHandler<
  CommandBusHistoryState,
  EditCommandEnvelope<typeof ADD_DYNAMIC_V1, AddDynamicPayloadV1>
> = {
  type: ADD_DYNAMIC_V1,
  version: FULL_SCORE_ARTICULATION_DYNAMIC_COMMAND_VERSION,
  capabilities: FULL_SCORE_ARTICULATION_DYNAMIC_HANDLER_CAPABILITIES,

  validate(state, command, context) {
    if (!isSupportedDynamicKind(command.payload.kind)) {
      return [
        diag(
          String(command.id),
          "DYNAMIC_KIND_UNSUPPORTED",
          `Unsupported dynamic kind: ${String(command.payload.kind)}`
        ),
      ];
    }
    const result = addDynamicMark({
      kind: command.payload.kind,
      caret: command.payload.caret,
      expressiveMarks: state.expressiveMarks ?? emptyExpressiveMarkState(),
      document: dynamicDocumentSlice(context),
      placement: command.payload.placement,
    });
    return dynamicDiagnosticsToCommand(String(command.id), result.diagnostics);
  },

  execute(state, command, context) {
    const result = addDynamicMark({
      kind: command.payload.kind,
      caret: command.payload.caret,
      expressiveMarks: state.expressiveMarks ?? emptyExpressiveMarkState(),
      document: dynamicDocumentSlice(context),
      placement: command.payload.placement,
    });
    if (!result.changed) {
      return rejectedEditResult(
        state,
        dynamicDiagnosticsToCommand(String(command.id), result.diagnostics)
      );
    }
    const anchor = resolveDynamicAnchorFromCaret(
      command.payload.caret,
      dynamicDocumentSlice(context)
    ).anchor;
    return appliedEditResult(
      { ...state, expressiveMarks: result.expressiveMarks },
      expressiveChangeSet({
        state,
        context,
        engravingMarkIds: result.changedDynamicIds,
        ...(anchor ? dynamicAnchorChangeSetIds(anchor) : {}),
      }),
      dynamicDiagnosticsToCommand(String(command.id), result.diagnostics)
    );
  },
};

export const replaceDynamicV1Handler: EditCommandHandler<
  CommandBusHistoryState,
  EditCommandEnvelope<typeof REPLACE_DYNAMIC_V1, ReplaceDynamicPayloadV1>
> = {
  type: REPLACE_DYNAMIC_V1,
  version: FULL_SCORE_ARTICULATION_DYNAMIC_COMMAND_VERSION,
  capabilities: FULL_SCORE_ARTICULATION_DYNAMIC_HANDLER_CAPABILITIES,

  validate(state, command, context) {
    if (!isSupportedDynamicKind(command.payload.kind)) {
      return [
        diag(
          String(command.id),
          "DYNAMIC_KIND_UNSUPPORTED",
          `Unsupported dynamic kind: ${String(command.payload.kind)}`
        ),
      ];
    }
    const result = replaceDynamicMark({
      kind: command.payload.kind,
      dynamicMarkId: command.payload.dynamicMarkId,
      caret: command.payload.caret,
      expressiveMarks: state.expressiveMarks ?? emptyExpressiveMarkState(),
      document: dynamicDocumentSlice(context),
      placement: command.payload.placement,
    });
    return dynamicDiagnosticsToCommand(String(command.id), result.diagnostics);
  },

  execute(state, command, context) {
    const before = state.expressiveMarks ?? emptyExpressiveMarkState();
    const existing =
      command.payload.dynamicMarkId != null
        ? before.dynamics[String(command.payload.dynamicMarkId)]
        : null;
    const result = replaceDynamicMark({
      kind: command.payload.kind,
      dynamicMarkId: command.payload.dynamicMarkId,
      caret: command.payload.caret,
      expressiveMarks: before,
      document: dynamicDocumentSlice(context),
      placement: command.payload.placement,
    });
    if (!result.changed) {
      return rejectedEditResult(
        state,
        dynamicDiagnosticsToCommand(String(command.id), result.diagnostics)
      );
    }
    const anchor =
      existing?.anchor ??
      resolveDynamicAnchorFromCaret(
        command.payload.caret ?? {},
        dynamicDocumentSlice(context)
      ).anchor;
    const engravingMarkIds = [
      ...(existing ? [String(existing.id)] : []),
      ...result.changedDynamicIds,
    ];
    return appliedEditResult(
      { ...state, expressiveMarks: result.expressiveMarks },
      expressiveChangeSet({
        state,
        context,
        engravingMarkIds,
        ...(anchor ? dynamicAnchorChangeSetIds(anchor) : {}),
      }),
      dynamicDiagnosticsToCommand(String(command.id), result.diagnostics)
    );
  },
};

export const removeDynamicV1Handler: EditCommandHandler<
  CommandBusHistoryState,
  EditCommandEnvelope<typeof REMOVE_DYNAMIC_V1, RemoveDynamicPayloadV1>
> = {
  type: REMOVE_DYNAMIC_V1,
  version: FULL_SCORE_ARTICULATION_DYNAMIC_COMMAND_VERSION,
  capabilities: FULL_SCORE_ARTICULATION_DYNAMIC_HANDLER_CAPABILITIES,

  validate(state, command, context) {
    const result = removeDynamicMark({
      dynamicMarkId: command.payload.dynamicMarkId,
      caret: command.payload.caret,
      expressiveMarks: state.expressiveMarks ?? emptyExpressiveMarkState(),
      document: dynamicDocumentSlice(context),
    });
    return dynamicDiagnosticsToCommand(String(command.id), result.diagnostics);
  },

  execute(state, command, context) {
    const before = state.expressiveMarks ?? emptyExpressiveMarkState();
    const existing =
      command.payload.dynamicMarkId != null
        ? before.dynamics[String(command.payload.dynamicMarkId)]
        : null;
    const result = removeDynamicMark({
      dynamicMarkId: command.payload.dynamicMarkId,
      caret: command.payload.caret,
      expressiveMarks: before,
      document: dynamicDocumentSlice(context),
    });
    if (!result.changed) {
      return rejectedEditResult(
        state,
        dynamicDiagnosticsToCommand(String(command.id), result.diagnostics)
      );
    }
    const anchor =
      existing?.anchor ??
      resolveDynamicAnchorFromCaret(
        command.payload.caret ?? {},
        dynamicDocumentSlice(context)
      ).anchor;
    return appliedEditResult(
      { ...state, expressiveMarks: result.expressiveMarks },
      expressiveChangeSet({
        state,
        context,
        engravingMarkIds: result.changedDynamicIds,
        ...(anchor ? dynamicAnchorChangeSetIds(anchor) : {}),
      }),
      dynamicDiagnosticsToCommand(String(command.id), result.diagnostics)
    );
  },
};

export const setDynamicKindV1Handler: EditCommandHandler<
  CommandBusHistoryState,
  EditCommandEnvelope<typeof SET_DYNAMIC_KIND_V1, SetDynamicKindPayloadV1>
> = {
  type: SET_DYNAMIC_KIND_V1,
  version: FULL_SCORE_ARTICULATION_DYNAMIC_COMMAND_VERSION,
  capabilities: FULL_SCORE_ARTICULATION_DYNAMIC_HANDLER_CAPABILITIES,

  validate(state, command, context) {
    if (!isSupportedDynamicKind(command.payload.kind)) {
      return [
        diag(
          String(command.id),
          "DYNAMIC_KIND_UNSUPPORTED",
          `Unsupported dynamic kind: ${String(command.payload.kind)}`
        ),
      ];
    }
    const result = replaceDynamicMark({
      kind: command.payload.kind,
      dynamicMarkId: command.payload.dynamicMarkId,
      caret: command.payload.caret,
      expressiveMarks: state.expressiveMarks ?? emptyExpressiveMarkState(),
      document: dynamicDocumentSlice(context),
      placement: command.payload.placement,
    });
    return dynamicDiagnosticsToCommand(String(command.id), result.diagnostics);
  },

  execute(state, command, context) {
    const before = state.expressiveMarks ?? emptyExpressiveMarkState();
    const existing =
      command.payload.dynamicMarkId != null
        ? before.dynamics[String(command.payload.dynamicMarkId)]
        : null;
    const result = replaceDynamicMark({
      kind: command.payload.kind,
      dynamicMarkId: command.payload.dynamicMarkId,
      caret: command.payload.caret,
      expressiveMarks: before,
      document: dynamicDocumentSlice(context),
      placement: command.payload.placement,
    });
    if (!result.changed) {
      return rejectedEditResult(
        state,
        dynamicDiagnosticsToCommand(String(command.id), result.diagnostics)
      );
    }
    const anchor =
      existing?.anchor ??
      resolveDynamicAnchorFromCaret(
        command.payload.caret ?? {},
        dynamicDocumentSlice(context)
      ).anchor;
    const engravingMarkIds = [
      ...(existing ? [String(existing.id)] : []),
      ...result.changedDynamicIds,
    ];
    return appliedEditResult(
      { ...state, expressiveMarks: result.expressiveMarks },
      expressiveChangeSet({
        state,
        context,
        engravingMarkIds,
        ...(anchor ? dynamicAnchorChangeSetIds(anchor) : {}),
      }),
      dynamicDiagnosticsToCommand(String(command.id), result.diagnostics)
    );
  },
};

export const setDynamicPlacementV1Handler: EditCommandHandler<
  CommandBusHistoryState,
  EditCommandEnvelope<
    typeof SET_DYNAMIC_PLACEMENT_V1,
    SetDynamicPlacementPayloadV1
  >
> = {
  type: SET_DYNAMIC_PLACEMENT_V1,
  version: FULL_SCORE_ARTICULATION_DYNAMIC_COMMAND_VERSION,
  capabilities: FULL_SCORE_ARTICULATION_DYNAMIC_HANDLER_CAPABILITIES,

  validate(state, command, context) {
    const result = setDynamicPlacement({
      dynamicMarkId: command.payload.dynamicMarkId,
      caret: command.payload.caret,
      expressiveMarks: state.expressiveMarks ?? emptyExpressiveMarkState(),
      document: dynamicDocumentSlice(context),
      placement: command.payload.placement,
    });
    return dynamicDiagnosticsToCommand(String(command.id), result.diagnostics);
  },

  execute(state, command, context) {
    const before = state.expressiveMarks ?? emptyExpressiveMarkState();
    const existing =
      command.payload.dynamicMarkId != null
        ? before.dynamics[String(command.payload.dynamicMarkId)]
        : null;
    const result = setDynamicPlacement({
      dynamicMarkId: command.payload.dynamicMarkId,
      caret: command.payload.caret,
      expressiveMarks: before,
      document: dynamicDocumentSlice(context),
      placement: command.payload.placement,
    });
    if (!result.changed) {
      return rejectedEditResult(
        state,
        dynamicDiagnosticsToCommand(String(command.id), result.diagnostics)
      );
    }
    const anchor =
      existing?.anchor ??
      resolveDynamicAnchorFromCaret(
        command.payload.caret ?? {},
        dynamicDocumentSlice(context)
      ).anchor;
    return appliedEditResult(
      { ...state, expressiveMarks: result.expressiveMarks },
      expressiveChangeSet({
        state,
        context,
        engravingMarkIds: result.changedDynamicIds,
        ...(anchor ? dynamicAnchorChangeSetIds(anchor) : {}),
      }),
      dynamicDiagnosticsToCommand(String(command.id), result.diagnostics)
    );
  },
};

export function registerFullScoreArticulationDynamicHandlers(
  registry: EditCommandRegistry<CommandBusHistoryState>
): { ok: true } | { ok: false; diagnostic: EditCommandDiagnostic } {
  const handlers = [
    addArticulationV1Handler,
    removeArticulationV1Handler,
    setArticulationKindV1Handler,
    setArticulationPlacementV1Handler,
    addDynamicV1Handler,
    replaceDynamicV1Handler,
    removeDynamicV1Handler,
    setDynamicKindV1Handler,
    setDynamicPlacementV1Handler,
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

export function createFullScoreArticulationDynamicRegistry(): EditCommandRegistry<CommandBusHistoryState> {
  const registry = createEditCommandRegistry<CommandBusHistoryState>();
  registerFullScoreArticulationDynamicHandlers(registry);
  return registry;
}
