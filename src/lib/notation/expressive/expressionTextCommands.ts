/**
 * Phase 2F.5E — Pure expression / technique text commands.
 * Staff/time anchored plain text — never tempo, lyrics, chords, or playback.
 */

import type {
  InstrumentId,
  MeasureId,
  OrchestralScoreDocument,
  StaffId,
} from "@/types/orchestralScore";
import {
  asInstrumentId,
  asMeasureId,
  asStaffId,
} from "@/types/orchestralScore";
import type { Rational } from "@/types/scorePosition";
import { normalizeRational } from "@/lib/orchestralScore/position/rational";
import { buildStableExpressionTextId } from "@/lib/notation/expressive/expressiveMarkIds";
import {
  EXPRESSION_TEXT_MAX_LENGTH,
  cloneExpressiveMarkState,
  defaultExpressionTextPlacement,
  defaultExpressionTextStyle,
  emptyExpressiveMarkState,
  isSupportedExpressionTextCategory,
  isSupportedExpressionTextStyle,
  type ExpressionTextCategory,
  type ExpressionTextMark,
  type ExpressionTextStyle,
  type ExpressiveMarkDiagnostic,
  type ExpressiveMarkState,
  type MarkPlacement,
  type StaffPositionAnchor,
} from "@/types/expressiveMarks";

export type ExpressionTextCommandResult = {
  expressiveMarks: ExpressiveMarkState;
  changedExpressionTextIds: string[];
  diagnostics: ExpressiveMarkDiagnostic[];
  changed: boolean;
  selectedExpressionTextId: string | null;
};

export type ExpressionTextCaretAnchorInput = {
  instrumentId?: string | null;
  staffId?: string | null;
  measureId?: string | null;
  measureIndex?: number | null;
  position?: Rational | null;
  beatInMeasure?: number | null;
};

export type AddExpressionTextInput = {
  text: string;
  category: ExpressionTextCategory;
  caret: ExpressionTextCaretAnchorInput;
  expressiveMarks: ExpressiveMarkState;
  document?: Pick<
    OrchestralScoreDocument,
    "instruments" | "staves" | "timeline"
  > | null;
  placement?: MarkPlacement;
  textStyle?: ExpressionTextStyle;
};

export type UpdateExpressionTextInput = {
  expressionTextId: string;
  text: string;
  expressiveMarks: ExpressiveMarkState;
};

export type RemoveExpressionTextInput = {
  expressionTextId?: string | null;
  caret?: ExpressionTextCaretAnchorInput | null;
  expressiveMarks: ExpressiveMarkState;
  document?: Pick<
    OrchestralScoreDocument,
    "instruments" | "staves" | "timeline"
  > | null;
};

export type SetExpressionTextPlacementInput = {
  expressionTextId?: string | null;
  caret?: ExpressionTextCaretAnchorInput | null;
  expressiveMarks: ExpressiveMarkState;
  document?: Pick<
    OrchestralScoreDocument,
    "instruments" | "staves" | "timeline"
  > | null;
  placement: MarkPlacement;
};

export type SetExpressionTextStyleInput = {
  expressionTextId?: string | null;
  caret?: ExpressionTextCaretAnchorInput | null;
  expressiveMarks: ExpressiveMarkState;
  document?: Pick<
    OrchestralScoreDocument,
    "instruments" | "staves" | "timeline"
  > | null;
  textStyle: ExpressionTextStyle;
};

function isValidRational(position: Rational): boolean {
  return (
    Number.isFinite(position.numerator) &&
    Number.isFinite(position.denominator) &&
    position.denominator !== 0
  );
}

function beatToRational(beatInMeasure: number): Rational {
  const quarters = Math.round(beatInMeasure * 4);
  return { numerator: quarters, denominator: 16 };
}

function resolveMeasureId(
  caret: ExpressionTextCaretAnchorInput,
  document?: Pick<OrchestralScoreDocument, "timeline"> | null
): MeasureId | null {
  if (caret.measureId) return asMeasureId(String(caret.measureId));
  if (
    caret.measureIndex != null &&
    Number.isFinite(caret.measureIndex) &&
    document?.timeline
  ) {
    const hit = document.timeline.measures.find(
      (measure) => measure.order === caret.measureIndex
    );
    if (hit) return hit.id;
  }
  return null;
}

