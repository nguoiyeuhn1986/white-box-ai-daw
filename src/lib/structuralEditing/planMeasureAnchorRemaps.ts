/**
 * Phase 3F.7 — Shared measure-anchor remapping for split / join.
 * Includes pedal changeAnchors. Relation IDs stay stable; one span stays one span.
 */

import {
  addRational,
  compareRational,
  normalizeRational,
  subtractRational,
} from "@/lib/orchestralScore/position/rational";
import type { MeasureId } from "@/types/orchestralScore";
import type { Rational } from "@/types/scorePosition";
import { emptyExpressiveMarkState } from "@/types/expressiveMarks";
import { emptyPerformanceMarkState } from "@/types/performanceMarks";
import type { CommandBusHistoryState } from "@/lib/editing/commandBus";
import type { SplitAnchorRemap } from "./planSplitMeasure";

/**
 * Plan anchor remaps for a split inside `measureId` at `splitPosition`.
 * Anchors at/after the split move to `rightMeasureId` with relative position.
 */
export function planSplitAnchorRemaps(input: {
  state: Readonly<
    Pick<CommandBusHistoryState, "expressiveMarks" | "performanceMarks">
  >;
  measureId: MeasureId;
  rightMeasureId: MeasureId;
  splitPosition: Rational;
}): SplitAnchorRemap[] {
  const splitPos = normalizeRational(input.splitPosition);
  const remaps: SplitAnchorRemap[] = [];
  const expressive = input.state.expressiveMarks ?? emptyExpressiveMarkState();
  const performance =
    input.state.performanceMarks ?? emptyPerformanceMarkState();

  const maybeRemap = (
    entityType: string,
    entityId: string,
    anchorMeasureId: MeasureId,
    position: Rational
  ) => {
    if (String(anchorMeasureId) !== String(input.measureId)) return;
    const p = normalizeRational(position);
    if (compareRational(p, splitPos) < 0) {
      remaps.push({
        entityType,
        entityId,
        sourceMeasureId: input.measureId,
        sourcePosition: p,
        destinationMeasureId: input.measureId,
        destinationPosition: p,
      });
      return;
    }
    remaps.push({
      entityType,
      entityId,
      sourceMeasureId: input.measureId,
      sourcePosition: p,
      destinationMeasureId: input.rightMeasureId,
      destinationPosition: subtractRational(p, splitPos),
    });
  };

  for (const [id, mark] of Object.entries(expressive.dynamics)) {
    maybeRemap("dynamic", id, mark.anchor.measureId, mark.anchor.position);
  }
  for (const [id, mark] of Object.entries(expressive.expressionTexts)) {
    maybeRemap(
      "expressionText",
      id,
      mark.anchor.measureId,
      mark.anchor.position
    );
  }
  for (const [id, span] of Object.entries(expressive.hairpins)) {
    maybeRemap("hairpin-start", id, span.start.measureId, span.start.position);
    maybeRemap("hairpin-end", id, span.end.measureId, span.end.position);
  }
  for (const [id, span] of Object.entries(performance.pedals)) {
    maybeRemap("pedal-start", id, span.start.measureId, span.start.position);
    maybeRemap("pedal-end", id, span.end.measureId, span.end.position);
    (span.changeAnchors ?? []).forEach((anchor, index) => {
      maybeRemap(
        `pedal-change-${index}`,
        id,
        anchor.measureId,
        anchor.position
      );
    });
  }
  for (const [id, span] of Object.entries(performance.ottavas)) {
    maybeRemap("ottava-start", id, span.start.measureId, span.start.position);
    maybeRemap("ottava-end", id, span.end.measureId, span.end.position);
  }

  return remaps;
}

/**
 * Plan anchor remaps when joining `secondMeasureId` into `firstMeasureId`.
 * Second-measure anchors shift by `firstDuration`.
 */
export function planJoinAnchorRemaps(input: {
  state: Readonly<
    Pick<CommandBusHistoryState, "expressiveMarks" | "performanceMarks">
  >;
  firstMeasureId: MeasureId;
  secondMeasureId: MeasureId;
  firstDuration: Rational;
}): SplitAnchorRemap[] {
  const remaps: SplitAnchorRemap[] = [];
  const expressive = input.state.expressiveMarks ?? emptyExpressiveMarkState();
  const performance =
    input.state.performanceMarks ?? emptyPerformanceMarkState();
  const firstDuration = normalizeRational(input.firstDuration);

  const remapFromSecond = (
    entityType: string,
    entityId: string,
    anchorMeasureId: MeasureId,
    position: Rational
  ) => {
    if (String(anchorMeasureId) !== String(input.secondMeasureId)) {
      if (String(anchorMeasureId) === String(input.firstMeasureId)) {
        remaps.push({
          entityType,
          entityId,
          sourceMeasureId: input.firstMeasureId,
          sourcePosition: normalizeRational(position),
          destinationMeasureId: input.firstMeasureId,
          destinationPosition: normalizeRational(position),
        });
      }
      return;
    }
    remaps.push({
      entityType,
      entityId,
      sourceMeasureId: input.secondMeasureId,
      sourcePosition: normalizeRational(position),
      destinationMeasureId: input.firstMeasureId,
      destinationPosition: addRational(
        firstDuration,
        normalizeRational(position)
      ),
    });
  };

  for (const [id, mark] of Object.entries(expressive.dynamics)) {
    remapFromSecond("dynamic", id, mark.anchor.measureId, mark.anchor.position);
  }
  for (const [id, mark] of Object.entries(expressive.expressionTexts)) {
    remapFromSecond(
      "expressionText",
      id,
      mark.anchor.measureId,
      mark.anchor.position
    );
  }
  for (const [id, span] of Object.entries(expressive.hairpins)) {
    remapFromSecond(
      "hairpin-start",
      id,
      span.start.measureId,
      span.start.position
    );
    remapFromSecond("hairpin-end", id, span.end.measureId, span.end.position);
  }
  for (const [id, span] of Object.entries(performance.pedals)) {
    remapFromSecond(
      "pedal-start",
      id,
      span.start.measureId,
      span.start.position
    );
    remapFromSecond("pedal-end", id, span.end.measureId, span.end.position);
    (span.changeAnchors ?? []).forEach((anchor, index) => {
      remapFromSecond(
        `pedal-change-${index}`,
        id,
        anchor.measureId,
        anchor.position
      );
    });
  }
  for (const [id, span] of Object.entries(performance.ottavas)) {
    remapFromSecond(
      "ottava-start",
      id,
      span.start.measureId,
      span.start.position
    );
    remapFromSecond("ottava-end", id, span.end.measureId, span.end.position);
  }

  return remaps;
}

