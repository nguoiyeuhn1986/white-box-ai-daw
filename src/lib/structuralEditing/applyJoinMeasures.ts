/**
 * Phase 3F.5 — Apply JOIN_MEASURES_V1 plan (pure).
 * Absolute Note.time is preserved; second measure ID is removed.
 */

import {
  measureIdFromIndex,
  measureIndexFromId,
} from "@/lib/scoreEvents";
import {
  computeEngravingMetaFingerprint,
  toNotationHistorySnapshot,
  type CommandBusHistoryState,
} from "@/lib/editing/commandBus";
import { emptyExpressiveMarkState } from "@/types/expressiveMarks";
import { emptyPerformanceMarkState } from "@/types/performanceMarks";
import type { MeasureDefinition, ScoreTimeline } from "@/types/scoreTimeline";
import type { ScoreEventsState } from "@/types/scoreEvents";
import type { JoinMeasuresPlanDetails } from "./planJoinMeasures";
import {
  structuralDiagnostic,
  type StructuralEditDiagnostic,
} from "./diagnostics";
import { SPLIT_JOIN_DIAGNOSTIC_CODES } from "./splitJoinDiagnostics";
import { applyOneAnchorRemap } from "./planMeasureAnchorRemaps";
import {
  applyInstrumentChangeAnchorRemaps,
  planInstrumentChangeRemapsOnJoin,
} from "@/lib/instrumentTopology/remapInstrumentChangeAnchors";
import {
  applyDivisiStructureAnchorRemaps,
  planDivisiStructureRemapsOnJoin,
} from "@/lib/instrumentTopology/remapDivisiStructureAnchors";
import {
  applyCueDirectiveAnchorRemaps,
  planCueDirectiveRemapsOnJoin,
} from "@/lib/instrumentTopology/remapCueDirectiveAnchors";
import { cloneScoreTopologySnapshot } from "@/lib/instrumentTopology/scoreTopologySnapshot";
import { normalizeRational } from "@/lib/orchestralScore/position/rational";

function shiftScoreEventsForJoin(
  events: ScoreEventsState,
  firstOrder: number
): ScoreEventsState {
  const removeOrder = firstOrder + 1;
  const shiftList = <T extends { id: string; position: { measureId: string; beat: number } }>(
    list: T[]
  ): T[] =>
    list
      .filter((event) => measureIndexFromId(event.position.measureId) !== removeOrder)
      .map((event) => {
        const index = measureIndexFromId(event.position.measureId);
        if (index < removeOrder) {
          return { ...event, position: { ...event.position } };
        }
        return {
          ...event,
          position: {
            ...event.position,
            measureId: measureIdFromIndex(index - 1),
          },
        };
      });

  return {
    tempoEvents: shiftList(events.tempoEvents),
    keySignatureEvents: shiftList(events.keySignatureEvents),
    timeSignatureEvents: shiftList(events.timeSignatureEvents),
    clefEvents: shiftList(events.clefEvents),
    rehearsalMarkEvents: shiftList(events.rehearsalMarkEvents),
  };
}

function buildTimeline(
  previous: ScoreTimeline | undefined,
  details: JoinMeasuresPlanDetails
): ScoreTimeline {
  const prior = previous?.measures ?? [];
  const next: MeasureDefinition[] = [];
  for (const m of prior) {
    if (String(m.id) === String(details.removedMeasureId)) continue;
    if (String(m.id) === String(details.firstMeasureId)) {
      next.push({ ...details.combinedMeasure });
      continue;
    }
    next.push({
      ...m,
      order: details.nextOrdersByMeasureId[String(m.id)] ?? m.order,
    });
  }
  next.sort((a, b) => a.order - b.order);
  return {
    measures: next.map((m, index) => ({ ...m, order: index })),
  };
}