export function resolveExpressionTextAnchorFromCaret(
  caret: ExpressionTextCaretAnchorInput,
  document?: Pick<
    OrchestralScoreDocument,
    "instruments" | "staves" | "timeline"
  > | null
): {
  anchor: StaffPositionAnchor | null;
  diagnostics: ExpressiveMarkDiagnostic[];
} {
  const diagnostics: ExpressiveMarkDiagnostic[] = [];
  const instrumentId = caret.instrumentId ? String(caret.instrumentId) : "";
  const staffId = caret.staffId ? String(caret.staffId) : "";
  const measureId = resolveMeasureId(caret, document);
  const position =
    caret.position != null
      ? caret.position
      : caret.beatInMeasure != null && Number.isFinite(caret.beatInMeasure)
        ? beatToRational(caret.beatInMeasure)
        : null;

  if (!instrumentId || !staffId || !measureId || position == null) {
    diagnostics.push({
      code: "EXPRESSION_TEXT_ANCHOR_INVALID",
      message:
        "Expression text requires instrument, staff, measure, and position",
    });
    return { anchor: null, diagnostics };
  }

  if (!isValidRational(position) || normalizeRational(position).numerator < 0) {
    diagnostics.push({
      code: "EXPRESSION_TEXT_ANCHOR_INVALID",
      message: "Expression text position is not a valid non-negative rational",
    });
    return { anchor: null, diagnostics };
  }

  if (document?.staves) {
    const staff = document.staves.find((slot) => String(slot.id) === staffId);
    if (!staff) {
      diagnostics.push({
        code: "EXPRESSION_TEXT_ANCHOR_INVALID",
        message: `Staff ${staffId} is not in the document`,
      });
      return { anchor: null, diagnostics };
    }
  }

  return {
    anchor: {
      instrumentId: asInstrumentId(instrumentId),
      staffId: asStaffId(staffId),
      measureId,
      position: normalizeRational(position),
    },
    diagnostics,
  };
}

/**
 * Reject HTML / markup. Plain text only — never store or render tags.
 */
export function sanitizeExpressionPlainText(raw: string): {
  text: string | null;
  diagnostics: ExpressiveMarkDiagnostic[];
} {
  const diagnostics: ExpressiveMarkDiagnostic[] = [];
  if (typeof raw !== "string") {
    diagnostics.push({
      code: "EXPRESSION_TEXT_EMPTY",
      message: "Expression text must be a plain string",
    });
    return { text: null, diagnostics };
  }

  const trimmed = raw.trim();
  if (!trimmed) {
    diagnostics.push({
      code: "EXPRESSION_TEXT_EMPTY",
      message: "Expression text must be non-empty",
    });
    return { text: null, diagnostics };
  }

  // Reject angle-bracket markup, entities that decode to tags, and script-like forms.
  if (
    /[<>]/.test(trimmed) ||
    /&\s*#?\s*[a-zA-Z0-9]+;/i.test(trimmed) ||
    /<\/?[a-z][\s\S]*>/i.test(trimmed)
  ) {
    diagnostics.push({
      code: "EXPRESSION_TEXT_MARKUP_REJECTED",
      message: "HTML or markup is not allowed in expression text",
    });
    return { text: null, diagnostics };
  }

  if (trimmed.length > EXPRESSION_TEXT_MAX_LENGTH) {
    diagnostics.push({
      code: "EXPRESSION_TEXT_TOO_LONG",
      message: `Expression text exceeds ${EXPRESSION_TEXT_MAX_LENGTH} characters`,
    });
    return { text: null, diagnostics };
  }

  return { text: trimmed, diagnostics: [] };
}

function anchorFingerprint(anchor: StaffPositionAnchor): string {
  const pos = normalizeRational(anchor.position);
  return [
    String(anchor.instrumentId),
    String(anchor.staffId),
    String(anchor.measureId),
    `${pos.numerator}/${pos.denominator}`,
  ].join("|");
}

export function findExpressionTextAtAnchor(
  state: ExpressiveMarkState,
  anchor: StaffPositionAnchor,
  category?: ExpressionTextCategory
): ExpressionTextMark | null {
  const key = anchorFingerprint(anchor);
  for (const mark of Object.values(state.expressionTexts)) {
    if (anchorFingerprint(mark.anchor) !== key) continue;
    if (category && mark.category !== category) continue;
    return mark;
  }
  return null;
}

function findById(
  state: ExpressiveMarkState,
  id: string | null | undefined
): ExpressionTextMark | null {
  if (!id) return null;
  return state.expressionTexts[String(id)] ?? null;
}

