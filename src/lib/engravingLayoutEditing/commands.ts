/**
 * Phase 3J.1 — Versioned engraving-directive command contracts (payloads only).
 *
 * Behavior for breaks/spacing/packing lands in later 3J segments.
 */

import type {
  EngravingDirectiveId,
  InstrumentId,
  LayoutProfileId,
  MeasureId,
  PageTemplateId,
  StaffId,
} from "@/types/orchestralScore";
import type {
  EngravingUnit,
  HideEmptyStavesPolicy,
  HorizontalSpacingPolicy,
  KeepMeasuresTogetherStrength,
  LayoutProfileKind,
  LayoutProfileTarget,
  MeasureBoundaryAnchor,
  MeasureWidthPolicy,
  MultimeasureRestPolicy,
  MultimeasureRestRangeOverrideKind,
  PageMargins,
  PageOrientation,
  PageSize,
  HeaderFooterSlot,
  FirstPageLayoutPolicy,
  SpacingCollisionPolicy,
  SpacingOverrideMode,
  StaffGroupBarlinePolicy,
  StaffGroupConnectorKind,
  StaffVisibilityMode,
  StaffVisibilityRange,
  SystemSpacingPolicy,
  VerticalSpacingTarget,
  BarlineConnectionMode,
} from "./types";

export const ENGRAVING_COMMAND_VERSION = 1 as const;

export const ADD_SYSTEM_BREAK_V1 = "ADD_SYSTEM_BREAK_V1" as const;
export const REMOVE_SYSTEM_BREAK_V1 = "REMOVE_SYSTEM_BREAK_V1" as const;
export const ADD_PAGE_BREAK_V1 = "ADD_PAGE_BREAK_V1" as const;
export const REMOVE_PAGE_BREAK_V1 = "REMOVE_PAGE_BREAK_V1" as const;
export const SET_KEEP_MEASURES_TOGETHER_V1 =
  "SET_KEEP_MEASURES_TOGETHER_V1" as const;
export const REMOVE_KEEP_MEASURES_TOGETHER_V1 =
  "REMOVE_KEEP_MEASURES_TOGETHER_V1" as const;
export const SET_STAFF_VISIBILITY_OVERRIDE_V1 =
  "SET_STAFF_VISIBILITY_OVERRIDE_V1" as const;
export const REMOVE_STAFF_VISIBILITY_OVERRIDE_V1 =
  "REMOVE_STAFF_VISIBILITY_OVERRIDE_V1" as const;
export const SET_HIDE_EMPTY_STAVES_POLICY_V1 =
  "SET_HIDE_EMPTY_STAVES_POLICY_V1" as const;
export const SET_INSTRUMENT_VISIBILITY_LAYOUT_OVERRIDE_V1 =
  "SET_INSTRUMENT_VISIBILITY_LAYOUT_OVERRIDE_V1" as const;
export const REMOVE_INSTRUMENT_VISIBILITY_LAYOUT_OVERRIDE_V1 =
  "REMOVE_INSTRUMENT_VISIBILITY_LAYOUT_OVERRIDE_V1" as const;
export const SET_VERTICAL_SPACING_OVERRIDE_V1 =
  "SET_VERTICAL_SPACING_OVERRIDE_V1" as const;
export const REMOVE_VERTICAL_SPACING_OVERRIDE_V1 =
  "REMOVE_VERTICAL_SPACING_OVERRIDE_V1" as const;
export const SET_SYSTEM_SPACING_POLICY_V1 =
  "SET_SYSTEM_SPACING_POLICY_V1" as const;
export const SET_FAMILY_SPACING_OVERRIDE_V1 =
  "SET_FAMILY_SPACING_OVERRIDE_V1" as const;
export const SET_MEASURE_WIDTH_OVERRIDE_V1 =
  "SET_MEASURE_WIDTH_OVERRIDE_V1" as const;
export const REMOVE_MEASURE_WIDTH_OVERRIDE_V1 =
  "REMOVE_MEASURE_WIDTH_OVERRIDE_V1" as const;
export const SET_HORIZONTAL_SPACING_POLICY_V1 =
  "SET_HORIZONTAL_SPACING_POLICY_V1" as const;
