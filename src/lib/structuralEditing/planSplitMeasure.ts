/**
 * Phase 3F.5 — Pure planner for SPLIT_MEASURE_V1.
 *
 * ID policy: preserve the original MeasureId for the left (first) fragment;
 * mint a new MeasureId for the right (second) fragment.
 */

import type { EditingIdFactory } from "@/lib/editing/commandBus";
import type { CommandBusHistoryState } from "@/lib/editing/commandBus";
import {
  compareRational,
  isNegativeRational,
  isZeroRational,
  normalizeRational,
  subtractRational,
} from "@/lib/orchestralScore/position/rational";
import {
  measureDurationFromTimeSignature,
  type EffectiveMeterMap,
} from "@/lib/orchestralScore/position/measureDuration";
import type {
  InstrumentId,
  MeasureId,
  NoteId,
  StaffId,
} from "@/types/orchestralScore";
import type { Note, Tracks } from "@/types/music";
import type { Rational, TimeSignature } from "@/types/scorePosition";
import type { MeasureDefinition } from "@/types/scoreTimeline";
import { emptyExpressiveMarkState } from "@/types/expressiveMarks";
import { emptyPerformanceMarkState } from "@/types/performanceMarks";
import {
  STRUCTURAL_DIAGNOSTIC_CODES,
  structuralDiagnostic,
  type StructuralEditDiagnostic,
} from "./diagnostics";
import { SPLIT_JOIN_DIAGNOSTIC_CODES } from "./splitJoinDiagnostics";
import { createStructuralMeasureIdFactory } from "./measureIdentity";
import {
  findTopologyMeasure,
  snapshotMeasureTopology,
  validateMeasureTopology,
  validateStructuralMeasureTarget,
} from "./measureTopology";
import {
  normalizeStructuralEditChangeSet,
  structuralChangeSetFromPlan,
} from "./structuralChangeSet";
import { normalizeStructuralEditPlan } from "./structuralPlan";
import type {
  StructuralEditChangeSet,
  StructuralEditPlan,
  StructuralTimelineRemapEntry,
} from "./types";
import {
  deriveRepresentableMeter,
  durationAsExplicitMeter,
  rationalToQuarterBeats,
} from "./splitJoinMeter";

export type SplitMeasureMeterPolicy =
  | "preserveExplicitDurations"
  | "deriveValidMeters";

export type SplitMeasureCommandPayloadV1 = {
  measureId: MeasureId;
  splitPosition: Rational;
  meterPolicy: SplitMeasureMeterPolicy;
};

export type SplitAnchorRemap = {
  entityType: string;
  entityId: string;
  sourceMeasureId: MeasureId;
  sourcePosition: Rational;
  destinationMeasureId: MeasureId;
  destinationPosition: Rational;
};

export type SplitMeasurePlanDetails = {
  splitOrder: number;
  preservedMeasureId: MeasureId;
  createdMeasureId: MeasureId;
  splitPosition: Rational;
  leftDuration: Rational;
  rightDuration: Rational;
  leftTimeSignature: TimeSignature;
  rightTimeSignature: TimeSignature;
  leftMeasure: MeasureDefinition;
  rightMeasure: MeasureDefinition;
  meterPolicy: SplitMeasureMeterPolicy;
  previousOrdersByMeasureId: Readonly<Record<string, number>>;
  nextOrdersByMeasureId: Readonly<Record<string, number>>;
  noteIdsCrossing: readonly NoteId[];
  anchorRemaps: readonly SplitAnchorRemap[];
  instrumentIds: readonly InstrumentId[];
  staffIds: readonly StaffId[];
};

export type SplitMeasurePlanResult =
  | {
      ok: true;
      plan: StructuralEditPlan;
      changeSet: StructuralEditChangeSet;
      details: SplitMeasurePlanDetails;
      diagnostics: readonly StructuralEditDiagnostic[];
    }
  | {
      ok: false;
      plan: null;
      changeSet: null;
      details: null;
      diagnostics: readonly StructuralEditDiagnostic[];
    };

function allNotes(tracks: Tracks): Note[] {
  return [
    ...tracks.strings,
    ...tracks.woodwinds,
    ...tracks.brass,
    ...tracks.percussion,
  ];
}

function resolveMeasureDuration(
  measureId: MeasureId,
  def: MeasureDefinition | undefined,
  meterMap: EffectiveMeterMap | undefined
): Rational {
  // Prefer explicit measure metadata from the structural timeline; fall back
  // to effective meter map / default 4/4.
  const ts =
    def?.timeSignature ??
    meterMap?.get(measureId) ?? { numerator: 4, denominator: 4 };
  return measureDurationFromTimeSignature(ts);
}

