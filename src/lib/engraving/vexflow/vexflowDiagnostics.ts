export type OrchestralRenderDiagnosticCode =
  | "INVALID_RENDER_MODEL"
  | "INVALID_GROUP_CONNECTOR"
  | "UNSUPPORTED_NOTE_DURATION"
  | "UNSUPPORTED_PITCH_DISPLAY"
  | "VEXFLOW_FORMAT_ERROR"
  | "FALLBACK_TO_LEGACY";

export type OrchestralRenderDiagnostic = {
  code: OrchestralRenderDiagnosticCode;
  message: string;
  details?: string[];
};

export function createOrchestralDiagnostic(
  code: OrchestralRenderDiagnosticCode,
  message: string,
  details?: string[]
): OrchestralRenderDiagnostic {
  return { code, message, details };
}

export function logOrchestralDiagnostic(diagnostic: OrchestralRenderDiagnostic): void {
  if (typeof process !== "undefined" && process.env.NODE_ENV === "test") {
    return;
  }
  console.warn("[OrchestralScoreRenderer]", diagnostic.code, diagnostic.message, diagnostic.details);
}