export const SET_MEASURE_RANGE_SPACING_OVERRIDE_V1 =
  "SET_MEASURE_RANGE_SPACING_OVERRIDE_V1" as const;
export const SET_STAFF_GROUP_OVERRIDE_V1 =
  "SET_STAFF_GROUP_OVERRIDE_V1" as const;
export const UPDATE_STAFF_GROUP_OVERRIDE_V1 =
  "UPDATE_STAFF_GROUP_OVERRIDE_V1" as const;
export const REMOVE_STAFF_GROUP_OVERRIDE_V1 =
  "REMOVE_STAFF_GROUP_OVERRIDE_V1" as const;
export const SET_BARLINE_OVERRIDE_V1 = "SET_BARLINE_OVERRIDE_V1" as const;
export const REMOVE_BARLINE_OVERRIDE_V1 =
  "REMOVE_BARLINE_OVERRIDE_V1" as const;
export const SET_MULTIMEASURE_REST_POLICY_V1 =
  "SET_MULTIMEASURE_REST_POLICY_V1" as const;
export const SET_MULTIMEASURE_REST_RANGE_OVERRIDE_V1 =
  "SET_MULTIMEASURE_REST_RANGE_OVERRIDE_V1" as const;
export const REMOVE_MULTIMEASURE_REST_RANGE_OVERRIDE_V1 =
  "REMOVE_MULTIMEASURE_REST_RANGE_OVERRIDE_V1" as const;
export const SET_PART_LAYOUT_DIRECTIVE_V1 =
  "SET_PART_LAYOUT_DIRECTIVE_V1" as const;
export const REMOVE_PART_LAYOUT_DIRECTIVE_V1 =
  "REMOVE_PART_LAYOUT_DIRECTIVE_V1" as const;
export const SET_PAGE_TEMPLATE_V1 = "SET_PAGE_TEMPLATE_V1" as const;
export const SET_PAGE_SIZE_V1 = "SET_PAGE_SIZE_V1" as const;
export const SET_PAGE_ORIENTATION_V1 = "SET_PAGE_ORIENTATION_V1" as const;
export const SET_PAGE_MARGINS_V1 = "SET_PAGE_MARGINS_V1" as const;
export const SET_HEADER_FOOTER_TEMPLATE_V1 =
  "SET_HEADER_FOOTER_TEMPLATE_V1" as const;
export const REMOVE_HEADER_FOOTER_TEMPLATE_V1 =
  "REMOVE_HEADER_FOOTER_TEMPLATE_V1" as const;
export const ASSIGN_PAGE_TEMPLATE_TO_PROFILE_V1 =
  "ASSIGN_PAGE_TEMPLATE_TO_PROFILE_V1" as const;

export const ENGRAVING_COMMAND_TYPES = Object.freeze([
  ADD_SYSTEM_BREAK_V1,
  REMOVE_SYSTEM_BREAK_V1,
  ADD_PAGE_BREAK_V1,
  REMOVE_PAGE_BREAK_V1,
  SET_KEEP_MEASURES_TOGETHER_V1,
  REMOVE_KEEP_MEASURES_TOGETHER_V1,
  SET_STAFF_VISIBILITY_OVERRIDE_V1,
  REMOVE_STAFF_VISIBILITY_OVERRIDE_V1,
  SET_HIDE_EMPTY_STAVES_POLICY_V1,
  SET_INSTRUMENT_VISIBILITY_LAYOUT_OVERRIDE_V1,
  REMOVE_INSTRUMENT_VISIBILITY_LAYOUT_OVERRIDE_V1,
  SET_VERTICAL_SPACING_OVERRIDE_V1,
  REMOVE_VERTICAL_SPACING_OVERRIDE_V1,
  SET_SYSTEM_SPACING_POLICY_V1,
  SET_FAMILY_SPACING_OVERRIDE_V1,
  SET_MEASURE_WIDTH_OVERRIDE_V1,
  REMOVE_MEASURE_WIDTH_OVERRIDE_V1,
  SET_HORIZONTAL_SPACING_POLICY_V1,
  SET_MEASURE_RANGE_SPACING_OVERRIDE_V1,
  SET_STAFF_GROUP_OVERRIDE_V1,
  UPDATE_STAFF_GROUP_OVERRIDE_V1,
  REMOVE_STAFF_GROUP_OVERRIDE_V1,
  SET_BARLINE_OVERRIDE_V1,
  REMOVE_BARLINE_OVERRIDE_V1,
  SET_MULTIMEASURE_REST_POLICY_V1,
  SET_MULTIMEASURE_REST_RANGE_OVERRIDE_V1,
  REMOVE_MULTIMEASURE_REST_RANGE_OVERRIDE_V1,
  SET_PART_LAYOUT_DIRECTIVE_V1,
  REMOVE_PART_LAYOUT_DIRECTIVE_V1,
  SET_PAGE_TEMPLATE_V1,
  SET_PAGE_SIZE_V1,
  SET_PAGE_ORIENTATION_V1,
  SET_PAGE_MARGINS_V1,
  SET_HEADER_FOOTER_TEMPLATE_V1,
  REMOVE_HEADER_FOOTER_TEMPLATE_V1,
  ASSIGN_PAGE_TEMPLATE_TO_PROFILE_V1,
] as const);

