/**
 * Phase 3I.6 — Pure planner for SET_BAR_NUMBER_POLICY_V1.
 * Score-level policy only — no per-displayed-number canonical events.
 */

import type { CommandBusHistoryState } from "@/lib/editing/commandBus";
import type { BarNumberPolicy } from "@/types/scoreEvents";
import {
  SCORE_EVENT_DIAGNOSTIC_CODES,
  scoreEventDiagnostic,
  type ScoreEventDiagnostic,
} from "./diagnostics";
import type { SetBarNumberPolicyPayloadV1 } from "./commands";
import { normalizeScoreEventChangeSet } from "./changeSet";
import type { ScoreEventChangeSet } from "./types";
import {
  deriveBarNumbers,
  validateBarNumberPolicy,
} from "./conductorMarkValidation";
import { asMeasureId, type MeasureId } from "@/types/orchestralScore";

export type BarNumberPolicyPlanDetails = {
  policy: BarNumberPolicy;
  derivedNumbers: ReadonlyMap<string, number | null>;
  noPerBarNumberEventCollection: true;
  noPlaybackNavigation: true;
};

export type PlanBarNumberPolicyResult =
  | {
      ok: true;
      details: BarNumberPolicyPlanDetails;
      changeSet: ScoreEventChangeSet;
      diagnostics: readonly ScoreEventDiagnostic[];
    }
  | {
      ok: false;
      details: null;
      changeSet: null;
      diagnostics: readonly ScoreEventDiagnostic[];
    };

function fail(
  diagnostics: ScoreEventDiagnostic[]
): PlanBarNumberPolicyResult {
  return {
    ok: false,
    details: null,
    changeSet: null,
    diagnostics: Object.freeze([...diagnostics]),
  };
}

export function planSetBarNumberPolicy(input: {
  state: Readonly<CommandBusHistoryState>;
  payload: SetBarNumberPolicyPayloadV1;
  expectedRevision: number;
  currentRevision: number;
}): PlanBarNumberPolicyResult {
  const diagnostics: ScoreEventDiagnostic[] = [];

  if (input.expectedRevision !== input.currentRevision) {
    diagnostics.push(
      scoreEventDiagnostic(
        SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_REVISION_CONFLICT,
        "error",
        `expectedRevision ${input.expectedRevision} !== current ${input.currentRevision}`
      )
    );
    return fail(diagnostics);
  }

  const policyDiagnostics = validateBarNumberPolicy(input.payload.policy);
  diagnostics.push(...policyDiagnostics);
  if (policyDiagnostics.some((d) => d.severity === "error")) {
    return fail(diagnostics);
  }

  const timeline = input.state.timeline;
  const measures = timeline?.measures ?? [];

  if (
    input.payload.policy.mode === "selectedMeasures" &&
    input.payload.policy.selectedMeasureIds
  ) {
    for (const id of input.payload.policy.selectedMeasureIds) {
      if (!measures.some((m) => String(m.id) === String(id))) {
        diagnostics.push(
          scoreEventDiagnostic(
            SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_TARGET_MEASURE_NOT_FOUND,
            "error",
            `Selected measure "${String(id)}" not found`,
            [String(id)]
          )
        );
        return fail(diagnostics);
      }
    }
  }

  const policy: BarNumberPolicy = {
    mode: input.payload.policy.mode,
    startNumber: input.payload.policy.startNumber,
    pickupNumbering: input.payload.policy.pickupNumbering,
    enclosure: input.payload.policy.enclosure,
    ...(input.payload.policy.interval !== undefined
      ? { interval: input.payload.policy.interval }
      : {}),
    ...(input.payload.policy.selectedMeasureIds
      ? {
          selectedMeasureIds: input.payload.policy.selectedMeasureIds.map(
            (id) => String(id)
          ),
        }
      : {}),
  };

  const derivedNumbers = deriveBarNumbers(measures, policy);
  const affectedMeasureIds: MeasureId[] = measures.map((m) =>
    asMeasureId(String(m.id))
  );

  const details: BarNumberPolicyPlanDetails = {
    policy: Object.freeze(policy),
    derivedNumbers,
    noPerBarNumberEventCollection: true,
    noPlaybackNavigation: true,
  };

  const changeSet = normalizeScoreEventChangeSet({
    affectedMeasureIds,
    eventFamiliesChanged: ["barNumberPolicy"],
    navigationMetadataChanged: true,
    spacingLayoutContextChanged: true,
  });

  return {
    ok: true,
    details: Object.freeze(details),
    changeSet,
    diagnostics: Object.freeze(diagnostics),
  };
}
