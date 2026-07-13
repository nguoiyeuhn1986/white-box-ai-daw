/**
 * Phase 2F.5F — Expressive mark hit-test / selection model.
 * Geometry is session-only — never persisted on canonical marks.
 */

import type { InstrumentId, MeasureId, StaffId } from "@/types/orchestralScore";
import type { RelationRect } from "@/types/notationRelationHit";
import {
  expandRelationRect,
  pointInRelationRect,
  unionRelationRects,
} from "@/types/notationRelationHit";

export type ExpressiveMarkType =
  | "articulation"
  | "dynamic"
  | "hairpin"
  | "expressionText";

export type ExpressiveMarkHitResult = {
  markType: ExpressiveMarkType;
  markId: string;
  instrumentId: InstrumentId;
  staffId: StaffId;
  systemId?: string;
  measureId?: MeasureId | string;
  visualBounds: RelationRect;
};

/** Active Current Part expressive-mark selection (never mutates notes). */
export type SelectedExpressiveMark = {
  markType: ExpressiveMarkType;
  markId: string;
  instrumentId: InstrumentId;
  staffId: StaffId;
};

export {
  pointInRelationRect as pointInExpressiveMarkRect,
  expandRelationRect as expandExpressiveMarkRect,
  unionRelationRects as unionExpressiveMarkRects,
};

export type { RelationRect as ExpressiveMarkRect };