export type EngravingCommandType = (typeof ENGRAVING_COMMAND_TYPES)[number];

export type EngravingDirectiveRefPayloadV1 = {
  layoutProfileId: LayoutProfileId;
  directiveId?: EngravingDirectiveId;
};

export type AddSystemBreakPayloadV1 = EngravingDirectiveRefPayloadV1 & {
  measureId: MeasureId;
  edge?: MeasureBoundaryAnchor["edge"];
  enabled?: boolean;
};

export type RemoveSystemBreakPayloadV1 = {
  layoutProfileId: LayoutProfileId;
  directiveId: EngravingDirectiveId;
};

export type AddPageBreakPayloadV1 = EngravingDirectiveRefPayloadV1 & {
  measureId: MeasureId;
  edge?: MeasureBoundaryAnchor["edge"];
  enabled?: boolean;
};

export type RemovePageBreakPayloadV1 = {
  layoutProfileId: LayoutProfileId;
  directiveId: EngravingDirectiveId;
};

export type SetKeepMeasuresTogetherPayloadV1 = EngravingDirectiveRefPayloadV1 & {
  startMeasureId: MeasureId;
  endMeasureId: MeasureId;
  strength?: KeepMeasuresTogetherStrength;
  enabled?: boolean;
};

export type RemoveKeepMeasuresTogetherPayloadV1 = {
  layoutProfileId: LayoutProfileId;
  directiveId: EngravingDirectiveId;
};

export type SetStaffVisibilityOverridePayloadV1 =
  EngravingDirectiveRefPayloadV1 & {
    staffId: StaffId;
    instrumentId: InstrumentId;
    range: StaffVisibilityRange;
    visibility: StaffVisibilityMode;
    /** When forceHide on populated staff: require "allowHidePopulated" or reject. */
    populatedHidePolicy?: "reject" | "allowHidePopulated";
    enabled?: boolean;
  };

export type RemoveStaffVisibilityOverridePayloadV1 = {
  layoutProfileId: LayoutProfileId;
  directiveId: EngravingDirectiveId;
};

export type SetHideEmptyStavesPolicyPayloadV1 =
  EngravingDirectiveRefPayloadV1 & {
    policy: HideEmptyStavesPolicy;
    enabled?: boolean;
  };

export type SetInstrumentVisibilityLayoutOverridePayloadV1 =
  EngravingDirectiveRefPayloadV1 & {
    instrumentId: InstrumentId;
    visibility: StaffVisibilityMode;
    range?: StaffVisibilityRange;
    populatedHidePolicy?: "reject" | "allowHidePopulated";
    enabled?: boolean;
  };

export type RemoveInstrumentVisibilityLayoutOverridePayloadV1 = {
  layoutProfileId: LayoutProfileId;
  directiveId: EngravingDirectiveId;
};

export type SetVerticalSpacingOverridePayloadV1 =
  EngravingDirectiveRefPayloadV1 & {
    target: VerticalSpacingTarget;
    spacing: EngravingUnit;
    mode?: SpacingOverrideMode;
    collisionPolicy?: SpacingCollisionPolicy;
    enabled?: boolean;
  };

