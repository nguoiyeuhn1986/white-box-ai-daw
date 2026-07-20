/**
 * Phase 5.9 — Composed generation plan validation (no planners reimplemented).
 *
 * Pure. Does not mutate plan / score / history. Never mints canonical NoteIds.
 */

import type { FullScoreGenerationRequest } from "./types";
import type { SerializableGenerationContext } from "./types";
import type { GenerationSourceAnalysis } from "./analysisTypes";
import type { ApplyableFullScoreGenerationPlan } from "./applyTypes";
import {
  GENERATION_DIAGNOSTIC_CODES,
  generationDiagnostic,
  isBlockingApprovalSeverity,
  isFatalGenerationSeverity,
  sortGenerationDiagnostics,
  type GenerationDiagnostic,
} from "./diagnostics";
import {
  resolveInstrumentRangeCapabilities,
  midiInRange,
} from "./instrumentRangeCatalog";
import { canonicalPitchToMidi } from "./registerPitchMath";
import { rationalToFullScoreInputDuration } from "./rationalToInputDuration";
import { validateGenerationRequest } from "./validateRequest";
import { validateGenerationDestination } from "./validateDestination";
import { proposeRepairsFromDiagnostics } from "./proposeGenerationRepairs";
import type {
  GenerationValidationReport,
  GenerationWarningApplyPolicy,
  SerializableGenerationDocumentSnapshot,
} from "./workflowTypes";

export type ValidateFullScoreGenerationPlanInput = {
  documentSnapshot: SerializableGenerationDocumentSnapshot;
  request?: FullScoreGenerationRequest | null;
  analysis?: GenerationSourceAnalysis | null;
  plan: ApplyableFullScoreGenerationPlan;
  context: SerializableGenerationContext;
  warningPolicy?: GenerationWarningApplyPolicy;
};

function instrumentAliases(
  snap: SerializableGenerationDocumentSnapshot
): Set<string> {
  const ids = new Set<string>();
  for (const i of snap.instruments) {
    ids.add(String(i.id));
    if (i.templateKey) ids.add(String(i.templateKey));
    if (i.legacyTrackId) ids.add(String(i.legacyTrackId));
  }
  return ids;
}

/**
 * Validate an applyable generation plan. Returns a report; never mutates `plan`.
 */
