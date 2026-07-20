/**
 * Phase 6.3 — Map notation dynamics and hairpins to normalized expression.
 */

import type { DynamicKind } from "@/types/expressiveMarks";
import {
  compareRational,
  normalizeRational,
} from "@/lib/orchestralScore/position/rational";
import {
  PLAYBACK_DIAGNOSTIC_CODES,
  playbackDiagnostic,
  type PlaybackDiagnostic,
} from "./diagnostics";
import type {
  DynamicResponseCurve,
  NormalizedExpression,
} from "./interpretationTypes";
import type {
  PlaybackControlEvent,
  PlaybackHairpinEvent,
  RationalScoreOffset,
} from "./types";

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
  });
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
        PLAYBACK_DIAGNOSTIC_CODES.PLAYBACK_INTERPRETATION_DYNAMIC_UNKNOWN,
        "warning",
        `Unknown dynamic kind "${kind}"`,
        [kind]
      )
    );
    return 0.55;
  }
  if (curve.kind === "logarithmic" && level > 0) {
    return Math.log10(1 + level * 9) / Math.log10(10);
  }
  return level;
}

export function expressionToVelocity(expression: NormalizedExpression): number {
  const clamped = Math.max(0, Math.min(1, expression));
  return Math.round(1 + clamped * 126);
}

function compareOffsets(a: RationalScoreOffset, b: RationalScoreOffset): number {
  return compareRational(normalizeRational(a), normalizeRational(b));
}

function activeDynamicAtOffset(
  controlEvents: readonly PlaybackControlEvent[],
  offset: RationalScoreOffset
): DynamicKind | undefined {
  let latest: { offset: RationalScoreOffset; kind: DynamicKind } | undefined;
  for (const event of controlEvents) {
    if (event.controlKind !== "dynamic") continue;
    if (compareOffsets(event.offset, offset) > 0) continue;
    if (!latest || compareOffsets(event.offset, latest.offset) >= 0) {
      latest = { offset: event.offset, kind: event.kind };
    }
  }
  return latest?.kind;
}

function hairpinInterpolationAtOffset(
  hairpin: PlaybackHairpinEvent,
  offset: RationalScoreOffset
): number {
  const start = normalizeRational(hairpin.startOffset);
  const end = normalizeRational(hairpin.endOffset);
  const pos = normalizeRational(offset);
  const span =
    end.numerator * start.denominator - start.numerator * end.denominator;
  if (span === 0) return 0;
  const tNum =
    pos.numerator * start.denominator - start.numerator * pos.denominator;
  const t = Math.max(0, Math.min(1, tNum / span));
  return hairpin.kind === "crescendo" ? t : 1 - t;
}

export function resolveExpressionAtOffset(input: {
  offset: RationalScoreOffset;
  controlEvents: readonly PlaybackControlEvent[];
  curve: DynamicResponseCurve;
  fallbackExpression?: NormalizedExpression;
  diagnostics: PlaybackDiagnostic[];
}): NormalizedExpression {
  const dynamicKind = activeDynamicAtOffset(input.controlEvents, input.offset);
  let base =
    dynamicKind !== undefined
      ? resolveDynamicLevel(dynamicKind, input.curve, input.diagnostics)
      : (input.fallbackExpression ?? 0.55);

  for (const event of input.controlEvents) {
    if (event.controlKind !== "hairpin") continue;
    const startCmp = compareOffsets(input.offset, event.startOffset);
    const endCmp = compareOffsets(input.offset, event.endOffset);
    if (startCmp < 0 || endCmp > 0) continue;
    const delta = hairpinInterpolationAtOffset(event, input.offset) * 0.25;
    base = Math.max(0, Math.min(1, base + delta));
  }

  return base;
}
