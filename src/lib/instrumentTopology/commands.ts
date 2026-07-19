/**
 * Phase 3H.1 — Versioned topology command contracts (payloads only).
 *
 * No handlers in this segment. Future phases register exact `_V1` types.
 */

import type {
  ClefType,
  InstrumentFamily,
  InstrumentId,
  LayoutProfileId,
  MeasureId,
  StaffId,
  VoiceId,
} from "@/types/orchestralScore";
import type {
  CanonicalInstrumentId,
  InstrumentTopologyRole,
  ScoreFamily,
  StaffType,
} from "./types";
import type {
  DivisiAssignment,
  DivisiMode,
  DivisiNoteDistributionPolicy,
  DivisiStructureId,
  RemoveDivisiContentPolicy,
  ReturnToUnisonContentPolicy,
  ScorePositionAnchor,
  SectionLabelPolicy,
  SectionPlayingMode,
} from "./divisiTypes";
import type { InstrumentChangeEventId } from "./doublingChangeTypes";
import type {
  CueLabelPolicy,
  CueRange,
  CueStemPolicy,
} from "./cueDirectiveTypes";
import type {
  CondensingGroupId,
  CueDirectiveId,
  PartDefinitionId,
  PlayerId,
} from "@/lib/orchestralSemantics/types";
import type {
  PartCuePolicy,
  PartInstrumentChangePolicy,
  PartMultimeasureRestPolicy,
  PartPitchMode,
  PartStaffSelection,
} from "./partDefinitionTypes";
import type {
  CondensingLabelPolicy,
  CondensingPolicy,
} from "./condensingTypes";
import type {
  PercussionMapId,
  PercussionNoteheadKind,
  PercussionSoundDefinition,
  PercussionSoundId,
  PercussionSoundRemovalPolicy,
} from "./percussionMapTypes";
import type {
  InstrumentTranspositionPolicy,
  StaffClefPolicy,
} from "./staffPolicyTypes";

export const TOPOLOGY_COMMAND_VERSION = 1 as const;

export const ADD_INSTRUMENT_V1 = "ADD_INSTRUMENT_V1" as const;
export const REMOVE_INSTRUMENT_V1 = "REMOVE_INSTRUMENT_V1" as const;
export const REORDER_INSTRUMENT_V1 = "REORDER_INSTRUMENT_V1" as const;
export const REORDER_FAMILY_V1 = "REORDER_FAMILY_V1" as const;
export const ADD_AUXILIARY_STAFF_V1 = "ADD_AUXILIARY_STAFF_V1" as const;
export const REMOVE_AUXILIARY_STAFF_V1 = "REMOVE_AUXILIARY_STAFF_V1" as const;
export const CREATE_DIVISI_STRUCTURE_V1 = "CREATE_DIVISI_STRUCTURE_V1" as const;
export const UPDATE_DIVISI_STRUCTURE_V1 = "UPDATE_DIVISI_STRUCTURE_V1" as const;
export const RETURN_TO_UNISON_V1 = "RETURN_TO_UNISON_V1" as const;
export const REMOVE_DIVISI_STRUCTURE_V1 = "REMOVE_DIVISI_STRUCTURE_V1" as const;
export const SET_INSTRUMENT_DOUBLING_V1 = "SET_INSTRUMENT_DOUBLING_V1" as const;
export const ADD_INSTRUMENT_CHANGE_V1 = "ADD_INSTRUMENT_CHANGE_V1" as const;
export const UPDATE_INSTRUMENT_CHANGE_V1 = "UPDATE_INSTRUMENT_CHANGE_V1" as const;
export const REMOVE_INSTRUMENT_CHANGE_V1 =
  "REMOVE_INSTRUMENT_CHANGE_V1" as const;
export const SET_STAFF_CLEF_POLICY_V1 = "SET_STAFF_CLEF_POLICY_V1" as const;
export const SET_STAFF_TYPE_V1 = "SET_STAFF_TYPE_V1" as const;
export const SET_INSTRUMENT_TRANSPOSITION_POLICY_V1 =
  "SET_INSTRUMENT_TRANSPOSITION_POLICY_V1" as const;
