/**
 * Phase 4.4 — Remap divisi / section-mode span anchors through structural edits.
 *
 * Remaps start and end ScorePositionAnchors. Never copies notes or invents spans.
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
  cloneDivisiStructure,
  cloneScorePositionAnchor,
  type DivisiStructure,
  type ScorePositionAnchor,
} from "./divisiTypes";
import {
  cloneScoreTopologySnapshot,
  type ScoreTopologySnapshot,
} from "./scoreTopologySnapshot";

export type DivisiStructureAnchorRemap = {
  structureId: string;
  which: "start" | "end";
  sourceMeasureId: MeasureId;
  sourcePosition: Rational;
  destinationMeasureId: MeasureId;
  destinationPosition: Rational;
  action: "remap" | "remove";
};

export type DivisiStructureDeletePolicy = "reject" | "remapSafely" | "remove";

function planPointRemapOnSplit(input: {
  structureId: string;
  which: "start" | "end";
  anchor: ScorePositionAnchor;
  measureId: MeasureId;
  rightMeasureId: MeasureId;
  splitPosition: Rational;
}): DivisiStructureAnchorRemap | null {
  if (String(input.anchor.measureId) !== String(input.measureId)) return null;
  const p = normalizeRational(input.anchor.position);
  const splitPos = normalizeRational(input.splitPosition);
  if (compareRational(p, splitPos) < 0) {
    return {
      structureId: input.structureId,
      which: input.which,
      sourceMeasureId: input.measureId,
      sourcePosition: p,
      destinationMeasureId: input.measureId,
      destinationPosition: p,
      action: "remap",
    };
  }
  return {
    structureId: input.structureId,
    which: input.which,
    sourceMeasureId: input.measureId,
    sourcePosition: p,
    destinationMeasureId: input.rightMeasureId,
    destinationPosition: subtractRational(p, splitPos),
    action: "remap",
  };
}

export function planDivisiStructureRemapsOnSplit(input: {
  structures: readonly DivisiStructure[];
  measureId: MeasureId;
  rightMeasureId: MeasureId;
  splitPosition: Rational;
}): DivisiStructureAnchorRemap[] {
  const remaps: DivisiStructureAnchorRemap[] = [];
  for (const structure of input.structures) {
    const startRemap = planPointRemapOnSplit({
      structureId: String(structure.id),
      which: "start",
      anchor: structure.start,
      measureId: input.measureId,
      rightMeasureId: input.rightMeasureId,
      splitPosition: input.splitPosition,
    });
    if (startRemap) remaps.push(startRemap);
    if (structure.end) {
      const endRemap = planPointRemapOnSplit({
        structureId: String(structure.id),
        which: "end",
        anchor: structure.end,
        measureId: input.measureId,
        rightMeasureId: input.rightMeasureId,
        splitPosition: input.splitPosition,
      });
      if (endRemap) remaps.push(endRemap);
    }
  }
  return remaps;
}

function planPointRemapOnJoin(input: {
  structureId: string;
  which: "start" | "end";
  anchor: ScorePositionAnchor;
  leftMeasureId: MeasureId;
  rightMeasureId: MeasureId;
  leftDuration: Rational;
}): DivisiStructureAnchorRemap | null {
  const p = normalizeRational(input.anchor.position);
  if (String(input.anchor.measureId) === String(input.leftMeasureId)) {
    return {
      structureId: input.structureId,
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
    structureId: input.structureId,
    which: input.which,
    sourceMeasureId: input.anchor.measureId,
    sourcePosition: p,
    destinationMeasureId: input.leftMeasureId,
    destinationPosition: addRational(
      normalizeRational(input.leftDuration),
      p
    ),
    action: "remap",
  };
}

export function planDivisiStructureRemapsOnJoin(input: {
  structures: readonly DivisiStructure[];
  leftMeasureId: MeasureId;
  rightMeasureId: MeasureId;
  leftDuration: Rational;
}): DivisiStructureAnchorRemap[] {
  const remaps: DivisiStructureAnchorRemap[] = [];
  for (const structure of input.structures) {
    const startRemap = planPointRemapOnJoin({
      structureId: String(structure.id),
      which: "start",
      anchor: structure.start,
      leftMeasureId: input.leftMeasureId,
      rightMeasureId: input.rightMeasureId,
      leftDuration: input.leftDuration,
    });
    if (startRemap) remaps.push(startRemap);
    if (structure.end) {
      const endRemap = planPointRemapOnJoin({
        structureId: String(structure.id),
        which: "end",
        anchor: structure.end,
        leftMeasureId: input.leftMeasureId,
        rightMeasureId: input.rightMeasureId,
        leftDuration: input.leftDuration,
      });
      if (endRemap) remaps.push(endRemap);
    }
  }
  return remaps;
}

export function planDivisiStructureRemapsOnDelete(input: {
  structures: readonly DivisiStructure[];
  deletedMeasureId: MeasureId;
  policy: DivisiStructureDeletePolicy;
  /** Successor measure for remapSafely when anchor was in deleted measure. */
  successorMeasureId?: MeasureId;
}): {
  ok: boolean;
  remaps: DivisiStructureAnchorRemap[];
  reason?: string;
} {
  const remaps: DivisiStructureAnchorRemap[] = [];
  for (const structure of input.structures) {
    const anchors: Array<{ which: "start" | "end"; anchor: ScorePositionAnchor }> =
      [{ which: "start", anchor: structure.start }];
    if (structure.end) {
      anchors.push({ which: "end", anchor: structure.end });
    }
    for (const { which, anchor } of anchors) {
      if (String(anchor.measureId) !== String(input.deletedMeasureId)) continue;
      if (input.policy === "reject") {
        return {
          ok: false,
          remaps: [],
          reason: `Divisi structure ${String(structure.id)} ${which} anchor crosses deleted measure`,
        };
      }
      if (input.policy === "remove") {
        remaps.push({
          structureId: String(structure.id),
          which,
          sourceMeasureId: anchor.measureId,
          sourcePosition: normalizeRational(anchor.position),
          destinationMeasureId: anchor.measureId,
          destinationPosition: normalizeRational(anchor.position),
          action: "remove",
        });
        continue;
      }
      // remapSafely
      if (!input.successorMeasureId) {
        return {
          ok: false,
          remaps: [],
          reason: `No successor measure for divisi remapSafely`,
        };
      }
      remaps.push({
        structureId: String(structure.id),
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

export function applyDivisiStructureAnchorRemaps(
  structures: readonly DivisiStructure[],
  remaps: readonly DivisiStructureAnchorRemap[]
): DivisiStructure[] {
  const byId = new Map(
    remaps.map((r) => [`${r.structureId}:${r.which}`, r] as const)
  );
  const removeIds = new Set(
    remaps.filter((r) => r.action === "remove").map((r) => r.structureId)
  );
  const out: DivisiStructure[] = [];
  for (const structure of structures) {
    if (removeIds.has(String(structure.id))) continue;
    const next = cloneDivisiStructure(structure);
    const startRemap = byId.get(`${String(structure.id)}:start`);
    if (startRemap && startRemap.action === "remap") {
      next.start = cloneScorePositionAnchor({
        measureId: startRemap.destinationMeasureId,
        position: startRemap.destinationPosition,
      });
    }
    const endRemap = byId.get(`${String(structure.id)}:end`);
    if (endRemap && endRemap.action === "remap" && next.end) {
      next.end = cloneScorePositionAnchor({
        measureId: endRemap.destinationMeasureId,
        position: endRemap.destinationPosition,
      });
    }
    out.push(next);
  }
  return out;
}

export function applyDivisiStructureRemapsToTopology(
  topology: ScoreTopologySnapshot,
  remaps: readonly DivisiStructureAnchorRemap[]
): ScoreTopologySnapshot {
  if (!remaps.length) return topology;
  const cloned = cloneScoreTopologySnapshot(topology);
  cloned.divisiStructures = applyDivisiStructureAnchorRemaps(
    cloned.divisiStructures ?? [],
    remaps
  );
  return cloned;
}
