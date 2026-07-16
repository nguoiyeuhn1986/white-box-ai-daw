/**
 * Phase 3F.4 — Canonical time-model contracts for meter-aware remapping.
 *
 * Absolute musical offset is a pure derived value — never a second persisted
 * timeline source. No pixels, no float results.
 */

import type { MeasureId } from "@/types/orchestralScore";
import type { Rational } from "@/types/scorePosition";

/**
 * Canonical global musical position: opaque measure identity + Rational
 * offset from that measure's downbeat (whole-note units).
 */
export type GlobalRationalPosition = {
  measureId: MeasureId;
  position: Rational;
};

/**
 * Derived absolute offset from score start (sum of prior measure durations
 * + in-measure position). Not persisted.
 */
export type AbsoluteRational = {
  readonly absolute: Rational;
};

export type TimelineOverflowPolicy = "reject" | "continueAcrossMeasures";

/**
 * Ordered topology view with resolved semantic durations.
 * Durations are whole-note Rationals (exact meter / pickup).
 */
export type TimelineMeasureDurationEntry = {
  measureId: MeasureId;
  order: number;
  duration: Rational;
  /** True when duration comes from an explicit pickup / irregular bar. */
  pickup?: boolean;
};

export type TimelineDurationTopology = {
  measures: readonly TimelineMeasureDurationEntry[];
};

export type TimelineShiftResult =
  | {
      ok: true;
      position: GlobalRationalPosition;
      diagnostics: readonly import("./timelineDiagnostics").TimelineDiagnostic[];
    }
  | {
      ok: false;
      position: null;
      diagnostics: readonly import("./timelineDiagnostics").TimelineDiagnostic[];
    };

export type TimelineAbsoluteResult =
  | {
      ok: true;
      absolute: AbsoluteRational;
      diagnostics: readonly import("./timelineDiagnostics").TimelineDiagnostic[];
    }
  | {
      ok: false;
      absolute: null;
      diagnostics: readonly import("./timelineDiagnostics").TimelineDiagnostic[];
    };

export type TimelineFitResult = {
  ok: boolean;
  fitsInMeasure: boolean;
  overflow: Rational | null;
  diagnostics: readonly import("./timelineDiagnostics").TimelineDiagnostic[];
};

export type TimelineDistanceResult =
  | {
      ok: true;
      distance: Rational;
      diagnostics: readonly import("./timelineDiagnostics").TimelineDiagnostic[];
    }
  | {
      ok: false;
      distance: null;
      diagnostics: readonly import("./timelineDiagnostics").TimelineDiagnostic[];
    };