/**
 * Apply a single Planned SplitAnchorRemap onto cloned expressive/performance maps.
 * Supports `pedal-change-N` entity types.
 */
export function applyOneAnchorRemap(input: {
  expressive: {
    dynamics: Record<string, import("@/types/expressiveMarks").DynamicMark>;
    hairpins: Record<string, import("@/types/expressiveMarks").HairpinSpan>;
    expressionTexts: Record<
      string,
      import("@/types/expressiveMarks").ExpressionTextMark
    >;
    articulations: Record<
      string,
      import("@/types/expressiveMarks").ArticulationAttachment
    >;
  };
  performance: {
    pedals: Record<string, import("@/types/performanceMarks").PedalSpan>;
    ottavas: Record<string, import("@/types/performanceMarks").OttavaSpan>;
  };
  remap: SplitAnchorRemap;
}): void {
  const { expressive, performance, remap } = input;
  const dest = {
    measureId: remap.destinationMeasureId,
    position: { ...remap.destinationPosition },
  };

  if (remap.entityType === "dynamic" && expressive.dynamics[remap.entityId]) {
    const mark = expressive.dynamics[remap.entityId]!;
    expressive.dynamics[remap.entityId] = {
      ...mark,
      anchor: { ...mark.anchor, ...dest },
    };
    return;
  }
  if (
    remap.entityType === "expressionText" &&
    expressive.expressionTexts[remap.entityId]
  ) {
    const mark = expressive.expressionTexts[remap.entityId]!;
    expressive.expressionTexts[remap.entityId] = {
      ...mark,
      anchor: { ...mark.anchor, ...dest },
    };
    return;
  }
  if (
    remap.entityType === "hairpin-start" &&
    expressive.hairpins[remap.entityId]
  ) {
    const span = expressive.hairpins[remap.entityId]!;
    expressive.hairpins[remap.entityId] = {
      ...span,
      start: { ...span.start, ...dest },
    };
    return;
  }
  if (
    remap.entityType === "hairpin-end" &&
    expressive.hairpins[remap.entityId]
  ) {
    const span = expressive.hairpins[remap.entityId]!;
    expressive.hairpins[remap.entityId] = {
      ...span,
      end: { ...span.end, ...dest },
    };
    return;
  }
  if (
    remap.entityType === "pedal-start" &&
    performance.pedals[remap.entityId]
  ) {
    const span = performance.pedals[remap.entityId]!;
    performance.pedals[remap.entityId] = {
      ...span,
      start: { ...span.start, ...dest },
    };
    return;
  }
  if (remap.entityType === "pedal-end" && performance.pedals[remap.entityId]) {
    const span = performance.pedals[remap.entityId]!;
    performance.pedals[remap.entityId] = {
      ...span,
      end: { ...span.end, ...dest },
    };
    return;
  }
  const changeMatch = /^pedal-change-(\d+)$/.exec(remap.entityType);
  if (changeMatch && performance.pedals[remap.entityId]) {
    const index = Number(changeMatch[1]);
    const span = performance.pedals[remap.entityId]!;
    const changes = [...(span.changeAnchors ?? [])];
    if (changes[index]) {
      changes[index] = { ...changes[index]!, ...dest };
      performance.pedals[remap.entityId] = {
        ...span,
        changeAnchors: changes,
      };
    }
    return;
  }
  if (
    remap.entityType === "ottava-start" &&
    performance.ottavas[remap.entityId]
  ) {
    const span = performance.ottavas[remap.entityId]!;
    performance.ottavas[remap.entityId] = {
      ...span,
      start: { ...span.start, ...dest },
    };
    return;
  }
  if (
    remap.entityType === "ottava-end" &&
    performance.ottavas[remap.entityId]
  ) {
    const span = performance.ottavas[remap.entityId]!;
    performance.ottavas[remap.entityId] = {
      ...span,
      end: { ...span.end, ...dest },
    };
  }
}
