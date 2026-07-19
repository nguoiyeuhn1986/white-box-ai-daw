/**
 * Phase 3F.3 — Apply a planned measure deletion to command-bus state.
 * Pure: returns a new state; never mutates inputs.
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
import { pruneVoiceRoutingAssignments } from "@/lib/notation/voices/partVoiceAssignmentCommands";
import { emptyVoiceRoutingState } from "@/lib/notation/voices/buildDefaultVoices";
import {
  normalizeArpeggioMarksAfterNoteDeletion,
  normalizeGlissandosAfterNoteDeletion,
  normalizeTremolosAfterNoteDeletion,
} from "@/lib/notation/performance";
import type { Note, Tracks } from "@/types/music";
import { emptyBeamOverrideState, pruneBeamOverrides } from "@/types/beamOverride";
import {
  emptyCrossStaffBeamState,
  pruneCrossStaffBeams,
} from "@/types/crossStaffBeam";
import {
  emptyCrossStaffPlacementState,
  pruneCrossStaffPlacements,
} from "@/types/crossStaffPlacement";
import {
  emptyExpressiveMarkState,
  pruneExpressiveMarksForNotes,
  type ExpressiveMarkState,
  type HairpinSpan,
  type StaffPositionAnchor,
} from "@/types/expressiveMarks";
import { emptyNoteRoutingState } from "@/types/noteRouting";
import {
  applyInstrumentChangeAnchorRemaps,
  planInstrumentChangeRemapsOnDelete,
} from "@/lib/instrumentTopology/remapInstrumentChangeAnchors";
import {
  applyDivisiStructureAnchorRemaps,
  planDivisiStructureRemapsOnDelete,
} from "@/lib/instrumentTopology/remapDivisiStructureAnchors";
import {
  applyCueDirectiveAnchorRemaps,
  planCueDirectiveRemapsOnDelete,
} from "@/lib/instrumentTopology/remapCueDirectiveAnchors";
import { cloneScoreTopologySnapshot } from "@/lib/instrumentTopology/scoreTopologySnapshot";
import {
  emptyPerformanceMarkState,
  type OttavaSpan,
  type PedalSpan,
  type PerformanceMarkState,
} from "@/types/performanceMarks";
import {
  emptySlurRelationState,
  pruneSlurRelations,
} from "@/types/notationSlur";
import {
  emptyTieRelationState,
  pruneTieRelations,
} from "@/types/notationTie";
import {
  emptyTupletGroupState,
  pruneTupletGroups,
} from "@/types/notationTuplet";
import type { MeasureId } from "@/types/orchestralScore";
import type { ScoreEventsState } from "@/types/scoreEvents";
import type { MeasureDefinition, ScoreTimeline } from "@/types/scoreTimeline";
import {
  DELETE_MEASURE_DIAGNOSTIC_CODES,
  structuralDiagnostic,
  type StructuralEditDiagnostic,
} from "./diagnostics";
import { METADATA_REMAP_DIAGNOSTIC_CODES } from "./metadataRemapDiagnostics";
import type { DeleteMeasurePlanDetails } from "./planDeleteMeasure";

function cloneTracks(tracks: Tracks): Tracks {
  return {
    strings: tracks.strings.map((n) => ({ ...n })),
    woodwinds: tracks.woodwinds.map((n) => ({ ...n })),
    brass: tracks.brass.map((n) => ({ ...n })),
    percussion: tracks.percussion.map((n) => ({ ...n })),
  };
}

function removeAndRebaseNotes(
  tracks: Tracks,
  noteIdsToDelete: ReadonlySet<string>,
  deleteOrder: number,
  durationBeats: number,
  measureBeats: number
): Tracks {
  const mapFamily = (notes: Note[]): Note[] =>
    notes
      .filter((n) => !noteIdsToDelete.has(String(n.id)))
      .map((note) => {
        const measureIndex = Math.floor(note.time / measureBeats + 1e-9);
        if (measureIndex <= deleteOrder) return note;
        return { ...note, time: note.time - durationBeats };
      });
  return {
    strings: mapFamily(tracks.strings),
    woodwinds: mapFamily(tracks.woodwinds),
    brass: mapFamily(tracks.brass),
    percussion: mapFamily(tracks.percussion),
  };
}

function pruneNoteRouting(
  noteRouting: CommandBusHistoryState["noteRouting"],
  noteIds: ReadonlySet<string>
): CommandBusHistoryState["noteRouting"] {
  const assignments = { ...(noteRouting?.assignments ?? {}) };
  let changed = false;
  for (const id of Object.keys(assignments)) {
    if (noteIds.has(id)) {
      delete assignments[id];
      changed = true;
    }
  }
  if (!changed) return noteRouting ?? emptyNoteRoutingState();
  return {
    ...(noteRouting ?? emptyNoteRoutingState()),
    assignments,
  };
}

function remapAnchor(
  anchor: StaffPositionAnchor,
  removedId: MeasureId,
  replacementId: MeasureId | undefined
): StaffPositionAnchor | null {
  if (String(anchor.measureId) !== String(removedId)) return { ...anchor };
  if (!replacementId) return null;
  return {
    ...anchor,
    measureId: replacementId,
    position: { ...anchor.position },
  };
}

function applySpanRemaps(
  expressive: ExpressiveMarkState,
  performance: PerformanceMarkState,
  details: DeleteMeasurePlanDetails
): {
  expressive: ExpressiveMarkState;
  performance: PerformanceMarkState;
  ok: boolean;
  diagnostics: StructuralEditDiagnostic[];
} {
  const diagnostics: StructuralEditDiagnostic[] = [];
  const removeIds = new Set(
    details.spanRemaps
      .filter((r) => r.action === "remove")
      .map((r) => r.entityId)
  );
  for (const id of details.markIdsToRemove) removeIds.add(id);

  const dynamics = { ...expressive.dynamics };
  const hairpins = { ...expressive.hairpins };
  const expressionTexts = { ...expressive.expressionTexts };
  const articulations = { ...expressive.articulations };
  const pedals = { ...performance.pedals };
  const ottavas = { ...performance.ottavas };

  for (const id of removeIds) {
    delete dynamics[id];
    delete hairpins[id];
    delete expressionTexts[id];
    delete articulations[id];
    delete pedals[id];
    delete ottavas[id];
  }

  for (const remap of details.spanRemaps) {
    if (remap.action !== "remap") continue;
    const replacement = remap.replacementMeasureId;
    if (remap.entityType === "hairpin" && hairpins[remap.entityId]) {
      const span = hairpins[remap.entityId]!;
      const start = remapAnchor(
        span.start,
        details.removedMeasureId,
        replacement
      );
      const end = remapAnchor(span.end, details.removedMeasureId, replacement);
      if (!start || !end) {
        diagnostics.push(
          structuralDiagnostic(
            DELETE_MEASURE_DIAGNOSTIC_CODES.DELETE_MEASURE_CLEANUP_INCOMPLETE,
            "error",
            `Failed to remap hairpin "${remap.entityId}"`,
            [remap.entityId]
          )
        );
        continue;
      }
      const next: HairpinSpan = { ...span, start, end };
      hairpins[remap.entityId] = next;
    }
    if (remap.entityType === "pedal" && pedals[remap.entityId]) {
      const span = pedals[remap.entityId]!;
      const start = remapAnchor(
        span.start,
        details.removedMeasureId,
        replacement
      );
      const end = remapAnchor(span.end, details.removedMeasureId, replacement);
      if (!start || !end) {
        diagnostics.push(
          structuralDiagnostic(
            DELETE_MEASURE_DIAGNOSTIC_CODES.DELETE_MEASURE_CLEANUP_INCOMPLETE,
            "error",
            `Failed to remap pedal "${remap.entityId}"`,
            [remap.entityId]
          )
        );
        continue;
      }
      const next: PedalSpan = {
        ...span,
        start,
        end,
        changeAnchors: span.changeAnchors
          ?.map((a) =>
            remapAnchor(a, details.removedMeasureId, replacement)
          )
          .filter((a): a is StaffPositionAnchor => a !== null),
      };
      pedals[remap.entityId] = next;
    }
    if (remap.entityType === "ottava" && ottavas[remap.entityId]) {
      const span = ottavas[remap.entityId]!;
      const start = remapAnchor(
        span.start,
        details.removedMeasureId,
        replacement
      );
      const end = remapAnchor(span.end, details.removedMeasureId, replacement);
      if (!start || !end) {
        diagnostics.push(
          structuralDiagnostic(
            DELETE_MEASURE_DIAGNOSTIC_CODES.DELETE_MEASURE_CLEANUP_INCOMPLETE,
            "error",
            `Failed to remap ottava "${remap.entityId}"`,
            [remap.entityId]
          )
        );
        continue;
      }
      const next: OttavaSpan = { ...span, start, end };
      ottavas[remap.entityId] = next;
    }
  }

  return {
    ok: diagnostics.length === 0,
    diagnostics,
    expressive: {
      articulations,
      dynamics,
      hairpins,
      expressionTexts,
    },
    performance: {
      ...performance,
      pedals,
      ottavas,
    },
  };
}

function rebuildScoreEvents(
  events: ScoreEventsState,
  details: DeleteMeasurePlanDetails
): ScoreEventsState {
  const removeIds = new Set(details.scoreEventIdsToRemove);
  const shiftList = <
    T extends { id: string; position: { measureId: string; beat: number } },
  >(
    list: T[]
  ): T[] =>
    list
      .filter((e) => !removeIds.has(e.id))
      .map((event) => {
        const index = measureIndexFromId(event.position.measureId);
        if (index < details.deleteOrder) {
          return { ...event, position: { ...event.position } };
        }
        if (index > details.deleteOrder) {
          return {
            ...event,
            position: {
              ...event.position,
              measureId: measureIdFromIndex(index - 1),
            },
          };
        }
        // index === deleteOrder should already be filtered via removeIds
        return { ...event, position: { ...event.position } };
      });

  let next: ScoreEventsState = {
    tempoEvents: shiftList(events.tempoEvents),
    keySignatureEvents: shiftList(events.keySignatureEvents),
    timeSignatureEvents: shiftList(events.timeSignatureEvents),
    clefEvents: shiftList(events.clefEvents),
    rehearsalMarkEvents: shiftList(events.rehearsalMarkEvents),
  };

  for (const restore of details.meterEventsToCreate) {
    next = {
      ...next,
      timeSignatureEvents: [
        ...next.timeSignatureEvents,
        {
          id: restore.eventId,
          position: {
            measureId: measureIdFromIndex(restore.order),
            beat: 0,
          },
          numerator: restore.numerator,
          denominator: restore.denominator,
        },
      ],
    };
  }

  for (const restore of details.eventRestores) {
    if (restore.kind === "tempo" && restore.bpm !== undefined) {
      next = {
        ...next,
        tempoEvents: [
          ...next.tempoEvents,
          {
            id: restore.eventId,
            position: {
              measureId: measureIdFromIndex(restore.order),
              beat: 0,
            },
            bpm: restore.bpm,
            text: restore.text,
          },
        ],
      };
    }
    if (
      restore.kind === "keySignature" &&
      restore.key !== undefined &&
      restore.mode !== undefined
    ) {
      next = {
        ...next,
        keySignatureEvents: [
          ...next.keySignatureEvents,
          {
            id: restore.eventId,
            position: {
              measureId: measureIdFromIndex(restore.order),
              beat: 0,
            },
            key: restore.key,
            mode: restore.mode,
          },
        ],
      };
    }
  }

  return next;
}

function buildNextTimeline(
  previous: ScoreTimeline | undefined,
  details: DeleteMeasurePlanDetails
): ScoreTimeline {
  const prior = previous?.measures ?? [];
  const nextMeasures: MeasureDefinition[] = prior
    .filter((m) => String(m.id) !== String(details.removedMeasureId))
    .map((m) => ({
      ...m,
      order: details.nextOrdersByMeasureId[String(m.id)] ?? m.order,
    }));
  nextMeasures.sort((a, b) => a.order - b.order);
  return {
    measures: nextMeasures.map((m, index) => ({
      ...m,
      order: index,
    })),
  };
}

export type ApplyDeleteMeasureResult =
  | { ok: true; state: CommandBusHistoryState }
  | {
      ok: false;
      state: CommandBusHistoryState;
      diagnostics: readonly StructuralEditDiagnostic[];
    };

/**
 * Apply delete-measure plan details onto command-bus history state.
 * On cleanup failure, returns ok:false with the original state reference.
 */
