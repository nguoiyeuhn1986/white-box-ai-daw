/**
 * Phase 3I.7 — Score/system/instrument/staff annotation validation.
 * Distinct from Phase 3G expression/technique text.
 * Plain Unicode only — no HTML, no pixel coordinates, no playback interpretation.
 */

import type {
  ScoreAnnotationCategory,
  ScoreAnnotationEvent,
  ScoreAnnotationPlacement,
  ScoreAnnotationStyleToken,
  ScoreAnnotationVisibility,
  MarkEnclosure,
} from "@/types/scoreEvents";
import {
  SCORE_EVENT_DIAGNOSTIC_CODES,
  scoreEventDiagnostic,
  type ScoreEventDiagnostic,
} from "./diagnostics";
import type { ScoreEventScope } from "./types";

/** Conservative plain-text length for score-context annotations. */
export const SCORE_ANNOTATION_MAX_LENGTH = 500;

export const SCORE_ANNOTATION_CATEGORIES: readonly ScoreAnnotationCategory[] =
  Object.freeze([
    "systemText",
    "conductorInstruction",
    "sectionHeading",
    "instrumentInstruction",
    "staffInstruction",
    "boxedText",
    "editorialText",
    "footnoteReference",
    "customScoreText",
  ]);

export const SCORE_ANNOTATION_STYLE_TOKENS: readonly ScoreAnnotationStyleToken[] =
  Object.freeze(["default", "italic", "roman", "bold", "smallCaps"]);

export const SCORE_ANNOTATION_PLACEMENTS: readonly ScoreAnnotationPlacement[] =
  Object.freeze(["above", "below", "system", "left", "pageMargin"]);

export const SCORE_ANNOTATION_VISIBILITIES: readonly ScoreAnnotationVisibility[] =
  Object.freeze(["always", "fullScoreOnly", "partsOnly", "hidden"]);

const MARK_ENCLOSURES: readonly MarkEnclosure[] = Object.freeze([
  "none",
  "box",
  "circle",
]);

/**
 * Normalize line endings and trim; reject markup-looking content.
 * Musical Unicode symbols are preserved.
 */
export function normalizeAnnotationText(raw: string): {
  text: string;
  diagnostics: ScoreEventDiagnostic[];
} {
  const diagnostics: ScoreEventDiagnostic[] = [];
  const normalized = raw.replace(/\r\n/g, "\n").replace(/\r/g, "\n").trim();

  if (!normalized) {
    diagnostics.push(
      scoreEventDiagnostic(
        SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_ANNOTATION_TEXT_EMPTY,
        "error",
        "Annotation text is empty after normalization"
      )
    );
    return { text: "", diagnostics };
  }

  if (normalized.length > SCORE_ANNOTATION_MAX_LENGTH) {
    diagnostics.push(
      scoreEventDiagnostic(
        SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_ANNOTATION_TEXT_TOO_LONG,
        "error",
        `Annotation text exceeds ${SCORE_ANNOTATION_MAX_LENGTH} characters`
      )
    );
    return { text: normalized, diagnostics };
  }

  // Reject HTML / script-looking markup. Plain Unicode (including music symbols) OK.
  if (/[<>]|<\/?[a-z]|javascript:|on\w+\s*=/i.test(normalized)) {
    diagnostics.push(
      scoreEventDiagnostic(
        SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_ANNOTATION_UNSAFE_MARKUP,
        "error",
        "Annotation text must be plain Unicode without HTML/markup"
      )
    );
  }

  return { text: normalized, diagnostics };
}

export function validateAnnotationCategory(
  category: string
): category is ScoreAnnotationCategory {
  return (SCORE_ANNOTATION_CATEGORIES as readonly string[]).includes(category);
}

/**
 * Category ↔ scope coupling: system/conductor/section are global;
 * instrument instruction requires instrument scope; staff instruction requires staff.
 */
