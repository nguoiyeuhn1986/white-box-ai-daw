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
  EngravingDirectiveScope,
  EngravingUnit,
  KeepMeasuresTogetherStrength,
  LayoutProfileKind,
  LayoutProfileTarget,
  MeasureBoundaryAnchor,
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
export const SET_HIDE_EMPTY_STAVES_POLICY_V1 =
  "SET_HIDE_EMPTY_STAVES_POLICY_V1" as const;
export const SET_VERTICAL_SPACING_OVERRIDE_V1 =
  "SET_VERTICAL_SPACING_OVERRIDE_V1" as const;
export const REMOVE_VERTICAL_SPACING_OVERRIDE_V1 =
  "REMOVE_VERTICAL_SPACING_OVERRIDE_V1" as const;
export const SET_MEASURE_WIDTH_OVERRIDE_V1 =
  "SET_MEASURE_WIDTH_OVERRIDE_V1" as const;
export const REMOVE_MEASURE_WIDTH_OVERRIDE_V1 =
  "REMOVE_MEASURE_WIDTH_OVERRIDE_V1" as const;
export const SET_HORIZONTAL_SPACING_POLICY_V1 =
  "SET_HORIZONTAL_SPACING_POLICY_V1" as const;
export const SET_STAFF_GROUP_OVERRIDE_V1 =
  "SET_STAFF_GROUP_OVERRIDE_V1" as const;
export const REMOVE_STAFF_GROUP_OVERRIDE_V1 =
  "REMOVE_STAFF_GROUP_OVERRIDE_V1" as const;
export const SET_BARLINE_OVERRIDE_V1 = "SET_BARLINE_OVERRIDE_V1" as const;
export const REMOVE_BARLINE_OVERRIDE_V1 =
  "REMOVE_BARLINE_OVERRIDE_V1" as const;
export const SET_MULTIMEASURE_REST_POLICY_V1 =
  "SET_MULTIMEASURE_REST_POLICY_V1" as const;
export const SET_PART_LAYOUT_DIRECTIVE_V1 =
  "SET_PART_LAYOUT_DIRECTIVE_V1" as const;
export const SET_PAGE_TEMPLATE_V1 = "SET_PAGE_TEMPLATE_V1" as const;
export const SET_PAGE_MARGINS_V1 = "SET_PAGE_MARGINS_V1" as const;
export const SET_HEADER_FOOTER_TEMPLATE_V1 =
  "SET_HEADER_FOOTER_TEMPLATE_V1" as const;

