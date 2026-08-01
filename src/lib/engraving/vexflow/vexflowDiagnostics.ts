export type OrchestralRenderDiagnosticCode =
  | "INVALID_RENDER_MODEL"
  | "INVALID_GROUP_CONNECTOR"
  | "UNSUPPORTED_NOTE_DURATION"
  | "UNSUPPORTED_PITCH_DISPLAY"
  | "VEXFLOW_FORMAT_ERROR"
  | "FALLBACK_TO_LEGACY"
  | "ORCHESTRAL_RENDERER_NOT_ACTIVE_IN_SCORE_EDITOR"
  | "ORCHESTRAL_FULL_SCORE_MODEL_COLLAPSED_TO_ACTIVE_PART"
  | "CONTINUOUS_LAYOUT_FAILED"
  | "VIEW_MODE_RESOLUTION_MISMATCH"
  | "VIEWPORT_ANCHOR_NOT_FOUND"
  | "PAGE_INDEX_OUT_OF_RANGE"
  | "SYSTEM_ANCHOR_NOT_FOUND"
  | "MEASURE_NAVIGATION_OUT_OF_RANGE"
  | "ZOOM_OUT_OF_RANGE"
  | "FIT_WIDTH_CALCULATION_FAILED"
  | "STALE_VIEW_RENDER"
  | "CONTINUOUS_RENDER_ERROR"
  | "ORCHESTRAL_VIEWPORT_NOT_SCROLLABLE"
  | "CONTINUOUS_CONTENT_CLIPPED"
  | "SCROLL_CONTAINER_NOT_FOUND"
  | "SCROLL_DIMENSION_MISMATCH"
  | "ZOOM_CONTROL_STATE_MISMATCH"
  | "ZOOM_RENDER_SCALE_MISMATCH"
  | "FIT_WIDTH_VIEWPORT_UNAVAILABLE"
  | "VIEWPORT_ANCHOR_RESTORE_FAILED"
  | "PAN_POINTER_CAPTURE_FAILED"
  | "LABEL_VERTICAL_ALIGNMENT_INVALID"
  | "SYSTEM_START_SIGNATURE_MISSING"
  | "SYSTEM_START_CLEF_MISSING"
  | "SYSTEM_START_ATTRIBUTE_MISMATCH"
  | "SYSTEM_START_KEY_SIGNATURE_SUPPRESSED";

export type OrchestralFallbackCategory = "data" | "layout" | "vexflow" | "feature";
export type OrchestralRendererDecisionSource =
  | "documentFlag"
  | "devOverride"
  | "globalCapability"
  | "disabled";
export type OrchestralRendererFailedGate =
  | "FLAG_DISABLED"
  | "DEV_OVERRIDE_DISABLED"
  | "NOT_FULL_SCORE"
  | "UNSUPPORTED_PITCH_DISPLAY"
  | "INELIGIBLE_RENDER_MODEL"
  | "VEXFLOW_RENDER_ERROR"
  | "ORCHESTRAL_RENDERER_NOT_ACTIVE_IN_SCORE_EDITOR";
export type OrchestralRendererContext = "scoreEditor" | "scoreViewer";

export type OrchestralRenderDiagnostic = {
  code: OrchestralRenderDiagnosticCode;
  message: string;
  details?: string[];
  /** Eligibility / host fallback reason when applicable. */
  eligibilityReason?: string;
  noteId?: string;
  staffId?: string;
  eventId?: string;
  category?: OrchestralFallbackCategory;
  decisionSource?: OrchestralRendererDecisionSource;
  layoutMode?: "fullScore" | "currentPart";
  pitchMode?: "concert" | "written" | "transposed";
  rendererMode?: "orchestral" | "legacy";
  eligibilityResult?: string;
  finalRenderer?: "orchestral" | "legacy";
  fallbackReason?: string;
  rendererContext?: OrchestralRendererContext;
  requestedSurface?: "fullScore" | "currentPart";
  scoreIdentity?: string;
  failedGate?: OrchestralRendererFailedGate;
  requestedViewMode?: "page" | "continuous";
  resolvedViewMode?: "page" | "continuous";
  pageIndex?: number;
  pageCount?: number;
  systemId?: string;
  systemIndex?: number;
  measureId?: string;
  measureIndex?: number;
  zoom?: number;
  renderRevision?: string;
};