export function validateAnnotationCategoryScope(input: {
  category: ScoreAnnotationCategory;
  scope: ScoreEventScope;
}): ScoreEventDiagnostic | null {
  const { category, scope } = input;

  const requiresGlobal =
    category === "systemText" ||
    category === "conductorInstruction" ||
    category === "sectionHeading";

  if (requiresGlobal && scope.type !== "global") {
    return scoreEventDiagnostic(
      SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_SCOPE_INVALID,
      "error",
      `${category} annotations must use global scope`,
      [scope.type]
    );
  }

  if (category === "instrumentInstruction" && scope.type !== "instrument") {
    return scoreEventDiagnostic(
      SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_SCOPE_INVALID,
      "error",
      "instrumentInstruction annotations must use instrument scope",
      [scope.type]
    );
  }

  if (category === "staffInstruction" && scope.type !== "staff") {
    return scoreEventDiagnostic(
      SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_SCOPE_INVALID,
      "error",
      "staffInstruction annotations must use staff scope",
      [scope.type]
    );
  }

  return null;
}

export function validateAnnotationStyleToken(
  token: ScoreAnnotationStyleToken | undefined
): ScoreEventDiagnostic | null {
  if (token === undefined) return null;
  if (!SCORE_ANNOTATION_STYLE_TOKENS.includes(token)) {
    return scoreEventDiagnostic(
      SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_ANNOTATION_INVALID,
      "error",
      `Style token "${String(token)}" is not a canonical safe token`
    );
  }
  return null;
}

export function validateAnnotationPlacement(
  placement: ScoreAnnotationPlacement | undefined
): ScoreEventDiagnostic | null {
  if (placement === undefined) return null;
  if (!SCORE_ANNOTATION_PLACEMENTS.includes(placement)) {
    return scoreEventDiagnostic(
      SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_ANNOTATION_INVALID,
      "error",
      `Placement "${String(placement)}" is not canonical`
    );
  }
  return null;
}

export function validateAnnotationEnclosure(
  enclosure: MarkEnclosure | undefined
): ScoreEventDiagnostic | null {
  if (enclosure === undefined) return null;
  if (!MARK_ENCLOSURES.includes(enclosure)) {
    return scoreEventDiagnostic(
      SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_ANNOTATION_INVALID,
      "error",
      `Enclosure "${String(enclosure)}" is not canonical`
    );
  }
  return null;
}

export function validateAnnotationVisibility(
  visibility: ScoreAnnotationVisibility | undefined
): ScoreEventDiagnostic | null {
  if (visibility === undefined) return null;
  if (!SCORE_ANNOTATION_VISIBILITIES.includes(visibility)) {
    return scoreEventDiagnostic(
      SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_ANNOTATION_INVALID,
      "error",
      `Visibility "${String(visibility)}" is not canonical`
    );
  }
  return null;
}

/**
 * Current Part visibility policy:
 * - sees global annotations permitted by visibility
 * - sees its instrument/staff annotations
 * - does not see unrelated instrument-only annotations
 */
export function annotationVisibleInCurrentPart(input: {
  event: ScoreAnnotationEvent;
  activeInstrumentId: string;
  ownedStaffIds?: ReadonlySet<string>;
}): boolean {
  const { event, activeInstrumentId, ownedStaffIds } = input;
  const visibility = event.visibility ?? "always";
  if (visibility === "hidden" || visibility === "fullScoreOnly") {
    return false;
  }

  if (event.scopeType === "global") {
    return visibility === "always" || visibility === "partsOnly";
  }

  if (event.scopeType === "instrument") {
    return String(event.instrumentId) === String(activeInstrumentId);
  }

  if (event.scopeType === "staff") {
    if (String(event.instrumentId) === String(activeInstrumentId)) return true;
    if (ownedStaffIds && event.staffId) {
      return ownedStaffIds.has(String(event.staffId));
    }
    return false;
  }

  return false;
}
