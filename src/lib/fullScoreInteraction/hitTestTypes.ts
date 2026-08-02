/**
 * Phase 3B.2 — Full Score hit-test geometry types.
 *
 * Plain serializable records only. No DOM / VexFlow / React objects.
 */

import type {
  InstrumentId,
  MeasureId,
  NoteId,
  StaffId,
  SystemId,
  VoiceId,
} from "@/types/orchestralScore";
import type { Rational } from "@/types/scorePosition";

/** Axis-aligned bounds in system-local layout coordinates (pre-CSS-zoom). */
export type Rect = {
  x: number;
  y: number;
  width: number;
  height: number;
};

export type FullScoreHitEntityType =
  | "note"
  | "rest"
  | "chord"
  | "staff"
  | "measure"
  | "system";

export type FullScoreHitBox = {
  entityType: FullScoreHitEntityType;
  entityId: string;
  eventId?: string;
  noteIds?: readonly NoteId[];
  instrumentId?: InstrumentId;
  staffId?: StaffId;
  voiceId?: VoiceId;
  measureId?: MeasureId;
  systemId: SystemId;
  position?: Rational;
  bounds: Rect;
  /** Higher wins. note/chord > staff > measure > system. */
  priority: number;
};

export type FullScoreSystemHitIndex = {
  systemId: SystemId;
  /** Fingerprint of layout + zoom + view mode. Stale indexes are rejected. */
  layoutRevision: string;
  boxes: readonly FullScoreHitBox[];
};

export type FullScoreViewMode = "page" | "continuous";

export type FullScoreLayoutRevisionInput = {
  systemId: string;
  contentHash?: string;
  layoutHash?: string;
  width: number;
  zoom: number;
  viewMode: FullScoreViewMode;
};

/**
 * Renderer-owned geometry callback payload (no VexFlow instances).
 * Collected after paint; never stored in engraving cache artifacts.
 */
export type FullScorePaintGeometryRecord = {
  entityType: FullScoreHitEntityType;
  entityId: string;
  eventId?: string;
  noteIds?: readonly NoteId[];
  instrumentId?: InstrumentId;
  staffId?: StaffId;
  voiceId?: VoiceId;
  measureId?: MeasureId;
  systemId: SystemId;
  position?: Rational;
  bounds: Rect;
};

export type FullScoreHitTestResult = {
  box: FullScoreHitBox;
  /** All containing boxes ordered by hit priority (winner first). */
  candidates: readonly FullScoreHitBox[];
};

export type FullScoreMountedHitIndexes = {
  viewMode: FullScoreViewMode;
  zoom: number;
  bySystemId: Readonly<Record<string, FullScoreSystemHitIndex>>;
};

export type FullScoreHitIndexMetrics = {
  mountedHitBoxes: number;
  lastHitTestDurationMs: number;
  staleIndexReplacementCount: number;
};
