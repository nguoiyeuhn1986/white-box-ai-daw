/**
 * Phase 3F.5 — Pure planner for JOIN_MEASURES_V1.
 *
 * ID policy: preserve firstMeasureId for the combined measure;
 * remove secondMeasureId from topology.
 */

import type { EditingIdFactory } from "@/lib/editing/commandBus";
import type { CommandBusHistoryState } from "@/lib/editing/commandBus";
import {
  measureDurationFromTimeSignature,
  type EffectiveMeterMap,
} from "@/lib/orchestralScore/position/measureDuration";
import {
  addRational,
  normalizeRational,
} from "@/lib/orchestralScore/position/rational";
import type {
  InstrumentId,
  MeasureId,
  StaffId,
} from "@/types/orchestralScore";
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
} from "./splitJoinMeter";
import type { SplitAnchorRemap } from "./planSplitMeasure";

export type JoinMeasuresMeterPolicy =
  | "explicitCombinedDuration"
  | "deriveMeterWhenRepresentable";

export type JoinMeasuresCommandPayloadV1 = {
  firstMeasureId: MeasureId;
  secondMeasureId: MeasureId;
  meterPolicy: JoinMeasuresMeterPolicy;
};

export type JoinMeasuresPlanDetails = {
  firstOrder: number;
  firstMeasureId: MeasureId;
  removedMeasureId: MeasureId;
  firstDuration: Rational;
  secondDuration: Rational;
  combinedDuration: Rational;
  combinedTimeSignature: TimeSignature;
  combinedMeasure: MeasureDefinition;
  meterPolicy: JoinMeasuresMeterPolicy;
  previousOrdersByMeasureId: Readonly<Record<string, number>>;
  nextOrdersByMeasureId: Readonly<Record<string, number>>;
  anchorRemaps: readonly SplitAnchorRemap[];
  instrumentIds: readonly InstrumentId[];
  staffIds: readonly StaffId[];
};

export type JoinMeasuresPlanResult =
  | {
      ok: true;
      plan: StructuralEditPlan;
      changeSet: StructuralEditChangeSet;
      details: JoinMeasuresPlanDetails;
      diagnostics: readonly StructuralEditDiagnostic[];
    }
  | {
      ok: false;
      plan: null;
      changeSet: null;
      details: null;
      diagnostics: readonly StructuralEditDiagnostic[];
    };

function resolveDuration(
  measureId: MeasureId,
  def: MeasureDefinition | undefined,
  meterMap: EffectiveMeterMap | undefined
): Rational {
  const ts =
    def?.timeSignature ??
    meterMap?.get(measureId) ?? { numerator: 4, denominator: 4 };
  return measureDurationFromTimeSignature(ts);
}