export const SET_INSTRUMENT_VISIBILITY_V1 =
  "SET_INSTRUMENT_VISIBILITY_V1" as const;
/** Phase 4.4 — semantics-only section-playing spans (no staff minting). */
export const CREATE_SECTION_MODE_SPAN_V1 =
  "CREATE_SECTION_MODE_SPAN_V1" as const;
export const UPDATE_SECTION_MODE_SPAN_V1 =
  "UPDATE_SECTION_MODE_SPAN_V1" as const;
export const REMOVE_SECTION_MODE_SPAN_V1 =
  "REMOVE_SECTION_MODE_SPAN_V1" as const;
export const SET_DIVISI_ASSIGNMENT_V1 = "SET_DIVISI_ASSIGNMENT_V1" as const;
/** Phase 4.5 — canonical cue source directives (references only). */
export const CREATE_CUE_DIRECTIVE_V1 = "CREATE_CUE_DIRECTIVE_V1" as const;
export const UPDATE_CUE_DIRECTIVE_V1 = "UPDATE_CUE_DIRECTIVE_V1" as const;
export const REMOVE_CUE_DIRECTIVE_V1 = "REMOVE_CUE_DIRECTIVE_V1" as const;
/** Phase 4.6 — canonical part definitions (projections; no copied music). */
export const CREATE_PART_DEFINITION_V1 = "CREATE_PART_DEFINITION_V1" as const;
export const UPDATE_PART_DEFINITION_V1 = "UPDATE_PART_DEFINITION_V1" as const;
export const REMOVE_PART_DEFINITION_V1 = "REMOVE_PART_DEFINITION_V1" as const;
/** Phase 4.7 — condensing group definitions (planning only; no condensed notes). */
export const CREATE_CONDENSING_GROUP_V1 = "CREATE_CONDENSING_GROUP_V1" as const;
export const UPDATE_CONDENSING_GROUP_V1 = "UPDATE_CONDENSING_GROUP_V1" as const;
export const REMOVE_CONDENSING_GROUP_V1 = "REMOVE_CONDENSING_GROUP_V1" as const;
/** Phase 4.8 — pitched / unpitched percussion mapping (notation only; no MIDI). */
export const CREATE_PERCUSSION_MAP_V1 = "CREATE_PERCUSSION_MAP_V1" as const;
export const UPDATE_PERCUSSION_MAP_V1 = "UPDATE_PERCUSSION_MAP_V1" as const;
export const REMOVE_PERCUSSION_MAP_V1 = "REMOVE_PERCUSSION_MAP_V1" as const;
export const SET_PERCUSSION_SOUND_V1 = "SET_PERCUSSION_SOUND_V1" as const;
export const SET_PERCUSSION_NOTEHEAD_V1 = "SET_PERCUSSION_NOTEHEAD_V1" as const;

export const TOPOLOGY_COMMAND_TYPES = Object.freeze([
  ADD_INSTRUMENT_V1,
  REMOVE_INSTRUMENT_V1,
  REORDER_INSTRUMENT_V1,
  REORDER_FAMILY_V1,
  ADD_AUXILIARY_STAFF_V1,
  REMOVE_AUXILIARY_STAFF_V1,
  CREATE_DIVISI_STRUCTURE_V1,
  UPDATE_DIVISI_STRUCTURE_V1,
  RETURN_TO_UNISON_V1,
  REMOVE_DIVISI_STRUCTURE_V1,
  SET_INSTRUMENT_DOUBLING_V1,
  ADD_INSTRUMENT_CHANGE_V1,
  UPDATE_INSTRUMENT_CHANGE_V1,
  REMOVE_INSTRUMENT_CHANGE_V1,
  SET_STAFF_CLEF_POLICY_V1,
  SET_STAFF_TYPE_V1,
  SET_INSTRUMENT_TRANSPOSITION_POLICY_V1,
  SET_INSTRUMENT_VISIBILITY_V1,
  CREATE_SECTION_MODE_SPAN_V1,
  UPDATE_SECTION_MODE_SPAN_V1,
  REMOVE_SECTION_MODE_SPAN_V1,
  SET_DIVISI_ASSIGNMENT_V1,
  CREATE_CUE_DIRECTIVE_V1,
  UPDATE_CUE_DIRECTIVE_V1,
  REMOVE_CUE_DIRECTIVE_V1,
  CREATE_PART_DEFINITION_V1,
  UPDATE_PART_DEFINITION_V1,
  REMOVE_PART_DEFINITION_V1,
  CREATE_CONDENSING_GROUP_V1,
  UPDATE_CONDENSING_GROUP_V1,
  REMOVE_CONDENSING_GROUP_V1,
  CREATE_PERCUSSION_MAP_V1,
  UPDATE_PERCUSSION_MAP_V1,
  REMOVE_PERCUSSION_MAP_V1,
  SET_PERCUSSION_SOUND_V1,
  SET_PERCUSSION_NOTEHEAD_V1,
] as const);

