/**
 * Phase 3J.1 — Canonical engraving directive / layout-profile types.
 *
 * Contracts and pure helpers only. No break behavior. No React UI.
 * Directives never contain copied notes, measures, or score events.
 */

import type {
  EngravingDirectiveId,
  InstrumentId,
  LayoutProfileId,
  MeasureId,
  PageTemplateId,
  StaffId,
} from "@/types/orchestralScore";

export type LayoutProfileKind = "fullScore" | "part" | "custom";

export type LayoutProfileTarget =
  | { type: "fullScore" }
  | { type: "part"; projectInstrumentId: InstrumentId }
  | { type: "custom" };

/**
 * Layout profile references canonical musical content by identity only.
 * Never stores notes, measures, score events, or derived geometry.
 */
export type LayoutProfile = {
  id: LayoutProfileId;
  kind: LayoutProfileKind;
  name: string;
  target: LayoutProfileTarget;
  pageTemplateId?: PageTemplateId;
  enabled: boolean;
};

export type EngravingDirectiveScope =
  | { type: "document" }
  | { type: "measure"; measureId: MeasureId }
  | {
      type: "measureRange";
      startMeasureId: MeasureId;
      endMeasureId: MeasureId;
    }
  | { type: "instrument"; instrumentId: InstrumentId }
  | { type: "staff"; instrumentId: InstrumentId; staffId: StaffId }
  | { type: "family"; familyId: string };

export type EngravingDirectiveFamily =
  | "systemBreak"
  | "pageBreak"
  | "keepMeasuresTogether"
  | "staffVisibility"
  | "hideEmptyStavesPolicy"
  | "verticalSpacing"
  | "horizontalSpacing"
  | "measureWidth"
  | "staffGroupOverride"
  | "barlineOverride"
  | "multimeasureRestPolicy"
  | "pageTemplateAssignment"
  | "headerFooterOverride";

export type EngravingDirectiveBase = {
  id: EngravingDirectiveId;
  layoutProfileId: LayoutProfileId;
  enabled: boolean;
  family: EngravingDirectiveFamily;
  scope: EngravingDirectiveScope;
};

/**
 * Canonical directive envelope. Payload bodies land in later 3J segments.
 * This phase defines identity, profile ownership, and scope only.
 */
export type EngravingDirective = EngravingDirectiveBase & {
  /** Opaque serializable payload reserved for later phases. */
  payload?: Readonly<Record<string, unknown>>;
};

/** Staff-relative spacing unit — renderer converts to pixels locally. */
export type StaffSpace = {
  unit: "staffSpace";
  value: number;
};

/** Physical page unit for margins / paper geometry. */
export type MillimeterUnit = {
  unit: "millimeter";
  value: number;
};

export type EngravingUnit = StaffSpace | MillimeterUnit;

/**
 * Domain ChangeSet for layout-directive edits.
 * Never includes page/system indices, SVG bounds, or cache object refs.
 */
export type EngravingDirectiveChangeSet = {
  createdDirectiveIds: readonly EngravingDirectiveId[];
  updatedDirectiveIds: readonly EngravingDirectiveId[];
  removedDirectiveIds: readonly EngravingDirectiveId[];
  affectedLayoutProfileIds: readonly LayoutProfileId[];
  affectedMeasureIds: readonly MeasureId[];
  affectedInstrumentIds: readonly InstrumentId[];
  affectedStaffIds: readonly StaffId[];
  affectedFamilyIds: readonly string[];
  horizontalLayoutChanged: boolean;
  verticalLayoutChanged: boolean;
  systemPackingChanged: boolean;
  pagePackingChanged: boolean;
  headerFooterContextChanged: boolean;
  partLayoutContextChanged: boolean;
};

export type LayoutSurfaceKind = "fullScore" | "currentPart";

export type ResolveLayoutProfileInput = {
  profiles: readonly LayoutProfile[];
  surface: LayoutSurfaceKind;
  /** Required when surface is currentPart. */
  projectInstrumentId?: InstrumentId;
};
