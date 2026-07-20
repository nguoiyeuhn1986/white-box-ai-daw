/**
 * Phase 6.3 — Approved semantic technique text only.
 *
 * Unknown free text remains visual notation with no playback action.
 * No string-matching heuristics against arbitrary text.
 */

import {
  APPROVED_EXPRESSION_TEXTS,
  isApprovedExpressionText,
  type ApprovedExpressionText,
} from "@/lib/fullScoreGeneration/expressionProjectionPolicy";
import {
  PLAYBACK_DIAGNOSTIC_CODES,
  playbackDiagnostic,
  type PlaybackDiagnostic,
} from "./diagnostics";

export { APPROVED_EXPRESSION_TEXTS, isApprovedExpressionText };

export function interpretApprovedTechniqueText(
  text: string,
  diagnostics: PlaybackDiagnostic[],
  entityId: string
): ApprovedExpressionText | undefined {
  const normalized = text.trim().toLowerCase();
  if (isApprovedExpressionText(normalized)) {
    return normalized;
  }
  if (text.trim().length > 0) {
    diagnostics.push(
      playbackDiagnostic(
        PLAYBACK_DIAGNOSTIC_CODES.PLAYBACK_TECHNIQUE_UNKNOWN,
        "info",
        `Technique text "${text}" is visual-only`,
        [entityId, text]
      )
    );
  }
  return undefined;
}

export function filterApprovedTechniqueTags(
  texts: readonly string[],
  diagnostics: PlaybackDiagnostic[],
  entityId: string
): string[] {
  const out: string[] = [];
  for (const text of texts) {
    const approved = interpretApprovedTechniqueText(text, diagnostics, entityId);
    if (approved) out.push(approved);
  }
  return out.sort();
}
