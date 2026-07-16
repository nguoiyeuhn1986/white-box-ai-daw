/**
 * Phase 3F.7 — Detect duplicate point marks after planned join remaps.
 */

import { normalizeRational } from "@/lib/orchestralScore/position/rational";
import type { CommandBusHistoryState } from "@/lib/editing/commandBus";
import { emptyExpressiveMarkState } from "@/types/expressiveMarks";
import type { MeasureId } from "@/types/orchestralScore";
import type { Rational } from "@/types/scorePosition";
import {
  METADATA_REMAP_DIAGNOSTIC_CODES,
} from "./metadataRemapDiagnostics";
import {
  structuralDiagnostic,
  type StructuralEditDiagnostic,
} from "./diagnostics";
import type { SplitAnchorRemap } from "./planSplitMeasure";

function anchorFingerprint(input: {
  instrumentId: string;
  staffId: string;
  measureId: MeasureId;
  position: Rational;
}): string {
  const p = normalizeRational(input.position);
  return [
    input.instrumentId,
    input.staffId,
    String(input.measureId),
    String(p.numerator),
    String(p.denominator),
  ].join("|");
}

/**
 * After join remaps are planned, reject when two dynamics (or expression texts)
 * would occupy the same staff+measure+position identity.
 */
export function detectJoinMarkDuplicates(input: {
  state: Readonly<Pick<CommandBusHistoryState, "expressiveMarks">>;
  anchorRemaps: readonly SplitAnchorRemap[];
}): {
  ok: boolean;
  diagnostics: readonly StructuralEditDiagnostic[];
} {
  const diagnostics: StructuralEditDiagnostic[] = [];
  const expressive = input.state.expressiveMarks ?? emptyExpressiveMarkState();

  const remappedPosition = (
    entityType: string,
    entityId: string,
    fallbackMeasureId: MeasureId,
    fallbackPosition: Rational
  ): { measureId: MeasureId; position: Rational } => {
    const hit = input.anchorRemaps.find(
      (r) => r.entityType === entityType && r.entityId === entityId
    );
    if (hit) {
      return {
        measureId: hit.destinationMeasureId,
        position: hit.destinationPosition,
      };
    }
    return {
      measureId: fallbackMeasureId,
      position: normalizeRational(fallbackPosition),
    };
  };

  const dynamicKeys = new Map<string, string>();
  for (const [id, mark] of Object.entries(expressive.dynamics)) {
    const dest = remappedPosition(
      "dynamic",
      id,
      mark.anchor.measureId,
      mark.anchor.position
    );
    const key = anchorFingerprint({
      instrumentId: String(mark.anchor.instrumentId),
      staffId: String(mark.anchor.staffId),
      measureId: dest.measureId,
      position: dest.position,
    });
    const prior = dynamicKeys.get(key);
    if (prior && prior !== id) {
      diagnostics.push(
        structuralDiagnostic(
          METADATA_REMAP_DIAGNOSTIC_CODES.STRUCTURAL_MARK_DUPLICATE_AFTER_JOIN,
          "error",
          `Join would place duplicate dynamics "${id}" and "${prior}" at the same staff position`,
          [id, prior]
        )
      );
    } else {
      dynamicKeys.set(key, id);
    }
  }

  const textKeys = new Map<string, string>();
  for (const [id, mark] of Object.entries(expressive.expressionTexts)) {
    const dest = remappedPosition(
      "expressionText",
      id,
      mark.anchor.measureId,
      mark.anchor.position
    );
    const key = [
      anchorFingerprint({
        instrumentId: String(mark.anchor.instrumentId),
        staffId: String(mark.anchor.staffId),
        measureId: dest.measureId,
        position: dest.position,
      }),
      mark.text,
    ].join("|");
    const prior = textKeys.get(key);
    if (prior && prior !== id) {
      diagnostics.push(
        structuralDiagnostic(
          METADATA_REMAP_DIAGNOSTIC_CODES.STRUCTURAL_MARK_DUPLICATE_AFTER_JOIN,
          "error",
          `Join would place duplicate expression texts "${id}" and "${prior}" at the same staff position`,
          [id, prior]
        )
      );
    } else {
      textKeys.set(key, id);
    }
  }

  // Stable sort diagnostics by entity id for determinism.
  diagnostics.sort((a, b) => {
    const ae = a.entityIds?.[0] ?? "";
    const be = b.entityIds?.[0] ?? "";
    return ae < be ? -1 : ae > be ? 1 : 0;
  });

  return {
    ok: !diagnostics.some((d) => d.severity === "error"),
    diagnostics,
  };
}
