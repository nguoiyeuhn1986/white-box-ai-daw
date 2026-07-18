/**
 * Phase 3J.1 — Deterministic ordering and collection normalization.
 */

import {
  ENGRAVING_DIAGNOSTIC_CODES,
  engravingDiagnostic,
  type EngravingDiagnostic,
} from "./diagnostics";
import type { EngravingDirective, EngravingDirectiveFamily } from "./types";

const FAMILY_ORDER: readonly EngravingDirectiveFamily[] = Object.freeze([
  "systemBreak",
  "pageBreak",
  "keepMeasuresTogether",
  "staffVisibility",
  "hideEmptyStavesPolicy",
  "verticalSpacing",
  "familySpacing",
  "systemSpacingPolicy",
  "horizontalSpacing",
  "measureWidth",
  "measureRangeSpacing",
  "staffGroupOverride",
  "barlineOverride",
  "multimeasureRestPolicy",
  "multimeasureRestRangeOverride",
  "partLayoutDirective",
  "pageTemplateAssignment",
  "headerFooterOverride",
]);

function familyRank(family: EngravingDirectiveFamily): number {
  const idx = FAMILY_ORDER.indexOf(family);
  return idx < 0 ? FAMILY_ORDER.length : idx;
}

function scopeSortKey(directive: EngravingDirective): string {
  const scope = directive.scope;
  switch (scope.type) {
    case "document":
      return "0:document";
    case "measure":
      return `1:measure:${String(scope.measureId)}`;
    case "measureRange":
      return `2:range:${String(scope.startMeasureId)}:${String(scope.endMeasureId)}`;
    case "instrument":
      return `3:instrument:${String(scope.instrumentId)}`;
    case "staff":
      return `4:staff:${String(scope.instrumentId)}:${String(scope.staffId)}`;
    case "family":
      return `5:family:${scope.familyId}`;
    default:
      return "9:unknown";
  }
}

/**
 * Deterministic sort: family → scope key → id.
 * Never uses array index as identity.
 */
export function sortEngravingDirectivesDeterministically(
  directives: readonly EngravingDirective[]
): EngravingDirective[] {
  return [...directives].sort((a, b) => {
    const fam = familyRank(a.family) - familyRank(b.family);
    if (fam !== 0) return fam;
    const scope = scopeSortKey(a).localeCompare(scopeSortKey(b));
    if (scope !== 0) return scope;
    return String(a.id).localeCompare(String(b.id));
  });
}

export type NormalizeDirectiveCollectionResult = {
  ok: boolean;
  directives: readonly EngravingDirective[];
  diagnostics: readonly EngravingDiagnostic[];
};

/**
 * Deduplicate by opaque id (first wins). Preserve deterministic order.
 */
export function normalizeEngravingDirectiveCollection(
  directives: readonly EngravingDirective[]
): NormalizeDirectiveCollectionResult {
  const seen = new Set<string>();
  const out: EngravingDirective[] = [];
  const diagnostics: EngravingDiagnostic[] = [];

  for (const directive of directives) {
    const id = String(directive.id);
    if (seen.has(id)) {
      diagnostics.push(
        engravingDiagnostic(
          ENGRAVING_DIAGNOSTIC_CODES.ENGRAVING_DIRECTIVE_ID_DUPLICATE,
          "error",
          "Duplicate engraving directive id",
          [id]
        )
      );
      continue;
    }
    seen.add(id);
    out.push(directive);
  }

  const sorted = sortEngravingDirectivesDeterministically(out);
  return {
    ok: diagnostics.length === 0,
    directives: Object.freeze(sorted),
    diagnostics: Object.freeze(diagnostics),
  };
}
