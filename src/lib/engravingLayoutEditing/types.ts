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
  | "familySpacing"
  | "systemSpacingPolicy"
  | "horizontalSpacing"
  | "measureWidth"
  | "measureRangeSpacing"
  | "staffGroupOverride"
  | "barlineOverride"
  | "multimeasureRestPolicy"
  | "multimeasureRestRangeOverride"
  | "partLayoutDirective"
  | "pageTemplateAssignment"
  | "headerFooterOverride";

/** Stable measure-boundary anchor — never page/system index. */
export type MeasureBoundaryAnchor = {
  measureId: MeasureId;
  edge: "before" | "after";
};

export type KeepMeasuresTogetherStrength = "required" | "preferred";

export type SystemBreakDirectivePayload = {
  anchor: MeasureBoundaryAnchor;
};

export type PageBreakDirectivePayload = {
  anchor: MeasureBoundaryAnchor;
  /** Page break always implies a system boundary. */
  impliesSystemBreak: true;
};

export type KeepMeasuresTogetherDirectivePayload = {
  startMeasureId: MeasureId;
  endMeasureId: MeasureId;
  strength: KeepMeasuresTogetherStrength;
};

/** Phase 3J.3 — layout profile staff visibility (not Phase 3H topology). */
export type StaffVisibilityMode = "forceShow" | "forceHide" | "automatic";

export type StaffVisibilityRange =
  | { type: "entireScore" }
  | {
      type: "measureRange";
      startMeasureId: MeasureId;
      endMeasureId: MeasureId;
    };

export type StaffVisibilityOverridePayload = {
  staffId: StaffId;
  instrumentId: InstrumentId;
  range: StaffVisibilityRange;
  visibility: StaffVisibilityMode;
  populatedHidePolicy?: "reject" | "allowHidePopulated";
};

export type HideEmptyStavesPolicy = {
  mode: "off" | "system" | "page";
  preserveFirstSystem: "allStaves" | "namedStaves" | "automatic";
  /** ScoreFamily / InstrumentFamily string ids. */
  preserveFamilies?: string[];
  minimumVisibleStavesPerFamily?: number;
  showWhenContextEventPresent: boolean;
};

export type HideEmptyStavesPolicyPayload = {
  policy: HideEmptyStavesPolicy;
};

