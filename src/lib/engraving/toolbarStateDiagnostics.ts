import {
  createOrchestralDiagnostic,
  logOrchestralDiagnostic,
  type OrchestralRenderDiagnosticCode,
} from "@/lib/engraving/vexflow/vexflowDiagnostics";
import type {
  OrchestralRenderSource,
  OrchestralToolbarCommandName,
  OrchestralToolbarCommandPolicy,
} from "@/lib/engraving/orchestralToolbarCommandPolicy";

/** Phase 2D.3 toolbar / render-state diagnostic codes. */
export type ToolbarStateDiagnosticCode =
  | "TOOLBAR_STATE_RENDER_STATE_MISMATCH"
  | "FIXTURE_OVERRIDE_STATE_MISMATCH"
  | "RENDER_REVISION_NOT_INVALIDATED"
  | "UNSUPPORTED_COMMAND_IN_READONLY_MODE"
  | "KEY_DROPDOWN_RENDER_MISMATCH"
  | "STALE_KEY_SIGNATURE_RENDER"
  | "CANONICAL_SCORE_STATE_NOT_FOUND";

const CODE_MAP: Record<ToolbarStateDiagnosticCode, OrchestralRenderDiagnosticCode> =
  {
    // Reuse existing layout/data codes for typing; message carries the Phase 2D.3 name.
    TOOLBAR_STATE_RENDER_STATE_MISMATCH: "SYSTEM_START_ATTRIBUTE_MISMATCH",
    FIXTURE_OVERRIDE_STATE_MISMATCH: "SYSTEM_START_ATTRIBUTE_MISMATCH",
    RENDER_REVISION_NOT_INVALIDATED: "STALE_VIEW_RENDER",
    UNSUPPORTED_COMMAND_IN_READONLY_MODE: "ORCHESTRAL_RENDERER_NOT_ACTIVE_IN_SCORE_EDITOR",
    KEY_DROPDOWN_RENDER_MISMATCH: "SYSTEM_START_ATTRIBUTE_MISMATCH",
    STALE_KEY_SIGNATURE_RENDER: "STALE_VIEW_RENDER",
    CANONICAL_SCORE_STATE_NOT_FOUND: "INVALID_RENDER_MODEL",
  };

export type ToolbarStateDiagnosticDetails = {
  uiKey?: string;
  renderedKey?: string;
  effectiveScoreKey?: string;
  pitchDisplayMode?: "concert" | "written" | "transposed";
  rendererSource?: OrchestralRenderSource;
  commandName?: OrchestralToolbarCommandName;
  commandPolicy?: OrchestralToolbarCommandPolicy[OrchestralToolbarCommandName];
  renderRevision?: string;
  previousRenderRevision?: string;
};

/**
 * Development-only structured log for toolbar ↔ renderer consistency.
 * Never surfaces raw stacks in the UI.
 */
export function logToolbarStateDiagnostic(
  code: ToolbarStateDiagnosticCode,
  message: string,
  details: ToolbarStateDiagnosticDetails = {}
): void {
  if (typeof process !== "undefined" && process.env.NODE_ENV === "production") {
    return;
  }

  const detailLines = Object.entries({
    phaseCode: code,
    uiKey: details.uiKey,
    renderedKey: details.renderedKey,
    effectiveScoreKey: details.effectiveScoreKey,
    pitchDisplayMode: details.pitchDisplayMode,
    rendererSource: details.rendererSource,
    commandName: details.commandName,
    commandPolicy: details.commandPolicy,
    renderRevision: details.renderRevision,
    previousRenderRevision: details.previousRenderRevision,
  })
    .filter(([, v]) => v !== undefined)
    .map(([k, v]) => `${k}=${String(v)}`);

  const diagnostic = createOrchestralDiagnostic(
    CODE_MAP[code],
    `[${code}] ${message}`,
    detailLines,
    {
      category: "layout",
      pitchMode: details.pitchDisplayMode,
      renderRevision: details.renderRevision,
      rendererContext: "scoreEditor",
    }
  );
  logOrchestralDiagnostic(diagnostic);
}

export function assertKeyUiMatchesRender(input: {
  uiKey: string;
  renderedKey: string;
  effectiveScoreKey: string;
  pitchDisplayMode: "concert" | "written" | "transposed";
  rendererSource: OrchestralRenderSource;
  renderRevision?: string;
}): void {
  if (input.uiKey === input.renderedKey && input.uiKey === input.effectiveScoreKey) {
    return;
  }
  logToolbarStateDiagnostic(
    input.rendererSource === "fixture-override"
      ? "FIXTURE_OVERRIDE_STATE_MISMATCH"
      : "KEY_DROPDOWN_RENDER_MISMATCH",
    "Key dropdown / effective score / rendered key diverge",
    {
      uiKey: input.uiKey,
      renderedKey: input.renderedKey,
      effectiveScoreKey: input.effectiveScoreKey,
      pitchDisplayMode: input.pitchDisplayMode,
      rendererSource: input.rendererSource,
      renderRevision: input.renderRevision,
    }
  );
}
