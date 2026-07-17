/**
 * Phase 3G.8 — Multi-scope mark operation types and normalized selection.
 */

import type { ArticulationKind, DynamicKind, ExpressionTextCategory, ExpressionTextStyle, HairpinKind, MarkPlacement } from "@/types/expressiveMarks";
import type { OttavaKind, OttavaPlacement, TremoloStrokes } from "@/types/performanceMarks";
import type {
  InstrumentId,
  MeasureId,
  NoteId,
  StaffId,
  VoiceId,
} from "@/types/orchestralScore";
import type { Rational } from "@/types/scorePosition";
import type { Tracks } from "@/types/music";
import type { ExpressiveMarkState } from "@/types/expressiveMarks";
import type { PerformanceMarkState } from "@/types/performanceMarks";
import type { NoteRoutingState } from "@/types/noteRouting";
import type { VoiceRoutingState } from "@/lib/notation/voices/types";
import type { NotationVoiceDefinition } from "@/lib/notation/voices/types";
import type { OrchestralScoreDocument } from "@/types/orchestralScore";
import type { EditRevision } from "@/lib/editing/commandBus/ids";
import type { EditingIdFactory } from "@/lib/editing/commandBus/types";
import type { EditTransaction } from "@/lib/editing/commandBus/transaction";
import type { EditCommandDiagnostic } from "@/lib/editing/commandBus/types";

export type MultiScopeStaffAnchor = {
  instrumentId: InstrumentId;
  staffId: StaffId;
  measureId: MeasureId;
  /** Canonical Rational position within the measure — never pixels. */
  position: Rational;
};

export type MultiScopeRangeAnchor = {
  instrumentId: InstrumentId;
  staffId: StaffId;
  start: Omit<MultiScopeStaffAnchor, "instrumentId" | "staffId"> & {
    instrumentId?: InstrumentId;
    staffId?: StaffId;
  };
  end: Omit<MultiScopeStaffAnchor, "instrumentId" | "staffId"> & {
    instrumentId?: InstrumentId;
    staffId?: StaffId;
  };
};

export type MultiScopeNoteTarget = {
  noteId: NoteId;
  instrumentId: InstrumentId;
  staffId: StaffId;
  voiceId?: VoiceId;
  measureId?: MeasureId;
};

export type MultiScopeSelectedMark = {
  family:
    | "articulation"
    | "dynamic"
    | "hairpin"
    | "expressionText"
    | "ottava"
    | "tremolo";
  markId: string;
  instrumentId: InstrumentId;
};

/**
 * Normalized multi-staff / multi-instrument selection for mark batching.
 * Ambiguous relation endpoints are intentionally omitted.
 */
export type NormalizedMultiScopeMarkSelection = {
  noteTargets: readonly MultiScopeNoteTarget[];
  staffAnchors: readonly MultiScopeStaffAnchor[];
  rangeAnchors: readonly MultiScopeRangeAnchor[];
  selectedMarks: readonly MultiScopeSelectedMark[];
  sourceSelectionRevision: number;
};

export type MultiScopeNotationGroupedScope = {
  key: string;
  instrumentId: InstrumentId;
  staffId?: StaffId;
  noteIds: NoteId[];
  staffAnchor?: MultiScopeStaffAnchor;
  rangeAnchor?: MultiScopeRangeAnchor;
};

export type MultiScopeNotationOperation =
  | {
      type: "addArticulation";
      kind: ArticulationKind;
      placement?: MarkPlacement;
    }
  | {
      type: "removeArticulation";
      kind?: ArticulationKind;
    }
  | {
      type: "addDynamic";
      kind: DynamicKind;
      placement?: MarkPlacement;
    }
  | {
      type: "createHairpin";
      kind: HairpinKind;
      placement?: MarkPlacement;
    }
  | {
      type: "addExpressionText";
      text: string;
      category: ExpressionTextCategory;
      placement?: MarkPlacement;
      textStyle?: ExpressionTextStyle;
    }
  | {
      type: "createOttava";
      kind: OttavaKind;
      placement?: OttavaPlacement;
      text?: string;
    }
  | {
      type: "addTremolo";
      strokes: TremoloStrokes;
    }
  | {
      type: "removeMarks";
      family: MultiScopeSelectedMark["family"];
    }
  /** Explicitly unsupported — planner rejects without grouping. */
  | { type: "createTie" }
  | { type: "createSlur" }
  | { type: "createTuplet" }
  | { type: "createArpeggio" }
  | { type: "createGlissando" };

export type MultiScopeNotationPlanState = {
  tracks: Tracks;
  expressiveMarks?: ExpressiveMarkState | null;
  performanceMarks?: PerformanceMarkState | null;
  noteRouting?: NoteRoutingState | null;
  voiceRouting?: VoiceRoutingState | null;
};

export type MultiScopeNotationPlanContext = {
  scoreDocument: Pick<
    OrchestralScoreDocument,
    "instruments" | "staves" | "timeline" | "staffTrackMappings"
  >;
  voiceDefinitionsByInstrument?: Readonly<
    Record<string, readonly NotationVoiceDefinition[]>
  >;
  measureBeats?: number;
  currentRevision: EditRevision;
  idFactory: EditingIdFactory;
  currentSelectionRevision?: number;
  textOrInspectorFocused?: boolean;
  /**
   * When true, beat-only anchors without measureId+position are rejected under
   * mixed meter (explicit semantic alignment required).
   */
  requireExplicitMeasurePosition?: boolean;
};

export type MultiScopeNotationPlanResult = {
  transaction?: EditTransaction;
  groupedScopes: MultiScopeNotationGroupedScope[];
  diagnostics: EditCommandDiagnostic[];
  /** Exact group key that caused rejection, when applicable. */
  rejectedGroupKey?: string;
};

export type PlanMultiScopeNotationMutationInput = {
  state: MultiScopeNotationPlanState;
  normalizedSelection: NormalizedMultiScopeMarkSelection;
  operation: MultiScopeNotationOperation;
  context: MultiScopeNotationPlanContext;
};