export type TopologyCommandType = (typeof TOPOLOGY_COMMAND_TYPES)[number];

/**
 * Semantic insertion point for ADD_INSTRUMENT_V1 (Phase 3H.2).
 * Prefer family/order semantics over raw numeric indexes.
 */
export type InstrumentInsertionPoint =
  | { beforeInstrumentId: InstrumentId }
  | { afterInstrumentId: InstrumentId }
  | { familyEnd: ScoreFamily }
  | { scoreEnd: true };

export type AddInstrumentPayloadV1 = {
  registryInstrumentId: CanonicalInstrumentId;
  insertionPoint: InstrumentInsertionPoint;
  /** Optional display-name override; duplicates otherwise get deterministic names. */
  displayName?: string;
  shortName?: string;
  scoreFamily?: ScoreFamily;
  topologyRole?: InstrumentTopologyRole;
  /**
   * Explicit project visibility. Organ/Celesta follow this request rather than
   * registry defaultVisible alone.
   */
  visible: boolean;
};

export type InstrumentRemovalContentPolicy = "requireEmpty" | "deleteContents";
export type InstrumentRemovalRoutingPolicy =
  | "rejectUnsafe"
  | "deleteOwnedRouting";

export type RemoveInstrumentPayloadV1 = {
  instrumentId: InstrumentId;
  contentPolicy: InstrumentRemovalContentPolicy;
  routingPolicy: InstrumentRemovalRoutingPolicy;
};

export type ReorderInstrumentDestination =
  | { beforeInstrumentId: InstrumentId }
  | { afterInstrumentId: InstrumentId }
  | { familyStart: ScoreFamily }
  | { familyEnd: ScoreFamily };

export type InstrumentReorderFamilyPolicy =
  | "preserveFamily"
  | "allowFamilyMove";

export type ReorderInstrumentPayloadV1 = {
  instrumentId: InstrumentId;
  destination: ReorderInstrumentDestination;
  familyPolicy: InstrumentReorderFamilyPolicy;
};

/**
 * Family block reorder destination (Phase 3H.3).
 * Exactly one of beforeFamilyId / afterFamilyId is required.
 */
export type ReorderFamilyPayloadV1 = {
  familyId: ScoreFamily;
} & (
  | { beforeFamilyId: ScoreFamily; afterFamilyId?: never }
  | { afterFamilyId: ScoreFamily; beforeFamilyId?: never }
);

export type AuxiliaryStaffRoleV1 = "auxiliary" | "ossia" | "percussion";

export type AddAuxiliaryStaffPayloadV1 = {
  instrumentId: InstrumentId;
  role: AuxiliaryStaffRoleV1;
  /** Insertion ordinal (staffIndex) within the instrument. */
  ordinal: number;
  staffType: StaffType;
  /** Clef policy applied as StaffDefinition.defaultClef. */
  clefPolicy: ClefType;
  visible: boolean;
};

