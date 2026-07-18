/**
 * Phase 3I.2 — Canonical meter validation (pure).
 * Does not silently coerce invalid values.
 */

import {
  SCORE_EVENT_DIAGNOSTIC_CODES,
  scoreEventDiagnostic,
  type ScoreEventDiagnostic,
} from "./diagnostics";
import type { TimeSignatureMeterPayloadV1 } from "./commands";

/** Power-of-two denominators supported by the canonical model. */
export const CANONICAL_METER_DENOMINATORS = Object.freeze([
  1, 2, 4, 8, 16, 32,
] as const);

export type MeterValidationResult = {
  ok: boolean;
  diagnostics: readonly ScoreEventDiagnostic[];
};

function freezeResult(
  diagnostics: ScoreEventDiagnostic[]
): MeterValidationResult {
  return Object.freeze({
    ok: diagnostics.every((d) => d.severity !== "error"),
    diagnostics: Object.freeze([...diagnostics]),
  });
}

/**
 * Validate numerator / denominator / optional additive grouping.
 * Accepts common simple meters and additive forms such as 3+2/8.
 */
export function validateCanonicalMeter(
  meter: TimeSignatureMeterPayloadV1
): MeterValidationResult {
  const diagnostics: ScoreEventDiagnostic[] = [];
  const { numerator, denominator, additiveGrouping, beatGrouping } = meter;

  if (
    !Number.isInteger(numerator) ||
    numerator < 1 ||
    !Number.isFinite(numerator)
  ) {
    diagnostics.push(
      scoreEventDiagnostic(
        SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_METER_INVALID,
        "error",
        `Invalid meter numerator: ${String(numerator)}`
      )
    );
  }

  if (
    !Number.isInteger(denominator) ||
    !CANONICAL_METER_DENOMINATORS.includes(
      denominator as (typeof CANONICAL_METER_DENOMINATORS)[number]
    )
  ) {
    diagnostics.push(
      scoreEventDiagnostic(
        SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_METER_INVALID,
        "error",
        `Invalid meter denominator: ${String(denominator)}`
      )
    );
  }

  if (additiveGrouping !== undefined) {
    if (additiveGrouping.length < 2) {
      diagnostics.push(
        scoreEventDiagnostic(
          SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_METER_INVALID,
          "error",
          "Additive grouping requires at least two parts"
        )
      );
    } else {
      let sum = 0;
      let partsOk = true;
      for (const part of additiveGrouping) {
        if (!Number.isInteger(part) || part < 1) {
          partsOk = false;
          diagnostics.push(
            scoreEventDiagnostic(
              SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_METER_INVALID,
              "error",
              `Invalid additive grouping part: ${String(part)}`
            )
          );
          break;
        }
        sum += part;
      }
      if (partsOk && Number.isInteger(numerator) && sum !== numerator) {
        diagnostics.push(
          scoreEventDiagnostic(
            SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_METER_INVALID,
            "error",
            `Additive grouping [${additiveGrouping.join("+")}] must sum to numerator ${numerator}`
          )
        );
      }
    }
  }

  if (beatGrouping !== undefined) {
    let sum = 0;
    for (const part of beatGrouping) {
      if (!Number.isInteger(part) || part < 1) {
        diagnostics.push(
          scoreEventDiagnostic(
            SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_METER_INVALID,
            "error",
            `Invalid beat grouping part: ${String(part)}`
          )
        );
        break;
      }
      sum += part;
    }
    if (
      Number.isInteger(numerator) &&
      beatGrouping.every((p) => Number.isInteger(p) && p >= 1) &&
      sum !== numerator
    ) {
      diagnostics.push(
        scoreEventDiagnostic(
          SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_METER_INVALID,
          "error",
          `Beat grouping must sum to numerator ${numerator}`
        )
      );
    }
  }

  return freezeResult(diagnostics);
}