export function categorizeOrchestralDiagnostic(
  code: OrchestralRenderDiagnosticCode,
  eligibilityReason?: string
): OrchestralFallbackCategory {
  if (
    code === "VEXFLOW_FORMAT_ERROR" ||
    code === "CONTINUOUS_RENDER_ERROR" ||
    code === "STALE_VIEW_RENDER"
  ) {
    return "vexflow";
  }
  if (
    code === "INVALID_GROUP_CONNECTOR" ||
    code === "CONTINUOUS_LAYOUT_FAILED" ||
    code === "VIEW_MODE_RESOLUTION_MISMATCH" ||
    code === "VIEWPORT_ANCHOR_NOT_FOUND" ||
    code === "PAGE_INDEX_OUT_OF_RANGE" ||
    code === "SYSTEM_ANCHOR_NOT_FOUND" ||
    code === "MEASURE_NAVIGATION_OUT_OF_RANGE" ||
    code === "ZOOM_OUT_OF_RANGE" ||
    code === "FIT_WIDTH_CALCULATION_FAILED" ||
    code === "ORCHESTRAL_VIEWPORT_NOT_SCROLLABLE" ||
    code === "CONTINUOUS_CONTENT_CLIPPED" ||
    code === "SCROLL_CONTAINER_NOT_FOUND" ||
    code === "SCROLL_DIMENSION_MISMATCH" ||
    code === "ZOOM_CONTROL_STATE_MISMATCH" ||
    code === "ZOOM_RENDER_SCALE_MISMATCH" ||
    code === "FIT_WIDTH_VIEWPORT_UNAVAILABLE" ||
    code === "VIEWPORT_ANCHOR_RESTORE_FAILED" ||
    code === "PAN_POINTER_CAPTURE_FAILED" ||
    code === "LABEL_VERTICAL_ALIGNMENT_INVALID" ||
    code === "SYSTEM_START_SIGNATURE_MISSING" ||
    code === "SYSTEM_START_CLEF_MISSING" ||
    code === "SYSTEM_START_ATTRIBUTE_MISMATCH" ||
    code === "SYSTEM_START_KEY_SIGNATURE_SUPPRESSED"
  ) {
    return "layout";
  }
  if (
    code === "UNSUPPORTED_NOTE_DURATION" ||
    code === "UNSUPPORTED_PITCH_DISPLAY" ||
    code === "INVALID_RENDER_MODEL"
  ) {
    return "data";
  }
  if (code === "FALLBACK_TO_LEGACY" || code === "ORCHESTRAL_RENDERER_NOT_ACTIVE_IN_SCORE_EDITOR") {
    if (
      eligibilityReason === "FEATURE_FLAG_DISABLED" ||
      eligibilityReason === "FEATURE_FLAG_OFF"
    ) {
      return "feature";
    }
    if (
      eligibilityReason === "INVALID_GROUP_CONNECTOR" ||
      eligibilityReason?.includes("LAYOUT") ||
      eligibilityReason === "CONTINUOUS_LAYOUT_FAILED"
    ) {
      return "layout";
    }
    if (eligibilityReason?.includes("VEXFLOW")) {
      return "vexflow";
    }
    return "data";
  }
  return "data";
}

export function createOrchestralDiagnostic(
  code: OrchestralRenderDiagnosticCode,
  message: string,
  details?: string[],
  extras?: Partial<
    Pick<
      OrchestralRenderDiagnostic,
      | "eligibilityReason"
      | "noteId"
      | "staffId"
      | "eventId"
      | "category"
      | "decisionSource"
      | "layoutMode"
      | "pitchMode"
      | "rendererMode"
      | "eligibilityResult"
      | "finalRenderer"
      | "fallbackReason"
      | "rendererContext"
      | "requestedSurface"
      | "scoreIdentity"
      | "failedGate"
      | "requestedViewMode"
      | "resolvedViewMode"
      | "pageIndex"
      | "pageCount"
      | "systemId"
      | "systemIndex"
      | "measureId"
      | "measureIndex"
      | "zoom"
      | "renderRevision"
    >
  >
): OrchestralRenderDiagnostic {
  const eligibilityReason = extras?.eligibilityReason;
  return {
    code,
    message,
    details,
    eligibilityReason,
    noteId: extras?.noteId,
    staffId: extras?.staffId,
    eventId: extras?.eventId,
    decisionSource: extras?.decisionSource,
    layoutMode: extras?.layoutMode,
    pitchMode: extras?.pitchMode,
    rendererMode: extras?.rendererMode,
    eligibilityResult: extras?.eligibilityResult,
    finalRenderer: extras?.finalRenderer,
    fallbackReason: extras?.fallbackReason,
    rendererContext: extras?.rendererContext,
    failedGate: extras?.failedGate,
    requestedViewMode: extras?.requestedViewMode,
    resolvedViewMode: extras?.resolvedViewMode,
    pageIndex: extras?.pageIndex,
    pageCount: extras?.pageCount,
    systemId: extras?.systemId,
    systemIndex: extras?.systemIndex,
    measureId: extras?.measureId,
    measureIndex: extras?.measureIndex,
    zoom: extras?.zoom,
    renderRevision: extras?.renderRevision,
    category:
      extras?.category ?? categorizeOrchestralDiagnostic(code, eligibilityReason),
  };
}

export function logOrchestralDiagnostic(
  diagnostic: OrchestralRenderDiagnostic,
  options?: { force?: boolean }
): void {
  if (
    !options?.force &&
    typeof process !== "undefined" &&
    process.env.NODE_ENV === "test"
  ) {
    return;
  }
  const payload = {
    code: diagnostic.code,
    message: diagnostic.message,
    category:
      diagnostic.category ??
      categorizeOrchestralDiagnostic(diagnostic.code, diagnostic.eligibilityReason),
    eligibilityReason: diagnostic.eligibilityReason,
    noteId: diagnostic.noteId,
    staffId: diagnostic.staffId,
    eventId: diagnostic.eventId,
    details: diagnostic.details,
    decisionSource: diagnostic.decisionSource,
    layoutMode: diagnostic.layoutMode,
    pitchMode: diagnostic.pitchMode,
    rendererMode: diagnostic.rendererMode,
    eligibilityResult: diagnostic.eligibilityResult,
    finalRenderer: diagnostic.finalRenderer,
    fallbackReason: diagnostic.fallbackReason,
    rendererContext: diagnostic.rendererContext,
    failedGate: diagnostic.failedGate,
  };
  console.warn("[OrchestralScoreRenderer]", payload);
}