function applyAnchorRemaps(
  state: CommandBusHistoryState,
  details: JoinMeasuresPlanDetails
):
  | {
      ok: true;
      expressiveMarks: CommandBusHistoryState["expressiveMarks"];
      performanceMarks: CommandBusHistoryState["performanceMarks"];
    }
  | { ok: false; diagnostics: StructuralEditDiagnostic[] } {
  const expressive = {
    ...(state.expressiveMarks ?? emptyExpressiveMarkState()),
    dynamics: { ...(state.expressiveMarks?.dynamics ?? {}) },
    hairpins: { ...(state.expressiveMarks?.hairpins ?? {}) },
    expressionTexts: { ...(state.expressiveMarks?.expressionTexts ?? {}) },
    articulations: { ...(state.expressiveMarks?.articulations ?? {}) },
  };
  const performance = {
    ...(state.performanceMarks ?? emptyPerformanceMarkState()),
    pedals: { ...(state.performanceMarks?.pedals ?? {}) },
    ottavas: { ...(state.performanceMarks?.ottavas ?? {}) },
  };

  try {
    for (const remap of details.anchorRemaps) {
      applyOneAnchorRemap({ expressive, performance, remap });
    }
  } catch {
    return {
      ok: false,
      diagnostics: [
        structuralDiagnostic(
          SPLIT_JOIN_DIAGNOSTIC_CODES.JOIN_ENTITY_REMAP_FAILED,
          "error",
          "Failed to remap entities during measure join"
        ),
      ],
    };
  }

  return {
    ok: true,
    expressiveMarks: expressive,
    performanceMarks: performance,
  };
}

export type ApplyJoinMeasuresResult =
  | { ok: true; state: CommandBusHistoryState }
  | {
      ok: false;
      state: CommandBusHistoryState;
      diagnostics: readonly StructuralEditDiagnostic[];
    };

export function applyJoinMeasuresPlan(
  state: Readonly<CommandBusHistoryState>,
  details: JoinMeasuresPlanDetails
): ApplyJoinMeasuresResult {
  const remapped = applyAnchorRemaps(state, details);
  if (!remapped.ok) {
    return { ok: false, state, diagnostics: remapped.diagnostics };
  }

  // Detect conflicting structural events on both measures at join boundary.
  const firstOrder = details.firstOrder;
  const secondOrder = firstOrder + 1;
  const metersOnBoth = state.scoreEvents.timeSignatureEvents.filter((e) => {
    const idx = measureIndexFromId(e.position.measureId);
    return idx === firstOrder || idx === secondOrder;
  });
  if (metersOnBoth.length > 1) {
    // Minimal normalization: keep first, drop second-order meters via shift helper.
    void metersOnBoth;
  }

  const timeline = buildTimeline(state.timeline, details);
  const scoreEvents = shiftScoreEventsForJoin(
    state.scoreEvents,
    details.firstOrder
  );

  let scoreTopology = state.scoreTopology;
  if (
    scoreTopology?.instrumentChanges?.length ||
    scoreTopology?.divisiStructures?.length ||
    scoreTopology?.cueDirectives?.length
  ) {
    const cloned = cloneScoreTopologySnapshot(scoreTopology);
    if (cloned.instrumentChanges?.length) {
      const remaps = planInstrumentChangeRemapsOnJoin({
        changes: cloned.instrumentChanges,
        leftMeasureId: details.firstMeasureId,
        rightMeasureId: details.removedMeasureId,
        leftDuration: normalizeRational(details.firstDuration),
      });
      cloned.instrumentChanges = applyInstrumentChangeAnchorRemaps(
        cloned.instrumentChanges ?? [],
        remaps
      );
    }
    if (cloned.divisiStructures?.length) {
      const remaps = planDivisiStructureRemapsOnJoin({
        structures: cloned.divisiStructures,
        leftMeasureId: details.firstMeasureId,
        rightMeasureId: details.removedMeasureId,
        leftDuration: normalizeRational(details.firstDuration),
      });
      cloned.divisiStructures = applyDivisiStructureAnchorRemaps(
        cloned.divisiStructures,
        remaps
      );
    }
    if (cloned.cueDirectives?.length) {
      const remaps = planCueDirectiveRemapsOnJoin({
        cues: cloned.cueDirectives,
        leftMeasureId: details.firstMeasureId,
        rightMeasureId: details.removedMeasureId,
        leftDuration: normalizeRational(details.firstDuration),
      });
      cloned.cueDirectives = applyCueDirectiveAnchorRemaps(
        cloned.cueDirectives,
        remaps
      );
    }
    scoreTopology = cloned;
  }

  const next: CommandBusHistoryState = {
    ...state,
    timeline,
    scoreEvents,
    scoreTopology,
    tracks: {
      strings: state.tracks.strings.map((n) => ({ ...n })),
      woodwinds: state.tracks.woodwinds.map((n) => ({ ...n })),
      brass: state.tracks.brass.map((n) => ({ ...n })),
      percussion: state.tracks.percussion.map((n) => ({ ...n })),
    },
    expressiveMarks: remapped.expressiveMarks,
    performanceMarks: remapped.performanceMarks,
  };

  return {
    ok: true,
    state: {
      ...next,
      engravingMetaFingerprint: computeEngravingMetaFingerprint(
        toNotationHistorySnapshot(next)
      ),
    },
  };
}
