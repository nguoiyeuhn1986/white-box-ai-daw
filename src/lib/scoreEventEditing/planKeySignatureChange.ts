/**
 * Phase 3I.3 — Pure planner for SET_KEY_SIGNATURE_V1 / SET_TONALITY_CONTEXT_V1.
 * Does not repitch notes or mutate stored concert pitch.
 */

import type { EditingIdFactory } from "@/lib/editing/commandBus";
import type { CommandBusHistoryState } from "@/lib/editing/commandBus";
import {
  isZeroRational,
  normalizeRational,
} from "@/lib/orchestralScore/position/rational";
import { measureIdFromIndex, measureIndexFromId } from "@/lib/scoreEvents";
import {
  asScoreEventId,
  type MeasureId,
  type ScoreEventId,
} from "@/types/orchestralScore";
import type {
  ChurchModeId,
  KeySignatureEvent,
  KeySpellingPolicy,
} from "@/types/scoreEvents";
import {
  SCORE_EVENT_DIAGNOSTIC_CODES,
  scoreEventDiagnostic,
  type ScoreEventDiagnostic,
} from "./diagnostics";
import type {
  SetKeySignaturePayloadV1,
  SetTonalityContextPayloadV1,
} from "./commands";
import { normalizeScoreEventChangeSet } from "./changeSet";
import type { ScoreEventChangeSet } from "./types";
import { createScoreEventIdFactory } from "./eventIdentity";
import { validateCanonicalKey } from "./keyValidation";
import { validateEventScope } from "./validate";

export type KeyCommandFamily = "keySignature" | "tonalityContext";

export type PlannedKeyEventMutation =
  | {
      kind: "create" | "update";
      eventId: ScoreEventId;
      legacyMeasureId: string;
      order: number;
      key: string;
      mode: KeySignatureEvent["mode"];
      fifths: number;
      keyless: boolean;
      churchMode?: ChurchModeId;
      spellingPolicy: KeySpellingPolicy;
      customScaleId?: string;
    }
  | { kind: "remove"; eventId: ScoreEventId };

export type KeySignatureChangePlanDetails = {
  family: KeyCommandFamily;
  targetMeasureId: MeasureId;
  targetOrder: number;
  mutation: PlannedKeyEventMutation & { kind: "create" | "update" };
  notePitchesUnchanged: true;
  noteTimingUnchanged: true;
  accidentalContextInvalidated: boolean;
  systemStartSignatureChanged: boolean;
  courtesyDerivedOnly: true;
};

export type PlanKeySignatureChangeResult =
  | {
      ok: true;
      details: KeySignatureChangePlanDetails;
      changeSet: ScoreEventChangeSet;
      diagnostics: readonly ScoreEventDiagnostic[];
    }
  | {
      ok: false;
      details: null;
      changeSet: null;
      diagnostics: readonly ScoreEventDiagnostic[];
    };

function fail(
  diagnostics: ScoreEventDiagnostic[]
): PlanKeySignatureChangeResult {
  return {
    ok: false,
    details: null,
    changeSet: null,
    diagnostics: Object.freeze([...diagnostics]),
  };
}

function eventOrder(event: KeySignatureEvent): number {
  return measureIndexFromId(event.position.measureId);
}

export type KeySignatureSetPayload =
  | SetKeySignaturePayloadV1
  | SetTonalityContextPayloadV1;

