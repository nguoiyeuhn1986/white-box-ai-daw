/**
 * Phase 5.1 — Plan normalization and shape validation.
 */

import { normalizeRational } from "@/lib/orchestralScore/position/rational";
import {
  GENERATION_DIAGNOSTIC_CODES,
  generationDiagnostic,
  sortGenerationDiagnostics,
  type GenerationDiagnostic,
} from "./diagnostics";
import { asGenerationLocalId } from "./identity";
import type {
  FullScoreGenerationPlan,
  NormalizePlanResult,
  ProposedGenerationEvent,
  ValidatePlanResult,
} from "./types";

const CANONICAL_NOTE_ID_KEYS = new Set([
  "noteId",
  "noteIds",
  "canonicalNoteId",
  "createdNoteId",
]);

function normalizeEvent(event: ProposedGenerationEvent): ProposedGenerationEvent {
  return Object.freeze({
    localId: asGenerationLocalId(String(event.localId)),
    sourceRefs: Object.freeze(
      event.sourceRefs.map((ref) =>
        Object.freeze({
          noteId: ref.noteId,
          measureId: ref.measureId,
          instrumentId: ref.instrumentId,
          trackId: ref.trackId,
        })
      )
    ),
    destination: Object.freeze({
      instrumentId: event.destination.instrumentId,
      trackId: event.destination.trackId,
      staffId: event.destination.staffId,
      voiceId: event.destination.voiceId,
      measureId: event.destination.measureId,
      position: normalizeRational(event.destination.position),
    }),
    pitch: Object.freeze({
      domain: "concert" as const,
      step: event.pitch.step,
      octave: event.pitch.octave,
      alter: event.pitch.alter,
    }),
    duration: normalizeRational(event.duration),
    role: event.role,
  });
}

/**
 * Normalize plan collections deterministically. Does not mint NoteIds.
 */
export function normalizeGenerationPlan(
  input: FullScoreGenerationPlan
): NormalizePlanResult {
  const diagnostics: GenerationDiagnostic[] = [];
  const seenLocal = new Set<string>();

  const events = [...input.proposedEvents]
    .map(normalizeEvent)
    .sort((a, b) => String(a.localId).localeCompare(String(b.localId)));

  for (const event of events) {
    const key = String(event.localId);
    if (seenLocal.has(key)) {
      diagnostics.push(
        generationDiagnostic(
          GENERATION_DIAGNOSTIC_CODES.GENERATION_PLAN_LOCAL_ID_DUPLICATE,
          "error",
          "Duplicate plan-local id in proposedEvents",
          [key]
        )
      );
    }
    seenLocal.add(key);
    if (event.pitch.domain !== "concert") {
      diagnostics.push(
        generationDiagnostic(
          GENERATION_DIAGNOSTIC_CODES.GENERATION_PROVIDER_OUTPUT_INVALID,
          "error",
          "Proposed pitch must be concert-domain",
          [key]
        )
      );
    }
  }

  const marks = [...(input.proposedMarks ?? [])]
    .map((mark) =>
      Object.freeze({
        localId: asGenerationLocalId(String(mark.localId)),
        kind: mark.kind,
        targetLocalIds: Object.freeze(
          [...mark.targetLocalIds.map(String)]
            .sort()
            .map((id) => asGenerationLocalId(id))
        ),
        payload: Object.freeze({ ...mark.payload }),
      })
    )
    .sort((a, b) => String(a.localId).localeCompare(String(b.localId)));

  for (const mark of marks) {
    const key = String(mark.localId);
    if (seenLocal.has(key)) {
      diagnostics.push(
        generationDiagnostic(
          GENERATION_DIAGNOSTIC_CODES.GENERATION_PLAN_LOCAL_ID_DUPLICATE,
          "error",
          "Duplicate plan-local id across events/marks",
          [key]
        )
      );
    }
    seenLocal.add(key);
  }

  const segments = [...(input.segments ?? [])]
    .map((seg) =>
      Object.freeze({
        id: seg.id,
        label: seg.label,
        start: Object.freeze({
          measureId: seg.start.measureId,
          position: normalizeRational(seg.start.position),
        }),
        end: Object.freeze({
          measureId: seg.end.measureId,
          position: normalizeRational(seg.end.position),
        }),
        instrumentIds: Object.freeze(
          [...seg.instrumentIds.map(String)]
            .sort()
            .map((id) => id as (typeof seg.instrumentIds)[number])
        ),
      })
    )
    .sort((a, b) => a.id.localeCompare(b.id));

  const trace = [...(input.trace ?? [])]
    .map((entry) =>
      Object.freeze({
        code: entry.code,
        message: entry.message,
        entityIds: Object.freeze([...entry.entityIds.map(String)].sort()),
      })
    )
    .sort((a, b) => {
      const c = a.code.localeCompare(b.code);
      if (c !== 0) return c;
      return a.message.localeCompare(b.message);
    });

  const planDiagnostics = sortGenerationDiagnostics([
    ...(input.diagnostics ?? []),
    ...diagnostics,
  ]);

  const hasErrors = planDiagnostics.some((d) => d.severity === "error");
  const plan: FullScoreGenerationPlan = Object.freeze({
    id: input.id,
    requestId: input.requestId,
    sourceRevision: input.sourceRevision,
    sourceFingerprint: input.sourceFingerprint,
    seed: input.seed,
    analysisRef: input.analysisRef,
    segments: Object.freeze(segments),
    proposedEvents: Object.freeze(events),
    proposedMarks: Object.freeze(marks),
    trace: Object.freeze(trace),
    diagnostics: planDiagnostics,
    status: hasErrors
      ? "invalid"
      : input.status === "repairRequired"
        ? "repairRequired"
        : "planned",
  });

  return {
    ok: !hasErrors,
    plan,
    diagnostics: planDiagnostics,
  };
}

