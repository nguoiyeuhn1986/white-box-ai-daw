/**
 * Phase 5.8 — Pre-apply validation for generation plans.
 *
 * Pure. No ID minting. No score mutation.
 */

import type { CommandBusHistoryState } from "@/lib/editing/commandBus/historyState";
import type { EditCommandContext } from "@/lib/editing/commandBus/types";
import {
  GENERATION_DIAGNOSTIC_CODES,
  generationDiagnostic,
  sortGenerationDiagnostics,
  type GenerationDiagnostic,
} from "./diagnostics";
import type { ApplyFullScoreGenerationPlanPayloadV1 } from "./applyTypes";
import { rationalToFullScoreInputDuration } from "./rationalToInputDuration";

export type GenerationApplyPreflightContext = {
  currentRevision: number;
  /** Live source fingerprint from the document/request. */
  liveSourceFingerprint: string;
  /** Live source note content fingerprints keyed by NoteId string. */
  liveSourceNoteFingerprints: Readonly<Record<string, string>>;
  state: Readonly<CommandBusHistoryState>;
  editContext: Readonly<EditCommandContext>;
};

export type GenerationApplyPreflightResult = {
  ok: boolean;
  diagnostics: readonly GenerationDiagnostic[];
};

/**
 * Revalidate plan before mutation. Does not mint IDs.
 */