export type InstrumentVisibilityLayoutOverridePayload = {
  instrumentId: InstrumentId;
  visibility: StaffVisibilityMode;
  range?: StaffVisibilityRange;
  populatedHidePolicy?: "reject" | "allowHidePopulated";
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

/** Phase 3J.4 — semantic vertical spacing targets (never system index / y). */
export type VerticalSpacingTarget =
  | { type: "afterStaff"; staffId: StaffId }
  | { type: "beforeStaff"; staffId: StaffId }
  | {
      type: "betweenStaves";
      upperStaffId: StaffId;
      lowerStaffId: StaffId;
    }
  | { type: "afterFamily"; familyId: string }
  | { type: "betweenSystems"; boundaryMeasureId: MeasureId }
  | { type: "firstSystemTop" }
  | { type: "finalSystemBottom" };

export type SpacingOverrideMode = "set" | "add";

/** Collision handling when requested gap is below safe minimum. */
export type SpacingCollisionPolicy = "strict" | "minimumSafe";

export type VerticalSpacingOverridePayload = {
  target: VerticalSpacingTarget;
  spacing: EngravingUnit;
  mode: SpacingOverrideMode;
  collisionPolicy?: SpacingCollisionPolicy;
};

export type SystemSpacingPolicy = {
  betweenSystems?: EngravingUnit;
  firstSystemTop?: EngravingUnit;
  finalSystemBottom?: EngravingUnit;
  collisionPolicy?: SpacingCollisionPolicy;
};

export type SystemSpacingPolicyPayload = {
  policy: SystemSpacingPolicy;
};

export type FamilySpacingOverridePayload = {
  familyId: string;
  /** Gap after the last visible staff of this family. */
  spacing: EngravingUnit;
  mode: SpacingOverrideMode;
  collisionPolicy?: SpacingCollisionPolicy;
};

/** Phase 3J.5 — measure width policy (semantic — never absolute x). */
export type MeasureWidthPolicy =
  | { type: "automatic" }
  | { type: "minimum"; width: EngravingUnit }
  | { type: "preferred"; width: EngravingUnit }
  | {
      type: "fixed";
      width: EngravingUnit;
      overflowPolicy: "reject" | "expandToFit";
    }
  | { type: "scale"; factor: number };

export type MeasureWidthOverridePayload = {
  measureId: MeasureId;
  policy: MeasureWidthPolicy;
};

export type HorizontalSpacingPolicy = {
  proportionalSpacing?: boolean;
  minimumNoteDistance?: EngravingUnit;
  accidentalPadding?: EngravingUnit;
  /** Only applied when lyrics are already supported in the surface. */
  lyricPadding?: EngravingUnit;
  interMeasurePadding?: EngravingUnit;
  stretchToSystemWidth?: boolean;
  finalSystemJustification?: "none" | "stretch" | "left";
  /** 0–1 fraction of system width; below → short last system. */
  shortLastSystemThreshold?: number;
};

export type HorizontalSpacingPolicyPayload = {
  policy: HorizontalSpacingPolicy;
};

export type MeasureRangeSpacingOverridePayload = {
  startMeasureId: MeasureId;
  endMeasureId: MeasureId;
  policy: MeasureWidthPolicy;
};

/** Phase 3J.6 — visual grouping only; never changes instrument ownership. */
export type StaffGroupConnectorKind =
  | "none"
  | "bracket"
  | "brace"
  | "subBracket";

export type StaffGroupBarlinePolicy =
  | "independent"
  | "connectMembers"
  | "connectThroughFamily";

export type StaffGroupOverridePayload = {
  memberStaffIds: StaffId[];
  connector: StaffGroupConnectorKind;
  label?: string;
  shortLabel?: string;
  barlinePolicy: StaffGroupBarlinePolicy;
};

export type BarlineConnectionMode =
  | "independent"
  | "connectMembers"
  | "connectThroughFamily"
  | "breakBefore"
  | "breakAfter";

export type BarlineOverridePayload = {
  mode: BarlineConnectionMode;
  /** Staff ids in resolved order for connection / break scope. */
  staffIds?: StaffId[];
  /** Optional link to a staff-group override directive. */
  groupDirectiveId?: EngravingDirectiveId;
  range?:
    | { type: "entireScore" }
    | {
        type: "measureRange";
        startMeasureId: MeasureId;
        endMeasureId: MeasureId;
      };
};

/** Phase 3J.7 — derived multimeasure rests (never canonical rest notes). */
export type MultimeasureRestSplitAt = {
  rehearsalMarks: boolean;
  tempoChanges: boolean;
  keyChanges: boolean;
  meterChanges: boolean;
  navigationMarks: boolean;
  instrumentChanges: boolean;
  systemBreaks: boolean;
  pageBreaks: boolean;
};

export type MultimeasureRestPolicy = {
  enabled: boolean;
  minimumMeasureCount: number;
  splitAt: MultimeasureRestSplitAt;
  showCount: boolean;
  countStyle: "number" | "range";
};

export type MultimeasureRestPolicyPayload = {
  policy: MultimeasureRestPolicy;
};

export type MultimeasureRestRangeOverrideKind =
  | "forceSplit"
  | "forceCombine"
  | "preventCombine"
  | "customDisplayedCount";

export type MultimeasureRestRangeOverridePayload = {
  startMeasureId: MeasureId;
  endMeasureId: MeasureId;
  kind: MultimeasureRestRangeOverrideKind;
  /** Only when kind is customDisplayedCount and remains truthful. */
  displayedCount?: number;
};

/**
 * Part-specific presentation flags — never copies notes/events/topology.
 * Scoped to a project instrument on a part layout profile.
 */
export type PartLayoutDirectivePayload = {
  projectInstrumentId: InstrumentId;
  enableMultimeasureRests?: boolean;
  allowPartOnlySystemBreaks?: boolean;
  allowPartOnlyStaffVisibility?: boolean;
  allowPartOnlySpacing?: boolean;
  allowPartOnlyMeasureWidth?: boolean;
  /** Only meaningful when cue notes already exist in canonical content. */
  reserveCueSpace?: boolean;
};

export type EngravingDirectiveBase = {
  id: EngravingDirectiveId;
  layoutProfileId: LayoutProfileId;
  enabled: boolean;
  family: EngravingDirectiveFamily;
  scope: EngravingDirectiveScope;
};

/**
 * Canonical directive envelope.
 * Break / keep-together / visibility / spacing / grouping / MMR payloads are typed.
 */
export type EngravingDirective = EngravingDirectiveBase & {
  payload?:
    | SystemBreakDirectivePayload
    | PageBreakDirectivePayload
    | KeepMeasuresTogetherDirectivePayload
    | StaffVisibilityOverridePayload
    | HideEmptyStavesPolicyPayload
    | InstrumentVisibilityLayoutOverridePayload
    | VerticalSpacingOverridePayload
    | SystemSpacingPolicyPayload
    | FamilySpacingOverridePayload
    | MeasureWidthOverridePayload
    | HorizontalSpacingPolicyPayload
    | MeasureRangeSpacingOverridePayload
    | StaffGroupOverridePayload
    | BarlineOverridePayload
    | MultimeasureRestPolicyPayload
    | MultimeasureRestRangeOverridePayload
    | PartLayoutDirectivePayload
    | PageTemplateAssignmentPayload
    | HeaderFooterTemplatePayload
    | Readonly<Record<string, unknown>>;
};

/** Phase 3J.8 — physical page size (millimeters). */
export type StandardPageSizeName = "A4" | "Letter" | "Legal" | "A3";

export type PageSize =
  | StandardPageSizeName
  | {
      type: "custom";
      widthMm: number;
      heightMm: number;
    };

export type PageOrientation = "portrait" | "landscape";

export type PageMargins = {
  topMm: number;
  rightMm: number;
  bottomMm: number;
  leftMm: number;
  bindingMm?: number;
};

export type HeaderFooterArea =
  | "firstPageHeader"
  | "leftPageHeader"
  | "rightPageHeader"
  | "firstPageFooter"
  | "leftPageFooter"
  | "rightPageFooter";

export type HeaderFooterAlignment = "left" | "center" | "right";

export type HeaderFooterStyleToken =
  | "default"
  | "italic"
  | "roman"
  | "bold";

/**
 * Safe header/footer slot — plain text + approved tokens only.
 * Never stores evaluated pageNumber / pageCount.
 */
export type HeaderFooterSlot = {
  area: HeaderFooterArea;
  /** Template text with {{token}} placeholders. */
  text: string;
  alignment?: HeaderFooterAlignment;
  styleToken?: HeaderFooterStyleToken;
};

export type FirstPageLayoutPolicy = {
  titleBlockOnFirstMusicPage?: boolean;
  /** Only when the page-layout model already supports a dedicated title page. */
  dedicatedTitlePage?: boolean;
  firstPageMargins?: PageMargins;
  firstSystemOffsetMm?: number;
  suppressFirstPageHeader?: boolean;
  /** Logical start index for derived page numbering (never persisted evaluated). */
  pageNumberingStart?: number;
};

/**
 * Canonical physical page template.
 * Renderer converts mm → pixels locally; never stores pixels/PDF objects.
 */
export type PageTemplate = {
  id: PageTemplateId;
  name: string;
  pageSize: PageSize;
  orientation: PageOrientation;
  margins: PageMargins;
  mirrorMargins: boolean;
  headerFooterSlots?: readonly HeaderFooterSlot[];
  firstPagePolicy?: FirstPageLayoutPolicy;
  /** reject (default) | placeholder for unknown tokens at resolve time */
  unknownTokenPolicy?: "reject" | "placeholder";
};

export type PageTemplateAssignmentPayload = {
  pageTemplateId: PageTemplateId;
};

export type HeaderFooterTemplatePayload = {
  pageTemplateId: PageTemplateId;
  slots: readonly HeaderFooterSlot[];
};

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
  /** Earliest measure whose system packing may change (stable MeasureId). */
  earliestSystemPackingMeasureId: MeasureId | null;
  horizontalLayoutChanged: boolean;
  verticalLayoutChanged: boolean;
  systemPackingChanged: boolean;
  pagePackingChanged: boolean;
  continuousSystemPlanChanged: boolean;
  viewportAnchorRevalidationRequired: boolean;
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
