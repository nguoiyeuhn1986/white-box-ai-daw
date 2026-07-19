/**
 * Phase 4.5 — Remap cue directive anchors through structural measure edits.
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
  cloneCueDirective,
  cloneCueRange,
  type CueDirective,
} from "./cueDirectiveTypes";
import type { ScorePositionAnchor } from "./divisiTypes";
import {
  cloneScoreTopologySnapshot,
  type ScoreTopologySnapshot,
} from "./scoreTopologySnapshot";

export type CueAnchorKind =
  | "sourceStart"
  | "sourceEnd"
  | "destinationStart"
  | "destinationEnd";

export type CueDirectiveAnchorRemap = {
  cueId: string;
  which: CueAnchorKind;
  sourceMeasureId: MeasureId;
  sourcePosition: Rational;
  destinationMeasureId: MeasureId;
  destinationPosition: Rational;
  action: "remap" | "remove";
};

export type CueDirectiveDeletePolicy = "reject" | "remapSafely" | "remove";

function planPointOnSplit(input: {
  cueId: string;
  which: CueAnchorKind;
  anchor: ScorePositionAnchor;
  measureId: MeasureId;
  rightMeasureId: MeasureId;
  splitPosition: Rational;
}): CueDirectiveAnchorRemap | null {
  if (String(input.anchor.measureId) !== String(input.measureId)) return null;
  const p = normalizeRational(input.anchor.position);
  const splitPos = normalizeRational(input.splitPosition);
  if (compareRational(p, splitPos) < 0) {
    return {
      cueId: input.cueId,
      which: input.which,
      sourceMeasureId: input.measureId,
      sourcePosition: p,
      destinationMeasureId: input.measureId,
      destinationPosition: p,
      action: "remap",
    };
  }
  return {
    cueId: input.cueId,
    which: input.which,
    sourceMeasureId: input.measureId,
    sourcePosition: p,
    destinationMeasureId: input.rightMeasureId,
    destinationPosition: subtractRational(p, splitPos),
    action: "remap",
  };
}

function anchorsOf(directive: CueDirective): Array<{
  which: CueAnchorKind;
  anchor: ScorePositionAnchor;
}> {
  return [
    { which: "sourceStart", anchor: directive.source.sourceRange.start },
    { which: "sourceEnd", anchor: directive.source.sourceRange.end },
    { which: "destinationStart", anchor: directive.destinationRange.start },
    { which: "destinationEnd", anchor: directive.destinationRange.end },
  ];
}

export function planCueDirectiveRemapsOnSplit(input: {
  cues: readonly CueDirective[];
  measureId: MeasureId;
  rightMeasureId: MeasureId;
  splitPosition: Rational;
}): CueDirectiveAnchorRemap[] {
  const remaps: CueDirectiveAnchorRemap[] = [];
  for (const cue of input.cues) {
    for (const { which, anchor } of anchorsOf(cue)) {
      const remap = planPointOnSplit({
        cueId: String(cue.id),
        which,
        anchor,
        measureId: input.measureId,
        rightMeasureId: input.rightMeasureId,
        splitPosition: input.splitPosition,
      });
      if (remap) remaps.push(remap);
    }
  }
  return remaps;
}

function planPointOnJoin(input: {
  cueId: string;
  which: CueAnchorKind;
  anchor: ScorePositionAnchor;
  leftMeasureId: MeasureId;
  rightMeasureId: MeasureId;
  leftDuration: Rational;
}): CueDirectiveAnchorRemap | null {
  const p = normalizeRational(input.anchor.position);
  if (String(input.anchor.measureId) === String(input.leftMeasureId)) {
    return {
      cueId: input.cueId,
      which: input.which,
      sourceMeasureId: input.anchor.measureId,
      sourcePosition: p,
      destinationMeasureId: input.leftMeasureId,
      destinationPosition: p,
      action: "remap",
    };
  }
  if (String(input.anchor.measureId) !== String(input.rightMeasureId)) {
    return null;
  }
  return {
    cueId: input.cueId,
    which: input.which,
    sourceMeasureId: input.anchor.measureId,
    sourcePosition: p,
    destinationMeasureId: input.leftMeasureId,
    destinationPosition: addRational(normalizeRational(input.leftDuration), p),
    action: "remap",
  };
}

export function planCueDirectiveRemapsOnJoin(input: {
  cues: readonly CueDirective[];
  leftMeasureId: MeasureId;
  rightMeasureId: MeasureId;
  leftDuration: Rational;
}): CueDirectiveAnchorRemap[] {
  const remaps: CueDirectiveAnchorRemap[] = [];
  for (const cue of input.cues) {
    for (const { which, anchor } of anchorsOf(cue)) {
      const remap = planPointOnJoin({
        cueId: String(cue.id),
        which,
        anchor,
        leftMeasureId: input.leftMeasureId,
        rightMeasureId: input.rightMeasureId,
        leftDuration: input.leftDuration,
      });
      if (remap) remaps.push(remap);
    }
  }
  return remaps;
}

export function planCueDirectiveRemapsOnDelete(input: {
  cues: readonly CueDirective[];
  deletedMeasureId: MeasureId;
  policy: CueDirectiveDeletePolicy;
  successorMeasureId?: MeasureId;
}): { ok: boolean; remaps: CueDirectiveAnchorRemap[]; reason?: string } {
  const remaps: CueDirectiveAnchorRemap[] = [];
  for (const cue of input.cues) {
    for (const { which, anchor } of anchorsOf(cue)) {
      if (String(anchor.measureId) !== String(input.deletedMeasureId)) continue;
      if (input.policy === "reject") {
        return {
          ok: false,
          remaps: [],
          reason: `Cue ${String(cue.id)} ${which} crosses deleted measure`,
        };
      }
      if (input.policy === "remove") {
        remaps.push({
          cueId: String(cue.id),
          which,
          sourceMeasureId: anchor.measureId,
          sourcePosition: normalizeRational(anchor.position),
          destinationMeasureId: anchor.measureId,
          destinationPosition: normalizeRational(anchor.position),
          action: "remove",
        });
        continue;
      }
      if (!input.successorMeasureId) {
        return {
          ok: false,
          remaps: [],
          reason: "No successor measure for cue remapSafely",
        };
      }
      remaps.push({
        cueId: String(cue.id),
        which,
        sourceMeasureId: anchor.measureId,
        sourcePosition: normalizeRational(anchor.position),
        destinationMeasureId: input.successorMeasureId,
        destinationPosition: { numerator: 0, denominator: 1 },
        action: "remap",
      });
    }
  }
  return { ok: true, remaps };
}

function applyAnchor(
  range: { start: ScorePositionAnchor; end: ScorePositionAnchor },
  which: "start" | "end",
  remap: CueDirectiveAnchorRemap
): void {
  const next = {
    measureId: remap.destinationMeasureId,
    position: {
      numerator: remap.destinationPosition.numerator,
      denominator: remap.destinationPosition.denominator,
    },
  };
  if (which === "start") range.start = next;
  else range.end = next;
}

export function applyCueDirectiveAnchorRemaps(
  cues: readonly CueDirective[],
  remaps: readonly CueDirectiveAnchorRemap[]
): CueDirective[] {
  const removeIds = new Set(
    remaps.filter((r) => r.action === "remove").map((r) => r.cueId)
  );
  const byKey = new Map(
    remaps.map((r) => [`${r.cueId}:${r.which}`, r] as const)
  );
  const out: CueDirective[] = [];
  for (const cue of cues) {
    if (removeIds.has(String(cue.id))) continue;
    const next = cloneCueDirective(cue);
    const srcRange = cloneCueRange(next.source.sourceRange);
    const destRange = cloneCueRange(next.destinationRange);
    const ss = byKey.get(`${String(cue.id)}:sourceStart`);
    const se = byKey.get(`${String(cue.id)}:sourceEnd`);
    const ds = byKey.get(`${String(cue.id)}:destinationStart`);
    const de = byKey.get(`${String(cue.id)}:destinationEnd`);
    if (ss?.action === "remap") applyAnchor(srcRange, "start", ss);
    if (se?.action === "remap") applyAnchor(srcRange, "end", se);
    if (ds?.action === "remap") applyAnchor(destRange, "start", ds);
    if (de?.action === "remap") applyAnchor(destRange, "end", de);
    next.source.sourceRange = srcRange;
    next.destinationRange = destRange;
    out.push(next);
  }
  return out;
}

export function applyCueDirectiveRemapsToTopology(
  topology: ScoreTopologySnapshot,
  remaps: readonly CueDirectiveAnchorRemap[]
): ScoreTopologySnapshot {
  if (!remaps.length) return topology;
  const cloned = cloneScoreTopologySnapshot(topology);
  cloned.cueDirectives = applyCueDirectiveAnchorRemaps(
    cloned.cueDirectives ?? [],
    remaps
  );
  return cloned;
}