export type AuxiliaryStaffRemovalContentPolicy =
  | "requireEmpty"
  | "deleteContents"
  | "moveToStaff";

export type RemoveAuxiliaryStaffPayloadV1 = {
  staffId: StaffId;
  contentPolicy: AuxiliaryStaffRemovalContentPolicy;
  /** Required when contentPolicy is moveToStaff. */
  destinationStaffId?: StaffId;
};

export type CreateDivisiStructurePayloadV1 = {
  instrumentId: InstrumentId;
  sourceStaffId: StaffId;
  start: ScorePositionAnchor;
  /** Omit for open-ended divisi. */
  end?: ScorePositionAnchor;
  mode: Exclude<DivisiMode, "unis" | "unison">;
  /** Required when mode is "divisi"; inferred for a2 / a3 / soloTutti. */
  divisiCount?: number;
  /** Semantic labels; defaults derived from mode when omitted. */
  labels?: string[];
  noteDistribution: DivisiNoteDistributionPolicy;
};

export type UpdateDivisiStructurePayloadV1 = {
  divisiStructureId: DivisiStructureId;
  /** Set end; pass null to clear (re-open). */
  end?: ScorePositionAnchor | null;
  labels?: string[];
  /** Mode changes that alter division staff count are rejected. */
  mode?: DivisiMode;
};

export type ReturnToUnisonPayloadV1 = {
  divisiStructureId: DivisiStructureId;
  end: ScorePositionAnchor;
  contentPolicy: ReturnToUnisonContentPolicy;
};

export type RemoveDivisiStructurePayloadV1 = {
  divisiStructureId: DivisiStructureId;
  contentPolicy: RemoveDivisiContentPolicy;
};

/**
 * Phase 4.4 — Create a semantics-only section-mode span.
 * References existing staffIds only; never mints staves or moves notes.
 */
export type CreateSectionModeSpanPayloadV1 = {
  instrumentId: InstrumentId;
  /** Existing staves owned by the instrument (at least one). */
  staffIds: StaffId[];
  start: ScorePositionAnchor;
  end?: ScorePositionAnchor;
  mode: SectionPlayingMode;
  assignment?: DivisiAssignment;
  labelPolicy?: SectionLabelPolicy;
  labels?: string[];
};

export type UpdateSectionModeSpanPayloadV1 = {
  sectionModeSpanId: DivisiStructureId;
  end?: ScorePositionAnchor | null;
  mode?: SectionPlayingMode;
  staffIds?: StaffId[];
  labelPolicy?: SectionLabelPolicy | null;
  labels?: string[];
  assignment?: DivisiAssignment | null;
};

export type RemoveSectionModeSpanPayloadV1 = {
  sectionModeSpanId: DivisiStructureId;
};

export type SetDivisiAssignmentPayloadV1 = {
  sectionModeSpanId: DivisiStructureId;
  /** Pass null to clear assignment lanes. */
  assignment: DivisiAssignment | null;
};

export type CreateCueDirectivePayloadV1 = {
  destinationPartId?: PartDefinitionId;
  destinationInstrumentId: InstrumentId;
  destinationStaffId: StaffId;
  destinationRange: CueRange;
  source: {
    instrumentId: InstrumentId;
    staffId?: StaffId;
    voiceId?: VoiceId;
    sourceRange: CueRange;
  };
  display: {
    labelPolicy: CueLabelPolicy;
    customLabel?: string;
    stemPolicy?: CueStemPolicy;
    transposeToDestinationWrittenPitch?: boolean;
  };
  sourceDeletionPolicy?: "invalidate" | "remove";
};

export type UpdateCueDirectivePayloadV1 = {
  cueDirectiveId: CueDirectiveId;
  destinationPartId?: PartDefinitionId | null;
  destinationStaffId?: StaffId;
  destinationRange?: CueRange;
  source?: {
    instrumentId?: InstrumentId;
    staffId?: StaffId | null;
    voiceId?: VoiceId | null;
    sourceRange?: CueRange;
  };
  display?: {
    labelPolicy?: CueLabelPolicy;
    customLabel?: string | null;
    stemPolicy?: CueStemPolicy;
    transposeToDestinationWrittenPitch?: boolean;
  };
};

