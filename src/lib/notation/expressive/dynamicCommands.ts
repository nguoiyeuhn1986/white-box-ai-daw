/**
 * Phase 2F.5C — Pure staff-positioned dynamic mark commands.
 * Never mutates pitch, duration, notes, velocity, or playback automation.
 * Never infers dynamics from nearby notes or entry-mode flags.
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
import { buildStableDynamicMarkId } from "@/lib/notation/expressive/expressiveMarkIds";
import {
  cloneExpressiveMarkState,
  emptyExpressiveMarkState,
  isSupportedDynamicKind,
  type DynamicKind,
  type DynamicMark,
  type ExpressiveMarkDiagnostic,
  type ExpressiveMarkState,
  type MarkPlacement,
  type StaffPositionAnchor,
} from "@/types/expressiveMarks";

export type DynamicCommandResult = {
  expressiveMarks: ExpressiveMarkState;
  changedDynamicIds: string[];
  diagnostics: ExpressiveMarkDiagnostic[];
  changed: boolean;
  /** Newly selected / focused dynamic after the command (when applicable). */
  selectedDynamicMarkId: string | null;
};

export type DynamicCaretAnchorInput = {
  instrumentId?: string | null;
  staffId?: string | null;
  measureId?: string | null;
  /** Measure order index when measureId is unresolved. */
  measureIndex?: number | null;
  position?: Rational | null;
  beatInMeasure?: number | null;
};

export type AddDynamicMarkInput = {
  kind: DynamicKind;
  caret: DynamicCaretAnchorInput;
  expressiveMarks: ExpressiveMarkState;
  document?: Pick<
    OrchestralScoreDocument,
    "instruments" | "staves" | "timeline"
  > | null;
  placement?: MarkPlacement;
};

export type ReplaceDynamicMarkInput = {
  kind: DynamicKind;
  /** Prefer explicit selection; otherwise replace at caret anchor. */
  dynamicMarkId?: string | null;
  caret?: DynamicCaretAnchorInput | null;
  expressiveMarks: ExpressiveMarkState;
  document?: Pick<
    OrchestralScoreDocument,
    "instruments" | "staves" | "timeline"
  > | null;
  placement?: MarkPlacement;
};

export type RemoveDynamicMarkInput = {
  dynamicMarkId?: string | null;
  caret?: DynamicCaretAnchorInput | null;
  expressiveMarks: ExpressiveMarkState;
  document?: Pick<
    OrchestralScoreDocument,
    "instruments" | "staves" | "timeline"
  > | null;
};

