/**
 * Phase 2F.6G — Performance mark hit-test / selection model.
 * Geometry is session-only — never persisted on canonical marks.
 */

import type { InstrumentId, MeasureId, StaffId } from "@/types/orchestralScore";
import type { RelationRect } from "@/types/notationRelationHit";
import {
  expandRelationRect,
  pointInRelationRect,
  unionRelationRects,
} from "@/types/notationRelationHit";

export type PerformanceMarkType =
  | "pedal"
  | "ottava"
  | "tremolo"
  | "arpeggio"
  | "glissando";

export type PerformanceMarkHitResult = {
  markType: PerformanceMarkType;
  markId: string;
  instrumentId: InstrumentId;
  staffId: StaffId;
  systemId?: string;
  measureId?: MeasureId | string;
  visualBounds: RelationRect;
};

/** Active Current Part performance-mark selection (never mutates notes). */
export type SelectedPerformanceMark = {
  markType: PerformanceMarkType;
  markId: string;
  instrumentId: InstrumentId;
  staffId: StaffId;
};

export {
  pointInRelationRect as pointInPerformanceMarkRect,
  expandRelationRect as expandPerformanceMarkRect,
  unionRelationRects as unionPerformanceMarkRects,
};

export type { RelationRect as PerformanceMarkRect };