export type RemoveCueDirectivePayloadV1 = {
  cueDirectiveId: CueDirectiveId;
};

export type CreatePartDefinitionPayloadV1 = {
  /** Optional stable id; defaults to `part:${primaryInstrumentId}`. */
  id?: PartDefinitionId;
  name: string;
  shortName?: string;
  playerId?: PlayerId;
  instrumentIds: InstrumentId[];
  staffSelection?: PartStaffSelection;
  pitchMode?: PartPitchMode;
  layoutProfileId?: LayoutProfileId;
  cuePolicy?: PartCuePolicy;
  multimeasureRestPolicy?: PartMultimeasureRestPolicy;
  instrumentChangePolicy?: PartInstrumentChangePolicy;
  ordering?: number;
};

export type UpdatePartDefinitionPayloadV1 = {
  partDefinitionId: PartDefinitionId;
  name?: string;
  /** Pass null to clear. */
  shortName?: string | null;
  playerId?: PlayerId | null;
  instrumentIds?: InstrumentId[];
  staffSelection?: PartStaffSelection;
  pitchMode?: PartPitchMode;
  layoutProfileId?: LayoutProfileId;
  cuePolicy?: Partial<PartCuePolicy>;
  multimeasureRestPolicy?: Partial<PartMultimeasureRestPolicy>;
  instrumentChangePolicy?: Partial<PartInstrumentChangePolicy>;
  ordering?: number;
};

export type RemovePartDefinitionPayloadV1 = {
  partDefinitionId: PartDefinitionId;
};

export type CreateCondensingGroupPayloadV1 = {
  id?: CondensingGroupId;
  instrumentIds: InstrumentId[];
  family: InstrumentFamily;
  policy?: CondensingPolicy;
  labelPolicy?: CondensingLabelPolicy;
};

export type UpdateCondensingGroupPayloadV1 = {
  condensingGroupId: CondensingGroupId;
  instrumentIds?: InstrumentId[];
  family?: InstrumentFamily;
  policy?: CondensingPolicy;
  labelPolicy?: CondensingLabelPolicy;
};

export type RemoveCondensingGroupPayloadV1 = {
  condensingGroupId: CondensingGroupId;
};

export type CreatePercussionMapPayloadV1 = {
  /** Optional stable id; defaults from idFactory / instrument. */
  id?: PercussionMapId;
  instrumentId: InstrumentId;
  staffLineCount: number;
  sounds: PercussionSoundDefinition[];
};

export type UpdatePercussionMapPayloadV1 = {
  percussionMapId: PercussionMapId;
  staffLineCount?: number;
  sounds?: PercussionSoundDefinition[];
  /** Defaults to clearReferences when sounds are removed. */
  soundRemovalPolicy?: PercussionSoundRemovalPolicy;
};

export type RemovePercussionMapPayloadV1 = {
  percussionMapId: PercussionMapId;
  /** Defaults to clearReferences. */
  soundRemovalPolicy?: PercussionSoundRemovalPolicy;
};

export type SetPercussionSoundPayloadV1 = {
  noteIds: string[];
  percussionSoundId: PercussionSoundId;
  /** Prefer map id; else resolve map from instrumentId. */
  percussionMapId?: PercussionMapId;
  instrumentId?: InstrumentId;
};

export type SetPercussionNoteheadPayloadV1 = {
  noteIds: string[];
  /** Pass null to clear note-level override (fall back to map sound). */
  notehead: PercussionNoteheadKind | null;
};

export type SetInstrumentDoublingPayloadV1 = {
  instrumentId: InstrumentId;
  /**
   * Full available set including primary. Empty clears the doubling definition.
   */
  availableRegistryInstrumentIds: readonly CanonicalInstrumentId[];
  /** Defaults to the project instrument templateKey when omitted. */
  primaryRegistryInstrumentId?: CanonicalInstrumentId;
};

