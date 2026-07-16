/**
 * Phase 3E.5 — Normalize and validate NormalizedMutationSelection.
 */

import {
  compareRational,
  normalizeRational,
} from "@/lib/orchestralScore/position/rational";
import type { CommandBusHistoryState } from "@/lib/editing/commandBus";
import type { MeasureId } from "@/types/orchestralScore";
import {
  normalizeClipboardSelectionScope,
  type ClipboardSelectionScope,
} from "./selectionScope";
import {
  RANGE_DIAGNOSTIC_CODES,
  type NormalizedMutationRange,
  type NormalizedMutationSelection,
  type RangeDiagnosticCode,
} from "./rangeTypes";
import type { ClipboardDiagnostic } from "./diagnostics";
import { CLIPBOARD_DIAGNOSTIC_CODES } from "./diagnostics";

export type RangeSelectionDiagnostic = {
  code: RangeDiagnosticCode | ClipboardDiagnostic["code"];
  severity: "error" | "warning";
  message: string;
  entityIds?: string[];
};

export type NormalizeRangeSelectionResult = {
  ok: boolean;
  selection: NormalizedMutationSelection | null;
  scope: ClipboardSelectionScope | null;
  diagnostics: RangeSelectionDiagnostic[];
};

function rangeDiag(
  code: RangeDiagnosticCode,
  message: string,
  entityIds?: string[]
): RangeSelectionDiagnostic {
  return { code, severity: "error", message, entityIds };
}

function measureOrderIndex(
  measureId: MeasureId,
  measures: readonly { id: MeasureId; order: number }[]
): number | null {
  const found = measures.find((m) => String(m.id) === String(measureId));
  return found ? found.order : null;
}

/**
 * Validate optional Rational range bounds: start strictly before end.
 */
export function validateMutationRangeBounds(
  range: NormalizedMutationRange,
  measures: readonly { id: MeasureId; order: number }[]
): RangeSelectionDiagnostic[] {
  const diagnostics: RangeSelectionDiagnostic[] = [];
  try {
    normalizeRational(range.startPosition);
    normalizeRational(range.endPosition);
  } catch {
    diagnostics.push(
      rangeDiag(
        RANGE_DIAGNOSTIC_CODES.RANGE_BOUNDARIES_INVALID,
        "Range positions must be stable Rationals"
      )
    );
    return diagnostics;
  }

  const startOrder = measureOrderIndex(range.startMeasureId, measures);
  const endOrder = measureOrderIndex(range.endMeasureId, measures);
  if (startOrder === null || endOrder === null) {
    diagnostics.push(
      rangeDiag(
        RANGE_DIAGNOSTIC_CODES.RANGE_BOUNDARIES_INVALID,
        "Range measure IDs are unknown",
        [String(range.startMeasureId), String(range.endMeasureId)]
      )
    );
    return diagnostics;
  }

  if (startOrder > endOrder) {
    diagnostics.push(
      rangeDiag(
        RANGE_DIAGNOSTIC_CODES.RANGE_BOUNDARIES_INVALID,
        "Range start measure is after end measure"
      )
    );
    return diagnostics;
  }

  if (startOrder === endOrder) {
    if (compareRational(range.startPosition, range.endPosition) >= 0) {
      diagnostics.push(
        rangeDiag(
          RANGE_DIAGNOSTIC_CODES.RANGE_BOUNDARIES_INVALID,
          "Range start must be strictly before end within the same measure"
        )
      );
    }
  }

  return diagnostics;
}

function collectLiveNoteIds(state: CommandBusHistoryState): Set<string> {
  const ids = new Set<string>();
  for (const notes of Object.values(state.tracks)) {
    for (const note of notes ?? []) {
      if (note?.id) ids.add(String(note.id));
    }
  }
  return ids;
}

/**
 * Normalize selection, validate entities exist, optional range bounds.
 */
export function normalizeMutationSelectionForRange(input: {
  selection: NormalizedMutationSelection;
  state: Readonly<CommandBusHistoryState>;
  measures?: readonly { id: MeasureId; order: number }[];
  requireEntitiesExist?: boolean;
}): NormalizeRangeSelectionResult {
  const diagnostics: RangeSelectionDiagnostic[] = [];
  const { scope, diagnostics: scopeDiags } = normalizeClipboardSelectionScope(
    input.selection
  );
  for (const d of scopeDiags) {
    diagnostics.push(d);
  }

  if (scope.entities.length === 0) {
    diagnostics.push(
      rangeDiag(
        RANGE_DIAGNOSTIC_CODES.RANGE_SELECTION_EMPTY,
        "Range selection is empty"
      )
    );
  }

  if (input.selection.range && input.measures) {
    diagnostics.push(
      ...validateMutationRangeBounds(input.selection.range, input.measures)
    );
  } else if (input.selection.range && !input.measures) {
    diagnostics.push(
      rangeDiag(
        RANGE_DIAGNOSTIC_CODES.RANGE_BOUNDARIES_INVALID,
        "Range bounds require measure order context"
      )
    );
  }

  if (input.requireEntitiesExist !== false) {
    const live = collectLiveNoteIds(input.state as CommandBusHistoryState);
    for (const noteId of scope.noteIds) {
      if (!live.has(String(noteId))) {
        diagnostics.push(
          rangeDiag(
            RANGE_DIAGNOSTIC_CODES.RANGE_ENTITY_MISSING,
            `Selected note "${noteId}" does not exist`,
            [String(noteId)]
          )
        );
      }
    }
  }

  if (diagnostics.some((d) => d.severity === "error")) {
    return { ok: false, selection: null, scope: null, diagnostics };
  }

  const selection: NormalizedMutationSelection = {
    ...scope,
    range: input.selection.range,
    sourceSelectionRevision: input.selection.sourceSelectionRevision,
  };

  return { ok: true, selection, scope, diagnostics };
}

export function selectionToClipboardScope(
  selection: NormalizedMutationSelection
): ClipboardSelectionScope {
  return {
    entities: selection.entities,
    noteIds: selection.noteIds,
    instrumentIds: selection.instrumentIds,
    staffIds: selection.staffIds,
    measureIds: selection.measureIds,
    sourceSelectionRevision: selection.sourceSelectionRevision,
  };
}

/** Map clipboard empty-scope codes onto range codes where useful. */
export function isEmptyScopeDiagnostic(code: string): boolean {
  return (
    code === CLIPBOARD_DIAGNOSTIC_CODES.CLIPBOARD_SCOPE_EMPTY ||
    code === RANGE_DIAGNOSTIC_CODES.RANGE_SELECTION_EMPTY
  );
}