export function preflightGenerationApply(
  payload: ApplyFullScoreGenerationPlanPayloadV1,
  ctx: GenerationApplyPreflightContext
): GenerationApplyPreflightResult {
  const diagnostics: GenerationDiagnostic[] = [];

  if (payload.applyPolicy !== "requireEmptyDestination") {
    diagnostics.push(
      generationDiagnostic(
        GENERATION_DIAGNOSTIC_CODES.GENERATION_APPLY_POLICY_UNSUPPORTED,
        "error",
        "Only requireEmptyDestination apply policy is supported",
        [String(payload.applyPolicy)]
      )
    );
  }

  const plan = payload.plan;
  if (!plan.planId || !plan.requestId) {
    diagnostics.push(
      generationDiagnostic(
        GENERATION_DIAGNOSTIC_CODES.GENERATION_APPLY_PREFLIGHT_FAILED,
        "error",
        "planId and requestId are required",
        []
      )
    );
  }

  if (plan.status !== "planned" && plan.status !== "valid") {
    diagnostics.push(
      generationDiagnostic(
        GENERATION_DIAGNOSTIC_CODES.GENERATION_APPLY_PLAN_INVALID,
        "error",
        "Plan status is not applicable for apply",
        [String(plan.status)]
      )
    );
  }

  if (payload.expectedRevision !== ctx.currentRevision) {
    diagnostics.push(
      generationDiagnostic(
        GENERATION_DIAGNOSTIC_CODES.GENERATION_APPLY_REVISION_CONFLICT,
        "error",
        "expectedRevision does not match current revision",
        [String(payload.expectedRevision), String(ctx.currentRevision)]
      )
    );
  }

  if (
    payload.sourceFingerprint !== plan.sourceFingerprint ||
    payload.sourceFingerprint !== ctx.liveSourceFingerprint
  ) {
    diagnostics.push(
      generationDiagnostic(
        GENERATION_DIAGNOSTIC_CODES.GENERATION_SOURCE_FINGERPRINT_MISMATCH,
        "error",
        "Source fingerprint mismatch at apply",
        [payload.sourceFingerprint, plan.sourceFingerprint, ctx.liveSourceFingerprint]
      )
    );
  }

  for (const snap of plan.sourceNoteSnapshots) {
    const live = ctx.liveSourceNoteFingerprints[String(snap.noteId)];
    if (live === undefined) {
      diagnostics.push(
        generationDiagnostic(
          GENERATION_DIAGNOSTIC_CODES.GENERATION_SOURCE_NOT_FOUND,
          "error",
          "Source note missing at apply",
          [String(snap.noteId)]
        )
      );
      continue;
    }
    if (live !== snap.contentFingerprint) {
      diagnostics.push(
        generationDiagnostic(
          GENERATION_DIAGNOSTIC_CODES.GENERATION_APPLY_SOURCE_CHANGED,
          "error",
          "Source note changed since planning",
          [String(snap.noteId)]
        )
      );
    }
  }

  const doc = ctx.editContext.scoreDocument;
  const measureIds = new Set(
    (ctx.editContext.measures ?? []).map((m) => String(m.id))
  );
  const staffIds = new Set((doc?.staves ?? []).map((s) => String(s.id)));
  const instrumentAliases = new Set(
    (doc?.instruments ?? []).flatMap((i) =>
      [i.legacyTrackId, i.templateKey, String(i.id)].filter(Boolean).map(String)
    )
  );
  const voiceIds = new Set(
    (ctx.editContext.voiceDefinitions ?? []).map((v) => String(v.id))
  );

  const localIds = new Set<string>();
  for (const note of plan.projection.notes) {
    if (localIds.has(String(note.localId))) {
      diagnostics.push(
        generationDiagnostic(
          GENERATION_DIAGNOSTIC_CODES.GENERATION_PLAN_LOCAL_ID_DUPLICATE,
          "error",
          "Duplicate proposed note localId",
          [String(note.localId)]
        )
      );
    }
    localIds.add(String(note.localId));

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
    if (
      instrumentAliases.size > 0 &&
      !instrumentAliases.has(String(note.instrumentId))
    ) {
      diagnostics.push(
        generationDiagnostic(
          GENERATION_DIAGNOSTIC_CODES.GENERATION_INSTRUMENT_NOT_ALLOWED,
          "error",
          "Destination instrument missing",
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

    if (!rationalToFullScoreInputDuration(note.duration)) {
      diagnostics.push(
        generationDiagnostic(
          GENERATION_DIAGNOSTIC_CODES.GENERATION_APPLY_DURATION_UNSUPPORTED,
          "error",
          "Proposed duration cannot be expressed as Full Score input duration",
          [String(note.localId)]
        )
      );
    }
  }

  for (const mark of plan.projection.marks) {
    if (localIds.has(String(mark.localId))) {
      diagnostics.push(
        generationDiagnostic(
          GENERATION_DIAGNOSTIC_CODES.GENERATION_PLAN_LOCAL_ID_DUPLICATE,
          "error",
          "Duplicate proposed mark localId",
          [String(mark.localId)]
        )
      );
    }
    localIds.add(String(mark.localId));

    if (mark.mark === "articulation") {
      for (const t of mark.targetLocalIds) {
        if (!plan.projection.notes.some((n) => String(n.localId) === String(t))) {
          diagnostics.push(
            generationDiagnostic(
              GENERATION_DIAGNOSTIC_CODES.GENERATION_PROJECTION_DANGLING_MARK,
              "error",
              "Articulation target missing",
              [String(mark.localId), String(t)]
            )
          );
        }
      }
    }
  }

  // requireEmptyDestination: destination instruments must have no notes yet
  if (payload.applyPolicy === "requireEmptyDestination") {
    const destKeys = new Set<string>();
    for (const n of plan.projection.notes) {
      destKeys.add(String(n.instrumentId));
      destKeys.add(String(n.trackId));
    }
    for (const i of doc?.instruments ?? []) {
      const aliases = [i.legacyTrackId, i.templateKey, String(i.id)]
        .filter(Boolean)
        .map(String);
      if (aliases.some((a) => destKeys.has(a))) {
        for (const a of aliases) destKeys.add(a);
      }
    }
    const assignments = ctx.state.noteRouting?.assignments ?? {};
    for (const note of Object.values(assignments)) {
      const staff = doc?.staves?.find((s) => String(s.id) === String(note.staffId));
      const instId = staff ? String(staff.instrumentId) : "";
      if (instId && destKeys.has(instId)) {
        diagnostics.push(
          generationDiagnostic(
            GENERATION_DIAGNOSTIC_CODES.GENERATION_APPLY_DESTINATION_CHANGED,
            "error",
            "Destination is not empty under requireEmptyDestination",
            [instId, String(note.noteId)]
          )
        );
      }
    }
    for (const [trackId, notes] of Object.entries(ctx.state.tracks ?? {})) {
      if (!notes?.length) continue;
      if (destKeys.has(trackId)) {
        diagnostics.push(
          generationDiagnostic(
            GENERATION_DIAGNOSTIC_CODES.GENERATION_APPLY_DESTINATION_CHANGED,
            "error",
            "Destination track is not empty under requireEmptyDestination",
            [trackId]
          )
        );
      }
    }
  }

  if (plan.projection.diagnostics.some((d) => d.severity === "error")) {
    diagnostics.push(
      generationDiagnostic(
        GENERATION_DIAGNOSTIC_CODES.GENERATION_PLAN_NOT_APPLICABLE,
        "error",
        "Projection plan contains error diagnostics",
        []
      )
    );
  }

  const sorted = sortGenerationDiagnostics(diagnostics);
  return {
    ok: sorted.every((d) => d.severity !== "error"),
    diagnostics: sorted,
  };
}
