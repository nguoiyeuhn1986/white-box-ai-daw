/**
 * Phase 5.7 — Deterministic articulation / dynamic / expression policies.
 *
 * Named policies only — no arbitrary inference, no playback interpretation.
 */

import type { ArticulationKind, DynamicKind } from "@/types/expressiveMarks";
import type { OrchestralGenerationRole } from "./types";

export const APPROVED_EXPRESSION_TEXTS = Object.freeze([
  "solo",
  "a2",
  "div.",
  "unis.",
  "tutti",
  "arco",
  "pizz.",
] as const);

export type ApprovedExpressionText =
  (typeof APPROVED_EXPRESSION_TEXTS)[number];

export function isApprovedExpressionText(
  text: string
): text is ApprovedExpressionText {
  return (APPROVED_EXPRESSION_TEXTS as readonly string[]).includes(text);
}

export function sectionModeToExpressionText(
  mode: "divisi" | "a2" | "solo" | "tutti" | "unison"
): ApprovedExpressionText {
  switch (mode) {
    case "divisi":
      return "div.";
    case "a2":
      return "a2";
    case "solo":
      return "solo";
    case "tutti":
      return "tutti";
    case "unison":
      return "unis.";
  }
}

/**
 * Role-specific articulation when source has none.
 * Returns undefined when policy proposes no articulation.
 */
export function roleArticulationPolicy(
  role: OrchestralGenerationRole,
  opts?: { phraseFinal?: boolean }
): ArticulationKind | undefined {
  if (role === "punctuation" || role === "rhythmicAccompaniment") {
    return "staccato";
  }
  if (role === "primaryMelody" && opts?.phraseFinal) {
    return "tenuto";
  }
  return undefined;
}

/** Instruments that typically do not support staccato/pizz in this policy. */
export function articulationSupportedForFamily(
  family: string,
  kind: ArticulationKind
): boolean {
  if (family === "percussion" && kind === "fermata") return true;
  if (family === "percussion") return kind === "accent" || kind === "marcato";
  return true;
}

export function densityToDynamic(
  fromDensity: number,
  toDensity: number
): { dynamic?: DynamicKind; hairpin?: "crescendo" | "diminuendo" } {
  if (toDensity > fromDensity + 1) {
    return { dynamic: "f", hairpin: "crescendo" };
  }
  if (toDensity < fromDensity - 1) {
    return { dynamic: "p", hairpin: "diminuendo" };
  }
  if (toDensity >= 6) return { dynamic: "mf" };
  if (toDensity <= 2) return { dynamic: "mp" };
  return {};
}
