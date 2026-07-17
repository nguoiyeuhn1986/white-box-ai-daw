/**
 * Phase 3G.1 — Unified canonical notation selection model.
 *
 * Shared by Current Part and Full Score. Ephemeral UI identity only.
 * No score-document persistence, history, DOM, or VexFlow objects.
 */

import type {
  InstrumentId,
  MeasureId,
  NoteId,
  StaffId,
  SystemId,
  VoiceId,
} from "@/types/orchestralScore";
import type { NotationRelationType } from "@/types/notationRelationHit";
import type { ExpressiveMarkType } from "@/types/expressiveMarkHit";
import type { PerformanceMarkType } from "@/types/performanceMarkHit";
import type { RelationRect } from "@/types/notationRelationHit";
import type { FullScoreSelectionRange } from "@/lib/fullScoreInteraction/types";

export type NotationSelectionSurface = "currentPart" | "fullScore";

/** Extends repository relation types with cross-staff beam groups. */
export type CanonicalRelationType = NotationRelationType | "crossStaffBeam";

export type CanonicalNoteSelection = {
  type: "note";
  noteId: NoteId;
  instrumentId: InstrumentId;
  staffId: StaffId;
  measureId: MeasureId;
  systemId: SystemId;
  voiceId?: VoiceId;
};

export type CanonicalChordSelection = {
  type: "chord";
  noteIds: readonly NoteId[];
  instrumentId: InstrumentId;
  staffId: StaffId;
  measureId: MeasureId;
  systemId: SystemId;
};

export type CanonicalRangeSelection = {
  type: "range";
  range: FullScoreSelectionRange;
};

export type CanonicalRelationSelection = {
  type: "relation";
  relationType: CanonicalRelationType;
  relationId: string;
  instrumentId: InstrumentId;
  voiceId?: VoiceId;
};

export type CanonicalExpressiveMarkSelection = {
  type: "expressiveMark";
  markType: ExpressiveMarkType;
  markId: string;
  instrumentId: InstrumentId;
  staffId: StaffId;
};

export type CanonicalPerformanceMarkSelection = {
  type: "performanceMark";
  markType: PerformanceMarkType;
  markId: string;
  instrumentId: InstrumentId;
  staffId: StaffId;
};

export type CanonicalNotationSelection =
  | CanonicalNoteSelection
  | CanonicalChordSelection
  | CanonicalRangeSelection
  | CanonicalRelationSelection
  | CanonicalExpressiveMarkSelection
  | CanonicalPerformanceMarkSelection;

export type CanonicalNotationHitResult = {
  selection: CanonicalNotationSelection;
  surface: NotationSelectionSurface;
  systemId?: SystemId;
  measureId?: MeasureId;
  /** Ephemeral paint fragment — not selection identity. */
  visualFragmentId?: string;
  visualBounds: RelationRect;
  priority: number;
};

/** Known-live canonical IDs used by pruning / revalidation helpers. */
export type CanonicalNotationSelectionUniverse = {
  noteIds?: ReadonlySet<string> | readonly string[];
  relationIds?: ReadonlySet<string> | readonly string[];
  expressiveMarkIds?: ReadonlySet<string> | readonly string[];
  performanceMarkIds?: ReadonlySet<string> | readonly string[];
  instrumentIds?: ReadonlySet<string> | readonly string[];
  staffIds?: ReadonlySet<string> | readonly string[];
  measureIds?: ReadonlySet<string> | readonly string[];
  systemIds?: ReadonlySet<string> | readonly string[];
};
