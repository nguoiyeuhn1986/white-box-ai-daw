import type { MeasureId, ProjectId } from "@/types/orchestralScore";
import { asMeasureId } from "@/types/orchestralScore";
import type { ScoreTimeline } from "@/types/scoreTimeline";
import { migrationMeasureId } from "@/lib/orchestralScore/id/hashIds";

export function buildMigrationTimeline(
  projectId: ProjectId,
  measureCount: number
): ScoreTimeline {
  const measures = Array.from({ length: measureCount }, (_, order) => ({
    id: asMeasureId(migrationMeasureId(projectId, order)),
    order,
    implicit: false,
    legacyOrder: order,
  }));
  return { measures };
}

export function createInsertedMeasure(
  order: number
): { id: MeasureId; order: number; implicit: boolean } {
  return {
    id: crypto.randomUUID() as MeasureId,
    order,
    implicit: false,
  };
}

export type MeasureTombstoneSet = Set<MeasureId>;

export function retireMeasureId(
  tombstones: MeasureTombstoneSet,
  id: MeasureId
): MeasureTombstoneSet {
  const next = new Set(tombstones);
  next.add(id);
  return next;
}

export function isRetiredMeasureId(
  tombstones: MeasureTombstoneSet,
  id: MeasureId
): boolean {
  return tombstones.has(id);
}

export function computeRequiredMeasureCount(input: {
  maxNoteBeat: number;
  measureBeats: number;
  maxEventMeasureIndex: number;
  padding?: number;
  minMeasures?: number;
}): number {
  const fromNotes =
    input.maxNoteBeat <= 0
      ? 0
      : Math.ceil(input.maxNoteBeat / input.measureBeats);
  const min = input.minMeasures ?? 8;
  const padding = input.padding ?? 2;
  return Math.max(min, fromNotes, input.maxEventMeasureIndex + 1 + padding);
}
