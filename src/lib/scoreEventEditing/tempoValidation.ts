/**
 * Phase 3I.4 — Canonical tempo mark / beat-unit validation (pure).
 */

import type {
  TempoBeatUnit,
  TempoPlacement,
  TempoTransitionKind,
} from "@/types/scoreEvents";
import {
  SCORE_EVENT_DIAGNOSTIC_CODES,
  scoreEventDiagnostic,
  type ScoreEventDiagnostic,
} from "./diagnostics";

/** Conservative BPM bounds for score metadata (not playback scheduling). */
export const TEMPO_BPM_MIN = 20;
export const TEMPO_BPM_MAX = 400;

export const CANONICAL_TEMPO_BEAT_UNITS: readonly TempoBeatUnit[] = Object.freeze([
  "whole",
  "half",
  "quarter",
  "eighth",
  "sixteenth",
]);

export const CANONICAL_TEMPO_TRANSITION_KINDS: readonly TempoTransitionKind[] =
  Object.freeze([
    "accelerando",
    "ritardando",
    "rallentando",
    "stringendo",
    "targetBpm",
  ]);

export const CANONICAL_TEMPO_PLACEMENTS: readonly TempoPlacement[] = Object.freeze([
  "above",
  "below",
  "system",
]);

export type TempoMarkValidationInput = {
  bpm?: number;
  text?: string | null;
  beatUnit?: TempoBeatUnit;
  dotted?: boolean;
  visible?: boolean;
  placement?: TempoPlacement;
};

export type TempoMarkResolution = {
  bpm?: number;
  text?: string;
  beatUnit?: TempoBeatUnit;
  dotted?: boolean;
  visible?: boolean;
  placement?: TempoPlacement;
};

export type TempoValidationResult =
  | {
      ok: true;
      resolved: TempoMarkResolution;
      diagnostics: readonly ScoreEventDiagnostic[];
    }
  | {
      ok: false;
      resolved: null;
      diagnostics: readonly ScoreEventDiagnostic[];
    };

function fail(
  diagnostics: ScoreEventDiagnostic[]
): TempoValidationResult {
  return {
    ok: false,
    resolved: null,
    diagnostics: Object.freeze([...diagnostics]),
  };
}

/**
 * Validate tempo mark fields. Text-only marks omit bpm (never invent one).
 * BPM marks require a finite value in TEMPO_BPM_MIN..TEMPO_BPM_MAX.
 */
export function validateTempoMark(
  input: TempoMarkValidationInput
): TempoValidationResult {
  const diagnostics: ScoreEventDiagnostic[] = [];
  const text =
    typeof input.text === "string" && input.text.trim().length > 0
      ? input.text.trim()
      : undefined;
  const hasBpm = input.bpm !== undefined && input.bpm !== null;

  if (!hasBpm && !text) {
    diagnostics.push(
      scoreEventDiagnostic(
        SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_TEMPO_INVALID,
        "error",
        "Tempo mark requires bpm and/or non-empty display text"
      )
    );
    return fail(diagnostics);
  }

  let bpm: number | undefined;
  if (hasBpm) {
    const raw = Number(input.bpm);
    if (!Number.isFinite(raw)) {
      diagnostics.push(
        scoreEventDiagnostic(
          SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_TEMPO_INVALID,
          "error",
          "BPM must be a finite number"
        )
      );
      return fail(diagnostics);
    }
    if (raw < TEMPO_BPM_MIN || raw > TEMPO_BPM_MAX) {
      diagnostics.push(
        scoreEventDiagnostic(
          SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_TEMPO_RANGE_INVALID,
          "error",
          `BPM ${raw} is outside the allowed range [${TEMPO_BPM_MIN}, ${TEMPO_BPM_MAX}]`
        )
      );
      return fail(diagnostics);
    }
    bpm = raw;
  }

  let beatUnit: TempoBeatUnit | undefined;
  if (input.beatUnit !== undefined) {
    if (!CANONICAL_TEMPO_BEAT_UNITS.includes(input.beatUnit)) {
      diagnostics.push(
        scoreEventDiagnostic(
          SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_TEMPO_INVALID,
          "error",
          `Beat unit "${String(input.beatUnit)}" is not canonical`
        )
      );
      return fail(diagnostics);
    }
    beatUnit = input.beatUnit;
  } else if (hasBpm) {
    beatUnit = "quarter";
  }

  const dotted = input.dotted === true;
  // Dotted beat resolves exactly: boolean flag on a canonical unit (no fractional unit).
  if (dotted && !beatUnit) {
    diagnostics.push(
      scoreEventDiagnostic(
        SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_TEMPO_INVALID,
        "error",
        "Dotted beat requires a canonical beatUnit"
      )
    );
    return fail(diagnostics);
  }

  let placement: TempoPlacement | undefined;
  if (input.placement !== undefined) {
    if (!CANONICAL_TEMPO_PLACEMENTS.includes(input.placement)) {
      diagnostics.push(
        scoreEventDiagnostic(
          SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_TEMPO_INVALID,
          "error",
          `Placement "${String(input.placement)}" is not canonical`
        )
      );
      return fail(diagnostics);
    }
    placement = input.placement;
  }

  const resolved: TempoMarkResolution = {
    ...(bpm !== undefined ? { bpm } : {}),
    ...(text !== undefined ? { text } : {}),
    ...(beatUnit !== undefined ? { beatUnit } : {}),
    ...(dotted ? { dotted: true } : {}),
    ...(input.visible === false ? { visible: false } : {}),
    ...(placement !== undefined ? { placement } : {}),
  };

  return {
    ok: true,
    resolved: Object.freeze(resolved),
    diagnostics: Object.freeze(diagnostics),
  };
}

export function validateTempoTransitionKind(
  kind: TempoTransitionKind
): ScoreEventDiagnostic | null {
  if (!CANONICAL_TEMPO_TRANSITION_KINDS.includes(kind)) {
    return scoreEventDiagnostic(
      SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_TEMPO_INVALID,
      "error",
      `Tempo transition kind "${String(kind)}" is not canonical`
    );
  }
  return null;
}

export function validateOptionalBpm(
  bpm: number | undefined,
  label: string
): ScoreEventDiagnostic | null {
  if (bpm === undefined) return null;
  if (!Number.isFinite(bpm)) {
    return scoreEventDiagnostic(
      SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_TEMPO_INVALID,
      "error",
      `${label} must be a finite number`
    );
  }
  if (bpm < TEMPO_BPM_MIN || bpm > TEMPO_BPM_MAX) {
    return scoreEventDiagnostic(
      SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_TEMPO_RANGE_INVALID,
      "error",
      `${label} ${bpm} is outside the allowed range [${TEMPO_BPM_MIN}, ${TEMPO_BPM_MAX}]`
    );
  }
  return null;
}
