/**
 * Phase 3J.9 — Thin ViaStore aliases for layout UI entry points.
 */

import type { LayoutStoreHooks } from "./applyFullScoreLayoutToStore";
import { commitEngravingLayoutCommandToStore } from "./applyFullScoreLayoutToStore";
import {
  ADD_PAGE_BREAK_V1,
  ADD_SYSTEM_BREAK_V1,
  ASSIGN_PAGE_TEMPLATE_TO_PROFILE_V1,
  SET_HEADER_FOOTER_TEMPLATE_V1,
  SET_MEASURE_WIDTH_OVERRIDE_V1,
  SET_MULTIMEASURE_REST_POLICY_V1,
  SET_PAGE_TEMPLATE_V1,
  SET_STAFF_GROUP_OVERRIDE_V1,
  SET_STAFF_VISIBILITY_OVERRIDE_V1,
  SET_VERTICAL_SPACING_OVERRIDE_V1,
  type AddPageBreakPayloadV1,
  type AddSystemBreakPayloadV1,
  type AssignPageTemplateToProfilePayloadV1,
  type SetHeaderFooterTemplatePayloadV1,
  type SetMeasureWidthOverridePayloadV1,
  type SetMultimeasureRestPolicyPayloadV1,
  type SetPageTemplatePayloadV1,
  type SetStaffGroupOverridePayloadV1,
  type SetStaffVisibilityOverridePayloadV1,
  type SetVerticalSpacingOverridePayloadV1,
} from "@/lib/engravingLayoutEditing";

export function addFullScoreSystemBreakViaStore(
  hooks: LayoutStoreHooks,
  payload: AddSystemBreakPayloadV1,
  surface: "fullScore" | "currentPart" = "fullScore"
) {
  return commitEngravingLayoutCommandToStore(hooks, {
    type: ADD_SYSTEM_BREAK_V1,
    payload,
    surface,
  });
}

export function addFullScorePageBreakViaStore(
  hooks: LayoutStoreHooks,
  payload: AddPageBreakPayloadV1,
  surface: "fullScore" | "currentPart" = "fullScore"
) {
  return commitEngravingLayoutCommandToStore(hooks, {
    type: ADD_PAGE_BREAK_V1,
    payload,
    surface,
  });
}

export function setFullScoreStaffVisibilityViaStore(
  hooks: LayoutStoreHooks,
  payload: SetStaffVisibilityOverridePayloadV1,
  surface: "fullScore" | "currentPart" = "fullScore"
) {
  return commitEngravingLayoutCommandToStore(hooks, {
    type: SET_STAFF_VISIBILITY_OVERRIDE_V1,
    payload,
    surface,
  });
}

export function setFullScoreVerticalSpacingViaStore(
  hooks: LayoutStoreHooks,
  payload: SetVerticalSpacingOverridePayloadV1,
  surface: "fullScore" | "currentPart" = "fullScore"
) {
  return commitEngravingLayoutCommandToStore(hooks, {
    type: SET_VERTICAL_SPACING_OVERRIDE_V1,
    payload,
    surface,
  });
}

export function setFullScoreMeasureWidthViaStore(
  hooks: LayoutStoreHooks,
  payload: SetMeasureWidthOverridePayloadV1,
  surface: "fullScore" | "currentPart" = "fullScore"
) {
  return commitEngravingLayoutCommandToStore(hooks, {
    type: SET_MEASURE_WIDTH_OVERRIDE_V1,
    payload,
    surface,
  });
}

export function setFullScoreStaffGroupViaStore(
  hooks: LayoutStoreHooks,
  payload: SetStaffGroupOverridePayloadV1,
  surface: "fullScore" | "currentPart" = "fullScore"
) {
  return commitEngravingLayoutCommandToStore(hooks, {
    type: SET_STAFF_GROUP_OVERRIDE_V1,
    payload,
    surface,
  });
}

export function setFullScoreMultimeasureRestPolicyViaStore(
  hooks: LayoutStoreHooks,
  payload: SetMultimeasureRestPolicyPayloadV1,
  surface: "fullScore" | "currentPart" = "fullScore"
) {
  return commitEngravingLayoutCommandToStore(hooks, {
    type: SET_MULTIMEASURE_REST_POLICY_V1,
    payload,
    surface,
  });
}

export function setFullScorePageTemplateViaStore(
  hooks: LayoutStoreHooks,
  payload: SetPageTemplatePayloadV1,
  surface: "fullScore" | "currentPart" = "fullScore"
) {
  return commitEngravingLayoutCommandToStore(hooks, {
    type: SET_PAGE_TEMPLATE_V1,
    payload,
    surface,
  });
}

export function assignFullScorePageTemplateViaStore(
  hooks: LayoutStoreHooks,
  payload: AssignPageTemplateToProfilePayloadV1,
  surface: "fullScore" | "currentPart" = "fullScore"
) {
  return commitEngravingLayoutCommandToStore(hooks, {
    type: ASSIGN_PAGE_TEMPLATE_TO_PROFILE_V1,
    payload,
    surface,
  });
}

export function setFullScoreHeaderFooterViaStore(
  hooks: LayoutStoreHooks,
  payload: SetHeaderFooterTemplatePayloadV1,
  surface: "fullScore" | "currentPart" = "fullScore"
) {
  return commitEngravingLayoutCommandToStore(hooks, {
    type: SET_HEADER_FOOTER_TEMPLATE_V1,
    payload,
    surface,
  });
}