export type RemoveVerticalSpacingOverridePayloadV1 = {
  layoutProfileId: LayoutProfileId;
  directiveId: EngravingDirectiveId;
};

export type SetSystemSpacingPolicyPayloadV1 =
  EngravingDirectiveRefPayloadV1 & {
    policy: SystemSpacingPolicy;
    enabled?: boolean;
  };

export type SetFamilySpacingOverridePayloadV1 =
  EngravingDirectiveRefPayloadV1 & {
    familyId: string;
    spacing: EngravingUnit;
    mode?: SpacingOverrideMode;
    collisionPolicy?: SpacingCollisionPolicy;
    enabled?: boolean;
  };

export type SetMeasureWidthOverridePayloadV1 =
  EngravingDirectiveRefPayloadV1 & {
    measureId: MeasureId;
    policy: MeasureWidthPolicy;
    enabled?: boolean;
  };

export type RemoveMeasureWidthOverridePayloadV1 = {
  layoutProfileId: LayoutProfileId;
  directiveId: EngravingDirectiveId;
};

export type SetHorizontalSpacingPolicyPayloadV1 =
  EngravingDirectiveRefPayloadV1 & {
    policy: HorizontalSpacingPolicy;
    enabled?: boolean;
  };

export type SetMeasureRangeSpacingOverridePayloadV1 =
  EngravingDirectiveRefPayloadV1 & {
    startMeasureId: MeasureId;
    endMeasureId: MeasureId;
    policy: MeasureWidthPolicy;
    enabled?: boolean;
  };

export type SetStaffGroupOverridePayloadV1 =
  EngravingDirectiveRefPayloadV1 & {
    memberStaffIds: StaffId[];
    connector: StaffGroupConnectorKind;
    label?: string;
    shortLabel?: string;
    barlinePolicy?: StaffGroupBarlinePolicy;
    enabled?: boolean;
  };

export type UpdateStaffGroupOverridePayloadV1 = {
  layoutProfileId: LayoutProfileId;
  directiveId: EngravingDirectiveId;
  memberStaffIds?: StaffId[];
  connector?: StaffGroupConnectorKind;
  label?: string | null;
  shortLabel?: string | null;
  barlinePolicy?: StaffGroupBarlinePolicy;
  enabled?: boolean;
};

export type RemoveStaffGroupOverridePayloadV1 = {
  layoutProfileId: LayoutProfileId;
  directiveId: EngravingDirectiveId;
};

export type SetBarlineOverridePayloadV1 = EngravingDirectiveRefPayloadV1 & {
  mode: BarlineConnectionMode;
  staffIds?: StaffId[];
  groupDirectiveId?: EngravingDirectiveId;
  range?:
    | { type: "entireScore" }
    | {
        type: "measureRange";
        startMeasureId: MeasureId;
        endMeasureId: MeasureId;
      };
  enabled?: boolean;
};

export type RemoveBarlineOverridePayloadV1 = {
  layoutProfileId: LayoutProfileId;
  directiveId: EngravingDirectiveId;
};

export type SetMultimeasureRestPolicyPayloadV1 =
  EngravingDirectiveRefPayloadV1 & {
    policy: MultimeasureRestPolicy;
    enabled?: boolean;
  };

export type SetMultimeasureRestRangeOverridePayloadV1 =
  EngravingDirectiveRefPayloadV1 & {
    startMeasureId: MeasureId;
    endMeasureId: MeasureId;
    kind: MultimeasureRestRangeOverrideKind;
    displayedCount?: number;
    enabled?: boolean;
  };

export type RemoveMultimeasureRestRangeOverridePayloadV1 = {
  layoutProfileId: LayoutProfileId;
  directiveId: EngravingDirectiveId;
};

export type SetPartLayoutDirectivePayloadV1 =
  EngravingDirectiveRefPayloadV1 & {
    projectInstrumentId: InstrumentId;
    enableMultimeasureRests?: boolean;
    allowPartOnlySystemBreaks?: boolean;
    allowPartOnlyStaffVisibility?: boolean;
    allowPartOnlySpacing?: boolean;
    allowPartOnlyMeasureWidth?: boolean;
    reserveCueSpace?: boolean;
    enabled?: boolean;
  };

