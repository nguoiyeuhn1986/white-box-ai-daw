export type OrchestralRenderDiagnosticCode =
  | "INVALID_RENDER_MODEL"
  | "INVALID_GROUP_CONNECTOR"
  | "UNSUPPORTED_NOTE_DURATION"
  | "UNSUPPORTED_PITCH_DISPLAY"
  | "VEXFLOW_FORMAT_ERROR"
  | "FALLBACK_TO_LEGACY"
  | "ORCHESTRAL_RENDERER_NOT_ACTIVE_IN_SCORE_EDITOR";

export type OrchestralFallbackCategory = "data" | "layout" | "vexflow" | "feature";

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
};

export function categorizeOrchestralDiagnostic(
  code: OrchestralRenderDiagnosticCode,
  eligibilityReason?: string
): OrchestralFallbackCategory {
  if (code === "VEXFLOW_FORMAT_ERROR") return "vexflow";
  if (code === "INVALID_GROUP_CONNECTOR") return "layout";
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
      eligibilityReason?.includes("LAYOUT")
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
      "eligibilityReason" | "noteId" | "staffId" | "eventId" | "category"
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
  };
  console.warn("[OrchestralScoreRenderer]", payload);
}
