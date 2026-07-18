/**
 * Phase 3J.2 — Remap / cleanup engraving directives after structural edits.
 */

import type { MeasureId } from "@/types/orchestralScore";
import type { EngravingDirective } from "./types";
import {
  isKeepTogetherDirective,
  isPageBreakDirective,
  isSystemBreakDirective,
} from "./resolveBreakFlags";
import { isMultimeasureRestRangeOverrideDirective } from "./resolveMultimeasureRests";

export type MeasureIdMap = Readonly<
  Record<string, MeasureId | string | null | undefined>
>;

function mapMeasureId(
  id: MeasureId | string,
  measureIdMap: MeasureIdMap
): MeasureId | null {
  const key = String(id);
  if (!(key in measureIdMap)) return id as MeasureId;
  const dest = measureIdMap[key];
  if (dest === null || dest === undefined) return null;
  return dest as MeasureId;
}

/**
 * Remap break anchors and keep-together ranges through a structural measureIdMap.
 * Deleted targets are dropped (deterministic cleanup).
 */
export function remapEngravingDirectivesAfterStructuralEdit(input: {
  directives: readonly EngravingDirective[];
  measureIdMap: MeasureIdMap;
}): {
  directives: EngravingDirective[];
  removedDirectiveIds: string[];
} {
  const removedDirectiveIds: string[] = [];
  const out: EngravingDirective[] = [];

  for (const d of input.directives) {
    if (isSystemBreakDirective(d) || isPageBreakDirective(d)) {
      const nextId = mapMeasureId(d.payload.anchor.measureId, input.measureIdMap);
      if (!nextId) {
        removedDirectiveIds.push(String(d.id));
        continue;
      }
      out.push({
        ...d,
        payload: {
          ...d.payload,
          anchor: { ...d.payload.anchor, measureId: nextId },
        },
        scope: { type: "measure", measureId: nextId },
      });
      continue;
    }

    if (isKeepTogetherDirective(d)) {
      const start = mapMeasureId(d.payload.startMeasureId, input.measureIdMap);
      const end = mapMeasureId(d.payload.endMeasureId, input.measureIdMap);
      if (!start || !end) {
        removedDirectiveIds.push(String(d.id));
        continue;
      }
      out.push({
        ...d,
        payload: {
          ...d.payload,
          startMeasureId: start,
          endMeasureId: end,
        },
        scope: {
          type: "measureRange",
          startMeasureId: start,
          endMeasureId: end,
        },
      });
      continue;
    }

    if (isMultimeasureRestRangeOverrideDirective(d)) {
      const start = mapMeasureId(d.payload.startMeasureId, input.measureIdMap);
      const end = mapMeasureId(d.payload.endMeasureId, input.measureIdMap);
      if (!start || !end) {
        removedDirectiveIds.push(String(d.id));
        continue;
      }
      out.push({
        ...d,
        payload: {
          ...d.payload,
          startMeasureId: start,
          endMeasureId: end,
        },
        scope: {
          type: "measureRange",
          startMeasureId: start,
          endMeasureId: end,
        },
      });
      continue;
    }

    out.push(d);
  }

  return { directives: out, removedDirectiveIds };
}
