/**
 * Phase 3G.5 — Full Score hairpin and expression-text mutation command handlers.
 */

import { buildStableExpressionTextId } from "@/lib/notation/expressive/expressiveMarkIds";
import {
  createHairpin,
  removeHairpin,
  resolveHairpinAnchor,
  setHairpinKind,
  setHairpinPlacement,
  updateHairpinRange,
  type HairpinAnchorInput,
} from "@/lib/notation/expressive/hairpinCommands";
import {
  addExpressionText,
  removeExpressionText,
  resolveExpressionTextAnchorFromCaret,
  sanitizeExpressionPlainText,
  setExpressionTextPlacement,
  setExpressionTextStyle,
  updateExpressionText,
  type ExpressionTextCaretAnchorInput,
} from "@/lib/notation/expressive/expressionTextCommands";
import {
  cloneExpressiveMarkState,
  emptyExpressiveMarkState,
  isSupportedExpressionTextCategory,
  isSupportedExpressionTextStyle,
  isSupportedHairpinKind,
  type ExpressionTextCategory,
  type ExpressionTextStyle,
  type ExpressiveMarkState,
  type HairpinKind,
  type MarkPlacement,
  type StaffPositionAnchor,
} from "@/types/expressiveMarks";
import {
  asInstrumentId,
  asMeasureId,
  asStaffId,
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

export const CREATE_HAIRPIN_V1 = "CREATE_HAIRPIN_V1" as const;
export const REMOVE_HAIRPIN_V1 = "REMOVE_HAIRPIN_V1" as const;
export const SET_HAIRPIN_KIND_V1 = "SET_HAIRPIN_KIND_V1" as const;
export const SET_HAIRPIN_PLACEMENT_V1 = "SET_HAIRPIN_PLACEMENT_V1" as const;
export const UPDATE_HAIRPIN_RANGE_V1 = "UPDATE_HAIRPIN_RANGE_V1" as const;
export const ADD_EXPRESSION_TEXT_V1 = "ADD_EXPRESSION_TEXT_V1" as const;
export const UPDATE_EXPRESSION_TEXT_V1 = "UPDATE_EXPRESSION_TEXT_V1" as const;
export const REMOVE_EXPRESSION_TEXT_V1 = "REMOVE_EXPRESSION_TEXT_V1" as const;
export const SET_EXPRESSION_CATEGORY_V1 = "SET_EXPRESSION_CATEGORY_V1" as const;
export const SET_EXPRESSION_PLACEMENT_V1 =
  "SET_EXPRESSION_PLACEMENT_V1" as const;
export const SET_EXPRESSION_STYLE_V1 = "SET_EXPRESSION_STYLE_V1" as const;

export const FULL_SCORE_HAIRPIN_EXPRESSION_COMMAND_VERSION = 1 as const;

export const FULL_SCORE_HAIRPIN_EXPRESSION_HANDLER_CAPABILITIES: EditCommandHandlerCapabilities =
  {
    allowedSources: ["fullScore", "currentPart", "system"],
    allowedSurfaces: ["fullScore", "currentPart", "headless"],
    requiresActiveInstrument: false,
    headlessSafe: true,
  };

type CreateHairpinPayloadV1 = {
  kind: HairpinKind;
  start: HairpinAnchorInput;
  end: HairpinAnchorInput;
  placement?: MarkPlacement;
};

type RemoveHairpinPayloadV1 = {
  hairpinId: string;
};

type SetHairpinKindPayloadV1 = {
  hairpinId: string;
  kind: HairpinKind;
};

type SetHairpinPlacementPayloadV1 = {
  hairpinId: string;
  placement: MarkPlacement;
};

type UpdateHairpinRangePayloadV1 = {
  hairpinId: string;
  start?: HairpinAnchorInput | null;
  end?: HairpinAnchorInput | null;
};

type AddExpressionTextPayloadV1 = {
  text: string;
  category: ExpressionTextCategory;
  caret: ExpressionTextCaretAnchorInput;
  placement?: MarkPlacement;
  textStyle?: ExpressionTextStyle;
};

type UpdateExpressionTextPayloadV1 = {
  expressionTextId: string;
  text: string;
};

type RemoveExpressionTextPayloadV1 = {
  expressionTextId?: string | null;
  caret?: ExpressionTextCaretAnchorInput | null;
};

type SetExpressionCategoryPayloadV1 = {
  expressionTextId: string;
  category: ExpressionTextCategory;
};

type SetExpressionPlacementPayloadV1 = {
  expressionTextId?: string | null;
  caret?: ExpressionTextCaretAnchorInput | null;
  placement: MarkPlacement;
};

type SetExpressionStylePayloadV1 = {
  expressionTextId?: string | null;
  caret?: ExpressionTextCaretAnchorInput | null;
  textStyle: ExpressionTextStyle;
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

function expressiveDocumentSlice(
  context: Readonly<EditCommandContext>
): Pick<
  OrchestralScoreDocument,
  "instruments" | "staves" | "timeline"
> {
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

function hairpinDiagnosticsToCommand(
  commandId: string,
  diagnostics: readonly { code: string; message: string; markId?: string }[]
): EditCommandDiagnostic[] {
  return diagnostics.map((d) =>
    diag(commandId, d.code, d.message, d.markId ? [d.markId] : undefined)
  );
}

function expressionDiagnosticsToCommand(
  commandId: string,
  diagnostics: readonly { code: string; message: string; markId?: string }[]
): EditCommandDiagnostic[] {
  return diagnostics.map((d) =>
    diag(commandId, d.code, d.message, d.markId ? [d.markId] : undefined)
  );
}

function expressiveChangeSet(input: {
  context: Readonly<EditCommandContext>;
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

function anchorChangeSetIds(anchor: StaffPositionAnchor) {
  return {
    instrumentIds: [anchor.instrumentId],
    staffIds: [anchor.staffId],
    measureIds: [anchor.measureId],
  };
}

function hairpinSpanChangeSetIds(span: {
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

function setExpressionCategoryById(
  expressiveMarks: ExpressiveMarkState,
  expressionTextId: string,
  category: ExpressionTextCategory
): {
  expressiveMarks: ExpressiveMarkState;
  changedExpressionTextIds: string[];
  diagnostics: { code: string; message: string }[];
  changed: boolean;
} {
  const existing = expressiveMarks.expressionTexts[expressionTextId];
  if (!existing) {
    return {
      expressiveMarks,
      changedExpressionTextIds: [],
      diagnostics: [
        {
          code: "EXPRESSION_TEXT_TARGET_MISSING",
          message: "Expression text mark not found",
        },
      ],
      changed: false,
    };
  }
  if (existing.category === category) {
    return {
      expressiveMarks,
      changedExpressionTextIds: [],
      diagnostics: [],
      changed: false,
    };
  }

  const next = cloneExpressiveMarkState(expressiveMarks);
  delete next.expressionTexts[expressionTextId];
  const newId = buildStableExpressionTextId(
    existing.anchor.instrumentId,
    existing.anchor.staffId,
    existing.anchor.measureId,
    existing.anchor.position,
    category,
    existing.text,
    existing.placement
  );
  if (next.expressionTexts[String(newId)]) {
    return {
      expressiveMarks,
      changedExpressionTextIds: [],
      diagnostics: [
        {
          code: "EXPRESSION_TEXT_DUPLICATE",
          message: `Expression text already exists at this anchor with category ${category}`,
        },
      ],
      changed: false,
    };
  }
  next.expressionTexts[String(newId)] = {
    ...existing,
    id: newId,
    category,
  };
  return {
    expressiveMarks: next,
    changedExpressionTextIds: [expressionTextId, String(newId)],
    diagnostics: [],
    changed: true,
  };
}

export const createHairpinV1Handler: EditCommandHandler<
  CommandBusHistoryState,
  EditCommandEnvelope<typeof CREATE_HAIRPIN_V1, CreateHairpinPayloadV1>
> = {
  type: CREATE_HAIRPIN_V1,
  version: FULL_SCORE_HAIRPIN_EXPRESSION_COMMAND_VERSION,
  capabilities: FULL_SCORE_HAIRPIN_EXPRESSION_HANDLER_CAPABILITIES,

  validate(state, command, context) {
    if (!isSupportedHairpinKind(command.payload.kind)) {
      return [
        diag(
          String(command.id),
          "HAIRPIN_RANGE_INVALID",
          `Unsupported hairpin kind: ${String(command.payload.kind)}`
        ),
      ];
    }
    const result = createHairpin({
      kind: command.payload.kind,
      start: command.payload.start,
      end: command.payload.end,
      expressiveMarks: state.expressiveMarks ?? emptyExpressiveMarkState(),
      document: expressiveDocumentSlice(context),
      placement: command.payload.placement,
    });
    return hairpinDiagnosticsToCommand(String(command.id), result.diagnostics);
  },

  execute(state, command, context) {
    const result = createHairpin({
      kind: command.payload.kind,
      start: command.payload.start,
      end: command.payload.end,
      expressiveMarks: state.expressiveMarks ?? emptyExpressiveMarkState(),
      document: expressiveDocumentSlice(context),
      placement: command.payload.placement,
    });
    if (!result.changed) {
      return rejectedEditResult(
        state,
        hairpinDiagnosticsToCommand(String(command.id), result.diagnostics)
      );
    }
    const startResolved = resolveHairpinAnchor(
      command.payload.start,
      expressiveDocumentSlice(context)
    );
    const endResolved = resolveHairpinAnchor(
      command.payload.end,
      expressiveDocumentSlice(context)
    );
    const span =
      startResolved.anchor && endResolved.anchor
        ? { start: startResolved.anchor, end: endResolved.anchor }
        : null;
    return appliedEditResult(
      { ...state, expressiveMarks: result.expressiveMarks },
      expressiveChangeSet({
        context,
        engravingMarkIds: result.changedHairpinIds,
        ...(span ? hairpinSpanChangeSetIds(span) : {}),
      }),
      hairpinDiagnosticsToCommand(String(command.id), result.diagnostics)
    );
  },
};

export const removeHairpinV1Handler: EditCommandHandler<
  CommandBusHistoryState,
  EditCommandEnvelope<typeof REMOVE_HAIRPIN_V1, RemoveHairpinPayloadV1>
> = {
  type: REMOVE_HAIRPIN_V1,
  version: FULL_SCORE_HAIRPIN_EXPRESSION_COMMAND_VERSION,
  capabilities: FULL_SCORE_HAIRPIN_EXPRESSION_HANDLER_CAPABILITIES,

  validate(state, command) {
    const result = removeHairpin({
      hairpinId: command.payload.hairpinId,
      expressiveMarks: state.expressiveMarks ?? emptyExpressiveMarkState(),
    });
    return hairpinDiagnosticsToCommand(String(command.id), result.diagnostics);
  },

  execute(state, command, context) {
    const before = state.expressiveMarks ?? emptyExpressiveMarkState();
    const existing = before.hairpins[String(command.payload.hairpinId)];
    const result = removeHairpin({
      hairpinId: command.payload.hairpinId,
      expressiveMarks: before,
    });
    if (!result.changed) {
      return rejectedEditResult(
        state,
        hairpinDiagnosticsToCommand(String(command.id), result.diagnostics)
      );
    }
    return appliedEditResult(
      { ...state, expressiveMarks: result.expressiveMarks },
      expressiveChangeSet({
        context,
        engravingMarkIds: result.changedHairpinIds,
        ...(existing
          ? hairpinSpanChangeSetIds({ start: existing.start, end: existing.end })
          : {}),
      }),
      hairpinDiagnosticsToCommand(String(command.id), result.diagnostics)
    );
  },
};

export const setHairpinKindV1Handler: EditCommandHandler<
  CommandBusHistoryState,
  EditCommandEnvelope<typeof SET_HAIRPIN_KIND_V1, SetHairpinKindPayloadV1>
> = {
  type: SET_HAIRPIN_KIND_V1,
  version: FULL_SCORE_HAIRPIN_EXPRESSION_COMMAND_VERSION,
  capabilities: FULL_SCORE_HAIRPIN_EXPRESSION_HANDLER_CAPABILITIES,

  validate(state, command) {
    if (!isSupportedHairpinKind(command.payload.kind)) {
      return [
        diag(
          String(command.id),
          "HAIRPIN_RANGE_INVALID",
          `Unsupported hairpin kind: ${String(command.payload.kind)}`
        ),
      ];
    }
    const result = setHairpinKind({
      hairpinId: command.payload.hairpinId,
      kind: command.payload.kind,
      expressiveMarks: state.expressiveMarks ?? emptyExpressiveMarkState(),
    });
    return hairpinDiagnosticsToCommand(String(command.id), result.diagnostics);
  },

  execute(state, command, context) {
    const before = state.expressiveMarks ?? emptyExpressiveMarkState();
    const existing = before.hairpins[String(command.payload.hairpinId)];
    const result = setHairpinKind({
      hairpinId: command.payload.hairpinId,
      kind: command.payload.kind,
      expressiveMarks: before,
    });
    if (!result.changed) {
      return rejectedEditResult(
        state,
        hairpinDiagnosticsToCommand(String(command.id), result.diagnostics)
      );
    }
    const engravingMarkIds = [
      ...(existing ? [String(existing.id)] : []),
      ...result.changedHairpinIds,
    ];
    return appliedEditResult(
      { ...state, expressiveMarks: result.expressiveMarks },
      expressiveChangeSet({
        context,
        engravingMarkIds,
        ...(existing
          ? hairpinSpanChangeSetIds({ start: existing.start, end: existing.end })
          : {}),
      }),
      hairpinDiagnosticsToCommand(String(command.id), result.diagnostics)
    );
  },
};

export const setHairpinPlacementV1Handler: EditCommandHandler<
  CommandBusHistoryState,
  EditCommandEnvelope<
    typeof SET_HAIRPIN_PLACEMENT_V1,
    SetHairpinPlacementPayloadV1
  >
> = {
  type: SET_HAIRPIN_PLACEMENT_V1,
  version: FULL_SCORE_HAIRPIN_EXPRESSION_COMMAND_VERSION,
  capabilities: FULL_SCORE_HAIRPIN_EXPRESSION_HANDLER_CAPABILITIES,

  validate(state, command) {
    const result = setHairpinPlacement({
      hairpinId: command.payload.hairpinId,
      placement: command.payload.placement,
      expressiveMarks: state.expressiveMarks ?? emptyExpressiveMarkState(),
    });
    return hairpinDiagnosticsToCommand(String(command.id), result.diagnostics);
  },

  execute(state, command, context) {
    const before = state.expressiveMarks ?? emptyExpressiveMarkState();
    const existing = before.hairpins[String(command.payload.hairpinId)];
    const result = setHairpinPlacement({
      hairpinId: command.payload.hairpinId,
      placement: command.payload.placement,
      expressiveMarks: before,
    });
    if (!result.changed) {
      return rejectedEditResult(
        state,
        hairpinDiagnosticsToCommand(String(command.id), result.diagnostics)
      );
    }
    return appliedEditResult(
      { ...state, expressiveMarks: result.expressiveMarks },
      expressiveChangeSet({
        context,
        engravingMarkIds: result.changedHairpinIds,
        ...(existing
          ? hairpinSpanChangeSetIds({ start: existing.start, end: existing.end })
          : {}),
      }),
      hairpinDiagnosticsToCommand(String(command.id), result.diagnostics)
    );
  },
};

export const updateHairpinRangeV1Handler: EditCommandHandler<
  CommandBusHistoryState,
  EditCommandEnvelope<
    typeof UPDATE_HAIRPIN_RANGE_V1,
    UpdateHairpinRangePayloadV1
  >
> = {
  type: UPDATE_HAIRPIN_RANGE_V1,
  version: FULL_SCORE_HAIRPIN_EXPRESSION_COMMAND_VERSION,
  capabilities: FULL_SCORE_HAIRPIN_EXPRESSION_HANDLER_CAPABILITIES,

  validate(state, command, context) {
    const result = updateHairpinRange({
      hairpinId: command.payload.hairpinId,
      start: command.payload.start,
      end: command.payload.end,
      expressiveMarks: state.expressiveMarks ?? emptyExpressiveMarkState(),
      document: expressiveDocumentSlice(context),
    });
    return hairpinDiagnosticsToCommand(String(command.id), result.diagnostics);
  },

  execute(state, command, context) {
    const before = state.expressiveMarks ?? emptyExpressiveMarkState();
    const existing = before.hairpins[String(command.payload.hairpinId)];
    const result = updateHairpinRange({
      hairpinId: command.payload.hairpinId,
      start: command.payload.start,
      end: command.payload.end,
      expressiveMarks: before,
      document: expressiveDocumentSlice(context),
    });
    if (!result.changed) {
      return rejectedEditResult(
        state,
        hairpinDiagnosticsToCommand(String(command.id), result.diagnostics)
      );
    }
    const mark = result.expressiveMarks.hairpins[result.changedHairpinIds[0]!];
    const span = mark
      ? { start: mark.start, end: mark.end }
      : existing
        ? { start: existing.start, end: existing.end }
        : null;
    const engravingMarkIds = [
      ...(existing ? [String(existing.id)] : []),
      ...result.changedHairpinIds,
    ];
    return appliedEditResult(
      { ...state, expressiveMarks: result.expressiveMarks },
      expressiveChangeSet({
        context,
        engravingMarkIds,
        ...(span ? hairpinSpanChangeSetIds(span) : {}),
      }),
      hairpinDiagnosticsToCommand(String(command.id), result.diagnostics)
    );
  },
};

export const addExpressionTextV1Handler: EditCommandHandler<
  CommandBusHistoryState,
  EditCommandEnvelope<typeof ADD_EXPRESSION_TEXT_V1, AddExpressionTextPayloadV1>
> = {
  type: ADD_EXPRESSION_TEXT_V1,
  version: FULL_SCORE_HAIRPIN_EXPRESSION_COMMAND_VERSION,
  capabilities: FULL_SCORE_HAIRPIN_EXPRESSION_HANDLER_CAPABILITIES,

  validate(state, command, context) {
    const result = addExpressionText({
      text: command.payload.text,
      category: command.payload.category,
      caret: command.payload.caret,
      expressiveMarks: state.expressiveMarks ?? emptyExpressiveMarkState(),
      document: expressiveDocumentSlice(context),
      placement: command.payload.placement,
      textStyle: command.payload.textStyle,
    });
    return expressionDiagnosticsToCommand(
      String(command.id),
      result.diagnostics
    );
  },

  execute(state, command, context) {
    const result = addExpressionText({
      text: command.payload.text,
      category: command.payload.category,
      caret: command.payload.caret,
      expressiveMarks: state.expressiveMarks ?? emptyExpressiveMarkState(),
      document: expressiveDocumentSlice(context),
      placement: command.payload.placement,
      textStyle: command.payload.textStyle,
    });
    if (!result.changed) {
      return rejectedEditResult(
        state,
        expressionDiagnosticsToCommand(String(command.id), result.diagnostics)
      );
    }
    const anchor = resolveExpressionTextAnchorFromCaret(
      command.payload.caret,
      expressiveDocumentSlice(context)
    ).anchor;
    return appliedEditResult(
      { ...state, expressiveMarks: result.expressiveMarks },
      expressiveChangeSet({
        context,
        engravingMarkIds: result.changedExpressionTextIds,
        ...(anchor ? anchorChangeSetIds(anchor) : {}),
      }),
      expressionDiagnosticsToCommand(String(command.id), result.diagnostics)
    );
  },
};

export const updateExpressionTextV1Handler: EditCommandHandler<
  CommandBusHistoryState,
  EditCommandEnvelope<
    typeof UPDATE_EXPRESSION_TEXT_V1,
    UpdateExpressionTextPayloadV1
  >
> = {
  type: UPDATE_EXPRESSION_TEXT_V1,
  version: FULL_SCORE_HAIRPIN_EXPRESSION_COMMAND_VERSION,
  capabilities: FULL_SCORE_HAIRPIN_EXPRESSION_HANDLER_CAPABILITIES,

  validate(state, command) {
    const sanitized = sanitizeExpressionPlainText(command.payload.text);
    if (sanitized.text == null) {
      return expressionDiagnosticsToCommand(
        String(command.id),
        sanitized.diagnostics
      );
    }
    const result = updateExpressionText({
      expressionTextId: command.payload.expressionTextId,
      text: sanitized.text,
      expressiveMarks: state.expressiveMarks ?? emptyExpressiveMarkState(),
    });
    return expressionDiagnosticsToCommand(
      String(command.id),
      result.diagnostics
    );
  },

  execute(state, command, context) {
    const before = state.expressiveMarks ?? emptyExpressiveMarkState();
    const existing =
      before.expressionTexts[String(command.payload.expressionTextId)];
    const sanitized = sanitizeExpressionPlainText(command.payload.text);
    if (sanitized.text == null) {
      return rejectedEditResult(
        state,
        expressionDiagnosticsToCommand(String(command.id), sanitized.diagnostics)
      );
    }
    const result = updateExpressionText({
      expressionTextId: command.payload.expressionTextId,
      text: sanitized.text,
      expressiveMarks: before,
    });
    if (!result.changed) {
      return rejectedEditResult(
        state,
        expressionDiagnosticsToCommand(String(command.id), result.diagnostics)
      );
    }
    return appliedEditResult(
      { ...state, expressiveMarks: result.expressiveMarks },
      expressiveChangeSet({
        context,
        engravingMarkIds: result.changedExpressionTextIds,
        ...(existing ? anchorChangeSetIds(existing.anchor) : {}),
      }),
      expressionDiagnosticsToCommand(String(command.id), result.diagnostics)
    );
  },
};

export const removeExpressionTextV1Handler: EditCommandHandler<
  CommandBusHistoryState,
  EditCommandEnvelope<
    typeof REMOVE_EXPRESSION_TEXT_V1,
    RemoveExpressionTextPayloadV1
  >
> = {
  type: REMOVE_EXPRESSION_TEXT_V1,
  version: FULL_SCORE_HAIRPIN_EXPRESSION_COMMAND_VERSION,
  capabilities: FULL_SCORE_HAIRPIN_EXPRESSION_HANDLER_CAPABILITIES,

  validate(state, command, context) {
    const result = removeExpressionText({
      expressionTextId: command.payload.expressionTextId,
      caret: command.payload.caret,
      expressiveMarks: state.expressiveMarks ?? emptyExpressiveMarkState(),
      document: expressiveDocumentSlice(context),
    });
    return expressionDiagnosticsToCommand(
      String(command.id),
      result.diagnostics
    );
  },

  execute(state, command, context) {
    const before = state.expressiveMarks ?? emptyExpressiveMarkState();
    const existing =
      command.payload.expressionTextId != null
        ? before.expressionTexts[String(command.payload.expressionTextId)]
        : null;
    const result = removeExpressionText({
      expressionTextId: command.payload.expressionTextId,
      caret: command.payload.caret,
      expressiveMarks: before,
      document: expressiveDocumentSlice(context),
    });
    if (!result.changed) {
      return rejectedEditResult(
        state,
        expressionDiagnosticsToCommand(String(command.id), result.diagnostics)
      );
    }
    const anchor =
      existing?.anchor ??
      resolveExpressionTextAnchorFromCaret(
        command.payload.caret ?? {},
        expressiveDocumentSlice(context)
      ).anchor;
    return appliedEditResult(
      { ...state, expressiveMarks: result.expressiveMarks },
      expressiveChangeSet({
        context,
        engravingMarkIds: result.changedExpressionTextIds,
        ...(anchor ? anchorChangeSetIds(anchor) : {}),
      }),
      expressionDiagnosticsToCommand(String(command.id), result.diagnostics)
    );
  },
};

export const setExpressionCategoryV1Handler: EditCommandHandler<
  CommandBusHistoryState,
  EditCommandEnvelope<
    typeof SET_EXPRESSION_CATEGORY_V1,
    SetExpressionCategoryPayloadV1
  >
> = {
  type: SET_EXPRESSION_CATEGORY_V1,
  version: FULL_SCORE_HAIRPIN_EXPRESSION_COMMAND_VERSION,
  capabilities: FULL_SCORE_HAIRPIN_EXPRESSION_HANDLER_CAPABILITIES,

  validate(state, command) {
    if (!isSupportedExpressionTextCategory(command.payload.category)) {
      return [
        diag(
          String(command.id),
          "EXPRESSION_TEXT_CATEGORY_UNSUPPORTED",
          `Unsupported category: ${String(command.payload.category)}`
        ),
      ];
    }
    const result = setExpressionCategoryById(
      state.expressiveMarks ?? emptyExpressiveMarkState(),
      command.payload.expressionTextId,
      command.payload.category
    );
    return expressionDiagnosticsToCommand(
      String(command.id),
      result.diagnostics
    );
  },

  execute(state, command, context) {
    const before = state.expressiveMarks ?? emptyExpressiveMarkState();
    const existing =
      before.expressionTexts[String(command.payload.expressionTextId)];
    if (!isSupportedExpressionTextCategory(command.payload.category)) {
      return rejectedEditResult(state, [
        diag(
          String(command.id),
          "EXPRESSION_TEXT_CATEGORY_UNSUPPORTED",
          `Unsupported category: ${String(command.payload.category)}`
        ),
      ]);
    }
    const result = setExpressionCategoryById(
      before,
      command.payload.expressionTextId,
      command.payload.category
    );
    if (!result.changed) {
      return rejectedEditResult(
        state,
        expressionDiagnosticsToCommand(String(command.id), result.diagnostics)
      );
    }
    return appliedEditResult(
      { ...state, expressiveMarks: result.expressiveMarks },
      expressiveChangeSet({
        context,
        engravingMarkIds: result.changedExpressionTextIds,
        ...(existing ? anchorChangeSetIds(existing.anchor) : {}),
      }),
      expressionDiagnosticsToCommand(String(command.id), result.diagnostics)
    );
  },
};

export const setExpressionPlacementV1Handler: EditCommandHandler<
  CommandBusHistoryState,
  EditCommandEnvelope<
    typeof SET_EXPRESSION_PLACEMENT_V1,
    SetExpressionPlacementPayloadV1
  >
> = {
  type: SET_EXPRESSION_PLACEMENT_V1,
  version: FULL_SCORE_HAIRPIN_EXPRESSION_COMMAND_VERSION,
  capabilities: FULL_SCORE_HAIRPIN_EXPRESSION_HANDLER_CAPABILITIES,

  validate(state, command, context) {
    const result = setExpressionTextPlacement({
      expressionTextId: command.payload.expressionTextId,
      caret: command.payload.caret,
      expressiveMarks: state.expressiveMarks ?? emptyExpressiveMarkState(),
      document: expressiveDocumentSlice(context),
      placement: command.payload.placement,
    });
    return expressionDiagnosticsToCommand(
      String(command.id),
      result.diagnostics
    );
  },

  execute(state, command, context) {
    const before = state.expressiveMarks ?? emptyExpressiveMarkState();
    const existing =
      command.payload.expressionTextId != null
        ? before.expressionTexts[String(command.payload.expressionTextId)]
        : null;
    const result = setExpressionTextPlacement({
      expressionTextId: command.payload.expressionTextId,
      caret: command.payload.caret,
      expressiveMarks: before,
      document: expressiveDocumentSlice(context),
      placement: command.payload.placement,
    });
    if (!result.changed) {
      return rejectedEditResult(
        state,
        expressionDiagnosticsToCommand(String(command.id), result.diagnostics)
      );
    }
    const anchor =
      existing?.anchor ??
      resolveExpressionTextAnchorFromCaret(
        command.payload.caret ?? {},
        expressiveDocumentSlice(context)
      ).anchor;
    return appliedEditResult(
      { ...state, expressiveMarks: result.expressiveMarks },
      expressiveChangeSet({
        context,
        engravingMarkIds: result.changedExpressionTextIds,
        ...(anchor ? anchorChangeSetIds(anchor) : {}),
      }),
      expressionDiagnosticsToCommand(String(command.id), result.diagnostics)
    );
  },
};

export const setExpressionStyleV1Handler: EditCommandHandler<
  CommandBusHistoryState,
  EditCommandEnvelope<typeof SET_EXPRESSION_STYLE_V1, SetExpressionStylePayloadV1>
> = {
  type: SET_EXPRESSION_STYLE_V1,
  version: FULL_SCORE_HAIRPIN_EXPRESSION_COMMAND_VERSION,
  capabilities: FULL_SCORE_HAIRPIN_EXPRESSION_HANDLER_CAPABILITIES,

  validate(state, command, context) {
    if (!isSupportedExpressionTextStyle(command.payload.textStyle)) {
      return [
        diag(
          String(command.id),
          "EXPRESSION_TEXT_STYLE_UNSUPPORTED",
          `Unsupported text style: ${String(command.payload.textStyle)}`
        ),
      ];
    }
    const result = setExpressionTextStyle({
      expressionTextId: command.payload.expressionTextId,
      caret: command.payload.caret,
      expressiveMarks: state.expressiveMarks ?? emptyExpressiveMarkState(),
      document: expressiveDocumentSlice(context),
      textStyle: command.payload.textStyle,
    });
    return expressionDiagnosticsToCommand(
      String(command.id),
      result.diagnostics
    );
  },

  execute(state, command, context) {
    const before = state.expressiveMarks ?? emptyExpressiveMarkState();
    const existing =
      command.payload.expressionTextId != null
        ? before.expressionTexts[String(command.payload.expressionTextId)]
        : null;
    const result = setExpressionTextStyle({
      expressionTextId: command.payload.expressionTextId,
      caret: command.payload.caret,
      expressiveMarks: before,
      document: expressiveDocumentSlice(context),
      textStyle: command.payload.textStyle,
    });
    if (!result.changed) {
      return rejectedEditResult(
        state,
        expressionDiagnosticsToCommand(String(command.id), result.diagnostics)
      );
    }
    const anchor =
      existing?.anchor ??
      resolveExpressionTextAnchorFromCaret(
        command.payload.caret ?? {},
        expressiveDocumentSlice(context)
      ).anchor;
    return appliedEditResult(
      { ...state, expressiveMarks: result.expressiveMarks },
      expressiveChangeSet({
        context,
        engravingMarkIds: result.changedExpressionTextIds,
        ...(anchor ? anchorChangeSetIds(anchor) : {}),
      }),
      expressionDiagnosticsToCommand(String(command.id), result.diagnostics)
    );
  },
};

export function registerFullScoreHairpinExpressionHandlers(
  registry: EditCommandRegistry<CommandBusHistoryState>
): { ok: true } | { ok: false; diagnostic: EditCommandDiagnostic } {
  const handlers = [
    createHairpinV1Handler,
    removeHairpinV1Handler,
    setHairpinKindV1Handler,
    setHairpinPlacementV1Handler,
    updateHairpinRangeV1Handler,
    addExpressionTextV1Handler,
    updateExpressionTextV1Handler,
    removeExpressionTextV1Handler,
    setExpressionCategoryV1Handler,
    setExpressionPlacementV1Handler,
    setExpressionStyleV1Handler,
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

export function createFullScoreHairpinExpressionRegistry(): EditCommandRegistry<CommandBusHistoryState> {
  const registry = createEditCommandRegistry<CommandBusHistoryState>();
  registerFullScoreHairpinExpressionHandlers(registry);
  return registry;
}