function resolveTargetMark(
  state: ExpressiveMarkState,
  expressionTextId: string | null | undefined,
  caret: ExpressionTextCaretAnchorInput | null | undefined,
  document?: Pick<
    OrchestralScoreDocument,
    "instruments" | "staves" | "timeline"
  > | null
): {
  mark: ExpressionTextMark | null;
  diagnostics: ExpressiveMarkDiagnostic[];
} {
  const byId = findById(state, expressionTextId);
  if (byId) return { mark: byId, diagnostics: [] };

  if (!caret) {
    return {
      mark: null,
      diagnostics: [
        {
          code: "EXPRESSION_TEXT_ANCHOR_INVALID",
          message: "Select expression text or place the caret on one",
        },
      ],
    };
  }

  const { anchor, diagnostics } = resolveExpressionTextAnchorFromCaret(
    caret,
    document
  );
  if (!anchor) return { mark: null, diagnostics };

  const atAnchor = findExpressionTextAtAnchor(state, anchor);
  if (!atAnchor) {
    return {
      mark: null,
      diagnostics: [
        {
          code: "EXPRESSION_TEXT_ANCHOR_INVALID",
          message: "No expression text at caret",
        },
      ],
    };
  }
  return { mark: atAnchor, diagnostics: [] };
}

export function addExpressionText(
  input: AddExpressionTextInput
): ExpressionTextCommandResult {
  if (!isSupportedExpressionTextCategory(input.category)) {
    return {
      expressiveMarks: input.expressiveMarks,
      changedExpressionTextIds: [],
      diagnostics: [
        {
          code: "EXPRESSION_TEXT_ANCHOR_INVALID",
          message: `Unsupported category: ${String(input.category)}`,
        },
      ],
      changed: false,
      selectedExpressionTextId: null,
    };
  }

  const sanitized = sanitizeExpressionPlainText(input.text);
  if (!sanitized.text) {
    return {
      expressiveMarks: input.expressiveMarks,
      changedExpressionTextIds: [],
      diagnostics: sanitized.diagnostics,
      changed: false,
      selectedExpressionTextId: null,
    };
  }

  if (
    input.textStyle != null &&
    !isSupportedExpressionTextStyle(input.textStyle)
  ) {
    return {
      expressiveMarks: input.expressiveMarks,
      changedExpressionTextIds: [],
      diagnostics: [
        {
          code: "EXPRESSION_TEXT_STYLE_UNSUPPORTED",
          message: `Unsupported text style: ${String(input.textStyle)}`,
        },
      ],
      changed: false,
      selectedExpressionTextId: null,
    };
  }

  const { anchor, diagnostics } = resolveExpressionTextAnchorFromCaret(
    input.caret,
    input.document
  );
  if (!anchor) {
    return {
      expressiveMarks: input.expressiveMarks,
      changedExpressionTextIds: [],
      diagnostics,
      changed: false,
      selectedExpressionTextId: null,
    };
  }

  const placement =
    input.placement ?? defaultExpressionTextPlacement(input.category);
  const textStyle =
    input.textStyle ?? defaultExpressionTextStyle(input.category);

  const id = buildStableExpressionTextId(
    anchor.instrumentId,
    anchor.staffId,
    anchor.measureId,
    anchor.position,
    input.category,
    sanitized.text,
    placement
  );

  if (input.expressiveMarks.expressionTexts[String(id)]) {
    return {
      expressiveMarks: input.expressiveMarks,
      changedExpressionTextIds: [],
      diagnostics: [
        {
          code: "EXPRESSION_TEXT_ANCHOR_INVALID",
          markId: String(id),
          message: "Identical expression text already exists here",
        },
      ],
      changed: false,
      selectedExpressionTextId: String(id),
    };
  }

  const mark: ExpressionTextMark = {
    mark: "expressionText",
    id,
    anchor,
    category: input.category,
    text: sanitized.text,
    placement,
    textStyle,
    origin: "explicit",
  };

  const next = cloneExpressiveMarkState(input.expressiveMarks);
  next.expressionTexts[String(id)] = mark;

  return {
    expressiveMarks: next,
    changedExpressionTextIds: [String(id)],
    diagnostics: [],
    changed: true,
    selectedExpressionTextId: String(id),
  };
}

/**
 * Edit plain text in place — canonical ID is preserved.
 */
export function updateExpressionText(
  input: UpdateExpressionTextInput
): ExpressionTextCommandResult {
  const existing = findById(input.expressiveMarks, input.expressionTextId);
  if (!existing) {
    return {
      expressiveMarks: input.expressiveMarks,
      changedExpressionTextIds: [],
      diagnostics: [
        {
          code: "EXPRESSION_TEXT_ANCHOR_INVALID",
          message: "Expression text not found",
        },
      ],
      changed: false,
      selectedExpressionTextId: null,
    };
  }

  const sanitized = sanitizeExpressionPlainText(input.text);
  if (!sanitized.text) {
    return {
      expressiveMarks: input.expressiveMarks,
      changedExpressionTextIds: [],
      diagnostics: sanitized.diagnostics.map((d) => ({
        ...d,
        markId: String(existing.id),
      })),
      changed: false,
      selectedExpressionTextId: String(existing.id),
    };
  }

  if (existing.text === sanitized.text) {
    return {
      expressiveMarks: input.expressiveMarks,
      changedExpressionTextIds: [],
      diagnostics: [],
      changed: false,
      selectedExpressionTextId: String(existing.id),
    };
  }

  const next = cloneExpressiveMarkState(input.expressiveMarks);
  next.expressionTexts[String(existing.id)] = {
    ...existing,
    id: existing.id,
    text: sanitized.text,
  };

  return {
    expressiveMarks: next,
    changedExpressionTextIds: [String(existing.id)],
    diagnostics: [],
    changed: true,
    selectedExpressionTextId: String(existing.id),
  };
}