export type SetDynamicPlacementInput = {
  dynamicMarkId?: string | null;
  caret?: DynamicCaretAnchorInput | null;
  expressiveMarks: ExpressiveMarkState;
  document?: Pick<
    OrchestralScoreDocument,
    "instruments" | "staves" | "timeline"
  > | null;
  placement: MarkPlacement;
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
  caret: DynamicCaretAnchorInput,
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

export function resolveDynamicAnchorFromCaret(
  caret: DynamicCaretAnchorInput,
  document?: Pick<
    OrchestralScoreDocument,
    "instruments" | "staves" | "timeline"
  > | null
): { anchor: StaffPositionAnchor | null; diagnostics: ExpressiveMarkDiagnostic[] } {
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
      code: "DYNAMIC_CARET_INVALID",
      message:
        "Dynamic requires a valid caret instrument, staff, measure, and position",
    });
    return { anchor: null, diagnostics };
  }

  if (!isValidRational(position) || normalizeRational(position).numerator < 0) {
    diagnostics.push({
      code: "DYNAMIC_ANCHOR_INVALID",
      message: "Dynamic caret position is not a valid non-negative rational",
    });
    return { anchor: null, diagnostics };
  }

  if (document?.staves) {
    const staff = document.staves.find((slot) => String(slot.id) === staffId);
    if (!staff) {
      diagnostics.push({
        code: "DYNAMIC_CARET_INVALID",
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

function anchorFingerprint(anchor: StaffPositionAnchor): string {
  const pos = normalizeRational(anchor.position);
  return [
    String(anchor.instrumentId),
    String(anchor.staffId),
    String(anchor.measureId),
    `${pos.numerator}/${pos.denominator}`,
  ].join("|");
}

export function findDynamicAtAnchor(
  state: ExpressiveMarkState,
  anchor: StaffPositionAnchor
): DynamicMark | null {
  const key = anchorFingerprint(anchor);
  for (const mark of Object.values(state.dynamics)) {
    if (anchorFingerprint(mark.anchor) === key) return mark;
  }
  return null;
}

function findDynamicById(
  state: ExpressiveMarkState,
  id: string | null | undefined
): DynamicMark | null {
  if (!id) return null;
  return state.dynamics[String(id)] ?? null;
}

function resolveTargetDynamic(
  state: ExpressiveMarkState,
  dynamicMarkId: string | null | undefined,
  caret: DynamicCaretAnchorInput | null | undefined,
  document?: Pick<
    OrchestralScoreDocument,
    "instruments" | "staves" | "timeline"
  > | null
): {
  mark: DynamicMark | null;
  diagnostics: ExpressiveMarkDiagnostic[];
} {
  const byId = findDynamicById(state, dynamicMarkId);
  if (byId) return { mark: byId, diagnostics: [] };

  if (!caret) {
    return {
      mark: null,
      diagnostics: [
        {
          code: "DYNAMIC_CARET_INVALID",
          message: "Select a dynamic or place the caret on one",
        },
      ],
    };
  }

  const { anchor, diagnostics } = resolveDynamicAnchorFromCaret(caret, document);
  if (!anchor) return { mark: null, diagnostics };

  const atAnchor = findDynamicAtAnchor(state, anchor);
  if (!atAnchor) {
    return {
      mark: null,
      diagnostics: [
        {
          code: "DYNAMIC_ANCHOR_INVALID",
          message: "No dynamic mark at the caret position",
        },
      ],
    };
  }
  return { mark: atAnchor, diagnostics: [] };
}

export function addDynamicMark(input: AddDynamicMarkInput): DynamicCommandResult {
  if (!isSupportedDynamicKind(input.kind)) {
    return {
      expressiveMarks: input.expressiveMarks,
      changedDynamicIds: [],
      diagnostics: [
        {
          code: "DYNAMIC_KIND_UNSUPPORTED",
          message: `Unsupported dynamic kind: ${String(input.kind)}`,
        },
      ],
      changed: false,
      selectedDynamicMarkId: null,
    };
  }

  const { anchor, diagnostics: caretDiagnostics } = resolveDynamicAnchorFromCaret(
    input.caret,
    input.document
  );
  if (!anchor) {
    return {
      expressiveMarks: input.expressiveMarks,
      changedDynamicIds: [],
      diagnostics: caretDiagnostics,
      changed: false,
      selectedDynamicMarkId: null,
    };
  }

  const existing = findDynamicAtAnchor(input.expressiveMarks, anchor);
  if (existing) {
    return {
      expressiveMarks: input.expressiveMarks,
      changedDynamicIds: [],
      diagnostics: [
        {
          code: "DYNAMIC_DUPLICATE_POSITION",
          markId: String(existing.id),
          message:
            "A dynamic already exists at this staff position; use replace instead",
        },
      ],
      changed: false,
      selectedDynamicMarkId: String(existing.id),
    };
  }

  const id = buildStableDynamicMarkId(
    anchor.instrumentId,
    anchor.staffId,
    anchor.measureId,
    anchor.position,
    input.kind
  );
  const next = cloneExpressiveMarkState(input.expressiveMarks);
  const mark: DynamicMark = {
    mark: "dynamic",
    id,
    anchor,
    kind: input.kind,
    placement: input.placement ?? "auto",
    origin: "explicit",
  };
  next.dynamics[String(id)] = mark;

  return {
    expressiveMarks: next,
    changedDynamicIds: [String(id)],
    diagnostics: [],
    changed: true,
    selectedDynamicMarkId: String(id),
  };
}

export function replaceDynamicMark(
  input: ReplaceDynamicMarkInput
): DynamicCommandResult {
  if (!isSupportedDynamicKind(input.kind)) {
    return {
      expressiveMarks: input.expressiveMarks,
      changedDynamicIds: [],
      diagnostics: [
        {
          code: "DYNAMIC_KIND_UNSUPPORTED",
          message: `Unsupported dynamic kind: ${String(input.kind)}`,
        },
      ],
      changed: false,
      selectedDynamicMarkId: null,
    };
  }

  const { mark: existing, diagnostics } = resolveTargetDynamic(
    input.expressiveMarks,
    input.dynamicMarkId,
    input.caret,
    input.document
  );
  if (!existing) {
    // Allow replace-as-insert when caret is valid but empty.
    if (input.caret) {
      const inserted = addDynamicMark({
        kind: input.kind,
        caret: input.caret,
        expressiveMarks: input.expressiveMarks,
        document: input.document,
        placement: input.placement,
      });
      if (inserted.changed) return inserted;
    }
    return {
      expressiveMarks: input.expressiveMarks,
      changedDynamicIds: [],
      diagnostics,
      changed: false,
      selectedDynamicMarkId: null,
    };
  }

  const next = cloneExpressiveMarkState(input.expressiveMarks);
  delete next.dynamics[String(existing.id)];

  const id = buildStableDynamicMarkId(
    existing.anchor.instrumentId,
    existing.anchor.staffId,
    existing.anchor.measureId,
    existing.anchor.position,
    input.kind
  );
  const mark: DynamicMark = {
    mark: "dynamic",
    id,
    anchor: {
      ...existing.anchor,
      position: normalizeRational(existing.anchor.position),
    },
    kind: input.kind,
    placement: input.placement ?? existing.placement,
    origin: "explicit",
  };
  next.dynamics[String(id)] = mark;

  const changed =
    String(existing.id) !== String(id) ||
    existing.kind !== mark.kind ||
    existing.placement !== mark.placement;

  return {
    expressiveMarks: next,
    changedDynamicIds: changed ? [String(id)] : [],
    diagnostics: [],
    changed,
    selectedDynamicMarkId: String(id),
  };
}

export function removeDynamicMark(
  input: RemoveDynamicMarkInput
): DynamicCommandResult {
  const { mark, diagnostics } = resolveTargetDynamic(
    input.expressiveMarks,
    input.dynamicMarkId,
    input.caret,
    input.document
  );
  if (!mark) {
    return {
      expressiveMarks: input.expressiveMarks,
      changedDynamicIds: [],
      diagnostics,
      changed: false,
      selectedDynamicMarkId: null,
    };
  }

  const next = cloneExpressiveMarkState(input.expressiveMarks);
  delete next.dynamics[String(mark.id)];

  return {
    expressiveMarks: next,
    changedDynamicIds: [String(mark.id)],
    diagnostics: [],
    changed: true,
    selectedDynamicMarkId: null,
  };
}

export function setDynamicPlacement(
  input: SetDynamicPlacementInput
): DynamicCommandResult {
  const { mark, diagnostics } = resolveTargetDynamic(
    input.expressiveMarks,
    input.dynamicMarkId,
    input.caret,
    input.document
  );
  if (!mark) {
    return {
      expressiveMarks: input.expressiveMarks,
      changedDynamicIds: [],
      diagnostics,
      changed: false,
      selectedDynamicMarkId: null,
    };
  }

  if (mark.placement === input.placement) {
    return {
      expressiveMarks: input.expressiveMarks,
      changedDynamicIds: [],
      diagnostics: [],
      changed: false,
      selectedDynamicMarkId: String(mark.id),
    };
  }

  const next = cloneExpressiveMarkState(input.expressiveMarks);
  next.dynamics[String(mark.id)] = { ...mark, placement: input.placement };

  return {
    expressiveMarks: next,
    changedDynamicIds: [String(mark.id)],
    diagnostics: [],
    changed: true,
    selectedDynamicMarkId: String(mark.id),
  };
}

export function emptyDynamicCommandResult(
  state?: ExpressiveMarkState
): DynamicCommandResult {
  return {
    expressiveMarks: state ?? emptyExpressiveMarkState(),
    changedDynamicIds: [],
    diagnostics: [],
    changed: false,
    selectedDynamicMarkId: null,
  };
}

export type { InstrumentId, StaffId, MeasureId };
