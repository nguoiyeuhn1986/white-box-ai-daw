/**
 * Phase 4.3 — Remap instrument-change anchors through structural measure edits.
 *
 * Follows Phase 3F point-anchor policies. Never copies notes or invents changes.
 */

import {
  compareRational,
  normalizeRational,
  subtractRational,
  addRational,
} from "@/lib/orchestralScore/position/rational";
import type { MeasureId } from "@/types/orchestralScore";
import type { Rational } from "@/types/scorePosition";
import {
  cloneInstrumentChangeEvent,
  type InstrumentChangeEvent,
} from "./doublingChangeTypes";
import type { ScoreTopologySnapshot } from "./scoreTopologySnapshot";
import { cloneScoreTopologySnapshot } from "./scoreTopologySnapshot";

export type InstrumentChangeAnchorRemap = {
  changeId: string;
  sourceMeasureId: MeasureId;
  sourcePosition: Rational;
  destinationMeasureId: MeasureId;
  destinationPosition: Rational;
  action: "remap" | "remove";
};

export type InstrumentChangeDeletePolicy = "reject" | "remapSafely" | "remove";

export type RemapInstrumentChangesOnSplitInput = {
  changes: readonly InstrumentChangeEvent[];
  measureId: MeasureId;
  rightMeasureId: MeasureId;
  splitPosition: Rational;
};

export function planInstrumentChangeRemapsOnSplit(
  input: RemapInstrumentChangesOnSplitInput
): InstrumentChangeAnchorRemap[] {
  const splitPos = normalizeRational(input.splitPosition);
  const remaps: InstrumentChangeAnchorRemap[] = [];
  for (const event of input.changes) {
    if (String(event.measureId) !== String(input.measureId)) continue;
    const p = normalizeRational(event.position);
    if (compareRational(p, splitPos) < 0) {
      remaps.push({
        changeId: String(event.id),
        sourceMeasureId: input.measureId,
        sourcePosition: p,
        destinationMeasureId: input.measureId,
        destinationPosition: p,
        action: "remap",
      });
      continue;
    }
    remaps.push({
      changeId: String(event.id),
      sourceMeasureId: input.measureId,
      sourcePosition: p,
      destinationMeasureId: input.rightMeasureId,
      destinationPosition: subtractRational(p, splitPos),
      action: "remap",
    });
  }
  return remaps;
}

export function planInstrumentChangeRemapsOnJoin(input: {
  changes: readonly InstrumentChangeEvent[];
  leftMeasureId: MeasureId;
  rightMeasureId: MeasureId;
  leftDuration: Rational;
}): InstrumentChangeAnchorRemap[] {
  const leftDur = normalizeRational(input.leftDuration);
  const remaps: InstrumentChangeAnchorRemap[] = [];
  for (const event of input.changes) {
    if (String(event.measureId) === String(input.leftMeasureId)) {
      remaps.push({
        changeId: String(event.id),
        sourceMeasureId: event.measureId,
        sourcePosition: normalizeRational(event.position),
        destinationMeasureId: input.leftMeasureId,
        destinationPosition: normalizeRational(event.position),
        action: "remap",
      });
      continue;
    }
    if (String(event.measureId) !== String(input.rightMeasureId)) continue;
    remaps.push({
      changeId: String(event.id),
      sourceMeasureId: event.measureId,
      sourcePosition: normalizeRational(event.position),
      destinationMeasureId: input.leftMeasureId,
      destinationPosition: addRational(
        leftDur,
        normalizeRational(event.position)
      ),
      action: "remap",
    });
  }
  return remaps;
}

export function planInstrumentChangeRemapsOnDelete(input: {
  changes: readonly InstrumentChangeEvent[];
  removedMeasureId: MeasureId;
  replacementMeasureId?: MeasureId;
  policy: InstrumentChangeDeletePolicy;
}): {
  ok: boolean;
  remaps: InstrumentChangeAnchorRemap[];
  reason?: string;
} {
  const affected = input.changes.filter(
    (c) => String(c.measureId) === String(input.removedMeasureId)
  );
  if (affected.length === 0) {
    return { ok: true, remaps: [] };
  }

  if (input.policy === "reject") {
    return {
      ok: false,
      remaps: [],
      reason: `Instrument change(s) anchored on deleted measure ${String(input.removedMeasureId)}`,
    };
  }

  if (input.policy === "remove") {
    return {
      ok: true,
      remaps: affected.map((event) => ({
        changeId: String(event.id),
        sourceMeasureId: event.measureId,
        sourcePosition: normalizeRational(event.position),
        destinationMeasureId: event.measureId,
        destinationPosition: normalizeRational(event.position),
        action: "remove" as const,
      })),
    };
  }

  // remapSafely
  if (!input.replacementMeasureId) {
    return {
      ok: false,
      remaps: [],
      reason: "remapSafely requires a surviving replacement measure",
    };
  }
  return {
    ok: true,
    remaps: affected.map((event) => ({
      changeId: String(event.id),
      sourceMeasureId: event.measureId,
      sourcePosition: normalizeRational(event.position),
      destinationMeasureId: input.replacementMeasureId!,
      destinationPosition: { numerator: 0, denominator: 1 },
      action: "remap" as const,
    })),
  };
}

export function applyInstrumentChangeAnchorRemaps(
  changes: readonly InstrumentChangeEvent[],
  remaps: readonly InstrumentChangeAnchorRemap[]
): InstrumentChangeEvent[] {
  if (remaps.length === 0) {
    return changes.map(cloneInstrumentChangeEvent);
  }
  const byId = new Map(remaps.map((r) => [r.changeId, r]));
  const next: InstrumentChangeEvent[] = [];
  for (const event of changes) {
    const remap = byId.get(String(event.id));
    if (!remap) {
      next.push(cloneInstrumentChangeEvent(event));
      continue;
    }
    if (remap.action === "remove") continue;
    next.push({
      ...cloneInstrumentChangeEvent(event),
      measureId: remap.destinationMeasureId,
      position: {
        numerator: remap.destinationPosition.numerator,
        denominator: remap.destinationPosition.denominator,
      },
    });
  }
  return next;
}

export function remapScoreTopologyInstrumentChanges(
  topology: ScoreTopologySnapshot | null | undefined,
  remaps: readonly InstrumentChangeAnchorRemap[]
): ScoreTopologySnapshot | undefined {
  if (!topology) return undefined;
  const cloned = cloneScoreTopologySnapshot(topology);
  if (!cloned.instrumentChanges || remaps.length === 0) return cloned;
  cloned.instrumentChanges = applyInstrumentChangeAnchorRemaps(
    cloned.instrumentChanges,
    remaps
  );
  return cloned;
}