export const ENGRAVING_COMMAND_TYPES = Object.freeze([
  ADD_SYSTEM_BREAK_V1,
  REMOVE_SYSTEM_BREAK_V1,
  ADD_PAGE_BREAK_V1,
  REMOVE_PAGE_BREAK_V1,
  SET_KEEP_MEASURES_TOGETHER_V1,
  REMOVE_KEEP_MEASURES_TOGETHER_V1,
  SET_STAFF_VISIBILITY_OVERRIDE_V1,
  SET_HIDE_EMPTY_STAVES_POLICY_V1,
  SET_VERTICAL_SPACING_OVERRIDE_V1,
  REMOVE_VERTICAL_SPACING_OVERRIDE_V1,
  SET_MEASURE_WIDTH_OVERRIDE_V1,
  REMOVE_MEASURE_WIDTH_OVERRIDE_V1,
  SET_HORIZONTAL_SPACING_POLICY_V1,
  SET_STAFF_GROUP_OVERRIDE_V1,
  REMOVE_STAFF_GROUP_OVERRIDE_V1,
  SET_BARLINE_OVERRIDE_V1,
  REMOVE_BARLINE_OVERRIDE_V1,
  SET_MULTIMEASURE_REST_POLICY_V1,
  SET_PART_LAYOUT_DIRECTIVE_V1,
  SET_PAGE_TEMPLATE_V1,
  SET_PAGE_MARGINS_V1,
  SET_HEADER_FOOTER_TEMPLATE_V1,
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
    instrumentId: InstrumentId;
    staffId: StaffId;
    visible: boolean;
  };

export type SetHideEmptyStavesPolicyPayloadV1 =
  EngravingDirectiveRefPayloadV1 & {
    hideEmptyStaves: boolean;
    scope?: EngravingDirectiveScope;
  };

export type SetVerticalSpacingOverridePayloadV1 =
  EngravingDirectiveRefPayloadV1 & {
    scope: EngravingDirectiveScope;
    spacing: EngravingUnit;
  };

export type RemoveVerticalSpacingOverridePayloadV1 = {
  layoutProfileId: LayoutProfileId;
  directiveId: EngravingDirectiveId;
};

export type SetMeasureWidthOverridePayloadV1 =
  EngravingDirectiveRefPayloadV1 & {
    measureId: MeasureId;
    width: EngravingUnit;
  };

export type RemoveMeasureWidthOverridePayloadV1 = {
  layoutProfileId: LayoutProfileId;
  directiveId: EngravingDirectiveId;
};

export type SetHorizontalSpacingPolicyPayloadV1 =
  EngravingDirectiveRefPayloadV1 & {
    scope?: EngravingDirectiveScope;
    policy: Readonly<Record<string, unknown>>;
  };

export type SetStaffGroupOverridePayloadV1 = EngravingDirectiveRefPayloadV1 & {
  familyId: string;
  override: Readonly<Record<string, unknown>>;
};

export type RemoveStaffGroupOverridePayloadV1 = {
  layoutProfileId: LayoutProfileId;
  directiveId: EngravingDirectiveId;
};

export type SetBarlineOverridePayloadV1 = EngravingDirectiveRefPayloadV1 & {
  scope: EngravingDirectiveScope;
  override: Readonly<Record<string, unknown>>;
};

export type RemoveBarlineOverridePayloadV1 = {
  layoutProfileId: LayoutProfileId;
  directiveId: EngravingDirectiveId;
};

export type SetMultimeasureRestPolicyPayloadV1 =
  EngravingDirectiveRefPayloadV1 & {
    scope?: EngravingDirectiveScope;
    policy: Readonly<Record<string, unknown>>;
  };

export type SetPartLayoutDirectivePayloadV1 = EngravingDirectiveRefPayloadV1 & {
  projectInstrumentId: InstrumentId;
  directive: Readonly<Record<string, unknown>>;
};

export type SetPageTemplatePayloadV1 = EngravingDirectiveRefPayloadV1 & {
  pageTemplateId: PageTemplateId;
};

export type SetPageMarginsPayloadV1 = EngravingDirectiveRefPayloadV1 & {
  top: EngravingUnit;
  right: EngravingUnit;
  bottom: EngravingUnit;
  left: EngravingUnit;
};

export type SetHeaderFooterTemplatePayloadV1 =
  EngravingDirectiveRefPayloadV1 & {
    template: Readonly<Record<string, unknown>>;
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
  | SetHideEmptyStavesPolicyPayloadV1
  | SetVerticalSpacingOverridePayloadV1
  | RemoveVerticalSpacingOverridePayloadV1
  | SetMeasureWidthOverridePayloadV1
  | RemoveMeasureWidthOverridePayloadV1
  | SetHorizontalSpacingPolicyPayloadV1
  | SetStaffGroupOverridePayloadV1
  | RemoveStaffGroupOverridePayloadV1
  | SetBarlineOverridePayloadV1
  | RemoveBarlineOverridePayloadV1
  | SetMultimeasureRestPolicyPayloadV1
  | SetPartLayoutDirectivePayloadV1
  | SetPageTemplatePayloadV1
  | SetPageMarginsPayloadV1
  | SetHeaderFooterTemplatePayloadV1
  | CreateLayoutProfilePayloadV1;

export type EngravingCommandContractV1 = {
  type: EngravingCommandType;
  version: typeof ENGRAVING_COMMAND_VERSION;
  payload: EngravingCommandPayloadV1;
};
