/**
 * Phase 6.3 — Map notation dynamics and hairpins to normalized expression.
 *
 * Deterministic, bounded curve. Does not mutate notation dynamic marks.
 * Mixer/master gain remains separate from musical expression.
 */

import type { DynamicKind } from "@/types/expressiveMarks";
import {
  PLAYBACK_DIAGNOSTIC_CODES,
  playbackDiagnostic,
  type PlaybackDiagnostic,
} from "./diagnostics";
import {
  resolveHairpinExpressionAtOffset,
  resolveStaffDynamicAtOffset,
} from "./hairpinInterpretation";
import type {
  DynamicResponseCurve,
  HairpinEndpointPolicy,
  NormalizedExpression,
} from "./interpretationTypes";
import type { PlaybackControlEvent, RationalScoreOffset } from "./types";

export const DEFAULT_DYNAMIC_LEVELS: Readonly<
  Record<DynamicKind, NormalizedExpression>
> = Object.freeze({
  pppp: 0.05,
  ppp: 0.1,
  pp: 0.2,
  p: 0.3,
  mp: 0.4,
  mf: 0.55,
  f: 0.7,
  ff: 0.85,
  fff: 0.95,
  ffff: 1,
  sf: 0.82,
  sfz: 0.92,
  sffz: 0.94,
  fp: 0.72,
  fz: 0.78,
  rfz: 0.68,
});

export function createDefaultDynamicResponseCurve(): DynamicResponseCurve {
  return Object.freeze({
    kind: "linear",
    levels: DEFAULT_DYNAMIC_LEVELS,
    minExpression: 0,
    maxExpression: 1,
  });
}

export function clampBoundedExpression(
  value: NormalizedExpression,
  curve: DynamicResponseCurve
): NormalizedExpression {
  const min = curve.minExpression;
  const max = curve.maxExpression;
  return Math.max(min, Math.min(max, value));
}

export function resolveDynamicLevel(
  kind: DynamicKind,
  curve: DynamicResponseCurve,
  diagnostics: PlaybackDiagnostic[]
): NormalizedExpression {
  const level = curve.levels[kind] ?? DEFAULT_DYNAMIC_LEVELS[kind];
  if (level === undefined) {
    diagnostics.push(
      playbackDiagnostic(
        PLAYBACK_DIAGNOSTIC_CODES.PLAYBACK_DYNAMIC_MAPPING_MISSING,
        "warning",
        `Unknown dynamic kind "${kind}"`,
        [kind]
      )
    );
    return clampBoundedExpression(0.55, curve);
  }
  let mapped = level;
  if (curve.kind === "logarithmic" && level > 0) {
    mapped = Math.log10(1 + level * 9) / Math.log10(10);
  }
  return clampBoundedExpression(mapped, curve);
}

export function expressionToVelocity(expression: NormalizedExpression): number {
  const clamped = Math.max(0, Math.min(1, expression));
  return Math.round(1 + clamped * 126);
}

export function resolveExpressionAtOffset(input: {
  offset: RationalScoreOffset;
  staffId: string;
  controlEvents: readonly PlaybackControlEvent[];
  curve: DynamicResponseCurve;
  hairpinEndpointPolicy: HairpinEndpointPolicy;
  fallbackExpression?: NormalizedExpression;
  diagnostics: PlaybackDiagnostic[];
}): NormalizedExpression {
  const dynamicEvent = resolveStaffDynamicAtOffset({
    offset: input.offset,
    staffId: input.staffId,
    controlEvents: input.controlEvents,
  });

  let base: NormalizedExpression;
  if (dynamicEvent && dynamicEvent.controlKind === "dynamic") {
    base = resolveDynamicLevel(dynamicEvent.kind, input.curve, input.diagnostics);
  } else if (input.fallbackExpression !== undefined) {
    base = clampBoundedExpression(input.fallbackExpression, input.curve);
  } else {
    input.diagnostics.push(
      playbackDiagnostic(
        PLAYBACK_DIAGNOSTIC_CODES.PLAYBACK_DYNAMIC_MAPPING_MISSING,
        "info",
        "No dynamic mark at offset — using profile midpoint",
        [input.staffId]
      )
    );
    base = clampBoundedExpression(0.55, input.curve);
  }

  const hairpinExpr = resolveHairpinExpressionAtOffset({
    offset: input.offset,
    staffId: input.staffId,
    controlEvents: input.controlEvents,
    curve: input.curve,
    endpointPolicy: input.hairpinEndpointPolicy,
    diagnostics: input.diagnostics,
  });

  if (hairpinExpr !== undefined) {
    base = hairpinExpr;
  }

  return clampBoundedExpression(base, input.curve);
}
