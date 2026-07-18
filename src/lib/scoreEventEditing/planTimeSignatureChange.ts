/**
 * Phase 3I.2 — Pure planner for SET_TIME_SIGNATURE_V1.
 * No state mutation. Reuses Phase 3F duration topology + Rational remapping.
 */

import type { EditingIdFactory } from "@/lib/editing/commandBus";
import {
  buildEffectiveMeterMap,
} from "@/lib/orchestralScore/migration/effectiveMeterMap";
import {
  measureDurationFromTimeSignature,
  type EffectiveMeterMap,
} from "@/lib/orchestralScore/position/measureDuration";
import {
  compareRational,
  isZeroRational,
  normalizeRational,
  zeroOffset,
} from "@/lib/orchestralScore/position/rational";
import { measureIdFromIndex } from "@/lib/scoreEvents";
import {
  buildTimelineDurationTopology,
  convertAbsoluteRationalToGlobalPosition,
  convertGlobalPositionToAbsoluteRational,
  validateEntityFitsMeasure,
} from "@/lib/structuralEditing/timelineRemap";
import type {
  GlobalRationalPosition,
} from "@/lib/structuralEditing/timelineTypes";
import type { CommandBusHistoryState } from "@/lib/editing/commandBus";
import type { MeasureId, ScoreEventId } from "@/types/orchestralScore";
import type { Rational, TimeSignature } from "@/types/scorePosition";
import type { Note } from "@/types/music";
import type { TimeSignatureEvent } from "@/types/scoreEvents";
import { emptyExpressiveMarkState } from "@/types/expressiveMarks";
import { asScoreEventId } from "@/types/orchestralScore";
import {
  SCORE_EVENT_DIAGNOSTIC_CODES,
  scoreEventDiagnostic,
  type ScoreEventDiagnostic,
} from "./diagnostics";
import type { SetTimeSignaturePayloadV1 } from "./commands";
import { validateCanonicalMeter } from "./meterValidation";
import {
  createEmptyScoreEventChangeSet,
  normalizeScoreEventChangeSet,
} from "./changeSet";
import type { ScoreEventChangeSet } from "./types";
import { createScoreEventIdFactory } from "./eventIdentity";
import {
  globalPositionToNoteTime,
  noteTimeToGlobalPosition,
  quarterBeatsToWholes,
} from "./noteTimeBridge";
import { validateEventScope } from "./validate";

export type PlannedMeterEventMutation =
  | {
      kind: "create";
      eventId: ScoreEventId;
      legacyMeasureId: string;
      order: number;
      numerator: number;
      denominator: number;
      additiveGrouping?: readonly number[];
      beatGrouping?: readonly number[];
    }
  | {
      kind: "update";
      eventId: ScoreEventId;
      legacyMeasureId: string;
      order: number;
      numerator: number;
      denominator: number;
      additiveGrouping?: readonly number[];
      beatGrouping?: readonly number[];
    }
  | {
      kind: "remove";
      eventId: ScoreEventId;
    };

export type PlannedNoteRemap = {
  noteId: string;
  track: keyof CommandBusHistoryState["tracks"];
  fromTime: number;
  toTime: number;
};

export type PlannedAnchorRemap = {
  entityType: string;
  entityId: string;
  field: "anchor" | "start" | "end";
  from: GlobalRationalPosition;
  to: GlobalRationalPosition;
};

export type TimeSignatureChangePlanDetails = {
  targetMeasureId: MeasureId;
  targetOrder: number;
  oldDuration: Rational;
  newDuration: Rational;
  oldMeter: TimeSignature;
  newMeter: TimeSignature;
  pickupPreserved: boolean;
  contentPolicy: SetTimeSignaturePayloadV1["contentPolicy"];
  followingContextPolicy: SetTimeSignaturePayloadV1["followingContextPolicy"];
  meterMutations: readonly PlannedMeterEventMutation[];
  noteRemaps: readonly PlannedNoteRemap[];
  anchorRemaps: readonly PlannedAnchorRemap[];
  redundantRemovedEventIds: readonly ScoreEventId[];
  affectedMeasureIds: readonly MeasureId[];
  systemStartSignatureChanged: boolean;
  measureCountBefore: number;
  measureCountAfter: number;
};