export type AddInstrumentChangePayloadV1 = {
  instrumentId: InstrumentId;
  measureId: MeasureId;
  position: { numerator: number; denominator: number };
  toRegistryInstrumentId: CanonicalInstrumentId;
  /**
   * Optional explicit from; when omitted, inferred from prior continuous sequence.
   */
  fromRegistryInstrumentId?: CanonicalInstrumentId;
  displayText?: string;
  /** Phase 4.3 — optional label / cautionary / system-start policy. */
  displayPolicy?: {
    label?: string;
    showAtSystemStart?: boolean;
    cautionary?: boolean;
  };
};

export type UpdateInstrumentChangePayloadV1 = {
  instrumentChangeId: InstrumentChangeEventId;
  measureId?: MeasureId;
  position?: { numerator: number; denominator: number };
  toRegistryInstrumentId?: CanonicalInstrumentId;
  /** Pass null to clear displayText. */
  displayText?: string | null;
  /** Pass null to clear displayPolicy. */
  displayPolicy?: {
    label?: string;
    showAtSystemStart?: boolean;
    cautionary?: boolean;
  } | null;
};

export type RemoveInstrumentChangePayloadV1 = {
  instrumentChangeId: InstrumentChangeEventId;
};

export type SetStaffClefPolicyPayloadV1 = {
  staffId: StaffId;
  policy: StaffClefPolicy;
};

export type SetStaffTypePayloadV1 = {
  staffId: StaffId;
  staffType: StaffType;
};

export type SetInstrumentTranspositionPolicyPayloadV1 = {
  instrumentId: InstrumentId;
  /** Null clears the policy (registry / concert default). */
  policy: InstrumentTranspositionPolicy | null;
};

export type SetInstrumentVisibilityPayloadV1 = {
  instrumentId: InstrumentId;
  visible: boolean;
};

export type TopologyCommandPayloadV1 =
  | AddInstrumentPayloadV1
  | RemoveInstrumentPayloadV1
  | ReorderInstrumentPayloadV1
  | ReorderFamilyPayloadV1
  | AddAuxiliaryStaffPayloadV1
  | RemoveAuxiliaryStaffPayloadV1
  | CreateDivisiStructurePayloadV1
  | UpdateDivisiStructurePayloadV1
  | ReturnToUnisonPayloadV1
  | RemoveDivisiStructurePayloadV1
  | CreateSectionModeSpanPayloadV1
  | UpdateSectionModeSpanPayloadV1
  | RemoveSectionModeSpanPayloadV1
  | SetDivisiAssignmentPayloadV1
  | CreateCueDirectivePayloadV1
  | UpdateCueDirectivePayloadV1
  | RemoveCueDirectivePayloadV1
  | CreatePartDefinitionPayloadV1
  | UpdatePartDefinitionPayloadV1
  | RemovePartDefinitionPayloadV1
  | CreateCondensingGroupPayloadV1
  | UpdateCondensingGroupPayloadV1
  | RemoveCondensingGroupPayloadV1
  | CreatePercussionMapPayloadV1
  | UpdatePercussionMapPayloadV1
  | RemovePercussionMapPayloadV1
  | SetPercussionSoundPayloadV1
  | SetPercussionNoteheadPayloadV1
  | SetInstrumentDoublingPayloadV1
  | AddInstrumentChangePayloadV1
  | UpdateInstrumentChangePayloadV1
  | RemoveInstrumentChangePayloadV1
  | SetStaffClefPolicyPayloadV1
  | SetStaffTypePayloadV1
  | SetInstrumentTranspositionPolicyPayloadV1
  | SetInstrumentVisibilityPayloadV1;

/** Serializable command envelope shape (contracts only). */
export type TopologyCommandContractV1<
  TType extends TopologyCommandType = TopologyCommandType,
  TPayload extends TopologyCommandPayloadV1 = TopologyCommandPayloadV1,
> = {
  type: TType;
  version: typeof TOPOLOGY_COMMAND_VERSION;
  payload: TPayload;
};