export function applyDeleteMeasurePlan(
  state: Readonly<CommandBusHistoryState>,
  details: DeleteMeasurePlanDetails,
  options?: { measureBeats?: number }
): ApplyDeleteMeasureResult {
  const measureBeats = options?.measureBeats ?? 4;
  const deleteSet = new Set(details.noteIdsToDelete.map(String));

  try {
    const tracks = removeAndRebaseNotes(
      cloneTracks(state.tracks),
      deleteSet,
      details.deleteOrder,
      details.durationBeats,
      measureBeats
    );

    const noteRouting = pruneNoteRouting(state.noteRouting, deleteSet);
    const voiceRouting = pruneVoiceRoutingAssignments(
      state.voiceRouting ?? emptyVoiceRoutingState(),
      [...deleteSet]
    );

    const beforeTies = state.ties ?? emptyTieRelationState();
    const afterTies = pruneTieRelations(beforeTies, [...deleteSet]);
    const beforeSlurs = state.slurs ?? emptySlurRelationState();
    const afterSlurs = pruneSlurRelations(beforeSlurs, [...deleteSet]);
    const beforeTuplets = state.tuplets ?? emptyTupletGroupState();
    const afterTuplets = pruneTupletGroups(beforeTuplets, [...deleteSet]);
    const beforeBeams = state.beamOverrides ?? emptyBeamOverrideState();
    const afterBeams = pruneBeamOverrides(beforeBeams, [...deleteSet]);
    for (const [id, override] of Object.entries(afterBeams.overrides)) {
      const minMembers = override.mode === "break" ? 1 : 2;
      if (override.noteIds.length < minMembers) {
        return {
          ok: false,
          state,
          diagnostics: [
            structuralDiagnostic(
              DELETE_MEASURE_DIAGNOSTIC_CODES.DELETE_MEASURE_CLEANUP_INCOMPLETE,
              "error",
              `Beam override "${id}" invalid after measure delete cleanup`,
              [id]
            ),
          ],
        };
      }
    }

    const afterXBeams = pruneCrossStaffBeams(
      state.crossStaffBeams ?? emptyCrossStaffBeamState(),
      [...deleteSet]
    );
    const afterPlacements = pruneCrossStaffPlacements(
      state.crossStaffPlacements ?? emptyCrossStaffPlacementState(),
      [...deleteSet]
    );

    const beforeExpressive =
      state.expressiveMarks ?? emptyExpressiveMarkState();
    let afterExpressive = pruneExpressiveMarksForNotes(
      beforeExpressive,
      [...deleteSet]
    );

    const beforePerf = state.performanceMarks ?? emptyPerformanceMarkState();
    let afterPerf = normalizeGlissandosAfterNoteDeletion(
      normalizeArpeggioMarksAfterNoteDeletion(
        normalizeTremolosAfterNoteDeletion(beforePerf, [...deleteSet]),
        [...deleteSet],
        tracks,
        noteRouting
      ),
      [...deleteSet]
    );

    const spanResult = applySpanRemaps(afterExpressive, afterPerf, details);
    if (!spanResult.ok) {
      return { ok: false, state, diagnostics: spanResult.diagnostics };
    }
    afterExpressive = spanResult.expressive;
    afterPerf = spanResult.performance;

    // Also remove fully-inside ties/slurs listed for remove even if notes
    // were already empty (requireEmpty path has none).
    let ties = afterTies;
    let slurs = afterSlurs;
    for (const remap of details.spanRemaps) {
      if (remap.action !== "remove") continue;
      if (remap.entityType === "tie" && ties.ties[remap.entityId]) {
        const next = { ...ties.ties };
        delete next[remap.entityId];
        ties = { ties: next };
      }
      if (remap.entityType === "slur" && slurs.slurs[remap.entityId]) {
        const next = { ...slurs.slurs };
        delete next[remap.entityId];
        slurs = { slurs: next };
      }
    }

    const timeline = buildNextTimeline(state.timeline, details);
    const scoreEvents = rebuildScoreEvents(state.scoreEvents, details);

    let scoreTopology = state.scoreTopology;
    if (
      scoreTopology?.instrumentChanges?.length ||
      scoreTopology?.divisiStructures?.length ||
      scoreTopology?.cueDirectives?.length
    ) {
      const replacement =
        details.spanRemaps.find((r) => r.replacementMeasureId)
          ?.replacementMeasureId ??
        timeline.measures.find(
          (m) => String(m.id) !== String(details.removedMeasureId)
        )?.id;
      const cloned = cloneScoreTopologySnapshot(scoreTopology);
      if (cloned.instrumentChanges?.length) {
        const planned = planInstrumentChangeRemapsOnDelete({
          changes: cloned.instrumentChanges,
          removedMeasureId: details.removedMeasureId,
          replacementMeasureId: replacement,
          policy:
            details.spanPolicy === "remapSafely" ? "remapSafely" : "reject",
        });
        if (!planned.ok) {
          return {
            ok: false,
            state,
            diagnostics: [
              structuralDiagnostic(
                METADATA_REMAP_DIAGNOSTIC_CODES.STRUCTURAL_POINT_ANCHOR_DELETED,
                "error",
                planned.reason ??
                  "Instrument change anchored on deleted measure",
                [String(details.removedMeasureId)]
              ),
            ],
          };
        }
        cloned.instrumentChanges = applyInstrumentChangeAnchorRemaps(
          cloned.instrumentChanges ?? [],
          planned.remaps
        );
      }
      if (cloned.divisiStructures?.length) {
        const planned = planDivisiStructureRemapsOnDelete({
          structures: cloned.divisiStructures,
          deletedMeasureId: details.removedMeasureId,
          policy:
            details.spanPolicy === "remapSafely" ? "remapSafely" : "reject",
          successorMeasureId: replacement,
        });
        if (!planned.ok) {
          return {
            ok: false,
            state,
            diagnostics: [
              structuralDiagnostic(
                METADATA_REMAP_DIAGNOSTIC_CODES.STRUCTURAL_POINT_ANCHOR_DELETED,
                "error",
                planned.reason ??
                  "Divisi structure anchored on deleted measure",
                [String(details.removedMeasureId)]
              ),
            ],
          };
        }
        cloned.divisiStructures = applyDivisiStructureAnchorRemaps(
          cloned.divisiStructures,
          planned.remaps
        );
      }
      if (cloned.cueDirectives?.length) {
        const planned = planCueDirectiveRemapsOnDelete({
          cues: cloned.cueDirectives,
          deletedMeasureId: details.removedMeasureId,
          policy:
            details.spanPolicy === "remapSafely" ? "remapSafely" : "reject",
          successorMeasureId: replacement,
        });
        if (!planned.ok) {
          return {
            ok: false,
            state,
            diagnostics: [
              structuralDiagnostic(
                METADATA_REMAP_DIAGNOSTIC_CODES.STRUCTURAL_POINT_ANCHOR_DELETED,
                "error",
                planned.reason ?? "Cue directive anchored on deleted measure",
                [String(details.removedMeasureId)]
              ),
            ],
          };
        }
        cloned.cueDirectives = applyCueDirectiveAnchorRemaps(
          cloned.cueDirectives,
          planned.remaps
        );
      }
      scoreTopology = cloned;
    }

    const nextState: CommandBusHistoryState = {
      ...state,
      timeline,
      tracks,
      scoreEvents,
      scoreTopology,
      noteRouting,
      voiceRouting,
      ties,
      slurs,
      tuplets: afterTuplets,
      beamOverrides: afterBeams,
      crossStaffBeams: afterXBeams,
      crossStaffPlacements: afterPlacements,
      expressiveMarks: afterExpressive,
      performanceMarks: afterPerf,
    };

    return {
      ok: true,
      state: {
        ...nextState,
        engravingMetaFingerprint: computeEngravingMetaFingerprint(
          toNotationHistorySnapshot(nextState)
        ),
      },
    };
  } catch {
    return {
      ok: false,
      state,
      diagnostics: [
        structuralDiagnostic(
          DELETE_MEASURE_DIAGNOSTIC_CODES.DELETE_MEASURE_CLEANUP_INCOMPLETE,
          "error",
          "Measure delete dependency cleanup failed"
        ),
      ],
    };
  }
}