function resolveFragmentMeter(
  duration: Rational,
  policy: SplitMeasureMeterPolicy,
  diagnostics: StructuralEditDiagnostic[]
): TimeSignature | null {
  if (policy === "deriveValidMeters") {
    const derived = deriveRepresentableMeter(duration);
    if (!derived) {
      diagnostics.push(
        structuralDiagnostic(
          SPLIT_JOIN_DIAGNOSTIC_CODES.SPLIT_METER_POLICY_UNSUPPORTED,
          "error",
          "deriveValidMeters could not represent split fragment duration"
        )
      );
      return null;
    }
    return derived;
  }
  // preserveExplicitDurations — encode duration as an explicit meter fraction
  return durationAsExplicitMeter(duration);
}

/**
 * Validation-only (no ID minting).
 */
export function validateSplitMeasurePlan(input: {
  state: Readonly<CommandBusHistoryState>;
  command: {
    payload: SplitMeasureCommandPayloadV1;
    expectedRevision?: number;
  };
  context: {
    currentRevision: number;
    measureBeats?: number;
    meterMap?: EffectiveMeterMap;
  };
}): { ok: boolean; diagnostics: readonly StructuralEditDiagnostic[] } {
  const diagnostics: StructuralEditDiagnostic[] = [];
  if (
    input.command.expectedRevision !== undefined &&
    input.command.expectedRevision !== input.context.currentRevision
  ) {
    diagnostics.push(
      structuralDiagnostic(
        STRUCTURAL_DIAGNOSTIC_CODES.STRUCTURAL_REVISION_CONFLICT,
        "error",
        `expectedRevision ${String(input.command.expectedRevision)} does not match current revision ${String(input.context.currentRevision)}`
      )
    );
    return { ok: false, diagnostics };
  }

  const measures = input.state.timeline?.measures ?? [];
  const topology = snapshotMeasureTopology(
    measures.map((m) => ({
      measureId: m.id,
      order: m.order,
      implicit: m.implicit,
      timeSignature: m.timeSignature,
    }))
  );
  diagnostics.push(...validateMeasureTopology(topology).diagnostics);
  const target = validateStructuralMeasureTarget(
    { measureId: input.command.payload.measureId },
    topology
  );
  diagnostics.push(...target.diagnostics);
  if (!target.ok) return { ok: false, diagnostics };

  const entry = findTopologyMeasure(topology, input.command.payload.measureId)!;
  const def = measures.find(
    (m) => String(m.id) === String(input.command.payload.measureId)
  );
  const duration = resolveMeasureDuration(
    input.command.payload.measureId,
    def,
    input.context.meterMap
  );

  let splitPos: Rational;
  try {
    splitPos = normalizeRational(input.command.payload.splitPosition);
  } catch {
    diagnostics.push(
      structuralDiagnostic(
        SPLIT_JOIN_DIAGNOSTIC_CODES.SPLIT_POSITION_INVALID,
        "error",
        "splitPosition must be a stable Rational"
      )
    );
    return { ok: false, diagnostics };
  }

  if (
    isNegativeRational(splitPos) ||
    isZeroRational(splitPos) ||
    compareRational(splitPos, duration) >= 0
  ) {
    diagnostics.push(
      structuralDiagnostic(
        SPLIT_JOIN_DIAGNOSTIC_CODES.SPLIT_POSITION_INVALID,
        "error",
        "splitPosition must be strictly inside the measure"
      )
    );
    return { ok: false, diagnostics };
  }

  const measureBeats = input.context.measureBeats ?? 4;
  const splitOrder = entry.order;
  const measureStart = splitOrder * measureBeats;
  const splitBeats = rationalToQuarterBeats(splitPos);
  const durationBeats = rationalToQuarterBeats(duration);

  for (const note of allNotes(input.state.tracks)) {
    const onset = note.time;
    const end = note.time + note.duration;
    const inMeasure =
      onset >= measureStart - 1e-9 &&
      onset < measureStart + durationBeats - 1e-9;
    if (!inMeasure) continue;
    const relative = onset - measureStart;
    if (relative < splitBeats - 1e-9 && end > measureStart + splitBeats + 1e-9) {
      diagnostics.push(
        structuralDiagnostic(
          SPLIT_JOIN_DIAGNOSTIC_CODES.SPLIT_NOTE_CROSSES_BOUNDARY,
          "error",
          `Note "${note.id}" crosses the split boundary`,
          [String(note.id)]
        )
      );
    }
  }

  const leftDur = splitPos;
  const rightDur = subtractRational(duration, splitPos);
  resolveFragmentMeter(
    leftDur,
    input.command.payload.meterPolicy,
    diagnostics
  );
  resolveFragmentMeter(
    rightDur,
    input.command.payload.meterPolicy,
    diagnostics
  );

  return {
    ok: !diagnostics.some((d) => d.severity === "error"),
    diagnostics,
  };
}

