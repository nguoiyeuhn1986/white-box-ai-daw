/**
 * Phase 6.3 — Continuous hairpin-derived expression automation.
 *
 * Start/end values resolve from surrounding dynamics or explicit profile policy.
 * No canonical automation points are persisted.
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
import {
  resolveDynamicLevel,
} from "./dynamicInterpretation";
import type {
  DynamicResponseCurve,
  HairpinEndpointPolicy,
  NormalizedExpression,
} from "./interpretationTypes";
import type {
  PlaybackControlEvent,
  PlaybackHairpinEvent,
  RationalScoreOffset,
} from "./types";

function compareOffsets(a: RationalScoreOffset, b: RationalScoreOffset): number {
  return compareRational(normalizeRational(a), normalizeRational(b));
}

/** Deterministic staff-lane dynamic at offset (latest before/at offset, tie-break by id). */
export function resolveStaffDynamicAtOffset(input: {
  offset: RationalScoreOffset;
  staffId: string;
  controlEvents: readonly PlaybackControlEvent[];
}): PlaybackControlEvent | undefined {
  let chosen: (PlaybackControlEvent & { controlKind: "dynamic" }) | undefined;
  for (const event of input.controlEvents) {
    if (event.controlKind !== "dynamic") continue;
    if (String(event.staffId) !== String(input.staffId)) continue;
    if (compareOffsets(event.offset, input.offset) > 0) continue;
    if (
      !chosen ||
      compareOffsets(event.offset, chosen.offset) > 0 ||
      (compareOffsets(event.offset, chosen.offset) === 0 &&
        String(event.id).localeCompare(String(chosen.id)) < 0)
    ) {
      chosen = event;
    }
  }
  return chosen;
}

function dynamicExpressionAt(
  offset: RationalScoreOffset,
  staffId: string,
  controlEvents: readonly PlaybackControlEvent[],
  curve: DynamicResponseCurve,
  diagnostics: PlaybackDiagnostic[]
): NormalizedExpression | undefined {
  const event = resolveStaffDynamicAtOffset({ offset, staffId, controlEvents });
  if (!event || event.controlKind !== "dynamic") return undefined;
  return resolveDynamicLevel(event.kind, curve, diagnostics);
}

export function resolveHairpinEndpointExpressions(input: {
  hairpin: PlaybackHairpinEvent;
  controlEvents: readonly PlaybackControlEvent[];
  curve: DynamicResponseCurve;
  endpointPolicy: HairpinEndpointPolicy;
  diagnostics: PlaybackDiagnostic[];
}): { start: NormalizedExpression; end: NormalizedExpression } {
  const staffId = String(input.hairpin.staffId);
  let start = dynamicExpressionAt(
    input.hairpin.startOffset,
    staffId,
    input.controlEvents,
    input.curve,
    input.diagnostics
  );
  let end = dynamicExpressionAt(
    input.hairpin.endOffset,
    staffId,
    input.controlEvents,
    input.curve,
    input.diagnostics
  );

  if (start === undefined) {
    start = input.endpointPolicy.missingStartExpression;
    input.diagnostics.push(
      playbackDiagnostic(
        PLAYBACK_DIAGNOSTIC_CODES.PLAYBACK_HAIRPIN_ENDPOINT_UNRESOLVED,
        "info",
        `Hairpin "${String(input.hairpin.id)}" start uses profile policy`,
        [String(input.hairpin.id)]
      )
    );
  }
  if (end === undefined) {
    end = input.endpointPolicy.missingEndExpression;
    input.diagnostics.push(
      playbackDiagnostic(
        PLAYBACK_DIAGNOSTIC_CODES.PLAYBACK_HAIRPIN_ENDPOINT_UNRESOLVED,
        "info",
        `Hairpin "${String(input.hairpin.id)}" end uses profile policy`,
        [String(input.hairpin.id)]
      )
    );
  }

  return Object.freeze({
    start: clampExpression(start),
    end: clampExpression(end),
  });
}

function clampExpression(value: NormalizedExpression): NormalizedExpression {
  return Math.max(0, Math.min(1, value));
}

function hairpinT(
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
  return Math.max(0, Math.min(1, tNum / span));
}

export function resolveHairpinExpressionAtOffset(input: {
  offset: RationalScoreOffset;
  staffId: string;
  controlEvents: readonly PlaybackControlEvent[];
  curve: DynamicResponseCurve;
  endpointPolicy: HairpinEndpointPolicy;
  diagnostics: PlaybackDiagnostic[];
}): NormalizedExpression | undefined {
  let best: NormalizedExpression | undefined;

  for (const event of input.controlEvents) {
    if (event.controlKind !== "hairpin") continue;
    if (String(event.staffId) !== String(input.staffId)) continue;
    const startCmp = compareOffsets(input.offset, event.startOffset);
    const endCmp = compareOffsets(input.offset, event.endOffset);
    if (startCmp < 0 || endCmp > 0) continue;

    const endpoints = resolveHairpinEndpointExpressions({
      hairpin: event,
      controlEvents: input.controlEvents,
      curve: input.curve,
      endpointPolicy: input.endpointPolicy,
      diagnostics: input.diagnostics,
    });
    const t = hairpinT(event, input.offset);
    const value =
      event.kind === "crescendo"
        ? endpoints.start + (endpoints.end - endpoints.start) * t
        : endpoints.start + (endpoints.end - endpoints.start) * t;

    const clamped = clampExpression(value);
    if (best === undefined || clamped > best) {
      best = clamped;
    }
  }

  return best;
}

export function resolveDynamicKindAtOffset(
  kind: DynamicKind | undefined,
  curve: DynamicResponseCurve,
  diagnostics: PlaybackDiagnostic[]
): NormalizedExpression | undefined {
  if (!kind) return undefined;
  return resolveDynamicLevel(kind, curve, diagnostics);
}