export function validateJoinMeasuresPlan(input: {
  state: Readonly<CommandBusHistoryState>;
  command: {
    payload: JoinMeasuresCommandPayloadV1;
    expectedRevision?: number;
  };
  context: {
    currentRevision: number;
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

  const firstTarget = validateStructuralMeasureTarget(
    { measureId: input.command.payload.firstMeasureId },
    topology
  );
  const secondTarget = validateStructuralMeasureTarget(
    { measureId: input.command.payload.secondMeasureId },
    topology
  );
  diagnostics.push(...firstTarget.diagnostics, ...secondTarget.diagnostics);
  if (!firstTarget.ok || !secondTarget.ok) {
    return { ok: false, diagnostics };
  }

  const first = findTopologyMeasure(
    topology,
    input.command.payload.firstMeasureId
  )!;
  const second = findTopologyMeasure(
    topology,
    input.command.payload.secondMeasureId
  )!;

  if (second.order !== first.order + 1) {
    diagnostics.push(
      structuralDiagnostic(
        SPLIT_JOIN_DIAGNOSTIC_CODES.JOIN_MEASURES_NOT_ADJACENT,
        "error",
        "Join requires adjacent measures (second must immediately follow first)",
        [
          String(input.command.payload.firstMeasureId),
          String(input.command.payload.secondMeasureId),
        ]
      )
    );
  }

  const firstDef = measures.find(
    (m) => String(m.id) === String(input.command.payload.firstMeasureId)
  );
  const secondDef = measures.find(
    (m) => String(m.id) === String(input.command.payload.secondMeasureId)
  );
  const combined = addRational(
    resolveDuration(
      input.command.payload.firstMeasureId,
      firstDef,
      input.context.meterMap
    ),
    resolveDuration(
      input.command.payload.secondMeasureId,
      secondDef,
      input.context.meterMap
    )
  );

  if (input.command.payload.meterPolicy === "deriveMeterWhenRepresentable") {
    if (!deriveRepresentableMeter(combined)) {
      diagnostics.push(
        structuralDiagnostic(
          SPLIT_JOIN_DIAGNOSTIC_CODES.JOIN_DURATION_UNREPRESENTABLE,
          "error",
          "Combined duration cannot be represented as a common meter"
        )
      );
    }
  }

  return {
    ok: !diagnostics.some((d) => d.severity === "error"),
    diagnostics,
  };
}

export function planJoinMeasures(input: {
  state: Readonly<CommandBusHistoryState>;
  command: {
    payload: JoinMeasuresCommandPayloadV1;
    expectedRevision?: number;
  };
  context: {
    idFactory: EditingIdFactory;
    currentRevision: number;
    meterMap?: EffectiveMeterMap;
    instrumentIds?: readonly InstrumentId[];
    staffIds?: readonly StaffId[];
  };
}): JoinMeasuresPlanResult {
  const validated = validateJoinMeasuresPlan(input);
  if (!validated.ok) {
    return {
      ok: false,
      plan: null,
      changeSet: null,
      details: null,
      diagnostics: validated.diagnostics,
    };
  }

  // idFactory reserved for future meter-event minting; join does not mint measures.
  void input.context.idFactory;

  const diagnostics: StructuralEditDiagnostic[] = [...validated.diagnostics];
  const measures = input.state.timeline?.measures ?? [];
  const firstId = input.command.payload.firstMeasureId;
  const secondId = input.command.payload.secondMeasureId;
  const firstDef = measures.find((m) => String(m.id) === String(firstId))!;
  const secondDef = measures.find((m) => String(m.id) === String(secondId))!;
  const firstOrder = firstDef.order;
  const firstDuration = resolveDuration(
    firstId,
    firstDef,
    input.context.meterMap
  );
  const secondDuration = resolveDuration(
    secondId,
    secondDef,
    input.context.meterMap
  );
  const combinedDuration = addRational(firstDuration, secondDuration);

  let combinedTs: TimeSignature;
  if (input.command.payload.meterPolicy === "deriveMeterWhenRepresentable") {
    const derived = deriveRepresentableMeter(combinedDuration);
    if (!derived) {
      diagnostics.push(
        structuralDiagnostic(
          SPLIT_JOIN_DIAGNOSTIC_CODES.JOIN_DURATION_UNREPRESENTABLE,
          "error",
          "Combined duration cannot be represented as a common meter"
        )
      );
      return {
        ok: false,
        plan: null,
        changeSet: null,
        details: null,
        diagnostics,
      };
    }
    combinedTs = derived;
  } else {
    combinedTs = durationAsExplicitMeter(combinedDuration);
  }

  const combinedMeasure: MeasureDefinition = {
    ...firstDef,
    id: firstId,
    order: firstOrder,
    timeSignature: combinedTs,
    implicit:
      input.command.payload.meterPolicy === "explicitCombinedDuration",
  };

  const previousOrdersByMeasureId: Record<string, number> = {};
  const nextOrdersByMeasureId: Record<string, number> = {};
  const reordered: MeasureId[] = [];
  for (const m of measures) {
    previousOrdersByMeasureId[String(m.id)] = m.order;
    if (String(m.id) === String(secondId)) continue;
    const nextOrder = m.order > firstOrder + 1 ? m.order - 1 : m.order;
    nextOrdersByMeasureId[String(m.id)] = nextOrder;
    if (nextOrder !== m.order) reordered.push(m.id);
  }

  const anchorRemaps: SplitAnchorRemap[] = [];
  const expressive = input.state.expressiveMarks ?? emptyExpressiveMarkState();
  const performance =
    input.state.performanceMarks ?? emptyPerformanceMarkState();

  const remapFromSecond = (
    entityType: string,
    entityId: string,
    anchorMeasureId: MeasureId,
    position: Rational
  ) => {
    if (String(anchorMeasureId) !== String(secondId)) {
      if (String(anchorMeasureId) === String(firstId)) {
        anchorRemaps.push({
          entityType,
          entityId,
          sourceMeasureId: firstId,
          sourcePosition: normalizeRational(position),
          destinationMeasureId: firstId,
          destinationPosition: normalizeRational(position),
        });
      }
      return;
    }
    anchorRemaps.push({
      entityType,
      entityId,
      sourceMeasureId: secondId,
      sourcePosition: normalizeRational(position),
      destinationMeasureId: firstId,
      destinationPosition: addRational(
        firstDuration,
        normalizeRational(position)
      ),
    });
  };

  for (const [id, mark] of Object.entries(expressive.dynamics)) {
    remapFromSecond("dynamic", id, mark.anchor.measureId, mark.anchor.position);
  }
  for (const [id, mark] of Object.entries(expressive.expressionTexts)) {
    remapFromSecond(
      "expressionText",
      id,
      mark.anchor.measureId,
      mark.anchor.position
    );
  }
  for (const [id, span] of Object.entries(expressive.hairpins)) {
    remapFromSecond(
      "hairpin-start",
      id,
      span.start.measureId,
      span.start.position
    );
    remapFromSecond("hairpin-end", id, span.end.measureId, span.end.position);
  }
  for (const [id, span] of Object.entries(performance.pedals)) {
    remapFromSecond("pedal-start", id, span.start.measureId, span.start.position);
    remapFromSecond("pedal-end", id, span.end.measureId, span.end.position);
  }
  for (const [id, span] of Object.entries(performance.ottavas)) {
    remapFromSecond(
      "ottava-start",
      id,
      span.start.measureId,
      span.start.position
    );
    remapFromSecond("ottava-end", id, span.end.measureId, span.end.position);
  }

  const timelineRemap: StructuralTimelineRemapEntry[] = [
    {
      entityType: "measure",
      entityId: String(firstId),
      sourceMeasureId: firstId,
      sourcePosition: normalizeRational({ numerator: 0, denominator: 1 }),
      destinationMeasureId: firstId,
      destinationPosition: normalizeRational({ numerator: 0, denominator: 1 }),
      action: "preserve",
    },
    {
      entityType: "measure",
      entityId: String(secondId),
      sourceMeasureId: secondId,
      sourcePosition: normalizeRational({ numerator: 0, denominator: 1 }),
      destinationMeasureId: firstId,
      destinationPosition: firstDuration,
      action: "remove",
    },
  ];

  const normalized = normalizeStructuralEditPlan({
    kind: "joinMeasures",
    affectedMeasureIds: [firstId, secondId, ...reordered],
    createdMeasureIds: [],
    removedMeasureIds: [secondId],
    measureIdMap: {
      [String(firstId)]: firstId,
      [String(secondId)]: null,
    },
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
    removedMeasureIds: [secondId],
    reorderedMeasureIds: reordered,
    affectedMeasureRange: [firstId, secondId, ...reordered],
    timelineTopologyChanged: true,
    meterTopologyChanged: true,
    relationSpanRemapRequired: anchorRemaps.length > 0,
    systemTopologyInvalidationRequired: true,
  });

  const details: JoinMeasuresPlanDetails = Object.freeze({
    firstOrder,
    firstMeasureId: firstId,
    removedMeasureId: secondId,
    firstDuration: Object.freeze({ ...firstDuration }),
    secondDuration: Object.freeze({ ...secondDuration }),
    combinedDuration: Object.freeze({ ...combinedDuration }),
    combinedTimeSignature: Object.freeze({ ...combinedTs }),
    combinedMeasure: Object.freeze({ ...combinedMeasure }),
    meterPolicy: input.command.payload.meterPolicy,
    previousOrdersByMeasureId: Object.freeze({ ...previousOrdersByMeasureId }),
    nextOrdersByMeasureId: Object.freeze({ ...nextOrdersByMeasureId }),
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