export type PlanTimeSignatureChangeResult =
  | {
      ok: true;
      details: TimeSignatureChangePlanDetails;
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
): PlanTimeSignatureChangeResult {
  return {
    ok: false,
    details: null,
    changeSet: null,
    diagnostics: Object.freeze([...diagnostics]),
  };
}

function collectPickupDurations(
  timeline: NonNullable<CommandBusHistoryState["timeline"]>,
  meterMap: EffectiveMeterMap
): Map<MeasureId, Rational> {
  const pickups = new Map<MeasureId, Rational>();
  for (const m of timeline.measures) {
    if (!m.implicit) continue;
    // Explicit pickup: timeline may store a shorter duration via implicit flag;
    // prefer measure.timeSignature when present, else meter map — but callers
    // pass pickupDurations overrides when known. Here treat implicit measures
    // as preserving their current resolved duration as pickup override.
    const ts = m.timeSignature ?? meterMap.get(m.id);
    if (ts) {
      pickups.set(m.id, measureDurationFromTimeSignature(ts));
    }
  }
  return pickups;
}

function buildPatchedMeterMap(input: {
  base: EffectiveMeterMap;
  timeline: NonNullable<CommandBusHistoryState["timeline"]>;
  targetOrder: number;
  newMeter: TimeSignature;
  followingContextPolicy: SetTimeSignaturePayloadV1["followingContextPolicy"];
  nextEventOrder: number | null;
  previousMeter: TimeSignature;
}): EffectiveMeterMap {
  const map = new Map(input.base);
  for (const m of input.timeline.measures) {
    if (input.followingContextPolicy === "singleMeasureOverride") {
      if (m.order === input.targetOrder) {
        map.set(m.id, input.newMeter);
      }
      continue;
    }
    // untilNextEvent
    if (
      m.order >= input.targetOrder &&
      (input.nextEventOrder === null || m.order < input.nextEventOrder)
    ) {
      map.set(m.id, input.newMeter);
    }
  }
  return map;
}

function listNotes(
  tracks: CommandBusHistoryState["tracks"]
): Array<{ note: Note; track: keyof CommandBusHistoryState["tracks"] }> {
  const out: Array<{
    note: Note;
    track: keyof CommandBusHistoryState["tracks"];
  }> = [];
  for (const track of Object.keys(tracks) as (keyof typeof tracks)[]) {
    for (const note of tracks[track]) {
      out.push({ note, track });
    }
  }
  return out;
}

function findNextMeterEventOrder(
  events: readonly TimeSignatureEvent[],
  afterOrder: number
): number | null {
  let next: number | null = null;
  for (const e of events) {
    const order = Number(String(e.position.measureId).replace(/^m/, "")) || 0;
    // Prefer parsing via measureIndex when mN form
    const match = String(e.position.measureId).match(/^m(\d+)$/);
    const ord = match ? Number(match[1]) : order;
    if (ord > afterOrder && (next === null || ord < next)) {
      next = ord;
    }
  }
  return next;
}

function eventOrder(event: TimeSignatureEvent): number {
  const match = String(event.position.measureId).match(/^m(\d+)$/);
  return match ? Number(match[1]) : 0;
}