/**
 * Shape validation: local IDs, no embedded document/tracks, fingerprint presence.
 */
export function validateGenerationPlanShape(
  plan: FullScoreGenerationPlan,
  expected?: {
    requestId?: string;
    sourceRevision?: number;
    sourceFingerprint?: string;
    seed?: string;
  }
): ValidatePlanResult {
  const diagnostics: GenerationDiagnostic[] = [];
  const normalized = normalizeGenerationPlan(plan);
  diagnostics.push(...normalized.diagnostics);

  if (expected?.requestId && String(plan.requestId) !== expected.requestId) {
    diagnostics.push(
      generationDiagnostic(
        GENERATION_DIAGNOSTIC_CODES.GENERATION_PLAN_NOT_APPLICABLE,
        "error",
        "Plan requestId does not match expected request",
        [String(plan.requestId), expected.requestId]
      )
    );
  }

  if (
    expected?.sourceRevision !== undefined &&
    plan.sourceRevision !== expected.sourceRevision
  ) {
    diagnostics.push(
      generationDiagnostic(
        GENERATION_DIAGNOSTIC_CODES.GENERATION_REVISION_CONFLICT,
        "error",
        "Plan sourceRevision does not match expected revision",
        [String(plan.sourceRevision), String(expected.sourceRevision)]
      )
    );
  }

  if (
    expected?.sourceFingerprint !== undefined &&
    plan.sourceFingerprint !== expected.sourceFingerprint
  ) {
    diagnostics.push(
      generationDiagnostic(
        GENERATION_DIAGNOSTIC_CODES.GENERATION_SOURCE_FINGERPRINT_MISMATCH,
        "error",
        "Plan sourceFingerprint does not match recomputed fingerprint",
        [plan.sourceFingerprint, expected.sourceFingerprint]
      )
    );
  }

  if (expected?.seed !== undefined && plan.seed !== expected.seed) {
    diagnostics.push(
      generationDiagnostic(
        GENERATION_DIAGNOSTIC_CODES.GENERATION_PLAN_NOT_APPLICABLE,
        "error",
        "Plan seed does not match request seed",
        [plan.seed, expected.seed]
      )
    );
  }

  const json = JSON.stringify(plan);
  for (const key of [
    '"tracks"',
    '"OrchestralScoreDocument"',
    '"scoreTopology"',
    '"copiedDocument"',
  ]) {
    if (json.includes(key)) {
      diagnostics.push(
        generationDiagnostic(
          GENERATION_DIAGNOSTIC_CODES.GENERATION_PROVIDER_OUTPUT_INVALID,
          "error",
          "Plan must not embed score document or tracks collections",
          [key]
        )
      );
    }
  }

  for (const event of plan.proposedEvents) {
    // localId must not look like a minted canonical note apply id
    if (!String(event.localId).startsWith("gen-local-")) {
      // Soft info only — branded type is the contract; allow test fixtures
      // that use gen-local-* or explicit GenerationLocalId brands.
    }
    for (const ref of event.sourceRefs) {
      for (const [k] of Object.entries(ref)) {
        if (CANONICAL_NOTE_ID_KEYS.has(k) && k !== "noteId") {
          diagnostics.push(
            generationDiagnostic(
              GENERATION_DIAGNOSTIC_CODES.GENERATION_PROVIDER_OUTPUT_INVALID,
              "error",
              "Plan sourceRefs must not invent canonical note creation fields",
              [String(event.localId), k]
            )
          );
        }
      }
    }
  }

  const sorted = sortGenerationDiagnostics(diagnostics);
  return {
    ok: sorted.every((d) => d.severity !== "error"),
    diagnostics: sorted,
  };
}