export function planSplitMeasure(input: {
  state: Readonly<CommandBusHistoryState>;
  command: {
    payload: SplitMeasureCommandPayloadV1;
    expectedRevision?: number;
  };
  context: {
    idFactory: EditingIdFactory;
    currentRevision: number;
    measureBeats?: number;
    meterMap?: EffectiveMeterMap;
    instrumentIds?: readonly InstrumentId[];
    staffIds?: readonly StaffId[];
  };
}): SplitMeasurePlanResult {
  const validated = validateSplitMeasurePlan(input);
  if (!validated.ok) {
    return {
      ok: false,
      plan: null,
      changeSet: null,
      details: null,
      diagnostics: validated.diagnostics,
    };
  }

  const diagnostics: StructuralEditDiagnostic[] = [...validated.diagnostics];
  const measures = input.state.timeline?.measures ?? [];
  const measureId = input.command.payload.measureId;
  const def = measures.find((m) => String(m.id) === String(measureId))!;
  const splitOrder = def.order;
  const duration = resolveMeasureDuration(
    measureId,
    def,
    input.context.meterMap
  );
  const splitPos = normalizeRational(input.command.payload.splitPosition);
  const leftDuration = splitPos;
  const rightDuration = subtractRational(duration, splitPos);
  const leftTs = resolveFragmentMeter(
    leftDuration,
    input.command.payload.meterPolicy,
    diagnostics
  );
  const rightTs = resolveFragmentMeter(
    rightDuration,
    input.command.payload.meterPolicy,
    diagnostics
  );
  if (!leftTs || !rightTs) {
    return {
      ok: false,
      plan: null,
      changeSet: null,
      details: null,
      diagnostics,
    };
  }

  const createdMeasureId = createStructuralMeasureIdFactory(
    input.context.idFactory
  ).nextMeasureId();

  const leftMeasure: MeasureDefinition = {
    ...def,
    id: measureId,
    order: splitOrder,
    timeSignature: leftTs,
    implicit: input.command.payload.meterPolicy === "preserveExplicitDurations",
  };
  const rightMeasure: MeasureDefinition = {
    id: createdMeasureId,
    order: splitOrder + 1,
    implicit: input.command.payload.meterPolicy === "preserveExplicitDurations",
    timeSignature: rightTs,
  };

  const previousOrdersByMeasureId: Record<string, number> = {};
  const nextOrdersByMeasureId: Record<string, number> = {};
  const reordered: MeasureId[] = [];
  for (const m of measures) {
    previousOrdersByMeasureId[String(m.id)] = m.order;
    if (String(m.id) === String(measureId)) {
      nextOrdersByMeasureId[String(m.id)] = splitOrder;
      continue;
    }
    const nextOrder = m.order > splitOrder ? m.order + 1 : m.order;
    nextOrdersByMeasureId[String(m.id)] = nextOrder;
    if (nextOrder !== m.order) reordered.push(m.id);
  }
  nextOrdersByMeasureId[String(createdMeasureId)] = splitOrder + 1;

  const measureBeats = input.context.measureBeats ?? 4;
  const measureStart = splitOrder * measureBeats;
  const splitBeats = rationalToQuarterBeats(splitPos);
  const durationBeats = rationalToQuarterBeats(duration);
  const noteIdsCrossing: NoteId[] = [];
  // Crossing already rejected in validate; keep empty list for details.

  const anchorRemaps: SplitAnchorRemap[] = [];
  const expressive = input.state.expressiveMarks ?? emptyExpressiveMarkState();
  const performance =
    input.state.performanceMarks ?? emptyPerformanceMarkState();

  const maybeRemapAnchor = (
    entityType: string,
    entityId: string,
    anchorMeasureId: MeasureId,
    position: Rational
  ) => {
    if (String(anchorMeasureId) !== String(measureId)) return;
    const p = normalizeRational(position);
    if (compareRational(p, splitPos) < 0) {
      anchorRemaps.push({
        entityType,
        entityId,
        sourceMeasureId: measureId,
        sourcePosition: p,
        destinationMeasureId: measureId,
        destinationPosition: p,
      });
      return;
    }
    // At or after split → right fragment, relative to split.
    anchorRemaps.push({
      entityType,
      entityId,
      sourceMeasureId: measureId,
      sourcePosition: p,
      destinationMeasureId: createdMeasureId,
      destinationPosition: subtractRational(p, splitPos),
    });
  };

  for (const [id, mark] of Object.entries(expressive.dynamics)) {
    maybeRemapAnchor("dynamic", id, mark.anchor.measureId, mark.anchor.position);
  }
  for (const [id, mark] of Object.entries(expressive.expressionTexts)) {
    maybeRemapAnchor(
      "expressionText",
      id,
      mark.anchor.measureId,
      mark.anchor.position
    );
  }
  for (const [id, span] of Object.entries(expressive.hairpins)) {
    maybeRemapAnchor("hairpin-start", id, span.start.measureId, span.start.position);
    maybeRemapAnchor("hairpin-end", id, span.end.measureId, span.end.position);
  }
  for (const [id, span] of Object.entries(performance.pedals)) {
    maybeRemapAnchor("pedal-start", id, span.start.measureId, span.start.position);
    maybeRemapAnchor("pedal-end", id, span.end.measureId, span.end.position);
  }
  for (const [id, span] of Object.entries(performance.ottavas)) {
    maybeRemapAnchor("ottava-start", id, span.start.measureId, span.start.position);
    maybeRemapAnchor("ottava-end", id, span.end.measureId, span.end.position);
  }

  // Classify notes for documentation in remaps (absolute time unchanged).
  for (const note of allNotes(input.state.tracks)) {
    const onset = note.time;
    const inMeasure =
      onset >= measureStart - 1e-9 &&
      onset < measureStart + durationBeats - 1e-9;
    if (!inMeasure) continue;
    const relative = onset - measureStart;
    if (relative + 1e-9 >= splitBeats) {
      // Moves to right fragment conceptually; absolute time preserved.
      void note;
    }
  }

  const timelineRemap: StructuralTimelineRemapEntry[] = [
    {
      entityType: "measure",
      entityId: String(measureId),
      sourceMeasureId: measureId,
      sourcePosition: normalizeRational({ numerator: 0, denominator: 1 }),
      destinationMeasureId: measureId,
      destinationPosition: normalizeRational({ numerator: 0, denominator: 1 }),
      action: "preserve",
    },
    {
      entityType: "measure",
      entityId: String(createdMeasureId),
      sourceMeasureId: measureId,
      sourcePosition: splitPos,
      destinationMeasureId: createdMeasureId,
      destinationPosition: normalizeRational({ numerator: 0, denominator: 1 }),
      action: "split",
    },
  ];

  const normalized = normalizeStructuralEditPlan({
    kind: "splitMeasure",
    affectedMeasureIds: [
      measureId,
      createdMeasureId,
      ...reordered,
    ],
    createdMeasureIds: [createdMeasureId],
    removedMeasureIds: [],
    measureIdMap: { [String(measureId)]: measureId },
    timelineRemap,
    diagnostics,
  });

  if (!normalized.ok || !normalized.plan) {
    return {
      ok: false,
      plan: null,
      changeSet: null,
      details: null,
      diagnostics: normalized.diagnostics,
    };
  }

  const instrumentIds = input.context.instrumentIds ?? [];
  const staffIds = input.context.staffIds ?? [];
  const changeSet = normalizeStructuralEditChangeSet({
    ...structuralChangeSetFromPlan(normalized.plan, {
      meterTopologyChanged: true,
      relationSpanRemapRequired: anchorRemaps.length > 0,
    }),
    instrumentIds,
    staffIds,
    createdMeasureIds: [createdMeasureId],
    reorderedMeasureIds: reordered,
    affectedMeasureRange: [measureId, createdMeasureId, ...reordered],
    timelineTopologyChanged: true,
    meterTopologyChanged: true,
    relationSpanRemapRequired: anchorRemaps.length > 0,
    systemTopologyInvalidationRequired: true,
  });

  const details: SplitMeasurePlanDetails = Object.freeze({
    splitOrder,
    preservedMeasureId: measureId,
    createdMeasureId,
    splitPosition: Object.freeze({ ...splitPos }),
    leftDuration: Object.freeze({ ...leftDuration }),
    rightDuration: Object.freeze({ ...rightDuration }),
    leftTimeSignature: Object.freeze({ ...leftTs }),
    rightTimeSignature: Object.freeze({ ...rightTs }),
    leftMeasure: Object.freeze({ ...leftMeasure }),
    rightMeasure: Object.freeze({ ...rightMeasure }),
    meterPolicy: input.command.payload.meterPolicy,
    previousOrdersByMeasureId: Object.freeze({ ...previousOrdersByMeasureId }),
    nextOrdersByMeasureId: Object.freeze({ ...nextOrdersByMeasureId }),
    noteIdsCrossing: Object.freeze(noteIdsCrossing),
    anchorRemaps: Object.freeze(
      anchorRemaps.map((a) => Object.freeze({ ...a }))
    ),
    instrumentIds: Object.freeze([...instrumentIds]),
    staffIds: Object.freeze([...staffIds]),
  });

  return {
    ok: true,
    plan: normalized.plan,
    changeSet,
    details,
    diagnostics: Object.freeze([...normalized.diagnostics]),
  };
}