export function validateFullScoreGenerationPlan(
  input: ValidateFullScoreGenerationPlanInput
): GenerationValidationReport {
  const warningPolicy = input.warningPolicy ?? "requireClean";
  const plan = input.plan;
  const diagnostics: GenerationDiagnostic[] = [];
  const snap = input.documentSnapshot;

  // 1. request/source — validateGenerationRequest if provided, else plan IDs
  if (input.request) {
    const reqResult = validateGenerationRequest(input.request, input.context);
    diagnostics.push(...reqResult.diagnostics);
  } else {
    if (!plan.planId || !plan.requestId) {
      diagnostics.push(
        generationDiagnostic(
          GENERATION_DIAGNOSTIC_CODES.GENERATION_VALIDATION_FAILED,
          "fatal",
          "planId and requestId are required",
          []
        )
      );
    }
  }

  // Soft skip analysis-dependent stages when analysis absent
  if (!input.analysis) {
    diagnostics.push(
      generationDiagnostic(
        GENERATION_DIAGNOSTIC_CODES.GENERATION_ANALYSIS_SOURCE_STALE,
        "info",
        "Analysis absent; analysis-dependent stages skipped softly",
        []
      )
    );
  }

  // 2. revision / fingerprint
  if (plan.sourceRevision !== snap.currentRevision) {
    diagnostics.push(
      generationDiagnostic(
        GENERATION_DIAGNOSTIC_CODES.GENERATION_REVISION_CONFLICT,
        "error",
        "Plan sourceRevision does not match document snapshot revision",
        [String(plan.sourceRevision), String(snap.currentRevision)]
      )
    );
  }
  if (plan.sourceRevision !== input.context.currentRevision) {
    diagnostics.push(
      generationDiagnostic(
        GENERATION_DIAGNOSTIC_CODES.GENERATION_REVISION_CONFLICT,
        "error",
        "Plan sourceRevision does not match context revision",
        [String(plan.sourceRevision), String(input.context.currentRevision)]
      )
    );
  }
  if (
    input.request &&
    plan.sourceFingerprint &&
    input.context.documentId !== input.request.documentId
  ) {
    diagnostics.push(
      generationDiagnostic(
        GENERATION_DIAGNOSTIC_CODES.GENERATION_SOURCE_FINGERPRINT_MISMATCH,
        "error",
        "Request documentId does not match context",
        [input.request.documentId, input.context.documentId]
      )
    );
  }

  // 3. destination emptiness
  if (input.request) {
    const dest = validateGenerationDestination(
      input.request.destination,
      input.context
    );
    diagnostics.push(...dest.diagnostics);
  } else if (snap.occupiedSlots && snap.occupiedSlots.length > 0) {
    const destInstruments = new Set(
      plan.projection.notes.map((n) => String(n.instrumentId))
    );
    const conflicts = snap.occupiedSlots
      .filter((s) => destInstruments.has(String(s.instrumentId)))
      .map(
        (s) =>
          `${s.instrumentId}|${s.measureId}|${s.position.numerator}/${s.position.denominator}`
      );
    if (conflicts.length > 0) {
      diagnostics.push(
        generationDiagnostic(
          GENERATION_DIAGNOSTIC_CODES.GENERATION_DESTINATION_NOT_EMPTY,
          "error",
          "Destination range contains existing content",
          conflicts.sort()
        )
      );
    }
  }

  const measureIds = new Set(snap.measures.map((m) => String(m.id)));
  const staffIds = new Set(snap.staves.map((s) => String(s.id)));
  const instruments = instrumentAliases(snap);
  const voiceIds = new Set((snap.voiceIds ?? []).map(String));

  // 4–5. timeline + instrument/staff/voice
  const localIds = new Set<string>();
  for (const note of plan.projection.notes) {
    const lid = String(note.localId);
    if (localIds.has(lid)) {
      diagnostics.push(
        generationDiagnostic(
          GENERATION_DIAGNOSTIC_CODES.GENERATION_PLAN_LOCAL_ID_DUPLICATE,
          "error",
          "Duplicate proposed note localId",
          [lid]
        )
      );
    }
    localIds.add(lid);

    if (!measureIds.has(String(note.measureId))) {
      diagnostics.push(
        generationDiagnostic(
          GENERATION_DIAGNOSTIC_CODES.GENERATION_PROJECTION_MEASURE_MISSING,
          "error",
          "Destination measure missing",
          [String(note.measureId)]
        )
      );
    }
    if (!staffIds.has(String(note.staffId))) {
      diagnostics.push(
        generationDiagnostic(
          GENERATION_DIAGNOSTIC_CODES.GENERATION_PROJECTION_ROUTING_INVALID,
          "error",
          "Destination staff missing",
          [String(note.staffId)]
        )
      );
    }
    if (instruments.size > 0 && !instruments.has(String(note.instrumentId))) {
      diagnostics.push(
        generationDiagnostic(
          GENERATION_DIAGNOSTIC_CODES.GENERATION_INSTRUMENT_NOT_ALLOWED,
          "error",
          "Destination instrument missing from document snapshot",
          [String(note.instrumentId)]
        )
      );
    }
    if (voiceIds.size > 0 && !voiceIds.has(String(note.voiceId))) {
      diagnostics.push(
        generationDiagnostic(
          GENERATION_DIAGNOSTIC_CODES.GENERATION_PROJECTION_ROUTING_INVALID,
          "error",
          "Destination voice missing",
          [String(note.voiceId)]
        )
      );
    }

    // 6. range / playability (light)
    const caps = resolveInstrumentRangeCapabilities(String(note.instrumentId));
    if (caps) {
      const midi = canonicalPitchToMidi(note.pitch);
      if (!midiInRange(midi, caps.absoluteRange)) {
        diagnostics.push(
          generationDiagnostic(
            GENERATION_DIAGNOSTIC_CODES.GENERATION_RANGE_OUTSIDE_ABSOLUTE,
            "repairRequired",
            "Concert pitch outside absolute instrument range",
            [lid, String(note.instrumentId)]
          )
        );
      } else if (!midiInRange(midi, caps.preferredRange)) {
        diagnostics.push(
          generationDiagnostic(
            GENERATION_DIAGNOSTIC_CODES.GENERATION_RANGE_OUTSIDE_PREFERRED,
            "warning",
            "Concert pitch outside preferred instrument range",
            [lid, String(note.instrumentId)]
          )
        );
      }
    } else {
      diagnostics.push(
        generationDiagnostic(
          GENERATION_DIAGNOSTIC_CODES.GENERATION_REGISTER_NO_VALID_CANDIDATE,
          "info",
          "Instrument range catalog unavailable; range check skipped",
          [String(note.instrumentId)]
        )
      );
    }

    // 9. rational durations
    if (!rationalToFullScoreInputDuration(note.duration)) {
      diagnostics.push(
        generationDiagnostic(
          GENERATION_DIAGNOSTIC_CODES.GENERATION_APPLY_DURATION_UNSUPPORTED,
          "error",
          "Proposed duration cannot be expressed as Full Score input duration",
          [lid]
        )
      );
    }
  }

  // 7–8. promote existing projection diagnostics (voice-leading / texture)
  for (const d of plan.projection.diagnostics) {
    diagnostics.push(d);
  }

  // 9. dangling marks + unique mark localIds
  for (const mark of plan.projection.marks) {
    const mid = String(mark.localId);
    if (localIds.has(mid)) {
      diagnostics.push(
        generationDiagnostic(
          GENERATION_DIAGNOSTIC_CODES.GENERATION_PLAN_LOCAL_ID_DUPLICATE,
          "error",
          "Duplicate proposed mark localId",
          [mid]
        )
      );
    }
    localIds.add(mid);
    if (mark.mark === "articulation") {
      for (const t of mark.targetLocalIds) {
        if (!plan.projection.notes.some((n) => String(n.localId) === String(t))) {
          diagnostics.push(
            generationDiagnostic(
              GENERATION_DIAGNOSTIC_CODES.GENERATION_PROJECTION_DANGLING_MARK,
              "error",
              "Articulation target missing",
              [mid, String(t)]
            )
          );
        }
      }
    }
  }

  // 10. source immutability assertions — snapshots present; never mutate
  if (!plan.sourceNoteSnapshots || plan.sourceNoteSnapshots.length === 0) {
    diagnostics.push(
      generationDiagnostic(
        GENERATION_DIAGNOSTIC_CODES.GENERATION_APPLY_PROVENANCE_INVALID,
        "warning",
        "Source note snapshots empty; immutability checks limited",
        []
      )
    );
  } else {
    for (const snapNote of plan.sourceNoteSnapshots) {
      if (!snapNote.noteId || !snapNote.contentFingerprint) {
        diagnostics.push(
          generationDiagnostic(
            GENERATION_DIAGNOSTIC_CODES.GENERATION_APPLY_PROVENANCE_INVALID,
            "error",
            "Source note snapshot incomplete",
            [String(snapNote.noteId ?? "")]
          )
        );
      }
    }
  }

  // 11. apply feasibility — synthetic checks mirroring preflight (no mint)
  if (plan.status !== "planned" && plan.status !== "valid") {
    diagnostics.push(
      generationDiagnostic(
        GENERATION_DIAGNOSTIC_CODES.GENERATION_APPLY_PLAN_INVALID,
        "fatal",
        "Plan status is not applicable for apply",
        [String(plan.status)]
      )
    );
  }

  const proposed = proposeRepairsFromDiagnostics(plan, diagnostics);
  diagnostics.push(...proposed.forbiddenDiagnostics);

  const hasRepairable = diagnostics.some((d) => d.severity === "repairRequired");
  if (hasRepairable && proposed.repairs.length > 0) {
    diagnostics.push(
      generationDiagnostic(
        GENERATION_DIAGNOSTIC_CODES.GENERATION_REPAIR_REQUIRED,
        "repairRequired",
        "Explicit user-selected repair required before apply",
        proposed.repairs.map((r) => String(r.id))
      )
    );
  }

  const sorted = sortGenerationDiagnostics(diagnostics);
  const hasFatal = sorted.some((d) => isFatalGenerationSeverity(d.severity));
  const hasRepairRequired = sorted.some(
    (d) => d.severity === "repairRequired"
  );
  const hasWarning = sorted.some((d) => d.severity === "warning");

  if (hasWarning && warningPolicy === "requireClean" && !hasFatal) {
    // Annotate policy block (does not change severity of underlying warnings)
    const policyDiag = generationDiagnostic(
      GENERATION_DIAGNOSTIC_CODES.GENERATION_WARNING_POLICY_BLOCKED,
      "warning",
      "Warning policy requireClean blocks apply while warnings remain",
      []
    );
    // Re-sort with policy note
    const withPolicy = sortGenerationDiagnostics([...sorted, policyDiag]);
    return finalizeReport({
      plan,
      diagnostics: withPolicy,
      repairs: proposed.repairs,
      hasFatal,
      hasRepairRequired,
      hasWarning,
      warningPolicy,
    });
  }

  return finalizeReport({
    plan,
    diagnostics: sorted,
    repairs: proposed.repairs,
    hasFatal,
    hasRepairRequired,
    hasWarning,
    warningPolicy,
  });
}

function finalizeReport(args: {
  plan: ApplyableFullScoreGenerationPlan;
  diagnostics: readonly GenerationDiagnostic[];
  repairs: GenerationValidationReport["repairs"];
  hasFatal: boolean;
  hasRepairRequired: boolean;
  hasWarning: boolean;
  warningPolicy: GenerationWarningApplyPolicy;
}): GenerationValidationReport {
  const status: GenerationValidationReport["status"] = args.hasFatal
    ? "rejected"
    : args.hasRepairRequired
      ? "repairRequired"
      : "valid";

  const applyEnabled =
    !args.hasFatal &&
    !args.hasRepairRequired &&
    !(args.hasWarning && args.warningPolicy === "requireClean") &&
    !args.diagnostics.some((d) => isBlockingApprovalSeverity(d.severity));

  return Object.freeze({
    status,
    plan: args.plan,
    diagnostics: args.diagnostics,
    repairs: args.repairs,
    applyEnabled,
  });
}