export type RemovePartLayoutDirectivePayloadV1 = {
  layoutProfileId: LayoutProfileId;
  directiveId: EngravingDirectiveId;
};

export type SetPageTemplatePayloadV1 = {
  pageTemplateId?: PageTemplateId;
  name: string;
  pageSize: PageSize;
  orientation: PageOrientation;
  margins: PageMargins;
  mirrorMargins?: boolean;
  firstPagePolicy?: FirstPageLayoutPolicy;
  unknownTokenPolicy?: "reject" | "placeholder";
  enabled?: boolean;
};

export type SetPageSizePayloadV1 = {
  pageTemplateId: PageTemplateId;
  pageSize: PageSize;
};

export type SetPageOrientationPayloadV1 = {
  pageTemplateId: PageTemplateId;
  orientation: PageOrientation;
};

export type SetPageMarginsPayloadV1 = {
  pageTemplateId: PageTemplateId;
  margins: PageMargins;
  mirrorMargins?: boolean;
  firstPageMargins?: PageMargins;
};

export type SetHeaderFooterTemplatePayloadV1 = {
  pageTemplateId: PageTemplateId;
  slots: readonly HeaderFooterSlot[];
  /** When true, replace all slots; otherwise merge by area. */
  replaceAll?: boolean;
};

export type RemoveHeaderFooterTemplatePayloadV1 = {
  pageTemplateId: PageTemplateId;
  /** When omitted, removes all header/footer slots. */
  areas?: readonly HeaderFooterSlot["area"][];
};

export type AssignPageTemplateToProfilePayloadV1 = {
  layoutProfileId: LayoutProfileId;
  pageTemplateId: PageTemplateId;
};

export type CreateLayoutProfilePayloadV1 = {
  kind: LayoutProfileKind;
  name: string;
  target: LayoutProfileTarget;
  pageTemplateId?: PageTemplateId;
  enabled?: boolean;
  profileId?: LayoutProfileId;
};

export type EngravingCommandPayloadV1 =
  | AddSystemBreakPayloadV1
  | RemoveSystemBreakPayloadV1
  | AddPageBreakPayloadV1
  | RemovePageBreakPayloadV1
  | SetKeepMeasuresTogetherPayloadV1
  | RemoveKeepMeasuresTogetherPayloadV1
  | SetStaffVisibilityOverridePayloadV1
  | RemoveStaffVisibilityOverridePayloadV1
  | SetHideEmptyStavesPolicyPayloadV1
  | SetInstrumentVisibilityLayoutOverridePayloadV1
  | RemoveInstrumentVisibilityLayoutOverridePayloadV1
  | SetVerticalSpacingOverridePayloadV1
  | RemoveVerticalSpacingOverridePayloadV1
  | SetSystemSpacingPolicyPayloadV1
  | SetFamilySpacingOverridePayloadV1
  | SetMeasureWidthOverridePayloadV1
  | RemoveMeasureWidthOverridePayloadV1
  | SetHorizontalSpacingPolicyPayloadV1
  | SetMeasureRangeSpacingOverridePayloadV1
  | SetStaffGroupOverridePayloadV1
  | UpdateStaffGroupOverridePayloadV1
  | RemoveStaffGroupOverridePayloadV1
  | SetBarlineOverridePayloadV1
  | RemoveBarlineOverridePayloadV1
  | SetMultimeasureRestPolicyPayloadV1
  | SetMultimeasureRestRangeOverridePayloadV1
  | RemoveMultimeasureRestRangeOverridePayloadV1
  | SetPartLayoutDirectivePayloadV1
  | RemovePartLayoutDirectivePayloadV1
  | SetPageTemplatePayloadV1
  | SetPageSizePayloadV1
  | SetPageOrientationPayloadV1
  | SetPageMarginsPayloadV1
  | SetHeaderFooterTemplatePayloadV1
  | RemoveHeaderFooterTemplatePayloadV1
  | AssignPageTemplateToProfilePayloadV1
  | CreateLayoutProfilePayloadV1;

export type EngravingCommandContractV1 = {
  type: EngravingCommandType;
  version: typeof ENGRAVING_COMMAND_VERSION;
  payload: EngravingCommandPayloadV1;
};
