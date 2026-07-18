/**
 * Phase 3I.1 — Pure score-event scope / identity validation.
 */

import type {
  InstrumentId,
  StaffId,
} from "@/types/orchestralScore";
import type { ScoreEvent } from "@/types/scoreEventsScoped";
import {
  SCORE_EVENT_DIAGNOSTIC_CODES,
  scoreEventDiagnostic,
  type ScoreEventDiagnostic,
} from "./diagnostics";
import { collectDuplicateScoreEventIds } from "./anchors";
import type { ScoreEventScope } from "./types";

export type ScoreEventValidationResult = {
  ok: boolean;
  diagnostics: readonly ScoreEventDiagnostic[];
};

function freezeResult(
  diagnostics: ScoreEventDiagnostic[]
): ScoreEventValidationResult {
  return Object.freeze({
    ok: diagnostics.every((d) => d.severity !== "error"),
    diagnostics: Object.freeze([...diagnostics]),
  });
}

export type ValidateEventScopeInput = {
  scope: ScoreEventScope;
  /** Expected family for default scope rules. */
  family:
    | "tempo"
    | "keySignature"
    | "timeSignature"
    | "clef"
    | "rehearsalMark"
    | "navigationMark"
    | "scoreAnnotation"
    | "staffMeterContext"
    | "instruction";
  availableInstrumentIds?: ReadonlySet<string> | readonly InstrumentId[];
  availableStaffIds?: ReadonlySet<string> | readonly StaffId[];
  /** staffId → owning instrumentId */
  staffOwnership?: ReadonlyMap<string, string>;
};

function toIdSet(
  ids: ReadonlySet<string> | readonly { toString(): string }[] | undefined
): Set<string> | null {
  if (!ids) return null;
  if (ids instanceof Set) return ids;
  return new Set(Array.from(ids, (id) => String(id)));
}

/**
 * Validate explicit event scope against family rules and ownership.
 * Scope is never inferred from display text.
 */
export function validateEventScope(
  input: ValidateEventScopeInput
): ScoreEventValidationResult {
  const diagnostics: ScoreEventDiagnostic[] = [];
  const { scope, family } = input;
  const instruments = toIdSet(input.availableInstrumentIds);
  const staves = toIdSet(input.availableStaffIds);

  const requiresGlobal =
    family === "tempo" ||
    family === "keySignature" ||
    family === "timeSignature" ||
    family === "rehearsalMark" ||
    family === "navigationMark";

  if (requiresGlobal && scope.type !== "global") {
    diagnostics.push(
      scoreEventDiagnostic(
        SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_SCOPE_INVALID,
        "error",
        `${family} events must use global scope`,
        [scope.type]
      )
    );
  }

  if (
    (family === "clef" || family === "staffMeterContext") &&
    scope.type !== "staff"
  ) {
    diagnostics.push(
      scoreEventDiagnostic(
        SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_SCOPE_INVALID,
        "error",
        `${family} events must use staff scope`,
        [scope.type]
      )
    );
  }

  if (scope.type === "instrument" || scope.type === "staff") {
    if (instruments && !instruments.has(String(scope.instrumentId))) {
      diagnostics.push(
        scoreEventDiagnostic(
          SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_INSTRUMENT_NOT_FOUND,
          "error",
          `Instrument "${String(scope.instrumentId)}" not found`,
          [String(scope.instrumentId)]
        )
      );
    }
  }

  if (scope.type === "staff") {
    if (staves && !staves.has(String(scope.staffId))) {
      diagnostics.push(
        scoreEventDiagnostic(
          SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_STAFF_NOT_FOUND,
          "error",
          `Staff "${String(scope.staffId)}" not found`,
          [String(scope.staffId)]
        )
      );
    }
    const owner = input.staffOwnership?.get(String(scope.staffId));
    if (owner && owner !== String(scope.instrumentId)) {
      diagnostics.push(
        scoreEventDiagnostic(
          SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_SCOPE_INVALID,
          "error",
          `Staff "${String(scope.staffId)}" is not owned by instrument "${String(scope.instrumentId)}"`,
          [String(scope.staffId), String(scope.instrumentId)]
        )
      );
    }
  }

  return freezeResult(diagnostics);
}

export function validateScoreEventIdsUnique(
  events: readonly ScoreEvent[]
): ScoreEventValidationResult {
  const diagnostics: ScoreEventDiagnostic[] = [];
  const dupes = collectDuplicateScoreEventIds(events);
  for (const id of dupes) {
    diagnostics.push(
      scoreEventDiagnostic(
        SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_ID_DUPLICATE,
        "error",
        `Duplicate score event id "${String(id)}"`,
        [String(id)]
      )
    );
  }
  return freezeResult(diagnostics);
}
