/**
 * Phase 4.2 — Persist / restore pitch display on the orchestral document.
 * View-store mode remains the live UI source; layoutSettings mirrors for save/load.
 */

import type { OrchestralScoreDocument } from "@/types/orchestralScore";
import {
  normalizePitchMode,
  type AnyPitchModeInput,
  type ScorePitchMode,
} from "@/lib/orchestralScore/transposition/pitchMode";

export function readDocumentPitchDisplay(
  document: OrchestralScoreDocument | null | undefined
): ScorePitchMode {
  return normalizePitchMode(document?.layoutSettings?.pitchDisplay);
}

export function withDocumentPitchDisplay(
  document: OrchestralScoreDocument,
  pitchMode: AnyPitchModeInput
): OrchestralScoreDocument {
  const pitchDisplay = normalizePitchMode(pitchMode);
  if (document.layoutSettings.pitchDisplay === pitchDisplay) {
    return document;
  }
  return {
    ...document,
    layoutSettings: {
      ...document.layoutSettings,
      pitchDisplay,
    },
  };
}

/**
 * Apply saved document pitch display into the view store without musical history.
 * Callers must not treat this as a score mutation.
 */
export function hydratePitchModeFromDocument(
  document: OrchestralScoreDocument | null | undefined,
  setPitchMode: (mode: ScorePitchMode) => void
): ScorePitchMode {
  const mode = readDocumentPitchDisplay(document);
  setPitchMode(mode);
  return mode;
}