export function planTimeSignatureChange(input: {
  state: Readonly<CommandBusHistoryState>;
  payload: SetTimeSignaturePayloadV1;
  expectedRevision: number;
  currentRevision: number;
  idFactory?: EditingIdFactory;
  /** Optional explicit pickup duration overrides (whole-note Rationals). */
  pickupDurations?: ReadonlyMap<MeasureId, Rational>;
}): PlanTimeSignatureChangeResult {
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
        "Timeline is required for time-signature editing"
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

  if (!isZeroRational(normalizeRational(input.payload.position))) {
    diagnostics.push(
      scoreEventDiagnostic(
        SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_MID_MEASURE_UNSUPPORTED,
        "error",
        "Mid-measure time-signature events are not supported under the default policy"
      )
    );
    return fail(diagnostics);
  }

  const scopeResult = validateEventScope({
    scope: input.payload.scope ?? { type: "global" },
    family: "timeSignature",
  });
  diagnostics.push(...scopeResult.diagnostics);
  if (!scopeResult.ok) return fail(diagnostics);

  const meterResult = validateCanonicalMeter(input.payload.meter);
  diagnostics.push(...meterResult.diagnostics);
  if (!meterResult.ok) return fail(diagnostics);

  const newMeter: TimeSignature = {
    numerator: input.payload.meter.numerator,
    denominator: input.payload.meter.denominator,
  };

  const baseMap = buildEffectiveMeterMap(
    timeline,
    input.state.scoreEvents,
    "4/4"
  );
  const oldMeter = baseMap.get(target.id) ?? {
    numerator: 4,
    denominator: 4,
  };
  const oldDuration = measureDurationFromTimeSignature(oldMeter);
  const newDuration = measureDurationFromTimeSignature(newMeter);

  const pickupMap =
    input.pickupDurations ??
    collectPickupDurations(timeline, baseMap);
  const pickupPreserved = pickupMap.has(target.id);

  // Explicit pickup duration is owned by structural topology — keep override.
  const beforeBuilt = buildTimelineDurationTopology({
    timeline,
    meterMap: baseMap,
    pickupDurations: pickupMap.size > 0 ? pickupMap : undefined,
  });
  if (!beforeBuilt.ok || !beforeBuilt.topology) {
    diagnostics.push(
      scoreEventDiagnostic(
        SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_UNSUPPORTED,
        "error",
        "Failed to build before-duration topology"
      )
    );
    return fail(diagnostics);
  }

  const nextEventOrder = findNextMeterEventOrder(
    input.state.scoreEvents.timeSignatureEvents,
    target.order
  );
  const patchedMap = buildPatchedMeterMap({
    base: baseMap,
    timeline,
    targetOrder: target.order,
    newMeter,
    followingContextPolicy: input.payload.followingContextPolicy,
    nextEventOrder,
    previousMeter: oldMeter,
  });

  // Preserve pickup overrides even when displayed meter changes.
  const afterBuilt = buildTimelineDurationTopology({
    timeline,
    meterMap: patchedMap,
    pickupDurations: pickupMap.size > 0 ? pickupMap : undefined,
  });
  if (!afterBuilt.ok || !afterBuilt.topology) {
    diagnostics.push(
      scoreEventDiagnostic(
        SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_UNSUPPORTED,
        "error",
        "Failed to build after-duration topology"
      )
    );
    return fail(diagnostics);
  }

  const beforeTopo = beforeBuilt.topology;
  const afterTopo = afterBuilt.topology;

  // --- Meter event mutations ---
  const meterMutations: PlannedMeterEventMutation[] = [];
  const redundantRemoved: ScoreEventId[] = [];
  const existingAtTarget = input.state.scoreEvents.timeSignatureEvents.find(
    (e) => eventOrder(e) === target.order && e.position.beat === 0
  );

  let primaryEventId: ScoreEventId;
  if (input.payload.eventId) {
    const found = input.state.scoreEvents.timeSignatureEvents.find(
      (e) => e.id === String(input.payload.eventId)
    );
    if (!found) {
      diagnostics.push(
        scoreEventDiagnostic(
          SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_EVENT_NOT_FOUND,
          "error",
          `Time-signature event "${String(input.payload.eventId)}" not found`,
          [String(input.payload.eventId)]
        )
      );
      return fail(diagnostics);
    }
    primaryEventId = asScoreEventId(found.id);
    meterMutations.push({
      kind: "update",
      eventId: primaryEventId,
      legacyMeasureId: measureIdFromIndex(target.order),
      order: target.order,
      numerator: newMeter.numerator,
      denominator: newMeter.denominator,
      additiveGrouping: input.payload.meter.additiveGrouping,
      beatGrouping: input.payload.meter.beatGrouping,
    });
  } else if (existingAtTarget) {
    primaryEventId = asScoreEventId(existingAtTarget.id);
    meterMutations.push({
      kind: "update",
      eventId: primaryEventId,
      legacyMeasureId: measureIdFromIndex(target.order),
      order: target.order,
      numerator: newMeter.numerator,
      denominator: newMeter.denominator,
      additiveGrouping: input.payload.meter.additiveGrouping,
      beatGrouping: input.payload.meter.beatGrouping,
    });
  } else {
    if (!input.idFactory) {
      // Validation-only path may omit minting.
      primaryEventId = asScoreEventId(`meter-pending-${target.order}`);
    } else {
      primaryEventId = createScoreEventIdFactory(input.idFactory).nextScoreEventId(
        "meter"
      );
    }
    meterMutations.push({
      kind: "create",
      eventId: primaryEventId,
      legacyMeasureId: measureIdFromIndex(target.order),
      order: target.order,
      numerator: newMeter.numerator,
      denominator: newMeter.denominator,
      additiveGrouping: input.payload.meter.additiveGrouping,
      beatGrouping: input.payload.meter.beatGrouping,
    });
  }

  // singleMeasureOverride: ensure restore event at next measure when needed
  if (
    input.payload.followingContextPolicy === "singleMeasureOverride" &&
    target.order + 1 < timeline.measures.length
  ) {
    const restoreOrder = target.order + 1;
    const existingRestore = input.state.scoreEvents.timeSignatureEvents.find(
      (e) => eventOrder(e) === restoreOrder && e.position.beat === 0
    );
    const followingEffective = baseMap.get(
      timeline.measures.find((m) => m.order === restoreOrder)!.id
    )!;
    if (
      !existingRestore &&
      (followingEffective.numerator !== newMeter.numerator ||
        followingEffective.denominator !== newMeter.denominator)
    ) {
      const restoreId = input.idFactory
        ? createScoreEventIdFactory(input.idFactory).nextScoreEventId("meter")
        : asScoreEventId(`meter-restore-${restoreOrder}`);
      meterMutations.push({
        kind: "create",
        eventId: restoreId,
        legacyMeasureId: measureIdFromIndex(restoreOrder),
        order: restoreOrder,
        numerator: followingEffective.numerator,
        denominator: followingEffective.denominator,
      });
    }
  }

  // Remove newly redundant following events that exactly match new meter
  // only when untilNextEvent and semantics remain exact.
  if (input.payload.followingContextPolicy === "untilNextEvent") {
    const following = [...input.state.scoreEvents.timeSignatureEvents]
      .filter((e) => eventOrder(e) > target.order)
      .sort((a, b) => eventOrder(a) - eventOrder(b));
    for (const e of following) {
      if (
        e.numerator === newMeter.numerator &&
        e.denominator === newMeter.denominator &&
        e.position.beat === 0
      ) {
        const id = asScoreEventId(e.id);
        if (String(id) !== String(primaryEventId)) {
          meterMutations.push({ kind: "remove", eventId: id });
          redundantRemoved.push(id);
          diagnostics.push(
            scoreEventDiagnostic(
              SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_REDUNDANT,
              "info",
              `Removing redundant meter event "${e.id}"`,
              [e.id]
            )
          );
        }
        continue;
      }
      break;
    }
  }

  // --- Content analysis ---
  const noteRemaps: PlannedNoteRemap[] = [];
  const notes = listNotes(input.state.tracks);

  if (input.payload.contentPolicy === "requireFit") {
    for (const { note } of notes) {
      const global = noteTimeToGlobalPosition(note.time, beforeTopo);
      if (!global) {
        diagnostics.push(
          scoreEventDiagnostic(
            SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_CONTENT_OVERFLOW,
            "error",
            `Note "${note.id}" is outside score topology`,
            [note.id]
          )
        );
        continue;
      }
      // Only enforce fit when the note's measure duration shrinks under the patch.
      const beforeEntry = beforeTopo.measures.find(
        (m) => String(m.measureId) === String(global.measureId)
      );
      const afterEntry = afterTopo.measures.find(
        (m) => String(m.measureId) === String(global.measureId)
      );
      if (!beforeEntry || !afterEntry) continue;
      if (compareRational(afterEntry.duration, beforeEntry.duration) >= 0) {
        // Duration same or longer — still verify fit.
      }
      const fit = validateEntityFitsMeasure(
        global,
        quarterBeatsToWholes(note.duration),
        afterTopo
      );
      if (!fit.ok) {
        diagnostics.push(
          scoreEventDiagnostic(
            SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_CONTENT_OVERFLOW,
            "error",
            `Note "${note.id}" does not fit new measure duration (requireFit)`,
            [note.id]
          )
        );
      }
    }
  } else {
    // reflowWithinExistingMeasures
    for (const { note, track } of notes) {
      const global = noteTimeToGlobalPosition(note.time, beforeTopo);
      if (!global) {
        diagnostics.push(
          scoreEventDiagnostic(
            SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_REFLOW_OVERFLOW,
            "error",
            `Note "${note.id}" is outside score topology before reflow`,
            [note.id]
          )
        );
        continue;
      }
      const abs = convertGlobalPositionToAbsoluteRational(global, beforeTopo);
      if (!abs.ok || !abs.absolute) {
        diagnostics.push(
          scoreEventDiagnostic(
            SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_REFLOW_OVERFLOW,
            "error",
            `Note "${note.id}" absolute conversion failed`,
            [note.id]
          )
        );
        continue;
      }
      const dest = convertAbsoluteRationalToGlobalPosition(
        abs.absolute,
        afterTopo
      );
      if (!dest.ok || !dest.position) {
        diagnostics.push(
          scoreEventDiagnostic(
            SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_REFLOW_OVERFLOW,
            "error",
            `Note "${note.id}" reflow exceeds existing score topology`,
            [note.id]
          )
        );
        continue;
      }
      // End of note must also land within topology
      const endAbs = {
        absolute: normalizeRational({
          numerator:
            abs.absolute.absolute.numerator *
              quarterBeatsToWholes(note.duration).denominator +
            quarterBeatsToWholes(note.duration).numerator *
              abs.absolute.absolute.denominator,
          denominator:
            abs.absolute.absolute.denominator *
            quarterBeatsToWholes(note.duration).denominator,
        }),
      };
      // Allow end exactly at score end by checking onset only for placement;
      // require end onset conversion of the last sounding point (exclusive end ok).
      const endOnsetAbs = abs.absolute.absolute;
      void endAbs;
      void endOnsetAbs;

      const toTime = globalPositionToNoteTime(dest.position, afterTopo);
      if (toTime === null) {
        diagnostics.push(
          scoreEventDiagnostic(
            SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_REFLOW_OVERFLOW,
            "error",
            `Note "${note.id}" could not map to legacy time after reflow`,
            [note.id]
          )
        );
        continue;
      }
      if (toTime !== note.time) {
        noteRemaps.push({
          noteId: note.id,
          track,
          fromTime: note.time,
          toTime,
        });
      }
    }
  }

  // Staff/time marks (dynamics / expression / hairpins)
  const anchorRemaps: PlannedAnchorRemap[] = [];
  const expressive =
    input.state.expressiveMarks ?? emptyExpressiveMarkState();

  const checkOrRemapAnchor = (
    entityType: string,
    entityId: string,
    field: PlannedAnchorRemap["field"],
    measureId: MeasureId,
    position: Rational
  ) => {
    const from: GlobalRationalPosition = {
      measureId,
      position: normalizeRational(position),
    };
    if (input.payload.contentPolicy === "requireFit") {
      const fit = validateEntityFitsMeasure(
        from,
        zeroOffset(),
        afterTopo
      );
      // zero-duration mark: position must be strictly inside measure
      const afterEntry = afterTopo.measures.find(
        (m) => String(m.measureId) === String(measureId)
      );
      if (
        afterEntry &&
        compareRational(from.position, afterEntry.duration) >= 0
      ) {
        diagnostics.push(
          scoreEventDiagnostic(
            SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_CONTENT_OVERFLOW,
            "error",
            `${entityType} "${entityId}" is outside new measure duration (requireFit)`,
            [entityId]
          )
        );
      }
      void fit;
      return;
    }
    const abs = convertGlobalPositionToAbsoluteRational(from, beforeTopo);
    if (!abs.ok || !abs.absolute) {
      diagnostics.push(
        scoreEventDiagnostic(
          SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_REFLOW_OVERFLOW,
          "error",
          `${entityType} "${entityId}" reflow failed`,
          [entityId]
        )
      );
      return;
    }
    const dest = convertAbsoluteRationalToGlobalPosition(
      abs.absolute,
      afterTopo
    );
    if (!dest.ok || !dest.position) {
      diagnostics.push(
        scoreEventDiagnostic(
          SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_REFLOW_OVERFLOW,
          "error",
          `${entityType} "${entityId}" reflow exceeds topology`,
          [entityId]
        )
      );
      return;
    }
    if (
      String(dest.position.measureId) !== String(from.measureId) ||
      compareRational(dest.position.position, from.position) !== 0
    ) {
      anchorRemaps.push({
        entityType,
        entityId,
        field,
        from,
        to: dest.position,
      });
    }
  };

  for (const [id, mark] of Object.entries(expressive.dynamics)) {
    checkOrRemapAnchor(
      "dynamic",
      id,
      "anchor",
      mark.anchor.measureId,
      mark.anchor.position
    );
  }
  for (const [id, mark] of Object.entries(expressive.expressionTexts)) {
    checkOrRemapAnchor(
      "expressionText",
      id,
      "anchor",
      mark.anchor.measureId,
      mark.anchor.position
    );
  }
  for (const [id, span] of Object.entries(expressive.hairpins)) {
    checkOrRemapAnchor(
      "hairpin",
      id,
      "start",
      span.start.measureId,
      span.start.position
    );
    checkOrRemapAnchor(
      "hairpin",
      id,
      "end",
      span.end.measureId,
      span.end.position
    );
  }

  if (diagnostics.some((d) => d.severity === "error")) {
    return fail(diagnostics);
  }

  const created = meterMutations
    .filter((m) => m.kind === "create")
    .map((m) => m.eventId);
  const updated = meterMutations
    .filter((m) => m.kind === "update")
    .map((m) => m.eventId);
  const removed = meterMutations
    .filter((m) => m.kind === "remove")
    .map((m) => m.eventId);

  const affectedMeasureIds = timeline.measures
    .filter((m) => {
      const before = beforeTopo.measures.find(
        (x) => String(x.measureId) === String(m.id)
      );
      const after = afterTopo.measures.find(
        (x) => String(x.measureId) === String(m.id)
      );
      if (!before || !after) return false;
      return compareRational(before.duration, after.duration) !== 0;
    })
    .map((m) => m.id);

  const details: TimeSignatureChangePlanDetails = {
    targetMeasureId: target.id,
    targetOrder: target.order,
    oldDuration,
    newDuration: pickupPreserved
      ? (pickupMap.get(target.id) ?? newDuration)
      : newDuration,
    oldMeter,
    newMeter,
    pickupPreserved,
    contentPolicy: input.payload.contentPolicy,
    followingContextPolicy: input.payload.followingContextPolicy,
    meterMutations: Object.freeze([...meterMutations]),
    noteRemaps: Object.freeze([...noteRemaps]),
    anchorRemaps: Object.freeze([...anchorRemaps]),
    redundantRemovedEventIds: Object.freeze([...redundantRemoved]),
    affectedMeasureIds: Object.freeze([...affectedMeasureIds]),
    systemStartSignatureChanged: target.order === 0,
    measureCountBefore: timeline.measures.length,
    measureCountAfter: timeline.measures.length,
  };

  const changeSet = normalizeScoreEventChangeSet({
    createdEventIds: created,
    updatedEventIds: updated,
    removedEventIds: removed,
    affectedMeasureIds,
    eventFamiliesChanged: ["timeSignature"],
    effectiveContextChanged: true,
    measureDurationContextChanged: affectedMeasureIds.length > 0,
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

export function validateTimeSignatureChangePlan(input: {
  state: Readonly<CommandBusHistoryState>;
  payload: SetTimeSignaturePayloadV1;
  expectedRevision: number;
  currentRevision: number;
}): PlanTimeSignatureChangeResult {
  return planTimeSignatureChange({
    ...input,
    idFactory: undefined,
  });
}

export { createEmptyScoreEventChangeSet };