export function planKeySignatureChange(input: {
  state: Readonly<CommandBusHistoryState>;
  payload: KeySignatureSetPayload;
  family: KeyCommandFamily;
  expectedRevision: number;
  currentRevision: number;
  idFactory?: EditingIdFactory;
}): PlanKeySignatureChangeResult {
  const diagnostics: ScoreEventDiagnostic[] = [];

  if (input.expectedRevision !== input.currentRevision) {
    diagnostics.push(
      scoreEventDiagnostic(
        SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_REVISION_CONFLICT,
        "error",
        `expectedRevision ${input.expectedRevision} !== current ${input.currentRevision}`
      )
    );
    return fail(diagnostics);
  }

  const timeline = input.state.timeline;
  if (!timeline || timeline.measures.length === 0) {
    diagnostics.push(
      scoreEventDiagnostic(
        SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_TARGET_MEASURE_NOT_FOUND,
        "error",
        "Timeline is required for key-signature editing"
      )
    );
    return fail(diagnostics);
  }

  const target = timeline.measures.find(
    (m) => String(m.id) === String(input.payload.measureId)
  );
  if (!target) {
    diagnostics.push(
      scoreEventDiagnostic(
        SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_TARGET_MEASURE_NOT_FOUND,
        "error",
        `Measure "${String(input.payload.measureId)}" not found`,
        [String(input.payload.measureId)]
      )
    );
    return fail(diagnostics);
  }

  // Mid-measure key changes: model allows Rational anchors, but renderers only
  // display measure-start keys — reject under default policy (document limitation).
  if (!isZeroRational(normalizeRational(input.payload.position))) {
    diagnostics.push(
      scoreEventDiagnostic(
        SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_MID_MEASURE_UNSUPPORTED,
        "error",
        "Mid-measure key-signature events are not supported under the default engraving policy"
      )
    );
    return fail(diagnostics);
  }

  const scopeResult = validateEventScope({
    scope: input.payload.scope ?? { type: "global" },
    family: "keySignature",
  });
  diagnostics.push(...scopeResult.diagnostics);
  if (!scopeResult.ok) return fail(diagnostics);

  const tonalityPayload = input.payload as SetTonalityContextPayloadV1;
  const validated = validateCanonicalKey({
    key: input.payload.key,
    mode: input.payload.mode,
    fifths: input.payload.fifths,
    keyless: input.payload.keyless,
    churchMode: tonalityPayload.churchMode,
    spellingPolicy: input.payload.spellingPolicy,
    customScaleId: tonalityPayload.customScaleId,
  });
  diagnostics.push(...validated.diagnostics);
  if (!validated.ok || !validated.resolved) return fail(diagnostics);

  const resolved = validated.resolved;
  const events = input.state.scoreEvents.keySignatureEvents;
  const existingAtTarget = events.find(
    (e) => eventOrder(e) === target.order && e.position.beat === 0
  );
  const duplicatePolicy = input.payload.duplicateAnchorPolicy ?? "update";

  if (
    duplicatePolicy === "reject" &&
    existingAtTarget &&
    (!input.payload.eventId ||
      String(input.payload.eventId) !== existingAtTarget.id)
  ) {
    diagnostics.push(
      scoreEventDiagnostic(
        SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_CONFLICT,
        "error",
        `Key event already exists at measure order ${target.order}`,
        [existingAtTarget.id]
      )
    );
    return fail(diagnostics);
  }

  let mutation: PlannedKeyEventMutation & { kind: "create" | "update" };

  if (input.payload.eventId) {
    const found = events.find((e) => e.id === String(input.payload.eventId));
    if (!found) {
      diagnostics.push(
        scoreEventDiagnostic(
          SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_EVENT_NOT_FOUND,
          "error",
          `Key-signature event "${String(input.payload.eventId)}" not found`,
          [String(input.payload.eventId)]
        )
      );
      return fail(diagnostics);
    }
    if (
      existingAtTarget &&
      existingAtTarget.id !== found.id &&
      duplicatePolicy === "reject"
    ) {
      diagnostics.push(
        scoreEventDiagnostic(
          SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_CONFLICT,
          "error",
          "Same-anchor key event conflict",
          [existingAtTarget.id, found.id]
        )
      );
      return fail(diagnostics);
    }
    mutation = {
      kind: "update",
      eventId: asScoreEventId(found.id),
      legacyMeasureId: measureIdFromIndex(target.order),
      order: target.order,
      key: resolved.key,
      mode: resolved.mode,
      fifths: resolved.fifths,
      keyless: resolved.keyless,
      churchMode: resolved.churchMode,
      spellingPolicy: resolved.spellingPolicy,
      customScaleId: resolved.customScaleId,
    };
  } else if (existingAtTarget) {
    mutation = {
      kind: "update",
      eventId: asScoreEventId(existingAtTarget.id),
      legacyMeasureId: measureIdFromIndex(target.order),
      order: target.order,
      key: resolved.key,
      mode: resolved.mode,
      fifths: resolved.fifths,
      keyless: resolved.keyless,
      churchMode: resolved.churchMode,
      spellingPolicy: resolved.spellingPolicy,
      customScaleId: resolved.customScaleId,
    };
  } else {
    const eventId = input.idFactory
      ? createScoreEventIdFactory(input.idFactory).nextScoreEventId("key")
      : asScoreEventId(`key-pending-${target.order}`);
    mutation = {
      kind: "create",
      eventId,
      legacyMeasureId: measureIdFromIndex(target.order),
      order: target.order,
      key: resolved.key,
      mode: resolved.mode,
      fifths: resolved.fifths,
      keyless: resolved.keyless,
      churchMode: resolved.churchMode,
      spellingPolicy: resolved.spellingPolicy,
      customScaleId: resolved.customScaleId,
    };
  }

  const details: KeySignatureChangePlanDetails = {
    family: input.family,
    targetMeasureId: target.id,
    targetOrder: target.order,
    mutation,
    notePitchesUnchanged: true,
    noteTimingUnchanged: true,
    accidentalContextInvalidated: true,
    systemStartSignatureChanged: target.order === 0,
    courtesyDerivedOnly: true,
  };

  const changeSet = normalizeScoreEventChangeSet({
    createdEventIds: mutation.kind === "create" ? [mutation.eventId] : [],
    updatedEventIds: mutation.kind === "update" ? [mutation.eventId] : [],
    affectedMeasureIds: [target.id],
    eventFamiliesChanged: ["keySignature"],
    effectiveContextChanged: true,
    systemStartSignatureChanged: details.systemStartSignatureChanged,
    spacingLayoutContextChanged: true,
  });

  return {
    ok: true,
    details: Object.freeze(details),
    changeSet,
    diagnostics: Object.freeze(diagnostics),
  };
}
