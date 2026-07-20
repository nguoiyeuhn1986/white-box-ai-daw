/**
 * Phase 5.9 — Build a plan-local GenerationPreview from plan + validation.
 *
 * No DOM/SVG/xy. No canonical NoteIds.
 */

import type { ApplyableFullScoreGenerationPlan } from "./applyTypes";
import type { GenerationDiagnostic } from "./diagnostics";
import type {
  GenerationPreview,
  GenerationPreviewAddition,
  GenerationValidationReport,
} from "./workflowTypes";
import type { ProposedGenerationMark } from "./types";
import { asInstrumentId, asMeasureId } from "@/types/orchestralScore";

export type BuildGenerationPreviewInput = {
  plan: ApplyableFullScoreGenerationPlan;
  validation: GenerationValidationReport;
  planVersion: number;
  /** When true, preview status becomes stale and applyEnabled is forced false. */
  stale?: boolean;
  extraDiagnostics?: readonly GenerationDiagnostic[];
};

export function buildGenerationPreview(
  input: BuildGenerationPreviewInput
): GenerationPreview {
  const { plan, validation } = input;

  const markByTarget = new Map<string, ProposedGenerationMark>();
  for (const mark of plan.projection.marks) {
    if (mark.mark !== "articulation") continue;
    const target = mark.targetLocalIds[0];
    if (!target) continue;
    markByTarget.set(
      String(target),
      Object.freeze({
        localId: mark.localId,
        kind: mark.mark,
        targetLocalIds: mark.targetLocalIds,
        payload: Object.freeze({ mark: mark.mark }),
      })
    );
  }

  const additions: GenerationPreviewAddition[] = plan.projection.notes.map(
    (n) => {
      const mark = markByTarget.get(String(n.localId));
      return Object.freeze({
        localId: n.localId,
        instrumentId: n.instrumentId,
        staffId: n.staffId,
        measureId: n.measureId,
        position: Object.freeze({ ...n.position }),
        duration: Object.freeze({ ...n.duration }),
        pitch: Object.freeze({ ...n.pitch }),
        role: n.role,
        ...(mark ? { mark } : {}),
      });
    }
  );

  const measureSet = new Set(
    plan.projection.notes.map((n) => String(n.measureId))
  );
  const instrumentSet = new Set(
    plan.projection.notes.map((n) => String(n.instrumentId))
  );

  const diagnostics = Object.freeze([
    ...validation.diagnostics,
    ...(input.extraDiagnostics ?? []),
  ]);

  const stale = Boolean(input.stale);
  const status: GenerationPreview["status"] = stale
    ? "stale"
    : validation.status === "repairRequired"
      ? "repairRequired"
      : validation.status === "rejected"
        ? "repairRequired"
        : "valid";

  return Object.freeze({
    planId: plan.planId,
    planVersion: input.planVersion,
    sourceRevision: plan.sourceRevision,
    status,
    additions: Object.freeze(additions),
    affectedMeasures: Object.freeze(
      [...measureSet].sort().map((id) => asMeasureId(id))
    ),
    affectedInstruments: Object.freeze(
      [...instrumentSet].sort().map((id) => asInstrumentId(id))
    ),
    diagnostics,
    applyEnabled: stale ? false : validation.applyEnabled,
  });
}
