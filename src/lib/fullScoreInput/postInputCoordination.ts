/**
 * Phase 3C.5 — Post-input selection + caret coordination (pure).
 *
 * Selects newly inserted material and advances caret once. No history or cache coupling.
 */

import { selectFullScoreEntity } from "@/lib/fullScoreInteraction/selectionActions";
import type {
  FullScoreCaretState,
  FullScoreEntityRef,
  FullScoreSelectionState,
} from "@/lib/fullScoreInteraction/types";
import type { EffectiveMeterMap } from "@/lib/orchestralScore/position/measureDuration";
import type { ScoreTimeline } from "@/types/scoreTimeline";
import {
  advanceFullScoreCaretAfterInput,
  type AdvanceFullScoreCaretAfterInputResult,
  type FullScoreMeasureCatalogEntry,
} from "./inputGrid";
import type { FullScoreInputGridDiagnostic } from "./gridDiagnostics";
import type { FullScoreEditSession, FullScoreInputDuration } from "./types";

export type CoordinateFullScorePostInputInput = {
  insertApplied: boolean;
  selection: FullScoreSelectionState;
  caret: FullScoreCaretState;
  session: FullScoreEditSession;
  insertedEntity: FullScoreEntityRef;
  duration: FullScoreInputDuration;
  timeline: ScoreTimeline;
  meterMap: EffectiveMeterMap;
  measures: readonly FullScoreMeasureCatalogEntry[];
};

export type CoordinateFullScorePostInputResult = {
  selection: FullScoreSelectionState;
  caret: FullScoreCaretState;
  session: FullScoreEditSession;
  advance: AdvanceFullScoreCaretAfterInputResult;
  diagnostics: FullScoreInputGridDiagnostic[];
};

/**
 * After successful insert: select the new note/chord and advance caret once.
 * Rejected inserts leave selection, caret, and session unchanged.
 */
export function coordinateFullScorePostInput(
  input: CoordinateFullScorePostInputInput
): CoordinateFullScorePostInputResult {
  if (!input.insertApplied) {
    return {
      selection: input.selection,
      caret: input.caret,
      session: input.session,
      advance: {
        status: "unchanged",
        caret: input.caret,
        session: input.session,
        diagnostics: [],
      },
      diagnostics: [],
    };
  }

  const selection = selectFullScoreEntity(input.selection, input.insertedEntity);
  const advance = advanceFullScoreCaretAfterInput({
    caret: input.caret,
    session: input.session,
    duration: input.duration,
    timeline: input.timeline,
    meterMap: input.meterMap,
    measures: input.measures,
    insertApplied: true,
  });

  return {
    selection,
    caret: advance.caret,
    session: advance.session,
    advance,
    diagnostics: advance.diagnostics,
  };
}