export function removeExpressionText(
  input: RemoveExpressionTextInput
): ExpressionTextCommandResult {
  const { mark, diagnostics } = resolveTargetMark(
    input.expressiveMarks,
    input.expressionTextId,
    input.caret,
    input.document
  );
  if (!mark) {
    return {
      expressiveMarks: input.expressiveMarks,
      changedExpressionTextIds: [],
      diagnostics:
        diagnostics.length > 0
          ? diagnostics
          : [
              {
                code: "EXPRESSION_TEXT_ANCHOR_INVALID",
                message: "No expression text to remove",
              },
            ],
      changed: false,
      selectedExpressionTextId: null,
    };
  }

  const next = cloneExpressiveMarkState(input.expressiveMarks);
  delete next.expressionTexts[String(mark.id)];
  return {
    expressiveMarks: next,
    changedExpressionTextIds: [String(mark.id)],
    diagnostics: [],
    changed: true,
    selectedExpressionTextId: null,
  };
}

export function setExpressionTextPlacement(
  input: SetExpressionTextPlacementInput
): ExpressionTextCommandResult {
  const { mark, diagnostics } = resolveTargetMark(
    input.expressiveMarks,
    input.expressionTextId,
    input.caret,
    input.document
  );
  if (!mark) {
    return {
      expressiveMarks: input.expressiveMarks,
      changedExpressionTextIds: [],
      diagnostics,
      changed: false,
      selectedExpressionTextId: null,
    };
  }

  if (mark.placement === input.placement) {
    return {
      expressiveMarks: input.expressiveMarks,
      changedExpressionTextIds: [],
      diagnostics: [],
      changed: false,
      selectedExpressionTextId: String(mark.id),
    };
  }

  const next = cloneExpressiveMarkState(input.expressiveMarks);
  next.expressionTexts[String(mark.id)] = {
    ...mark,
    placement: input.placement,
  };

  return {
    expressiveMarks: next,
    changedExpressionTextIds: [String(mark.id)],
    diagnostics: [],
    changed: true,
    selectedExpressionTextId: String(mark.id),
  };
}

export function setExpressionTextStyle(
  input: SetExpressionTextStyleInput
): ExpressionTextCommandResult {
  if (!isSupportedExpressionTextStyle(input.textStyle)) {
    return {
      expressiveMarks: input.expressiveMarks,
      changedExpressionTextIds: [],
      diagnostics: [
        {
          code: "EXPRESSION_TEXT_STYLE_UNSUPPORTED",
          message: `Unsupported text style: ${String(input.textStyle)}`,
        },
      ],
      changed: false,
      selectedExpressionTextId: null,
    };
  }

  const { mark, diagnostics } = resolveTargetMark(
    input.expressiveMarks,
    input.expressionTextId,
    input.caret,
    input.document
  );
  if (!mark) {
    return {
      expressiveMarks: input.expressiveMarks,
      changedExpressionTextIds: [],
      diagnostics,
      changed: false,
      selectedExpressionTextId: null,
    };
  }

  if (mark.textStyle === input.textStyle) {
    return {
      expressiveMarks: input.expressiveMarks,
      changedExpressionTextIds: [],
      diagnostics: [],
      changed: false,
      selectedExpressionTextId: String(mark.id),
    };
  }

  const next = cloneExpressiveMarkState(input.expressiveMarks);
  next.expressionTexts[String(mark.id)] = {
    ...mark,
    textStyle: input.textStyle,
  };

  return {
    expressiveMarks: next,
    changedExpressionTextIds: [String(mark.id)],
    diagnostics: [],
    changed: true,
    selectedExpressionTextId: String(mark.id),
  };
}

export function emptyExpressionTextCommandResult(
  state?: ExpressiveMarkState
): ExpressionTextCommandResult {
  return {
    expressiveMarks: state ?? emptyExpressiveMarkState(),
    changedExpressionTextIds: [],
    diagnostics: [],
    changed: false,
    selectedExpressionTextId: null,
  };
}
