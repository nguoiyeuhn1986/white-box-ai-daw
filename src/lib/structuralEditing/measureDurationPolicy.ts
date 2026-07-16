/**
 * Phase 3F.1 — Measure duration resolution policy (pure).
 * Reuses Rational + time-signature duration math; does not fork meter maps.
 */

import {
  measureDurationFromTimeSignature,
  type EffectiveMeterMap,
} from "@/lib/orchestralScore/position/measureDuration";
import {
  isNegativeRational,
  isZeroRational,
  normalizeRational,
} from "@/lib/orchestralScore/position/rational";
import type { MeasureId } from "@/types/orchestralScore";
import type { Rational, TimeSignature } from "@/types/scorePosition";
import {
  STRUCTURAL_DIAGNOSTIC_CODES,
  structuralDiagnostic,
  type StructuralEditDiagnostic,
} from "./diagnostics";
import type { MeasureDurationSpec, MeasureTopologySnapshot } from "./types";

export type ResolveMeasureDurationResult = {
  ok: boolean;
  duration: Rational | null;
  timeSignature: TimeSignature | null;
  pickup: boolean;
  diagnostics: StructuralEditDiagnostic[];
};

function isPositiveInt(n: unknown): n is number {
  return typeof n === "number" && Number.isInteger(n) && n > 0;
}

/**
 * Resolve a MeasureDurationSpec to a whole-note Rational duration.
 * `inherit` uses the reference measure's effective meter (or 4/4 default).
 */
export function resolveMeasureDuration(input: {
  spec: MeasureDurationSpec;
  referenceMeasureId?: MeasureId;
  topology?: MeasureTopologySnapshot;
  meterMap?: EffectiveMeterMap;
  defaultTimeSignature?: TimeSignature;
}): ResolveMeasureDurationResult {
  const diagnostics: StructuralEditDiagnostic[] = [];
  const fallbackTs = input.defaultTimeSignature ?? {
    numerator: 4,
    denominator: 4,
  };

  if (input.spec.type === "meter") {
    if (
      !isPositiveInt(input.spec.numerator) ||
      !isPositiveInt(input.spec.denominator)
    ) {
      diagnostics.push(
        structuralDiagnostic(
          STRUCTURAL_DIAGNOSTIC_CODES.STRUCTURAL_METER_INVALID,
          "error",
          "Meter numerator and denominator must be positive integers"
        )
      );
      return {
        ok: false,
        duration: null,
        timeSignature: null,
        pickup: false,
        diagnostics,
      };
    }
    const ts = {
      numerator: input.spec.numerator,
      denominator: input.spec.denominator,
    };
    return {
      ok: true,
      duration: measureDurationFromTimeSignature(ts),
      timeSignature: ts,
      pickup: false,
      diagnostics,
    };
  }

  if (input.spec.type === "explicit") {
    let duration: Rational;
    try {
      duration = normalizeRational(input.spec.duration);
    } catch {
      diagnostics.push(
        structuralDiagnostic(
          STRUCTURAL_DIAGNOSTIC_CODES.STRUCTURAL_DURATION_INVALID,
          "error",
          "Explicit measure duration must be a stable Rational"
        )
      );
      return {
        ok: false,
        duration: null,
        timeSignature: null,
        pickup: false,
        diagnostics,
      };
    }
    if (isNegativeRational(duration) || isZeroRational(duration)) {
      diagnostics.push(
        structuralDiagnostic(
          STRUCTURAL_DIAGNOSTIC_CODES.STRUCTURAL_DURATION_INVALID,
          "error",
          "Explicit measure duration must be strictly positive"
        )
      );
      return {
        ok: false,
        duration: null,
        timeSignature: null,
        pickup: false,
        diagnostics,
      };
    }
    return {
      ok: true,
      duration,
      timeSignature: null,
      pickup: input.spec.pickup === true,
      diagnostics,
    };
  }

  // inherit
  let ts: TimeSignature = fallbackTs;
  const refId = input.referenceMeasureId;
  if (refId && input.meterMap?.has(refId)) {
    ts = input.meterMap.get(refId)!;
  } else if (refId && input.topology) {
    const entry = input.topology.measures.find(
      (m) => String(m.measureId) === String(refId)
    );
    if (entry?.timeSignature) {
      ts = entry.timeSignature;
    }
  }

  return {
    ok: true,
    duration: measureDurationFromTimeSignature(ts),
    timeSignature: ts,
    pickup: false,
    diagnostics,
  };
}
